"use client";

import { useCallback, useSyncExternalStore } from "react";

type Listener = () => void;

interface CacheEntry {
	raw: string | null;
	value: unknown;
	hasValue: boolean;
	validate?: (value: unknown) => boolean;
}

const listenersByKey = new Map<string, Set<Listener>>();
const cacheByKey = new Map<string, CacheEntry>();
const memoryOverrides = new Map<string, unknown>();

function notifyListeners(key: string) {
	const listeners = listenersByKey.get(key);
	if (!listeners) return;
	for (const listener of listeners) {
		listener();
	}
}

function subscribeKey(key: string, listener: Listener): () => void {
	let set = listenersByKey.get(key);
	if (!set) {
		set = new Set();
		listenersByKey.set(key, set);
	}
	set.add(listener);

	const onStorage = (e: StorageEvent) => {
		if (e.key !== key && e.key !== null) return;
		memoryOverrides.delete(key);
		cacheByKey.delete(key);
		listener();
	};
	if (typeof window !== "undefined") {
		window.addEventListener("storage", onStorage);
	}

	return () => {
		if (typeof window !== "undefined") {
			window.removeEventListener("storage", onStorage);
		}
		const current = listenersByKey.get(key);
		if (current) {
			current.delete(listener);
			if (current.size === 0) {
				listenersByKey.delete(key);
			}
		}
	};
}

function getClientSnapshot<T>(
	key: string,
	initial: T,
	validate?: (value: unknown) => value is T,
): T {
	if (typeof window === "undefined") return initial;
	if (memoryOverrides.has(key)) {
		return memoryOverrides.get(key) as T;
	}
	let raw: string | null = null;
	try {
		raw = window.localStorage.getItem(key);
	} catch {
		return initial;
	}
	if (raw === null) {
		cacheByKey.delete(key);
		return initial;
	}
	const cached = cacheByKey.get(key);
	if (cached && cached.raw === raw && cached.validate === validate) {
		return cached.hasValue ? (cached.value as T) : initial;
	}
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!validate || validate(parsed)) {
			const resolved = Object.is(parsed, initial) ? initial : (parsed as T);
			cacheByKey.set(key, {
				raw,
				value: resolved,
				hasValue: true,
				validate,
			});
			return resolved;
		}
	} catch {
		// Fall through to invalid cache entry -> returns initial.
	}
	cacheByKey.set(key, {
		raw,
		value: undefined,
		hasValue: false,
		validate,
	});
	return initial;
}

/**
 * Persist a preference in `localStorage` while keeping SSR and the first client
 * render in sync without unconditional post-hydration re-renders.
 *
 * - Uses `useSyncExternalStore` with a cached per-key snapshot so when
 *   `localStorage` is empty or matches `initial`, `Object.is(client, server)`
 *   is `true` and React schedules zero hydration re-renders.
 * - Accepts an optional runtime `validate` guard so corrupt/legacy JSON falls
 *   back cleanly to `initial` instead of leaking unvalidated types.
 * - Writes to `localStorage` only on explicit updates (never clobbering another
 *   tab's concurrent write on initial hydration).
 * - Subscribes to `window` `"storage"` events so changes propagate across tabs.
 */
export function usePersistentState<T>(
	key: string,
	initial: T,
	validate?: (value: unknown) => value is T,
) {
	const subscribe = useCallback(
		(onStoreChange: Listener) => subscribeKey(key, onStoreChange),
		[key],
	);
	const getSnapshot = useCallback(
		() => getClientSnapshot(key, initial, validate),
		[key, initial, validate],
	);
	const getServerSnapshot = useCallback(() => initial, [initial]);

	const value = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

	const setValue = useCallback(
		(next: T | ((prev: T) => T)) => {
			const prev = getClientSnapshot(key, initial, validate);
			const resolved =
				typeof next === "function"
					? (next as (prev: T) => T)(prev)
					: next;
			try {
				const serialized = JSON.stringify(resolved);
				if (typeof window !== "undefined") {
					window.localStorage.setItem(key, serialized);
				}
				memoryOverrides.delete(key);
				cacheByKey.set(key, {
					raw: serialized,
					value: resolved,
					hasValue: true,
					validate,
				});
			} catch {
				// Ignore write failures (quota, private mode) while keeping UI responsive.
				memoryOverrides.set(key, resolved);
			}
			notifyListeners(key);
		},
		[key, initial, validate],
	);

	return [value, setValue] as const;
}
