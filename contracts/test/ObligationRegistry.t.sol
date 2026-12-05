// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ObligationRegistry} from "../hedera/ObligationRegistry.sol";
import {TestToken} from "../hedera/TestToken.sol";

contract ObligationRegistryTest is Test {
    ObligationRegistry reg;

    address admin = makeAddr("admin");
    uint256 buyerPk = 0xB0B;
    uint256 supplierPk = 0x5E11;
    address buyer;
    address supplier;
    address supplierPayout = makeAddr("supplierPayout");
    address pool = makeAddr("pool");
    address pool2 = makeAddr("pool2");
    address collector = makeAddr("collector");

    bytes32 constant BUYER = keccak256("org:buyer");
    bytes32 constant SUPPLIER = keccak256("org:supplier");
    bytes32 constant REF = keccak256("PO-1001/INV-1");
    bytes32 constant TERMS = keccak256("terms-v1");
    bytes32 constant LINE = keccak256("PO-1001#1");
    bytes32 constant RECEIPT = keccak256("GRN-77");

    uint64 due;

    function setUp() public {
        buyer = vm.addr(buyerPk);
        supplier = vm.addr(supplierPk);
        reg = new ObligationRegistry(admin);
        due = uint64(block.timestamp + 30 days);

        vm.startPrank(admin);
        reg.registerOrg(BUYER, buyer, makeAddr("buyerPayout"));
        reg.registerOrg(SUPPLIER, supplier, supplierPayout);
        reg.setPool(pool, true);
        reg.setPool(pool2, true);
        reg.setCollector(collector, true);
        vm.stopPrank();

        vm.prank(buyer);
        reg.registerPoLine(BUYER, LINE, 100);
    }

    // ------------------------------------------------------------ helpers

    function _arr(bytes32 a) internal pure returns (bytes32[] memory r) {
        r = new bytes32[](1);
        r[0] = a;
    }

    function _arr(uint256 a) internal pure returns (uint256[] memory r) {
        r = new uint256[](1);
        r[0] = a;
    }

    function _register(bytes32 ref, uint256 qty, bytes32 receipt) internal returns (bytes32 id) {
        vm.prank(supplier);
        id = reg.register(BUYER, SUPPLIER, ref, TERMS, 10_000e6, due, _arr(LINE), _arr(qty), _arr(receipt));
    }

    function _sign(uint256 pk, bytes32 id) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, reg.acceptanceDigest(id));
        return abi.encodePacked(r, s, v);
    }

    function _accepted() internal returns (bytes32 id) {
        id = _register(REF, 60, RECEIPT);
        reg.accept(id, TERMS, 1, _sign(buyerPk, id));
    }

    // ------------------------------------------------------------ happy path

    function test_canonicalId() public {
        bytes32 id = _register(REF, 60, RECEIPT);
        assertEq(id, keccak256(abi.encode(BUYER, SUPPLIER, REF)));
        assertEq(uint8(reg.getObligation(id).level), uint8(ObligationRegistry.Level.Authenticated));
    }

    function test_acceptHappyPath() public {
        bytes32 id = _accepted();
        ObligationRegistry.Obligation memory o = reg.getObligation(id);
        assertEq(uint8(o.level), uint8(ObligationRegistry.Level.Financeable));
        assertEq(reg.poConsumed(LINE), 60);
        assertTrue(reg.receiptUsed(RECEIPT));
    }

    function test_pledgeAndSettle() public {
        bytes32 id = _accepted();
        vm.prank(pool);
        address snap = reg.markPledged(id, pool);
        assertEq(snap, supplierPayout);
        assertTrue(reg.pledged(id));
        assertEq(reg.getObligation(id).payoutSnapshot, supplierPayout);
        vm.prank(collector);
        reg.markSettled(id);
        assertEq(uint8(reg.getObligation(id).level), uint8(ObligationRegistry.Level.Settled));
    }

    function test_reviseBumpsVersionAndVoidsOldSignature() public {
        bytes32 id = _register(REF, 60, RECEIPT);
        bytes memory oldSig = _sign(buyerPk, id);
        vm.prank(supplier);
        reg.revise(id, keccak256("terms-v2"), 9_000e6, due);
        assertEq(reg.getObligation(id).version, 2);
        // old signature over v1 terms: stale terms
        vm.expectRevert(ObligationRegistry.StaleTerms.selector);
        reg.accept(id, TERMS, 1, oldSig);
        // old signature presented against v2 terms: digest differs -> bad signature
        vm.expectRevert(ObligationRegistry.BadSignature.selector);
        reg.accept(id, keccak256("terms-v2"), 2, oldSig);
        reg.accept(id, keccak256("terms-v2"), 2, _sign(buyerPk, id));
    }

    // ------------------------------------------------------------ revert paths

    function test_revert_registerOrg_notAdmin() public {
        vm.expectRevert(ObligationRegistry.NotAdmin.selector);
        reg.registerOrg(keccak256("x"), address(1), address(2));
    }

    function test_revert_registerOrg_exists() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(ObligationRegistry.OrgExists.selector, BUYER));
        reg.registerOrg(BUYER, address(1), address(2));
    }

    function test_revert_registerOrg_signerEqualsPayout() public {
        vm.prank(admin);
        vm.expectRevert(ObligationRegistry.AddressesNotDistinct.selector);
        reg.registerOrg(keccak256("x"), address(1), address(1));
    }

    function test_setOrgPayout_snapshotUnaffected() public {
        bytes32 id = _accepted();
        vm.prank(pool);
        reg.markPledged(id, pool);
        address newPayout = makeAddr("newPayout");
        vm.prank(admin);
        reg.setOrgPayout(SUPPLIER, newPayout);
        (, address payout,) = reg.orgs(SUPPLIER);
        assertEq(payout, newPayout);
        assertEq(reg.getObligation(id).payoutSnapshot, supplierPayout);
    }

    function test_revert_setOrgPayout_notAdmin() public {
        vm.expectRevert(ObligationRegistry.NotAdmin.selector);
        reg.setOrgPayout(SUPPLIER, address(7));
    }

    function test_revert_setOrgPayout_unknown() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(ObligationRegistry.UnknownOrg.selector, bytes32(0)));
        reg.setOrgPayout(bytes32(0), address(7));
    }

    function test_revert_setOrgPayout_isSigner() public {
        vm.prank(admin);
        vm.expectRevert(ObligationRegistry.AddressesNotDistinct.selector);
        reg.setOrgPayout(SUPPLIER, supplier);
    }

    function test_revert_setPool_notAdmin() public {
        vm.expectRevert(ObligationRegistry.NotAdmin.selector);
        reg.setPool(address(9), true);
    }

    function test_revert_setCollector_notAdmin() public {
        vm.expectRevert(ObligationRegistry.NotAdmin.selector);
        reg.setCollector(address(9), true);
    }

    function test_revert_poLine_notSigner() public {
        vm.expectRevert(ObligationRegistry.NotOrgSigner.selector);
        reg.registerPoLine(BUYER, keccak256("l2"), 1);
    }

    function test_revert_poLine_exists() public {
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(ObligationRegistry.PoLineExists.selector, LINE));
        reg.registerPoLine(BUYER, LINE, 1);
    }

    function test_revert_register_notSupplierSigner() public {
        vm.prank(buyer);
        vm.expectRevert(ObligationRegistry.NotOrgSigner.selector);
        reg.register(BUYER, SUPPLIER, REF, TERMS, 1, due, _arr(LINE), _arr(uint256(1)), _arr(RECEIPT));
    }

    function test_revert_register_unknownSupplierOrg() public {
        bytes32 ghost = keccak256("ghost");
        vm.expectRevert(abi.encodeWithSelector(ObligationRegistry.UnknownOrg.selector, ghost));
        reg.register(BUYER, ghost, REF, TERMS, 1, due, _arr(LINE), _arr(uint256(1)), _arr(RECEIPT));
    }

    function test_revert_register_unknownBuyerOrg() public {
        bytes32 ghost = keccak256("ghost");
        vm.prank(supplier);
        vm.expectRevert(abi.encodeWithSelector(ObligationRegistry.UnknownOrg.selector, ghost));
        reg.register(ghost, SUPPLIER, REF, TERMS, 1, due, _arr(LINE), _arr(uint256(1)), _arr(RECEIPT));
    }

    function test_revert_register_badRefs() public {
        vm.prank(supplier);
        vm.expectRevert(ObligationRegistry.BadRefs.selector);
        reg.register(BUYER, SUPPLIER, REF, TERMS, 1, due, _arr(LINE), new uint256[](0), _arr(RECEIPT));
    }

    function test_revert_register_dueInPast() public {
        vm.prank(supplier);
        vm.expectRevert(ObligationRegistry.DueDateInPast.selector);
        reg.register(
            BUYER, SUPPLIER, REF, TERMS, 1, uint64(block.timestamp), _arr(LINE), _arr(uint256(1)), _arr(RECEIPT)
        );
    }

    function test_revert_register_duplicateId() public {
        bytes32 id = _register(REF, 10, RECEIPT);
        vm.prank(supplier);
        vm.expectRevert(abi.encodeWithSelector(ObligationRegistry.AlreadyRegistered.selector, id));
        reg.register(BUYER, SUPPLIER, REF, TERMS, 1, due, _arr(LINE), _arr(uint256(1)), _arr(RECEIPT));
    }

    function test_revert_revise_notSupplier() public {
        bytes32 id = _register(REF, 10, RECEIPT);
        vm.expectRevert(ObligationRegistry.NotOrgSigner.selector);
        reg.revise(id, TERMS, 1, due);
    }

    function test_revert_revise_afterAccept() public {
        bytes32 id = _accepted();
        vm.prank(supplier);
        vm.expectRevert(
            abi.encodeWithSelector(ObligationRegistry.WrongLevel.selector, ObligationRegistry.Level.Financeable)
        );
        reg.revise(id, TERMS, 1, due);
    }

    function test_revert_revise_dueInPast() public {
        bytes32 id = _register(REF, 10, RECEIPT);
        vm.prank(supplier);
        vm.expectRevert(ObligationRegistry.DueDateInPast.selector);
        reg.revise(id, TERMS, 1, uint64(block.timestamp));
    }

    function test_revert_unknownObligation() public {
        bytes32 id = keccak256("nope");
        vm.expectRevert(abi.encodeWithSelector(ObligationRegistry.UnknownObligation.selector, id));
        reg.accept(id, TERMS, 1, "");
    }

    function test_revert_accept_twice() public {
        bytes32 id = _accepted();
        bytes memory sig = _sign(buyerPk, id);
        vm.expectRevert(
            abi.encodeWithSelector(ObligationRegistry.WrongLevel.selector, ObligationRegistry.Level.Financeable)
        );
        reg.accept(id, TERMS, 1, sig);
    }

    function test_revert_accept_wrongSigner() public {
        bytes32 id = _register(REF, 10, RECEIPT);
        bytes memory sig = _sign(supplierPk, id); // supplier forging buyer acceptance
        vm.expectRevert(ObligationRegistry.BadSignature.selector);
        reg.accept(id, TERMS, 1, sig);
    }

    function test_revert_accept_poOverConsumed() public {
        bytes32 a = _register(REF, 60, RECEIPT);
        reg.accept(a, TERMS, 1, _sign(buyerPk, a));
        bytes32 b = _register(keccak256("INV-2"), 50, keccak256("GRN-78")); // 60+50 > 100
        bytes memory sig = _sign(buyerPk, b);
        vm.expectRevert(abi.encodeWithSelector(ObligationRegistry.PoOverConsumed.selector, LINE));
        reg.accept(b, TERMS, 1, sig);
    }

    function test_revert_accept_receiptReused() public {
        bytes32 a = _register(REF, 10, RECEIPT);
        reg.accept(a, TERMS, 1, _sign(buyerPk, a));
        bytes32 b = _register(keccak256("INV-2"), 10, RECEIPT);
        bytes memory sig = _sign(buyerPk, b);
        vm.expectRevert(abi.encodeWithSelector(ObligationRegistry.ReceiptReused.selector, RECEIPT));
        reg.accept(b, TERMS, 1, sig);
    }

    function test_revert_accept_poLineNotBuyers() public {
        bytes32 foreignLine = keccak256("someone-else#1");
        vm.prank(supplier);
        bytes32 id = reg.register(
            BUYER, SUPPLIER, REF, TERMS, 1, due, _arr(foreignLine), _arr(uint256(1)), _arr(RECEIPT)
        );
        bytes memory sig = _sign(buyerPk, id);
        vm.expectRevert(abi.encodeWithSelector(ObligationRegistry.PoLineNotBuyers.selector, foreignLine));
        reg.accept(id, TERMS, 1, sig);
    }

    function test_revert_accept_pastDue() public {
        bytes32 id = _register(REF, 10, RECEIPT);
        bytes memory sig = _sign(buyerPk, id);
        vm.warp(due);
        vm.expectRevert(ObligationRegistry.DueDateInPast.selector);
        reg.accept(id, TERMS, 1, sig);
    }

    function test_revert_markPledged_notPool() public {
        bytes32 id = _accepted();
        vm.expectRevert(ObligationRegistry.NotPool.selector);
        reg.markPledged(id, address(this));
    }

    /// T6 core: second lender's pledge reverts.
    function test_revert_markPledged_duplicate() public {
        bytes32 id = _accepted();
        vm.prank(pool);
        reg.markPledged(id, pool);
        vm.prank(pool2);
        vm.expectRevert(abi.encodeWithSelector(ObligationRegistry.AlreadyPledged.selector, id, pool));
        reg.markPledged(id, pool2);
    }

    function test_revert_markPledged_notFinanceable() public {
        bytes32 id = _register(REF, 10, RECEIPT);
        vm.prank(pool);
        vm.expectRevert(abi.encodeWithSelector(ObligationRegistry.NotFinanceable.selector, id));
        reg.markPledged(id, pool);
    }

    function test_revert_markPledged_pastDue() public {
        bytes32 id = _accepted();
        vm.warp(due);
        vm.prank(pool);
        vm.expectRevert(abi.encodeWithSelector(ObligationRegistry.NotFinanceable.selector, id));
        reg.markPledged(id, pool);
    }

    function test_revert_markPledged_payoutIsPool() public {
        // supplier whose payout == the pool (collection destination): I5 violation
        uint256 pk = 0xABC;
        bytes32 org = keccak256("org:sneaky");
        vm.prank(admin);
        reg.registerOrg(org, vm.addr(pk), pool);
        vm.prank(vm.addr(pk));
        bytes32 id = reg.register(BUYER, org, REF, TERMS, 1, due, _arr(LINE), _arr(uint256(1)), _arr(RECEIPT));
        reg.accept(id, TERMS, 1, _sign(buyerPk, id));
        vm.prank(pool);
        vm.expectRevert(ObligationRegistry.AddressesNotDistinct.selector);
        reg.markPledged(id, pool);
    }

    function test_revert_markSettled_notCollector() public {
        bytes32 id = _accepted();
        vm.expectRevert(ObligationRegistry.NotCollector.selector);
        reg.markSettled(id);
    }

    function test_revert_markSettled_notSecured() public {
        bytes32 id = _accepted();
        vm.prank(collector);
        vm.expectRevert(
            abi.encodeWithSelector(ObligationRegistry.WrongLevel.selector, ObligationRegistry.Level.Financeable)
        );
        reg.markSettled(id);
    }

    // ------------------------------------------------------------ TestToken

    function test_token_mintOnlyOwner() public {
        TestToken t = new TestToken(admin);
        assertEq(t.decimals(), 6);
        vm.prank(admin);
        t.mint(address(this), 5e6);
        assertEq(t.balanceOf(address(this)), 5e6);
        vm.expectRevert();
        t.mint(address(this), 1);
    }
}
