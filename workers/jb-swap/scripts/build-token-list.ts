/**
 * Generate a Uniswap-token-list-format whitelist of the tokens Relay supports.
 *
 * Pulls Relay's curated/default currency list for every supported chain and
 * writes src/data/relay-token-list.json in the Uniswap Token List schema
 * (https://uniswap.org/tokenlist.schema.json). Non-EVM chains (Solana, etc.) are
 * included with their native address + an `extensions.vmType` tag.
 *
 * Re-run with:  bun run build:tokens
 */

import { write } from "bun";
import { resolve } from "node:path";

const API = "https://api.relay.link";
const LIMIT = 100;
/** Relay's `/currencies/v2` endpoint currently caps `defaultList: true` at 20. */
const RELAY_EFFECTIVE_CAP = 20;
const CONCURRENCY = 8;
const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

interface ChainMeta {
	id: number;
	name: string;
	vmType: string;
	nativeCurrency?: {
		address: string;
		symbol: string;
		name: string;
		decimals: number;
	};
}

interface RawCurrency {
	chainId: number;
	address: string;
	symbol: string;
	name?: string;
	decimals: number;
	vmType?: string;
	metadata?: { logoURI?: string; verified?: boolean };
}

interface TokenListEntry {
	chainId: number;
	address: string;
	name: string;
	symbol: string;
	decimals: number;
	logoURI?: string;
	extensions: { vmType: string; verified: boolean; chainName: string };
}

function flatten(json: unknown): RawCurrency[] {
	const rawRows = Array.isArray(json)
		? json
		: (json as Record<string, unknown> | null | undefined)?.currencies;
	const rows = Array.isArray(rawRows) ? rawRows : [];
	const flat: RawCurrency[] = [];
	for (const r of rows) {
		if (Array.isArray(r)) flat.push(...(r as RawCurrency[]));
		else if (r && typeof r === "object") flat.push(r as RawCurrency);
	}
	return flat;
}

async function fetchChains(): Promise<ChainMeta[]> {
	const res = await fetch(`${API}/chains`);
	if (!res.ok) {
		throw new Error(`GET ${API}/chains failed with HTTP ${res.status}`);
	}
	const json = (await res.json()) as Record<string, unknown>;
	const rawList = Array.isArray(json) ? json : json?.chains;
	if (!Array.isArray(rawList) || rawList.length === 0) {
		throw new Error("GET /chains returned an empty or malformed chain list");
	}
	const out: ChainMeta[] = [];
	for (const raw of rawList as Record<string, unknown>[]) {
		if (raw?.id == null || raw?.id === "") continue;
		const id = Number(raw.id);
		if (!Number.isFinite(id) || id <= 0) continue;
		const vmType = typeof raw.vmType === "string" ? raw.vmType : "evm";
		const cur = (raw.currency ?? null) as Record<string, unknown> | null;
		const curDec = cur?.decimals != null ? Number(cur.decimals) : Number.NaN;
		const nativeCurrency =
			cur &&
			typeof cur.symbol === "string" &&
			cur.symbol.length > 0 &&
			Number.isInteger(curDec) &&
			curDec >= 0
				? {
						address:
							typeof cur.address === "string" && cur.address.length > 0
								? cur.address
								: vmType === "evm"
									? ZERO_ADDRESS
									: "",
						symbol: cur.symbol,
						name:
							typeof cur.name === "string" && cur.name.length > 0
								? cur.name
								: cur.symbol,
						decimals: curDec,
					}
				: undefined;
		out.push({
			id,
			name: String(raw.displayName ?? raw.name ?? id),
			vmType,
			nativeCurrency:
				nativeCurrency && nativeCurrency.address ? nativeCurrency : undefined,
		});
	}
	if (out.length === 0) {
		throw new Error("GET /chains yielded zero valid chains");
	}
	return out;
}

async function fetchChainCurrencies(chainId: number): Promise<RawCurrency[]> {
	const res = await fetch(`${API}/currencies/v2`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			chainIds: [chainId],
			defaultList: true,
			limit: LIMIT,
		}),
	});
	if (!res.ok) {
		throw new Error(`POST /currencies/v2 for chain ${chainId} returned HTTP ${res.status}`);
	}
	return flatten(await res.json());
}

async function pool<T, R>(
	items: T[],
	n: number,
	fn: (t: T) => Promise<R>,
): Promise<R[]> {
	const out: R[] = [];
	let i = 0;
	await Promise.all(
		Array.from({ length: Math.min(n, items.length) }, async () => {
			while (i < items.length) {
				const idx = i++;
				out[idx] = await fn(items[idx]);
			}
		}),
	);
	return out;
}

