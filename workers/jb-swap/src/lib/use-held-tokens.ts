"use client";

import { useEffect, useState } from "react";

import type { TokenRow } from "@/components/token-drawer";
import { fetchEvmHeldTokens } from "@/lib/relay/balances";
import { relayTokens } from "@/lib/relay/token-list";
import { useWallet } from "@/lib/use-wallet";

/**
 * The tokens the connected EVM wallet actually holds (balance > 0), found by
 * multicalling `balanceOf` across the catalog. `null` until loaded / when not
 * connected. Pass `enabled = false` to skip the scan (e.g. the "to" picker,
 * which should show the full catalog).
 */
export function useHeldTokens(enabled: boolean): {
	tokens: TokenRow[] | null;
	loading: boolean;
} {
	const { connected, evmAddress } = useWallet();
	const address = enabled && connected ? evmAddress : null;
	const [previousAddress, setPreviousAddress] = useState(address);
	const [tokens, setTokens] = useState<TokenRow[] | null>(null);
	if (address !== previousAddress) {
		setPreviousAddress(address);
		setTokens(null);
	}

	useEffect(() => {
		if (!address) return;
		let cancelled = false;
		fetchEvmHeldTokens(address, relayTokens)
			.then((held) => {
				if (!cancelled) setTokens(held);
			})
			.catch(() => {
				if (!cancelled) setTokens([]);
			});
		return () => {
			cancelled = true;
		};
	}, [address]);

	return { tokens, loading: Boolean(address) && tokens === null };
}
