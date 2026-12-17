"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

import type { RelayChainOption } from "@/lib/relay/token-list";
import type { TokenRow } from "@/lib/token-row";
import {
	type Direction,
	hasVolumeData,
	isValidVolumeData,
	sortChainsByVolume,
	sortTokensByVolume,
	type VolumeData,
} from "@/lib/volume-ranking";

/** How often to refresh the proxy. Matches the route's 60s server-side cache. */
const POLL_INTERVAL_MS = 60_000;

/** Stable empty value for SSR + first client render (avoids hydration mismatch). */
const EMPTY_DATA: VolumeData = { bySymbol: {}, byChainId: {} };

/**
 * Fetch precomputed volume maps from `/api/volume`. Validates BOTH `bySymbol`
 * and `byChainId` as non-null plain objects so malformed responses can never
 * crash drawer renders.
 */
async function fetchVolumeData(signal: AbortSignal): Promise<VolumeData> {
	try {
		const res = await fetch("/api/volume", { signal });
		if (!res.ok) return EMPTY_DATA;
		const data: unknown = await res.json();
		if (!isValidVolumeData(data)) return EMPTY_DATA;
		return data;
	} catch {
		return EMPTY_DATA;
	}
}

/** The two token drawers share a single request and a single refresh timer. */
export function createVolumeRankingStore(load = fetchVolumeData) {
	const listeners = new Set<() => void>();
	let data = EMPTY_DATA;
	let refreshAt = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let pending: AbortController | null = null;

	async function poll() {
		pending?.abort();
		const controller = new AbortController();
		pending = controller;
		refreshAt = Date.now() + POLL_INTERVAL_MS;
		const next = await load(controller.signal);
		if (controller.signal.aborted) return;
		pending = null;
		if (!hasVolumeData(next)) {
			// Retry a failed preload on open. Keep the last good live snapshot.
			refreshAt = 0;
			return;
		}
		data = next;
		for (const listener of listeners) listener();
	}

	function refresh() {
		if (typeof document === "undefined" || !document.hidden) void poll();
		timer = setTimeout(refresh, POLL_INTERVAL_MS);
	}

	// No recurring work until a drawer mounts. A pending request can be
	// adopted by either drawer without a second trip to the proxy.
	function preload() {
		if (listeners.size || Date.now() < refreshAt) return;
		data = EMPTY_DATA;
		void poll();
	}

	function subscribe(listener: () => void) {
		if (listeners.size === 0) {
			preload();
			// Opening late must not extend the lifetime of a warmed snapshot.
			timer = setTimeout(refresh, Math.max(0, refreshAt - Date.now()));
		}
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
			if (listeners.size) return;
			clearTimeout(timer);
			if (pending) {
				pending.abort();
				pending = null;
				refreshAt = 0;
			}
		};
	}

	function getSnapshot() {
		return listeners.size === 0 && Date.now() >= refreshAt ? EMPTY_DATA : data;
	}

	return { subscribe, getSnapshot, preload };
}

const { subscribe, getSnapshot, preload } = createVolumeRankingStore();
export { preload as preloadVolumeRanking };

function getServerSnapshot(): VolumeData {
	return EMPTY_DATA;
}

/**
 * Shared volume-proxy hook exposing memoized sorters. Multiple mounted
 * drawer instances share a single subscription and a single 60s poll.
 */
export function useVolumeRanking() {
	const data = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

	const sortTokens = useCallback(
		(tokens: TokenRow[], direction: Direction) =>
			sortTokensByVolume(tokens, data, direction),
		[data],
	);

	const sortChains = useCallback(
		(chains: RelayChainOption[], direction: Direction) =>
			sortChainsByVolume(chains, data, direction),
		[data],
	);

	return useMemo(
		() => ({ data, sortTokens, sortChains }),
		[data, sortTokens, sortChains],
	);
}
