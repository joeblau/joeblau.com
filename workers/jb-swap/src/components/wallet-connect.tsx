"use client";

import { Wallet } from "lucide-react";

import { HapticButton } from "@/components/haptic-button";
import { useTranslations } from "@/i18n/locale-provider";
import { cn } from "@/lib/utils";

/**
 * Split control shown before a wallet is connected: "Connect Wallet" on the
 * left and a "Generate Address" toggle on the right.
 */
export function ConnectWalletControl({
	onConnect,
	genAddress,
	onToggleGenAddress,
	className,
}: {
	onConnect: () => void;
	genAddress: boolean;
	onToggleGenAddress: () => void;
	className?: string;
}) {
	const t = useTranslations();
	return (
		<div className={cn("flex h-12 w-full items-stretch gap-2", className)}>
			<HapticButton
				type="button"
				onClick={onConnect}
				wrapperClassName="grid flex-1"
				className="flex size-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 active:scale-[0.99]"
			>
				<Wallet className="size-4" />
				{t("wallet.connect")}
			</HapticButton>
			<HapticButton
				type="button"
				role="switch"
				aria-checked={genAddress}
				onClick={onToggleGenAddress}
				wrapperClassName="grid"
				className="flex items-center gap-2.5 rounded-full bg-foreground/[0.08] px-4 text-sm font-medium text-foreground transition-colors hover:bg-foreground/[0.12]"
			>
				{t("wallet.generateAddress")}
				<span
					className={cn(
						"relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
						genAddress ? "bg-primary" : "bg-foreground/25",
					)}
				>
					<span
						className={cn(
							"inline-block size-4 rounded-full bg-background shadow transition-transform",
							genAddress ? "translate-x-[18px]" : "translate-x-0.5",
						)}
					/>
				</span>
			</HapticButton>
		</div>
	);
}