const chains = await fetchChains();
const chainById = new Map(chains.map((c) => [c.id, c]));
console.error(`Fetching default token lists for ${chains.length} chains…`);

const failedChains: Array<{ id: number; error: string }> = [];
const perChain = await pool(chains, CONCURRENCY, async (c) => {
	try {
		return await fetchChainCurrencies(c.id);
	} catch (err) {
		failedChains.push({
			id: c.id,
			error: err instanceof Error ? err.message : String(err),
		});
		return [] as RawCurrency[];
	}
});

if (failedChains.length > 0) {
	console.error(
		`ERROR: ${failedChains.length} chain(s) failed to fetch (refusing to overwrite relay-token-list.json):`,
	);
	for (const f of failedChains) {
		console.error(`  - chain ${f.id}: ${f.error}`);
	}
	process.exit(1);
}

const seen = new Set<string>();
const tokens: TokenListEntry[] = [];
const capped: number[] = [];

function addEntry(entry: TokenListEntry) {
	const key =
		entry.extensions.vmType === "evm"
			? `${entry.chainId}:${entry.address.toLowerCase()}`
			: `${entry.chainId}:${entry.address}`;
	if (seen.has(key)) return;
	seen.add(key);
	tokens.push(entry);
}

for (let ci = 0; ci < chains.length; ci++) {
	const chain = chains[ci];
	const rows = perChain[ci];
	if (rows.length >= RELAY_EFFECTIVE_CAP || rows.length >= LIMIT) {
		capped.push(chain.id);
	}
	for (const c of rows) {
		if (!c.address || !c.symbol || c.decimals == null) continue;
		const chainId = Number(c.chainId);
		const decimals = Number(c.decimals);
		if (
			!Number.isFinite(chainId) ||
			chainId <= 0 ||
			!Number.isInteger(decimals) ||
			decimals < 0
		) {
			continue;
		}
		const vmType = c.vmType ?? chainById.get(chainId)?.vmType ?? "evm";
		if (vmType === "evm" && !EVM_ADDRESS_RE.test(c.address)) continue;
		const address = vmType === "evm" ? c.address.toLowerCase() : c.address;
		const entry: TokenListEntry = {
			chainId,
			address,
			name: c.name || c.symbol,
			symbol: c.symbol,
			decimals,
			extensions: {
				vmType,
				verified: c.metadata?.verified ?? false,
				chainName: chainById.get(chainId)?.name ?? String(chainId),
			},
		};
		if (c.metadata?.logoURI) entry.logoURI = c.metadata.logoURI;
		addEntry(entry);
	}

	// Ensure every chain's native currency is present even when `/currencies/v2`
	// truncated at 20 rows (e.g. Linea ETH).
	if (chain.nativeCurrency) {
		const nat = chain.nativeCurrency;
		const address =
			chain.vmType === "evm" ? nat.address.toLowerCase() : nat.address;
		if (chain.vmType !== "evm" || EVM_ADDRESS_RE.test(address)) {
			addEntry({
				chainId: chain.id,
				address,
				name: nat.name,
				symbol: nat.symbol,
				decimals: nat.decimals,
				extensions: {
					vmType: chain.vmType,
					verified: true,
					chainName: chain.name,
				},
			});
		}
	}
}

if (tokens.length < 100) {
	console.error(
		`ERROR: only ${tokens.length} tokens collected — refusing to overwrite relay-token-list.json.`,
	);
	process.exit(1);
}

tokens.sort(
	(a, b) => a.chainId - b.chainId || a.symbol.localeCompare(b.symbol),
);

const list = {
	name: "Relay Supported Tokens",
	timestamp: new Date().toISOString(),
	version: { major: 1, minor: 0, patch: 0 },
	keywords: ["relay", "cross-chain", "bridge", "swap"],
	tags: {},
	logoURI: "https://assets.relay.link/icons/1/light.png",
	tokens,
};

const outPath = resolve(import.meta.dir, "../src/data/relay-token-list.json");
await write(outPath, `${JSON.stringify(list, null, "\t")}\n`);

const evm = tokens.filter((t) => t.extensions.vmType === "evm").length;
console.error(
	`Wrote ${tokens.length} tokens (${evm} EVM, ${tokens.length - evm} non-EVM) across ${chains.length} chains.`,
);
if (capped.length) {
	console.error(
		`WARNING: ${capped.length} chain(s) hit Relay's ${RELAY_EFFECTIVE_CAP}-row cap and may be truncated: ${capped.join(", ")}`,
	);
}
