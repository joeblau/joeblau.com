"use client";

import type { AdaptedWallet } from "@relayprotocol/relay-sdk";
import {
	createContext,
	createElement,
	type ReactNode,
	useContext,
} from "react";

import type { RelayVmType } from "@/lib/relay/types";

/**
 * LocalStorage flag written on successful wallet connection and cleared on
 * explicit disconnect, used to decide whether to eagerly load Privy on
 * subsequent page loads.
 */
export const WALLET_CONNECTED_KEY = "jbswap:wallet-connected";

export interface WalletContextValue {
	ready: boolean;
	connected: boolean;
	address: string | null;
	evmAddress: string | null;
	solanaAddress: string | null;
	addressForVm: (vmType?: RelayVmType) => string | null;
	connect: () => void;
	disconnect: () => Promise<void>;
	getAdaptedWallet: (originVmType?: RelayVmType) => Promise<AdaptedWallet>;
}

export const FALLBACK_WALLET: WalletContextValue = {
	ready: false,
	connected: false,
	address: null,
	evmAddress: null,
	solanaAddress: null,
	addressForVm: () => null,
	connect: () => {},
	disconnect: async () => {},
	getAdaptedWallet: async () => {
		throw new Error("Wallet provider is unavailable.");
	},
};

export const WalletContext = createContext<WalletContextValue>(FALLBACK_WALLET);

let privyPreloader: (() => void) | null = null;

/**
 * Register the lazy loader for the Privy runtime chunk. Called by
 * `WalletProvider` so this context module stays free of Privy / runtime imports.
 */
export function registerPrivyPreloader(loader: () => void): void {
	privyPreloader = loader;
}

/**
 * Preload the lazy Privy runtime chunk ahead of a user click (e.g. on hover or
 * focus). Safe no-op during SSR or before `WalletProvider` registers a loader.
 */
export function preloadPrivyRuntime(): void {
	privyPreloader?.();
}

export function WalletContextProvider({
	value,
	children,
}: {
	value: WalletContextValue;
	children: ReactNode;
}) {
	return createElement(WalletContext.Provider, { value }, children);
}

/**
 * Connection state for the swap UI, backed by Privy external wallets (or a
 * safe read-only fallback before Privy loads / when Privy is unavailable).
 */
export function useWallet(): WalletContextValue {
	return useContext(WalletContext);
}
