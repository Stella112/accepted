// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

interface IRegistryOrgs {
    function orgs(bytes32 orgId) external view returns (address signer, address payout, bool exists);
}

/// @title PolicyGuard
/// @notice Hard guardrails for ONE funding pool. The LLM agent cannot override these: the pool calls
///         `enforce` inside fund(), and the agent can only dry-run them with `check`.
///
/// Invariants enforced here:
///  G1  Exposure cap per organization ID (economic group): exposure[buyerOrg] + A <= cap(buyerOrg).
///  G2  Liquidity rule: C - A - R - L - P >= 0, where
///        C = pool's liquid token balance (unpaid invoices never count as cash),
///        A = proposed advance,
///        R = reserve = reserveBps * (outstanding + A) / 10_000 (liability-aware: grows with what is lent),
///        L = liabilities due within the horizon (set by owner),
///        P = existing commitments (set by owner, e.g. counter-offers already promised).
///  G3  discountBps <= maximum approved discount the SELLER signed (EIP-712 DiscountCap).
///  G4  advance > ownerThreshold requires the owner's EIP-712 approval of exactly (id, advance, discountBps, memoSeq).
///  G5  Earned authority: advance <= agentLimit[agent]; set and revoked only by the owner, never by volume.
contract PolicyGuard is EIP712 {
    enum Reason {
        OK,
        AGENT_LIMIT, // G5
        EXPOSURE_CAP, // G1
        LIQUIDITY, // G2
        DISCOUNT_ABOVE_SELLER_MAX, // G3
        BAD_SELLER_SIG, // G3
        OWNER_APPROVAL_REQUIRED // G4
    }

    bytes32 public constant DISCOUNT_CAP_TYPEHASH = keccak256("DiscountCap(bytes32 obligationId,uint16 maxDiscountBps)");
    bytes32 public constant OWNER_APPROVAL_TYPEHASH =
        keccak256("OwnerApproval(bytes32 obligationId,uint256 advance,uint16 discountBps,uint64 memoSeq)");

    address public immutable owner; // the human
    IRegistryOrgs public immutable registry;
    address public pool; // set once

    uint256 public defaultGroupCap;
    mapping(bytes32 => uint256) public groupCapOverride; // 0 = use default
    mapping(bytes32 => uint256) public exposure; // outstanding advance per buyer org
    uint256 public outstanding; // total outstanding advances
    uint16 public reserveBps;
    uint256 public liabilities; // L
    uint256 public commitments; // P
    uint256 public ownerThreshold;
    mapping(address => uint256) public agentLimit;

    event PoolSet(address pool);
    event ParamsSet(uint256 defaultGroupCap, uint16 reserveBps, uint256 ownerThreshold);
    event GroupCapSet(bytes32 indexed orgId, uint256 cap);
    event LiquidityInputsSet(uint256 liabilities, uint256 commitments);
    event AgentLimitSet(address indexed agent, uint256 limit);
    event ExposureChanged(bytes32 indexed orgId, uint256 exposure, uint256 outstanding);

    error NotOwner();
    error NotPool();
    error PoolAlreadySet();
    error PolicyViolation(Reason reason);

    struct Request {
        bytes32 obligationId;
        bytes32 buyerOrg;
        bytes32 supplierOrg;
        address agent;
        uint256 advance;
        uint16 discountBps;
        uint64 memoSeq;
        uint256 poolCash; // C
        uint16 maxDiscountBps;
        bytes sellerSig;
        bytes ownerSig;
    }

    constructor(
        address owner_,
        IRegistryOrgs registry_,
        uint256 defaultGroupCap_,
        uint16 reserveBps_,
        uint256 ownerThreshold_
    ) EIP712("AcceptedPolicyGuard", "1") {
        owner = owner_;
        registry = registry_;
        defaultGroupCap = defaultGroupCap_;
        reserveBps = reserveBps_;
        ownerThreshold = ownerThreshold_;
        emit ParamsSet(defaultGroupCap_, reserveBps_, ownerThreshold_);
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    // ------------------------------------------------------------ owner

    /// @notice One-time wiring. Callable by owner only; the guard then serves exactly one pool.
    function setPool(address pool_) external onlyOwner {
        if (pool != address(0)) revert PoolAlreadySet();
        pool = pool_;
        emit PoolSet(pool_);
    }

    function setParams(uint256 defaultGroupCap_, uint16 reserveBps_, uint256 ownerThreshold_) external onlyOwner {
        defaultGroupCap = defaultGroupCap_;
        reserveBps = reserveBps_;
        ownerThreshold = ownerThreshold_;
        emit ParamsSet(defaultGroupCap_, reserveBps_, ownerThreshold_);
    }

    function setGroupCap(bytes32 orgId, uint256 cap) external onlyOwner {
        groupCapOverride[orgId] = cap;
        emit GroupCapSet(orgId, cap);
    }

    function setLiquidityInputs(uint256 liabilities_, uint256 commitments_) external onlyOwner {
        liabilities = liabilities_;
        commitments = commitments_;
        emit LiquidityInputsSet(liabilities_, commitments_);
    }

    /// @notice G5: graduated, capped, revocable (set 0 to revoke). Never changes automatically.
    function setAgentLimit(address agent, uint256 limit) external onlyOwner {
        agentLimit[agent] = limit;
        emit AgentLimitSet(agent, limit);
    }

    // ------------------------------------------------------------ views

    function groupCap(bytes32 orgId) public view returns (uint256) {
        uint256 c = groupCapOverride[orgId];
        return c == 0 ? defaultGroupCap : c;
    }

    /// @notice Largest advance the liquidity rule allows right now for this cash level (agent's counter-offer input).
    function maxAdvanceByLiquidity(uint256 poolCash) public view returns (uint256) {
        // C - A - r*(O+A) - L - P >= 0  =>  A <= (C - r*O - L - P) / (1 + r)
        uint256 fixedOut = (uint256(reserveBps) * outstanding) / 10_000 + liabilities + commitments;
        if (poolCash <= fixedOut) return 0;
        return ((poolCash - fixedOut) * 10_000) / (10_000 + reserveBps);
    }

    function reserveFor(uint256 advance) public view returns (uint256) {
        return (uint256(reserveBps) * (outstanding + advance)) / 10_000;
    }

    function discountCapDigest(bytes32 obligationId, uint16 maxDiscountBps) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(DISCOUNT_CAP_TYPEHASH, obligationId, maxDiscountBps)));
    }

    function ownerApprovalDigest(bytes32 obligationId, uint256 advance, uint16 discountBps, uint64 memoSeq)
        public
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(
            keccak256(abi.encode(OWNER_APPROVAL_TYPEHASH, obligationId, advance, discountBps, memoSeq))
        );
    }

    /// @notice Dry-run used by the agent before acting. Same logic as enforce(), no state change.
    function check(Request calldata r) public view returns (Reason) {
        if (r.advance > agentLimit[r.agent]) return Reason.AGENT_LIMIT;
        if (exposure[r.buyerOrg] + r.advance > groupCap(r.buyerOrg)) return Reason.EXPOSURE_CAP;
        // G2 written as C >= A + R + L + P to avoid underflow
        if (r.poolCash < r.advance + reserveFor(r.advance) + liabilities + commitments) return Reason.LIQUIDITY;
        if (r.discountBps > r.maxDiscountBps) return Reason.DISCOUNT_ABOVE_SELLER_MAX;
        (address sellerSigner,,) = registry.orgs(r.supplierOrg);
        (address s, ECDSA.RecoverError e,) =
            ECDSA.tryRecover(discountCapDigest(r.obligationId, r.maxDiscountBps), r.sellerSig);
        if (e != ECDSA.RecoverError.NoError || s != sellerSigner) return Reason.BAD_SELLER_SIG;
        if (r.advance > ownerThreshold) {
            (address o, ECDSA.RecoverError e2,) = ECDSA.tryRecover(
                ownerApprovalDigest(r.obligationId, r.advance, r.discountBps, r.memoSeq), r.ownerSig
            );
            if (e2 != ECDSA.RecoverError.NoError || o != owner) return Reason.OWNER_APPROVAL_REQUIRED;
        }
        return Reason.OK;
    }

    // ------------------------------------------------------------ pool-only state changes

    function enforce(Request calldata r) external {
        if (msg.sender != pool) revert NotPool();
        Reason why = check(r);
        if (why != Reason.OK) revert PolicyViolation(why);
        exposure[r.buyerOrg] += r.advance;
        outstanding += r.advance;
        emit ExposureChanged(r.buyerOrg, exposure[r.buyerOrg], outstanding);
    }

    function release(bytes32 buyerOrg, uint256 advance) external {
        if (msg.sender != pool) revert NotPool();
        exposure[buyerOrg] -= advance;
        outstanding -= advance;
        emit ExposureChanged(buyerOrg, exposure[buyerOrg], outstanding);
    }
}
