"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

// Browser-only values like the local theme must match the server on the first render.
export function useHydrated() {
	return useSyncExternalStore(subscribe, () => true, () => false);
}
