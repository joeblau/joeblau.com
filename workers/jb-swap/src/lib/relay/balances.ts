import {
	createPublicClient,
	erc20Abi,
	formatUnits,
	getAddress,
} from "viem";

import type { TokenRow } from "@/lib/token-row";

import { balanceTransport } from "./balance-transport";
import { BALANCE_CHAIN_IDS } from "./constants";
import { getTokenPrice } from "./currencies";
import { BALANCE_EVM_CHAINS, BALANCE_RPC_URLS } from "./evm-chains";

const NATIVE = "0x0000000000000000000000000000000000000000";
const PRICE_CONCURRENCY = 6;

const MULTICALL3_ETH_BALANCE_ABI = [
	{
		name: "getEthBalance",
		type: "function",
		stateMutability: "view",
		inputs: [{ name: "addr", type: "address" }],
		outputs: [{ name: "balance", type: "uint256" }],
	},
] as const;

/** Chains (with catalog tokens) we can read EVM balances on. */
export const balanceChainIds = BALANCE_CHAIN_IDS;

interface Erc20Entry {
	token: TokenRow;
	checksummed: `0x${string}`;
}

interface PreparedChainCatalog {
	nativeToken: TokenRow | null;
	erc20Entries: Erc20Entry[];
}

const preparedCatalogCache = new WeakMap<
	TokenRow[],
	Map<number, PreparedChainCatalog>
>();

function synthesizeNativeToken(chainId: number): TokenRow | null {
	const chain = BALANCE_EVM_CHAINS[chainId];
	if (!chain) return null;
	return {
		name: chain.nativeCurrency.name,
		symbol: chain.nativeCurrency.symbol,
		chain: chain.name,
		chainId,
		address: NATIVE,
		logo: `https://assets.relay.link/icons/${chainId}/light.png`,
		amount: "0",
		usd: "$0",
		decimals: chain.nativeCurrency.decimals,
		vmType: "evm",
	};
}

function prepareCatalog(catalog: TokenRow[]): Map<number, PreparedChainCatalog> {
	const cached = preparedCatalogCache.get(catalog);
	if (cached) return cached;

	const byChain = new Map<number, PreparedChainCatalog>();
	// Seed every scanned chain even if its catalog entries were truncated/missing
	// so native gas balance is still queried.
	for (const chainId of BALANCE_CHAIN_IDS) {
		byChain.set(chainId, { nativeToken: null, erc20Entries: [] });
	}
	for (const t of catalog) {
		if ((t.vmType ?? "evm") !== "evm" || !BALANCE_EVM_CHAINS[t.chainId]) continue;
		const bucket = byChain.get(t.chainId);
		if (!bucket) continue;
		if (t.address.toLowerCase() === NATIVE) {
			bucket.nativeToken = t;
			continue;
		}
		// Validate each ERC-20 address individually so a single malformed catalog
		// entry cannot reject the whole chain's multicall.
		try {
			bucket.erc20Entries.push({
				token: t,
				checksummed: getAddress(t.address),
			});
		} catch {
			// Skip malformed non-EVM address safely.
		}
	}
	// Guarantee native gas balance discovery even when Relay's 20-token
	// default-list cap omitted the chain's 0x0000...0000 entry (e.g. Linea).
	for (const [chainId, bucket] of byChain) {
		if (!bucket.nativeToken) {
			bucket.nativeToken = synthesizeNativeToken(chainId);
		}
	}

	preparedCatalogCache.set(catalog, byChain);
	return byChain;
}

function parseUsdFallback(usd: string): number {
	if (usd === "$0" || usd === "") return 0;
	return Number.parseFloat(usd.replace(/[^0-9.]/g, "")) || 0;
}

/**
 * One shared pool for all chains in a wallet scan. Idle workers exit and
 * restart when the next RPC returns, even if other chains are still pending.
 */
function createPricePool(signal?: AbortSignal) {
	const queue: TokenRow[] = [];
	const workers: Promise<void>[] = [];
	let next = 0;
	let active = 0;

	async function run() {
		active++;
		while (next < queue.length && !signal?.aborted) {
			const token = queue[next++];
			try {
				const unitPrice = await getTokenPrice(
					token.chainId,
					token.address,
					fetch,
					{ signal },
				);
				if (unitPrice > 0) {
					token.priceUsd = unitPrice;
					const totalUsd = (Number(token.amount) || 0) * unitPrice;
					token.usd = `$${totalUsd.toLocaleString("en-US", {
						minimumFractionDigits: 2,
						maximumFractionDigits: 2,
					})}`;
				}
			} catch {
				// Leave usd/priceUsd untouched on price failure.
			}
		}
		active--;
	}

	return {
		add(tokens: TokenRow[]) {
			queue.push(...tokens);
			while (
				active < PRICE_CONCURRENCY &&
				next < queue.length &&
				!signal?.aborted
			) {
				workers.push(run());
			}
		},
		done: () => Promise.all(workers),
	};
}

