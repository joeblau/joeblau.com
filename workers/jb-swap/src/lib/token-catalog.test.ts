import { describe, expect, test } from "bun:test";

import { isDenomination, DENOMINATION_KEY } from "./denomination";
import { relayChains, relayTokens } from "./relay/token-list";
import {
	buildRankedCatalog,
	buildSearchIndex,
	computeCharMasks,
	filterHeldTokens,
	filterRankedCatalog,
	fuzzyMatchLower,
	getRelayRankedCatalog,
	HOT_COUNT,
	normalizeSearchQuery,
} from "./token-catalog";
import { price, tokenKey, type TokenRow } from "./token-row";
import {
	emptyVolumeData,
	hasVolumeData,
	isValidVolumeData,
	sortChainsByVolume,
	sortTokensByVolume,
	type VolumeData,
} from "./volume-ranking";

function naiveFuzzyMatch(normalizedQuery: string, text: string): boolean {
	const t = text.toLowerCase();
	if (t.includes(normalizedQuery)) return true;
	let qi = 0;
	for (let ti = 0; ti < t.length && qi < normalizedQuery.length; ti++) {
		if (t[ti] === normalizedQuery[qi]) qi++;
	}
	return qi === normalizedQuery.length;
}

describe("token-row & denomination helpers", () => {
	test("tokenKey lowercases EVM addresses and preserves non-EVM case", () => {
		const evm: TokenRow = {
			name: "USD Coin",
			symbol: "USDC",
			chain: "Ethereum",
			chainId: 1,
			address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
			logo: "",
			amount: "10",
			usd: "$10.00",
			decimals: 6,
			vmType: "evm",
		};
		const svm: TokenRow = {
			...evm,
			chainId: 792703809,
			address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
			vmType: "svm",
		};
		expect(tokenKey(evm)).toBe(
			"1-0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
		);
		expect(tokenKey(svm)).toBe(
			"792703809-EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
		);
	});

	test("price prefers positive finite priceUsd and falls back to usd/amount", () => {
		const base: TokenRow = {
			name: "Ether",
			symbol: "ETH",
			chain: "Ethereum",
			chainId: 1,
			address: "0x0000000000000000000000000000000000000000",
			logo: "",
			amount: "2",
			usd: "$6,000.00",
			decimals: 18,
		};
		expect(price({ ...base, priceUsd: 3123.45 })).toBe(3123.45);
		expect(price(base)).toBe(3000);
		expect(price({ ...base, amount: "0", usd: "$0" })).toBe(0);
	});

	test("isDenomination validates usd and units only", () => {
		expect(DENOMINATION_KEY).toBe("jbswap:denomination");
		expect(isDenomination("usd")).toBe(true);
		expect(isDenomination("units")).toBe(true);
		expect(isDenomination("eur")).toBe(false);
		expect(isDenomination(null)).toBe(false);
	});
});

describe("volume-ranking sorters", () => {
	const mkTok = (symbol: string, chainId: number, name = symbol): TokenRow => ({
		name,
		symbol,
		chain: `Chain ${chainId}`,
		chainId,
		address: `0x${symbol.toLowerCase()}`,
		logo: "",
		amount: "0",
		usd: "$0",
		decimals: 18,
		vmType: "evm",
	});

	test("isValidVolumeData and hasVolumeData validate shapes", () => {
		expect(isValidVolumeData(emptyVolumeData())).toBe(true);
		expect(hasVolumeData(emptyVolumeData())).toBe(false);
		expect(isValidVolumeData({ bySymbol: { ETH: 10 }, byChainId: {} })).toBe(
			true,
		);
		expect(hasVolumeData({ bySymbol: { ETH: 10 }, byChainId: {} })).toBe(true);
		expect(isValidVolumeData(null)).toBe(false);
		expect(isValidVolumeData({ bySymbol: [], byChainId: {} })).toBe(false);
	});

	test("empty volume data fast-path returns a fresh shallow copy in original order", () => {
		const input = [mkTok("AAA", 10), mkTok("BBB", 1)];
		const out = sortTokensByVolume(input, emptyVolumeData(), "withdraw");
		expect(out).not.toBe(input);
		expect(out).toEqual(input);

		const chains = [
			{ chainId: 10, name: "Optimism", icon: "" },
			{ chainId: 1, name: "Ethereum", icon: "" },
		];
		const outChains = sortChainsByVolume(chains, emptyVolumeData(), "deposit");
		expect(outChains).not.toBe(chains);
		expect(outChains).toEqual(chains);
	});

	test("sortTokensByVolume clusters by chain volume then symbol volume stably", () => {
		const input = [
			mkTok("foo", 2, "Foo-1"),
			mkTok("usdc", 1),
			mkTok("eth", 1),
			mkTok("bar", 2, "Bar-2"),
			mkTok("weth", 3),
		];
		const data: VolumeData = {
			byChainId: { 1: 100, 3: 500 },
			bySymbol: { ETH: 50, USDC: 200, WETH: 10 },
		};
		const sorted = sortTokensByVolume(input, data, "withdraw");
		expect(sorted.map((t) => `${t.chainId}:${t.symbol}`)).toEqual([
			"3:weth",
			"1:usdc",
			"1:eth",
			"2:foo",
			"2:bar",
		]);
	});
});

