"use client";

import { useEffect, useRef, useState } from "react";

import { PREVIEW_USER } from "@/lib/relay/constants";
import type { QuoteRequest } from "@/lib/relay/quote";
import type { NormalizedQuote } from "@/lib/relay/types";

export { PREVIEW_USER };

let quoteModulePromise: Promise<typeof import("@/lib/relay/quote")> | null =
	null;

function loadQuoteModule() {
	if (!quoteModulePromise) {
		quoteModulePromise = import("@/lib/relay/quote").catch((err) => {
			quoteModulePromise = null;
			throw err;
		});
	}
	return quoteModulePromise;
}

export interface SwapQuoteState {
	quote: NormalizedQuote | null;
	loading: boolean;
	error: string | null;
}

const PLAIN_DECIMAL_RE = /^(?:\d+\.?\d*|\.\d+)$/;

function isPositivePlainAmount(amount: string): boolean {
	const trimmed = amount.trim();
	if (!PLAIN_DECIMAL_RE.test(trimmed)) return false;
	const n = Number(trimmed);
	return Number.isFinite(n) && n > 0;
}

function buildQuoteKey(request: QuoteRequest | null): string | null {
	if (!request || !isPositivePlainAmount(request.amount)) return null;
	return JSON.stringify([
		request.originChainId,
		request.originCurrency,
		request.originDecimals,
		request.originVmType ?? "evm",
		request.destinationChainId,
		request.destinationCurrency,
		request.destinationDecimals,
		request.destinationVmType ?? "evm",
		request.amount.trim(),
		request.user || PREVIEW_USER,
		request.recipient ?? "",
		request.tradeType ?? "EXACT_INPUT",
		request.slippageTolerance ?? "",
	]);
}

function isQuoteExpired(quote: NormalizedQuote | null): boolean {
	if (!quote) return false;
	if (quote.expiresAt != null && Date.now() >= quote.expiresAt) return true;
	return false;
}

interface KeyedQuoteState extends SwapQuoteState {
	key: string | null;
}

/**
 * Debounced live Relay quote with background refresh, visibility-wake refresh,
 * strict key-bound isolation (eliminating React commit-to-effect races),
 * quote-expiry eviction, and optional pause during active execution.
 */
export function useSwapQuote(
	request: QuoteRequest | null,
	debounceMs = 400,
	refreshMs = 15000,
	options?: { paused?: boolean },
): SwapQuoteState {
	const paused = options?.paused ?? false;
	const key = buildQuoteKey(request);
	const requestRef = useRef(request);
	const activeKeyRef = useRef<string | null>(key);
	const seqRef = useRef(0);
	const initialInFlightRef = useRef(false);

	useEffect(() => {
		requestRef.current = request;
		activeKeyRef.current = key;
	});

	const [state, setState] = useState<KeyedQuoteState>({
		key,
		quote: null,
		loading: Boolean(key),
		error: null,
	});

	// Synchronously clear state when the key changes so consumers never see a
	// previous pair/recipient/user's quote.
	if (state.key !== key) {
		setState({
			key,
			quote: null,
			loading: Boolean(key),
			error: null,
		});
	}

	// Initial debounced fetch when the request key changes.
	useEffect(() => {
		const id = ++seqRef.current;
		let cancelled = false;
		initialInFlightRef.current = false;

		if (!key) return;
		const reqSnapshot = requestRef.current;
		if (!reqSnapshot) return;

		// Load the SDK during the debounce. The timer still owns the request
		// and retries the import if this speculative load failed.
		if (!quoteModulePromise) void loadQuoteModule().catch(() => {});

		const timer = setTimeout(() => {
			if (cancelled || activeKeyRef.current !== key) return;
			initialInFlightRef.current = true;
			loadQuoteModule()
				.then(({ getSwapQuote }) => {
					if (
						cancelled ||
						id !== seqRef.current ||
						activeKeyRef.current !== key
					) {
						return null;
					}
					return getSwapQuote({
						...reqSnapshot,
						user: reqSnapshot.user || PREVIEW_USER,
					});
				})
				.then((quote) => {
					if (id === seqRef.current) initialInFlightRef.current = false;
					if (
						!quote ||
						cancelled ||
						id !== seqRef.current ||
						activeKeyRef.current !== key
					) {
						return;
					}
					setState({ key, quote, loading: false, error: null });
				})
				.catch((e: unknown) => {
					if (id === seqRef.current) initialInFlightRef.current = false;
					if (cancelled || id !== seqRef.current || activeKeyRef.current !== key) {
						return;
					}
					setState({
						key,
						quote: null,
						loading: false,
						error:
							e instanceof Error
								? e.message
								: typeof e === "string"
									? e
									: "Quote failed",
					});
				});
		}, debounceMs);

		return () => {
			cancelled = true;
			initialInFlightRef.current = false;
			clearTimeout(timer);
		};
	}, [key, debounceMs]);

	// Periodic background refresh + tab-wake refresh while not paused.
	useEffect(() => {
		if (!key || paused || refreshMs <= 0) return;
		let cancelled = false;

		const triggerRefresh = () => {
			// Do not preempt an initial debounced fetch that is still in flight
			// (prevents shared-seq loading livelock).
			if (cancelled || initialInFlightRef.current || activeKeyRef.current !== key) {
				return;
			}
			const reqSnapshot = requestRef.current;
			if (!reqSnapshot) return;
			const id = ++seqRef.current;
			loadQuoteModule()
				.then(({ getSwapQuote }) => {
					if (
						cancelled ||
						id !== seqRef.current ||
						activeKeyRef.current !== key
					) {
						return null;
					}
					return getSwapQuote({
						...reqSnapshot,
						user: reqSnapshot.user || PREVIEW_USER,
					});
				})
				.then((quote) => {
					if (
						!quote ||
						cancelled ||
						id !== seqRef.current ||
						activeKeyRef.current !== key
					) {
						return;
					}
					setState({ key, quote, loading: false, error: null });
				})
				.catch((e: unknown) => {
					if (cancelled || id !== seqRef.current || activeKeyRef.current !== key) {
						return;
					}
					// If the prior quote has expired (or none exists yet), evict it and
					// clear `loading` so expired quotes can never be executed indefinitely.
					setState((prev) => {
						if (prev.key !== key) return prev;
						if (!prev.quote || isQuoteExpired(prev.quote)) {
							return {
								key,
								quote: null,
								loading: false,
								error:
									e instanceof Error
										? e.message
										: typeof e === "string"
											? e
											: "Quote expired",
							};
						}
						return prev.loading ? { ...prev, loading: false } : prev;
					});
				});
		};

		const iv = setInterval(() => {
			if (typeof document !== "undefined" && document.hidden) return;
			triggerRefresh();
		}, refreshMs);

		const onVisibility = () => {
			if (typeof document !== "undefined" && !document.hidden) {
				triggerRefresh();
			}
		};
		if (typeof document !== "undefined") {
			document.addEventListener("visibilitychange", onVisibility);
		}

		return () => {
			cancelled = true;
			clearInterval(iv);
			if (typeof document !== "undefined") {
				document.removeEventListener("visibilitychange", onVisibility);
			}
		};
	}, [key, refreshMs, paused]);

	// Guard against any stale state from a mismatched key.
	if (state.key !== key) {
		return { quote: null, loading: Boolean(key), error: null };
	}

	return {
		quote: state.quote,
		loading: state.loading,
		error: state.error,
	};
}
