// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// HIP-1215 system contract (address 0x16b verified by live call in Phase 0, docs/TRUTH.md).
/// Signatures from hip-1215.md; selectors 0xdfb4a999 / 0x6f5bfde8 checked with `cast sig`.
interface IHederaScheduleService {
    function hasScheduleCapacity(uint256 expirySecond, uint256 gasLimit) external view returns (bool);
    function scheduleCall(address to, uint256 expirySecond, uint256 gasLimit, uint64 value, bytes calldata callData)
        external
        returns (int64 responseCode, address scheduleAddress);
}

interface IRegistry {
    struct Obligation {
        bytes32 buyerOrg;
        bytes32 supplierOrg;
        bytes32 buyerReference;
        bytes32 termsHash;
        uint32 version;
        uint256 amount;
        uint64 dueDate;
        bytes32 refsHash;
        uint8 level;
        address lender;
        address payoutSnapshot;
    }

    function getObligation(bytes32 id) external view returns (Obligation memory);
    function isPool(address pool) external view returns (bool);
    function markSettled(bytes32 id) external;
    function orgs(bytes32 orgId) external view returns (address signer, address payout, bool exists);
}

interface IPoolAgent {
    function agent() external view returns (address);
}

interface IPoolRepaid {
    function onRepaid(bytes32 id, uint256 received) external;
}

