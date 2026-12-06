// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ObligationRegistry} from "../hedera/ObligationRegistry.sol";
import {ObligationExtensions} from "../hedera/ObligationExtensions.sol";
import {TestToken} from "../hedera/TestToken.sol";

contract ObligationExtensionsTest is Test {
    ObligationRegistry reg;
    ObligationExtensions ext;
    TestToken tok;

    address admin = makeAddr("admin");
    uint256 buyerPk = 0xB0B;
    uint256 supplierPk = 0x5E11;
    uint256 v1Pk = 0xA11CE;
    uint256 v2Pk = 0xB0B0B;
    uint256 agentPk = 0xA6E;
    address buyer;
    address supplier;
    address agent;
    address supplierPayout = makeAddr("supplierPayout");
    address lenderA = makeAddr("lenderA");
    address lenderB = makeAddr("lenderB");
    address lenderC = makeAddr("lenderC");
    address pool = makeAddr("pool");

    bytes32 constant BUYER = keccak256("org:buyer");
    bytes32 constant SUPPLIER = keccak256("org:supplier");
    bytes32 constant TERMS = keccak256("terms-v1");
    bytes32 constant LINE = keccak256("PO-1#1");
    uint256 constant T = 1e6;
    uint64 due;
    uint256 nonce = 1;

    function setUp() public {
        buyer = vm.addr(buyerPk);
        supplier = vm.addr(supplierPk);
        agent = vm.addr(agentPk);
        reg = new ObligationRegistry(admin);
        tok = new TestToken(address(this));
        ext = new ObligationExtensions(reg, tok, admin);
        due = uint64(block.timestamp + 30 days);
        vm.startPrank(admin);
        reg.registerOrg(BUYER, buyer, makeAddr("buyerPayout"));
        reg.registerOrg(SUPPLIER, supplier, supplierPayout);
        reg.setPool(pool, true);
        ext.setVerifier(vm.addr(v1Pk), true, 1);
        vm.stopPrank();
        vm.prank(buyer);
        reg.registerPoLine(BUYER, LINE, 1_000_000);
        address[4] memory ls = [lenderA, lenderB, lenderC, buyer];
        for (uint256 i; i < ls.length; i++) {
            tok.mint(ls[i], 100_000 * T);
            vm.prank(ls[i]);
            tok.approve(address(ext), type(uint256).max);
        }
    }

    // ------------------------------------------------------------ helpers

    function _arr(bytes32 a) internal pure returns (bytes32[] memory r) { r = new bytes32[](1); r[0] = a; }
    function _arr(uint256 a) internal pure returns (uint256[] memory r) { r = new uint256[](1); r[0] = a; }

    function _accepted(bytes32 ref, uint256 amount) internal returns (bytes32 id) {
        vm.prank(supplier);
        id = reg.register(BUYER, SUPPLIER, ref, TERMS, amount, due, _arr(LINE), _arr(uint256(1)), _arr(keccak256(abi.encode(ref))));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(buyerPk, reg.acceptanceDigest(id));
        reg.accept(id, TERMS, 1, abi.encodePacked(r, s, v));
    }

    function _cert(uint32 version, uint256 cap) internal returns (ObligationExtensions.AuthorizationCertificate memory c) {
        c = ObligationExtensions.AuthorizationCertificate({
            organizationId: BUYER, ensNode: keccak256("acme"), approvedPayoutAccount: makeAddr("buyerPayout"),
            authorizedAgent: agent, mandateHash: keccak256("mandate"), mandateVersion: version, maxTotalCommitments: cap,
            sourceChainId: 11155111, sourceBlockHash: keccak256("blk"), destinationChainId: block.chainid,
            destinationContract: address(ext), validUntil: uint64(block.timestamp + 1 days), nonce: nonce++
        });
    }

    function _sig(uint256 pk, ObligationExtensions.AuthorizationCertificate memory c) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, ext.certDigest(c));
        return abi.encodePacked(r, s, v);
    }

    function _one(bytes memory s) internal pure returns (bytes[] memory a) { a = new bytes[](1); a[0] = s; }

    function _certify(uint32 version, uint256 cap) internal {
        ObligationExtensions.AuthorizationCertificate memory c = _cert(version, cap);
        ext.submitCertificate(c, _one(_sig(v1Pk, c)));
    }

    function _quote(address lender, bytes32 id, uint256 face, uint256 adv) internal returns (uint256 q) {
        vm.prank(lender);
        q = ext.openQuote(id, face, adv, uint64(block.timestamp + 1 hours));
    }

    // ------------------------------------------------------------ X1 certificates

    function test_certificateAccepted() public {
        _certify(1, 5_000 * T);
        assertTrue(ext.isAuthorized(BUYER, agent));
        assertFalse(ext.isAuthorized(BUYER, makeAddr("other")));
    }

    function test_revert_cert_wrongDestination() public {
        ObligationExtensions.AuthorizationCertificate memory c = _cert(1, 1);
        c.destinationContract = address(0xdead);
        bytes[] memory s = _one(_sig(v1Pk, c));
        vm.expectRevert(ObligationExtensions.WrongDestination.selector);
        ext.submitCertificate(c, s);
    }

    function test_revert_cert_expired() public {
        ObligationExtensions.AuthorizationCertificate memory c = _cert(1, 1);
        c.validUntil = uint64(block.timestamp);
        bytes[] memory s = _one(_sig(v1Pk, c));
        vm.expectRevert(ObligationExtensions.CertExpired.selector);
        ext.submitCertificate(c, s);
    }

    function test_revert_cert_replay() public {
        ObligationExtensions.AuthorizationCertificate memory c = _cert(1, 1);
        bytes[] memory s = _one(_sig(v1Pk, c));
        ext.submitCertificate(c, s);
        vm.expectRevert(ObligationExtensions.NonceUsed.selector);
        ext.submitCertificate(c, s);
    }

    function test_revert_cert_unknownVerifier() public {
        ObligationExtensions.AuthorizationCertificate memory c = _cert(1, 1);
        bytes[] memory s = _one(_sig(0xBAD, c));
        vm.expectRevert(abi.encodeWithSelector(ObligationExtensions.NotEnoughVerifiers.selector, 0, 1));
        ext.submitCertificate(c, s);
    }

    function test_cert_thresholdTwo_duplicateNotCounted() public {
        vm.prank(admin);
        ext.setVerifier(vm.addr(v2Pk), true, 2);
        ObligationExtensions.AuthorizationCertificate memory c = _cert(1, 1);
        bytes[] memory dup = new bytes[](2);
        dup[0] = _sig(v1Pk, c);
        dup[1] = _sig(v1Pk, c);
        vm.expectRevert(abi.encodeWithSelector(ObligationExtensions.NotEnoughVerifiers.selector, 1, 2));
        ext.submitCertificate(c, dup);
        (uint256 a, uint256 b) = vm.addr(v1Pk) < vm.addr(v2Pk) ? (v1Pk, v2Pk) : (v2Pk, v1Pk);
        bytes[] memory two = new bytes[](2);
        two[0] = _sig(a, c);
        two[1] = _sig(b, c);
        ext.submitCertificate(c, two);
        assertTrue(ext.isAuthorized(BUYER, agent));
    }

    function test_revocation_voidsOldVersion() public {
        _certify(1, 5_000 * T);
        vm.prank(admin);
        ext.revokeBelow(BUYER, 2);
        assertFalse(ext.isAuthorized(BUYER, agent));
        ObligationExtensions.AuthorizationCertificate memory c = _cert(1, 1);
        bytes[] memory s = _one(_sig(v1Pk, c));
        vm.expectRevert(abi.encodeWithSelector(ObligationExtensions.VersionRevoked.selector, 1, 2));
        ext.submitCertificate(c, s);
        _certify(2, 5_000 * T);
        assertTrue(ext.isAuthorized(BUYER, agent));
    }

    function test_revert_revoke_notAdmin() public {
        vm.expectRevert(ObligationExtensions.NotAdmin.selector);
        ext.revokeBelow(BUYER, 2);
    }

    // ------------------------------------------------------------ X2 mandate capacity

    function test_capacity_5000_4000_1000() public {
        _certify(1, 5_000 * T);
        bytes32 a = _accepted("A", 4_000 * T);
        bytes32 b = _accepted("B", 4_000 * T);
        vm.prank(agent);
        ext.reserveCapacity(a);
        assertEq(ext.available(BUYER), 1_000 * T);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(ObligationExtensions.CapacityExceeded.selector, 4_000 * T, 1_000 * T));
        ext.reserveCapacity(b);
    }

    function test_revert_capacity_notAgent_andDouble() public {
        _certify(1, 5_000 * T);
        bytes32 a = _accepted("A", 1_000 * T);
        vm.expectRevert(ObligationExtensions.NotAuthorizedAgent.selector);
        ext.reserveCapacity(a);
        vm.startPrank(agent);
        ext.reserveCapacity(a);
        vm.expectRevert(ObligationExtensions.AlreadyReserved.selector);
        ext.reserveCapacity(a);
        vm.stopPrank();
    }

    // ------------------------------------------------------------ X3/X4 quotes and partial assignment

    function test_partialAssignment_600_300_then100left() public {
        bytes32 id = _accepted("P", 1_000 * T);
        uint256 qa = _quote(lenderA, id, 600 * T, 582 * T);
        uint256 qb = _quote(lenderB, id, 300 * T, 291 * T);
        vm.startPrank(supplier);
        ext.acceptQuote(qa);
        ext.acceptQuote(qb);
        vm.stopPrank();
        assertEq(ext.assignedFace(id), 900 * T);
        assertEq(ext.remainingFace(id), 100 * T);
        assertEq(tok.balanceOf(supplierPayout), 873 * T);
        vm.prank(lenderC);
        vm.expectRevert(abi.encodeWithSelector(ObligationExtensions.FaceExceeded.selector, 500 * T, 100 * T));
        ext.openQuote(id, 500 * T, 485 * T, uint64(block.timestamp + 1 hours));
    }

    function test_openQuote_holdsFace_andEscrowsAdvance() public {
        bytes32 id = _accepted("Q", 1_000 * T);
        _quote(lenderA, id, 800 * T, 776 * T);
        assertEq(ext.remainingFace(id), 200 * T);
        assertEq(tok.balanceOf(address(ext)), 776 * T);
    }

    function test_expireQuote_refundsLender() public {
        bytes32 id = _accepted("E", 1_000 * T);
        uint256 before = tok.balanceOf(lenderA);
        uint256 q = _quote(lenderA, id, 500 * T, 485 * T);
        vm.expectRevert(ObligationExtensions.QuoteNotExpired.selector);
        ext.expireQuote(q);
        vm.warp(block.timestamp + 2 hours);
        vm.prank(supplier);
        vm.expectRevert(ObligationExtensions.QuoteExpiredErr.selector);
        ext.acceptQuote(q);
        ext.expireQuote(q);
        assertEq(tok.balanceOf(lenderA), before);
        assertEq(ext.remainingFace(id), 1_000 * T);
    }

    function test_revert_quote_badTerms_and_notSupplier() public {
        bytes32 id = _accepted("B", 1_000 * T);
        vm.prank(lenderA);
        vm.expectRevert(ObligationExtensions.BadQuote.selector);
        ext.openQuote(id, 100 * T, 200 * T, uint64(block.timestamp + 1 hours)); // advance > face
        uint256 q = _quote(lenderA, id, 100 * T, 97 * T);
        vm.prank(lenderB);
        vm.expectRevert(ObligationExtensions.NotSupplier.selector);
        ext.acceptQuote(q);
    }

    function test_revert_quote_pledgedInV4Pool() public {
        bytes32 id = _accepted("V4", 1_000 * T);
        vm.prank(pool);
        reg.markPledged(id, pool);
        vm.prank(lenderA);
        vm.expectRevert(ObligationExtensions.FullyPledgedElsewhere.selector);
        ext.openQuote(id, 100 * T, 97 * T, uint64(block.timestamp + 1 hours));
    }

    function test_revert_quote_notAccepted() public {
        vm.prank(supplier);
        bytes32 id = reg.register(BUYER, SUPPLIER, "N", TERMS, 1_000 * T, due, _arr(LINE), _arr(uint256(1)), _arr(keccak256("rN")));
        vm.prank(lenderA);
        vm.expectRevert(ObligationExtensions.NotFinanceable.selector);
        ext.openQuote(id, 100 * T, 97 * T, uint64(block.timestamp + 1 hours));
    }

    // ------------------------------------------------------------ settlement

    function test_settle_paysEachAssignee_releasesCapacity() public {
        _certify(1, 5_000 * T);
        bytes32 id = _accepted("S", 1_000 * T);
        vm.prank(agent);
        ext.reserveCapacity(id);
        uint256 qa = _quote(lenderA, id, 600 * T, 582 * T);
        uint256 qb = _quote(lenderB, id, 400 * T, 388 * T);
        vm.startPrank(supplier);
        ext.acceptQuote(qa);
        ext.acceptQuote(qb);
        vm.stopPrank();
        uint256 a0 = tok.balanceOf(lenderA);
        uint256 b0 = tok.balanceOf(lenderB);
        vm.prank(buyer);
        ext.settle(id);
        assertEq(tok.balanceOf(lenderA) - a0, 600 * T);
        assertEq(tok.balanceOf(lenderB) - b0, 400 * T);
        assertEq(ext.available(BUYER), 5_000 * T);
        vm.prank(buyer);
        vm.expectRevert(ObligationExtensions.AlreadySettled.selector);
        ext.settle(id);
    }

    function test_revert_settle_nothingAssigned() public {
        bytes32 id = _accepted("Z", 1_000 * T);
        vm.prank(buyer);
        vm.expectRevert(ObligationExtensions.NothingAssigned.selector);
        ext.settle(id);
    }

    // ------------------------------------------------------------ X5 disputes

    function test_dispute_freezes_andNeedsBothParties() public {
        bytes32 id = _accepted("D", 1_000 * T);
        uint256 q = _quote(lenderA, id, 500 * T, 485 * T);
        vm.prank(supplier);
        ext.acceptQuote(q);
        vm.prank(buyer);
        ext.openDispute(id, keccak256("short delivery"));
        assertTrue(ext.frozen(id));
        vm.prank(lenderB);
        vm.expectRevert(ObligationExtensions.Frozen.selector);
        ext.openQuote(id, 100 * T, 97 * T, uint64(block.timestamp + 1 hours));
        vm.prank(buyer);
        vm.expectRevert(ObligationExtensions.Frozen.selector);
        ext.settle(id);
        // a dispute cannot erase an existing assignment
        vm.prank(buyer);
        vm.expectRevert(ObligationExtensions.CannotCancelAssigned.selector);
        ext.voteResolution(id, ObligationExtensions.Resolution.Cancel, bytes32(0));
        vm.prank(buyer);
        ext.voteResolution(id, ObligationExtensions.Resolution.Resume, keccak256("credit note"));
        assertTrue(ext.frozen(id)); // one vote is not enough
        vm.prank(supplier);
        ext.voteResolution(id, ObligationExtensions.Resolution.Resume, keccak256("credit note"));
        assertFalse(ext.frozen(id));
        assertEq(ext.getAssignments(id).length, 1);
    }

    function test_dispute_cancel_releasesCapacity() public {
        _certify(1, 5_000 * T);
        bytes32 id = _accepted("C", 2_000 * T);
        vm.prank(agent);
        ext.reserveCapacity(id);
        vm.prank(supplier);
        ext.openDispute(id, keccak256("wrong goods"));
        vm.prank(buyer);
        ext.voteResolution(id, ObligationExtensions.Resolution.Cancel, keccak256("refund"));
        vm.prank(supplier);
        ext.voteResolution(id, ObligationExtensions.Resolution.Cancel, keccak256("refund"));
        assertTrue(ext.cancelled(id));
        assertEq(ext.available(BUYER), 5_000 * T);
    }

    function test_revert_dispute_notParty_andMismatchedVotes() public {
        bytes32 id = _accepted("M", 1_000 * T);
        vm.prank(lenderA);
        vm.expectRevert(ObligationExtensions.NotParty.selector);
        ext.openDispute(id, bytes32(0));
        vm.prank(buyer);
        vm.expectRevert(ObligationExtensions.NotFrozen.selector);
        ext.voteResolution(id, ObligationExtensions.Resolution.Resume, bytes32(0));
        vm.prank(buyer);
        ext.openDispute(id, bytes32(0));
        vm.prank(buyer);
        ext.voteResolution(id, ObligationExtensions.Resolution.Resume, keccak256("a"));
        vm.prank(supplier);
        ext.voteResolution(id, ObligationExtensions.Resolution.Resume, keccak256("b"));
        assertTrue(ext.frozen(id));
    }
}
