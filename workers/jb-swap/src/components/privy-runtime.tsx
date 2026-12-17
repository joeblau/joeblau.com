"use client";

import {
	type PrivyClientConfig,
	PrivyProvider,
	useConnectWallet,
	usePrivy,
	useWallets,
} from "@privy-io/react-auth";
import {
	toSolanaWalletConnectors,
	useWallets as useSolanaWallets,
} from "@privy-io/react-auth/solana";
import type { AdaptedWallet } from "@relayprotocol/relay-sdk";
import { useTheme } from "next-themes";
import {
	Component,
	memo,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useSyncExternalStore,
} from "react";

import { isValidEvmAddress } from "@/lib/evm-address";
import { SUPPORTED_EVM_CHAINS } from "@/lib/relay/evm-chains";
import type { RelayVmType } from "@/lib/relay/types";
import {
	WALLET_CONNECTED_KEY,
	type WalletContextValue,
} from "@/lib/wallet-context";
import {
	clearManualDisconnect,
	setManualDisconnect,
	walletSessionStore,
} from "@/lib/wallet-session-store";

// App theme tokens (from globals.css) as the hex values Privy expects.
const PRIVY_THEME = {
	light: { theme: "#ffffff", accentColor: "#171717" },
	dark: { theme: "#0a0a0a", accentColor: "#fafafa" },
} as const;

class WalletErrorBoundary extends Component<
	{ children: ReactNode; onError: () => void },
	{ hasError: boolean }
> {
	state = { hasError: false };

	static getDerivedStateFromError() {
		return { hasError: true };
	}

	componentDidCatch(error: unknown) {
		console.error("WalletProvider failed to initialize:", error);
		this.props.onError();
	}

	render() {
		if (this.state.hasError) return null;
		return this.props.children;
	}
}

interface SyncedWalletSnapshot {
	ready: boolean;
	connected: boolean;
	address: string | null;
	evmAddress: string | null;
	solanaAddress: string | null;
}

/**
 * Syncs Privy external wallet state (EVM + Solana) into the parent
 * `WalletProvider`'s state without wrapping or remounting `{children}`.
 * Must be rendered inside `<PrivyProvider>`.
 */
