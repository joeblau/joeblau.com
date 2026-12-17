import { BALANCE_CHAIN_IDS } from "@/lib/relay/constants";
import {
	pinPriorityChains,
	type RelayChainOption,
	relayChains,
	relayTokens,
} from "@/lib/relay/token-list";
import { tokenKey, type TokenRow } from "@/lib/token-row";
import {
	type Direction,
	hasVolumeData,
	sortChainsByVolume,
	type VolumeData,
} from "@/lib/volume-ranking";

/** How many top-volume assets to surface in the "Hot" section (distinct symbols). */
export const HOT_COUNT = 6;

const EMPTY_TOKENS: TokenRow[] = [];
const EMPTY_ENTRIES: SearchIndexedToken[] = [];

export interface SearchIndexedToken {
	token: TokenRow;
	key: string;
	upperSymbol: string;
	/** Pre-lowercased `"name symbol chain address"` search haystack. */
	haystack: string;
	/** 26-bit mask of ASCII lowercase letters a-z present in `haystack`. */
	letterMask: number;
	/** 10-bit mask of ASCII digits 0-9 present in `haystack`. */
	digitMask: number;
}

export interface RankedCatalog {
	entries: SearchIndexedToken[];
	byChainEntries: Map<number, SearchIndexedToken[]>;
	byChainTokens: Map<number, TokenRow[]>;
	hot: TokenRow[];
	defaultDisplayList: TokenRow[];
	sortedAllChains: RelayChainOption[];
	sortedBalanceChains: RelayChainOption[];
}

export function normalizeSearchQuery(query: string): string {
	return query.trim().toLowerCase().replace(/\s+/g, "");
}

export function computeCharMasks(lower: string): {
	letterMask: number;
	digitMask: number;
} {
	let letterMask = 0;
	let digitMask = 0;
	for (let i = 0; i < lower.length; i++) {
		const c = lower.charCodeAt(i);
		if (c >= 97 && c <= 122) {
			letterMask |= 1 << (c - 97);
		} else if (c >= 48 && c <= 57) {
			digitMask |= 1 << (c - 48);
		}
	}
	return { letterMask, digitMask };
}

/**
 * Exact equivalent of case-insensitive substring or in-order subsequence match,
 * accelerated by O(1) letter/digit bitmask pre-rejection and `charCodeAt`.
 */
export function fuzzyMatchLower(
	normalizedQuery: string,
	qLetterMask: number,
	qDigitMask: number,
	haystackLower: string,
	hLetterMask: number,
	hDigitMask: number,
): boolean {
	if ((hLetterMask & qLetterMask) !== qLetterMask) return false;
	if ((hDigitMask & qDigitMask) !== qDigitMask) return false;
	if (haystackLower.includes(normalizedQuery)) return true;
	let qi = 0;
	const qLen = normalizedQuery.length;
	const tLen = haystackLower.length;
	for (let ti = 0; ti < tLen && qi < qLen; ti++) {
		if (haystackLower.charCodeAt(ti) === normalizedQuery.charCodeAt(qi)) qi++;
	}
	return qi === qLen;
}

export function buildSearchIndex(tokens: TokenRow[]): SearchIndexedToken[] {
	const entries = new Array<SearchIndexedToken>(tokens.length);
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		const haystack =
			`${token.name} ${token.symbol} ${token.chain} ${token.address}`.toLowerCase();
		const { letterMask, digitMask } = computeCharMasks(haystack);
		entries[i] = {
			token,
			key: tokenKey(token),
			upperSymbol: token.symbol.toUpperCase(),
			haystack,
			letterMask,
			digitMask,
		};
	}
	return entries;
}

function hasAnyKey(record: Record<string | number, number>): boolean {
	for (const key in record) {
		if (Object.prototype.hasOwnProperty.call(record, key)) return true;
	}
	return false;
}

/**
 * Build a pre-ranked catalog snapshot for a given `VolumeData`:
 * - Single Schwartzian sort using precomputed `upperSymbol` (O(N) lookups).
 * - Single-pass grouping by `chainId` in already-ranked order.
 * - O(N) Top-K (`HOT_COUNT = 6`) distinct-symbol Hot selection preserving
 *   exact stable tie-breaking order.
 */
