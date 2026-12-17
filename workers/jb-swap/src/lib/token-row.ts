import type { RelayVmType } from "@/lib/relay/types";

export interface TokenRow {
	name: string;
	symbol: string;
	chain: string;
	chainId: number;
	address: string;
	logo: string;
	amount: string;
	usd: string;
	/** Exact unit USD price when fetched from Relay (avoids 2dp rounding drift). */
	priceUsd?: number;
	/** Token decimals — required to convert display amounts to on-chain base units. */
	decimals: number;
	/** Chain VM family preserved from Relay (`evm`, `svm`, `bvm`, `tvm`, `tonvm`, etc.). */
	vmType?: RelayVmType;
}

/** USD price per unit of a token: exact `priceUsd` if known, else `usd ÷ amount`. */
export function price(token: TokenRow): number {
	if (
		typeof token.priceUsd === "number" &&
		Number.isFinite(token.priceUsd) &&
		token.priceUsd > 0
	) {
		return token.priceUsd;
	}
	const usd = Number.parseFloat(token.usd.replace(/[^0-9.]/g, "")) || 0;
	const amount = Number.parseFloat(token.amount) || 0;
	if (!(usd > 0) || !(amount > 0)) return 0;
	return usd / amount;
}

export function tokenKey(t: TokenRow): string {
	// Normalize EVM addresses to lowercase; keep non-EVM addresses case-sensitive.
	const addr = (t.vmType ?? "evm") === "evm" ? t.address.toLowerCase() : t.address;
	return `${t.chainId}-${addr}`;
}
