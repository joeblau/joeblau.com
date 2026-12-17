export type Denomination = "usd" | "units";

export function isDenomination(value: unknown): value is Denomination {
	return value === "usd" || value === "units";
}

/** localStorage key for the default amount denomination. */
export const DENOMINATION_KEY = "jbswap:denomination";