async function fetchChainHeld(
	chainId: number,
	prepared: PreparedChainCatalog,
	user: `0x${string}`,
	signal?: AbortSignal,
): Promise<TokenRow[]> {
	if (signal?.aborted) return [];
	const chain = BALANCE_EVM_CHAINS[chainId];
	const rpcUrl = BALANCE_RPC_URLS[chainId];
	if (!chain || !rpcUrl) return [];

	const client = createPublicClient({
		chain,
		transport: balanceTransport(chainId, rpcUrl, signal),
	});

	const { nativeToken, erc20Entries } = prepared;
	const multicall3Address = chain.contracts?.multicall3?.address;
	const held: TokenRow[] = [];

	// Fold native balance into Multicall3 via `getEthBalance(user)` whenever
	// ERC-20s are queried on the same chain, halving RPC calls (30 -> 15).
	// Falls back to direct `eth_getBalance` if Multicall3 fails or rejects the
	// `getEthBalance` call so native gas discovery is never lost.
	if (erc20Entries.length > 0 && nativeToken && multicall3Address) {
		let nativeResolved = false;
		try {
			const results = await client.multicall({
				allowFailure: true,
				contracts: [
					...erc20Entries.map(({ checksummed }) => ({
						address: checksummed,
						abi: erc20Abi,
						functionName: "balanceOf" as const,
						args: [user] as const,
					})),
					{
						address: multicall3Address,
						abi: MULTICALL3_ETH_BALANCE_ABI,
						functionName: "getEthBalance" as const,
						args: [user] as const,
					},
				],
			});

			if (signal?.aborted) return [];

			erc20Entries.forEach(({ token }, i) => {
				const r = results[i];
				if (r?.status === "success" && (r.result as bigint) > 0n) {
					held.push({
						...token,
						amount: formatUnits(r.result as bigint, token.decimals),
					});
				}
			});

			const nativeRes = results[erc20Entries.length];
			if (nativeRes?.status === "success") {
				nativeResolved = true;
				const bal = nativeRes.result as bigint;
				if (bal > 0n) {
					held.push({
						...nativeToken,
						amount: formatUnits(bal, nativeToken.decimals),
					});
				}
			}
		} catch {
			// Fall through to native getBalance fallback below.
		}

		if (!nativeResolved && !signal?.aborted) {
			try {
				const bal = await client.getBalance({ address: user });
				if (!signal?.aborted && bal > 0n) {
					held.push({
						...nativeToken,
						amount: formatUnits(bal, nativeToken.decimals),
					});
				}
			} catch {
				// Skip failed chain cleanly.
			}
		}
		return held;
	}

	// Fallback path (no ERC-20s on chain or chain lacks Multicall3): isolate
	// multicall and getBalance with allSettled so one failure never discards the other.
	const [multicallOutcome, nativeOutcome] = await Promise.allSettled([
		erc20Entries.length
			? client.multicall({
					allowFailure: true,
					contracts: erc20Entries.map(({ checksummed }) => ({
						address: checksummed,
						abi: erc20Abi,
						functionName: "balanceOf" as const,
						args: [user] as const,
					})),
				})
			: Promise.resolve([]),
		nativeToken ? client.getBalance({ address: user }) : Promise.resolve(0n),
	]);

	if (signal?.aborted) return [];

	if (multicallOutcome.status === "fulfilled") {
		const results = multicallOutcome.value;
		erc20Entries.forEach(({ token }, i) => {
			const r = results[i];
			if (r?.status === "success" && (r.result as bigint) > 0n) {
				held.push({
					...token,
					amount: formatUnits(r.result as bigint, token.decimals),
				});
			}
		});
	}
	if (
		nativeToken &&
		nativeOutcome.status === "fulfilled" &&
		nativeOutcome.value > 0n
	) {
		held.push({
			...nativeToken,
			amount: formatUnits(nativeOutcome.value, nativeToken.decimals),
		});
	}
	return held;
}

/**
 * Multicall `balanceOf` + `getEthBalance` across the supported EVM chains and
 * return only tokens the wallet holds (balance > 0), with `amount`, exact
 * `priceUsd`, and formatted `usd`. Chains whose RPC fails are skipped without
 * blocking other chains.
 */
export async function fetchEvmHeldTokens(
	address: string,
	catalog: TokenRow[],
	options?: { signal?: AbortSignal },
): Promise<TokenRow[]> {
	const signal = options?.signal;
	if (signal?.aborted) return [];
	const user = getAddress(address);
	const byChain = prepareCatalog(catalog);

	// Start pricing as soon as a chain resolves. Promise.all preserves catalog
	// order for equal USD totals, regardless of RPC or price response order.
	const prices = createPricePool(signal);
	const perChain = await Promise.all(
		[...byChain.entries()].map(async ([chainId, prepared]) => {
			const held = await fetchChainHeld(chainId, prepared, user, signal).catch(
				() => [] as TokenRow[],
			);
			prices.add(held);
			return held;
		}),
	);
	await prices.done();
	if (signal?.aborted) return [];

	const priced = perChain.flat().map((token) => ({
		token,
		totalUsd:
			token.priceUsd != null
				? (Number(token.amount) || 0) * token.priceUsd
				: parseUsdFallback(token.usd),
	}));

	priced.sort((a, b) => b.totalUsd - a.totalUsd);
	return priced.map((entry) => entry.token);
}
