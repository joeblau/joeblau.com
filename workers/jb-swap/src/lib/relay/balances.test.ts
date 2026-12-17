import { describe, expect, test } from "bun:test";
import { encodeAbiParameters, encodeFunctionResult, multicall3Abi } from "viem";

import type { TokenRow } from "@/lib/token-row";

import { fetchEvmHeldTokens } from "./balances";
import { clearTokenPriceCache } from "./currencies";

const TEST_USER = "0x742d35Cc6634C0532925a3b844Bc454e4438f44e";
const ZORA_USDC = "0xCccCCccc7021b32EBb4e8C08314bD62F7c653EC4";

const ZORA_CATALOG: TokenRow[] = [
	{
		name: "Ether",
		symbol: "ETH",
		chain: "Zora",
		chainId: 7777777,
		address: "0x0000000000000000000000000000000000000000",
		logo: "https://assets.relay.link/icons/7777777/light.png",
		amount: "0",
		usd: "$0",
		decimals: 18,
		vmType: "evm",
	},
	{
		name: "USD Coin",
		symbol: "USDC",
		chain: "Zora",
		chainId: 7777777,
		address: ZORA_USDC,
		logo: "https://assets.relay.link/icons/usdc.png",
		amount: "0",
		usd: "$0",
		decimals: 6,
		vmType: "evm",
	},
];

describe("fetchEvmHeldTokens Multicall3 native batching", () => {
	test("prices fast chains before slower RPCs finish and retains chain order on ties", async () => {
		clearTokenPriceCache();
		const originalFetch = globalThis.fetch;
		const events: string[] = [];
		let releaseLinea!: () => void;
		const priceStarted = new Promise<void>((resolve) => {
			releaseLinea = resolve;
		});

		try {
			globalThis.fetch = Object.assign(
				async (input: RequestInfo | URL, init?: RequestInit) => {
					const url = new URL(String(input));
					if (url.pathname === "/currencies/token/price") {
						events.push(`price ${url.searchParams.get("chainId")}`);
						releaseLinea();
						return Response.json({ price: 2000 });
					}
					if (url.hostname === "linea-rpc.publicnode.com") {
						// Bound the wait so a sequential implementation fails cleanly.
						await Promise.race([priceStarted, Bun.sleep(1000)]);
						events.push("Linea balance");
					} else if (url.hostname !== "rpc.zora.energy") {
						return new Response(null, { status: 503 });
					}

					const payload = JSON.parse(String(init?.body));
					const respond = ({ id }: { id: number }) => ({
						id,
						jsonrpc: "2.0",
						result: "0xde0b6b3a7640000",
					});
					return Response.json(
						Array.isArray(payload) ? payload.map(respond) : respond(payload),
					);
				},
				originalFetch,
			);

			const held = await fetchEvmHeldTokens(TEST_USER, []);
			expect(events).toEqual(["price 7777777", "Linea balance", "price 59144"]);
			expect(held.map((t) => [t.chainId, t.usd])).toEqual([
				[59144, "$2,000.00"],
				[7777777, "$2,000.00"],
			]);
		} finally {
			globalThis.fetch = originalFetch;
			clearTokenPriceCache();
		}
	});

	test("folds native balance into Multicall3 aggregate3 without issuing eth_getBalance", async () => {
		clearTokenPriceCache();
		const originalFetch = globalThis.fetch;
		const zoraMethods: string[] = [];

		try {
			globalThis.fetch = Object.assign(
				async (input: RequestInfo | URL, init?: RequestInit) => {
					const url = String(input);
					if (url.includes("api.relay.link/currencies/token/price")) {
						const isUsdc = url.toLowerCase().includes(ZORA_USDC.toLowerCase());
						return Response.json({ price: isUsdc ? 1 : 3000 });
					}
					if (url.includes("rpc.zora.energy")) {
						const payload = JSON.parse(String(init?.body));
						const respond = ({ id, method }: { id: number; method: string }) => {
							zoraMethods.push(method);
							if (method === "eth_call") {
								// Slot 0: USDC balanceOf = 250 USDC (6 decimals)
								// Slot 1: Multicall3 getEthBalance = 0.5 ETH (18 decimals)
								const usdcData = encodeAbiParameters(
									[{ type: "uint256" }],
									[250_000_000n],
								);
								const ethData = encodeAbiParameters(
									[{ type: "uint256" }],
									[500_000_000_000_000_000n],
								);
								const result = encodeFunctionResult({
									abi: multicall3Abi,
									functionName: "aggregate3",
									result: [
										{ success: true, returnData: usdcData },
										{ success: true, returnData: ethData },
									],
								});
								return { id, jsonrpc: "2.0", result };
							}
							return { id, jsonrpc: "2.0", result: "0x0" };
						};
						return Response.json(
							Array.isArray(payload) ? payload.map(respond) : respond(payload),
						);
					}
					return new Response(null, { status: 503 });
				},
				originalFetch,
			);

			const held = await fetchEvmHeldTokens(TEST_USER, ZORA_CATALOG);
			expect(zoraMethods).toEqual(["eth_call"]);
			expect(held.map((t) => `${t.symbol}:${t.amount}`)).toEqual([
				"ETH:0.5",
				"USDC:250",
			]);
			expect(held[0].priceUsd).toBe(3000);
			expect(held[0].usd).toBe("$1,500.00");
			expect(held[1].priceUsd).toBe(1);
			expect(held[1].usd).toBe("$250.00");
		} finally {
			globalThis.fetch = originalFetch;
			clearTokenPriceCache();
		}
	});

	test("falls back to eth_getBalance when Multicall3 fails", async () => {
		clearTokenPriceCache();
		const originalFetch = globalThis.fetch;
		const zoraMethods: string[] = [];

		try {
			globalThis.fetch = Object.assign(
				async (input: RequestInfo | URL, init?: RequestInit) => {
					const url = String(input);
					if (url.includes("api.relay.link/currencies/token/price")) {
						return Response.json({ price: 2000 });
					}
					if (url.includes("rpc.zora.energy")) {
						const payload = JSON.parse(String(init?.body));
						const respond = ({ id, method }: { id: number; method: string }) => {
							zoraMethods.push(method);
							if (method === "eth_call") {
								return {
									id,
									jsonrpc: "2.0",
									error: { code: -32000, message: "multicall reverted" },
								};
							}
							if (method === "eth_getBalance") {
								// 1 ETH = 0xde0b6b3a7640000
								return { id, jsonrpc: "2.0", result: "0xde0b6b3a7640000" };
							}
							return { id, jsonrpc: "2.0", result: "0x0" };
						};
						return Response.json(
							Array.isArray(payload) ? payload.map(respond) : respond(payload),
						);
					}
					return new Response(null, { status: 503 });
				},
				originalFetch,
			);

			const held = await fetchEvmHeldTokens(TEST_USER, ZORA_CATALOG);
			expect(zoraMethods).toContain("eth_call");
			expect(zoraMethods).toContain("eth_getBalance");
			expect(held.map((t) => `${t.symbol}:${t.amount}`)).toEqual(["ETH:1"]);
		} finally {
			globalThis.fetch = originalFetch;
			clearTokenPriceCache();
		}
	});
});
