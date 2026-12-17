"use client";

import { useEffect, useRef, useState } from "react";

import { useTranslations } from "@/i18n/locale-provider";
import { extractEvmAddress } from "@/lib/evm-address";

// ~7 Hz decode cadence.
const DECODE_INTERVAL_MS = 150;
// Empirical iOS-Safari settle delay after video.play().
const POST_PLAY_SETTLE_MS = 500;
// Cap canvas longest side so 1080p/4K streams never choke the main thread.
const MAX_DECODE_DIM = 720;

interface QrScannerProps {
	onScan: (address: string) => void;
	/** Chain-specific address extractor. Defaults to EVM. */
	extract?: (data: string) => string | null;
	/** Error copy shown when a QR was readable but didn't yield an address of
	 *  the expected shape. */
	unsupportedMessage?: string;
}

export function QrScanner({
	onScan,
	extract = extractEvmAddress,
	unsupportedMessage,
}: QrScannerProps) {
	const t = useTranslations();
	const videoRef = useRef<HTMLVideoElement>(null);
	const onScanRef = useRef(onScan);
	const extractRef = useRef(extract);
	const tRef = useRef(t);
	const resolvedUnsupportedMessage =
		unsupportedMessage ?? t("qrScanner.unsupportedFormat");
	const unsupportedRef = useRef(resolvedUnsupportedMessage);

	const [error, setError] = useState<string | null>(null);
	const [retryable, setRetryable] = useState(false);
	const [attempt, setAttempt] = useState(0);

	useEffect(() => {
		onScanRef.current = onScan;
	}, [onScan]);
	useEffect(() => {
		extractRef.current = extract;
	}, [extract]);
	useEffect(() => {
		unsupportedRef.current = resolvedUnsupportedMessage;
	}, [resolvedUnsupportedMessage]);
	useEffect(() => {
		tRef.current = t;
	}, [t]);

	useEffect(() => {
		const video = videoRef.current;
		if (!video) return;

		let cancelled = false;
		let scanned = false;
		let stream: MediaStream | null = null;
		let timeoutId: ReturnType<typeof setTimeout> | null = null;
		let settleTimerId: ReturnType<typeof setTimeout> | null = null;
		let onMetaListener: (() => void) | null = null;
		let decodeQr:
			| ((
					imageData: ImageData,
			  ) => import("@/lib/vendor/jsqrcode").DecodeResult)
			| null = null;
		let releaseQrBuffers: (() => void) | null = null;
		let canvas: HTMLCanvasElement | null = null;
		let ctx: CanvasRenderingContext2D | null = null;
		let lastRejectedPayload: string | null = null;

		const releaseCamera = () => {
			if (timeoutId !== null) {
				clearTimeout(timeoutId);
				timeoutId = null;
			}
			if (settleTimerId !== null) {
				clearTimeout(settleTimerId);
				settleTimerId = null;
			}
			if (onMetaListener) {
				video.removeEventListener("loadedmetadata", onMetaListener);
				onMetaListener = null;
			}
			if (stream) {
				stream.getTracks().forEach((track) => track.stop());
				stream = null;
			}
			// iOS-specific hardware release: nulling srcObject + load() drops the
			// camera indicator immediately.
			video.srcObject = null;
			video.load();
			releaseQrBuffers?.();
		};

		const tick = () => {
			if (cancelled || scanned || !decodeQr || !canvas || !ctx) return;

			if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
				const vw = video.videoWidth;
				const vh = video.videoHeight;
				const scale = Math.min(1, MAX_DECODE_DIM / Math.max(vw, vh));
				const w = Math.max(1, Math.round(vw * scale));
				const h = Math.max(1, Math.round(vh * scale));
				if (canvas.width !== w) canvas.width = w;
				if (canvas.height !== h) canvas.height = h;

				let result:
					| import("@/lib/vendor/jsqrcode").DecodeResult
					| { ok: false; error: string } = { ok: false, error: "skipped" };
				try {
					ctx.drawImage(video, 0, 0, w, h);
					const imageData = ctx.getImageData(0, 0, w, h);
					result = decodeQr(imageData);
				} catch (err) {
					result = {
						ok: false,
						error:
							err instanceof Error ? err.message : String(err) || "frame error",
					};
				}
				if (cancelled || scanned) return;

				if (result.ok) {
					const raw = result.value;
					let address: string | null = null;
					try {
						address = extractRef.current(raw);
					} catch (extractErr) {
						console.warn("QR address extractor threw:", extractErr);
						address = null;
					}
					if (!address) {
						if (lastRejectedPayload !== raw) {
							lastRejectedPayload = raw;
							console.warn("Unsupported QR payload:", raw);
							setError(unsupportedRef.current);
							setRetryable(false);
						}
					} else {
						setError(null);
						setRetryable(false);
						scanned = true;
						// Release hardware tracks immediately upon successful scan rather
						// than waiting for drawer exit animations.
						releaseCamera();
						try {
							onScanRef.current(address);
						} catch (scanErr) {
							console.error("onScan handler threw:", scanErr);
						}
						return;
					}
				}
			}

			if (!cancelled && !scanned) {
				timeoutId = setTimeout(tick, DECODE_INTERVAL_MS);
			}
		};

		(async () => {
			setError(null);
			setRetryable(false);
			try {
				if (!navigator.mediaDevices?.getUserMedia) {
					setError(tRef.current("qrScanner.cameraAccessDenied"));
					setRetryable(true);
					return;
				}
				// Overlap decoder chunk download/parse with camera permission +
				// stream initialization + post-play settle delay.
				const decoderPromise = import("@/lib/vendor/jsqrcode");
				void decoderPromise.catch(() => {});

				stream = await navigator.mediaDevices.getUserMedia({
					audio: false,
					video: {
						facingMode: { ideal: "environment" },
						width: { ideal: MAX_DECODE_DIM },
						height: { ideal: MAX_DECODE_DIM },
					},
				});
				if (cancelled) {
					releaseCamera();
					return;
				}

				video.srcObject = stream;

				await new Promise<void>((resolve) => {
					if (video.readyState >= 1) {
						resolve();
						return;
					}
					onMetaListener = () => {
						if (onMetaListener) {
							video.removeEventListener("loadedmetadata", onMetaListener);
							onMetaListener = null;
						}
						resolve();
					};
					video.addEventListener("loadedmetadata", onMetaListener);
				});
				if (cancelled) {
					releaseCamera();
					return;
				}

				try {
					await video.play();
				} catch (playErr) {
					releaseCamera();
					if (cancelled) return;
					console.error("video.play() rejected:", playErr);
					setError(tRef.current("qrScanner.previewCouldNotStart"));
					setRetryable(true);
					return;
				}
				if (cancelled) {
					releaseCamera();
					return;
				}

				await new Promise<void>((resolve) => {
					settleTimerId = setTimeout(() => {
						settleTimerId = null;
						resolve();
					}, POST_PLAY_SETTLE_MS);
				});
				if (cancelled) {
					releaseCamera();
					return;
				}

				try {
					const mod = await decoderPromise;
					decodeQr = mod.decodeQr;
					releaseQrBuffers = mod.releaseQrBuffers;
				} catch (importErr) {
					releaseCamera();
					if (cancelled) return;
					console.error("QR decoder chunk failed to load:", importErr);
					setError(tRef.current("qrScanner.decoderLoadFailed"));
					setRetryable(true);
					return;
				}
				if (cancelled) {
					releaseCamera();
					return;
				}

				canvas = document.createElement("canvas");
				ctx = canvas.getContext("2d", { willReadFrequently: true });
				if (!ctx) {
					releaseCamera();
					setError(tRef.current("qrScanner.canvasUnavailable"));
					setRetryable(false);
					return;
				}

				tick();
			} catch (err) {
				releaseCamera();
				if (cancelled) return;
				console.error("QR scanner init failed:", err);
				setError(tRef.current("qrScanner.cameraAccessDenied"));
				setRetryable(true);
			}
		})();

		return () => {
			cancelled = true;
			releaseCamera();
			decodeQr = null;
			canvas = null;
			ctx = null;
		};
	}, [attempt]);

	return (
		<div className="flex flex-col gap-3">
			<div className="relative aspect-square w-full">
				<video
					ref={videoRef}
					autoPlay
					muted
					playsInline
					className="absolute inset-0 h-full w-full rounded-2xl bg-black object-cover"
				/>
				<div className="pointer-events-none absolute inset-[8%]">
					<div className="absolute left-0 top-0 size-10 rounded-tl-md border-l-2 border-t-2 border-white" />
					<div className="absolute right-0 top-0 size-10 rounded-tr-md border-r-2 border-t-2 border-white" />
					<div className="absolute bottom-0 left-0 size-10 rounded-bl-md border-b-2 border-l-2 border-white" />
					<div className="absolute bottom-0 right-0 size-10 rounded-br-md border-b-2 border-r-2 border-white" />
				</div>
			</div>
			{error ? (
				retryable ? (
					<button
						type="button"
						onClick={() => setAttempt((a) => a + 1)}
						className="cursor-pointer rounded-xl px-3 py-1.5 text-center text-sm text-destructive transition-colors hover:bg-destructive/10"
					>
						{error}
					</button>
				) : (
					<p className="text-center text-sm text-destructive">{error}</p>
				)
			) : null}
		</div>
	);
}
