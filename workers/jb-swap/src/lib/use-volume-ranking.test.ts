import { afterEach, expect, mock, setSystemTime, spyOn, test } from "bun:test";

import { createVolumeRankingStore } from "./use-volume-ranking";
import { emptyVolumeData, type VolumeData } from "./volume-ranking";

const snapshot = { bySymbol: { ETH: 42 }, byChainId: { 1: 42 } };

afterEach(() => {
	setSystemTime();
	mock.restore();
});

test("both drawers adopt a pending preload and share one refresh deadline", async () => {
	setSystemTime(100_000);
	const timeout = spyOn(globalThis, "setTimeout");
	const load = mock(async () => snapshot);
	const store = createVolumeRankingStore(load);
	store.preload();
	store.preload();
	expect(timeout).not.toHaveBeenCalled();
	const changed = mock(() => {});
	const from = store.subscribe(changed);
	await Promise.resolve();
	expect(changed).toHaveBeenCalledTimes(1);
	const to = store.subscribe(() => {});
	expect(store.getSnapshot()).toBe(snapshot);
	expect(load).toHaveBeenCalledTimes(1);
	expect(timeout).toHaveBeenCalledTimes(1);
	from();
	to();
});

test("opening late preserves the original refresh time and rejects expired preloads", async () => {
	setSystemTime(100_000);
	const load = mock(async () => snapshot);
	const store = createVolumeRankingStore(load);
	store.preload();
	await Promise.resolve();

	setSystemTime(145_000);
	const timeout = spyOn(globalThis, "setTimeout");
	const stop = store.subscribe(() => {});
	expect(store.getSnapshot()).toBe(snapshot);
	expect(timeout.mock.calls[0]?.[1]).toBe(15_000);
	expect(load).toHaveBeenCalledTimes(1);
	stop();

	setSystemTime(160_000);
	expect(store.getSnapshot()).toEqual(emptyVolumeData());
	const reopen = store.subscribe(() => {});
	expect(load).toHaveBeenCalledTimes(2);
	reopen();
});

test("an empty response is retried on subscribe", async () => {
	const load = mock(async () => emptyVolumeData());
	const store = createVolumeRankingStore(load);
	store.preload();
	await Promise.resolve();
	const stop = store.subscribe(() => {});
	expect(load).toHaveBeenCalledTimes(2);
	stop();
});

test("last unsubscribe aborts and a late result cannot replace a newer poll", async () => {
	const { promise, resolve } = Promise.withResolvers<VolumeData>();
	const load = mock<(signal: AbortSignal) => Promise<VolumeData>>(() => promise);
	const store = createVolumeRankingStore(load);
	const from = store.subscribe(() => {});
	const to = store.subscribe(() => {});
	const signal = load.mock.calls[0][0];
	from();
	expect(signal.aborted).toBe(false);
	to();
	expect(signal.aborted).toBe(true);

	load.mockResolvedValue(snapshot);
	const stop = store.subscribe(() => {});
	await Promise.resolve();
	resolve({ bySymbol: { ETH: 1 }, byChainId: {} });
	await Promise.resolve();
	expect(store.getSnapshot()).toBe(snapshot);
	stop();
});
