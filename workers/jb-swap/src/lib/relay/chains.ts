import {
	isRelayVmType,
	RELAY_API_BASE,
	RelayApiError,
	type RelayChain,
} from "./types";

const NATIVE = "0x0000000000000000000000000000000000000000";
const TTL_MS = 5 * 60 * 1000;
let cache: { at: number; data: RelayChain[] } | null = null;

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

/** Map a raw `/chains` entry to a normalized RelayChain. Pure + testable. */
export function parseChain(raw: Record<string, unknown>): RelayChain {
	const currency = (raw?.currency ?? {}) as Record<string, unknown>;
	const vmType = isRelayVmType(raw?.vmType) ? raw.vmType : "evm";
	const rawIcon = raw?.iconUrl ?? raw?.logoUrl;
	return {
		id: parseNumericId(raw?.id),
		name: String(raw?.name ?? ""),
		displayName: String(raw?.displayName ?? raw?.name ?? ""),
		vmType,
		currency: {
			symbol: String(currency?.symbol ?? ""),
			decimals: parseDecimals(currency?.decimals),
			address: String(currency?.address ?? (vmType === "evm" ? NATIVE : "")),
		},
		iconUrl: typeof rawIcon === "string" ? rawIcon : undefined,
	};
}

async function safeBody(res: Response) {
	try {
		return await res.json();
	} catch {
		return undefined;
	}
}

/** Fetch the supported chains from Relay (cached 5min). Inject `fetchImpl` in tests. */
export async function fetchChains(options?: {
	force?: boolean;
	fetchImpl?: typeof fetch;
}): Promise<RelayChain[]> {
	if (!options?.force && cache && Date.now() - cache.at < TTL_MS) {
		return cache.data;
	}
	const f = options?.fetchImpl ?? fetch;
	const res = await f(`${RELAY_API_BASE}/chains`);
	if (!res.ok) {
		throw new RelayApiError("GET /chains failed", res.status, await safeBody(res));
	}
	const json = (await res.json()) as Record<string, unknown> | unknown[];
	const rawList = Array.isArray(json)
		? json
		: (json as Record<string, unknown>)?.chains;
	const list = Array.isArray(rawList)
		? (rawList as Record<string, unknown>[])
		: [];
	const data = list
		.filter((item): item is Record<string, unknown> => item != null && typeof item === "object")
		.map(parseChain)
		.filter((c) => Number.isFinite(c.id));
	cache = { at: Date.now(), data };
	return data;
}

export function clearChainsCache() {
	cache = null;
}
