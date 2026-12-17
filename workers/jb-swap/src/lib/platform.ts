let _isIosNoVibrate: boolean | null = null;

/**
 * True only on iOS WebKit with a coarse primary pointer, where the Project
 * Fathom `<input switch>` haptic works. Used to gate the invisible haptic
 * overlay so it never renders on desktop, Android, or iPadOS with a hardware
 * trackpad/mouse (where it would add a transparent layer and swallow `:hover`).
 * SSR-safe (returns false when `navigator`/`window` are undefined). Check only
 * after hydration so the server and first client paint agree.
 */
export function shouldUseHapticOverlay(): boolean {
	if (typeof navigator === "undefined" || typeof window === "undefined") {
		return false; // SSR
	}
	if (_isIosNoVibrate === null) {
		const platform = navigator.platform ?? "";
		const isIOS =
			/iP(hone|ad|od)/.test(platform) ||
			// iPadOS 13+ reports "MacIntel" with touch points.
			(platform === "MacIntel" && navigator.maxTouchPoints > 1);
		// The Vibration API is absent on every iOS browser; that absence is the
		// canonical "no script haptic" tell, so require iOS AND no-vibrate.
		const noVibration = typeof navigator.vibrate !== "function";
		_isIosNoVibrate = isIOS && noVibration;
	}
	if (!_isIosNoVibrate) return false;
	return (
		typeof window.matchMedia === "function" &&
		window.matchMedia("(pointer: coarse)").matches
	);
}
