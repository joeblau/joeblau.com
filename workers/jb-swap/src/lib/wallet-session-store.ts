/**
 * Tiny module-level store for an explicit "the user disconnected" override,
 * mirrored to `sessionStorage` so refreshing the tab does not silently
 * resurrect an un-revocable injected wallet.
 *
 * Injected wallets (MetaMask/Phantom) can't always be programmatically
 * disconnected, and Privy's `useWallets()` is driven by the live connector
 * store (not auth state). This override lets {@link useWallet} treat the
 * wallet as disconnected the instant the user clicks log out, and only clears
 * once a new wallet connection actually succeeds.
 */
const STORAGE_KEY = "jbswap:wallet-disconnected";

let initialized = false;
let manuallyDisconnected = false;
const listeners = new Set<() => void>();

function ensureHydratedFromStorage(): void {
	if (initialized || typeof window === "undefined") return;
	initialized = true;
	try {
		if (window.sessionStorage.getItem(STORAGE_KEY) === "1") {
			manuallyDisconnected = true;
		}
	} catch {
		// Ignore private-mode / sandbox storage errors.
	}
}

function persist(value: boolean): void {
	if (typeof window === "undefined") return;
	try {
		if (value) window.sessionStorage.setItem(STORAGE_KEY, "1");
		else window.sessionStorage.removeItem(STORAGE_KEY);
	} catch {
		// Ignore private-mode / sandbox storage errors.
	}
}

function emit(): void {
	for (const listener of listeners) listener();
}

export const walletSessionStore = {
	subscribe(listener: () => void): () => void {
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
		};
	},
	getSnapshot(): boolean {
		ensureHydratedFromStorage();
		return manuallyDisconnected;
	},
	/** Server snapshot is always "not disconnected" — no wallet exists on the server. */
	getServerSnapshot(): boolean {
		return false;
	},
};

/** Mark the wallet as disconnected (called from `useWallet().disconnect`). */
export function setManualDisconnect(): void {
	ensureHydratedFromStorage();
	if (!manuallyDisconnected) {
		manuallyDisconnected = true;
		persist(true);
		emit();
	}
}

/** Clear the override once a fresh wallet connection succeeds. */
export function clearManualDisconnect(): void {
	ensureHydratedFromStorage();
	if (manuallyDisconnected) {
		manuallyDisconnected = false;
		persist(false);
		emit();
	}
}
