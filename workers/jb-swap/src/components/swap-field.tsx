"use client";

import type { Format, NumberFlowProps } from "@number-flow/react";
import {
	type ComponentType,
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";

import { HapticButton } from "@/components/haptic-button";
import { useTranslations } from "@/i18n/locale-provider";
import { formatPlainDecimal } from "@/lib/relay/units";
import { cn } from "@/lib/utils";

/** Trim a number to a clean plain decimal string (never scientific notation; caps at 8 decimals). */
export function trim(n: number, maxDecimals = 8) {
	return formatPlainDecimal(n, maxDecimals, "round");
}

/** Truncate (floor toward zero) a number to a plain decimal string (never rounds up past balance). */
export function trimTruncate(n: number, maxDecimals = 8) {
	return formatPlainDecimal(n, maxDecimals, "truncate");
}

/** Trim a USD value to a clean plain decimal string, capped at 2 decimal places. */
export function trimUsd(n: number) {
	return formatPlainDecimal(n, 2, "round");
}

/**
 * Convert a raw *token unit* string into whatever denomination `mode` is
 * showing, for the Max / Test shortcuts.
 *
 * Floors to the cent instead of rounding, and verifies IEEE-754 inverse
 * division `(cents / 100) / price <= units` so clicking Max in USD mode never
 * exceeds the wallet balance by 1 ULP and never triggers a false
 * "Insufficient balance" lockout.
 */
export function unitsToMode(units: string, mode: "token" | "usd", price: number) {
	if (mode !== "usd") return units;
	if (!(price > 0) || !Number.isFinite(price)) return "0";
	const rawUnits = Number(units);
	if (!Number.isFinite(rawUnits) || rawUnits <= 0) return "0";
	let cents = Math.floor(rawUnits * price * 100);
	while (cents > 0 && cents / 100 / price > rawUnits) {
		cents -= 1;
	}
	if (cents <= 0) return "0";
	return formatPlainDecimal(cents / 100, 2, "truncate");
}

/** Keep only digits and a single decimal point; strip leading zeros. */
export function sanitizeAmount(raw: string) {
	let v = raw.replace(/[^0-9.]/g, "");
	const dot = v.indexOf(".");
	if (dot !== -1) {
		v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, "");
	}
	v = v.replace(/^0+(\d)/, "$1");
	return v === "" || v === "." ? "0" : v;
}

/** Shared CSS height transition for the animated amount fields. */
export const AMOUNT_FIELD_TRANSITION =
	"overflow-hidden transition-[height] duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)]";

type NumberFlowComponent = ComponentType<NumberFlowProps>;

let loadedNumberFlow: NumberFlowComponent | null = null;
let numberFlowPromise: Promise<void> | null = null;
const numberFlowListeners = new Set<() => void>();

function subscribeNumberFlow(listener: () => void) {
	numberFlowListeners.add(listener);
	return () => {
		numberFlowListeners.delete(listener);
	};
}

function getNumberFlowSnapshot(): NumberFlowComponent | null {
	return loadedNumberFlow;
}

function getServerNumberFlowSnapshot(): NumberFlowComponent | null {
	return null;
}

/**
 * Dynamically load `@number-flow/react` once on first non-zero/active numeric
 * display so the cold landing screen (showing static `$0` / `0`) skips
 * shipping, parsing, and registering the NumberFlow custom-element runtime.
 */
export function preloadNumberFlow(): void {
	if (loadedNumberFlow || numberFlowPromise) return;
	numberFlowPromise = import("@number-flow/react")
		.then((mod) => {
			loadedNumberFlow = mod.default;
			for (const listener of numberFlowListeners) listener();
		})
		.catch(() => {
			numberFlowPromise = null;
		});
}

function useLazyNumberFlow(active: boolean): NumberFlowComponent | null {
	const NumberFlow = useSyncExternalStore(
		subscribeNumberFlow,
		getNumberFlowSnapshot,
		getServerNumberFlowSnapshot,
	);
	useEffect(() => {
		if (active && !loadedNumberFlow) {
			preloadNumberFlow();
		}
	}, [active]);
	return NumberFlow;
}

function safeFinite(n: number): number {
	return Number.isFinite(n) ? n : 0;
}

const USD_CONV_FORMAT: Format = {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
};

const TOKEN_CONV_FORMAT: Format = {
	maximumFractionDigits: 8,
	useGrouping: false,
};

const USD_AMOUNT_FORMATS: readonly Format[] = Array.from(
	{ length: 3 },
	(_, fractionDigits) => ({
		minimumFractionDigits: fractionDigits,
		maximumFractionDigits: 2,
		useGrouping: false,
	}),
);

const TOKEN_AMOUNT_FORMATS: readonly Format[] = Array.from(
	{ length: 9 },
	(_, fractionDigits) => ({
		minimumFractionDigits: fractionDigits,
		maximumFractionDigits: 8,
		useGrouping: false,
	}),
);

