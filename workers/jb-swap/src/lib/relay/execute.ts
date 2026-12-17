import {
	evmDeadAddress,
	execute,
	isDeadAddress,
	type AdaptedWallet,
} from "@relayprotocol/relay-sdk";

import { adaptedWalletForSolanaUnsupported } from "@/lib/wallet-adapter";

import { ensureRelayChains, ensureRelayClient } from "./client";
import type { NormalizedQuote } from "./types";

type ExecuteParams = Parameters<typeof execute>[0];
export type ExecuteProgress = Parameters<NonNullable<ExecuteParams["onProgress"]>>[0];

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

function isAnyDeadAddress(addr: string | null | undefined): boolean {
	if (!addr) return false;
	const lower = addr.trim().toLowerCase();
	return (
		lower === evmDeadAddress.toLowerCase() ||
		lower === ZERO_ADDRESS ||
		isDeadAddress(addr) ||
		isDeadAddress(lower)
	);
}

/**
 * Execute a normalized quote with a connected wallet. This SIGNS AND SUBMITS
 * real transaction(s) via Relay's executeSteps — only invoke it from a user
 * gesture with a connected, funded wallet.
 *
 * Enforces:
 * - Relay client + origin chain config initialized before execution.
 * - Quote is not expired.
 * - Origin VM is supported (fails loudly on non-EVM origins).
 * - Neither sender nor recipient is a dead/preview burn address (case-insensitive).
 * - Connected signing wallet matches the quote's bound sender address.
 * - Wallet is switched to the quote's origin chain before submitting.
 * - Optional `AbortSignal` propagates cleanly to Relay SDK's `abortController`.
 */
export async function executeSwap(
	quote: NormalizedQuote,
	wallet: AdaptedWallet,
	onProgress?: (progress: ExecuteProgress) => void,
	options?: { signal?: AbortSignal },
) {
	if (options?.signal?.aborted) {
		throw new Error("Transaction cancelled");
	}

	if (quote.originVmType && quote.originVmType !== "evm") {
		adaptedWalletForSolanaUnsupported();
	}

	if (quote.expiresAt != null && Date.now() >= quote.expiresAt) {
		throw new Error("Quote expired — please refresh and try again.");
	}

	const raw = quote.raw as
		| {
				details?: {
					sender?: string;
					recipient?: string;
					currencyIn?: { currency?: { chainId?: number; vmType?: string } };
				};
		  }
		| undefined;

	const rawVmType = raw?.details?.currencyIn?.currency?.vmType;
	if (rawVmType && rawVmType !== "evm") {
		adaptedWalletForSolanaUnsupported();
	}

	const quoteSender = quote.sender ?? raw?.details?.sender ?? null;
	const quoteRecipient = quote.recipient ?? raw?.details?.recipient ?? null;

	if (isAnyDeadAddress(quoteSender)) {
		throw new Error("Cannot execute a preview quote — reconnect and refresh.");
	}
	if (isAnyDeadAddress(quoteRecipient)) {
		throw new Error("Recipient cannot be a burn address.");
	}

	const originChainId =
		quote.originChainId ?? raw?.details?.currencyIn?.currency?.chainId;
	if (originChainId == null || !Number.isFinite(originChainId)) {
		throw new Error("Missing origin chain ID on quote.");
	}

	ensureRelayClient();

	// Overlap read-only wallet identity/chain queries with Relay chain warmup.
	const [signerAddress, currentChainId] = await Promise.all([
		wallet.address(),
		wallet.getChainId(),
		ensureRelayChains(originChainId),
	]);

	if (
		quoteSender &&
		signerAddress &&
		quoteSender.toLowerCase() !== signerAddress.toLowerCase()
	) {
		throw new Error(
			"Connected wallet changed since quote — please wait for a fresh quote.",
		);
	}

	if (options?.signal?.aborted) {
		throw new Error("Transaction cancelled");
	}

	// Relay SDK's `sendTransactionSafely` polls `wallet.getChainId()` without
	// calling `wallet.switchChain()`. Switch proactively before executing.
	if (currentChainId !== originChainId) {
		await wallet.switchChain(originChainId);
	}

	if (options?.signal?.aborted) {
		throw new Error("Transaction cancelled");
	}

	const execPromise = execute({
		quote: quote.raw as ExecuteParams["quote"],
		wallet,
		onProgress,
	}) as Promise<unknown> & { abortController?: AbortController };

	const onAbort = () => {
		execPromise.abortController?.abort();
	};
	options?.signal?.addEventListener("abort", onAbort, { once: true });

	try {
		return await execPromise;
	} catch (err) {
		if (err instanceof Error) throw err;
		throw new Error(
			typeof err === "string" && err.trim() !== ""
				? err
				: "Transaction failed",
		);
	} finally {
		options?.signal?.removeEventListener("abort", onAbort);
	}
}