function PrivyWalletSync({
	onState,
	autoConnectRef,
}: {
	onState: (value: WalletContextValue) => void;
	autoConnectRef: RefObject<boolean>;
}) {
	const { ready, authenticated, logout } = usePrivy();
	const { wallets: evmWallets } = useWallets();
	const { wallets: solanaWallets } = useSolanaWallets();
	// Generation counter prevents an older async disconnect() teardown from
	// racing and revoking/logging out a subsequent connect().
	const sessionSeqRef = useRef(0);

	// Only clear the manual-disconnect override once the user actually completes
	// a wallet connection — dismissing/cancelling the modal never resurrects a
	// logged-out wallet.
	const { connectWallet } = useConnectWallet({
		onSuccess: () => {
			clearManualDisconnect();
			try {
				window.localStorage.setItem(WALLET_CONNECTED_KEY, "1");
			} catch {
				// Ignore private-mode / sandbox storage errors.
			}
		},
	});

	const evmWallet = evmWallets.find((w) => isValidEvmAddress(w.address));
	const solanaWallet = solanaWallets.find(
		(w) => typeof w.address === "string" && w.address.trim().length > 0,
	);
	const rawAddress = evmWallet?.address ?? solanaWallet?.address ?? null;

	const manuallyDisconnected = useSyncExternalStore(
		walletSessionStore.subscribe,
		walletSessionStore.getSnapshot,
		walletSessionStore.getServerSnapshot,
	);
	const evmAddress = manuallyDisconnected ? null : (evmWallet?.address ?? null);
	const solanaAddress = manuallyDisconnected
		? null
		: (solanaWallet?.address ?? null);
	const address = manuallyDisconnected ? null : rawAddress;
	const connected = address !== null;

	// Store mutable Privy hook returns in a ref updated via useLayoutEffect so
	// `connect`, `disconnect`, and `getAdaptedWallet` stay referentially stable.
	const privyRef = useRef({
		ready,
		connectWallet,
		evmWallets,
		solanaWallets,
		evmWallet,
		authenticated,
		logout,
	});
	useLayoutEffect(() => {
		privyRef.current = {
			ready,
			connectWallet,
			evmWallets,
			solanaWallets,
			evmWallet,
			authenticated,
			logout,
		};
	}, [
		ready,
		connectWallet,
		evmWallets,
		solanaWallets,
		evmWallet,
		authenticated,
		logout,
	]);

	const addressForVm = useCallback(
		(vmType: RelayVmType = "evm"): string | null => {
			if (vmType === "evm") return evmAddress;
			if (vmType === "svm") return solanaAddress;
			return null;
		},
		[evmAddress, solanaAddress],
	);

	const getAdaptedWallet = useCallback(
		async (originVmType: RelayVmType = "evm"): Promise<AdaptedWallet> => {
			if (walletSessionStore.getSnapshot()) {
				throw new Error("Wallet is disconnected — please reconnect.");
			}
			const {
				adaptedWalletForSolanaUnsupported,
				adaptedWalletFromEip1193,
			} = await import("@/lib/wallet-adapter");
			if (originVmType !== "evm") {
				adaptedWalletForSolanaUnsupported();
			}
			const activeEvmWallet = privyRef.current.evmWallet;
			if (!activeEvmWallet || !isValidEvmAddress(activeEvmWallet.address)) {
				throw new Error(
					"Connect an EVM wallet to send — non-EVM-origin sending isn't enabled yet.",
				);
			}
			const provider = await activeEvmWallet.getEthereumProvider();
			if (walletSessionStore.getSnapshot()) {
				throw new Error("Wallet was disconnected before signing.");
			}
			return adaptedWalletFromEip1193(
				provider as Parameters<typeof adaptedWalletFromEip1193>[0],
				activeEvmWallet.address,
			);
		},
		[],
	);

	const connect = useCallback(() => {
		sessionSeqRef.current += 1;
		if (!privyRef.current.ready) {
			autoConnectRef.current = true;
			return;
		}
		autoConnectRef.current = false;
		privyRef.current.connectWallet();
	}, [autoConnectRef]);

	const disconnect = useCallback(async () => {
		const seq = ++sessionSeqRef.current;
		autoConnectRef.current = false;
		setManualDisconnect();
		try {
			window.localStorage.removeItem(WALLET_CONNECTED_KEY);
		} catch {
			// Ignore private-mode / sandbox storage errors.
		}

		const { evmWallets: activeEvmWallets, solanaWallets: activeSolanaWallets } =
			privyRef.current;

		// Tear down EVM wallets, Solana sessions, and Privy auth concurrently so
		// disconnect latency is bounded by the slowest teardown rather than their sum.
		await Promise.allSettled([
			// Tear down every connected EVM wallet (not just index 0):
			// - Non-injected connectors (WalletConnect v2, Coinbase Wallet, Base
			//   Account) implement real programmatic disconnect().
			// - Injected extensions support best-effort EIP-2255 permission revoke.
			...activeEvmWallets.map(async (wallet) => {
				if (sessionSeqRef.current !== seq) return;
				const isInjected = wallet.connectorType === "injected";
				if (!isInjected) {
					try {
						wallet.disconnect();
					} catch {
						// Ignore connector teardown errors.
					}
				}
				try {
					const provider = await wallet.getEthereumProvider();
					if (sessionSeqRef.current !== seq) return;
					await provider.request({
						method: "wallet_revokePermissions",
						params: [{ eth_accounts: {} }],
					});
				} catch {
					// Wallet doesn't support EIP-2255 revocation — the session override
					// keeps it hidden until the user reconnects.
				}
			}),
			// Tear down Solana Wallet Standard / Solana WalletConnect sessions.
			...activeSolanaWallets.map(async (wallet) => {
				if (sessionSeqRef.current !== seq) return;
				try {
					await wallet.disconnect();
				} catch {
					// Ignore connectors without standard:disconnect.
				}
			}),
			...(privyRef.current.authenticated
				? [
						(async () => {
							if (sessionSeqRef.current !== seq) return;
							await privyRef.current.logout().catch(() => {});
						})(),
					]
				: []),
		]);
	}, [autoConnectRef]);

	// If the user clicked Connect before Privy finished loading/initializing,
	// open the wallet modal automatically as soon as Privy becomes ready.
	useEffect(() => {
		if (ready && autoConnectRef.current) {
			autoConnectRef.current = false;
			sessionSeqRef.current += 1;
			privyRef.current.connectWallet();
		}
	}, [ready, autoConnectRef]);

	const value = useMemo<WalletContextValue>(
		() => ({
			ready,
			connected,
			address,
			evmAddress,
			solanaAddress,
			addressForVm,
			connect,
			disconnect,
			getAdaptedWallet,
		}),
		[
			ready,
			connected,
			address,
			evmAddress,
			solanaAddress,
			addressForVm,
			connect,
			disconnect,
			getAdaptedWallet,
		],
	);

	const lastSyncedRef = useRef<SyncedWalletSnapshot | null>(null);

	useEffect(() => {
		const prev = lastSyncedRef.current;
		if (
			prev &&
			prev.ready === value.ready &&
			prev.connected === value.connected &&
			prev.address === value.address &&
			prev.evmAddress === value.evmAddress &&
			prev.solanaAddress === value.solanaAddress
		) {
			return;
		}
		lastSyncedRef.current = {
			ready: value.ready,
			connected: value.connected,
			address: value.address,
			evmAddress: value.evmAddress,
			solanaAddress: value.solanaAddress,
		};
		onState(value);
	}, [onState, value]);

	return null;
}

