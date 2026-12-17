import { adaptViemWallet, type AdaptedWallet } from "@relayprotocol/relay-sdk";
import { createWalletClient, custom, type EIP1193Provider } from "viem";

import { isValidEvmAddress } from "@/lib/evm-address";

/**
 * Wrap an EIP-1193 provider (e.g. the provider returned by a Privy EVM wallet's
 * `getEthereumProvider()`) into a Relay `AdaptedWallet`. The adapter handles
 * message signing and sending/confirming transactions during `executeSwap`;
 * chain switching is triggered proactively inside `executeSwap`.
 */
export function adaptedWalletFromEip1193(
	provider: EIP1193Provider,
	address: string,
): AdaptedWallet {
	if (!isValidEvmAddress(address)) {
		throw new Error("Invalid EVM wallet address — please reconnect your wallet.");
	}
	const walletClient = createWalletClient({
		account: address.trim() as `0x${string}`,
		transport: custom(provider),
	});
	return adaptViemWallet(walletClient);
}

/**
 * Non-EVM-origin execution is intentionally not wired yet. Relay SVM execution
 * needs the Privy Solana wallet's signer + @solana/kit transaction handling,
 * which must be validated against a funded wallet before it can be trusted with
 * real funds. We fail loudly here rather than risk a malformed transfer.
 */
export function adaptedWalletForSolanaUnsupported(): never {
	throw new Error(
		"Sending from a non-EVM asset isn't enabled yet — choose an EVM asset as the source.",
	);
}
