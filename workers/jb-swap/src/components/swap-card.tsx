"use client";

import {
	lazy,
	Suspense,
	useCallback,
	useEffect,
	useEffectEvent,
	useMemo,
	useState,
} from "react";

import { AppMenu, preloadAppMenuSheet } from "@/components/app-menu";
import { HapticButton } from "@/components/haptic-button";
import { ArrowUpDownIcon, RotateCcwIcon } from "@/components/icons";
import { MobileKeypad } from "@/components/keypad";
import type { OrderType } from "@/components/settings-panels";
import {
	sanitizeAmount,
	trimTruncate,
	trimUsd,
	unitsToMode,
} from "@/components/swap-field";
import { SwapFrom } from "@/components/swap-from";
import { SwapTo } from "@/components/swap-to";
import { preloadTokenDrawerSheet } from "@/components/token-drawer";
import { useTranslations } from "@/i18n/locale-provider";
import {
	type Denomination,
	DENOMINATION_KEY,
	isDenomination,
} from "@/lib/denomination";
import { isValidAddressForVm } from "@/lib/evm-address";
import { createSheetLoader, preloadWhenIdle } from "@/lib/preload";
import {
	getDeadAddress,
	MAX_SLIPPAGE_FRACTION,
	quoteKind,
} from "@/lib/relay/constants";
import { getTokenPrice } from "@/lib/relay/currencies";
import type { QuoteRequest } from "@/lib/relay/quote";
import type { RelayVmType } from "@/lib/relay/types";
import { toast } from "@/lib/toast";
import { price, tokenKey, type TokenRow } from "@/lib/token-row";
import { useExecuteSwap } from "@/lib/use-execute-swap";
import { invalidateHeldTokens, useHeldTokens } from "@/lib/use-held-tokens";
import { usePersistentState } from "@/lib/use-persistent-state";
import { PREVIEW_USER, useSwapQuote } from "@/lib/use-swap-quote";
import { preloadVolumeRanking } from "@/lib/use-volume-ranking";
import { useWallet } from "@/lib/use-wallet";
import { cn } from "@/lib/utils";

const slippageSheet = createSheetLoader(
	() => import("@/components/slippage-drawer"),
);

const LazyAppleBorderGradient = lazy(() =>
	import("@/components/apple-border-gradient").then((m) => ({
		default: m.AppleBorderGradient,
	})),
);

const NATIVE_ZERO = "0x0000000000000000000000000000000000000000";
const MAX_AMOUNT_LENGTH = 24;

/** Conservative native gas reserve kept back on "Max" so origin gas can be paid. */
function nativeGasReserve(chainId: number): number {
	return chainId === 1 ? 0.002 : 0.0001;
}

/** Map the persisted denomination setting to an amount-input display mode. */
const modeForDenomination = (d: Denomination) => (d === "usd" ? "usd" : "token");

/** Canonical pair classification shared with `quoteKind` (never diverges by symbol). */
function getActionLabel(from: TokenRow | null, to: TokenRow | null) {
	if (!from || !to) return "send" as const;
	return quoteKind(
		from.chainId,
		from.address,
		to.chainId,
		to.address,
		from.vmType,
		to.vmType,
	);
}

function sameAddress(
	a: string,
	b: string,
	vmType: RelayVmType = "evm",
): boolean {
	if (vmType === "evm") return a.trim().toLowerCase() === b.trim().toLowerCase();
	return a.trim() === b.trim();
}

/**
 * Parse a clipboard paste into a plain ASCII decimal string without inflating
 * European comma-decimal inputs (`"1,5"` -> `"1.5"`, `"0,05"` -> `"0.05"`),
 * while still stripping valid thousands grouping (`"1,234.56"` -> `"1234.56"`).
 */
function parsePastedDecimal(raw: string): string | null {
	const trimmed = raw.trim().replace(/\s+/g, "");
	if (!trimmed) return null;
	// Standard US/grouped format: e.g. "1,234", "1,234,567.89"
	if (/^\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(trimmed)) {
		return trimmed.replace(/,/g, "");
	}
	// European comma-decimal without dot: e.g. "1,5", "0,05", "12,3456"
	if (/^\d*,\d+$/.test(trimmed)) {
		return trimmed.replace(",", ".");
	}
	// European dot-thousands + comma-decimal: e.g. "1.234,56"
	if (/^\d{1,3}(?:\.\d{3})+,\d+$/.test(trimmed)) {
		return trimmed.replace(/\./g, "").replace(",", ".");
	}
	// Plain ASCII decimal: e.g. "123", "0.5", ".25"
	if (/^\d*\.?\d*$/.test(trimmed) && /\d/.test(trimmed)) {
		return trimmed;
	}
	return null;
}

