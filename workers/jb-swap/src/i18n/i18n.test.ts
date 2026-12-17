import { describe, expect, test } from "bun:test";

import {
	defaultLocale,
	isLocale,
	messages,
	type Locale,
	type MessageKey,
} from "./index";

const SUPPORTED_LOCALES: Locale[] = ["en", "es", "zh", "ko", "fr"];

describe("i18n message catalogs", () => {
	const enKeys = Object.keys(messages[defaultLocale]).sort();

	test("every supported locale defines the exact same key set as English", () => {
		for (const locale of SUPPORTED_LOCALES) {
			expect(Object.keys(messages[locale]).sort()).toEqual(enKeys);
		}
	});

	test("every locale preserves the exact same {placeholder} variables per key", () => {
		const extractVars = (msg: string) =>
			[...msg.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

		for (const locale of SUPPORTED_LOCALES) {
			for (const key of enKeys) {
				const k = key as MessageKey;
				expect(extractVars(messages[locale][k])).toEqual(
					extractVars(messages[defaultLocale][k]),
				);
			}
		}
	});
});

describe("isLocale", () => {
	test("accepts only supported locale strings", () => {
		for (const locale of SUPPORTED_LOCALES) {
			expect(isLocale(locale)).toBe(true);
		}
	});

	test("rejects arrays, objects, prototype keys, and non-strings without throwing", () => {
		expect(isLocale(["es"])).toBe(false);
		expect(isLocale({ toString: null, valueOf: null })).toBe(false);
		expect(isLocale("__proto__")).toBe(false);
		expect(isLocale("constructor")).toBe(false);
		expect(isLocale("toString")).toBe(false);
		expect(isLocale(null)).toBe(false);
		expect(isLocale(undefined)).toBe(false);
		expect(isLocale(42)).toBe(false);
	});
});
