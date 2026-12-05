// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ObligationRegistry} from "../hedera/ObligationRegistry.sol";
import {TestToken} from "../hedera/TestToken.sol";
import {PolicyGuard, IRegistryOrgs} from "../hedera/PolicyGuard.sol";
import {FundingPool, IRegistryPool, ICollectionArm} from "../hedera/FundingPool.sol";
import {Collection, IRegistry} from "../hedera/Collection.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// Test double for the HIP-1215 system contract at 0x16b (etched). Real behaviour verified on testnet in S2.
contract MockHSS {
    bool public capacity = true;
    int64 public rc = 22;
    uint256 public blockedSecond; // simulate one full second
    uint256 public calls;
    uint256 public lastExpiry;
    bytes public lastData;

    function set(bool cap, int64 rc_, uint256 blocked) external {
        capacity = cap;
        rc = rc_;
        blockedSecond = blocked;
    }

    function hasScheduleCapacity(uint256 expiry, uint256) external view returns (bool) {
        return capacity && expiry != blockedSecond && expiry > block.timestamp;
    }

    function scheduleCall(address, uint256 expiry, uint256, uint64, bytes calldata data)
        external
        returns (int64, address)
    {
        calls++;
        lastExpiry = expiry;
        lastData = data;
        return (rc, address(uint160(0x5c4ed + calls)));
    }
}

