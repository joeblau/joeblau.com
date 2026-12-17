import type { RelayVmType } from "@/lib/relay/types";

const ADDRESS_FIELD_NAMES = new Set([
	"recipient",
	"address",
	"to",
	"wallet",
	"walletaddress",
	"wallet_address",
	"target_address",
	"targetaddress",
]);

// Standalone 0x + 40 hex chars bounded away from adjacent hex digits so 64-hex
// tx hashes, bytes32 values, or 41-hex typos are never silently truncated into
// fabricated 40-hex EVM addresses.
const HEX_ADDRESS_PATTERN = /(?<![a-fA-F0-9])0x[a-fA-F0-9]{40}(?![a-fA-F0-9])/g;
const STRICT_HEX_ADDRESS = /^0x[a-fA-F0-9]{40}$/;
const STRICT_SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MAX_RECURSION_DEPTH = 4;

/**
 * Validate + normalize a candidate to its `0x`-lowercase form, or null if it
 * isn't a 40-hex EVM address.
 */
export function normalizeEvmAddress(value: string): string | null {
	const trimmed = value.trim();
	if (!STRICT_HEX_ADDRESS.test(trimmed)) return null;
	return trimmed.toLowerCase();
}

export function isValidEvmAddress(value: string): boolean {
	return normalizeEvmAddress(value) !== null;
}

export function isValidSolanaAddress(value: string): boolean {
	return STRICT_SOLANA_ADDRESS.test(value.trim());
}

/** Validate an address string against the target chain's VM family. */
export function isValidAddressForVm(
	value: string,
	vmType: RelayVmType = "evm",
): boolean {
	const trimmed = value.trim();
	if (!trimmed) return false;
	if (vmType === "evm") return isValidEvmAddress(trimmed);
	if (vmType === "svm") return isValidSolanaAddress(trimmed);
	// Other non-EVM chains (bvm, tvm, tonvm, etc.): require non-whitespace ASCII.
	return /^[\x21-\x7e]{8,128}$/.test(trimmed);
}

function extractFromSearchParams(
	searchParams: URLSearchParams,
	depth: number,
): string | null {
	for (const [key, value] of searchParams.entries()) {
		if (!ADDRESS_FIELD_NAMES.has(key.toLowerCase())) continue;
		const candidate =
			normalizeEvmAddress(value) ??
			(depth < MAX_RECURSION_DEPTH
				? extractEvmAddressInternal(value, depth + 1)
				: null);
		if (candidate) return candidate;
	}
	return null;
}

function extractFromUrl(data: string, depth: number): string | null {
	let url: URL;
	try {
		url = new URL(data);
	} catch {
		return null;
	}

	const queryCandidate = extractFromSearchParams(url.searchParams, depth);
	if (queryCandidate) return queryCandidate;

	const hash = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash;
	if (hash) {
		const hashQuery = hash.startsWith("?") ? hash.slice(1) : hash;
		const hashCandidate = extractFromSearchParams(
			new URLSearchParams(hashQuery),
			depth,
		);
		if (hashCandidate) return hashCandidate;
	}

	for (const segment of url.pathname.split("/")) {
		const candidate = normalizeEvmAddress(segment);
		if (candidate) return candidate;
	}

	return null;
}

function extractByPattern(data: string): string | null {
	for (const match of data.matchAll(HEX_ADDRESS_PATTERN)) {
		const candidate = normalizeEvmAddress(match[0]);
		if (candidate) return candidate;
	}
	return null;
}

function extractEvmAddressInternal(data: string, depth: number): string | null {
	const trimmed = data.trim();
	if (!trimmed) return null;

	const directCandidate = normalizeEvmAddress(trimmed);
	if (directCandidate) return directCandidate;

	// EIP-681:
	//   native:  `ethereum:[pay-]<recipient>[@chainId][?value=...]`
	//   ERC-20:  `ethereum:[pay-]<tokenContract>[@chainId]/transfer?address=<recipient>[&uint256=...]`
	// For ERC-20 `/transfer` URIs, the recipient lives in `?address=` — NEVER
	// return the ERC-20 contract address before `@` / `/` as the recipient.
	const ethMatch = trimmed.match(
		/^ethereum:(?:pay-)?([^@/?#]+)(?:@[^/?#]+)?(\/[^?#]+)?(?:\?([^#]*))?/i,
	);
	if (ethMatch) {
		const [, target, fnPath, queryStr] = ethMatch;
		if (fnPath && /^\/transfer$/i.test(fnPath) && queryStr !== undefined) {
			const params = new URLSearchParams(queryStr);
			const recipient = extractFromSearchParams(params, depth);
			if (recipient) return recipient;
			// Do not fall back to the ERC-20 contract address when `/transfer?...`
			// was explicitly provided with no valid recipient parameter.
			return null;
		}
		const schemeCandidate = normalizeEvmAddress(target);
		if (schemeCandidate) return schemeCandidate;
	}

	const urlCandidate = extractFromUrl(trimmed, depth);
	if (urlCandidate) return urlCandidate;

	return extractByPattern(trimmed);
}

/**
 * Pull an EVM address out of an arbitrary QR payload. Strategies in order:
 *
 *   1. Direct 0x-hex (the common case — most wallets encode the raw address).
 *   2. EIP-681 `ethereum:` URI (native target or ERC-20 `/transfer?address=<recipient>`).
 *   3. URL with a recognized query / hash / path segment carrying the addr.
 *   4. Bounded regex fallback — scans for a standalone 0x<40hex> token.
 *
 * Returns the lowercased address or null.
 */
export function extractEvmAddress(data: string): string | null {
	return extractEvmAddressInternal(data, 0);
}