export function buildRankedCatalog(
	baseEntries: SearchIndexedToken[],
	allChains: RelayChainOption[],
	balanceChains: RelayChainOption[],
	volumeData: VolumeData,
	direction: Direction = "withdraw",
): RankedCatalog {
	const len = baseEntries.length;
	const hasVolume =
		hasAnyKey(volumeData.byChainId) || hasAnyKey(volumeData.bySymbol);

	let rankedEntries: SearchIndexedToken[];
	if (!hasVolume || len <= 1) {
		rankedEntries = baseEntries;
	} else {
		const { byChainId, bySymbol } = volumeData;
		const decorated = new Array<{
			entry: SearchIndexedToken;
			index: number;
			chainVol: number;
			tokenVol: number;
		}>(len);
		for (let i = 0; i < len; i++) {
			const entry = baseEntries[i];
			decorated[i] = {
				entry,
				index: i,
				chainVol: byChainId[entry.token.chainId] ?? 0,
				tokenVol: bySymbol[entry.upperSymbol] ?? 0,
			};
		}
		decorated.sort(
			(a, b) =>
				b.chainVol - a.chainVol ||
				b.tokenVol - a.tokenVol ||
				a.index - b.index,
		);
		rankedEntries = new Array<SearchIndexedToken>(len);
		for (let i = 0; i < len; i++) {
			rankedEntries[i] = decorated[i].entry;
		}
	}

	const byChainEntries = new Map<number, SearchIndexedToken[]>();
	const byChainTokens = new Map<number, TokenRow[]>();
	for (let i = 0; i < len; i++) {
		const entry = rankedEntries[i];
		const cid = entry.token.chainId;
		let eList = byChainEntries.get(cid);
		let tList = byChainTokens.get(cid);
		if (!eList || !tList) {
			eList = [];
			tList = [];
			byChainEntries.set(cid, eList);
			byChainTokens.set(cid, tList);
		}
		eList.push(entry);
		tList.push(entry.token);
	}

	let hot: TokenRow[] = EMPTY_TOKENS;
	let defaultDisplayList: TokenRow[];

	if (hasVolumeData(volumeData)) {
		// O(N) Top-6 distinct-symbol selection. Strict `>` keeps earlier entries
		// ahead on volume ties (identical to JS stable `.sort()`).
		const seenSyms = new Set<string>();
		const topEntries: SearchIndexedToken[] = [];
		const topVols: number[] = [];
		const { bySymbol } = volumeData;

		for (let i = 0; i < len; i++) {
			const entry = rankedEntries[i];
			if (seenSyms.has(entry.upperSymbol)) continue;
			seenSyms.add(entry.upperSymbol);
			const vol = bySymbol[entry.upperSymbol] ?? 0;
			if (!(vol > 0)) continue;

			if (
				topEntries.length < HOT_COUNT ||
				vol > topVols[topEntries.length - 1]
			) {
				let pos = topEntries.length;
				if (pos === HOT_COUNT) {
					pos = HOT_COUNT - 1;
				} else {
					topEntries.push(entry);
					topVols.push(vol);
				}
				while (pos > 0 && vol > topVols[pos - 1]) {
					topEntries[pos] = topEntries[pos - 1];
					topVols[pos] = topVols[pos - 1];
					pos--;
				}
				topEntries[pos] = entry;
				topVols[pos] = vol;
			}
		}

		if (topEntries.length >= 3 && len > topEntries.length) {
			hot = new Array<TokenRow>(topEntries.length);
			const hotKeys = new Set<string>();
			for (let i = 0; i < topEntries.length; i++) {
				hot[i] = topEntries[i].token;
				hotKeys.add(topEntries[i].key);
			}
			defaultDisplayList = new Array<TokenRow>(len);
			let writeIdx = 0;
			for (let i = 0; i < hot.length; i++) {
				defaultDisplayList[writeIdx++] = hot[i];
			}
			for (let i = 0; i < len; i++) {
				const entry = rankedEntries[i];
				if (!hotKeys.has(entry.key)) {
					defaultDisplayList[writeIdx++] = entry.token;
				}
			}
		} else {
			defaultDisplayList = new Array<TokenRow>(len);
			for (let i = 0; i < len; i++) {
				defaultDisplayList[i] = rankedEntries[i].token;
			}
		}
	} else {
		defaultDisplayList = new Array<TokenRow>(len);
		for (let i = 0; i < len; i++) {
			defaultDisplayList[i] = rankedEntries[i].token;
		}
	}

	const sortedAllChains = pinPriorityChains(
		sortChainsByVolume(allChains, volumeData, direction),
	);
	const sortedBalanceChains = pinPriorityChains(
		sortChainsByVolume(balanceChains, volumeData, direction),
	);

	return {
		entries: rankedEntries,
		byChainEntries,
		byChainTokens,
		hot,
		defaultDisplayList,
		sortedAllChains,
		sortedBalanceChains,
	};
}

