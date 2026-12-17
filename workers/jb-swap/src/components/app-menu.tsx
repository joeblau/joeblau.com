"use client";

import { lazy, Suspense, useCallback, useState } from "react";

import { HapticButton } from "@/components/haptic-button";
import { MenuIcon } from "@/components/icons";
import type { OrderType } from "@/components/settings-panels";
import { useTranslations } from "@/i18n/locale-provider";
import type { Denomination } from "@/lib/denomination";
import type { NormalizedQuoteFees } from "@/lib/relay/types";
import { cn } from "@/lib/utils";

export {
	DENOMINATION_KEY,
	isDenomination,
	type Denomination,
} from "@/lib/denomination";

let appMenuSheetPromise: Promise<typeof import("./app-menu-sheet")> | null =
	null;

function loadAppMenuSheet() {
	if (!appMenuSheetPromise) {
		appMenuSheetPromise = import("./app-menu-sheet");
	}
	return appMenuSheetPromise;
}

export function preloadAppMenuSheet(): void {
	void loadAppMenuSheet();
}

const LazyAppMenuSheet = lazy(() =>
	loadAppMenuSheet().then((m) => ({ default: m.AppMenuSheet })),
);

/**
 * Bottom-row menu button. Lazily loads and mounts the Vaul bottom-sheet with
 * theme, denomination, language, order type, slippage, and fee breakdown panels
 * only after the user opens it (preloaded on hover/focus).
 */
export function AppMenu({
	className,
	denomination,
	onDenominationChange,
	orderType,
	onOrderTypeChange,
	slippage,
	onSlippageChange,
	fees,
	feeLoading,
	open: openProp,
	onOpenChange,
	disabled,
}: {
	className?: string;
	denomination: Denomination;
	onDenominationChange: (value: Denomination) => void;
	/** Order type (market | limit) + its setter. */
	orderType: OrderType;
	onOrderTypeChange: (value: OrderType) => void;
	/** Slippage tolerance (fraction, e.g. 0.005 = 0.5%) + its setter. */
	slippage: number;
	onSlippageChange: (value: number) => void;
	/** Live quote fee breakdown (null until a quote resolves). */
	fees: NormalizedQuoteFees | null;
	feeLoading?: boolean;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	disabled?: boolean;
}) {
	const t = useTranslations();
	const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
	const isControlled = openProp !== undefined;
	const open = isControlled ? openProp : uncontrolledOpen;
	const [everOpened, setEverOpened] = useState(open);

	if (open && !everOpened) {
		setEverOpened(true);
	}

	const setOpen = useCallback(
		(next: boolean) => {
			if (next && disabled) return;
			if (next) {
				preloadAppMenuSheet();
				setEverOpened(true);
			}
			if (!isControlled) setUncontrolledOpen(next);
			onOpenChange?.(next);
		},
		[disabled, isControlled, onOpenChange],
	);

	const shouldMountSheet = everOpened || open;

	return (
		<>
			<HapticButton
				type="button"
				disabled={disabled}
				aria-label={t("menu.triggerAriaLabel")}
				onPointerEnter={preloadAppMenuSheet}
				onFocus={preloadAppMenuSheet}
				onClick={() => setOpen(true)}
				className={cn(
					"flex size-12 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground transition-colors hover:bg-secondary/80 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50",
					className,
				)}
			>
				<MenuIcon className="size-5" />
			</HapticButton>

			{shouldMountSheet && (
				<Suspense fallback={null}>
					<LazyAppMenuSheet
						open={open}
						onOpenChange={setOpen}
						denomination={denomination}
						onDenominationChange={onDenominationChange}
						orderType={orderType}
						onOrderTypeChange={onOrderTypeChange}
						slippage={slippage}
						onSlippageChange={onSlippageChange}
						fees={fees}
						feeLoading={feeLoading}
					/>
				</Suspense>
			)}
		</>
	);
}