describe("token-catalog bitmask search & pre-ranked Hot selection", () => {
	test("bitmask fuzzyMatchLower matches naiveFuzzyMatch on every relay token across diverse queries", () => {
		const index = buildSearchIndex(relayTokens);
		const queries = [
			"eth",
			"usdc",
			"base",
			"0xa0b8",
			"sol",
			"wbtc",
			"arb1",
			"zzzzz",
			"etm",
			"0x0000",
			"robinhood",
			"café",
		];
		for (const raw of queries) {
			const q = normalizeSearchQuery(raw);
			const { letterMask, digitMask } = computeCharMasks(q);
			for (const entry of index) {
				const fast = fuzzyMatchLower(
					q,
					letterMask,
					digitMask,
					entry.haystack,
					entry.letterMask,
					entry.digitMask,
				);
				const naive = naiveFuzzyMatch(
					q,
					`${entry.token.name} ${entry.token.symbol} ${entry.token.chain} ${entry.token.address}`,
				);
				expect(fast).toBe(naive);
			}
		}
	});

	test("pre-ranked catalog + O(N) Top-6 Hot matches naive filter+sort+Hot exactly", () => {
		const volumeData: VolumeData = {
			bySymbol: {
				USDT: 90_000,
				ETH: 80_000,
				USDC: 70_000,
				BTC: 60_000,
				SOL: 50_000,
				WBTC: 50_000, // exact tie with SOL to verify stable tie-breaking
				DAI: 40_000,
				LINK: 30_000,
			},
			byChainId: {
				1: 500_000,
				8453: 400_000,
				42161: 300_000,
				792703809: 200_000,
			},
		};

		const catalog = getRelayRankedCatalog(volumeData, "withdraw");
		// WeakMap cache returns identical reference on repeat lookup
		expect(getRelayRankedCatalog(volumeData, "deposit")).toBe(catalog);

		// Compute naive reference for unfiltered default view
		const naiveRanked = sortTokensByVolume(relayTokens, volumeData, "withdraw");
		const bestBySym = new Map<string, TokenRow>();
		for (const tok of naiveRanked) {
			const sym = tok.symbol.toUpperCase();
			if (!bestBySym.has(sym)) bestBySym.set(sym, tok);
		}
		const naiveHot = Array.from(bestBySym.entries())
			.filter(([sym]) => (volumeData.bySymbol[sym] ?? 0) > 0)
			.sort(
				([a], [b]) =>
					(volumeData.bySymbol[b] ?? 0) - (volumeData.bySymbol[a] ?? 0),
			)
			.slice(0, HOT_COUNT)
			.map(([, tok]) => tok);
		const hotKeys = new Set(naiveHot.map(tokenKey));
		const naiveDisplay = [
			...naiveHot,
			...naiveRanked.filter((t) => !hotKeys.has(tokenKey(t))),
		];

		const defaultView = filterRankedCatalog(catalog, null, "");
		expect(defaultView.hot.map(tokenKey)).toEqual(naiveHot.map(tokenKey));
		expect(defaultView.displayList.map(tokenKey)).toEqual(
			naiveDisplay.map(tokenKey),
		);

		// Chain-filtered view matches naive filter-then-sort
		const baseView = filterRankedCatalog(catalog, 8453, "");
		const naiveBase = sortTokensByVolume(
			relayTokens.filter((t) => t.chainId === 8453),
			volumeData,
			"withdraw",
		);
		expect(baseView.hot).toEqual([]);
		expect(baseView.displayList.map(tokenKey)).toEqual(
			naiveBase.map(tokenKey),
		);

		// Query + chain-filtered view matches naive filter-then-sort
		const queryView = filterRankedCatalog(catalog, null, "usdc");
		const naiveQuery = sortTokensByVolume(
			relayTokens.filter((t) =>
				naiveFuzzyMatch(
					"usdc",
					`${t.name} ${t.symbol} ${t.chain} ${t.address}`,
				),
			),
			volumeData,
			"withdraw",
		);
		expect(queryView.hot).toEqual([]);
		expect(queryView.displayList.map(tokenKey)).toEqual(
			naiveQuery.map(tokenKey),
		);
	});

	test("sorted chains always pin Ethereum and Base to the front", () => {
		const catalog = getRelayRankedCatalog(emptyVolumeData());
		expect(catalog.sortedAllChains[0]?.name).toBe("Ethereum");
		expect(catalog.sortedAllChains[1]?.name).toBe("Base");
	});

	test("buildRankedCatalog omits Hot when fewer than 3 symbols have volume", () => {
		const sampleTokens = relayTokens.slice(0, 10);
		const catalog = buildRankedCatalog(
			buildSearchIndex(sampleTokens),
			relayChains,
			relayChains,
			{ bySymbol: { [sampleTokens[0].symbol.toUpperCase()]: 100 }, byChainId: {} },
		);
		expect(catalog.hot).toEqual([]);
		expect(catalog.defaultDisplayList.length).toBe(sampleTokens.length);
	});

	test("filterHeldTokens filters by chain and fuzzy query while preserving order", () => {
		const held: TokenRow[] = [
			{
				name: "Ether",
				symbol: "ETH",
				chain: "Base",
				chainId: 8453,
				address: "0x0000000000000000000000000000000000000000",
				logo: "",
				amount: "1",
				usd: "$3,000.00",
				decimals: 18,
			},
			{
				name: "USD Coin",
				symbol: "USDC",
				chain: "Ethereum",
				chainId: 1,
				address: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
				logo: "",
				amount: "500",
				usd: "$500.00",
				decimals: 6,
			},
		];
		expect(filterHeldTokens(held, null, "")).toBe(held);
		expect(filterHeldTokens(held, 8453, "")).toEqual([held[0]]);
		expect(filterHeldTokens(held, null, "usdc")).toEqual([held[1]]);
		expect(filterHeldTokens(held, 8453, "usdc")).toEqual([]);
	});
});
