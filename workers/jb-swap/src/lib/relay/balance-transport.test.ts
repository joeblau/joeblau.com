import { expect, test } from "bun:test";
import { createPublicClient, zeroAddress } from "viem";

import { balanceTransport } from "./balance-transport";
import { BALANCE_RPC_URLS } from "./evm-chains";

test("balance reads use Smart RPC where available and direct HTTP elsewhere", () => {
	const directChains = [324, 59144, 81457, 534352, 7777777];
	for (const [id, url] of Object.entries(BALANCE_RPC_URLS)) {
		const transport = balanceTransport(Number(id), url)({});
		expect(transport.config.type).toBe(
			directChains.includes(Number(id)) ? "http" : "fallback",
		);
	}
});

test("a Smart RPC balance read reaches the correct chain without using the fallback", async () => {
	const original = globalThis.fetch;
	const hosts = new Set<string>();
	try {
		globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
			hosts.add(new URL(String(input)).hostname);
			const payload = JSON.parse(String(init?.body));
			function respond({ id, method }: { id: number; method: string }) {
				const result = method === "eth_chainId" ? "0x2105" : "0x2a";
				return { id, result, jsonrpc: "2.0" };
			}
			return Response.json(Array.isArray(payload) ? payload.map(respond) : respond(payload));
		}, original);
		const client = createPublicClient({
			transport: balanceTransport(8453, "https://fallback.invalid"),
		});
		expect(await client.getBalance({ address: zeroAddress })).toBe(42n);
		expect(hosts.size).toBeGreaterThan(0);
		expect(hosts.has("fallback.invalid")).toBe(false);
	} finally {
		globalThis.fetch = original;
	}
});
