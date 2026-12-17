/**
 * Decimal <-> base-unit conversions for token amounts. All math is done with
 * plain string manipulation (no floating point, no BigInt-literal needs) so an
 * on-chain amount is never subject to float drift. A "base unit" is the
 * smallest indivisible unit (wei for an 18-decimal token), represented as a
 * decimal string of a non-negative integer.
 */

/** `"1.5", 6` -> `"1500000"`. Fractional digits beyond `decimals` are truncated. */
export function toBaseUnits(amount: string, decimals: number): string {
	if (!Number.isInteger(decimals) || decimals < 0) {
		throw new Error(`invalid decimals: ${decimals}`);
	}
	const cleaned = amount.trim();
	if (cleaned === "" || cleaned === ".") return "0";
	if (!/^\d*\.?\d*$/.test(cleaned)) {
		throw new Error(`invalid amount: ${amount}`);
	}
	const [whole = "0", fracRaw = ""] = cleaned.split(".");
	const frac = fracRaw.slice(0, decimals).padEnd(decimals, "0");
	const combined = `${whole}${frac}`.replace(/^0+(?=\d)/, "");
	return combined === "" ? "0" : combined;
}

/** `"1500000", 6` -> `"1.5"`. Trailing fractional zeros are trimmed. */
export function fromBaseUnits(base: string, decimals: number): string {
	if (!Number.isInteger(decimals) || decimals < 0) {
		throw new Error(`invalid decimals: ${decimals}`);
	}
	const negative = base.startsWith("-");
	const digits = (negative ? base.slice(1) : base).replace(/^0+(?=\d)/, "") || "0";
	if (!/^\d+$/.test(digits)) throw new Error(`invalid base units: ${base}`);
	const padded = digits.padStart(decimals + 1, "0");
	const whole = padded.slice(0, padded.length - decimals);
	const frac =
		decimals === 0
			? ""
			: padded.slice(padded.length - decimals).replace(/0+$/, "");
	const sign = negative && digits !== "0" ? "-" : "";
	return frac ? `${sign}${whole}.${frac}` : `${sign}${whole}`;
}

/** Display a base-unit amount, capped to `maxFractionDigits` trimmed fractional digits. */
export function formatTokenAmount(
	base: string,
	decimals: number,
	maxFractionDigits = 8,
): string {
	const full = fromBaseUnits(base, decimals);
	const [whole, frac = ""] = full.split(".");
	if (!frac) return whole;
	const trimmed = frac.slice(0, maxFractionDigits).replace(/0+$/, "");
	return trimmed ? `${whole}.${trimmed}` : whole;
}

const SUBSCRIPT_DIGITS = "₀₁₂₃₄₅₆₇₈₉";

/** Render a count as unicode subscript digits (11 -> "₁₁"). */
export function toSubscript(count: number): string {
	return String(count).replace(/\d/g, (d) => SUBSCRIPT_DIGITS[Number(d)]);
}

/**
 * Display a token amount at a readable resolution (display only — never use the
 * result for math):
 *  - `>= 1`  -> grouped, up to 4 decimals trimmed (e.g. "1,190.9824")
 *  - `< 1`   -> the first 4 significant digits; when there are 4+ leading zeros
 *              after the decimal they collapse to DexScreener subscript notation
 *              (e.g. 0.0₁₁1089). Fewer than 4 leading zeros render literally
 *              (e.g. 0.004221, 0.02805).
 */
export interface TokenDisplayParts {
	/** Text before the subscript (the whole value when there's no subscript). */
	lead: string;
	/** Zero-count as a plain string (e.g. "11"), or null when no subscript. */
	sub: string | null;
	/** Significant digits after the subscript. */
	rest: string;
}

/**
 * Format a finite number as a plain non-scientific decimal string (matching
 * `/^-?\d+(?:\.\d+)?$/`), with at most `maxDecimals` fractional digits and
 * trailing fractional zeros trimmed. Never emits scientific notation (`1e-7`,
 * `1e+21`) or `"NaN"` / `"Infinity"`.
 */
export function formatPlainDecimal(
	n: number,
	maxDecimals: number,
	rounding: "round" | "truncate" = "round",
): string {
	if (!Number.isFinite(n) || n === 0) return "0";
	const dec = Math.max(0, Math.min(20, Math.trunc(maxDecimals)));
	const negative = n < 0;
	const abs = Math.abs(n);

	// Convert to a plain non-scientific decimal string at high precision first,
	// then round or truncate by string manipulation (avoiding `String(Number(...))`
	// which switches to scientific notation below 1e-6 or at >= 1e21).
	const plain = expandScientific(abs.toPrecision(17));
	const [wholeRaw = "0", fracRaw = ""] = plain.split(".");
	const whole = wholeRaw.replace(/^0+(?=\d)/, "") || "0";

	let outWhole = whole;
	let outFrac = "";

	if (dec === 0) {
		if (rounding === "round" && fracRaw.length > 0 && fracRaw[0] >= "5") {
			outWhole = addOneToDigits(whole);
		}
	} else if (rounding === "truncate") {
		outFrac = fracRaw.slice(0, dec).replace(/0+$/, "");
	} else {
		// Round half-up at `dec` fractional digits via string arithmetic.
		const padded = fracRaw.padEnd(dec + 1, "0");
		const keep = padded.slice(0, dec);
		const nextDigit = padded[dec];
		if (nextDigit >= "5") {
			const combined = `${whole}${keep}`;
			const bumped = addOneToDigits(combined).padStart(dec + 1, "0");
			outWhole = bumped.slice(0, bumped.length - dec);
			outFrac = bumped.slice(bumped.length - dec).replace(/0+$/, "");
		} else {
			outFrac = keep.replace(/0+$/, "");
		}
	}

	const normalizedWhole = outWhole.replace(/^0+(?=\d)/, "") || "0";
	if (normalizedWhole === "0" && outFrac === "") return "0";
	const sign = negative ? "-" : "";
	return outFrac ? `${sign}${normalizedWhole}.${outFrac}` : `${sign}${normalizedWhole}`;
}

