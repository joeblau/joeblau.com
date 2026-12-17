import { getQuote } from "@relayprotocol/relay-sdk";

import { ensureRelayClient } from "./client";
import {
	DEFAULT_QUOTE_TTL_MS,
	MAX_SLIPPAGE_FRACTION,
	quoteKind,
} from "./constants";
import {
	isRelayVmType,
	type NormalizedQuote,
	type NormalizedQuoteFees,
	type RelayVmType,
	type SwapKind,
} from "./types";
import { fromBaseUnits, toBaseUnits, toUsdNumber } from "./units";

export { DEFAULT_QUOTE_TTL_MS, MAX_SLIPPAGE_FRACTION, quoteKind } from "./constants";

export interface QuoteRequest {
	user: string;
	recipient?: string;
	originChainId: number;
	originCurrency: string;
	originDecimals: number;
	originVmType?: RelayVmType;
	destinationChainId: number;
	destinationCurrency: string;
	destinationDecimals: number;
	destinationVmType?: RelayVmType;
	/** Human-unit amount (interpreted per `tradeType`, default EXACT_INPUT). */
	amount: string;
	tradeType?: "EXACT_INPUT" | "EXACT_OUTPUT";
	/** Slippage tolerance as a fraction (e.g. `0.005` = 0.5% = 50 bps). */
	slippageTolerance?: number;
}

function finiteNumberOrZero(value: unknown): number {
	const n = Number(value);
	return Number.isFinite(n) ? n : 0;
}

function isPlainNumericString(value: unknown): value is string {
	return (
		typeof value === "string" &&
		value.trim() !== "" &&
		/^-?(?:\d+\.?\d*|\.\d+)$/.test(value.trim())
	);
}

function extractDeadlineMs(raw: Record<string, unknown>): number | null {
	const protocol = raw?.protocol as Record<string, unknown> | undefined;
	const v2 = protocol?.v2 as Record<string, unknown> | undefined;
	const orderData = v2?.orderData as Record<string, unknown> | undefined;
	const output = orderData?.output as Record<string, unknown> | undefined;
	const rawDeadline = output?.deadline;
	const deadlineSec = Number(rawDeadline);
	if (Number.isFinite(deadlineSec) && deadlineSec > 0) {
		// Relay deadlines are unix timestamps in seconds (unless already in ms).
		return deadlineSec > 1e12 ? deadlineSec : deadlineSec * 1000;
	}
	return null;
}