/** Truncate a decimal string to at most `maxDecimals` fractional digits without rounding up. */
function truncateDecimalString(raw: string, maxDecimals: number): string {
	const clean = sanitizeAmount(raw);
	const dot = clean.indexOf(".");
	if (dot === -1) return clean;
	const whole = clean.slice(0, dot);
	const frac = clean.slice(dot + 1, dot + 1 + Math.max(0, maxDecimals)).replace(/0+$/, "");
	return frac ? `${whole}.${frac}` : whole || "0";
}

function previewAddressForVm(vmType: RelayVmType = "evm"): string {
	try {
		return getDeadAddress(vmType);
	} catch {
		return PREVIEW_USER;
	}
}

/** Fetch a live unit price for a selected catalog/unpriced token so USD mode works out of the box. */
function useLiveTokenPrice(token: TokenRow | null): number {
	const embeddedPrice = token ? price(token) : 0;
	const tokenId = token ? tokenKey(token) : null;
	const [fetched, setFetched] = useState<{ key: string | null; price: number }>({
		key: null,
		price: 0,
	});

	useEffect(() => {
		if (!token || !tokenId || embeddedPrice > 0) return;
		const controller = new AbortController();
		getTokenPrice(token.chainId, token.address, fetch, {
			signal: controller.signal,
		})
			.then((p) => {
				if (!controller.signal.aborted && p > 0) {
					setFetched({ key: tokenId, price: p });
				}
			})
			.catch(() => {
				// Keep 0 on price fetch failure.
			});
		return () => controller.abort();
	}, [token, tokenId, embeddedPrice]);

	if (embeddedPrice > 0) return embeddedPrice;
	return fetched.key === tokenId ? fetched.price : 0;
}

/** Rough fee for the preview "to" amount only, before a live quote resolves. */
const FEE_USD = 0.25;