function addOneToDigits(digits: string): string {
	const arr = digits.split("");
	let carry = 1;
	for (let i = arr.length - 1; i >= 0 && carry; i--) {
		const sum = Number(arr[i]) + carry;
		if (sum === 10) {
			arr[i] = "0";
		} else {
			arr[i] = String(sum);
			carry = 0;
		}
	}
	return carry ? `1${arr.join("")}` : arr.join("");
}

/** Expand a numeric string (possibly with `e`/`E` exponent) into plain decimal digits. */
export function expandScientific(raw: string): string {
	const trimmed = raw.trim();
	const match = /^([+-]?)(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(trimmed);
	if (!match) return trimmed;
	const [, signRaw, intPart, fracPart = "", expRaw] = match;
	const sign = signRaw === "-" ? "-" : "";
	if (!expRaw) {
		const w = intPart.replace(/^0+(?=\d)/, "") || "0";
		const f = fracPart.replace(/0+$/, "");
		if (w === "0" && f === "") return "0";
		return f ? `${sign}${w}.${f}` : `${sign}${w}`;
	}
	const exp = Number.parseInt(expRaw, 10);
	const digits = `${intPart}${fracPart}`;
	if (/^0+$/.test(digits)) return "0";
	const decimalPos = intPart.length + exp;
	if (decimalPos <= 0) {
		const zeros = "0".repeat(-decimalPos);
		const trimmedFrac = `${zeros}${digits}`.replace(/0+$/, "");
		return trimmedFrac ? `${sign}0.${trimmedFrac}` : "0";
	}
	if (decimalPos >= digits.length) {
		const whole = `${digits}${"0".repeat(decimalPos - digits.length)}`.replace(
			/^0+(?=\d)/,
			"",
		);
		return whole ? `${sign}${whole}` : "0";
	}
	const whole = digits.slice(0, decimalPos).replace(/^0+(?=\d)/, "") || "0";
	const frac = digits.slice(decimalPos).replace(/0+$/, "");
	return frac ? `${sign}${whole}.${frac}` : `${sign}${whole}`;
}

/** Format a signed USD value cleanly (e.g. `-$0.05`, `$0.00`, never `$-0.05` or `$-0.00`). */
export function formatSignedUsd(n: number): string {
	if (!Number.isFinite(n)) return "$0.00";
	const rounded = Math.round(n * 100) / 100;
	if (rounded === 0) return "$0.00";
	return rounded < 0
		? `-$${Math.abs(rounded).toFixed(2)}`
		: `$${rounded.toFixed(2)}`;
}

/**
 * The structured form of {@link formatTokenDisplay} — lets a renderer style the
 * subscript (size/baseline) instead of using the tiny unicode subscript glyphs.
 */
export function formatTokenParts(value: string | number): TokenDisplayParts {
	if (typeof value === "number" && !Number.isFinite(value)) {
		return { lead: "0", sub: null, rest: "" };
	}
	const raw =
		typeof value === "string"
			? expandScientific(value.trim())
			: expandScientific(value.toString());
	if (raw === "" || !/^-?\d*\.?\d+$/.test(raw) || Number(raw) === 0) {
		return { lead: "0", sub: null, rest: "" };
	}

	const sign = raw.startsWith("-") ? "-" : "";
	const abs = sign ? raw.slice(1) : raw;
	const [whole = "0", fracRaw = ""] = abs.split(".");

	if (whole !== "0" && whole !== "") {
		const dec = fracRaw.slice(0, 4).replace(/0+$/, "");
		const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
		return { lead: sign + (dec ? `${grouped}.${dec}` : grouped), sub: null, rest: "" };
	}

	const frac = fracRaw.replace(/0+$/, "");
	const zeros = frac.length - frac.replace(/^0+/, "").length;
	const sig = frac.replace(/^0+/, "").slice(0, 4) || "0";
	// Only collapse to subscript once there are more than 3 leading zeros.
	if (zeros >= 4) return { lead: `${sign}0.0`, sub: String(zeros), rest: sig };
	return { lead: `${sign}0.${"0".repeat(zeros)}${sig}`, sub: null, rest: "" };
}

/** Plain-string token amount (unicode subscript); see TokenAmount for JSX. */
export function formatTokenDisplay(value: string | number): string {
	const { lead, sub, rest } = formatTokenParts(value);
	return sub ? `${lead}${toSubscript(Number(sub))}${rest}` : lead;
}

/** Parse a USD-ish value (number, "$1,234.56", or scientific notation "1.5e-6") to a number; 0 when unparseable. */
export function toUsdNumber(value: unknown): number {
	if (typeof value === "number") return Number.isFinite(value) ? value : 0;
	if (typeof value === "string") {
		const cleaned = value.trim().replace(/,/g, "");
		if (cleaned === "") return 0;
		// Preserve scientific notation (e.g. "1.5e-6", "-$2.5e+4") while ignoring
		// currency symbols / labels like "$" or "USD".
		const match = /([+-]?\s*(?:[A-Za-z$€£¥]+\s*)?)([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(
			cleaned,
		);
		if (!match) return 0;
		const prefixSign = match[1].trim().startsWith("-") ? "-" : "";
		const numStr =
			prefixSign && !match[2].startsWith("-") && !match[2].startsWith("+")
				? `${prefixSign}${match[2]}`
				: match[2];
		const n = Number(numStr);
		return Number.isFinite(n) ? n : 0;
	}
	return 0;
}
