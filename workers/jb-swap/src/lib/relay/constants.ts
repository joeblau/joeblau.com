import type { RelayVmType, SwapKind } from "./types";

/** Maximum slippage fraction accepted by the app (50% = 0.5). */
export const MAX_SLIPPAGE_FRACTION = 0.5;

/** Default fallback quote validity window when Relay omits an explicit deadline. */
export const DEFAULT_QUOTE_TTL_MS = 30_000;

/**
 * EVM chain IDs whose balances we actively scan via Multicall3 + getBalance.
 * Must stay in sync with `BALANCE_EVM_CHAINS` in `./evm-chains`.
 */
export const BALANCE_CHAIN_IDS: readonly number[] = [
	1,
	8453,
	42161,
	10,
	137,
	56,
	43114,
	324,
	59144,
	534352,
	81457,
	5000,
	100,
	42220,
	7777777,
];

/**
 * Lowercase burn address matching Relay SDK's `evmDeadAddress` so `isDeadAddress`
 * always recognizes preview quotes and refuses accidental execution.
 */
export const EVM_DEAD_ADDRESS = "0x000000000000000000000000000000000000dead";
export const PREVIEW_USER = EVM_DEAD_ADDRESS;

const SOL_DEAD_ADDRESS = "CbKGgVKLJFb8bBrf58DnAkdryX6ubewVytn7X957YwNr";
const ECLIPSE_DEAD_ADDRESS = "CrfbABN2sSvmoZLu9eDDfXpaC2nHg42R7AXbHs9eg4S9";
const BITCOIN_DEAD_ADDRESS = "bc1q4vxn43l44h30nkluqfxd9eckf45vr2awz38lwa";
const TRON_DEAD_ADDRESS = "THa7BwoPfacfiELa63pbmm3g5PGKYmtJyt";
const ZERO_DEAD_ADDRESS = "0x00000000000000000000000000000000000dead0";
const SUI_DEAD_ADDRESS =
	"0x000000000000000000000000000000000000000000000000000000000000dead";
const ECLIPSE_CHAIN_ID = 9286185;
const ZERO_CHAIN_ID = 543210;

/**
 * Pure mirror of `@relayprotocol/relay-sdk`'s `getDeadAddress` so UI components
 * can compute preview addresses without eagerly importing the Relay SDK.
 */
export function getDeadAddress(
	vmType: RelayVmType = "evm",
	chainId?: number,
): string {
	if (vmType === "svm") {
		return chainId === ECLIPSE_CHAIN_ID
			? ECLIPSE_DEAD_ADDRESS
			: SOL_DEAD_ADDRESS;
	}
	if (vmType === "bvm") return BITCOIN_DEAD_ADDRESS;
	if (chainId === ZERO_CHAIN_ID) return ZERO_DEAD_ADDRESS;
	if (vmType === "tvm") return TRON_DEAD_ADDRESS;
	if (vmType === "suivm") return SUI_DEAD_ADDRESS;
	return EVM_DEAD_ADDRESS;
}

function normalizeCurrencyForCompare(
	currency: string,
	vmType?: RelayVmType,
): string {
	// Non-EVM addresses (Solana Base58, Tron Base58, TON Base64) are case-sensitive.
	if (vmType && vmType !== "evm") return currency;
	return currency.toLowerCase();
}

/** Same asset+chain => send, different asset same chain => swap, cross-chain => bridge. Pure. */
export function quoteKind(
	originChainId: number,
	originCurrency: string,
	destChainId: number,
	destCurrency: string,
	originVmType?: RelayVmType,
	destVmType?: RelayVmType,
): SwapKind {
	if (originChainId !== destChainId) return "bridge";
	const effectiveDestVm = destVmType ?? originVmType;
	if (
		normalizeCurrencyForCompare(originCurrency, originVmType) !==
		normalizeCurrencyForCompare(destCurrency, effectiveDestVm)
	) {
		return "swap";
	}
	return "send";
}
