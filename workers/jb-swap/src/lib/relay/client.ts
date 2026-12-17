import {
	convertViemChainToRelayChain,
	createClient,
	getClient,
	LogLevel,
	MAINNET_RELAY_API,
} from "@relayprotocol/relay-sdk";

import { SUPPORTED_EVM_CHAINS } from "./evm-chains";

let created = false;
let dynamicChainsLoaded = false;
let dynamicChainsInflight: Promise<void> | null = null;

/**
 * Create (once) and return the singleton Relay SDK client, pre-seeded with our
 * supported EVM chains so `execute()` and `adaptViemWallet` work synchronously
 * across all major chains (not just Ethereum mainnet).
 */
export function ensureRelayClient() {
	if (!created) {
		const baseApiUrl =
			process.env.NEXT_PUBLIC_RELAY_API_URL?.trim() || MAINNET_RELAY_API;
		createClient({
			baseApiUrl,
			source: "swap.joeblau.com",
			logLevel: LogLevel.Error,
			chains: SUPPORTED_EVM_CHAINS.map((chain) =>
				convertViemChainToRelayChain(chain),
			),
		});
		created = true;
	}
	return getClient();
}

/**
 * Ensure the Relay SDK client's `chains` registry includes `chainId` (fetching
 * Relay's dynamic chain configs once if needed for long-tail chains outside our
 * static EVM seed list). Single-flight deduplicated.
 */
export async function ensureRelayChains(chainId?: number): Promise<void> {
	const client = ensureRelayClient();
	if (chainId != null && client.chains.some((c) => c.id === chainId)) {
		return;
	}
	if (dynamicChainsLoaded) return;
	if (!dynamicChainsInflight) {
		dynamicChainsInflight = import("@relayprotocol/relay-sdk/chain-utils")
			.then(({ configureDynamicChains }) => configureDynamicChains())
			.then(() => {
				dynamicChainsLoaded = true;
			})
			.finally(() => {
				dynamicChainsInflight = null;
			});
	}
	await dynamicChainsInflight;
}
