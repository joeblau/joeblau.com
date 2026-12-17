import type { VolumeData } from "@/lib/volume-ranking";
import { fetchVolumeProxy } from "@/lib/volume-ranking.server";

/**
 * Server-side proxy for the swap volume-ranking data.
 *
 * - Single-flight coalescing (`inflight`) collapses concurrent cold/expired hits
 *   into 1 upstream CoinGecko call per isolate.
 * - Captures cache timestamps *after* upstream resolves and guards monotonicity
 *   so a slower earlier call never overwrites a newer snapshot.
 * - Applies failure backoff (`FAILURE_BACKOFF_MS`) so a CoinGecko 429 or outage
 *   cannot trigger an unthrottled retry storm.
 * - Uses Cloudflare's `caches.default` (best-effort, canonical URL ignoring
 *   query-string cache busters) plus `max-age=60, s-maxage=60` headers.
 */

export const dynamic = "force-dynamic";

const TTL_MS = 60_000;
const FAILURE_BACKOFF_MS = 30_000;
const CANONICAL_CACHE_URL = "https://swap.joeblau.com/api/volume";

let cache: { data: VolumeData; at: number } | null = null;
let inflight: Promise<VolumeData> | null = null;
let backoffUntil = 0;

function getDefaultEdgeCache(): Cache | null {
	try {
		const c = (globalThis as unknown as { caches?: { default?: Cache } }).caches
			?.default;
		return c ?? null;
	} catch {
		return null;
	}
}

async function fetchCoalesced(): Promise<VolumeData> {
	if (!inflight) {
		inflight = fetchVolumeProxy().finally(() => {
			inflight = null;
		});
	}
	return inflight;
}

export async function GET() {
	const now = Date.now();

	// 1) Serve warm in-memory isolate cache (or stale cache during failure backoff).
	if (cache && (now - cache.at <= TTL_MS || now < backoffUntil)) {
		return Response.json(cache.data, {
			headers: {
				"Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=300",
			},
		});
	}

	// 2) On cold isolate, check Cloudflare edge cache keyed by canonical URL
	//    (ignoring query-string cache busters).
	const edgeCache = getDefaultEdgeCache();
	const cacheKey = new Request(CANONICAL_CACHE_URL, { method: "GET" });
	if (edgeCache && !cache) {
		try {
			const edgeHit = await edgeCache.match(cacheKey);
			if (edgeHit) {
				const cloned = edgeHit.clone();
				const parsed = (await cloned.json()) as VolumeData;
				if (
					parsed &&
					typeof parsed.bySymbol === "object" &&
					parsed.bySymbol !== null &&
					Object.keys(parsed.bySymbol).length > 0
				) {
					cache = { data: parsed, at: Date.now() };
				}
				return edgeHit;
			}
		} catch {
			// Fall through to upstream fetch.
		}
	}

	// 3) If we are in cold failure backoff, return empty immediately without hammering CoinGecko.
	if (!cache && now < backoffUntil) {
		return Response.json(
			{ bySymbol: {}, byChainId: {} },
			{ headers: { "Cache-Control": "public, max-age=15, s-maxage=15" } },
		);
	}

	const data = await fetchCoalesced();
	const finishedAt = Date.now();

	if (Object.keys(data.bySymbol).length > 0) {
		// Monotonic guard: only write if newer than any concurrent update.
		if (!cache || finishedAt >= cache.at) {
			cache = { data, at: finishedAt };
		}
		backoffUntil = 0;
		const response = Response.json(cache.data, {
			headers: {
				"Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=300",
			},
		});
		if (edgeCache) {
			try {
				await edgeCache.put(cacheKey, response.clone());
			} catch {
				// Ignore edge cache put errors.
			}
		}
		return response;
	}

	// Upstream returned empty (429 / timeout / error): engage backoff so we don't
	// hammer CoinGecko on every subsequent request.
	backoffUntil = finishedAt + FAILURE_BACKOFF_MS;

	if (cache) {
		return Response.json(cache.data, {
			headers: {
				"Cache-Control": "public, max-age=30, s-maxage=30, stale-while-revalidate=300",
			},
		});
	}

	return Response.json(data, {
		headers: { "Cache-Control": "public, max-age=15, s-maxage=15" },
	});
}
