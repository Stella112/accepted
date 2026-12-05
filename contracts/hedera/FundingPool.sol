// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {PolicyGuard} from "./PolicyGuard.sol";

interface IRegistryPool {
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
    function markPledged(bytes32 id, address lender) external returns (address payoutSnapshot);
}

interface ICollectionArm {
    function arm(bytes32 id, uint256 advance, uint64 dueDate) external returns (address scheduleAddress);
}

/// @title FundingPool
/// @notice One lender's pool (agent-funded in the demo, fixed maturities). The agent calls fund();
///         everything below happens in ONE Hedera transaction and reverts together:
///           1. PolicyGuard.enforce  (exposure cap, liquidity rule, seller max discount, owner approval, agent limit)
///           2. registry.markPledged (level must be Financeable; reverts if ANY lender already pledged)
///           3. transfer advance - discount to the supplier payout SNAPSHOT
///           4. Collection.arm       (HIP-1215 scheduleCall for the due date; reverts if not SUCCESS)
///         The memo's HCS sequence number is bound into the Funded event (and into the owner approval).
contract FundingPool {
    using SafeERC20 for IERC20;

    IRegistryPool public immutable registry;
    PolicyGuard public immutable guard;
    ICollectionArm public immutable collection;
    IERC20 public immutable token;
    address public immutable agent; // the underwriter allowed to call fund()

    struct Position {
        bytes32 buyerOrg;
        uint256 advance;
        uint256 discount;
        uint64 memoSeq;
        bool open;
    }

    mapping(bytes32 => Position) public positions;
    uint256 public totalDiscountEarned;
    uint256 public totalLateFeesEarned;

    event Funded(
        bytes32 indexed id,
        uint256 advance,
        uint16 discountBps,
        uint256 discount,
        uint256 paidToSupplier,
        address payout,
        uint64 memoSeq,
        address scheduleAddress
    );
    event Repaid(bytes32 indexed id, uint256 received, uint256 lateFee);

    error NotAgent();
    error NotCollection();
    error AdvanceAboveFace();
    error UnknownPosition(bytes32 id);

    constructor(IRegistryPool registry_, PolicyGuard guard_, ICollectionArm collection_, IERC20 token_, address agent_) {
        registry = registry_;
        guard = guard_;
        collection = collection_;
        token = token_;
        agent = agent_;
    }

    function cash() public view returns (uint256) {
        return token.balanceOf(address(this));
    }

    /// @notice Build the guard request exactly as fund() will, so the agent's dry-run matches enforcement.
    function policyRequest(
        bytes32 id,
        uint256 advance,
        uint16 discountBps,
        uint64 memoSeq,
        uint16 maxDiscountBps,
        bytes calldata sellerSig,
        bytes calldata ownerSig
    ) public view returns (PolicyGuard.Request memory r) {
        IRegistryPool.Obligation memory o = registry.getObligation(id);
        r = PolicyGuard.Request({
            obligationId: id,
            buyerOrg: o.buyerOrg,
            supplierOrg: o.supplierOrg,
            agent: agent,
            advance: advance,
            discountBps: discountBps,
            memoSeq: memoSeq,
            poolCash: cash(),
            maxDiscountBps: maxDiscountBps,
            sellerSig: sellerSig,
            ownerSig: ownerSig
        });
    }

    /// @notice Agent's guardrail dry-run (G1..G5). Returns PolicyGuard.Reason.
    function dryRun(
        bytes32 id,
        uint256 advance,
        uint16 discountBps,
        uint64 memoSeq,
        uint16 maxDiscountBps,
        bytes calldata sellerSig,
        bytes calldata ownerSig
    ) external view returns (PolicyGuard.Reason) {
        return guard.check(policyRequest(id, advance, discountBps, memoSeq, maxDiscountBps, sellerSig, ownerSig));
    }

    function fund(
        bytes32 id,
        uint256 advance,
        uint16 discountBps,
        uint64 memoSeq,
        uint16 maxDiscountBps,
        bytes calldata sellerSig,
        bytes calldata ownerSig
    ) external returns (address scheduleAddress) {
        if (msg.sender != agent) revert NotAgent();
        IRegistryPool.Obligation memory o = registry.getObligation(id);
        if (advance > o.amount) revert AdvanceAboveFace();

        // 1. guardrails (state: exposure += advance)
        guard.enforce(policyRequest(id, advance, discountBps, memoSeq, maxDiscountBps, sellerSig, ownerSig));
        // 2. pledge lock across all lenders + payout snapshot
        address payout = registry.markPledged(id, address(this));
        // 3. pay supplier the discounted advance
        uint256 discount = (advance * discountBps) / 10_000;
        uint256 toSupplier = advance - discount;
        positions[id] = Position(o.buyerOrg, advance, discount, memoSeq, true);
        token.safeTransfer(payout, toSupplier);
        // 4. HIP-1215 scheduled collection on the due date
        scheduleAddress = collection.arm(id, advance, o.dueDate);

        emit Funded(id, advance, discountBps, discount, toSupplier, payout, memoSeq, scheduleAddress);
    }

    /// @notice Collection reports repayment; pool books revenue and frees exposure.
    uint256 public totalEarlyDiscountGiven; // net spread = totalDiscountEarned - totalEarlyDiscountGiven

    function onRepaid(bytes32 id, uint256 received) external {
        if (msg.sender != address(collection)) revert NotCollection();
        Position storage p = positions[id];
        if (!p.open) revert UnknownPosition(id);
        p.open = false;
        // received > advance: late fee; received < advance: financier-authorized early-payment discount (C6)
        uint256 lateFee = received > p.advance ? received - p.advance : 0;
        uint256 earlyGiven = received < p.advance ? p.advance - received : 0;
        totalDiscountEarned += p.discount;
        totalLateFeesEarned += lateFee;
        totalEarlyDiscountGiven += earlyGiven;
        guard.release(p.buyerOrg, p.advance);
        emit Repaid(id, received, lateFee);
    }
}
