"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { ExecuteProgress } from "@/lib/relay/execute";
import type { NormalizedQuote } from "@/lib/relay/types";
import { useWallet } from "@/lib/use-wallet";

export type ExecStatus =
	| "idle"
	| "preparing"
	| "executing"
	| "success"
	| "error";

export interface ExecResult {
	ok: boolean;
	error: string | null;
}

/**
 * Execute a normalized quote with the connected wallet.
 *
 * Enforces:
 * - Synchronous `inFlightRef` mutual exclusion (prevents double-submission before React commits).
 * - Run-ID generation token so `reset()` / `abort()` prevent stale settlements from clobbering state.
 * - `AbortController` wired into `executeSwap` and aborted on unmount or explicit `abort()`.
 * - Normalizes non-Error thrown strings from Relay SDK into readable messages.
 */
export function useExecuteSwap() {
	const { getAdaptedWallet, connected, connect } = useWallet();
	const [status, setStatus] = useState<ExecStatus>("idle");
	const [error, setError] = useState<string | null>(null);
	const [progress, setProgress] = useState<ExecuteProgress | null>(null);

	const inFlightRef = useRef(false);
	const runIdRef = useRef(0);
	const abortControllerRef = useRef<AbortController | null>(null);

	const abort = useCallback(() => {
		runIdRef.current += 1;
		inFlightRef.current = false;
		abortControllerRef.current?.abort();
		abortControllerRef.current = null;
	}, []);

	useEffect(() => {
		return () => {
			abortControllerRef.current?.abort();
			abortControllerRef.current = null;
		};
	}, []);

	const run = useCallback(
		async (quote: NormalizedQuote): Promise<ExecResult> => {
			if (inFlightRef.current) {
				return { ok: false, error: null };
			}
			setError(null);
			if (!connected) {
				connect();
				return { ok: false, error: null };
			}

			const runId = ++runIdRef.current;
			inFlightRef.current = true;
			const controller = new AbortController();
			abortControllerRef.current = controller;

			try {
				setStatus("preparing");
				const [wallet, { executeSwap }] = await Promise.all([
					getAdaptedWallet(quote.originVmType ?? "evm"),
					import("@/lib/relay/execute"),
				]);
				if (runIdRef.current !== runId || controller.signal.aborted) {
					return { ok: false, error: null };
				}
				setStatus("executing");
				await executeSwap(
					quote,
					wallet,
					(p) => {
						if (runIdRef.current === runId && !controller.signal.aborted) {
							setProgress(p);
						}
					},
					{ signal: controller.signal },
				);
				if (runIdRef.current !== runId || controller.signal.aborted) {
					return { ok: false, error: null };
				}
				setStatus("success");
				return { ok: true, error: null };
			} catch (e) {
				const message =
					e instanceof Error
						? e.message
						: typeof e === "string" && e.trim() !== ""
							? e
							: "Transaction failed";
				if (runIdRef.current === runId && !controller.signal.aborted) {
					setError(message);
					setStatus("error");
				}
				return { ok: false, error: controller.signal.aborted ? null : message };
			} finally {
				if (runIdRef.current === runId) {
					inFlightRef.current = false;
					if (abortControllerRef.current === controller) {
						abortControllerRef.current = null;
					}
				}
			}
		},
		[connected, connect, getAdaptedWallet],
	);

	const reset = useCallback(() => {
		abort();
		setStatus("idle");
		setError(null);
		setProgress(null);
	}, [abort]);

	return {
		run,
		reset,
		abort,
		status,
		error,
		progress,
		busy: status === "preparing" || status === "executing",
	};
}
