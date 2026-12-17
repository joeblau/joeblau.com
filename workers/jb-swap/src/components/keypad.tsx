"use client";

import { HapticButton } from "@/components/haptic-button";
import { DeleteIcon } from "@/components/icons";
import { useTranslations } from "@/i18n/locale-provider";
import { cn } from "@/lib/utils";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"];

/**
 * The bare numeric keypad grid. Always rendered (use this where the keypad
 * should be permanently visible, e.g. inside the slippage panel). Keys emit
 * "0"-"9", ".", or "back" to the parent.
 */
export function Keypad({
	onKey,
	disabled,
	className,
}: {
	onKey: (key: string) => void;
	disabled?: boolean;
	className?: string;
}) {
	const t = useTranslations();
	return (
		<div className={cn("grid grid-cols-3", className)}>
			{KEYS.map((k) => (
				<HapticButton
					key={k}
					wrapperClassName="grid"
					type="button"
					disabled={disabled}
					onClick={() => onKey(k)}
					aria-label={k === "back" ? t("keypad.deleteKeyAriaLabel") : k}
					className="flex h-14 items-center justify-center rounded-2xl text-2xl font-semibold text-foreground transition-colors active:bg-foreground/10 disabled:cursor-not-allowed disabled:opacity-40"
				>
					{k === "back" ? <DeleteIcon className="size-6" /> : k}
				</HapticButton>
			))}
		</div>
	);
}

/**
 * Touch / narrow-viewport keypad. Shown purely via CSS media query
 * `(max-width: 767px), (pointer: coarse)` (`.mobile-keypad-host` in globals.css)
 * so SSR and first paint agree with zero matchMedia hydration flash.
 * Smoothly collapses when `hidden` is true (e.g. receive-QR mode).
 */
export function MobileKeypad({
	onKey,
	hidden,
	disabled,
}: {
	onKey: (key: string) => void;
	hidden?: boolean;
	disabled?: boolean;
}) {
	return (
		<div
			aria-hidden={hidden || undefined}
			inert={hidden || undefined}
			className={cn(
				"mobile-keypad-host transition-[grid-template-rows,opacity] duration-[120ms] ease-out motion-reduce:transition-none",
				hidden
					? "pointer-events-none grid-rows-[0fr] opacity-0"
					: "grid-rows-[1fr] opacity-100",
			)}
		>
			<div className="overflow-hidden">
				<Keypad
					onKey={onKey}
					disabled={disabled || hidden}
					className={cn(
						"pt-2 transition-transform duration-[120ms] ease-out motion-reduce:transition-none",
						hidden ? "translate-y-4" : "translate-y-0",
					)}
				/>
			</div>
		</div>
	);
}