export function SwapCard() {
	const t = useTranslations();
	const [denomination, setDenomination] = usePersistentState<Denomination>(
		DENOMINATION_KEY,
		"usd",
		isDenomination,
	);
	const defaultMode = modeForDenomination(denomination);

	const [fromAmount, setFromAmount] = useState("0");
	const [fromToken, setFromToken] = useState<TokenRow | null>(null);
	const [toToken, setToToken] = useState<TokenRow | null>(null);
	const [recipientInput, setRecipientInput] = useState("");
	const [fromOverride, setFromMode] = useState<"token" | "usd" | null>(null);
	const [toOverride, setToMode] = useState<"token" | "usd" | null>(null);
	const fromMode = fromOverride ?? defaultMode;
	const toMode = toOverride ?? defaultMode;

	const [slippage, setSlippageState] = useState(0.005);
	const setSlippage = useCallback((next: number) => {
		if (!Number.isFinite(next) || next < 0) {
			setSlippageState(0);
			return;
		}
		setSlippageState(Math.min(next, MAX_SLIPPAGE_FRACTION));
	}, []);

	const [orderType, setOrderType] = useState<OrderType>("market");
	const [fromOpen, setFromOpen] = useState(false);
	const [toOpen, setToOpen] = useState(false);
	const [menuOpen, setMenuOpen] = useState(false);
	const [slippageOpen, setSlippageOpen] = useState(false);
	const [everSlippageOpen, setEverSlippageOpen] = useState(false);
	const handleSlippageOpenChange = useCallback((next: boolean) => {
		if (next) setEverSlippageOpen(true);
		setSlippageOpen(next);
	}, []);

	const slippageModule = slippageSheet.useSheet(
		slippageOpen,
		handleSlippageOpenChange,
	);

	useEffect(
		() =>
			preloadWhenIdle(() => {
				preloadVolumeRanking();
				preloadTokenDrawerSheet();
				preloadAppMenuSheet();
			}),
		[],
	);

	useEffect(() => {
		if (toToken) return preloadWhenIdle(slippageSheet.preload);
	}, [toToken]);

	// Real wallet connection via Privy (external EVM/SVM wallets only).
	const {
		connected,
		address,
		evmAddress,
		addressForVm,
		connect,
		disconnect,
	} = useWallet();
	const { tokens: heldTokens, loading: heldLoading } = useHeldTokens(true);

	const [genAddress, setGenAddress] = useState(false);
	const [submitting, setSubmitting] = useState(false);
	const exec = useExecuteSwap();

	// Mutually exclusive From / To drawer setters so ⌘F and ⌘K never stack drawers.
	const handleFromOpenChange = useCallback((next: boolean) => {
		setFromOpen(next);
		if (next) {
			preloadVolumeRanking();
			setToOpen(false);
		}
	}, []);
	const handleToOpenChange = useCallback((next: boolean) => {
		setToOpen(next);
		if (next) {
			preloadVolumeRanking();
			setFromOpen(false);
		}
	}, []);

	// Exit generate-address mode automatically once a wallet connects so the user
	// is never trapped after ConnectWalletControl unmounts.
	const [prevConnected, setPrevConnected] = useState(connected);
	if (connected !== prevConnected) {
		setPrevConnected(connected);
		if (connected && genAddress) {
			setGenAddress(false);
		}
	}

	// Reconcile `fromToken` against wallet changes / live `heldTokens` so stale
	// Wallet A balances never linger after disconnect, account switch, or Flip.
	const heldByKey = useMemo(() => {
		const map = new Map<string, TokenRow>();
		if (heldTokens) {
			for (const tok of heldTokens) map.set(tokenKey(tok), tok);
		}
		return map;
	}, [heldTokens]);

	const activeFromToken = useMemo<TokenRow | null>(() => {
		if (!fromToken) return null;
		if (!connected) {
			return fromToken.amount === "0" && fromToken.usd === "$0"
				? fromToken
				: { ...fromToken, amount: "0", usd: "$0", priceUsd: undefined };
		}
		const live = heldByKey.get(tokenKey(fromToken));
		if (live) return live;
		// Connected, but token is not in this wallet's holdings: clear stale balance.
		return fromToken.amount === "0" && fromToken.usd === "$0"
			? fromToken
			: { ...fromToken, amount: "0", usd: "$0", priceUsd: undefined };
	}, [fromToken, connected, heldByKey]);

	const liveFromPrice = useLiveTokenPrice(activeFromToken);
	const liveToPrice = useLiveTokenPrice(toToken);

	const action = getActionLabel(activeFromToken, toToken);
	const isSend = action === "send";
	const canFlip =
		activeFromToken !== null && toToken !== null && !submitting && !genAddress;

	const fromPrice = liveFromPrice;
	const fromInputRaw = Number(fromAmount);
	const fromInput =
		Number.isFinite(fromInputRaw) && fromInputRaw > 0 ? fromInputRaw : 0;
	const fromUnits =
		fromMode === "token"
			? fromInput
			: fromPrice > 0
				? fromInput / fromPrice
				: 0;

	const fromDecimals = activeFromToken?.decimals ?? 8;
	const maxTokenDecimals = Math.min(8, fromDecimals);

	const fromBalance = activeFromToken
		? Number(activeFromToken.amount) || 0
		: 0;
	const insufficient = fromBalance > 0 && fromUnits > fromBalance;

	// Compute the exact plain decimal string sent to Relay without ever rounding
	// half-up above `fromBalance` or emitting scientific notation.
	const quoteAmountString = useMemo(() => {
		if (!activeFromToken || fromUnits <= 0) return "0";
		if (fromMode === "token") {
			return truncateDecimalString(fromAmount, maxTokenDecimals);
		}
		const capped =
			fromBalance > 0 ? Math.min(fromUnits, fromBalance) : fromUnits;
		return trimTruncate(capped, maxTokenDecimals);
	}, [
		activeFromToken,
		fromUnits,
		fromMode,
		fromAmount,
		maxTokenDecimals,
		fromBalance,
	]);

	// Resolve origin user and destination recipient per chain VM family.
	const originVm: RelayVmType = activeFromToken?.vmType ?? "evm";
	const destVm: RelayVmType = toToken?.vmType ?? "evm";
	const effectiveUser = connected
		? addressForVm(originVm)
		: previewAddressForVm(originVm);

	const trimmedRecipient = recipientInput.trim();
	const recipientInvalid =
		trimmedRecipient.length > 0 &&
		toToken !== null &&
		!isValidAddressForVm(trimmedRecipient, destVm);

	const effectiveRecipient = useMemo(() => {
		if (trimmedRecipient.length > 0) {
			return recipientInvalid ? null : trimmedRecipient;
		}
		if (connected) return addressForVm(destVm);
		return previewAddressForVm(destVm);
	}, [trimmedRecipient, recipientInvalid, connected, addressForVm, destVm]);

	const isSelfSend =
		isSend &&
		(!effectiveRecipient ||
			(effectiveUser !== null &&
				sameAddress(effectiveRecipient, effectiveUser, originVm)));

	const unsupportedSource = connected && activeFromToken !== null && originVm !== "evm";

	// Receive-QR address: strictly user-owned & VM-matched (never a hardcoded
	// placeholder address that could trick users into sending real funds away).
	const receiveAddress = connected ? addressForVm(originVm) : null;
	const receiveEmptyMessage = !connected
		? t("wallet.connectToReceive")
		: activeFromToken
			? t("wallet.vmMismatchReceive", { chain: activeFromToken.chain })
			: t("wallet.connectToReceive");

	// Live Relay quote (debounced + auto-refreshed, paused during execution).
	const quoteRequest: QuoteRequest | null =
		!genAddress &&
		!isSelfSend &&
		!recipientInvalid &&
		!unsupportedSource &&
		orderType === "market" &&
		activeFromToken &&
		toToken &&
		effectiveUser &&
		effectiveRecipient &&
		Number(quoteAmountString) > 0
			? {
					user: effectiveUser,
					recipient: effectiveRecipient,
					originChainId: activeFromToken.chainId,
					originCurrency: activeFromToken.address,
					originDecimals: activeFromToken.decimals,
					originVmType: activeFromToken.vmType,
					destinationChainId: toToken.chainId,
					destinationCurrency: toToken.address,
					destinationDecimals: toToken.decimals,
					destinationVmType: toToken.vmType,
					amount: quoteAmountString,
					tradeType: "EXACT_INPUT",
					slippageTolerance: slippage,
				}
			: null;

	const {
		quote,
		loading: quoteLoading,
		error: quoteError,
	} = useSwapQuote(quoteRequest, 400, 15000, { paused: submitting });

	const fromUsd =
		fromPrice > 0
			? fromUnits * fromPrice
			: quote
				? quote.in.usd
				: 0;

	const estimateToUsd =
		activeFromToken && toToken
			? Math.max(0, fromUsd - FEE_USD) * Math.max(0, 1 - slippage)
			: 0;
	const estimateToAmount =
		toToken && liveToPrice > 0 ? estimateToUsd / liveToPrice : 0;

	const parsedQuoteOut = quote ? Number(quote.out.amount) : Number.NaN;
	const safeQuoteOut = Number.isFinite(parsedQuoteOut) ? parsedQuoteOut : 0;

	const toUsd = isSelfSend ? fromUsd : quote ? quote.out.usd : estimateToUsd;
	const toAmount = isSelfSend
		? fromUnits
		: quote
			? safeQuoteOut
			: estimateToAmount;

	const displayFees = isSelfSend ? null : quote ? quote.fees : null;
	const displayFeeUsd = displayFees ? displayFees.totalUsd : null;
	const displayFeeLoading = isSelfSend ? false : quoteLoading;

	const needsRecipient =
		connected &&
		activeFromToken !== null &&
		toToken !== null &&
		(isSelfSend || !effectiveRecipient);

	const canSwap =
		activeFromToken !== null &&
		toToken !== null &&
		fromUnits > 0 &&
		Number(quoteAmountString) > 0 &&
		!insufficient &&
		!recipientInvalid &&
		!needsRecipient &&
		!unsupportedSource &&
		orderType === "market" &&
		(!connected || (quote !== null && !quoteLoading && !quoteError));

	const actionLabel = genAddress
		? t("swapCard.actionLabel.sendFromWallet")
		: activeFromToken === null || toToken === null
			? t("swapCard.actionLabel.selectToken")
			: unsupportedSource
				? t("swapCard.actionLabel.unsupportedSource")
				: orderType === "limit"
					? t("swapCard.actionLabel.limitUnavailable")
					: recipientInvalid
						? t("swapCard.actionLabel.invalidRecipient")
						: needsRecipient
							? t("swapCard.actionLabel.enterRecipient")
							: fromUnits <= 0 || Number(quoteAmountString) <= 0
								? t("swapCard.actionLabel.enterAmount")
								: insufficient
									? t("swapCard.actionLabel.insufficientBalance", {
											symbol: activeFromToken.symbol,
										})
									: connected && quoteLoading
										? t("swapCard.actionLabel.quoting")
										: connected && quoteError
											? t("swapCard.actionLabel.quoteUnavailable")
											: t(`swapCard.action.${action}`);

	const toggleFromMode = () => {
		if (submitting) return;
		if (fromMode === "token") {
			if (fromUsd > 0 || fromUnits === 0) {
				setFromAmount(trimUsd(fromUsd));
			}
			setFromMode("usd");
		} else {
			if (fromUnits > 0 || fromInput === 0) {
				setFromAmount(trimTruncate(fromUnits, maxTokenDecimals));
			}
			setFromMode("token");
		}
	};
	const toggleToMode = () => {
		if (submitting) return;
		setToMode(toMode === "token" ? "usd" : "token");
	};

	const setAmountFromUnits = (units: string) => {
		if (submitting) return;
		if (fromMode === "usd" && fromPrice <= 0) {
			setFromMode("token");
			setFromAmount(truncateDecimalString(units, maxTokenDecimals));
			return;
		}
		setFromAmount(
			fromMode === "token"
				? truncateDecimalString(units, maxTokenDecimals)
				: unitsToMode(units, "usd", fromPrice),
		);
	};

	const setMaxAmount = (token: TokenRow) => {
		if (submitting) return;
		const rawNum = Number(token.amount) || 0;
		const isNative =
			(token.vmType ?? "evm") === "evm" &&
			token.address.toLowerCase() === NATIVE_ZERO;
		let maxUnitsStr = token.amount;
		if (isNative) {
			const reserve = nativeGasReserve(token.chainId);
			const spendable = Math.max(0, rawNum - reserve);
			maxUnitsStr = trimTruncate(spendable, Math.min(8, token.decimals));
		} else {
			maxUnitsStr = truncateDecimalString(
				token.amount,
				Math.min(8, token.decimals),
			);
		}
		const unitPrice = price(token) || liveFromPrice;
		if (fromMode === "usd" && unitPrice <= 0) {
			setFromMode("token");
			setFromAmount(maxUnitsStr);
			return;
		}
		setFromAmount(unitsToMode(maxUnitsStr, fromMode, unitPrice));
	};

	const handleDenominationChange = (next: Denomination) => {
		setDenomination(next);
		const mode = modeForDenomination(next);
		if (mode !== fromMode) {
			if (mode === "usd" && fromUsd > 0) {
				setFromAmount(trimUsd(fromUsd));
			} else if (mode === "token" && fromUnits > 0) {
				setFromAmount(trimTruncate(fromUnits, maxTokenDecimals));
			}
		}
		setFromMode(null);
		setToMode(null);
	};

	const swapTokens = () => {
		if (activeFromToken === null || toToken === null || submitting) return;
		const nextFrom = heldByKey.get(tokenKey(toToken)) ?? toToken;
		setFromToken(nextFrom);
		setToToken(activeFromToken);
	};

	const resetForm = () => {
		if (submitting) return;
		setFromAmount("0");
		setFromToken(null);
		setToToken(null);
		setRecipientInput("");
		setFromMode(null);
		setToMode(null);
		setGenAddress(false);
		exec.reset();
	};

	const isPristine =
		activeFromToken === null &&
		toToken === null &&
		recipientInput.trim() === "" &&
		Number(fromAmount) === 0 &&
		!genAddress;

	const handleDisconnect = () => {
		if (submitting) {
			exec.abort();
			setSubmitting(false);
		}
		void disconnect();
	};

	const handleSubmit = () => {
		if (submitting) return;
		if (genAddress) {
			if (!connected) connect();
			return;
		}
		if (!connected) {
			if (activeFromToken && toToken && fromUnits > 0) connect();
			return;
		}
		if (!canSwap || !quote) {
			if (quoteError) toast.error(quoteError);
			return;
		}
		setSubmitting(true);
		void exec.run(quote).then((res) => {
			setSubmitting(false);
			if (res.ok) {
				invalidateHeldTokens();
				setFromAmount("0");
				setFromToken(null);
				setToToken(null);
				setRecipientInput("");
				setFromMode(null);
				setToMode(null);
				exec.reset();
			} else if (res.error) {
				toast.error(res.error);
			}
		});
	};

	const exceedsDecimals = (s: string) => {
		const limit = fromMode === "usd" ? 2 : maxTokenDecimals;
		const dot = s.indexOf(".");
		return dot !== -1 && s.length - dot - 1 > limit;
	};

	const handleKey = (key: string) => {
		if (submitting || genAddress) return;
		setFromAmount((current) => {
			if (key === "back") {
				return current.length <= 1 ? "0" : current.slice(0, -1);
			}
			if (key === ".") {
				if (current.includes(".") || maxTokenDecimals === 0 && fromMode === "token") {
					return current;
				}
				return `${current}.`;
			}
			const next = sanitizeAmount(current === "0" ? key : current + key);
			if (next.length > MAX_AMOUNT_LENGTH) return current;
			if (exceedsDecimals(next)) return current;
			return next;
		});
	};

	const anyModalOpen = fromOpen || toOpen || menuOpen || slippageOpen;
	const onPhysicalKey = useEffectEvent((key: string) => {
		if (anyModalOpen || genAddress || submitting) return;
		if (document.getElementById("privy-dialog")) return;
		handleKey(key);
	});
	const onPasteAmount = useEffectEvent((parsed: string) => {
		if (anyModalOpen || genAddress || submitting) return;
		if (document.getElementById("privy-dialog")) return;
		const sanitized = sanitizeAmount(parsed).slice(0, MAX_AMOUNT_LENGTH);
		const num = Number(sanitized);
		if (!Number.isFinite(num)) return;
		setFromAmount(
			fromMode === "usd"
				? trimUsd(num)
				: truncateDecimalString(sanitized, maxTokenDecimals),
		);
	});

	useEffect(() => {
		const inField = () => {
			const el = document.activeElement;
			return (
				!!el &&
				(el.tagName === "INPUT" ||
					el.tagName === "TEXTAREA" ||
					(el as HTMLElement).isContentEditable)
			);
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey || inField()) return;
			if (/^[0-9]$/.test(e.key)) {
				onPhysicalKey(e.key);
				e.preventDefault();
			} else if (e.key === "." || e.key === ",") {
				onPhysicalKey(".");
				e.preventDefault();
			} else if (e.key === "Backspace") {
				onPhysicalKey("back");
				e.preventDefault();
			}
		};
		const onPaste = (e: ClipboardEvent) => {
			if (inField()) return;
			const raw = e.clipboardData?.getData("text") ?? "";
			const parsed = parsePastedDecimal(raw);
			if (parsed !== null) {
				onPasteAmount(parsed);
				e.preventDefault();
			}
		};
		document.addEventListener("keydown", onKeyDown);
		document.addEventListener("paste", onPaste);
		return () => {
			document.removeEventListener("keydown", onKeyDown);
			document.removeEventListener("paste", onPaste);
		};
	}, []);

	return (
		<div className="w-full max-w-md rounded-3xl bg-background shadow-[0_0_32px_16px_hsl(var(--background))] animate-swap-enter">
			{/* You pay */}
			<SwapFrom
				token={activeFromToken}
				onSelectToken={setFromToken}
				amount={fromAmount}
				onSetAmount={setAmountFromUnits}
				onSetMax={setMaxAmount}
				mode={fromMode}
				onToggleMode={toggleFromMode}
				usd={fromUsd}
				units={fromUnits}
				connected={connected}
				hasEvmWallet={Boolean(evmAddress)}
				heldTokens={heldTokens}
				heldLoading={heldLoading}
				walletAddress={address}
				onConnect={connect}
				onDisconnect={handleDisconnect}
				genAddress={genAddress}
				onToggleGenAddress={() => {
					const next = !genAddress;
					setGenAddress(next);
					if (!next && !connected) {
						setFromToken(null);
						setFromAmount("0");
					}
				}}
				receiveAddress={receiveAddress}
				receiveEmptyMessage={receiveEmptyMessage}
				pickerOpen={fromOpen}
				onPickerOpenChange={handleFromOpenChange}
				disabled={submitting}
			/>

			{/* Swap direction */}
			<div className="relative z-10 mx-auto -my-3 flex w-fit">
				<span
					aria-hidden
					className="absolute left-1/2 top-1/2 size-9 -translate-x-1/2 -translate-y-1/2 rounded-full bg-background"
				/>
				<HapticButton
					type="button"
					onClick={swapTokens}
					disabled={!canFlip}
					style={
						canFlip
							? {
									background:
										"linear-gradient(hsl(var(--foreground) / 0.07), hsl(var(--foreground) / 0.07)), hsl(var(--card))",
								}
							: undefined
					}
					className={cn(
						"relative flex size-8 items-center justify-center rounded-full transition-colors",
						canFlip
							? "text-muted-foreground"
							: "cursor-not-allowed bg-secondary/40 text-muted-foreground",
					)}
					aria-label={t("swapCard.swapDirection.ariaLabel")}
				>
					<ArrowUpDownIcon className="size-4" />
				</HapticButton>
			</div>

			{/* You receive */}
			<SwapTo
				token={toToken}
				onSelectToken={setToToken}
				walletAddress={connected ? addressForVm(destVm) : null}
				recipientAddress={recipientInput}
				onRecipientAddressChange={setRecipientInput}
				recipientInvalid={recipientInvalid}
				slippage={slippage}
				fee={displayFeeUsd}
				feeLoading={displayFeeLoading}
				onOpenSlippage={() => handleSlippageOpenChange(true)}
				amount={toAmount}
				usd={toUsd}
				mode={toMode}
				onToggleMode={toggleToMode}
				collapsed={genAddress}
				pickerOpen={toOpen}
				onPickerOpenChange={handleToOpenChange}
				disabled={submitting}
			/>

			<MobileKeypad
				onKey={handleKey}
				hidden={genAddress}
				disabled={submitting || anyModalOpen}
			/>

			{/* Action button with the menu button to its left. */}
			<div className="mt-2 flex items-center gap-2">
				<AppMenu
					denomination={denomination}
					onDenominationChange={handleDenominationChange}
					orderType={orderType}
					onOrderTypeChange={setOrderType}
					slippage={slippage}
					onSlippageChange={setSlippage}
					fees={displayFees}
					feeLoading={displayFeeLoading}
					open={menuOpen}
					onOpenChange={setMenuOpen}
					disabled={submitting}
				/>
				<HapticButton
					wrapperClassName="grid flex-1"
					type="button"
					onClick={handleSubmit}
					disabled={submitting || (!genAddress && !canSwap)}
					className="h-12 w-full rounded-full bg-primary text-base font-semibold text-primary-foreground transition-colors hover:bg-primary/90 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-secondary/40 disabled:text-muted-foreground disabled:hover:bg-secondary/40 disabled:active:scale-100"
				>
					{submitting ? t("swapCard.submit.confirming") : actionLabel}
				</HapticButton>
				<HapticButton
					type="button"
					onClick={resetForm}
					disabled={isPristine || submitting}
					aria-label={t("swapCard.reset.ariaLabel")}
					className="flex size-12 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground transition-colors hover:bg-secondary/80 active:scale-95 disabled:cursor-not-allowed disabled:bg-secondary/40 disabled:text-muted-foreground disabled:hover:bg-secondary/40 disabled:active:scale-100"
				>
					<RotateCcwIcon className="size-5" />
				</HapticButton>
			</div>

			{(everSlippageOpen || slippageOpen) && slippageModule && (
				<slippageModule.SlippageDrawer
					open={slippageOpen}
					onOpenChange={handleSlippageOpenChange}
					value={slippage}
					onChange={setSlippage}
				/>
			)}

			{submitting && (
				<Suspense fallback={null}>
					<LazyAppleBorderGradient preview={submitting} intensity="xl" />
				</Suspense>
			)}
		</div>
	);
}
