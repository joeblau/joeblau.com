import { describe, expect, test } from "bun:test";
import {
	evmDeadAddress,
	getDeadAddress as sdkGetDeadAddress,
} from "@relayprotocol/relay-sdk";

import { balanceChainIds } from "./balances";
import {
	BALANCE_CHAIN_IDS,
	DEFAULT_QUOTE_TTL_MS,
	EVM_DEAD_ADDRESS,
	getDeadAddress,
	MAX_SLIPPAGE_FRACTION,
	PREVIEW_USER,
	quoteKind,
} from "./constants";
import { BALANCE_EVM_CHAINS } from "./evm-chains";
import * as relayBarrel from "./index";
import * as quoteModule from "./quote";
import { RELAY_VM_TYPES } from "./types";

describe("relay/constants parity", () => {
	test("EVM_DEAD_ADDRESS and PREVIEW_USER match SDK evmDeadAddress", () => {
		expect(EVM_DEAD_ADDRESS).toBe(evmDeadAddress);
		expect(PREVIEW_USER).toBe(evmDeadAddress);
	});

	test("getDeadAddress matches @relayprotocol/relay-sdk for every RelayVmType and special chains", () => {
		expect(getDeadAddress()).toBe(sdkGetDeadAddress("evm"));
		for (const vmType of RELAY_VM_TYPES) {
			expect(getDeadAddress(vmType)).toBe(sdkGetDeadAddress(vmType));
		}
		// Eclipse (SVM) and Zero chain special overrides.
		expect(getDeadAddress("svm", 9286185)).toBe(
			sdkGetDeadAddress("svm", 9286185),
		);
		expect(getDeadAddress("evm", 543210)).toBe(sdkGetDeadAddress("evm", 543210));
	});

	test("BALANCE_CHAIN_IDS matches BALANCE_EVM_CHAINS and balances.balanceChainIds", () => {
		const expected = Object.keys(BALANCE_EVM_CHAINS)
			.map(Number)
			.sort((a, b) => a - b);
		const actual = [...BALANCE_CHAIN_IDS].sort((a, b) => a - b);
		expect(actual).toEqual(expected);
		expect(balanceChainIds).toBe(BALANCE_CHAIN_IDS);
	});

	test("quote.ts and index.ts re-export the exact constants", () => {
		expect(quoteModule.MAX_SLIPPAGE_FRACTION).toBe(MAX_SLIPPAGE_FRACTION);
		expect(quoteModule.DEFAULT_QUOTE_TTL_MS).toBe(DEFAULT_QUOTE_TTL_MS);
		expect(quoteModule.quoteKind).toBe(quoteKind);
		expect(relayBarrel.MAX_SLIPPAGE_FRACTION).toBe(MAX_SLIPPAGE_FRACTION);
		expect(relayBarrel.DEFAULT_QUOTE_TTL_MS).toBe(DEFAULT_QUOTE_TTL_MS);
		expect(relayBarrel.BALANCE_CHAIN_IDS).toBe(BALANCE_CHAIN_IDS);
		expect(relayBarrel.EVM_DEAD_ADDRESS).toBe(EVM_DEAD_ADDRESS);
		expect(relayBarrel.PREVIEW_USER).toBe(PREVIEW_USER);
		expect(relayBarrel.getDeadAddress).toBe(getDeadAddress);
		expect(relayBarrel.quoteKind).toBe(quoteKind);
	});
});
