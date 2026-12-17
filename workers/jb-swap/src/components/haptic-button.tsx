"use client";

import type { ComponentProps } from "react";
import { useCallback, useId, useRef, useSyncExternalStore } from "react";

import { shouldUseHapticOverlay } from "@/lib/platform";
import { cn } from "@/lib/utils";

const noopSubscribe = () => () => {};
const getServerOverlay = () => false;

type HapticButtonProps = ComponentProps<"button"> & {
	wrapperClassName?: string;
};

/**
 * Isolated iOS WebKit overlay path so desktop/Android/non-iOS buttons never
 * pay `useRef`, `useId`, or `useCallback` hook setup during hydration.
 */
function HapticOverlayButton({
	ref: externalRef,
	className,
	children,
	wrapperClassName = "inline-grid",
	disabled,
	...props
}: HapticButtonProps) {
	const innerRef = useRef<HTMLButtonElement>(null);
	const switchId = useId();

	const setButtonRef = useCallback(
		(node: HTMLButtonElement | null) => {
			innerRef.current = node;
			if (typeof externalRef === "function") {
				externalRef(node);
			} else if (externalRef && "current" in externalRef) {
				externalRef.current = node;
			}
		},
		[externalRef],
	);

	return (
		<span className={cn("relative", wrapperClassName)}>
			<button
				ref={setButtonRef}
				className={className}
				disabled={disabled}
				{...props}
			>
				{children}
			</button>
			<span aria-hidden="true" className="haptic-clip">
				<input
					className="haptic-switch"
					id={switchId}
					type="checkbox"
					tabIndex={-1}
					aria-hidden="true"
					ref={(el) => {
						el?.setAttribute("switch", "");
					}}
					onClick={(e) => e.stopPropagation()}
					onChange={() => innerRef.current?.click()}
				/>
				<label
					className="haptic-label"
					htmlFor={switchId}
					aria-hidden="true"
					onClick={(e) => e.stopPropagation()}
				/>
			</span>
		</span>
	);
}

/**
 * A button that plays a native iOS haptic tick on tap, using the Project Fathom
 * technique (https://github.com/m1ckc3s/project-fathom). On desktop/Android/
 * trackpad it skips all overlay hooks and renders a lightweight button directly.
 */
export function HapticButton({
	ref: externalRef,
	className,
	children,
	wrapperClassName = "inline-grid",
	disabled,
	...props
}: HapticButtonProps) {
	const overlay = useSyncExternalStore(
		noopSubscribe,
		shouldUseHapticOverlay,
		getServerOverlay,
	);

	if (overlay && !disabled) {
		return (
			<HapticOverlayButton
				ref={externalRef}
				className={className}
				wrapperClassName={wrapperClassName}
				disabled={disabled}
				{...props}
			>
				{children}
			</HapticOverlayButton>
		);
	}

	return (
		<span className={cn("relative", wrapperClassName)}>
			<button
				ref={externalRef}
				className={className}
				disabled={disabled}
				{...props}
			>
				{children}
			</button>
		</span>
	);
}
