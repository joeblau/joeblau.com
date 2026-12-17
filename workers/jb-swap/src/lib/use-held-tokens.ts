"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import type { TokenRow } from "@/lib/token-row";
import { useWallet } from "@/lib/use-wallet";

// Shared invalidation epoch so SwapCard can trigger an immediate balance refresh
// across mounted consumers after a swap succeeds.
let heldEpoch = 0;
const epochListeners = new Set<() => void>();

function subscribeEpoch(listener: () => void): () => void {
	epochListeners.add(listener);
	return () => {
		epochListeners.delete(listener);
	};
}

function getEpochSnapshot(): number {
	return heldEpoch;
}

/** Trigger all active `useHeldTokens` consumers to re-fetch on-chain balances. */
export function invalidateHeldTokens(): void {
	heldEpoch += 1;
	for (const listener of epochListeners) listener();
}

/**
 * The tokens the connected EVM wallet actually holds (balance > 0), found by
 * multicalling `balanceOf` + `getBalance` across the supported EVM chains.
 * Cancels in-flight RPC/price fetches on wallet change or unmount, and refreshes
 * whenever {@link invalidateHeldTokens} is called (e.g. post-swap).
 *
 * Dynamically loads `@/lib/relay/balances` and `@/lib/relay/token-list` only
 * once an EVM wallet is actually connected so the 182 KB token catalog and
 * multicall helpers stay off initial `/` launch.
 */
export function useHeldTokens(enabled: boolean): {
	tokens: TokenRow[] | null;
	loading: boolean;
	error: boolean;
	refresh: () => void;
} {
	const { connected, evmAddress } = useWallet();
	const epoch = useSyncExternalStore(
		subscribeEpoch,
		getEpochSnapshot,
		getEpochSnapshot,
	);
	const address = enabled && connected ? evmAddress : null;
	const cacheKey = address ? `${address.toLowerCase()}:${epoch}` : null;

	const [state, setState] = useState<{
		key: string | null;
		tokens: TokenRow[] | null;
		error: boolean;
	}>({
		key: cacheKey,
		tokens: null,
		error: false,
	});

	if (state.key !== cacheKey) {
		setState((prev) => ({
			key: cacheKey,
			// Keep showing previous balances for the same address while refreshing
			// post-swap so the UI doesn't flash empty; clear immediately on address change.
			tokens:
				address && prev.key?.startsWith(`${address.toLowerCase()}:`)
					? prev.tokens
					: null,
			error: false,
		}));
	}

	useEffect(() => {
		if (!address || !cacheKey) return;
		const controller = new AbortController();
		Promise.all([
			import("@/lib/relay/balances"),
			import("@/lib/relay/token-list"),
		])
			.then(([{ fetchEvmHeldTokens }, { relayTokens }]) => {
				if (controller.signal.aborted) return null;
				return fetchEvmHeldTokens(address, relayTokens, {
					signal: controller.signal,
				});
			})
			.then((held) => {
				if (held !== null && !controller.signal.aborted) {
					setState({ key: cacheKey, tokens: held, error: false });
				}
			})
			.catch(() => {
				if (!controller.signal.aborted) {
					setState({ key: cacheKey, tokens: [], error: true });
				}
			});
		return () => {
			controller.abort();
		};
	}, [address, cacheKey]);

	const activeTokens = state.key === cacheKey ? state.tokens : null;
	const activeError = state.key === cacheKey ? state.error : false;

	return {
		tokens: activeTokens,
		loading: Boolean(address) && activeTokens === null,
		error: activeError,
		refresh: invalidateHeldTokens,
	};
}
