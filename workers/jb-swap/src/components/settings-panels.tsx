"use client";

import NumberFlow, { type Format } from "@number-flow/react";
import {
	ArrowLeftRight,
	Check,
	ChevronRight,
	Receipt,
	SlidersHorizontal,
	Target,
	Zap,
} from "lucide-react";
import { useState } from "react";

import { HapticButton } from "@/components/haptic-button";
import { Keypad } from "@/components/keypad";
import { useTranslations } from "@/i18n/locale-provider";
import { MAX_SLIPPAGE_FRACTION } from "@/lib/relay/constants";
import type { NormalizedQuoteFees } from "@/lib/relay/types";
import { formatPlainDecimal, formatSignedUsd } from "@/lib/relay/units";
import { cn } from "@/lib/utils";

export type OrderType = "market" | "limit";

const SLIPPAGE_FORMATS: readonly Format[] = Array.from(
	{ length: 5 },
	(_, fractionDigits) => ({
		minimumFractionDigits: fractionDigits,
		maximumFractionDigits: 4,
		useGrouping: false,
	}),
);

/** Slippage presets as fractions: 0.1% / 0.5% / 1.0%. */
export const SLIPPAGE_PRESETS = [0.001, 0.005, 0.01];
const MAX_PCT = MAX_SLIPPAGE_FRACTION * 100;

/** Format a fraction as a percent string with trailing zeros trimmed. */
export function formatPct(fraction: number) {
	const clamped = Math.max(0, Math.min(fraction, MAX_SLIPPAGE_FRACTION));
	return `${formatPlainDecimal(clamped * 100, 4, "round")}%`;
}

/** Shared menu-row look: icon + label + current value + chevron. */
function SettingsRow({
	icon: Icon,
	label,
	value,
	onOpen,
}: {
	icon: typeof SlidersHorizontal;
	label: string;
	value: string;
	onOpen: () => void;
}) {
	return (
		<HapticButton
			type="button"
			onClick={onOpen}
			wrapperClassName="block w-full"
			className="flex h-12 w-full cursor-pointer items-center gap-3 rounded-full bg-foreground/[0.06] px-4 text-left text-base font-medium text-foreground transition-colors hover:bg-foreground/10"
		>
			<Icon className="size-5 shrink-0 text-muted-foreground" />
			<span className="flex-1">{label}</span>
			<span className="text-muted-foreground tabular-nums">{value}</span>
			<ChevronRight className="size-5 shrink-0 text-muted-foreground" />
		</HapticButton>
	);
}

/** Menu row that opens the slippage panel; shows the current tolerance. */
export function SlippageRow({
	value,
	onOpen,
}: {
	value: number;
	onOpen: () => void;
}) {
	const t = useTranslations();
	return (
		<SettingsRow
			icon={SlidersHorizontal}
			label={t("slippage.title")}
			value={formatPct(value)}
			onOpen={onOpen}
		/>
	);
}

/** Menu row that opens the fee breakdown; shows the current total fee. */
export function FeeBreakdownRow({
	total,
	loading,
	onOpen,
}: {
	total: number | null;
	loading?: boolean;
	onOpen: () => void;
}) {
	const t = useTranslations();
	const value = loading ? "…" : total != null ? formatSignedUsd(total) : "—";
	return (
		<SettingsRow
			icon={Receipt}
			label={t("menu.feeBreakdown")}
			value={value}
			onOpen={onOpen}
		/>
	);
}

/** Value (fraction) as a trimmed percent string, e.g. 0.005 -> "0.5". */
const pctString = (fraction: number) =>
	formatPlainDecimal(
		Math.max(0, Math.min(fraction, MAX_SLIPPAGE_FRACTION)) * 100,
		4,
		"round",
	);

/**
 * The pushed-in slippage view: preset chips + a custom value shown with
 * NumberFlow and entered via the in-app numpad (no device keyboard). Clamps
 * values to `[0, 50]%` and caps precision to 4 fractional digits so display
 * and committed state always agree.
 */