/**
 * Filter a pre-ranked catalog by chain + fuzzy query WITHOUT re-sorting.
 * Because ranking depends only on `(chainVol, tokenVol, originalIndex)`,
 * filtering an already-ranked catalog preserves the exact volume-sorted order.
 */
export function filterRankedCatalog(
	catalog: RankedCatalog,
	activeChainId: number | null,
	normalizedQuery: string,
): { hot: TokenRow[]; displayList: TokenRow[] } {
	if (normalizedQuery === "") {
		if (activeChainId === null) {
			return { hot: catalog.hot, displayList: catalog.defaultDisplayList };
		}
		return {
			hot: EMPTY_TOKENS,
			displayList: catalog.byChainTokens.get(activeChainId) ?? EMPTY_TOKENS,
		};
	}

	const source =
		activeChainId !== null
			? (catalog.byChainEntries.get(activeChainId) ?? EMPTY_ENTRIES)
			: catalog.entries;
	const { letterMask, digitMask } = computeCharMasks(normalizedQuery);
	const matches: TokenRow[] = [];
	for (let i = 0; i < source.length; i++) {
		const entry = source[i];
		if (
			fuzzyMatchLower(
				normalizedQuery,
				letterMask,
				digitMask,
				entry.haystack,
				entry.letterMask,
				entry.digitMask,
			)
		) {
			matches.push(entry.token);
		}
	}
	return { hot: EMPTY_TOKENS, displayList: matches };
}

/** Filter connected-wallet held tokens (preserving personal USD-descending order). */
export function filterHeldTokens(
	heldTokens: TokenRow[] | null | undefined,
	activeChainId: number | null,
	normalizedQuery: string,
): TokenRow[] {
	if (!heldTokens || heldTokens.length === 0) return EMPTY_TOKENS;
	if (activeChainId === null && normalizedQuery === "") return heldTokens;

	const { letterMask, digitMask } =
		normalizedQuery !== ""
			? computeCharMasks(normalizedQuery)
			: { letterMask: 0, digitMask: 0 };

	const matches: TokenRow[] = [];
	for (let i = 0; i < heldTokens.length; i++) {
		const tok = heldTokens[i];
		if (activeChainId !== null && tok.chainId !== activeChainId) continue;
		if (normalizedQuery !== "") {
			const haystack =
				`${tok.name} ${tok.symbol} ${tok.chain} ${tok.address}`.toLowerCase();
			const masks = computeCharMasks(haystack);
			if (
				!fuzzyMatchLower(
					normalizedQuery,
					letterMask,
					digitMask,
					haystack,
					masks.letterMask,
					masks.digitMask,
				)
			) {
				continue;
			}
		}
		matches.push(tok);
	}
	return matches;
}

// Lazily initialized singleton base index + WeakMap cache keyed by `VolumeData`
// so both From and To drawers share a single pre-ranked catalog per poll snapshot.
let cachedBaseEntries: SearchIndexedToken[] | null = null;
let cachedBalanceChains: RelayChainOption[] | null = null;
const rankedCatalogCache = new WeakMap<VolumeData, RankedCatalog>();

export function getRelayRankedCatalog(
	volumeData: VolumeData,
	direction: Direction = "withdraw",
): RankedCatalog {
	const hit = rankedCatalogCache.get(volumeData);
	if (hit) return hit;

	if (!cachedBaseEntries) {
		cachedBaseEntries = buildSearchIndex(relayTokens);
	}
	if (!cachedBalanceChains) {
		// The picker only needs IDs. Keep viem's chain definitions out of its bundle.
		cachedBalanceChains = relayChains.filter((c) =>
			BALANCE_CHAIN_IDS.includes(c.chainId),
		);
	}

	const built = buildRankedCatalog(
		cachedBaseEntries,
		relayChains,
		cachedBalanceChains,
		volumeData,
		direction,
	);
	rankedCatalogCache.set(volumeData, built);
	return built;
}