/** Normalize a raw Relay `Execute` quote. Pure — unit-tested with captured payloads. */
export function parseQuote(
	raw: Record<string, unknown>,
	ctx: {
		kind: SwapKind;
		originDecimals: number;
		destinationDecimals: number;
		originVmType?: RelayVmType;
		now?: number;
	},
): NormalizedQuote {
	const details = (raw?.details ?? {}) as Record<string, unknown>;
	const ci = (details?.currencyIn ?? {}) as Record<string, unknown>;
	const co = (details?.currencyOut ?? {}) as Record<string, unknown>;
	const fees = (raw?.fees ?? {}) as Record<string, Record<string, unknown>>;

	// Relay's OpenAPI spec defines `fees.relayer` as the combination of
	// `fees.relayerGas + fees.relayerService`. Decompose without double-counting:
	//   - Network gas = origin `gas` + destination `relayerGas`
	//   - Relayer fee = `relayerService` (falling back to `relayer - relayerGas`
	//     when `relayerService` is absent, or `relayer` when neither breakdown
	//     field is supplied).
	const originGasUsd = toUsdNumber(fees?.gas?.amountUsd);
	const hasRelayerGas = fees?.relayerGas?.amountUsd != null;
	const hasRelayerService = fees?.relayerService?.amountUsd != null;
	const hasRelayer = fees?.relayer?.amountUsd != null;
	const relayerGasUsd = hasRelayerGas ? toUsdNumber(fees.relayerGas.amountUsd) : 0;
	const relayerTotalUsd = hasRelayer ? toUsdNumber(fees.relayer.amountUsd) : 0;
	const relayerServiceUsd = hasRelayerService
		? toUsdNumber(fees.relayerService.amountUsd)
		: hasRelayer
			? relayerTotalUsd - relayerGasUsd
			: 0;

	const f: NormalizedQuoteFees = {
		gasUsd: originGasUsd + relayerGasUsd,
		relayerUsd: relayerServiceUsd,
		appUsd: toUsdNumber(fees?.app?.amountUsd),
		totalUsd: 0,
	};
	f.totalUsd = f.gasUsd + f.relayerUsd + f.appUsd;

	const inBase = String(ci?.amount ?? "0");
	const outBase = String(co?.amount ?? "0");
	const slippage = (details?.slippageTolerance ?? {}) as {
		destination?: { percent?: unknown };
	};

	const safeFromBase = (base: string, decimals: number) => {
		try {
			return fromBaseUnits(base, decimals);
		} catch {
			return "0";
		}
	};

	const ciCurrency = (ci?.currency ?? {}) as Record<string, unknown>;
	const originChainRaw = Number(ciCurrency?.chainId);
	const originChainId =
		Number.isFinite(originChainRaw) && originChainRaw > 0
			? originChainRaw
			: null;
	const rawVmType = ciCurrency?.vmType;
	const originVmType = isRelayVmType(rawVmType)
		? rawVmType
		: ctx.originVmType;

	const fetchedAt = ctx.now ?? Date.now();
	const deadlineMs = extractDeadlineMs(raw);
	const expiresAt =
		deadlineMs != null
			? Math.min(deadlineMs, fetchedAt + DEFAULT_QUOTE_TTL_MS * 2)
			: fetchedAt + DEFAULT_QUOTE_TTL_MS;

	return {
		kind: ctx.kind,
		operation: String(details?.operation ?? ctx.kind),
		in: {
			amount: isPlainNumericString(ci?.amountFormatted)
				? ci.amountFormatted.trim()
				: safeFromBase(inBase, ctx.originDecimals),
			base: inBase,
			usd: toUsdNumber(ci?.amountUsd),
		},
		out: {
			amount: isPlainNumericString(co?.amountFormatted)
				? co.amountFormatted.trim()
				: safeFromBase(outBase, ctx.destinationDecimals),
			base: outBase,
			usd: toUsdNumber(co?.amountUsd),
		},
		rate: finiteNumberOrZero(details?.rate),
		slippagePercent: finiteNumberOrZero(slippage?.destination?.percent),
		timeEstimateSec: finiteNumberOrZero(details?.timeEstimate),
		fees: f,
		sender: typeof details?.sender === "string" ? details.sender : null,
		recipient: typeof details?.recipient === "string" ? details.recipient : null,
		originChainId,
		originVmType,
		fetchedAt,
		expiresAt,
		raw,
	};
}

/** Fetch + normalize a live quote from Relay (read-only; no signing). */
export async function getSwapQuote(req: QuoteRequest): Promise<NormalizedQuote> {
	ensureRelayClient();
	const kind = quoteKind(
		req.originChainId,
		req.originCurrency,
		req.destinationChainId,
		req.destinationCurrency,
		req.originVmType,
		req.destinationVmType,
	);
	const tradeType = req.tradeType ?? "EXACT_INPUT";
	const amountDecimals =
		tradeType === "EXACT_OUTPUT" ? req.destinationDecimals : req.originDecimals;
	const amountBase = toBaseUnits(req.amount, amountDecimals);

	const options: Record<string, unknown> = {};
	if (
		typeof req.slippageTolerance === "number" &&
		Number.isFinite(req.slippageTolerance) &&
		req.slippageTolerance >= 0
	) {
		const clamped = Math.min(req.slippageTolerance, MAX_SLIPPAGE_FRACTION);
		options.slippageTolerance = String(Math.round(clamped * 10_000));
	}

	const raw = (await getQuote({
		chainId: req.originChainId,
		currency: req.originCurrency,
		toChainId: req.destinationChainId,
		toCurrency: req.destinationCurrency,
		amount: amountBase,
		tradeType,
		user: req.user,
		recipient: req.recipient ?? req.user,
		...(Object.keys(options).length > 0 ? { options } : {}),
	})) as unknown as Record<string, unknown>;
	return parseQuote(raw, {
		kind,
		originDecimals: req.originDecimals,
		destinationDecimals: req.destinationDecimals,
		originVmType: req.originVmType,
	});
}
