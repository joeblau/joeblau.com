import type { RelayChainOption } from "@/lib/relay/token-list";
import type { TokenRow } from "@/lib/token-row";

/**
 * Client-safe volume-ranking types and pure sorters.
 *
 * Server-side CoinGecko fetching (which joins against `relayTokens`) lives in
 * `@/lib/volume-ranking.server` so importing sorters/types never pulls the
 * 182 KB `relay-token-list.json` into client chunks.
 */

/**
 * Bridge direction. Accepted by the sort helpers today but applied IDENTICALLY
 * for both sides — CoinGecko's 24h volume is a single global figure with no
 * From/To (source/destination) split. Once a real directional bridge-flow feed
 * exists (per-chain inbound vs outbound liquidity), the helpers can diverge by
 * direction without changing their call sites.
 */
export type Direction = "withdraw" | "deposit";

export interface VolumeData {
	/** UPPERCASE symbol -> 24h volume (USD). */
	bySymbol: Record<string, number>;
	/** chainId -> summed proxy volume of that chain's tokens. */
	byChainId: Record<number, number>;
}

/** Empty maps — the safe value returned on any failure (never throw). */
export function emptyVolumeData(): VolumeData {
	return { bySymbol: {}, byChainId: {} };
}

function isPlainRecord(value: unknown): value is Record<string, number> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isValidVolumeData(value: unknown): value is VolumeData {
	if (!value || typeof value !== "object") return false;
	const candidate = value as Record<string, unknown>;
	return isPlainRecord(candidate.bySymbol) && isPlainRecord(candidate.byChainId);
}

function hasAnyKey(record: Record<string | number, number>): boolean {
	for (const key in record) {
		if (Object.prototype.hasOwnProperty.call(record, key)) return true;
	}
	return false;
}

/** O(1) check for whether `VolumeData` contains at least one symbol entry. */
export function hasVolumeData(data: VolumeData): boolean {
	return hasAnyKey(data.bySymbol);
}

/**
 * Stable sort of tokens, clustering by CHAIN volume first then by per-asset
 * volume within each chain — i.e. "chains ranked by deposit/withdraw volume,
 * assets per chain", not a flat per-token ranking. Unknown chains/symbols
 * (volume 0) keep their original relative order at the end so the list stays
 * deterministic regardless of the data source state.
 *
 * Uses a Schwartzian transform so `symbol.toUpperCase()` and map lookups run
 * O(N) times instead of O(N log N), with an O(1) empty-data fast path.
 *
 * `direction` is accepted but currently applied identically for both sides —
 * see {@link Direction}. Returns a new array; never mutates the input.
 */
export function sortTokensByVolume(
	tokens: TokenRow[],
	data: VolumeData,
	// eslint-disable-next-line @typescript-eslint/no-unused-vars -- reserved for a real directional feed
	direction: Direction,
): TokenRow[] {
	const len = tokens.length;
	if (len <= 1 || (!hasAnyKey(data.byChainId) && !hasAnyKey(data.bySymbol))) {
		return tokens.slice();
	}

	const { byChainId, bySymbol } = data;
	const decorated = new Array<{
		token: TokenRow;
		index: number;
		chainVol: number;
		tokenVol: number;
	}>(len);

	for (let i = 0; i < len; i++) {
		const token = tokens[i];
		decorated[i] = {
			token,
			index: i,
			chainVol: byChainId[token.chainId] ?? 0,
			tokenVol: bySymbol[token.symbol.toUpperCase()] ?? 0,
		};
	}

	decorated.sort(
		(a, b) =>
			b.chainVol - a.chainVol ||
			b.tokenVol - a.tokenVol ||
			a.index - b.index,
	);

	const out = new Array<TokenRow>(len);
	for (let i = 0; i < len; i++) {
		out[i] = decorated[i].token;
	}
	return out;
}

/**
 * Stable sort of chains by aggregate proxy volume, descending. Unknown chains
 * (no tokens with known volume) keep their original relative order last.
 *
 * `direction` is accepted but currently applied identically for both sides —
 * see {@link Direction}. Returns a new array; never mutates the input.
 */
export function sortChainsByVolume(
	chains: RelayChainOption[],
	data: VolumeData,
	// eslint-disable-next-line @typescript-eslint/no-unused-vars -- reserved for a real directional feed
	direction: Direction,
): RelayChainOption[] {
	const len = chains.length;
	if (len <= 1 || !hasAnyKey(data.byChainId)) {
		return chains.slice();
	}

	const { byChainId } = data;
	const decorated = new Array<{
		chain: RelayChainOption;
		index: number;
		vol: number;
	}>(len);

	for (let i = 0; i < len; i++) {
		const chain = chains[i];
		decorated[i] = {
			chain,
			index: i,
			vol: byChainId[chain.chainId] ?? 0,
		};
	}

	decorated.sort((a, b) => b.vol - a.vol || a.index - b.index);

	const out = new Array<RelayChainOption>(len);
	for (let i = 0; i < len; i++) {
		out[i] = decorated[i].chain;
	}
	return out;
}
