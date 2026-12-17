"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { Drawer } from "vaul";

import { useTranslations } from "@/i18n/locale-provider";
import { MAX_SLIPPAGE_FRACTION } from "@/lib/relay/constants";
import { formatPlainDecimal } from "@/lib/relay/units";
import { cn } from "@/lib/utils";

/**
 * Controlled slippage picker drawer. Values flow in/out as a FRACTION
 * (0.5% = 0.005) bounded to `[0, MAX_SLIPPAGE_FRACTION]` (0%–50%).
 * Keeps a local text draft while typing so clearing, trailing `"."`, and
 * `"0.0"` never snap back or inflate `0.05%` to `5%`.
 */

const PRESETS = [0.001, 0.005, 0.01]; // 0.1% / 0.5% / 1.0% as fractions
const MAX_PCT = MAX_SLIPPAGE_FRACTION * 100;

function formatPctString(fraction: number) {
	return formatPlainDecimal(
		Math.max(0, Math.min(fraction, MAX_SLIPPAGE_FRACTION)) * 100,
		4,
		"round",
	);
}

function formatPct(fraction: number) {
	return `${formatPctString(fraction)}%`;
}

export function SlippageDrawer({
	open,
	onOpenChange,
	value,
	onChange,
}: {
	open: boolean;
	onOpenChange: (o: boolean) => void;
	value: number;
	onChange: (v: number) => void;
}) {
	const t = useTranslations();
	const [draft, setDraft] = useState(() => formatPctString(value));
	const [prevOpen, setPrevOpen] = useState(open);
	const [prevValue, setPrevValue] = useState(value);

	// Re-sync local draft when the drawer opens or parent changes value externally.
	if (open !== prevOpen) {
		setPrevOpen(open);
		if (open) setDraft(formatPctString(value));
	}
	if (value !== prevValue) {
		setPrevValue(value);
		const draftNum = Number.parseFloat(draft);
		if (
			!Number.isFinite(draftNum) ||
			Math.abs(draftNum / 100 - value) > 1e-9
		) {
			setDraft(formatPctString(value));
		}
	}

	const handleCustom = (raw: string) => {
		const normalized = raw.replace(/,/g, ".");
		// Allow intermediate empty string, digits, and at most one decimal with <= 4 dp.
		if (!/^\d*(?:\.\d{0,4})?$/.test(normalized)) return;
		setDraft(normalized);
		if (normalized === "" || normalized === ".") return;
		const pct = Number.parseFloat(normalized);
		if (!Number.isFinite(pct) || pct < 0) return;
		const clampedPct = Math.min(pct, MAX_PCT);
		if (clampedPct !== pct) {
			setDraft(formatPlainDecimal(clampedPct, 4, "round"));
		}
		onChange(clampedPct / 100);
	};

	const selectPreset = (preset: number) => {
		setDraft(formatPctString(preset));
		onChange(preset);
	};

	return (
		<Drawer.Root open={open} onOpenChange={onOpenChange}>
			<Drawer.Portal>
				<Drawer.Overlay className="fixed inset-0 z-50 bg-black/60" />
				<Drawer.Content
					aria-describedby={undefined}
					className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90dvh] max-w-md flex-col overflow-y-auto rounded-t-3xl bg-card outline-none"
				>
					<div className="mx-auto mt-3 h-1.5 w-12 shrink-0 rounded-full bg-foreground/20" />

					<div className="flex flex-col gap-5 px-3 pb-8 pt-4">
						<div className="flex items-center justify-between">
							<Drawer.Title className="text-2xl font-bold text-foreground">
								{t("slippage.title")}
							</Drawer.Title>
							<Drawer.Close className="flex size-9 cursor-pointer items-center justify-center rounded-full bg-foreground/10 text-muted-foreground transition-colors hover:bg-foreground/15">
								<X className="size-5" />
							</Drawer.Close>
						</div>

						<div className="flex gap-2">
							{PRESETS.map((preset) => {
								const active = Math.abs(value - preset) < 1e-9;
								return (
									<button
										key={preset}
										type="button"
										onClick={() => selectPreset(preset)}
										className={cn(
											"flex flex-1 cursor-pointer items-center justify-center rounded-full px-4 py-2.5 text-sm font-semibold transition-colors",
											active
												? "bg-foreground text-background"
												: "bg-foreground/[0.06] text-foreground hover:bg-foreground/10",
										)}
									>
										{formatPct(preset)}
									</button>
								);
							})}
						</div>

						<div className="flex items-center gap-3 rounded-2xl bg-foreground/[0.06] px-4 py-3.5">
							<input
								type="text"
								inputMode="decimal"
								value={draft}
								onChange={(e) => handleCustom(e.target.value)}
								onBlur={() => {
									if (draft === "" || draft === ".") {
										setDraft(formatPctString(value));
									}
								}}
								placeholder={t("slippage.customPlaceholder")}
								className="flex-1 bg-transparent text-base text-foreground placeholder:text-muted-foreground focus:outline-none"
							/>
							<span className="shrink-0 text-base font-semibold text-muted-foreground">
								%
							</span>
						</div>
					</div>
				</Drawer.Content>
			</Drawer.Portal>
		</Drawer.Root>
	);
}
