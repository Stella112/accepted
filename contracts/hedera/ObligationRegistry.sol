// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title ObligationRegistry
/// @notice Source of truth for invoice obligations on Hedera testnet.
///
/// Invariants enforced here:
///  I1  Canonical ID: id = keccak256(abi.encode(buyerOrgId, supplierOrgId, buyerReference)).
///      The same (buyer, supplier, reference) can never be registered twice.
///  I2  Versioned terms: the buyer signs (EIP-712) the exact termsHash + version + amount + dueDate
///      + refsHash currently stored. Revising the terms bumps the version and voids any acceptance.
///  I3  One PO quantity / one receipt backs at most one invoice: PO line capacity and receipt IDs
///      are consumed when the buyer accepts.
///  I4  At most one pledge per obligation across ALL lenders: `pledged` lives here, and only
///      allow-listed funding pools may set it. A second pledge reverts (AlreadyPledged).
///  I5  Payout lock: supplier owner (signer), supplier payout and collection destination must be three
///      distinct addresses; the supplier payout address is snapshotted at pledge time.
///
/// Trust note (README "Known limits"): organization IDs and their signers are registered by a
/// trusted admin in this demo. An org ID is the economic group; subnames map to it off-chain.
contract ObligationRegistry is EIP712 {
    // ---------------------------------------------------------------- types

    enum Level {
        None,
        Submitted,
        Authenticated, // registered by the supplier org's own signer
        Accepted, // buyer's EIP-712 acceptance of the current version verified
        Verified, // PO quantities and receipt IDs consumed on-chain (three-way match anchored)
        Financeable, // verified, not past due: a pool may fund it
        Secured, // pledged to exactly one lender
        Settled // collected
    }

    struct Org {
        address signer; // org's authorised EIP-712 signer (also "owner" for supplier side)
        address payout; // org's payout account (supplier side)
        bool exists;
    }

    struct Obligation {
        bytes32 buyerOrg;
        bytes32 supplierOrg;
        bytes32 buyerReference;
        bytes32 termsHash;
        uint32 version;
        uint256 amount;
        uint64 dueDate;
        bytes32 refsHash; // keccak256(abi.encode(poLines, poQtys, receipts))
        Level level;
        address lender; // set at pledge
        address payoutSnapshot; // supplier payout frozen at pledge (I5)
    }

    bytes32 public constant ACCEPTANCE_TYPEHASH = keccak256(
        "Acceptance(bytes32 obligationId,bytes32 termsHash,uint32 version,uint256 amount,uint64 dueDate,bytes32 refsHash)"
    );

    // ---------------------------------------------------------------- storage

    address public immutable admin;
    mapping(bytes32 => Org) public orgs;
    mapping(address => bool) public isPool; // allow-listed funding pools (I4)
    mapping(address => bool) public isCollector; // allow-listed collection contracts

    mapping(bytes32 => Obligation) internal _obligations;
    mapping(bytes32 => bytes32[]) internal _poLines;
    mapping(bytes32 => uint256[]) internal _poQtys;
    mapping(bytes32 => bytes32[]) internal _receipts;

    /// poLineId => capacity / consumed (I3). poLineId should be keccak(buyerOrg, poNumber, line).
    mapping(bytes32 => uint256) public poCapacity;
    mapping(bytes32 => uint256) public poConsumed;
    mapping(bytes32 => bytes32) public poOwner; // buyer org that registered the line
    mapping(bytes32 => bool) public receiptUsed;

    // ---------------------------------------------------------------- events

    event OrgRegistered(bytes32 indexed orgId, address signer, address payout);
    event OrgPayoutChanged(bytes32 indexed orgId, address payout);
    event PoolSet(address indexed pool, bool allowed);
    event CollectorSet(address indexed collector, bool allowed);
    event PoLineRegistered(bytes32 indexed buyerOrg, bytes32 indexed poLineId, uint256 capacity);
    event ObligationRegistered(
        bytes32 indexed id, bytes32 indexed buyerOrg, bytes32 indexed supplierOrg, bytes32 termsHash, uint32 version
    );
    event TermsRevised(bytes32 indexed id, bytes32 termsHash, uint32 version);
    event Accepted(bytes32 indexed id, bytes32 termsHash, uint32 version, address signer);
    event LevelChanged(bytes32 indexed id, Level level);
    event Pledged(bytes32 indexed id, address indexed lender, address payoutSnapshot);

    // ---------------------------------------------------------------- errors

    error NotAdmin();
    error NotOrgSigner();
    error UnknownOrg(bytes32 orgId);
    error OrgExists(bytes32 orgId);
    error AddressesNotDistinct();
    error AlreadyRegistered(bytes32 id);
    error UnknownObligation(bytes32 id);
    error BadRefs();
    error DueDateInPast();
    error WrongLevel(Level have);
    error StaleTerms();
    error BadSignature();
    error PoLineExists(bytes32 poLineId);
    error PoLineNotBuyers(bytes32 poLineId);
    error PoOverConsumed(bytes32 poLineId);
    error ReceiptReused(bytes32 receiptId);
    error NotPool();
    error NotCollector();
    error AlreadyPledged(bytes32 id, address lender);
    error NotFinanceable(bytes32 id);

    constructor(address admin_) EIP712("AcceptedObligationRegistry", "1") {
        admin = admin_;
    }

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    // ---------------------------------------------------------------- admin (trusted, demo)

    function registerOrg(bytes32 orgId, address signer, address payout) external onlyAdmin {
        if (orgs[orgId].exists) revert OrgExists(orgId);
        if (signer == address(0) || signer == payout) revert AddressesNotDistinct();
        orgs[orgId] = Org(signer, payout, true);
        emit OrgRegistered(orgId, signer, payout);
    }

    /// @notice Sync an org's payout after an owner-approved change (Bloxchain-guarded ENS record, Phase 5).
    ///         Already-pledged obligations keep their snapshot (I5).
    function setOrgPayout(bytes32 orgId, address payout) external onlyAdmin {
        Org storage org = orgs[orgId];
        if (!org.exists) revert UnknownOrg(orgId);
        if (payout == org.signer) revert AddressesNotDistinct();
        org.payout = payout;
        emit OrgPayoutChanged(orgId, payout);
    }

    function setPool(address pool, bool allowed) external onlyAdmin {
        isPool[pool] = allowed;
        emit PoolSet(pool, allowed);
    }

    function setCollector(address collector, bool allowed) external onlyAdmin {
        isCollector[collector] = allowed;
        emit CollectorSet(collector, allowed);
    }

    // ---------------------------------------------------------------- buyer: purchase orders

    /// @notice Buyer org signer declares a PO line and its total invoiceable quantity (I3).
    function registerPoLine(bytes32 buyerOrg, bytes32 poLineId, uint256 capacity) external {
        _requireSigner(buyerOrg);
        if (poOwner[poLineId] != bytes32(0)) revert PoLineExists(poLineId);
        poOwner[poLineId] = buyerOrg;
        poCapacity[poLineId] = capacity;
        emit PoLineRegistered(buyerOrg, poLineId, capacity);
    }

    // ---------------------------------------------------------------- supplier: register / revise

    function obligationId(bytes32 buyerOrg, bytes32 supplierOrg, bytes32 buyerReference)
        public
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(buyerOrg, supplierOrg, buyerReference));
    }

    function refsHash(bytes32[] memory poLines, uint256[] memory poQtys, bytes32[] memory receipts)
        public
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(poLines, poQtys, receipts));
    }

    /// @notice Supplier org signer registers an invoice (I1). Level -> Authenticated.
    function register(
        bytes32 buyerOrg,
        bytes32 supplierOrg,
        bytes32 buyerReference,
        bytes32 termsHash,
        uint256 amount,
        uint64 dueDate,
        bytes32[] calldata poLines,
        uint256[] calldata poQtys,
        bytes32[] calldata receipts
    ) external returns (bytes32 id) {
        _requireSigner(supplierOrg);
        if (!orgs[buyerOrg].exists) revert UnknownOrg(buyerOrg);
        if (poLines.length == 0 || poLines.length != poQtys.length || receipts.length == 0) revert BadRefs();
        if (dueDate <= block.timestamp) revert DueDateInPast();

        id = obligationId(buyerOrg, supplierOrg, buyerReference);
        if (_obligations[id].level != Level.None) revert AlreadyRegistered(id);

        Obligation storage o = _obligations[id];
        o.buyerOrg = buyerOrg;
        o.supplierOrg = supplierOrg;
        o.buyerReference = buyerReference;
        o.termsHash = termsHash;
        o.version = 1;
        o.amount = amount;
        o.dueDate = dueDate;
        o.refsHash = refsHash(poLines, poQtys, receipts);
        o.level = Level.Authenticated;
        _poLines[id] = poLines;
        _poQtys[id] = poQtys;
        _receipts[id] = receipts;

        emit ObligationRegistered(id, buyerOrg, supplierOrg, termsHash, 1);
        emit LevelChanged(id, Level.Authenticated);
    }

    /// @notice Supplier publishes a new terms version (I2). Voids acceptance. Only before acceptance;
    ///         once refs are consumed the terms are frozen (a revision would need a new invoice).
    function revise(bytes32 id, bytes32 termsHash, uint256 amount, uint64 dueDate) external {
        Obligation storage o = _get(id);
        _requireSigner(o.supplierOrg);
        if (o.level != Level.Authenticated) revert WrongLevel(o.level);
        if (dueDate <= block.timestamp) revert DueDateInPast();
        o.termsHash = termsHash;
        o.amount = amount;
        o.dueDate = dueDate;
        o.version += 1;
        emit TermsRevised(id, termsHash, o.version);
    }

    // ---------------------------------------------------------------- buyer: accept

    /// @notice Anyone may relay the buyer's EIP-712 acceptance. It must cover the CURRENT version (I2).
    ///         Consumes PO quantities and receipt IDs (I3). Level -> Financeable.
    function accept(bytes32 id, bytes32 termsHash, uint32 version, bytes calldata buyerSig) external {
        Obligation storage o = _get(id);
        if (o.level != Level.Authenticated) revert WrongLevel(o.level);
        if (termsHash != o.termsHash || version != o.version) revert StaleTerms();

        address signer = ECDSA.recover(acceptanceDigest(id), buyerSig);
        if (signer != orgs[o.buyerOrg].signer) revert BadSignature();

        o.level = Level.Accepted;
        emit Accepted(id, termsHash, version, signer);
        emit LevelChanged(id, Level.Accepted);

        _consumeRefs(id, o.buyerOrg);
        o.level = Level.Verified;
        emit LevelChanged(id, Level.Verified);

        if (o.dueDate <= block.timestamp) revert DueDateInPast();
        o.level = Level.Financeable;
        emit LevelChanged(id, Level.Financeable);
    }

    /// @notice EIP-712 digest the buyer signs for the obligation's current terms.
    function acceptanceDigest(bytes32 id) public view returns (bytes32) {
        Obligation storage o = _get(id);
        return _hashTypedDataV4(
            keccak256(abi.encode(ACCEPTANCE_TYPEHASH, id, o.termsHash, o.version, o.amount, o.dueDate, o.refsHash))
        );
    }

    // ---------------------------------------------------------------- pools / collection

    /// @notice Called by an allow-listed pool inside its atomic fund() (I4, I5).
    function markPledged(bytes32 id, address lender) external returns (address payoutSnapshot) {
        if (!isPool[msg.sender]) revert NotPool();
        Obligation storage o = _get(id);
        if (o.lender != address(0)) revert AlreadyPledged(id, o.lender);
        if (o.level != Level.Financeable || o.dueDate <= block.timestamp) revert NotFinanceable(id);

        Org storage s = orgs[o.supplierOrg];
        // I5: supplier owner, supplier payout, collection destination (the pool) all distinct.
        if (s.payout == address(0) || s.payout == s.signer || s.payout == msg.sender || s.signer == msg.sender) {
            revert AddressesNotDistinct();
        }
        o.lender = lender;
        o.payoutSnapshot = s.payout;
        o.level = Level.Secured;
        emit Pledged(id, lender, s.payout);
        emit LevelChanged(id, Level.Secured);
        return s.payout;
    }

    function markSettled(bytes32 id) external {
        if (!isCollector[msg.sender]) revert NotCollector();
        Obligation storage o = _get(id);
        if (o.level != Level.Secured) revert WrongLevel(o.level);
        o.level = Level.Settled;
        emit LevelChanged(id, Level.Settled);
    }

    // ---------------------------------------------------------------- views

    function getObligation(bytes32 id) external view returns (Obligation memory) {
        return _get(id);
    }

    function pledged(bytes32 id) external view returns (bool) {
        return _obligations[id].lender != address(0);
    }

    function getRefs(bytes32 id)
        external
        view
        returns (bytes32[] memory poLines, uint256[] memory poQtys, bytes32[] memory receipts)
    {
        return (_poLines[id], _poQtys[id], _receipts[id]);
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // ---------------------------------------------------------------- internal

    function _get(bytes32 id) internal view returns (Obligation storage o) {
        o = _obligations[id];
        if (o.level == Level.None) revert UnknownObligation(id);
    }

    function _requireSigner(bytes32 orgId) internal view {
        Org storage org = orgs[orgId];
        if (!org.exists) revert UnknownOrg(orgId);
        if (msg.sender != org.signer) revert NotOrgSigner();
    }

    function _consumeRefs(bytes32 id, bytes32 buyerOrg) internal {
        bytes32[] storage lines = _poLines[id];
        uint256[] storage qtys = _poQtys[id];
        for (uint256 i = 0; i < lines.length; i++) {
            bytes32 line = lines[i];
            if (poOwner[line] != buyerOrg) revert PoLineNotBuyers(line);
            uint256 next = poConsumed[line] + qtys[i];
            if (next > poCapacity[line]) revert PoOverConsumed(line);
            poConsumed[line] = next;
        }
        bytes32[] storage recs = _receipts[id];
        for (uint256 i = 0; i < recs.length; i++) {
            if (receiptUsed[recs[i]]) revert ReceiptReused(recs[i]);
            receiptUsed[recs[i]] = true;
        }
    }
}
