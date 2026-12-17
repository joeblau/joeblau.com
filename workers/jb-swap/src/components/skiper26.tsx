"use client";

import { useTheme } from "next-themes";
import { useCallback } from "react";

import { useHydrated } from "@/lib/use-hydrated";

const THEME_TRANSITION_STYLE_ID = "theme-transition-styles";
let activeTransitionSeq = 0;

function resolveEffectiveTheme(
	theme: "light" | "dark" | "system",
): "light" | "dark" {
	if (theme === "light" || theme === "dark") return theme;
	return window.matchMedia("(prefers-color-scheme: dark)").matches
		? "dark"
		: "light";
}

export type AnimationVariant =
	| "circle"
	| "rectangle"
	| "gif"
	| "polygon"
	| "circle-blur";

export type AnimationStart =
	| "top-left"
	| "top-right"
	| "bottom-left"
	| "bottom-right"
	| "center"
	| "top-center"
	| "bottom-center"
	| "bottom-up"
	| "top-down"
	| "left-right"
	| "right-left";

interface Animation {
	name: string;
	css: string;
}

export const createAnimation = (
	variant: AnimationVariant = "circle",
	start: AnimationStart = "center",
	blur = false,
): Animation => {
	const suffix = blur ? "-blur" : "";
	return {
		name: `${variant}-${start}${suffix}`,
		css: `
       ::view-transition-group(root) {
        animation-duration: 0.7s;
        animation-timing-function: var(--expo-out);
      }

      ::view-transition-new(root) {
        animation-name: reveal-light${suffix};
        ${blur ? "filter: blur(2px);" : ""}
      }

      ::view-transition-old(root),
      .dark::view-transition-old(root) {
        animation: none;
        z-index: -1;
      }
      .dark::view-transition-new(root) {
        animation-name: reveal-dark${suffix};
        ${blur ? "filter: blur(2px);" : ""}
      }

      @keyframes reveal-dark${suffix} {
        from {
          clip-path: circle(0% at 50% 50%);
          ${blur ? "filter: blur(8px);" : ""}
        }
        ${blur ? "50% { filter: blur(4px); }" : ""}
        to {
          clip-path: circle(100.0% at 50% 50%);
          ${blur ? "filter: blur(0px);" : ""}
        }
      }

      @keyframes reveal-light${suffix} {
        from {
           clip-path: circle(0% at 50% 50%);
           ${blur ? "filter: blur(8px);" : ""}
        }
        ${blur ? "50% { filter: blur(4px); }" : ""}
        to {
          clip-path: circle(100.0% at 50% 50%);
          ${blur ? "filter: blur(0px);" : ""}
        }
      }
      `,
	};
};

// Custom hook for View-Transition theme toggle functionality
export const useThemeToggle = ({
	variant = "circle",
	start = "center",
	blur = false,
}: {
	variant?: AnimationVariant;
	start?: AnimationStart;
	blur?: boolean;
	gifUrl?: string;
} = {}) => {
	const { setTheme, resolvedTheme } = useTheme();
	const isDark = useHydrated() && resolvedTheme === "dark";

	const updateStyles = useCallback((css: string) => {
		if (typeof window === "undefined") return;

		let styleElement = document.getElementById(
			THEME_TRANSITION_STYLE_ID,
		) as HTMLStyleElement | null;

		if (!styleElement) {
			styleElement = document.createElement("style");
			styleElement.id = THEME_TRANSITION_STYLE_ID;
			document.head.appendChild(styleElement);
		}

		styleElement.textContent = css;
	}, []);

	const applyTheme = useCallback(
		(theme: "light" | "dark" | "system") => {
			if (typeof window === "undefined") return;

			const switchTheme = () => {
				// Apply the class synchronously inside the startViewTransition callback
				// so the browser's "new" snapshot reflects the target theme before
				// next-themes flushes its async React effect.
				const effective = resolveEffectiveTheme(theme);
				const root = document.documentElement;
				root.classList.remove("light", "dark");
				root.classList.add(effective);
				root.style.colorScheme = effective;
				setTheme(theme);
			};

			const prefersReducedMotion =
				typeof window.matchMedia === "function" &&
				window.matchMedia("(prefers-reduced-motion: reduce)").matches;

			if (
				!prefersReducedMotion &&
				typeof document.startViewTransition === "function"
			) {
				const seq = ++activeTransitionSeq;
				updateStyles(createAnimation(variant, start, blur).css);
				const transition = document.startViewTransition(switchTheme);
				const cleanup = () => {
					if (activeTransitionSeq === seq) {
						document.getElementById(THEME_TRANSITION_STYLE_ID)?.remove();
					}
				};
				transition.finished.then(cleanup, cleanup);
			} else {
				switchTheme();
			}
		},
		[setTheme, variant, start, blur, updateStyles],
	);

	return {
		isDark,
		setIsDark: (dark: boolean) => setTheme(dark ? "dark" : "light"),
		toggleTheme: () => applyTheme(isDark ? "light" : "dark"),
		setCrazyLightTheme: () => applyTheme("light"),
		setCrazyDarkTheme: () => applyTheme("dark"),
		setCrazySystemTheme: () => applyTheme("system"),
	};
};