/**
 * The animated value inside a conversion Pill. In "token" mode the field is
 * entered in token units so the pill shows the USD equivalent ($, 2dp); in
 * "usd" mode it shows the token amount + symbol (up to 8dp, no grouping).
 */
export function ConversionValue({
	mode,
	usd,
	units,
	symbol,
}: {
	mode: "token" | "usd";
	usd: number;
	units: number;
	symbol: string;
}) {
	const safeUsd = safeFinite(usd);
	const safeUnits = safeFinite(units);
	const NumberFlow = useLazyNumberFlow(
		safeUsd !== 0 || safeUnits !== 0 || symbol !== "",
	);

	if (mode === "token") {
		if (!NumberFlow) {
			return (
				<span className="inline-block overflow-hidden tabular-nums">
					${safeUsd.toLocaleString("en-US", USD_CONV_FORMAT)}
				</span>
			);
		}
		return (
			<NumberFlow
				value={safeUsd}
				locales="en-US"
				prefix="$"
				format={USD_CONV_FORMAT}
				className="overflow-hidden [--number-flow-mask-height:0px]"
			/>
		);
	}
	if (!NumberFlow) {
		return (
			<span className="inline-block overflow-hidden tabular-nums">
				{safeUnits.toLocaleString("en-US", TOKEN_CONV_FORMAT)}
				{symbol ? ` ${symbol}` : ""}
			</span>
		);
	}
	return (
		<NumberFlow
			value={safeUnits}
			locales="en-US"
			suffix={symbol ? ` ${symbol}` : ""}
			format={TOKEN_CONV_FORMAT}
			className="overflow-hidden [--number-flow-mask-height:0px]"
		/>
	);
}

export function Pill({
	onClick,
	disabled,
	children,
}: {
	onClick?: () => void;
	disabled?: boolean;
	children: React.ReactNode;
}) {
	return (
		<HapticButton
			type="button"
			onClick={onClick}
			disabled={disabled}
			wrapperClassName="pointer-events-auto inline-grid"
			className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-foreground/[0.07] px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-foreground/[0.12] disabled:cursor-not-allowed disabled:opacity-50"
		>
			{children}
		</HapticButton>
	);
}

/**
 * Animated amount display. Typing, the keypad, and paste are handled globally
 * by SwapCard and always drive the "from" amount.
 */
export function AmountInput({
	value,
	prefix,
	muted,
	sizeClassName = "text-3xl md:text-5xl",
}: {
	value: string;
	prefix?: string;
	muted?: boolean;
	sizeClassName?: string;
}) {
	const t = useTranslations();
	// Dollar values ($ prefix) never show more than 2 decimals; token amounts up to 8.
	const maxFraction = prefix === "$" ? 2 : 8;
	const dot = value.indexOf(".");
	const fractionDigits =
		dot === -1 ? 0 : Math.min(value.length - dot - 1, maxFraction);
	const parsed = Number(value);
	const displayValue = Number.isFinite(parsed) ? parsed : 0;
	const format =
		prefix === "$"
			? USD_AMOUNT_FORMATS[fractionDigits]
			: TOKEN_AMOUNT_FORMATS[fractionDigits];
	const suffix = value.endsWith(".") ? "." : "";
	const NumberFlow = useLazyNumberFlow(displayValue !== 0 || value !== "0");
	const textClass = cn(
		"font-bold tracking-tight [--number-flow-mask-height:0px]",
		sizeClassName,
		muted ? "text-muted-foreground" : "text-foreground",
	);
	return (
		<div
			role="textbox"
			aria-label={t("swapCard.amountInput.ariaLabel")}
			tabIndex={0}
			className="cursor-text overflow-hidden rounded-lg outline-none"
		>
			{NumberFlow ? (
				<NumberFlow
					value={displayValue}
					locales="en-US"
					prefix={prefix}
					suffix={suffix}
					format={format}
					className={textClass}
				/>
			) : (
				<span className={cn("inline-block tabular-nums", textClass)}>
					{prefix ?? ""}
					{displayValue.toLocaleString("en-US", format)}
					{suffix}
				</span>
			)}
		</div>
	);
}

/**
 * Measures the natural (content-box) height of an element and keeps it current
 * across breakpoint/value changes via a ResizeObserver. Pass `enabled = false`
 * to skip mount-time `offsetHeight` reflows and observers until needed.
 */
export function useMeasuredHeight(enabled = true) {
	const ref = useRef<HTMLDivElement>(null);
	const [height, setHeight] = useState<number | null>(null);

	useEffect(() => {
		if (!enabled) return;
		const el = ref.current;
		if (!el) return;
		const measure = () => setHeight(el.offsetHeight);
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		return () => ro.disconnect();
	}, [enabled]);

	return { ref, height: enabled ? height : null };
}