contract FundingTest is Test {
    ObligationRegistry reg;
    TestToken tok;
    PolicyGuard guard;
    PolicyGuard guard2;
    Collection coll;
    FundingPool pool;
    FundingPool pool2;
    MockHSS hss;

    address admin = makeAddr("admin");
    uint256 ownerPk = 0x0A11CE;
    address owner;
    uint256 agentPk = 0xA6E7;
    address agent = vm.addr(0xA6E7);
    address agent2 = makeAddr("agent2");
    uint256 buyerPk = 0xB0B;
    uint256 sellerPk = 0x5E11;
    address buyer;
    address seller;
    address payout = makeAddr("supplierPayout");

    bytes32 constant BUYER = keccak256("org:buyer");
    bytes32 constant SUPPLIER = keccak256("org:supplier");
    bytes32 constant LINE = keccak256("PO#1");
    bytes32 constant TERMS = keccak256("terms");
    uint256 constant FACE = 10_000e6;
    uint64 due;

    function setUp() public {
        owner = vm.addr(ownerPk);
        buyer = vm.addr(buyerPk);
        seller = vm.addr(sellerPk);
        due = uint64(block.timestamp + 30 days);

        MockHSS impl = new MockHSS();
        vm.etch(address(0x16b), address(impl).code);
        hss = MockHSS(address(0x16b));
        hss.set(true, 22, 0);

        reg = new ObligationRegistry(admin);
        tok = new TestToken(admin);
        coll = new Collection(IRegistry(address(reg)), IERC20(address(tok)), 60, 200, 120);
        guard = new PolicyGuard(owner, IRegistryOrgs(address(reg)), 50_000e6, 1000, 20_000e6);
        pool = new FundingPool(IRegistryPool(address(reg)), guard, ICollectionArm(address(coll)), IERC20(address(tok)), agent);
        guard2 = new PolicyGuard(owner, IRegistryOrgs(address(reg)), 50_000e6, 1000, 20_000e6);
        pool2 = new FundingPool(IRegistryPool(address(reg)), guard2, ICollectionArm(address(coll)), IERC20(address(tok)), agent2);

        vm.startPrank(owner);
        guard.setPool(address(pool));
        guard.setAgentLimit(agent, 30_000e6);
        guard2.setPool(address(pool2));
        guard2.setAgentLimit(agent2, 30_000e6);
        vm.stopPrank();

        vm.startPrank(admin);
        reg.registerOrg(BUYER, buyer, makeAddr("buyerPayout"));
        reg.registerOrg(SUPPLIER, seller, payout);
        reg.setPool(address(pool), true);
        reg.setPool(address(pool2), true);
        reg.setCollector(address(coll), true);
        tok.mint(address(pool), 100_000e6);
        tok.mint(address(pool2), 100_000e6);
        tok.mint(buyer, 100_000e6);
        vm.stopPrank();

        vm.prank(buyer);
        reg.registerPoLine(BUYER, LINE, 1_000_000);
    }

    // ------------------------------------------------------------ helpers

    uint256 nonce;

    function _financeable(uint256 face) internal returns (bytes32 id) {
        nonce++;
        bytes32[] memory lines = new bytes32[](1);
        lines[0] = LINE;
        uint256[] memory q = new uint256[](1);
        q[0] = 1;
        bytes32[] memory recs = new bytes32[](1);
        recs[0] = keccak256(abi.encode("GRN", nonce));
        vm.prank(seller);
        id = reg.register(BUYER, SUPPLIER, keccak256(abi.encode("INV", nonce)), TERMS, face, due, lines, q, recs);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(buyerPk, reg.acceptanceDigest(id));
        reg.accept(id, TERMS, 1, abi.encodePacked(r, s, v));
    }

    function _sellerCap(PolicyGuard g, bytes32 id, uint16 maxBps) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(sellerPk, g.discountCapDigest(id, maxBps));
        return abi.encodePacked(r, s, v);
    }

    function _ownerOk(PolicyGuard g, bytes32 id, uint256 adv, uint16 bps, uint64 seq)
        internal
        view
        returns (bytes memory)
    {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerPk, g.ownerApprovalDigest(id, adv, bps, seq));
        return abi.encodePacked(r, s, v);
    }

    function _fund(bytes32 id, uint256 adv, uint16 bps) internal returns (address) {
        bytes memory cap = _sellerCap(guard, id, 300); // build before prank: it makes an external call
        vm.prank(agent);
        return pool.fund(id, adv, bps, 7, 300, cap, "");
    }

    function _escrow(uint256 amt) internal {
        vm.startPrank(buyer);
        tok.approve(address(coll), amt);
        coll.depositEscrow(BUYER, amt);
        vm.stopPrank();
    }

    // ------------------------------------------------------------ T1 happy path

    function test_T1_fundAndCollect() public {
        bytes32 id = _financeable(FACE);
        uint256 cash0 = pool.cash();
        _fund(id, FACE, 150); // 1.5% discount
        assertEq(tok.balanceOf(payout), FACE - 150e6, "supplier paid advance - discount");
        assertEq(pool.cash(), cash0 - (FACE - 150e6));
        assertTrue(reg.pledged(id));
        assertEq(guard.exposure(BUYER), FACE);
        (,,, uint64 at, address sched,) = coll.arms(id);
        assertEq(at, due + 5, "scheduled after due (Hedera block.timestamp lag)");
        assertTrue(sched != address(0));
        assertEq(hss.lastData(), abi.encodeCall(Collection.collect, (id)));

        _escrow(FACE);
        vm.warp(due);
        coll.collect(id); // what the network does at `due`
        assertEq(pool.cash(), cash0 + 150e6, "pool earns the discount");
        assertEq(pool.totalDiscountEarned(), 150e6);
        assertEq(guard.exposure(BUYER), 0);
        assertEq(uint8(reg.getObligation(id).level), uint8(ObligationRegistry.Level.Settled));
    }

    function test_partialAdvance_remainderToSupplier() public {
        bytes32 id = _financeable(FACE);
        _fund(id, 6_000e6, 100);
        _escrow(FACE);
        vm.warp(due);
        coll.collect(id);
        // 6000 - 60 at funding + 4000 remainder at collection
        assertEq(tok.balanceOf(payout), 5_940e6 + 4_000e6);
    }

    // ------------------------------------------------------------ T6 duplicate pledge

    function test_T6_secondLenderReverts() public {
        bytes32 id = _financeable(FACE);
        _fund(id, FACE, 150);
        bytes memory cap = _sellerCap(guard2, id, 300);
        vm.prank(agent2);
        vm.expectRevert(abi.encodeWithSelector(ObligationRegistry.AlreadyPledged.selector, id, address(pool)));
        pool2.fund(id, FACE, 150, 9, 300, cap, "");
        assertEq(guard2.exposure(BUYER), 0, "reverted atomically: no exposure booked");
    }

    // ------------------------------------------------------------ T9 late fee + retry

    function test_T9_lateFeeAfterShortThenRetry() public {
        bytes32 id = _financeable(FACE);
        _fund(id, FACE, 150);
        vm.warp(due);
        uint256 callsBefore = hss.calls();
        coll.collect(id); // escrow empty -> short, retry scheduled
        assertEq(hss.calls(), callsBefore + 1, "retry scheduled via HIP-1215");
        assertEq(hss.lastExpiry(), due + 120);
        assertTrue(reg.pledged(id));

        _escrow(FACE + 200e6);
        vm.warp(due + 120); // past grace (60s)
        (uint256 face, uint256 fee) = coll.owedNow(id);
        assertEq(face, FACE);
        assertEq(fee, 200e6, "2% late fee");
        uint256 cash0 = pool.cash();
        coll.collect(id);
        assertEq(pool.cash(), cash0 + FACE + 200e6);
        assertEq(pool.totalLateFeesEarned(), 200e6);
    }

    function test_noLateFeeWithinGrace() public {
        bytes32 id = _financeable(FACE);
        _fund(id, FACE, 150);
        vm.warp(due + 60);
        (, uint256 fee) = coll.owedNow(id);
        assertEq(fee, 0);
    }

    function test_retriesCapped() public {
        bytes32 id = _financeable(FACE);
        _fund(id, FACE, 150);
        vm.warp(due);
        for (uint256 i = 0; i < 5; i++) coll.collect(id);
        (,,,,, uint8 retries) = coll.arms(id);
        assertEq(retries, 3);
    }

    function test_capacityBackoff() public {
        hss.set(true, 22, due + 5); // target second is full
        bytes32 id = _financeable(FACE);
        _fund(id, FACE, 150);
        (,,, uint64 at,,) = coll.arms(id);
        assertEq(at, due + 6);
    }

    // ------------------------------------------------------------ guardrails (T3/T4/T5/T8 primitives)

    function test_revert_agentLimit() public {
        vm.prank(owner);
        guard.setAgentLimit(agent, 1_000e6);
        bytes32 id = _financeable(FACE);
        bytes memory cap = _sellerCap(guard, id, 300);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(PolicyGuard.PolicyViolation.selector, PolicyGuard.Reason.AGENT_LIMIT));
        pool.fund(id, FACE, 150, 7, 300, cap, "");
    }

    function test_revert_exposureCapByGroup() public {
        vm.prank(owner);
        guard.setGroupCap(BUYER, 15_000e6);
        bytes32 a = _financeable(FACE);
        _fund(a, FACE, 150);
        bytes32 b = _financeable(FACE);
        assertEq(
            uint8(pool.dryRun(b, FACE, 150, 7, 300, _sellerCap(guard, b, 300), "")),
            uint8(PolicyGuard.Reason.EXPOSURE_CAP)
        );
        bytes memory cap = _sellerCap(guard, b, 300);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(PolicyGuard.PolicyViolation.selector, PolicyGuard.Reason.EXPOSURE_CAP));
        pool.fund(b, FACE, 150, 7, 300, cap, "");
        _fund(b, 5_000e6, 150); // reduced advance fits the cap
    }

    function test_revert_liquidity_andMaxAdvance() public {
        vm.prank(owner);
        guard.setLiquidityInputs(85_000e6, 0); // L leaves 15k; with 10% reserve max A = 15k/1.1
        bytes32 id = _financeable(FACE * 2);
        uint256 maxA = guard.maxAdvanceByLiquidity(pool.cash());
        assertEq(maxA, (uint256(15_000e6) * 10_000) / 11_000);
        bytes memory cap = _sellerCap(guard, id, 300);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(PolicyGuard.PolicyViolation.selector, PolicyGuard.Reason.LIQUIDITY));
        pool.fund(id, 20_000e6, 150, 7, 300, cap, "");
        _fund(id, maxA, 150); // counter-offer size passes
    }

    function test_revert_discountAboveSellerMax() public {
        bytes32 id = _financeable(FACE);
        bytes memory cap = _sellerCap(guard, id, 300);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(PolicyGuard.PolicyViolation.selector, PolicyGuard.Reason.DISCOUNT_ABOVE_SELLER_MAX)
        );
        pool.fund(id, FACE, 301, 7, 300, cap, "");
    }

    function test_revert_badSellerSig_inflatedCap() public {
        bytes32 id = _financeable(FACE);
        bytes memory cap = _sellerCap(guard, id, 300); // seller signed 300
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(PolicyGuard.PolicyViolation.selector, PolicyGuard.Reason.BAD_SELLER_SIG));
        pool.fund(id, FACE, 900, 7, 900, cap, ""); // agent claims 900
    }

    function test_ownerApprovalAboveThreshold() public {
        bytes32 id = _financeable(25_000e6);
        bytes memory cap = _sellerCap(guard, id, 300);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(PolicyGuard.PolicyViolation.selector, PolicyGuard.Reason.OWNER_APPROVAL_REQUIRED)
        );
        pool.fund(id, 25_000e6, 150, 7, 300, cap, "");
        // approval for a different memo seq does not count
        bytes memory wrong = _ownerOk(guard, id, 25_000e6, 150, 8);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(PolicyGuard.PolicyViolation.selector, PolicyGuard.Reason.OWNER_APPROVAL_REQUIRED)
        );
        pool.fund(id, 25_000e6, 150, 7, 300, cap, wrong);
        bytes memory ok = _ownerOk(guard, id, 25_000e6, 150, 7);
        vm.prank(agent);
        pool.fund(id, 25_000e6, 150, 7, 300, cap, ok);
    }

    function test_revert_notAgent() public {
        bytes32 id = _financeable(FACE);
        vm.expectRevert(FundingPool.NotAgent.selector);
        pool.fund(id, FACE, 150, 7, 300, "", "");
    }

    function test_revert_advanceAboveFace() public {
        bytes32 id = _financeable(FACE);
        vm.prank(agent);
        vm.expectRevert(FundingPool.AdvanceAboveFace.selector);
        pool.fund(id, FACE + 1, 150, 7, 300, "", "");
    }

    function test_revert_notFinanceable_atomic() public {
        nonce++;
        bytes32[] memory lines = new bytes32[](1);
        lines[0] = LINE;
        uint256[] memory q = new uint256[](1);
        q[0] = 1;
        vm.prank(seller);
        bytes32 id = reg.register(BUYER, SUPPLIER, keccak256("unaccepted"), TERMS, FACE, due, lines, q, lines);
        bytes memory cap = _sellerCap(guard, id, 300);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(ObligationRegistry.NotFinanceable.selector, id));
        pool.fund(id, FACE, 150, 7, 300, cap, "");
        assertEq(guard.exposure(BUYER), 0);
    }

    function test_revert_scheduleFails_atomic() public {
        hss.set(true, 21, 0); // non-SUCCESS response code
        bytes32 id = _financeable(FACE);
        uint256 cash0 = pool.cash();
        bytes memory cap = _sellerCap(guard, id, 300);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(Collection.ScheduleFailed.selector, int64(21)));
        pool.fund(id, FACE, 150, 7, 300, cap, "");
        assertEq(pool.cash(), cash0);
        assertFalse(reg.pledged(id));
        assertEq(guard.exposure(BUYER), 0);
    }

    function test_revert_noCapacity_atomic() public {
        hss.set(false, 22, 0);
        bytes32 id = _financeable(FACE);
        bytes memory cap = _sellerCap(guard, id, 300);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(Collection.NoScheduleCapacity.selector, due + 5));
        pool.fund(id, FACE, 150, 7, 300, cap, "");
        assertFalse(reg.pledged(id));
    }

    // ------------------------------------------------------------ access control / misc reverts

    function test_revert_arm_notPool() public {
        vm.expectRevert(Collection.NotPool.selector);
        coll.arm(bytes32(0), 1, due);
    }

    function test_revert_arm_twice() public {
        bytes32 id = _financeable(FACE);
        _fund(id, FACE, 150);
        vm.prank(address(pool));
        vm.expectRevert(abi.encodeWithSelector(Collection.AlreadyArmed.selector, id));
        coll.arm(id, FACE, due);
    }

    function test_revert_collect_notArmed() public {
        vm.expectRevert(abi.encodeWithSelector(Collection.NotArmed.selector, bytes32(0)));
        coll.collect(bytes32(0));
    }

    function test_revert_collect_notDue() public {
        bytes32 id = _financeable(FACE);
        _fund(id, FACE, 150);
        vm.expectRevert(abi.encodeWithSelector(Collection.NotDue.selector, due));
        coll.collect(id);
    }

    function test_revert_collect_twice() public {
        bytes32 id = _financeable(FACE);
        _fund(id, FACE, 150);
        _escrow(FACE);
        vm.warp(due);
        coll.collect(id);
        vm.expectRevert(abi.encodeWithSelector(Collection.NotArmed.selector, id));
        coll.collect(id);
    }

    function test_revert_onRepaid_notCollection() public {
        vm.expectRevert(FundingPool.NotCollection.selector);
        pool.onRepaid(bytes32(0), 0);
    }

    function test_revert_onRepaid_unknown() public {
        vm.prank(address(coll));
        vm.expectRevert(abi.encodeWithSelector(FundingPool.UnknownPosition.selector, bytes32(0)));
        pool.onRepaid(bytes32(0), 0);
    }

    function test_revert_guard_enforce_notPool() public {
        PolicyGuard.Request memory r;
        vm.expectRevert(PolicyGuard.NotPool.selector);
        guard.enforce(r);
    }

    function test_revert_guard_release_notPool() public {
        vm.expectRevert(PolicyGuard.NotPool.selector);
        guard.release(BUYER, 1);
    }

    function test_revert_guard_ownerOnly() public {
        vm.expectRevert(PolicyGuard.NotOwner.selector);
        guard.setAgentLimit(agent, 1);
        vm.expectRevert(PolicyGuard.NotOwner.selector);
        guard.setParams(1, 1, 1);
        vm.expectRevert(PolicyGuard.NotOwner.selector);
        guard.setGroupCap(BUYER, 1);
        vm.expectRevert(PolicyGuard.NotOwner.selector);
        guard.setLiquidityInputs(1, 1);
        vm.expectRevert(PolicyGuard.NotOwner.selector);
        guard.setPool(address(1));
    }

    function test_revert_guard_poolSetOnce() public {
        vm.prank(owner);
        vm.expectRevert(PolicyGuard.PoolAlreadySet.selector);
        guard.setPool(address(1));
    }

    function test_revokeAgent() public {
        vm.prank(owner);
        guard.setAgentLimit(agent, 0);
        bytes32 id = _financeable(FACE);
        assertEq(
            uint8(pool.dryRun(id, 1, 150, 7, 300, _sellerCap(guard, id, 300), "")),
            uint8(PolicyGuard.Reason.AGENT_LIMIT)
        );
    }

    // ------------------------------------------------------------ C6 early payment

    function _earlySig(uint256 pk, bytes32 id, uint16 bps, uint64 deadline) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, coll.earlyPaymentDigest(id, bps, deadline));
        return abi.encodePacked(r, s, v);
    }

    function test_earlyPayment_financierAuthorized() public {
        bytes32 id = _financeable(FACE);
        uint256 cash0 = pool.cash();
        _fund(id, FACE, 150);
        _escrow(FACE);
        uint64 dl = due - 1 days;
        bytes memory sig = _earlySig(agentPk, id, 100, dl); // financier gives 1% for early payment
        vm.prank(buyer);
        coll.payEarly(id, 100, dl, sig);
        assertEq(pool.cash(), cash0 + 150e6 - 100e6, "pool keeps spread minus early discount");
        assertEq(coll.escrow(BUYER), 100e6, "buyer kept the discount");
        assertTrue(coll.paidEarly(id));
        assertEq(guard.exposure(BUYER), 0);
        assertEq(uint8(reg.getObligation(id).level), uint8(ObligationRegistry.Level.Settled));
        vm.warp(due + 10);
        vm.expectRevert(abi.encodeWithSelector(Collection.NotArmed.selector, id));
        coll.collect(id); // the pending HIP-1215 schedule finds nothing to do
    }

    function test_revert_earlyPayment_notFinancier() public {
        bytes32 id = _financeable(FACE);
        _fund(id, FACE, 150);
        _escrow(FACE);
        bytes memory sig = _earlySig(buyerPk, id, 100, due - 1); // buyer cannot authorize its own discount
        vm.prank(buyer);
        vm.expectRevert(Collection.BadFinancierSig.selector);
        coll.payEarly(id, 100, due - 1, sig);
    }

    function test_revert_earlyPayment_notBuyer() public {
        bytes32 id = _financeable(FACE);
        _fund(id, FACE, 150);
        _escrow(FACE);
        bytes memory sig = _earlySig(agentPk, id, 100, due - 1);
        vm.prank(seller);
        vm.expectRevert(Collection.NotBuyer.selector);
        coll.payEarly(id, 100, due - 1, sig);
    }

    function test_revert_earlyPayment_afterDueOrDeadline() public {
        bytes32 id = _financeable(FACE);
        _fund(id, FACE, 150);
        _escrow(FACE);
        uint64 dl = uint64(block.timestamp + 1 hours);
        bytes memory sig = _earlySig(agentPk, id, 100, dl);
        vm.warp(dl + 1);
        vm.prank(buyer);
        vm.expectRevert(Collection.TooLate.selector);
        coll.payEarly(id, 100, dl, sig);
    }

    function test_revert_earlyPayment_discountAboveAdvance() public {
        bytes32 id = _financeable(FACE);
        _fund(id, 1_000e6, 150); // partial: advance 1,000 on 10,000 face
        _escrow(FACE);
        bytes memory sig = _earlySig(agentPk, id, 2000, due - 1); // 2,000 discount > 1,000 advance
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(Collection.DiscountTooLarge.selector, 2_000e6, 1_000e6));
        coll.payEarly(id, 2000, due - 1, sig);
    }

    function test_revert_earlyPayment_escrowShort() public {
        bytes32 id = _financeable(FACE);
        _fund(id, FACE, 150);
        _escrow(1_000e6);
        bytes memory sig = _earlySig(agentPk, id, 100, due - 1);
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(Collection.EscrowShort.selector, 9_900e6, 1_000e6));
        coll.payEarly(id, 100, due - 1, sig);
    }
}