export interface PrivyRuntimeProps {
	appId: string;
	onState: (value: WalletContextValue) => void;
	onError: () => void;
	autoConnectRef: RefObject<boolean>;
}

/**
 * Lazy-loaded Privy runtime isolating `@privy-io/*`, Solana wallet connectors,
 * WalletConnect/Coinbase/Farcaster stacks, and `SUPPORTED_EVM_CHAINS` off the
 * initial `/` bundle and hydration critical path.
 */
export const PrivyRuntime = memo(function PrivyRuntime({
	appId,
	onState,
	onError,
	autoConnectRef,
}: PrivyRuntimeProps) {
	const { resolvedTheme } = useTheme();
	const themeMode = resolvedTheme === "light" ? "light" : "dark";

	const solanaConnectors = useMemo(
		() => toSolanaWalletConnectors({ shouldAutoConnect: false }),
		[],
	);

	const config = useMemo<PrivyClientConfig>(() => {
		const colors = PRIVY_THEME[themeMode];
		return {
			loginMethods: ["wallet"],
			supportedChains: SUPPORTED_EVM_CHAINS,
			embeddedWallets: {
				ethereum: { createOnLogin: "off" },
				solana: { createOnLogin: "off" },
			},
			externalWallets: {
				solana: { connectors: solanaConnectors },
			},
			appearance: {
				theme: colors.theme,
				accentColor: colors.accentColor,
				walletChainType: "ethereum-and-solana",
				showWalletLoginFirst: true,
			},
		};
	}, [themeMode, solanaConnectors]);

	const handleError = useCallback(() => {
		onError();
	}, [onError]);

	return (
		<WalletErrorBoundary onError={handleError}>
			<PrivyProvider appId={appId} config={config}>
				<PrivyWalletSync
					onState={onState}
					autoConnectRef={autoConnectRef}
				/>
			</PrivyProvider>
		</WalletErrorBoundary>
	);
});

export default PrivyRuntime;
