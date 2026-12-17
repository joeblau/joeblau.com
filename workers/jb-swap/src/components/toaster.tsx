"use client";

import { useTheme } from "next-themes";
import { lazy, Suspense, useEffect, useSyncExternalStore } from "react";

import {
	getToastRequestedServerSnapshot,
	getToastRequestedSnapshot,
	loadSonner,
	markToasterMounted,
	subscribeToastRequested,
} from "@/lib/toast";

const LazySonnerToaster = lazy(() =>
	loadSonner().then((m) => ({ default: m.Toaster })),
);

function MountedToaster({ theme }: { theme: "dark" | "light" }) {
	// Child effects (`LazySonnerToaster`) run before parent effects, so Sonner's
	// ToastState subscriber is registered before queued toasts flush.
	useEffect(() => {
		markToasterMounted(true);
		return () => markToasterMounted(false);
	}, []);

	return <LazySonnerToaster position="top-center" theme={theme} />;
}

/**
 * App toaster — top-center, following the resolved light/dark theme so toasts
 * match the surrounding surfaces. Renders `null` and loads zero `sonner` code
 * until the first toast is actually requested.
 */
export function Toaster() {
	const requested = useSyncExternalStore(
		subscribeToastRequested,
		getToastRequestedSnapshot,
		getToastRequestedServerSnapshot,
	);
	const { resolvedTheme } = useTheme();

	if (!requested) return null;

	return (
		<Suspense fallback={null}>
			<MountedToaster theme={resolvedTheme === "dark" ? "dark" : "light"} />
		</Suspense>
	);
}
