"use client";

import { type CSSProperties, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Recreation of Skiper UI's "Apple AI Gradient" (skiper86, AppleBorderGradient).
 *
 * Pure CSS implementation using `@property --glow-angle` + `@keyframes`
 * rotation (0deg → 360deg over 5s) and CSS opacity transitions with
 * `@starting-style`. Leaves the centre transparent via the eased edge mask in
 * `globals.css` (`.apple-edge-glow`) and mounts nothing when inactive so startup
 * allocates zero overlay DOM nodes or composited layers.
 *
 * NOTE: the original is a paid Skiper UI Pro component; this is an independent
 * recreation of the same effect.
 */
export function AppleBorderGradient({
	preview,
	intensity = "xl",
	className,
}: {
	preview: boolean;
	intensity?: "lg" | "xl" | "2xl" | "3xl";
	className?: string;
}) {
	const [mounted, setMounted] = useState(preview);
	if (preview && !mounted) {
		setMounted(true);
	}
	if (!mounted) return null;

	// Band thickness: how far the gradient reaches inward before fading out.
	const feather = { lg: 22, xl: 32, "2xl": 48, "3xl": 72 }[intensity];

	return (
		<div
			aria-hidden
			data-active={preview ? "true" : undefined}
			className={cn(
				"apple-glow-backdrop pointer-events-none fixed inset-1 z-[100]",
				className,
			)}
			onTransitionEnd={() => {
				if (!preview) setMounted(false);
			}}
		>
			<div
				className={cn(
					"apple-edge-glow absolute inset-0",
					preview && "apple-edge-glow-spin",
				)}
				style={{ "--feather": `${feather}px` } as CSSProperties}
			/>
		</div>
	);
}
