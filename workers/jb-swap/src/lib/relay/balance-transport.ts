import { createSmartRpc, type SmartRpc } from "@bloxwap/smart-rpc";
import { arbitrum } from "@bloxwap/smart-rpc/arbitrum";
import { avalanche } from "@bloxwap/smart-rpc/avalanche";
import { base } from "@bloxwap/smart-rpc/base";
import { bsc } from "@bloxwap/smart-rpc/bsc";
import { celo } from "@bloxwap/smart-rpc/celo";
import { ethereum } from "@bloxwap/smart-rpc/ethereum";
import { gnosis } from "@bloxwap/smart-rpc/gnosis";
import { mantle } from "@bloxwap/smart-rpc/mantle";
import { optimism } from "@bloxwap/smart-rpc/optimism";
import { polygon } from "@bloxwap/smart-rpc/polygon";
import { custom, fallback, http, type Transport } from "viem";

const TIMEOUT_MS = 6_000;
let router: SmartRpc | undefined;

function getRouter() {
	// Retain endpoint scores between scans without probing idle chains.
	const options = {
		onDemand: true,
		cache: false, // Post-swap refreshes must read the latest balances.
		race: true,
		timeout: 3_000,
		operationBudget: { timeout: TIMEOUT_MS },
	};
	return (router ??= createSmartRpc({
		transports: [
			ethereum(options),
			base(options),
			arbitrum(options),
			optimism(options),
			polygon(options),
			bsc(options),
			avalanche(options),
			mantle(options),
			gnosis(options),
			celo(options),
		],
	}));
}

export function balanceTransport(
	chainId: number,
	url: string,
	signal?: AbortSignal,
): Transport {
	const rpc = getRouter();
	const id = `eip155:${chainId}`;
	const supported = rpc.chainIds.includes(id);
	const direct = http(url, {
		timeout: TIMEOUT_MS,
		retryCount: supported ? 0 : 1,
		// Preserve viem's per-request timeout when a wallet scan is cancelled.
		onFetchRequest(request, init) {
			if (signal && AbortSignal.any) {
				return { ...init, signal: AbortSignal.any([signal, request.signal]) };
			}
		},
	});
	if (!supported) return direct;

	const smart = custom(
		{
			request: ({ method, params }) =>
				rpc.request({ chainId: id, method, params, signal }),
		},
		{ retryCount: 0 },
	);
	return fallback([smart, direct], { retryCount: 0 });
}
