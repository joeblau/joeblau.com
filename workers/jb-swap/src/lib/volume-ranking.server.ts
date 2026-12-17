import { relayTokens } from "@/lib/relay/token-list";
import { emptyVolumeData, type VolumeData } from "@/lib/volume-ranking";

/**
 * Server-only CoinGecko volume-proxy fetcher.
 *
 * Kept separate from `@/lib/volume-ranking` so `relayTokens` (and the 182 KB
 * `relay-token-list.json` catalog) stay off client bundles that only need
 * `VolumeData` types or pure sort helpers.
 */

/** CoinGecko free markets endpoint — 250 coins, already sorted volume_desc. */
const MARKETS_ENDPOINT =
	"https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=volume_desc&per_page=250&page=1";

/** Abort the fetch if it stalls; a slow call should fall back, not hang the UI. */
const FETCH_TIMEOUT_MS = 20_000;

/** Shape of the single coin objects we read from the markets response. */
interface CoinMarket {
	symbol?: string;
	total_volume?: number;
}

/**
 * Fetch the free CoinGecko markets endpoint and build the volume proxy maps.
 * Never throws: any non-200, timeout, or parse error resolves to empty maps so
 * callers can keep serving stale/empty data without crashing the swap UI.
 */
export async function fetchVolumeProxy(): Promise<VolumeData> {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
	try {
		const res = await fetch(MARKETS_ENDPOINT, {
			signal: controller.signal,
			headers: {
				// Some CoinGecko edge nodes reject an empty User-Agent. No API key
				// headers are needed (nor wanted) on the free tier.
				accept: "application/json",
				"user-agent":
					"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
			},
		});
		// A 429 (rate limited) or any non-200 is a soft failure: serve the
		// fallback (empty here; the hook keeps the last good data).
		if (!res.ok) return emptyVolumeData();
		const coins = (await res.json()) as CoinMarket[];
		if (!Array.isArray(coins)) return emptyVolumeData();

		// 1) symbol -> volume, keeping the MAX so colliding tickers (wrapped /
		//    bridged variants) don't clobber the higher-volume entry.
		const bySymbol: Record<string, number> = {};
		for (const coin of coins) {
			if (!coin || typeof coin !== "object" || typeof coin.symbol !== "string") {
				continue;
			}
			const sym = coin.symbol.toUpperCase();
			const vol =
				typeof coin.total_volume === "number" &&
				Number.isFinite(coin.total_volume) &&
				coin.total_volume > 0
					? coin.total_volume
					: 0;
			bySymbol[sym] = Math.max(bySymbol[sym] ?? 0, vol);
		}

		// 2) chainId -> summed proxy volume of that chain's tokens. De-dupe by
		//    symbol within a chain so a ticker isn't double-counted.
		const byChainId: Record<number, number> = {};
		const seenPerChain = new Map<number, Set<string>>();
		for (const tok of relayTokens) {
			const sym = tok.symbol.toUpperCase();
			let seen = seenPerChain.get(tok.chainId);
			if (!seen) {
				seen = new Set<string>();
				seenPerChain.set(tok.chainId, seen);
			}
			if (seen.has(sym)) continue;
			seen.add(sym);
			byChainId[tok.chainId] =
				(byChainId[tok.chainId] ?? 0) + (bySymbol[sym] ?? 0);
		}

		return { bySymbol, byChainId };
	} catch {
		// Timeout (abort), network error, or JSON parse error — fall back quietly.
		return emptyVolumeData();
	} finally {
		clearTimeout(timeout);
	}
}
