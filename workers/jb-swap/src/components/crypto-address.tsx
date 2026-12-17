"use client";

import { Cuer } from "cuer";

import { useTranslations } from "@/i18n/locale-provider";
import { buildPaymentPayload } from "@/lib/eip681";
import { toast } from "@/lib/toast";
import type { TokenRow } from "@/lib/token-row";
import { cn } from "@/lib/utils";

async function copyTextWithFallback(text: string): Promise<boolean> {
	if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
		try {
			await navigator.clipboard.writeText(text);
			return true;
		} catch {
			// Fall through to execCommand fallback in restricted WebViews / HTTP.
		}
	}
	if (typeof document === "undefined") return false;
	try {
		const textarea = document.createElement("textarea");
		textarea.value = text;
		textarea.setAttribute("readonly", "");
		textarea.style.position = "fixed";
		textarea.style.opacity = "0";
		textarea.style.pointerEvents = "none";
		document.body.appendChild(textarea);
		textarea.focus();
		textarea.select();
		const ok = document.execCommand("copy");
		document.body.removeChild(textarea);
		return ok;
	} catch {
		return false;
	}
}

/**
 * Tap-to-copy receive view: a scannable Cuer QR on the left and a vertical
 * chunked address on the right. Never renders a hardcoded placeholder address
 * as a live deposit QR: when `address` is null/empty (disconnected or VM
 * mismatch), displays `emptyMessage` cleanly instead.
 */
export function CryptoAddress({
	address,
	qrValue,
	token,
	arena,
	emptyMessage,
}: {
	address: string | null;
	qrValue?: string;
	token?: Pick<TokenRow, "chainId" | "address" | "decimals" | "vmType"> | null;
	arena?: string;
	emptyMessage?: string;
}) {
	const t = useTranslations();

	if (!address) {
		return (
			<div className="flex min-h-[140px] w-full items-center justify-center rounded-2xl p-4 text-center text-sm text-muted-foreground">
				{emptyMessage ?? t("wallet.connectToReceive")}
			</div>
		);
	}

	const copy = () => {
		void copyTextWithFallback(address).then((ok) => {
			if (ok) toast.success(t("wallet.addressCopied"));
			else toast.error(t("wallet.copyFailed"));
		});
	};

	const resolvedQrValue =
		qrValue ??
		(token
			? buildPaymentPayload({
					address,
					chainId: token.chainId,
					tokenAddress: token.address,
					decimals: token.decimals,
					vmType: token.vmType,
				})
			: undefined);

	const safeQr =
		resolvedQrValue && resolvedQrValue.length <= 1024
			? resolvedQrValue
			: address;

	return (
		<div className="flex w-full flex-col items-center gap-1 p-2">
			<button
				type="button"
				onClick={copy}
				aria-label={t("wallet.copyAddressAriaLabel")}
				className="block w-full rounded-2xl transition-opacity active:opacity-80"
			>
				<div className="flex w-full items-center justify-evenly">
					{/* Square tile; QR is `currentColor` so it flips with the theme:
					    white tile + black code (light), black tile + white code (dark). */}
					<div className="grid aspect-square w-[clamp(112px,38vw,196px)] shrink-0 rounded-2xl bg-white p-2 text-black dark:bg-black dark:text-white [&_svg]:block [&_svg]:size-full">
						<Cuer
							value={safeQr}
							size={196}
							color="currentColor"
							arena={arena}
							errorCorrection={arena ? "high" : undefined}
						/>
					</div>
					<AddressColumn address={address} />
				</div>
			</button>
			<span className="sr-only select-all">{address}</span>
		</div>
	);
}

/**
 * The address as a column of fixed-width chunks. EVM (`0x` + 40 hex) lays out 6
 * chars × 7 rows at the larger font; everything else (Solana base58, etc.) uses
 * a narrower 4-char grid at a smaller font.
 */
function AddressColumn({ address }: { address: string }) {
	const isEvm = address.startsWith("0x");
	const chunkSize = isEvm ? 6 : 4;
	const hiStart = isEvm ? 6 : 4;
	const total = address.length;
	const hiEnd = total - 4;
	const chunks: string[] = [];
	for (let i = 0; i < total; i += chunkSize) {
		chunks.push(address.slice(i, i + chunkSize));
	}
	const fontClass = isEvm
		? "text-[clamp(15px,5vw,26px)] leading-[1.06]"
		: "text-[clamp(10px,3.4vw,18px)] leading-[1.1]";
	return (
		<div
			className={cn(
				"flex min-w-0 select-text flex-col font-sans tracking-wide tabular-nums",
				fontClass,
			)}
		>
			{chunks.map((chunk, chunkIdx) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: fixed-order address chunks
				<span key={chunkIdx}>
					{Array.from(chunk).map((ch, i) => {
						const globalIdx = chunkIdx * chunkSize + i;
						const highlighted = globalIdx < hiStart || globalIdx >= hiEnd;
						return (
							<span
								// biome-ignore lint/suspicious/noArrayIndexKey: fixed-order address chars
								key={i}
								className={
									highlighted
										? "font-semibold text-foreground"
										: "font-medium text-foreground/25"
								}
							>
								{ch}
							</span>
						);
					})}
				</span>
			))}
		</div>
	);
}
