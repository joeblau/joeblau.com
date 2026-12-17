import {
	isRelayVmType,
	RELAY_API_BASE,
	RelayApiError,
	type RelayCurrency,
} from "./types";

const PRICE_TIMEOUT_MS = 8_000;
const PRICE_CACHE_TTL_MS = 30_000;
const MAX_PRICE_CACHE_ENTRIES = 256;

const priceCache = new Map<string, { price: number; expiresAt: number }>();
const priceInFlight = new Map<string, Promise<number>>();

function priceCacheKey(chainId: number, address: string): string {
	// EVM hex addresses are case-insensitive; Solana base58 addresses are case-sensitive.
	const normalized =
		address.startsWith("0x") || address.startsWith("0X")
			? address.toLowerCase()
			: address;
	return `${chainId}:${normalized}`;
}

/** Clear the in-memory token price TTL + single-flight cache (used in tests). */
export function clearTokenPriceCache(): void {
	priceCache.clear();
	priceInFlight.clear();
}

function createAbortError(): Error {
	if (typeof DOMException !== "undefined") {
		return new DOMException("The operation was aborted.", "AbortError");
	}
	const err = new Error("The operation was aborted.");
	err.name = "AbortError";
	return err;
}

function awaitWithSignal<T>(
	promise: Promise<T>,
	signal?: AbortSignal,
): Promise<T> {
	if (!signal) return promise;
	if (signal.aborted) return Promise.reject(createAbortError());
	return new Promise<T>((resolve, reject) => {
		const onAbort = () => reject(createAbortError());
		signal.addEventListener("abort", onAbort, { once: true });
		promise.then(
			(val) => {
				signal.removeEventListener("abort", onAbort);
				resolve(val);
			},
			(err) => {
				signal.removeEventListener("abort", onAbort);
				reject(err);
			},
		);
	});
}

function parseNumericId(value: unknown): number {
	if (value == null || value === "" || typeof value === "boolean") {
		return Number.NaN;
	}
	return Number(value);
}

function parseDecimals(value: unknown): number {
	if (value == null || value === "" || typeof value === "boolean") return 18;
	const n = Number(value);
	return Number.isInteger(n) && n >= 0 ? n : 18;
}

/** Map a raw `/currencies/v2` entry to a normalized RelayCurrency. Pure + testable. */
export function parseCurrency(raw: Record<string, unknown>): RelayCurrency {
	const md = (raw?.metadata ?? {}) as Record<string, unknown>;
	const rawLogo = md?.logoURI ?? raw?.logoURI;
	return {
		chainId: parseNumericId(raw?.chainId),
		address: String(raw?.address ?? ""),
		symbol: String(raw?.symbol ?? ""),
		name: String(raw?.name ?? md?.name ?? raw?.symbol ?? ""),
		decimals: parseDecimals(raw?.decimals),
		logoUrl: typeof rawLogo === "string" ? rawLogo : undefined,
		vmType: isRelayVmType(raw?.vmType) ? raw.vmType : undefined,
	};
}

/** Flatten the `/currencies/v2` response (it returns groups-of-arrays or a flat list). Pure. */
export function flattenCurrencies(json: unknown): RelayCurrency[] {
	const rawRows = Array.isArray(json)
		? json
		: (json as Record<string, unknown> | null | undefined)?.currencies;
	const rows = Array.isArray(rawRows) ? rawRows : [];
	const flat: Record<string, unknown>[] = [];
	for (const row of rows) {
		if (Array.isArray(row)) {
			for (const entry of row) {
				if (entry != null && typeof entry === "object") {
					flat.push(entry as Record<string, unknown>);
				}
			}
		} else if (row != null && typeof row === "object") {
			flat.push(row as Record<string, unknown>);
		}
	}
	return flat
		.map(parseCurrency)
		.filter((c) => c.address !== "" && Number.isFinite(c.chainId));
}

async function safeBody(res: Response) {
	try {
		return await res.json();
	} catch {
		return undefined;
	}
}

