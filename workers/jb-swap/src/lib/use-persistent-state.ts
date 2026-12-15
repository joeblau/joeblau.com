"use client";

import { useEffect, useState } from "react";
import { useHydrated } from "./use-hydrated";

function readValue<T>(key: string, initial: T) {
	if (typeof window === "undefined") return initial;
	try {
		const stored = window.localStorage.getItem(key);
		if (stored !== null) return JSON.parse(stored) as T;
	} catch {
		// Keep the default if storage is unavailable or malformed.
	}
	return initial;
}

/** Persist a preference while keeping the server and first client render in sync. */
export function usePersistentState<T>(key: string, initial: T) {
	const hydrated = useHydrated();
	const [value, setValue] = useState(() => readValue(key, initial));
	const [previousKey, setPreviousKey] = useState(key);
	if (previousKey !== key) {
		setPreviousKey(key);
		setValue(() => readValue(key, initial));
	}

	useEffect(() => {
		if (!hydrated) return;
		try {
			window.localStorage.setItem(key, JSON.stringify(value));
		} catch {
			// Ignore write failures (quota, private mode).
		}
	}, [key, value, hydrated]);

	return [hydrated ? value : initial, setValue] as const;
}
