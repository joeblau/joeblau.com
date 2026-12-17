import { createQrcode } from "./qrcode.js";

// One decoder instance per module. The factory produces an isolated `qrcode`
// object keyed to its own closure — we hold onto a single instance so the
// 40 Version tables, GF256 fields, and other heavy load-time setup only
// happen once. Decode state (width/height/imagedata) is overwritten on every
// call, so there's no cross-frame leakage even though the instance is shared.
type QrcodeInstance = ReturnType<typeof createQrcode> & {
	prepareGrayscale: () => void;
	processPrepared: (ctx: unknown, invert: boolean) => string;
	releaseBuffers: () => void;
};
let instance: QrcodeInstance | null = null;

function getInstance(): QrcodeInstance {
	if (!instance) {
		instance = createQrcode() as QrcodeInstance;
	}
	return instance;
}

export type DecodeResult =
	| { ok: true; value: string }
	| { ok: false; error: string };

/**
 * Release the decoder's reused grayscale/bitmap scratch buffers (called when
 * the QR scanner unmounts so closed drawers retain zero frame memory).
 */
export function releaseQrBuffers(): void {
	instance?.releaseBuffers();
}

function tryPrepared(
	qrcode: QrcodeInstance,
	invert: boolean,
): DecodeResult {
	try {
		// `qrcode.processPrepared` only uses its ctx argument inside
		// `if (qrcode.debug)` branches, which are disabled by default.
		const result = qrcode.processPrepared(null, invert);
		if (typeof result === "string" && result.length > 0) {
			return { ok: true, value: result };
		}
		return { ok: false, error: "empty result" };
	} catch (err) {
		const error =
			typeof err === "string"
				? err
				: err instanceof Error
					? err.message
					: "decode failed";
		return { ok: false, error };
	}
}

/**
 * Decode the QR code in an ImageData frame. Computes grayscale + 4x4 adaptive
 * tile thresholds in a single row-major pass without mutating `imageData.data`,
 * tries standard dark-on-light polarity first, then flips threshold polarity
 * directly on the cached grayscale buffer for inverted (light-on-dark) QR codes.
 */
export function decodeQr(imageData: ImageData): DecodeResult {
	const qrcode = getInstance();
	qrcode.width = imageData.width;
	qrcode.height = imageData.height;
	qrcode.imagedata = imageData;

	try {
		qrcode.prepareGrayscale();

		const first = tryPrepared(qrcode, false);
		if (first.ok) return first;

		const second = tryPrepared(qrcode, true);
		if (second.ok) return second;

		return first;
	} catch (err) {
		const error =
			typeof err === "string"
				? err
				: err instanceof Error
					? err.message
					: "decode failed";
		return { ok: false, error };
	} finally {
		// Release the RGBA pixel buffer so the module singleton does not retain
		// multi-megabyte camera frames after the scanner unmounts.
		qrcode.imagedata = null as unknown as ImageData;
	}
}