/// @title Collection
/// @notice The HIP-1215 scheduled callee. A pool arms a collection inside its atomic fund(); on the
///         due date the Hedera network itself calls collect(id) (no keeper). collect() pulls from the
///         buyer's pre-funded escrow (DEMO: builder-funded test tokens), repays the lender pool
///         (advance + late fee), pays the remainder of face value to the supplier payout SNAPSHOT.
///
/// Invariants:
///  C1  collect() pays out at most once per obligation (status Collected is terminal).
///  C2  Late fee applies only when collection happens after dueDate + grace.
///  C3  If escrow is short, nothing moves; the shortfall is recorded and a retry is scheduled
///      (best effort) so the late-fee path also runs via HIP-1215.
///  C4  Arming fails (and so the whole fund() reverts) if no schedule capacity is found within the
///      backoff window or scheduleCall does not return SUCCESS (22).
///  C5  collect() is permissionless (anyone may trigger it after the due date) so a missed schedule
///      can never trap funds; this doubles as the documented keeper fallback.
///  C6  Early payment: before the due date the BUYER (its registered org signer) may repay from escrow at a
///      discount, but only with an EIP-712 EarlyPayment authorization signed by the FINANCIER (the funding
///      pool's agent). The discount comes out of the financier's repayment only (never below zero), so the
///      supplier's remainder is unchanged. Terminal like C1; the pending schedule then finds NotArmed.
contract Collection is EIP712 {
    using SafeERC20 for IERC20;

    IHederaScheduleService public constant HSS = IHederaScheduleService(address(0x16b));
    int64 public constant HEDERA_SUCCESS = 22;

    enum Status {
        None,
        Armed,
        Collected
    }

    struct Arm {
        address pool;
        uint256 advance;
        Status status;
        uint64 scheduledFor;
        address scheduleAddress;
        uint8 retries;
    }

    IRegistry public immutable registry;
    IERC20 public immutable token;
    uint64 public immutable graceSecs;
    uint16 public immutable lateFeeBps;
    uint64 public immutable retryDelaySecs;
    uint8 public constant MAX_RETRIES = 3;
    uint8 public constant CAPACITY_PROBES = 10; // backoff: try dueDate, +1s, +2s ... +9s
    /// Must cover a nested scheduleCall on the short/retry path (~1.4M gas, S2). 600k ran out of gas on
    /// testnet (RetryScheduleFailed, 593,154 gas used). Hedera charges >= 80% of the limit, so ~3 HBAR/run.
    uint256 public constant COLLECT_GAS = 2_000_000;
    /// Hedera's block.timestamp is the START of the record block (~2s window), so a call executed at
    /// consensus second `due` can see block.timestamp < due. Verified on testnet: schedule fired at
    /// 1796471343.079 inside block starting 1796471341.649 and collect() reverted NotDue. Schedule later.
    uint64 public constant SCHEDULE_LAG_SECS = 5;

    mapping(bytes32 => Arm) public arms;
    mapping(bytes32 => uint256) public escrow; // buyerOrg => tokens (DEMO: builder-funded)

    event EscrowDeposited(bytes32 indexed buyerOrg, address from, uint256 amount);
    event Armed(bytes32 indexed id, address indexed pool, uint64 scheduledFor, address scheduleAddress);
    event Collected(
        bytes32 indexed id, uint256 face, uint256 lateFee, uint256 toPool, uint256 toSupplier, address caller
    );
    event CollectionShort(bytes32 indexed id, uint256 owed, uint256 escrowBalance, uint8 retries);
    event RetryScheduled(bytes32 indexed id, uint64 at, address scheduleAddress);
    event RetryScheduleFailed(bytes32 indexed id, uint64 at);

    error NotPool();
    error AlreadyArmed(bytes32 id);
    error NoScheduleCapacity(uint64 from);
    error ScheduleFailed(int64 responseCode);
    error NotArmed(bytes32 id);
    error NotDue(uint64 dueDate);
    error NotBuyer();
    error TooLate();
    error BadFinancierSig();
    error DiscountTooLarge(uint256 discount, uint256 advance);
    error EscrowShort(uint256 needed, uint256 balance);

    bytes32 public constant EARLY_PAYMENT_TYPEHASH =
        keccak256("EarlyPayment(bytes32 obligationId,uint16 discountBps,uint64 deadline)");
    mapping(bytes32 => bool) public paidEarly;

    event EarlyPaid(bytes32 indexed id, uint256 face, uint256 discount, uint256 toPool, uint256 toSupplier, address financier);

    constructor(IRegistry registry_, IERC20 token_, uint64 graceSecs_, uint16 lateFeeBps_, uint64 retryDelaySecs_)
        EIP712("AcceptedCollection", "1")
    {
        registry = registry_;
        token = token_;
        graceSecs = graceSecs_;
        lateFeeBps = lateFeeBps_;
        retryDelaySecs = retryDelaySecs_;
    }

    /// @notice HBAR to pay for schedules (the scheduling contract is the payer, verified in S2).
    receive() external payable {}

    function depositEscrow(bytes32 buyerOrg, uint256 amount) external {
        token.safeTransferFrom(msg.sender, address(this), amount);
        escrow[buyerOrg] += amount;
        emit EscrowDeposited(buyerOrg, msg.sender, amount);
    }

    /// @notice Called by an allow-listed pool inside fund(). Reverts => whole funding reverts (C4).
    function arm(bytes32 id, uint256 advance, uint64 dueDate) external returns (address scheduleAddress) {
        if (!registry.isPool(msg.sender)) revert NotPool();
        if (arms[id].status != Status.None) revert AlreadyArmed(id);
        uint64 at = _findCapacity(dueDate + SCHEDULE_LAG_SECS);
        if (at == 0) revert NoScheduleCapacity(dueDate + SCHEDULE_LAG_SECS);
        int64 rc;
        (rc, scheduleAddress) = HSS.scheduleCall(address(this), at, COLLECT_GAS, 0, abi.encodeCall(this.collect, (id)));
        if (rc != HEDERA_SUCCESS) revert ScheduleFailed(rc);
        arms[id] = Arm(msg.sender, advance, Status.Armed, at, scheduleAddress, 0);
        emit Armed(id, msg.sender, at, scheduleAddress);
    }

    /// @notice What collect() would charge right now: face and late fee (C2).
    function owedNow(bytes32 id) public view returns (uint256 face, uint256 lateFee) {
        IRegistry.Obligation memory o = registry.getObligation(id);
        face = o.amount;
        if (block.timestamp > uint256(o.dueDate) + graceSecs) lateFee = (face * lateFeeBps) / 10_000;
    }

    function collect(bytes32 id) external {
        Arm storage a = arms[id];
        if (a.status != Status.Armed) revert NotArmed(id);
        IRegistry.Obligation memory o = registry.getObligation(id);
        if (block.timestamp < o.dueDate) revert NotDue(o.dueDate);

        (uint256 face, uint256 lateFee) = owedNow(id);
        uint256 owed = face + lateFee;
        uint256 bal = escrow[o.buyerOrg];
        if (bal < owed) {
            // C3: move nothing, record, try to re-arm via HIP-1215.
            emit CollectionShort(id, owed, bal, a.retries);
            if (a.retries < MAX_RETRIES) {
                a.retries += 1;
                _scheduleRetry(id);
            }
            return;
        }

        a.status = Status.Collected; // C1 (effects before interactions)
        escrow[o.buyerOrg] = bal - owed;
        uint256 toPool = a.advance + lateFee;
        uint256 toSupplier = face - a.advance; // FUND_PARTIAL leaves a remainder for the supplier
        token.safeTransfer(a.pool, toPool);
        if (toSupplier > 0) token.safeTransfer(o.payoutSnapshot, toSupplier);
        registry.markSettled(id);
        IPoolRepaid(a.pool).onRepaid(id, toPool);
        emit Collected(id, face, lateFee, toPool, toSupplier, msg.sender);
    }

    function earlyPaymentDigest(bytes32 id, uint16 discountBps, uint64 deadline) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(EARLY_PAYMENT_TYPEHASH, id, discountBps, deadline)));
    }

    /// @notice C6: buyer repays before the due date at a financier-authorized discount.
    function payEarly(bytes32 id, uint16 discountBps, uint64 deadline, bytes calldata financierSig) external {
        Arm storage a = arms[id];
        if (a.status != Status.Armed) revert NotArmed(id);
        IRegistry.Obligation memory o = registry.getObligation(id);
        (address buyerSigner,,) = registry.orgs(o.buyerOrg);
        if (msg.sender != buyerSigner) revert NotBuyer();
        if (block.timestamp >= o.dueDate || block.timestamp > deadline) revert TooLate();
        address financier = IPoolAgent(a.pool).agent();
        if (ECDSA.recover(earlyPaymentDigest(id, discountBps, deadline), financierSig) != financier) {
            revert BadFinancierSig();
        }
        uint256 face = o.amount;
        uint256 discount = (face * discountBps) / 10_000;
        if (discount > a.advance) revert DiscountTooLarge(discount, a.advance);
        uint256 paid = face - discount;
        uint256 bal = escrow[o.buyerOrg];
        if (bal < paid) revert EscrowShort(paid, bal);

        a.status = Status.Collected;
        paidEarly[id] = true;
        escrow[o.buyerOrg] = bal - paid;
        uint256 toPool = a.advance - discount;
        uint256 toSupplier = face - a.advance;
        token.safeTransfer(a.pool, toPool);
        if (toSupplier > 0) token.safeTransfer(o.payoutSnapshot, toSupplier);
        registry.markSettled(id);
        IPoolRepaid(a.pool).onRepaid(id, toPool);
        emit EarlyPaid(id, face, discount, toPool, toSupplier, financier);
    }

    function _findCapacity(uint64 from) internal view returns (uint64) {
        if (from <= block.timestamp) from = uint64(block.timestamp) + 1;
        for (uint64 i = 0; i < CAPACITY_PROBES; i++) {
            if (HSS.hasScheduleCapacity(from + i, COLLECT_GAS)) return from + i;
        }
        return 0;
    }

    function _scheduleRetry(bytes32 id) internal {
        uint64 at = _findCapacity(uint64(block.timestamp) + retryDelaySecs);
        if (at == 0) {
            emit RetryScheduleFailed(id, uint64(block.timestamp) + retryDelaySecs);
            return;
        }
        try HSS.scheduleCall(address(this), at, COLLECT_GAS, 0, abi.encodeCall(this.collect, (id))) returns (
            int64 rc, address sched
        ) {
            if (rc == HEDERA_SUCCESS) {
                arms[id].scheduledFor = at;
                arms[id].scheduleAddress = sched;
                emit RetryScheduled(id, at, sched);
            } else {
                emit RetryScheduleFailed(id, at);
            }
        } catch {
            emit RetryScheduleFailed(id, at);
        }
    }
}
