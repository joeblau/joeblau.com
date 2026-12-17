"use client";

import {
	Component,
	lazy,
	type ReactNode,
	Suspense,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";

import {
	FALLBACK_WALLET,
	registerPrivyPreloader,
	WALLET_CONNECTED_KEY,
	WalletContextProvider,
	type WalletContextValue,
} from "@/lib/wallet-context";
import { walletSessionStore } from "@/lib/wallet-session-store";

const FALLBACK_PRIVY_APP_ID = "cml9tcaov005cjv0eelkoh0cv";

function resolvePrivyAppId(): string | null {
	const env = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim();
	const candidate = env || FALLBACK_PRIVY_APP_ID;
	return candidate.length === 25 ? candidate : null;
}

const APP_ID = resolvePrivyAppId();
const isValidAppId = APP_ID !== null;

const LazyPrivyRuntime = lazy(() => import("@/components/privy-runtime"));

function isSecurePrivyOrigin(): boolean {
	if (typeof window === "undefined") return false;
	const { hostname, protocol } = window.location;
	return (
		protocol === "https:" ||
		protocol === "chrome-extension:" ||
		hostname === "localhost" ||
		hostname === "127.0.0.1"
	);
}

function showWalletUnavailableToast(): void {
	void import("sonner")
		.then(({ toast }) => {
			toast.error(
				"Wallet connection unavailable (requires HTTPS or localhost).",
			);
		})
		.catch(() => {});
}

/**
 * Inspect `localStorage` for signs of a prior wallet session (explicit flag,
 * Privy auth/connection keys, or WalletConnect v2 pairing keys).
 */
export function hasPriorWalletSession(storage?: Storage): boolean {
	try {
		const ls =
			storage ?? (typeof window !== "undefined" ? window.localStorage : null);
		if (!ls) return false;

		if (ls.getItem(WALLET_CONNECTED_KEY) === "1") return true;

		const token = ls.getItem("privy:token");
		if (token && token.trim() !== "" && token.trim() !== "null") return true;

		const refreshToken = ls.getItem("privy:refresh_token");
		if (
			refreshToken &&
			refreshToken.trim() !== "" &&
			refreshToken.trim() !== "null"
		) {
			return true;
		}

		const connections = ls.getItem("privy:connections");
		if (connections) {
			const trimmed = connections.trim();
			if (trimmed !== "" && trimmed !== "[]" && trimmed !== "null") {
				return true;
			}
		}

		for (let i = 0; i < ls.length; i++) {
			const key = ls.key(i);
			if (key?.startsWith("wc@2:")) return true;
		}
	} catch {
		// Ignore private-mode / sandbox storage errors.
	}
	return false;
}

registerPrivyPreloader(() => {
	if (typeof window === "undefined") return;
	if (!isValidAppId || !isSecurePrivyOrigin()) return;
	void import("@/components/privy-runtime").catch(() => {});
});

class PrivyLoadErrorBoundary extends Component<
	{ children: ReactNode; onError: () => void },
	{ hasError: boolean }
> {
	state = { hasError: false };

	static getDerivedStateFromError() {
		return { hasError: true };
	}

	componentDidCatch(error: unknown) {
		console.error("WalletProvider failed to load Privy runtime:", error);
		this.props.onError();
	}

	render() {
		if (this.state.hasError) return null;
		return this.props.children;
	}
}

/**
 * Lazy-loaded wallet provider that keeps Privy, Solana connectors,
 * WalletConnect/Coinbase/Farcaster SDKs, and `SUPPORTED_EVM_CHAINS` completely
 * off the initial `/` bundle and hydration critical path.
 *
 * - Never mounts Privy on a clean first visit (zero `useHydrated()` SyncLane
 *   re-render on hydration).
 * - On mount, passively checks `localStorage` for a prior session and runs a
 *   non-prompting `eth_accounts` check on any injected EIP-1193 provider; if
 *   either indicates an active session, loads Privy automatically.
 * - Clicking Connect before Privy is loaded sets `pendingConnectRef` and loads
 *   the runtime chunk on demand, opening the Privy modal as soon as `ready`.
 * - Guarded by origin/AppId checks and error boundaries so HTTP LAN testing,
 *   invalid env config, or chunk load failures degrade cleanly to fallback.
 */
export function WalletProvider({ children }: { children: ReactNode }) {
	const [shouldLoadPrivy, setShouldLoadPrivy] = useState(false);
	const [privyState, setPrivyState] = useState<WalletContextValue | null>(null);
	const pendingConnectRef = useRef(false);
	const privyFailedRef = useRef(false);
	const privyConnectRef = useRef<(() => void) | null>(null);

	const handlePrivyState = useCallback((next: WalletContextValue) => {
		if (privyFailedRef.current) return;
		privyConnectRef.current = next.connect;
		setPrivyState(next);
	}, []);

	const handlePrivyError = useCallback(() => {
		if (privyFailedRef.current) return;
		const wasConnecting = pendingConnectRef.current;
		privyFailedRef.current = true;
		pendingConnectRef.current = false;
		privyConnectRef.current = null;
		setShouldLoadPrivy(false);
		setPrivyState(null);
		if (wasConnecting) {
			showWalletUnavailableToast();
		}
	}, []);

	const lazyConnect = useCallback(() => {
		if (privyFailedRef.current || !isValidAppId || !isSecurePrivyOrigin()) {
			showWalletUnavailableToast();
			return;
		}
		if (privyConnectRef.current) {
			privyConnectRef.current();
			return;
		}
		pendingConnectRef.current = true;
		void import("@/components/privy-runtime").catch(() => {});
		setShouldLoadPrivy(true);
	}, []);

	// Passive mount check: only auto-load Privy for returning users with a prior
	// wallet session or an already-authorized injected EVM account.
	useEffect(() => {
		if (
			!isValidAppId ||
			!isSecurePrivyOrigin() ||
			walletSessionStore.getSnapshot()
		) {
			return;
		}

		let cancelled = false;
		const triggerLoad = () => {
			if (!cancelled && !privyFailedRef.current) {
				setShouldLoadPrivy(true);
			}
		};

		if (hasPriorWalletSession()) {
			void import("@/components/privy-runtime").catch(() => {});
			queueMicrotask(triggerLoad);
			return () => {
				cancelled = true;
			};
		}

		const ethereum = (
			window as {
				ethereum?: {
					request?: (args: { method: string }) => Promise<unknown>;
				};
			}
		).ethereum;

		if (typeof ethereum?.request === "function") {
			ethereum
				.request({ method: "eth_accounts" })
				.then((accounts) => {
					if (Array.isArray(accounts) && accounts.length > 0) {
						triggerLoad();
					}
				})
				.catch(() => {
					// Ignore injected provider errors.
				});
		}

		return () => {
			cancelled = true;
		};
	}, []);

	const fallbackContextValue = useMemo<WalletContextValue>(
		() => ({
			...FALLBACK_WALLET,
			connect: lazyConnect,
		}),
		[lazyConnect],
	);

	const contextValue = privyState ?? fallbackContextValue;

	return (
		<WalletContextProvider value={contextValue}>
			{children}
			{shouldLoadPrivy && APP_ID ? (
				<PrivyLoadErrorBoundary onError={handlePrivyError}>
					<Suspense fallback={null}>
						<LazyPrivyRuntime
							appId={APP_ID}
							onState={handlePrivyState}
							onError={handlePrivyError}
							autoConnectRef={pendingConnectRef}
						/>
					</Suspense>
				</PrivyLoadErrorBoundary>
			) : null}
		</WalletContextProvider>
	);
}
