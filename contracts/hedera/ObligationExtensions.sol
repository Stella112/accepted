// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ObligationRegistry} from "./ObligationRegistry.sol";

/// @title ObligationExtensions
/// @notice Standalone module on Hedera testnet that adds five obligation mechanisms on top of the
///         deployed ObligationRegistry. It reads obligations, org signers and payouts from the registry,
///         but it is NOT wired into FundingPool.fund() or Collection: the v4 demo path is unchanged.
///
/// Invariants enforced here:
///  X1  Cross-chain authority by certificate: an org's agent, payout and mandate are accepted on Hedera
///      only from an EIP-712 AuthorizationCertificate signed by >= `threshold` registered verifiers, bound
///      to this chain and this contract, unexpired, with an unused nonce and a mandate version >= the
///      org's minimum. Raising the minimum version (revocation) voids older certificates at once.
///      Trust note: verifiers attest to Sepolia state; this is attestation, not a state proof.
///  X2  Mandate capacity: an org's committed total never exceeds the certificate's maxTotalCommitments,
///      and each obligation reserves at most once. Two agents can't spend the same capacity.
///  X3  Partial assignment: sum(assigned face) + sum(face held by open quotes) <= obligation amount.
///      A lender's advance is separate from the face it is entitled to. An obligation already pledged
///      in full through the v4 FundingPool cannot be assigned here.
///  X4  Binding quotes: a quote escrows the lender's advance in this contract (capital reserved) and
///      holds its face; it is accepted only by the supplier org's signer before expiry, and anyone can
///      return the escrow to the lender after expiry.
///  X5  Disputes: either party can freeze an obligation; frozen means no new quotes, acceptances,
///      reservations or settlement. Unfreezing needs BOTH buyer and supplier signers to approve the same
///      resolution. A dispute never erases existing assignments; CANCEL is allowed only with none.
contract ObligationExtensions is EIP712 {
    using SafeERC20 for IERC20;

    // ---------------------------------------------------------------- types

    struct AuthorizationCertificate {
        bytes32 organizationId;
        bytes32 ensNode; // namehash of the org's ENS name on Sepolia
        address approvedPayoutAccount;
        address authorizedAgent;
        bytes32 mandateHash; // keccak256 of the ENS mandate record text
        uint32 mandateVersion;
        uint256 maxTotalCommitments; // mandate capacity (token units)
        uint256 sourceChainId; // 11155111 (Sepolia)
        bytes32 sourceBlockHash; // Sepolia block the verifier read
        uint256 destinationChainId; // must equal block.chainid
        address destinationContract; // must equal address(this)
        uint64 validUntil;
        uint256 nonce;
    }

    struct Authority {
        address agent;
        address payout;
        bytes32 mandateHash;
        uint32 version;
        uint256 capacity;
        uint64 validUntil;
        bytes32 sourceBlockHash;
    }

    struct Quote {
        bytes32 obligationId;
        address lender;
        uint256 face; // repayment entitlement the lender buys
        uint256 advance; // cash escrowed now, paid to the supplier on acceptance
        uint64 expiry;
        uint8 status; // 0 none, 1 open, 2 accepted, 3 expired
    }

    struct Assignment {
        address lender;
        uint256 face;
        uint256 advance;
    }

    enum Resolution {
        None,
        Resume,
        Cancel
    }

    bytes32 public constant CERT_TYPEHASH = keccak256(
        "AuthorizationCertificate(bytes32 organizationId,bytes32 ensNode,address approvedPayoutAccount,address authorizedAgent,bytes32 mandateHash,uint32 mandateVersion,uint256 maxTotalCommitments,uint256 sourceChainId,bytes32 sourceBlockHash,uint256 destinationChainId,address destinationContract,uint64 validUntil,uint256 nonce)"
    );

    // ---------------------------------------------------------------- state

    ObligationRegistry public immutable registry;
    IERC20 public immutable token;
    address public admin; // registers verifiers and revokes mandate versions (trusted in this demo)

    mapping(address => bool) public isVerifier;
    uint8 public threshold;
    mapping(uint256 => bool) public nonceUsed;
    mapping(bytes32 => uint32) public minMandateVersion;
    mapping(bytes32 => Authority) public authority;

    mapping(bytes32 => uint256) public committed; // org => capacity in use (X2)
    mapping(bytes32 => uint256) public reservedFor; // obligation => capacity reserved (X2)

    mapping(bytes32 => uint256) public assignedFace; // X3
    mapping(bytes32 => uint256) public pendingFace; // X3/X4
    mapping(bytes32 => Assignment[]) internal _assignments;
    Quote[] public quotes;

    mapping(bytes32 => bool) public frozen; // X5
    mapping(bytes32 => bool) public cancelled;
    mapping(bytes32 => bool) public settled;
    mapping(bytes32 => bytes32) public disputeEvidence;
    mapping(bytes32 => mapping(address => bytes32)) public resolutionVote; // obligation => signer => keccak(resolution, note)

    // ---------------------------------------------------------------- events

    event VerifierSet(address indexed verifier, bool allowed, uint8 threshold);
    event AuthorityCertified(bytes32 indexed org, address agent, address payout, uint32 mandateVersion, uint256 capacity, uint64 validUntil, bytes32 sourceBlockHash);
    event MandateRevoked(bytes32 indexed org, uint32 minVersion);
    event CapacityReserved(bytes32 indexed org, bytes32 indexed obligationId, uint256 amount, uint256 committed, uint256 capacity);
    event CapacityReleased(bytes32 indexed org, bytes32 indexed obligationId, uint256 amount);
    event QuoteOpened(uint256 indexed quoteId, bytes32 indexed obligationId, address indexed lender, uint256 face, uint256 advance, uint64 expiry);
    event QuoteAccepted(uint256 indexed quoteId, bytes32 indexed obligationId, address payout);
    event QuoteExpired(uint256 indexed quoteId, bytes32 indexed obligationId);
    event DisputeOpened(bytes32 indexed obligationId, address by, bytes32 evidenceHash);
    event ResolutionVoted(bytes32 indexed obligationId, address by, Resolution resolution, bytes32 noteHash);
    event DisputeResolved(bytes32 indexed obligationId, Resolution resolution);
    event Settled(bytes32 indexed obligationId, address payer, uint256 total);

    // ---------------------------------------------------------------- errors

    error NotAdmin();
    error BadThreshold();
    error WrongDestination();
    error CertExpired();
    error NonceUsed();
    error VersionRevoked(uint32 have, uint32 min);
    error NotEnoughVerifiers(uint256 valid, uint8 needed);
    error NotAuthorizedAgent();
    error NotBuyerOrg();
    error CapacityExceeded(uint256 requested, uint256 available);
    error AlreadyReserved();
    error NotReserved();
    error NotFinanceable();
    error FullyPledgedElsewhere();
    error FaceExceeded(uint256 requested, uint256 available);
    error BadQuote();
    error QuoteNotOpen();
    error QuoteExpiredErr();
    error QuoteNotExpired();
    error NotSupplier();
    error NotParty();
    error Frozen();
    error NotFrozen();
    error CannotCancelAssigned();
    error AlreadySettled();
    error NothingAssigned();

    constructor(ObligationRegistry registry_, IERC20 token_, address admin_) EIP712("AcceptedExtensions", "1") {
        registry = registry_;
        token = token_;
        admin = admin_;
    }

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    // ================================================================ X1 certificates

    function setVerifier(address v, bool allowed, uint8 threshold_) external onlyAdmin {
        if (threshold_ == 0) revert BadThreshold();
        isVerifier[v] = allowed;
        threshold = threshold_;
        emit VerifierSet(v, allowed, threshold_);
    }

    function certDigest(AuthorizationCertificate calldata c) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(
            CERT_TYPEHASH, c.organizationId, c.ensNode, c.approvedPayoutAccount, c.authorizedAgent, c.mandateHash,
            c.mandateVersion, c.maxTotalCommitments, c.sourceChainId, c.sourceBlockHash, c.destinationChainId,
            c.destinationContract, c.validUntil, c.nonce
        )));
    }

    /// @param sigs verifier signatures, ordered by strictly increasing signer address (prevents double counting).
    function submitCertificate(AuthorizationCertificate calldata c, bytes[] calldata sigs) external {
        if (c.destinationChainId != block.chainid || c.destinationContract != address(this)) revert WrongDestination();
        if (c.validUntil <= block.timestamp) revert CertExpired();
        if (nonceUsed[c.nonce]) revert NonceUsed();
        uint32 minV = minMandateVersion[c.organizationId];
        if (c.mandateVersion < minV) revert VersionRevoked(c.mandateVersion, minV);
        bytes32 d = certDigest(c);
        uint256 valid;
        address last;
        for (uint256 i; i < sigs.length; i++) {
            address s = ECDSA.recover(d, sigs[i]);
            if (s <= last) continue; // unsorted or duplicate signer: not counted
            last = s;
            if (isVerifier[s]) valid++;
        }
        if (valid < threshold || threshold == 0) revert NotEnoughVerifiers(valid, threshold);
        nonceUsed[c.nonce] = true;
        authority[c.organizationId] = Authority(c.authorizedAgent, c.approvedPayoutAccount, c.mandateHash, c.mandateVersion, c.maxTotalCommitments, c.validUntil, c.sourceBlockHash);
        emit AuthorityCertified(c.organizationId, c.authorizedAgent, c.approvedPayoutAccount, c.mandateVersion, c.maxTotalCommitments, c.validUntil, c.sourceBlockHash);
    }

    /// Revocation: certificates (stored or future) below `minVersion` stop authorizing anything.
    function revokeBelow(bytes32 org, uint32 minVersion) external onlyAdmin {
        minMandateVersion[org] = minVersion;
        emit MandateRevoked(org, minVersion);
    }

    function isAuthorized(bytes32 org, address agent) public view returns (bool) {
        Authority storage a = authority[org];
        return a.agent != address(0) && a.agent == agent && a.validUntil > block.timestamp && a.version >= minMandateVersion[org];
    }

    // ================================================================ X2 mandate capacity

    function available(bytes32 org) public view returns (uint256) {
        uint256 cap = authority[org].capacity;
        return cap > committed[org] ? cap - committed[org] : 0;
    }

    /// The buyer org's certified agent reserves capacity for an obligation addressed to that org.
    function reserveCapacity(bytes32 obligationId) external {
        ObligationRegistry.Obligation memory o = registry.getObligation(obligationId);
        bytes32 org = o.buyerOrg;
        if (org == bytes32(0)) revert NotBuyerOrg();
        if (!isAuthorized(org, msg.sender)) revert NotAuthorizedAgent();
        if (frozen[obligationId]) revert Frozen();
        if (reservedFor[obligationId] != 0) revert AlreadyReserved();
        uint256 avail = available(org);
        if (o.amount > avail) revert CapacityExceeded(o.amount, avail);
        reservedFor[obligationId] = o.amount;
        committed[org] += o.amount;
        emit CapacityReserved(org, obligationId, o.amount, committed[org], authority[org].capacity);
    }

    function _release(bytes32 obligationId, bytes32 org) internal {
        uint256 amt = reservedFor[obligationId];
        if (amt == 0) return;
        reservedFor[obligationId] = 0;
        committed[org] -= amt;
        emit CapacityReleased(org, obligationId, amt);
    }

    // ================================================================ X3 + X4 quotes and partial assignment

    function remainingFace(bytes32 obligationId) public view returns (uint256) {
        ObligationRegistry.Obligation memory o = registry.getObligation(obligationId);
        uint256 used = assignedFace[obligationId] + pendingFace[obligationId];
        return o.amount > used ? o.amount - used : 0;
    }

    /// A lender opens a binding quote: its advance is escrowed here and its face is held until expiry.
    function openQuote(bytes32 obligationId, uint256 face, uint256 advance, uint64 expiry) external returns (uint256 quoteId) {
        if (face == 0 || advance == 0 || advance > face || expiry <= block.timestamp) revert BadQuote();
        _requireFinanceable(obligationId);
        uint256 rem = remainingFace(obligationId);
        if (face > rem) revert FaceExceeded(face, rem);
        pendingFace[obligationId] += face;
        token.safeTransferFrom(msg.sender, address(this), advance);
        quoteId = quotes.length;
        quotes.push(Quote(obligationId, msg.sender, face, advance, expiry, 1));
        emit QuoteOpened(quoteId, obligationId, msg.sender, face, advance, expiry);
    }

    /// The supplier org's signer accepts; the advance goes to the supplier payout registered in the registry.
    function acceptQuote(uint256 quoteId) external {
        Quote storage q = quotes[quoteId];
        if (q.status != 1) revert QuoteNotOpen();
        if (block.timestamp >= q.expiry) revert QuoteExpiredErr();
        ObligationRegistry.Obligation memory o = registry.getObligation(q.obligationId);
        (address signer, address payout,) = registry.orgs(o.supplierOrg);
        if (msg.sender != signer) revert NotSupplier();
        if (frozen[q.obligationId]) revert Frozen();
        q.status = 2;
        pendingFace[q.obligationId] -= q.face;
        assignedFace[q.obligationId] += q.face;
        _assignments[q.obligationId].push(Assignment(q.lender, q.face, q.advance));
        token.safeTransfer(payout, q.advance);
        emit QuoteAccepted(quoteId, q.obligationId, payout);
    }

    /// After expiry anyone may return the escrowed advance to the lender and free the held face.
    function expireQuote(uint256 quoteId) external {
        Quote storage q = quotes[quoteId];
        if (q.status != 1) revert QuoteNotOpen();
        if (block.timestamp < q.expiry) revert QuoteNotExpired();
        q.status = 3;
        pendingFace[q.obligationId] -= q.face;
        token.safeTransfer(q.lender, q.advance);
        emit QuoteExpired(quoteId, q.obligationId);
    }

    function quoteCount() external view returns (uint256) {
        return quotes.length;
    }

    function getAssignments(bytes32 obligationId) external view returns (Assignment[] memory) {
        return _assignments[obligationId];
    }

    // ================================================================ settlement of assigned entitlements

    /// The payer (buyer) pays every assignee its face in one call; capacity is released.
    function settle(bytes32 obligationId) external {
        if (frozen[obligationId]) revert Frozen();
        if (settled[obligationId]) revert AlreadySettled();
        Assignment[] storage as_ = _assignments[obligationId];
        if (as_.length == 0) revert NothingAssigned();
        settled[obligationId] = true;
        uint256 total;
        for (uint256 i; i < as_.length; i++) {
            token.safeTransferFrom(msg.sender, as_[i].lender, as_[i].face);
            total += as_[i].face;
        }
        _release(obligationId, registry.getObligation(obligationId).buyerOrg);
        emit Settled(obligationId, msg.sender, total);
    }

    // ================================================================ X5 disputes

    function openDispute(bytes32 obligationId, bytes32 evidenceHash) external {
        _requireParty(obligationId);
        if (frozen[obligationId]) revert Frozen();
        if (settled[obligationId]) revert AlreadySettled();
        frozen[obligationId] = true;
        disputeEvidence[obligationId] = evidenceHash;
        emit DisputeOpened(obligationId, msg.sender, evidenceHash);
    }

    /// Both parties vote; when buyer and supplier signers vote the same (resolution, note) it takes effect.
    function voteResolution(bytes32 obligationId, Resolution r, bytes32 noteHash) external {
        if (!frozen[obligationId]) revert NotFrozen();
        if (r == Resolution.None) revert BadQuote();
        (address buyerSigner, address supplierSigner) = _requireParty(obligationId);
        if (r == Resolution.Cancel && _assignments[obligationId].length > 0) revert CannotCancelAssigned();
        bytes32 v = keccak256(abi.encode(r, noteHash));
        resolutionVote[obligationId][msg.sender] = v;
        emit ResolutionVoted(obligationId, msg.sender, r, noteHash);
        if (resolutionVote[obligationId][buyerSigner] == v && resolutionVote[obligationId][supplierSigner] == v) {
            frozen[obligationId] = false;
            delete resolutionVote[obligationId][buyerSigner];
            delete resolutionVote[obligationId][supplierSigner];
            if (r == Resolution.Cancel) {
                cancelled[obligationId] = true;
                _release(obligationId, registry.getObligation(obligationId).buyerOrg);
            }
            emit DisputeResolved(obligationId, r);
        }
    }

    // ================================================================ internals

    function _requireFinanceable(bytes32 obligationId) internal view {
        ObligationRegistry.Obligation memory o = registry.getObligation(obligationId);
        if (frozen[obligationId]) revert Frozen();
        if (cancelled[obligationId] || settled[obligationId]) revert NotFinanceable();
        if (o.level < ObligationRegistry.Level.Accepted || o.level == ObligationRegistry.Level.Settled) revert NotFinanceable();
        if (o.dueDate <= block.timestamp) revert NotFinanceable();
        if (registry.pledged(obligationId)) revert FullyPledgedElsewhere();
    }

    function _requireParty(bytes32 obligationId) internal view returns (address buyerSigner, address supplierSigner) {
        ObligationRegistry.Obligation memory o = registry.getObligation(obligationId);
        (buyerSigner,,) = registry.orgs(o.buyerOrg);
        (supplierSigner,,) = registry.orgs(o.supplierOrg);
        if (msg.sender != buyerSigner && msg.sender != supplierSigner) revert NotParty();
    }
}
