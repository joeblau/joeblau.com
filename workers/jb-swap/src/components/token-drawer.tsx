"use client";

import { lazy, Suspense, useCallback, useEffect, useState } from "react";

import { HapticButton } from "@/components/haptic-button";
import { useTranslations } from "@/i18n/locale-provider";
import type { TokenRow } from "@/lib/token-row";
import { cn } from "@/lib/utils";

export { price, tokenKey, type TokenRow } from "@/lib/token-row";

type Variant = "from" | "to";

let sheetModulePromise: Promise<typeof import("./token-drawer-sheet")> | null =
	null;

function loadTokenDrawerSheet() {
	if (!sheetModulePromise) {
		sheetModulePromise = import("./token-drawer-sheet");
	}
	return sheetModulePromise;
}

export function preloadTokenDrawerSheet(): void {
	void loadTokenDrawerSheet();
}

const LazyTokenDrawerSheet = lazy(() =>
	loadTokenDrawerSheet().then((m) => ({ default: m.TokenDrawerSheet })),
);

const LazySelectedHeader = lazy(() =>
	loadTokenDrawerSheet().then((m) => ({ default: m.SelectedHeader })),
);

export function TokenBox({
	variant,
	selected = null,
	triggerClassName,
	onSelect,
	onSetAmount,
	onSetMax,
	slippage,
	fee,
	feeLoading,
	onOpenSlippage,
	connected,
	hasEvmWallet,
	heldTokens,
	heldLoading,
	walletAddress,
	recipientAddress,
	onRecipientAddressChange,
	recipientInvalid,
	onConnect,
	onDisconnect,
	genAddress,
	onToggleGenAddress,
	open: openProp,
	onOpenChange,
	disabled,
}: {
	variant: Variant;
	selected?: TokenRow | null;
	triggerClassName?: string;
	onSelect?: (token: TokenRow) => void;
	onSetAmount?: (amount: string) => void;
	onSetMax?: (token: TokenRow) => void;
	slippage?: number;
	fee?: number | null;
	feeLoading?: boolean;
	onOpenSlippage?: () => void;
	connected?: boolean;
	hasEvmWallet?: boolean;
	heldTokens?: TokenRow[] | null;
	heldLoading?: boolean;
	walletAddress?: string | null;
	recipientAddress?: string;
	onRecipientAddressChange?: (addr: string) => void;
	recipientInvalid?: boolean;
	onConnect?: () => void;
	onDisconnect?: () => void;
	genAddress?: boolean;
	onToggleGenAddress?: () => void;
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
				preloadTokenDrawerSheet();
				setEverOpened(true);
			}
			if (!isControlled) setUncontrolledOpen(next);
			onOpenChange?.(next);
		},
		[disabled, isControlled, onOpenChange],
	);

	const label =
		variant === "from"
			? t("tokenDrawer.variant.from")
			: t("tokenDrawer.variant.to");

	// Keyboard shortcut (web): ⌘F / Ctrl+F opens From, ⌘K / Ctrl+K opens To.
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (disabled) return;
			if (document.getElementById("privy-dialog")) return;
			if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
			const k = e.key.toLowerCase();
			if ((variant === "from" && k === "f") || (variant === "to" && k === "k")) {
				e.preventDefault();
				setOpen(true);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [variant, setOpen, disabled]);

	const headerDisplayAddress =
		variant === "to" && recipientAddress?.trim()
			? recipientAddress.trim()
			: walletAddress;

	const shouldMountSheet = everOpened || open;

	return (
		<>
			<div
				className={cn(
					"relative block text-left transition-colors",
					triggerClassName,
				)}
			>
				<div className="absolute inset-0">
					<HapticButton
						type="button"
						disabled={disabled}
						onPointerEnter={preloadTokenDrawerSheet}
						onFocus={preloadTokenDrawerSheet}
						onClick={() => setOpen(true)}
						aria-label={t("tokenDrawer.trigger.selectTokenAriaLabel", { label })}
						wrapperClassName="grid size-full"
						className="size-full cursor-pointer disabled:cursor-not-allowed"
					/>
				</div>
				<div className="pointer-events-none relative flex min-h-[3.75rem] flex-col justify-center">
					{selected ? (
						<div key="selected" className="animate-fade-in">
							<Suspense fallback={null}>
								<LazySelectedHeader
									variant={variant}
									token={selected}
									displayAddress={headerDisplayAddress}
									onSetAmount={onSetAmount}
									onSetMax={onSetMax}
									slippage={slippage}
									fee={fee}
									feeLoading={feeLoading}
									onOpenSlippage={onOpenSlippage}
									disabled={disabled}
								/>
							</Suspense>
						</div>
					) : (
						<div key="placeholder">
							<span className="block text-5xl font-semibold text-foreground/30">
								{t("tokenDrawer.placeholder.label", { label })}
							</span>
							<kbd className="pointer-events-none absolute right-0 top-1/2 hidden h-5 -translate-y-1/2 select-none items-center gap-1 rounded border bg-muted px-1.5 font-sans text-[10px] font-medium text-muted-foreground md:inline-flex">
								<span className="text-xs">⌘</span>
								{variant === "from" ? "F" : "K"}
							</kbd>
						</div>
					)}
				</div>
			</div>

			{shouldMountSheet && (
				<Suspense fallback={null}>
					<LazyTokenDrawerSheet
						variant={variant}
						label={label}
						open={open}
						onOpenChange={setOpen}
						selected={selected}
						onSelect={onSelect}
						connected={connected}
						hasEvmWallet={hasEvmWallet}
						heldTokens={heldTokens}
						heldLoading={heldLoading}
						walletAddress={walletAddress}
						recipientAddress={recipientAddress}
						onRecipientAddressChange={onRecipientAddressChange}
						recipientInvalid={recipientInvalid}
						onConnect={onConnect}
						onDisconnect={onDisconnect}
						genAddress={genAddress}
						onToggleGenAddress={onToggleGenAddress}
					/>
				</Suspense>
			)}
		</>
	);
}
