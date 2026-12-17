import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { hasPriorWalletSession } from "@/components/wallet-provider";
import {
	FALLBACK_WALLET,
	preloadPrivyRuntime,
	registerPrivyPreloader,
	WALLET_CONNECTED_KEY,
} from "@/lib/wallet-context";

function makeMemoryStorage(entries: Record<string, string> = {}): Storage {
	const map = new Map<string, string>(Object.entries(entries));
	return {
		get length() {
			return map.size;
		},
		clear() {
			map.clear();
		},
		getItem(key: string) {
			return map.get(key) ?? null;
		},
		key(index: number) {
			return Array.from(map.keys())[index] ?? null;
		},
		removeItem(key: string) {
			map.delete(key);
		},
		setItem(key: string, value: string) {
			map.set(key, value);
		},
	};
}

describe("wallet-context", () => {
	test("FALLBACK_WALLET provides safe read-only defaults", async () => {
		expect(FALLBACK_WALLET.ready).toBe(false);
		expect(FALLBACK_WALLET.connected).toBe(false);
		expect(FALLBACK_WALLET.address).toBeNull();
		expect(FALLBACK_WALLET.evmAddress).toBeNull();
		expect(FALLBACK_WALLET.solanaAddress).toBeNull();
		expect(FALLBACK_WALLET.addressForVm("evm")).toBeNull();
		expect(FALLBACK_WALLET.addressForVm("svm")).toBeNull();
		await expect(FALLBACK_WALLET.disconnect()).resolves.toBeUndefined();
		await expect(FALLBACK_WALLET.getAdaptedWallet("evm")).rejects.toThrow(
			"Wallet provider is unavailable.",
		);
	});

	test("preloadPrivyRuntime invokes the registered preloader", () => {
		let calls = 0;
		registerPrivyPreloader(() => {
			calls += 1;
		});
		preloadPrivyRuntime();
		expect(calls).toBe(1);
	});
});

describe("hasPriorWalletSession", () => {
	test("returns false for empty storage", () => {
		expect(hasPriorWalletSession(makeMemoryStorage())).toBe(false);
	});

	test("returns true when jbswap:wallet-connected is '1'", () => {
		expect(
			hasPriorWalletSession(makeMemoryStorage({ [WALLET_CONNECTED_KEY]: "1" })),
		).toBe(true);
	});

	test("returns false when jbswap:wallet-connected is '0'", () => {
		expect(
			hasPriorWalletSession(makeMemoryStorage({ [WALLET_CONNECTED_KEY]: "0" })),
		).toBe(false);
	});

	test("returns true for non-empty privy:token or privy:refresh_token", () => {
		expect(
			hasPriorWalletSession(makeMemoryStorage({ "privy:token": "jwt.token" })),
		).toBe(true);
		expect(
			hasPriorWalletSession(
				makeMemoryStorage({ "privy:refresh_token": "refresh.tok" }),
			),
		).toBe(true);
		expect(
			hasPriorWalletSession(makeMemoryStorage({ "privy:token": "null" })),
		).toBe(false);
		expect(
			hasPriorWalletSession(makeMemoryStorage({ "privy:refresh_token": "" })),
		).toBe(false);
	});

	test("returns true for non-empty privy:connections and false for '[]'", () => {
		expect(
			hasPriorWalletSession(makeMemoryStorage({ "privy:connections": "[]" })),
		).toBe(false);
		expect(
			hasPriorWalletSession(
				makeMemoryStorage({ "privy:connections": "  []  " }),
			),
		).toBe(false);
		expect(
			hasPriorWalletSession(
				makeMemoryStorage({ "privy:connections": '["metamask"]' }),
			),
		).toBe(true);
	});

	test("returns true when any WalletConnect v2 key (wc@2:) is present", () => {
		expect(
			hasPriorWalletSession(
				makeMemoryStorage({ "wc@2:client:0.3//session": "{}" }),
			),
		).toBe(true);
		expect(
			hasPriorWalletSession(makeMemoryStorage({ "other:key": "value" })),
		).toBe(false);
	});

	test("returns false safely if storage throws", () => {
		const throwingStorage = {
			get length(): number {
				throw new Error("SecurityError");
			},
			clear() {},
			getItem(): string | null {
				throw new Error("SecurityError");
			},
			key(): string | null {
				throw new Error("SecurityError");
			},
			removeItem() {},
			setItem() {},
		} as Storage;

		expect(hasPriorWalletSession(throwingStorage)).toBe(false);
	});
});

describe("lazy Privy static import isolation", () => {
	const srcRoot = join(import.meta.dir, "..");

	test("wallet-context.ts has zero third-party runtime imports", () => {
		const source = readFileSync(
			join(srcRoot, "lib", "wallet-context.ts"),
			"utf8",
		);
		// Remove `import type` statements before checking runtime imports.
		const withoutTypeImports = source.replace(/^import\s+type\s+[\s\S]*?;/gm, "");
		expect(withoutTypeImports).not.toContain("@privy-io/");
		expect(withoutTypeImports).not.toContain("viem");
		expect(withoutTypeImports).not.toContain("@relayprotocol/relay-sdk");
		expect(withoutTypeImports).not.toContain("sonner");
	});

	test("use-wallet.ts does not import Privy, wallet-adapter, or sonner", () => {
		const source = readFileSync(join(srcRoot, "lib", "use-wallet.ts"), "utf8");
		expect(source).not.toContain("@privy-io/");
		expect(source).not.toContain("wallet-adapter");
		expect(source).not.toContain("sonner");
		expect(source).not.toContain("viem");
	});

	test("wallet-provider.tsx has zero static imports of Privy, evm-chains, wallet-adapter, sonner, or use-hydrated", () => {
		const source = readFileSync(
			join(srcRoot, "components", "wallet-provider.tsx"),
			"utf8",
		);
		const staticImports = source.match(/^import\s+[\s\S]*?from\s+["'][^"']+["'];/gm) ?? [];
		const joined = staticImports.join("\n");
		expect(joined).not.toContain("@privy-io/");
		expect(joined).not.toContain("evm-chains");
		expect(joined).not.toContain("wallet-adapter");
		expect(joined).not.toContain("sonner");
		expect(joined).not.toContain("use-hydrated");
		expect(joined).not.toContain("privy-runtime");
	});
});
