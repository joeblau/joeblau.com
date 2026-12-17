import tokenListJson from "@/data/relay-token-list.json";
import type { TokenRow } from "@/lib/token-row";

import { isRelayVmType } from "./types";

/** A single entry in a Uniswap-schema token list. */
export interface UniswapToken {
	chainId: number;
	address: string;
	name: string;
	symbol: string;
	decimals: number;
	logoURI?: string;
	extensions?: {
		vmType?: string;
		verified?: boolean;
		chainName?: string;
	};
}

/** The Uniswap-schema token list document (https://uniswap.org/tokenlist.schema.json). */
export interface UniswapTokenList {
	name: string;
	timestamp: string;
	version: { major: number; minor: number; patch: number };
	tokens: UniswapToken[];
}

/** The generated Relay whitelist (regenerate with `bun run build:tokens`). */
export const RELAY_TOKEN_LIST = tokenListJson as UniswapTokenList;

const relayIcon = (chainId: number) =>
	`https://assets.relay.link/icons/${chainId}/light.png`;

/**
 * Map a Uniswap-list token to the app's TokenRow. Preserves the true
 * `RelayVmType` (never silently collapsing `bvm`/`tvm`/`tonvm`/`hypevm`/`lvm`
 * to `"evm"`). Holdings are unknown here, so `amount`/`usd` are zeroed.
 */
export function toTokenRow(t: UniswapToken): TokenRow {
	const rawVm = t.extensions?.vmType;
	const vmType = isRelayVmType(rawVm) ? rawVm : "evm";
	return {
		name: t.name,
		symbol: t.symbol,
		chain: t.extensions?.chainName ?? String(t.chainId),
		chainId: t.chainId,
		address: vmType === "evm" ? t.address.toLowerCase() : t.address,
		// Relay sometimes sends a relative placeholder such as "missing_large.png".
		logo: t.logoURI?.startsWith("https://") ? t.logoURI : relayIcon(t.chainId),
		amount: "0",
		usd: "$0",
		decimals: t.decimals,
		vmType,
	};
}

export interface RelayChainOption {
	chainId: number;
	name: string;
	icon: string;
}

/**
 * Chains pinned to the head of the filter row, in this order. These lead
 * regardless of measured volume — see {@link pinPriorityChains}.
 */
const CHAIN_PRIORITY = [
	1, // Ethereum
	8453, // Base
	42161, // Arbitrum
	10, // Optimism
	4663, // Robinhood Chain
	137, // Polygon
	792703809, // Solana
	56, // BNB
	43114, // Avalanche
	130, // Unichain
];

const CHAIN_PRIORITY_INDEX = new Map<number, number>(
	CHAIN_PRIORITY.map((id, i) => [id, i]),
);

const catalog = (() => {
	const rawTokens = RELAY_TOKEN_LIST.tokens;
	const tokens = new Array<TokenRow>(rawTokens.length);
	const seenChains = new Map<number, RelayChainOption>();
	for (let i = 0; i < rawTokens.length; i++) {
		const t = rawTokens[i];
		const row = toTokenRow(t);
		tokens[i] = row;
		if (!seenChains.has(t.chainId)) {
			seenChains.set(t.chainId, {
				chainId: t.chainId,
				name: row.chain,
				icon: relayIcon(t.chainId),
			});
		}
	}
	const chains = Array.from(seenChains.values()).sort(
		(a, b) => a.chainId - b.chainId,
	);
	return { tokens, chains };
})();

/** Every Relay-supported token, as the app's TokenRow[]. */
export const relayTokens: TokenRow[] = catalog.tokens;

/** Every chain present in the token list, for the drawer's chain filter chips. */
export const relayChains: RelayChainOption[] = catalog.chains;

/**
 * Lift {@link CHAIN_PRIORITY} chains to the front, preserving the incoming
 * order for everything else.
 *
 * This is applied *after* the volume sort, not before: volume ranking would
 * otherwise bury a pinned chain the moment `/api/volume` resolves, so a chain
 * pinned pre-hydration would visibly jump to the back a second after mount.
 * Pinned chains absent from `chains` are skipped. Returns a new array.
 */
export function pinPriorityChains(
	chains: RelayChainOption[],
): RelayChainOption[] {
	const pinnedSlots = new Array<RelayChainOption | undefined>(
		CHAIN_PRIORITY.length,
	);
	const rest: RelayChainOption[] = [];
	for (let i = 0; i < chains.length; i++) {
		const chain = chains[i];
		const slot = CHAIN_PRIORITY_INDEX.get(chain.chainId);
		if (slot !== undefined) {
			pinnedSlots[slot] = chain;
		} else {
			rest.push(chain);
		}
	}
	const result: RelayChainOption[] = [];
	for (let i = 0; i < pinnedSlots.length; i++) {
		const hit = pinnedSlots[i];
		if (hit !== undefined) result.push(hit);
	}
	for (let i = 0; i < rest.length; i++) {
		result.push(rest[i]);
	}
	return result;
}
