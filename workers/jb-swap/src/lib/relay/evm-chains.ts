import type { Chain } from "viem";
import {
	arbitrum,
	avalanche,
	base,
	blast,
	bsc,
	celo,
	gnosis,
	hyperEvm,
	linea,
	mainnet,
	mantle,
	optimism,
	polygon,
	scroll,
	unichain,
	zksync,
	zora,
} from "viem/chains";

/**
 * EVM chains whose balances we actively scan via Multicall3 + getBalance.
 * Each has a verified browser-CORS-permissive public RPC in {@link BALANCE_RPC_URLS}.
 */
export const BALANCE_EVM_CHAINS: Record<number, Chain> = {
	[mainnet.id]: mainnet,
	[base.id]: base,
	[arbitrum.id]: arbitrum,
	[optimism.id]: optimism,
	[polygon.id]: polygon,
	[bsc.id]: bsc,
	[avalanche.id]: avalanche,
	[zksync.id]: zksync,
	[linea.id]: linea,
	[scroll.id]: scroll,
	[blast.id]: blast,
	[mantle.id]: mantle,
	[gnosis.id]: gnosis,
	[celo.id]: celo,
	[zora.id]: zora,
};

/**
 * Per-chain RPC URLs that allow browser (cross-origin) requests. viem's default
 * chain RPCs don't — mainnet's `https://eth.merkle.io` returns no
 * `Access-Control-Allow-Origin`, so the multicall fails from the browser. These
 * public endpoints (publicnode, plus official endpoints for zkSync/Zora which
 * publicnode doesn't host) all respond with `access-control-allow-origin: *` on
 * both the preflight and the POST.
 */
export const BALANCE_RPC_URLS: Record<number, string> = {
	[mainnet.id]: "https://ethereum-rpc.publicnode.com",
	[base.id]: "https://base-rpc.publicnode.com",
	[arbitrum.id]: "https://arbitrum-one-rpc.publicnode.com",
	[optimism.id]: "https://optimism-rpc.publicnode.com",
	[polygon.id]: "https://polygon-bor-rpc.publicnode.com",
	[bsc.id]: "https://bsc-rpc.publicnode.com",
	[avalanche.id]: "https://avalanche-c-chain-rpc.publicnode.com",
	[zksync.id]: "https://mainnet.era.zksync.io",
	[linea.id]: "https://linea-rpc.publicnode.com",
	[scroll.id]: "https://scroll-rpc.publicnode.com",
	[blast.id]: "https://blast-rpc.publicnode.com",
	[mantle.id]: "https://mantle-rpc.publicnode.com",
	[gnosis.id]: "https://gnosis-rpc.publicnode.com",
	[celo.id]: "https://celo-rpc.publicnode.com",
	[zora.id]: "https://rpc.zora.energy",
};

/**
 * Shared EVM chain list used to seed both Relay SDK's `createClient({ chains })`
 * and Privy's `<PrivyProvider config={{ supportedChains }}>` (including Unichain
 * and HyperEVM mainnet 999 so Privy never maps 999 to Zora Goerli Testnet).
 */
export const SUPPORTED_EVM_CHAINS: Chain[] = [
	...Object.values(BALANCE_EVM_CHAINS),
	unichain,
	hyperEvm,
];
