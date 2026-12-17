import { describe, expect, test } from "bun:test";

import { trim, trimTruncate, trimUsd, unitsToMode } from "./swap-field";

describe("unitsToMode", () => {
	test("passes token units through untouched in token mode", () => {
		expect(unitsToMode("0.004220", "token", 1892)).toBe("0.004220");
	});

	test("ignores price entirely in token mode", () => {
		expect(unitsToMode("1.5", "token", 0)).toBe("1.5");
	});

	test("converts units to dollars in usd mode", () => {
		expect(unitsToMode("2", "usd", 1000)).toBe("2000");
	});

	test("regression: Max on a 0.004220 ETH balance is not $0.00", () => {
		// Reported bug: the raw unit string was stored while in usd mode, so the
		// balance read back as $0.00422 -> "$0.00" and 0.00000223 ETH.
		const out = unitsToMode("0.004220", "usd", 1892);
		expect(out).not.toBe("0.00422");
		expect(Number(out)).toBeCloseTo(7.98, 2);
	});

	test("floors to the cent so Max never exceeds the balance", () => {
		// 0.005 * 1899.9 = 9.4995 -> rounding gives 9.50, which converts back to
		// more units than are held. Flooring keeps it under.
		const out = unitsToMode("0.005", "usd", 1899.9);
		expect(out).toBe("9.49");
		expect(Number(out) / 1899.9).toBeLessThanOrEqual(0.005);
	});

	test("1-ULP guard ensures Max in USD never exceeds held units on binary rounding", () => {
		const price = 1.03 / 0.1;
		const out = unitsToMode("0.1", "usd", price);
		expect(Number(out) / price).toBeLessThanOrEqual(0.1);
	});

	test("sub-cent holdings floor to 0 — usd mode has two decimals", () => {
		expect(unitsToMode("0.000001", "usd", 1892)).toBe("0");
	});

	test("returns 0 in usd mode when the price is unknown", () => {
		expect(unitsToMode("0.004220", "usd", 0)).toBe("0");
	});

	test("treats a non-numeric unit string as zero rather than NaN", () => {
		expect(unitsToMode("", "usd", 1892)).toBe("0");
		expect(unitsToMode("abc", "usd", 1892)).toBe("0");
	});
});

describe("trim, trimTruncate & trimUsd", () => {
	test("trim never emits scientific notation for small token amounts", () => {
		expect(trim(5e-7)).toBe("0.0000005");
		expect(trim(0)).toBe("0");
		expect(trim(Number.NaN)).toBe("0");
	});

	test("trimTruncate floors rather than rounding up", () => {
		expect(trimTruncate(1.9999, 2)).toBe("1.99");
		expect(trimTruncate(1.5, 4)).toBe("1.5");
	});

	test("trimUsd formats up to 2 decimal places without scientific notation", () => {
		expect(trimUsd(12.345)).toBe("12.35");
		expect(trimUsd(10)).toBe("10");
		expect(trimUsd(1e-7)).toBe("0");
	});
});
