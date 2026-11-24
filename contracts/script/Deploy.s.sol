// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {PrevuOracle} from "../src/PrevuOracle.sol";
import {PrevuAggregator} from "../src/PrevuAggregator.sol";
import {ReplayAggregator} from "../src/demo/ReplayAggregator.sol";
import {TestToken} from "../src/demo/TestToken.sol";
import {DemoLendingVault} from "../src/demo/DemoLendingVault.sol";

/// @notice Deploys the Base Sepolia demo: PrevuOracle, and for each stock a labelled stand-in token, a replay of its
///         official feed and a lower-band PrevuAggregator; plus two demo vaults on one stock, one reading the replayed
///         official feed and one reading Prevu. Testnet only. Writes addresses to deployments/<chainid>.json.
/// Usage: forge script script/Deploy.s.sol --rpc-url base_sepolia --broadcast --account <keystore name>
///        (or set PRIVATE_KEY in .env.local instead of --account). PUBLISHER optionally names a separate publisher.
contract Deploy is Script {
    string[10] internal SYMBOLS = ["AAPL", "AMZN", "GOOGL", "META", "MSFT", "MSTR", "NVDA", "SNDK", "SPCX", "TSLA"];
    string internal constant DEMO = "MSTR";
    /// Estimates older than this are not served (the publisher posts every 30 minutes).
    uint256 internal constant MAX_ESTIMATE_AGE = 3 hours;
    /// The official feeds' 24 h heartbeat plus 2 h grace: the bound a lender uses on the official feed while open.
    uint256 internal constant OFFICIAL_MAX_AGE = 26 hours;
    /// The adapters refuse to price unless the window schedule reaches this far ahead (the publisher keeps it synced).
    uint256 internal constant SCHEDULE_HORIZON = 7 days;

    function run() external {
        require(block.chainid != 8453, "testnet only");
        uint256 key = vm.envOr("PRIVATE_KEY", uint256(0));
        if (key != 0) vm.startBroadcast(key);
        else vm.startBroadcast(); // signer from --account / --sender
        (, address me,) = vm.readCallers();
        address publisher = vm.envOr("PUBLISHER", me);
        PrevuOracle oracle = new PrevuOracle(me, publisher);
        TestToken usdc = new TestToken("Prevu test USDC", "tUSDC", 6, me);
        string memory json = "deploy";
        vm.serializeAddress(json, "oracle", address(oracle));
        vm.serializeAddress(json, "usdc", address(usdc));
        vm.serializeAddress(json, "publisher", publisher);

        for (uint256 i; i < SYMBOLS.length; i++) {
            string memory s = SYMBOLS[i];
            TestToken token = new TestToken(string.concat("Prevu test ", s), string.concat("t", s), 8, me);
            ReplayAggregator feed =
                new ReplayAggregator(8, string.concat("Coinbase ", s, " (replay of Base mainnet rounds)"), me);
            oracle.addAsset(address(token), feed);
            PrevuAggregator lower = new PrevuAggregator(
                oracle, address(token), PrevuAggregator.Kind.Lower, MAX_ESTIMATE_AGE, SCHEDULE_HORIZON
            );
            PrevuAggregator fair = new PrevuAggregator(
                oracle, address(token), PrevuAggregator.Kind.Fair, MAX_ESTIMATE_AGE, SCHEDULE_HORIZON
            );
            string memory obj = s;
            vm.serializeAddress(obj, "token", address(token));
            vm.serializeAddress(obj, "officialReplay", address(feed));
            vm.serializeAddress(obj, "prevuFair", address(fair));
            string memory entry = vm.serializeAddress(obj, "prevuLower", address(lower));

            if (keccak256(bytes(s)) == keccak256(bytes(DEMO))) {
                DemoLendingVault frozen = new DemoLendingVault(token, usdc, feed, 7_000, 7_500, 90 hours);
                DemoLendingVault prevu = new DemoLendingVault(token, usdc, lower, 7_000, 7_500, OFFICIAL_MAX_AGE);
                usdc.mint(address(frozen), 10_000_000e6);
                usdc.mint(address(prevu), 10_000_000e6);
                vm.serializeAddress(json, "vaultFrozenFeed", address(frozen));
                vm.serializeAddress(json, "vaultPrevu", address(prevu));
            }
            json = "deploy";
            vm.serializeString(json, s, entry);
        }
        string memory out = vm.serializeUint(json, "chainId", block.chainid);
        vm.stopBroadcast();

        string memory path = vm.envOr("DEPLOY_OUT", string.concat("deployments/", vm.toString(block.chainid), ".json"));
        vm.writeJson(out, path);
        console2.log("oracle", address(oracle));
    }
}
