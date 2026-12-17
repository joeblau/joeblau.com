import { describe, expect, spyOn, test } from "bun:test";
import { create } from "cuer/QrCode";

import { decodeQr, releaseQrBuffers } from "./index";

function renderQrImageData(
	payload: string,
	options: {
		scale?: number;
		quietModules?: number;
		invert?: boolean;
		extraRight?: number;
		extraBottom?: number;
	} = {},
): ImageData {
	const {
		scale = 8,
		quietModules = 4,
		invert = false,
		extraRight = 0,
		extraBottom = 0,
	} = options;
	const { edgeLength, grid } = create(payload, { errorCorrection: "medium" });
	const totalModules = edgeLength + quietModules * 2;
	const width = totalModules * scale + extraRight;
	const height = totalModules * scale + extraBottom;
	const data = new Uint8ClampedArray(width * height * 4);

	const bg = invert ? 12 : 248;
	const fg = invert ? 248 : 12;

	for (let y = 0; y < height; y++) {
		const my = Math.floor(y / scale) - quietModules;
		for (let x = 0; x < width; x++) {
			const mx = Math.floor(x / scale) - quietModules;
			const isDark =
				my >= 0 &&
				my < edgeLength &&
				mx >= 0 &&
				mx < edgeLength &&
				Boolean(grid[my]?.[mx]);
			const c = isDark ? fg : bg;
			const p = (y * width + x) * 4;
			data[p] = c;
			data[p + 1] = c;
			data[p + 2] = c;
			data[p + 3] = 255;
		}
	}

	return { data, width, height, colorSpace: "srgb" } as ImageData;
}

describe("jsqrcode optimized decoder", () => {
	const samplePayload =
		"ethereum:0x742d35Cc6634C0532925a3b844Bc454e4438f44e@1";

	test("decodes standard dark-on-light QR codes without console.log noise", () => {
		const logSpy = spyOn(console, "log").mockImplementation(() => {});
		try {
			const frame = renderQrImageData(samplePayload);
			const result = decodeQr(frame);
			expect(result).toEqual({ ok: true, value: samplePayload });
			expect(logSpy).not.toHaveBeenCalled();
		} finally {
			logSpy.mockRestore();
		}
	});

	test("decodes inverted light-on-dark QR codes without mutating ImageData", () => {
		const frame = renderQrImageData(samplePayload, { invert: true });
		const snapshot = new Uint8ClampedArray(frame.data);

		const result = decodeQr(frame);
		expect(result).toEqual({ ok: true, value: samplePayload });
		expect(frame.data).toEqual(snapshot);
	});

	test("handles non-multiple-of-4 image dimensions cleanly", () => {
		const normal = renderQrImageData(samplePayload, {
			scale: 7,
			extraRight: 3,
			extraBottom: 2,
		});
		const inverted = renderQrImageData(samplePayload, {
			scale: 7,
			invert: true,
			extraRight: 1,
			extraBottom: 3,
		});
		expect(decodeQr(normal)).toEqual({ ok: true, value: samplePayload });
		expect(decodeQr(inverted)).toEqual({ ok: true, value: samplePayload });
	});

	test("returns error on uniform blank frames and recovers after releaseQrBuffers", () => {
		const width = 128;
		const height = 128;
		const blank = {
			data: new Uint8ClampedArray(width * height * 4).fill(200),
			width,
			height,
			colorSpace: "srgb",
		} as ImageData;
		const blankResult = decodeQr(blank);
		expect(blankResult.ok).toBe(false);

		releaseQrBuffers();

		const frame = renderQrImageData(samplePayload);
		expect(decodeQr(frame)).toEqual({ ok: true, value: samplePayload });
		releaseQrBuffers();
	});
});
