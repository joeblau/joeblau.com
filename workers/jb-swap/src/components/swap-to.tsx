"use client";

import { HapticButton } from "@/components/haptic-button";
import { ArrowUpDownIcon } from "@/components/icons";
import {
	AmountInput,
	ConversionValue,
	Pill,
	trim,
} from "@/components/swap-field";
import { TokenBox } from "@/components/token-drawer";
import type { TokenRow } from "@/lib/token-row";
import { cn } from "@/lib/utils";

export interface SwapToProps {
	token: TokenRow | null;
	onSelectToken: (token: TokenRow) => void;
	walletAddress?: string | null;
	recipientAddress: string;
	onRecipientAddressChange: (address: string) => void;
	recipientInvalid?: boolean;
	slippage: number;
	fee: number | null;
	feeLoading: boolean;
	onOpenSlippage: () => void;
	amount: number;
	usd: number;
	mode: "token" | "usd";
	onToggleMode: () => void;
	collapsed: boolean;
	pickerOpen: boolean;
	onPickerOpenChange: (open: boolean) => void;
	disabled?: boolean;
}

/**
 * The "You receive" side of a swap: a token picker plus a muted, read-only
 * animated amount that flips between token and USD denomination.
 */
export function SwapTo({
	token,
	onSelectToken,
	walletAddress,
	recipientAddress,
	onRecipientAddressChange,
	recipientInvalid,
	slippage,
	fee,
	feeLoading,
	onOpenSlippage,
	amount,
	usd,
	mode,
	onToggleMode,
	collapsed,
	pickerOpen,
	onPickerOpenChange,
	disabled,
}: SwapToProps) {
	return (
		<section className="group relative rounded-3xl bg-card px-4 pb-0 pt-6">
			<div
				aria-hidden
				className="pointer-events-none absolute inset-0 rounded-3xl transition-colors group-hover:bg-foreground/[0.03]"
			/>
			<TokenBox
				variant="to"
				selected={token}
				onSelect={onSelectToken}
				walletAddress={walletAddress}
				recipientAddress={recipientAddress}
				onRecipientAddressChange={onRecipientAddressChange}
				recipientInvalid={recipientInvalid}
				slippage={slippage}
				fee={fee}
				feeLoading={feeLoading}
				onOpenSlippage={onOpenSlippage}
				open={pickerOpen}
				onOpenChange={onPickerOpenChange}
				disabled={disabled}
				triggerClassName={cn(
					"-mx-4 -mt-6 w-[calc(100%+2rem)] px-4 pb-4 pt-6",
					collapsed ? "rounded-3xl" : "rounded-t-3xl",
				)}
			/>
			<div
				className={cn(
					"grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none",
					collapsed
						? "grid-rows-[0fr] opacity-0"
						: "grid-rows-[1fr] opacity-100",
				)}
				aria-hidden={collapsed || undefined}
				inert={collapsed || undefined}
			>
				<div className="overflow-hidden">
					<div className="relative">
						<div className="absolute inset-0">
							<HapticButton
								type="button"
								disabled={disabled || collapsed}
								onClick={() => onPickerOpenChange(true)}
								tabIndex={-1}
								aria-hidden
								wrapperClassName="grid size-full"
								className="size-full cursor-pointer disabled:cursor-not-allowed"
							/>
						</div>
						<div className="pointer-events-none relative flex flex-col items-center gap-2 p-2">
							<AmountInput
								value={trim(mode === "token" ? amount : usd)}
								prefix={mode === "usd" ? "$" : undefined}
								muted
							/>
							<Pill onClick={onToggleMode} disabled={disabled || collapsed}>
								<span className="opacity-50">=</span>{" "}
								<ConversionValue
									mode={mode}
									usd={usd}
									units={amount}
									symbol={token?.symbol ?? ""}
								/>
								<ArrowUpDownIcon className="size-3.5" />
							</Pill>
						</div>
					</div>
				</div>
			</div>
		</section>
	);
}