export interface CurrencySearch {
	term?: string;
	chainIds?: number[];
	address?: string;
	defaultList?: boolean;
	limit?: number;
}

/** Search Relay's currency catalog (token list). Inject `fetchImpl` in tests. */
export async function searchCurrencies(
	params: CurrencySearch,
	fetchImpl: typeof fetch = fetch,
): Promise<RelayCurrency[]> {
	const body: Record<string, unknown> = { limit: params.limit ?? 20 };
	if (params.term) body.term = params.term;
	if (params.chainIds) body.chainIds = params.chainIds;
	if (params.address) body.address = params.address;
	if (params.defaultList) body.defaultList = true;

	const res = await fetchImpl(`${RELAY_API_BASE}/currencies/v2`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
	if (!res.ok) {
		throw new RelayApiError(
			"POST /currencies/v2 failed",
			res.status,
			await safeBody(res),
		);
	}
	return flattenCurrencies(await res.json());
}

async function fetchTokenPriceOnce(
	url: string,
	fetchImpl: typeof fetch,
	options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<number> {
	const timeoutMs = options?.timeoutMs ?? PRICE_TIMEOUT_MS;
	const controller = fetchImpl === fetch ? new AbortController() : null;
	const onExternalAbort = () => controller?.abort();
	if (options?.signal?.aborted) {
		controller?.abort();
	} else {
		options?.signal?.addEventListener("abort", onExternalAbort, { once: true });
	}
	const timer =
		controller && timeoutMs > 0
			? setTimeout(() => controller.abort(), timeoutMs)
			: null;
	try {
		const res = controller
			? await fetchImpl(url, { signal: controller.signal })
			: await fetchImpl(url);
		if (!res.ok) {
			throw new RelayApiError(
				"GET token price failed",
				res.status,
				await safeBody(res),
			);
		}
		const json = (await res.json()) as { price?: unknown } | null;
		const rawPrice = json?.price;
		if (typeof rawPrice !== "number" && typeof rawPrice !== "string") return 0;
		if (typeof rawPrice === "string" && rawPrice.trim() === "") return 0;
		const price = Number(rawPrice);
		return Number.isFinite(price) && price >= 0 ? price : 0;
	} finally {
		if (timer !== null) clearTimeout(timer);
		options?.signal?.removeEventListener("abort", onExternalAbort);
	}
}

/** Live USD price for a token (non-negative finite number, or 0). Inject `fetchImpl` in tests. */
export async function getTokenPrice(
	chainId: number,
	address: string,
	fetchImpl: typeof fetch = fetch,
	options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<number> {
	const url = `${RELAY_API_BASE}/currencies/token/price?address=${encodeURIComponent(
		address,
	)}&chainId=${chainId}`;

	// Bypass module cache when callers inject a custom fetchImpl (keeps unit tests isolated).
	if (fetchImpl !== fetch) {
		return fetchTokenPriceOnce(url, fetchImpl, options);
	}

	if (options?.signal?.aborted) {
		throw createAbortError();
	}

	const key = priceCacheKey(chainId, address);
	const now = Date.now();
	const cached = priceCache.get(key);
	if (cached) {
		if (now < cached.expiresAt) return cached.price;
		priceCache.delete(key);
	}

	let pending = priceInFlight.get(key);
	if (!pending) {
		// Shared single-flight request uses only timeoutMs so one caller's abort
		// never cancels another caller awaiting the same token price.
		pending = fetchTokenPriceOnce(url, fetchImpl, {
			timeoutMs: options?.timeoutMs,
		})
			.then((price) => {
				if (price > 0) {
					if (priceCache.size >= MAX_PRICE_CACHE_ENTRIES) {
						const oldest = priceCache.keys().next().value;
						if (oldest !== undefined) priceCache.delete(oldest);
					}
					priceCache.set(key, {
						price,
						expiresAt: Date.now() + PRICE_CACHE_TTL_MS,
					});
				}
				return price;
			})
			.finally(() => {
				priceInFlight.delete(key);
			});
		priceInFlight.set(key, pending);
	}

	return awaitWithSignal(pending, options?.signal);
}
