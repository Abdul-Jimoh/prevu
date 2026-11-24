// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Deploy} from "../script/Deploy.s.sol";
import {PrevuAggregator} from "../src/PrevuAggregator.sol";
import {DemoLendingVault} from "../src/demo/DemoLendingVault.sol";

/// Runs the real deploy script and checks the settings it wires up.
contract DeployTest is Test {
    function test_deployScriptSettings() public {
        vm.setEnv("PRIVATE_KEY", "0x2a");
        vm.setEnv("DEPLOY_OUT", "deployments/test.json"); // leave a real local deployment record alone
        new Deploy().run();
        string memory j = vm.readFile("deployments/test.json");
        DemoLendingVault frozen = DemoLendingVault(vm.parseJsonAddress(j, ".vaultFrozenFeed"));
        DemoLendingVault prevu = DemoLendingVault(vm.parseJsonAddress(j, ".vaultPrevu"));
        PrevuAggregator lower = PrevuAggregator(vm.parseJsonAddress(j, ".MSTR.prevuLower"));
        assertEq(address(prevu.priceFeed()), address(lower));
        assertEq(address(frozen.priceFeed()), vm.parseJsonAddress(j, ".MSTR.officialReplay"));
        assertEq(prevu.maxPriceAge(), 26 hours);
        assertEq(frozen.maxPriceAge(), 90 hours);
        assertEq(prevu.maxLtvBps(), 7_000);
        assertEq(prevu.liquidationLtvBps(), 7_500);
        assertEq(lower.maxEstimateAge(), 3 hours);
        assertEq(lower.scheduleHorizon(), 7 days);
        assertEq(uint256(lower.kind()), uint256(PrevuAggregator.Kind.Lower));
    }
}
