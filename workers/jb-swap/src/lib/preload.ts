"use client";

import { useCallback, useSyncExternalStore } from "react";

const empty = () => null;

/**
 * Share an import between speculative loading and the actual interaction.
 * Reading a warm module synchronously avoids a new Suspense reveal on first use.
 * A failed preload never poisons the next attempt to open the sheet.
 */
export function createSheetLoader<T>(importSheet: () => Promise<T>) {
	let loaded: T | null = null;
	let pending: Promise<T> | null = null;
	const snapshot = () => loaded;

	function load() {
		pending ??= importSheet()
			.then((module) => {
				loaded = module;
				return module;
			})
			.catch((error) => {
				pending = null;
				throw error;
			});
		return pending;
	}

	function preload() {
		void load().catch(() => {});
	}

	function useSheet(active: boolean, setOpen: (open: boolean) => void) {
		const subscribe = useCallback((notify: () => void) => {
			if (!active || loaded) return () => {};
			let mounted = true;
			load().then(
				() => {
					if (mounted) notify();
				},
				() => {
					// Release modal keyboard guards and let the user try again.
					if (mounted) setOpen(false);
				},
			);
			return () => {
				mounted = false;
			};
		}, [active, setOpen]);

		return useSyncExternalStore(subscribe, snapshot, empty);
	}

	return { preload, useSheet };
}

/** Schedule speculative imports only on a visible, unconstrained connection. */
export function preloadWhenIdle(preload: () => void) {
	const run = () => {
		const { connection } = navigator as Navigator & {
			connection?: { saveData?: boolean; effectiveType?: string };
		};
		if (document.hidden || connection?.saveData) return;
		if (connection?.effectiveType && connection.effectiveType !== "4g") return;
		preload();
	};
	if (typeof window.requestIdleCallback === "function") {
		const id = window.requestIdleCallback(run, { timeout: 1000 });
		return () => window.cancelIdleCallback(id);
	}
	const id = window.setTimeout(run, 100);
	return () => window.clearTimeout(id);
}