export function SlippageControls({
	value,
	onChange,
}: {
	value: number;
	onChange: (v: number) => void;
}) {
	const [input, setInput] = useState(() => pctString(value));
	const [prevValue, setPrevValue] = useState(value);

	if (value !== prevValue) {
		setPrevValue(value);
		const parsed = Number.parseFloat(input);
		if (!Number.isFinite(parsed) || Math.abs(parsed / 100 - value) > 1e-9) {
			setInput(pctString(value));
		}
	}

	const selectPreset = (preset: number) => {
		setInput(pctString(preset));
		onChange(preset);
	};

	const handleKey = (key: string) => {
		setInput((current) => {
			let next: string;
			if (key === "back") {
				next = current.length > 1 ? current.slice(0, -1) : "0";
			} else if (key === ".") {
				if (current.includes(".")) return current;
				next = `${current}.`;
			} else {
				const candidate = current === "0" ? key : current + key;
				const dot = candidate.indexOf(".");
				if (dot !== -1 && candidate.length - dot - 1 > 4) return current;
				const pct = Number.parseFloat(candidate);
				if (!Number.isFinite(pct) || pct > MAX_PCT) {
					next = formatPlainDecimal(MAX_PCT, 4, "round");
				} else {
					next = candidate;
				}
			}
			const pct = Number.parseFloat(next);
			const clamped =
				Number.isFinite(pct) && pct >= 0 ? Math.min(pct, MAX_PCT) : 0;
			onChange(clamped / 100);
			return next;
		});
	};

	const dot = input.indexOf(".");
	const fractionDigits = dot === -1 ? 0 : Math.min(input.length - dot - 1, 4);
	const displayNum = Number(input);

	return (
		<div className="flex flex-col gap-4">
			<div className="flex gap-2">
				{SLIPPAGE_PRESETS.map((preset) => {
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
			{/* NumberFlow display — no <input>, so the device keyboard never opens. */}
			<div className="flex items-center justify-center rounded-2xl bg-foreground/[0.06] px-4 py-5 text-4xl font-bold tabular-nums text-foreground">
				<NumberFlow
					value={Number.isFinite(displayNum) ? displayNum : 0}
					locales="en-US"
					suffix={input.endsWith(".") ? "." : ""}
					format={SLIPPAGE_FORMATS[fractionDigits]}
				/>
				<span>%</span>
			</div>
			<Keypad onKey={handleKey} />
		</div>
	);
}

/** The pushed-in fee-breakdown view: read-only network / relayer / app / total. */
export function FeeBreakdownPanel({
	fees,
	loading,
}: {
	fees: NormalizedQuoteFees | null;
	loading?: boolean;
}) {
	const t = useTranslations();
	if (!fees) {
		return (
			<p className="py-8 text-center text-sm text-muted-foreground">
				{loading ? "…" : t("swapCard.actionLabel.enterAmount")}
			</p>
		);
	}
	const rows = [
		{ label: t("fees.network"), value: formatSignedUsd(fees.gasUsd) },
		{ label: t("fees.relayer"), value: formatSignedUsd(fees.relayerUsd) },
		...(fees.appUsd !== 0
			? [{ label: t("fees.app"), value: formatSignedUsd(fees.appUsd) }]
			: []),
	];
	return (
		<div className="flex flex-col divide-y divide-foreground/[0.06] rounded-2xl bg-foreground/[0.04] px-4">
			{rows.map((r) => (
				<div key={r.label} className="flex items-center justify-between py-3">
					<span className="text-base text-muted-foreground">{r.label}</span>
					<span className="text-base font-semibold tabular-nums text-foreground">
						{r.value}
					</span>
				</div>
			))}
			<div className="flex items-center justify-between py-3">
				<span className="text-base font-semibold text-foreground">
					{t("fees.total")}
				</span>
				<span className="text-base font-bold tabular-nums text-foreground">
					{formatSignedUsd(fees.totalUsd)}
				</span>
			</div>
		</div>
	);
}

/** Menu row that opens the order-type picker; shows the current type. */
export function OrderRow({
	value,
	onOpen,
}: {
	value: OrderType;
	onOpen: () => void;
}) {
	const t = useTranslations();
	return (
		<SettingsRow
			icon={ArrowLeftRight}
			label={t("menu.order")}
			value={value === "market" ? t("order.market") : t("order.limit")}
			onOpen={onOpen}
		/>
	);
}

/**
 * The pushed-in order-type view. Limit orders are disabled until backed by a
 * real limit-order protocol so users can never select "Limit" and silently
 * execute an immediate market swap.
 */
export function OrderPanel({
	value,
	onSelect,
}: {
	value: OrderType;
	onSelect: (value: OrderType) => void;
}) {
	const t = useTranslations();
	const options = [
		{
			value: "market" as const,
			icon: Zap,
			label: t("order.market"),
			desc: t("order.marketDesc"),
			disabled: false,
		},
		{
			value: "limit" as const,
			icon: Target,
			label: t("order.limit"),
			desc: t("order.limitDesc"),
			disabled: true,
		},
	];
	return (
		<div className="flex flex-col gap-2">
			{options.map((o) => {
				const selected = o.value === value;
				return (
					<HapticButton
						key={o.value}
						type="button"
						disabled={o.disabled}
						wrapperClassName="block w-full"
						onClick={() => {
							if (!o.disabled) onSelect(o.value);
						}}
						className={cn(
							"flex w-full items-start gap-3 rounded-2xl p-3 text-left transition-colors",
							o.disabled
								? "cursor-not-allowed bg-foreground/[0.04] opacity-55"
								: selected
									? "bg-foreground/10"
									: "bg-foreground/[0.06] hover:bg-foreground/10",
						)}
					>
						<o.icon className="mt-0.5 size-5 shrink-0 text-foreground" />
						<div className="min-w-0 flex-1">
							<div className="flex items-center gap-2">
								<p className="font-semibold text-foreground">{o.label}</p>
								{o.disabled && (
									<span className="rounded-full bg-foreground/10 px-2 py-0.5 text-xs font-medium text-muted-foreground">
										{t("order.comingSoon")}
									</span>
								)}
							</div>
							<p className="text-sm leading-snug text-muted-foreground">
								{o.desc}
							</p>
						</div>
						{selected && (
							<Check className="mt-0.5 size-5 shrink-0 text-foreground" />
						)}
					</HapticButton>
				);
			})}
		</div>
	);
}
