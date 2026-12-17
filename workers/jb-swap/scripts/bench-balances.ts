// bun scripts/bench-balances.ts [path to baseline JSON]
// Local deterministic RPC and price responses. Exercise viem multicalls for the full catalog.
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
	custom,
	decodeFunctionData,
	encodeAbiParameters,
	encodeFunctionResult,
	multicall3Abi,
} from "viem";
import { relayTokens } from "../src/lib/relay/token-list";
import { clearTokenPriceCache } from "../src/lib/relay/currencies";

const reference =
	process.argv[2] && JSON.parse(readFileSync(process.argv[2], "utf8"));
const wallet = "0x742d35Cc6634C0532925a3b844Bc454e4438f44e";
const funded = new Set([1, 8453, 42161, 10, 137]);
let calls = 0,
	prices = 0,
	active = 0,
	maxActive = 0,
	start = 0,
	firstPrice = 0;
mock.module("../src/lib/relay/balance-transport", () => ({
	balanceTransport: (chainId: number) =>
		custom({
			async request({ method, params }) {
				calls++;
				// One slow chain with no holdings, as is common in multichain scans.
				await Bun.sleep(chainId === 7777777 ? 500 : 100 + (chainId % 70));
				if (method === "eth_getBalance") return "0x0";
				assert.equal(method, "eth_call");
				const decoded = decodeFunctionData({
					abi: multicall3Abi,
					data: params[0].data,
				});
				assert.equal(decoded.functionName, "aggregate3");
				const results = decoded.args[0].map(({ target, callData }) => {
					const token = relayTokens.find(
						(t) =>
							t.chainId === chainId &&
							t.address.toLowerCase() === target.toLowerCase(),
					);
					const amount = funded.has(chainId)
						? callData.startsWith("0x4d2301cc")
							? 10n ** 17n
							: token?.symbol === "USDC"
								? 30n * 10n ** BigInt(token.decimals)
								: 0n
						: 0n;
					return {
						success: true,
						returnData: encodeAbiParameters([{ type: "uint256" }], [amount]),
					};
				});
				return encodeFunctionResult({
					abi: multicall3Abi,
					functionName: "aggregate3",
					result: results,
				});
			},
		}),
}));
globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
	const url = new URL(String(input));
	assert.equal(url.pathname, "/currencies/token/price");
	if (!prices++) firstPrice = performance.now() - start;
	maxActive = Math.max(maxActive, ++active);
	await Bun.sleep(120);
	--active;
	return Response.json({
		price: url.searchParams.get("address") === "0x" + "0".repeat(40) ? 1800 : 1,
	});
}, globalThis.fetch);
const { fetchEvmHeldTokens } = await import("../src/lib/relay/balances");
let output;
const runs = [];
for (let i = 0; i <= 7; i++) {
	clearTokenPriceCache();
	calls = prices = maxActive = firstPrice = 0;
	start = performance.now();
	const held = await fetchEvmHeldTokens(wallet, relayTokens);
	const time = performance.now() - start;
	const result = { held, calls, prices };
	assert(held.length >= 8);
	assert.equal(prices, held.length);
	assert(maxActive <= 6);
	output ??= result;
	assert.deepEqual(result, reference?.output ?? output);
	console.error({ time, firstPrice, calls, prices, maxActive });
	if (i) runs.push(Math.round(time * 10) / 10);
}
console.log(
	JSON.stringify({ runs: runs.sort((a, b) => a - b), output }, null, 2),
);
