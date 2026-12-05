// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
/// Phase 0 spike S3: a CONTRACT that writes an ENS text record on an ENSv2 PermissionedResolver.
/// setText(bytes dnsName,string,string) per docs.ens.domains/ensv2/permissioned-resolver;
/// selector 0xc7279f88 confirmed present in the PermissionedResolverImpl bytecode on Sepolia.
contract EnsTextWriter {
    function write(address resolver, bytes calldata dnsName, string calldata key, string calldata value) external {
        (bool ok, bytes memory err) = resolver.call(abi.encodeWithSignature("setText(bytes,string,string)", dnsName, key, value));
        if (!ok) assembly { revert(add(err, 32), mload(err)) }
    }
}
