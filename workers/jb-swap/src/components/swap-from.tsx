"use client";

import { lazy, Suspense, useState } from "react";

import { HapticButton } from "@/components/haptic-button";
import { ArrowUpDownIcon } from "@/components/icons";
import {
	AMOUNT_FIELD_TRANSITION,
	AmountInput,
	ConversionValue,
	Pill,
	useMeasuredHeight,
} from "@/components/swap-field";
import { TokenBox } from "@/components/token-drawer";
import type { TokenRow } from "@/lib/token-row";
import { cn } from "@/lib/utils";

const LazyCryptoAddress = lazy(() =>
	import("@/components/crypto-address").then((m) => ({
		default: m.CryptoAddress,
	})),
);

export interface SwapFromProps {
	token: TokenRow | null;
	onSelectToken: (token: TokenRow) => void;
	amount: string;
	onSetAmount: (amount: string) => void;
	onSetMax: (token: TokenRow) => void;
	mode: "token" | "usd";
	onToggleMode: () => void;
	usd: number;
	units: number;
	connected: boolean;
	hasEvmWallet: boolean;
	heldTokens: TokenRow[] | null;
	heldLoading: boolean;
	walletAddress?: string | null;
	onConnect: () => void;
	onDisconnect: () => void;
	genAddress: boolean;
	onToggleGenAddress: () => void;
	receiveAddress: string | null;
	receivePayload?: string;
	receiveEmptyMessage?: string;
	pickerOpen: boolean;
	onPickerOpenChange: (open: boolean) => void;
	disabled?: boolean;
}

/**
 * The "You pay" side of a swap: a token picker plus an animated amount field
 * that flips between token and USD denomination. In generate-address mode the
 * amount field is replaced by a QR code + vertical address (receive view).
 */
export function SwapFrom({
	token,
	onSelectToken,
	amount,
	onSetAmount,
	onSetMax,
	mode,
	onToggleMode,
	usd,
	units,
	connected,
	hasEvmWallet,
	heldTokens,
	heldLoading,
	walletAddress,
	onConnect,
	onDisconnect,
	genAddress,
	onToggleGenAddress,
	receiveAddress,
	receivePayload,
	receiveEmptyMessage,
	pickerOpen,
	onPickerOpenChange,
	disabled,
}: SwapFromProps) {
	const [measureActive, setMeasureActive] = useState(genAddress);
	if (genAddress && !measureActive) {
		setMeasureActive(true);
	}
	const { ref, height: measuredHeight } = useMeasuredHeight(measureActive);
	const height = measureActive ? (measuredHeight ?? undefined) : undefined;

	return (
		<section className="group relative rounded-3xl bg-card px-4 pb-3 pt-4">
			<div
				aria-hidden
				className="pointer-events-none absolute inset-0 rounded-3xl transition-colors group-hover:bg-foreground/[0.03]"
			/>
			<TokenBox
				variant="from"
				selected={token}
				onSelect={onSelectToken}
				onSetAmount={onSetAmount}
				onSetMax={onSetMax}
				connected={connected}
				hasEvmWallet={hasEvmWallet}
				heldTokens={heldTokens}
				heldLoading={heldLoading}
				walletAddress={walletAddress}
				onConnect={onConnect}
				onDisconnect={onDisconnect}
				genAddress={genAddress}
				onToggleGenAddress={onToggleGenAddress}
				open={pickerOpen}
				onOpenChange={onPickerOpenChange}
				disabled={disabled}
				triggerClassName="-mx-4 -mt-4 w-[calc(100%+2rem)] rounded-t-3xl px-4 pb-4 pt-4"
			/>
			<div
				className={cn("flex flex-col justify-center", AMOUNT_FIELD_TRANSITION)}
				style={height !== undefined ? { height } : undefined}
			>
				<div ref={ref}>
					{genAddress ? (
						<Suspense fallback={null}>
							<LazyCryptoAddress
								address={receiveAddress}
								qrValue={receivePayload}
								token={token}
								arena={token?.logo}
								emptyMessage={receiveEmptyMessage}
							/>
						</Suspense>
					) : (
						<div className="relative">
							<div className="absolute inset-0">
								<HapticButton
									type="button"
									disabled={disabled}
									onClick={() => onPickerOpenChange(true)}
									tabIndex={-1}
									aria-hidden
									wrapperClassName="grid size-full"
									className="size-full cursor-pointer disabled:cursor-not-allowed"
								/>
							</div>
							<div className="pointer-events-none relative flex flex-col items-center gap-2 p-2">
								<AmountInput
									value={amount}
									prefix={mode === "usd" ? "$" : undefined}
								/>
								<Pill onClick={onToggleMode} disabled={disabled}>
									<span className="opacity-50">=</span>{" "}
									<ConversionValue
										mode={mode}
										usd={usd}
										units={units}
										symbol={token?.symbol ?? ""}
									/>
									<ArrowUpDownIcon className="size-3.5" />
								</Pill>
							</div>
						</div>
					)}
				</div>
			</div>
		</section>
	);
}
