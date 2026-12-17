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
async function fetchVolumeData(signal?: AbortSignal): Promise<VolumeData> {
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

// Shared module-level store so mounting both From and To drawers fires ONE
// `/api/volume` poll per 60s instead of duplicate parallel requests, with
// strict sequence ordering so slower earlier polls cannot overwrite newer data.
let sharedData: VolumeData = EMPTY_DATA;
const listeners = new Set<() => void>();
let pollTimer: ReturnType<typeof setInterval> | null = null;
let inflightController: AbortController | null = null;
let pollSeq = 0;

function emit(): void {
	for (const listener of listeners) listener();
}

async function pollOnce(): Promise<void> {
	const seq = ++pollSeq;
	inflightController?.abort();
	const controller = new AbortController();
	inflightController = controller;
	const next = await fetchVolumeData(controller.signal);
	if (seq !== pollSeq || controller.signal.aborted) return;
	if (!hasVolumeData(next)) return;
	sharedData = next;
	emit();
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	if (listeners.size === 1) {
		void pollOnce();
		pollTimer = setInterval(() => {
			if (typeof document !== "undefined" && document.hidden) return;
			void pollOnce();
		}, POLL_INTERVAL_MS);
	}
	return () => {
		listeners.delete(listener);
		if (listeners.size === 0) {
			if (pollTimer !== null) {
				clearInterval(pollTimer);
				pollTimer = null;
			}
			inflightController?.abort();
			inflightController = null;
		}
	};
}

function getSnapshot(): VolumeData {
	return sharedData;
}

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
