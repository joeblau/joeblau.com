"use client";

import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";

import type { Locale, MessageKey, Messages } from "@/i18n";
import { en } from "@/i18n/messages/en";
import { usePersistentState } from "@/lib/use-persistent-state";

/** Shared with the old usePersistentState language key so saved prefs carry over. */
const STORAGE_KEY = "jbswap:language";
const DEFAULT_LOCALE: Locale = "en";
const VALID_LOCALES = new Set<string>(["en", "es", "zh", "ko", "fr"]);

function isLocale(value: unknown): value is Locale {
	return typeof value === "string" && VALID_LOCALES.has(value);
}

const catalogCache = new Map<Locale, Messages>([["en", en]]);

async function loadCatalog(locale: Locale): Promise<Messages> {
	const cached = catalogCache.get(locale);
	if (cached) return cached;
	let loaded: Messages;
	switch (locale) {
		case "es":
			loaded = (await import("./messages/es")).es;
			break;
		case "fr":
			loaded = (await import("./messages/fr")).fr;
			break;
		case "ko":
			loaded = (await import("./messages/ko")).ko;
			break;
		case "zh":
			loaded = (await import("./messages/zh")).zh;
			break;
		default:
			loaded = en;
	}
	catalogCache.set(locale, loaded);
	return loaded;
}

type Vars = Record<string, string | number>;

interface LocaleContextValue {
	locale: Locale;
	setLocale: (locale: Locale) => void;
	/** Translate `key` in the active locale; falls back to English then the key.
	    `{name}` tokens in the string are replaced from `vars`. */
	t: (key: MessageKey, vars?: Vars) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

/**
 * Holds the active UI locale and broadcasts changes to every consumer.
 * English is statically bundled for synchronous SSR/first paint; non-English
 * catalogs are loaded lazily only when selected.
 */
export function LocaleProvider({ children }: { children: ReactNode }) {
	const [savedLocale, setLocale] = usePersistentState<Locale>(
		STORAGE_KEY,
		DEFAULT_LOCALE,
		isLocale,
	);
	const locale: Locale = isLocale(savedLocale) ? savedLocale : DEFAULT_LOCALE;

	const [loadedCatalog, setLoadedCatalog] = useState<{
		locale: Locale;
		messages: Messages;
	} | null>(null);

	useEffect(() => {
		if (locale === "en" || catalogCache.has(locale)) return;
		let cancelled = false;
		void loadCatalog(locale).then((dict) => {
			if (!cancelled) {
				setLoadedCatalog({ locale, messages: dict });
			}
		});
		return () => {
			cancelled = true;
		};
	}, [locale]);

	useEffect(() => {
		document.documentElement.setAttribute("data-locale", locale);
		document.documentElement.lang = locale;
	}, [locale]);

	const dict =
		locale === "en"
			? en
			: loadedCatalog?.locale === locale
				? loadedCatalog.messages
				: (catalogCache.get(locale) ?? en);

	const t = useCallback(
		(key: MessageKey, vars?: Vars) => {
			const raw = Object.hasOwn(dict, key)
				? dict[key]
				: Object.hasOwn(en, key)
					? en[key]
					: key;
			let result = raw;
			if (vars) {
				for (const name of Object.keys(vars)) {
					result = result.replaceAll(`{${name}}`, String(vars[name]));
				}
			}
			return result;
		},
		[dict],
	);

	const contextValue = useMemo(
		() => ({ locale, setLocale, t }),
		[locale, setLocale, t],
	);

	return (
		<LocaleContext.Provider value={contextValue}>
			{children}
		</LocaleContext.Provider>
	);
}

export function useLocale() {
	const ctx = useContext(LocaleContext);
	if (!ctx) {
		throw new Error("useLocale must be used within a LocaleProvider");
	}
	return ctx;
}

/** Convenience hook for components that only need the translate function. */
export function useTranslations() {
	return useLocale().t;
}
