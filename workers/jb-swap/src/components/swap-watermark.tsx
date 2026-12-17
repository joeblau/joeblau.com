"use client";

import { useEffect, useRef } from "react";

export function SwapWatermark() {
	const film = useRef<SVGCircleElement>(null);
	const sheen = useRef<SVGGElement>(null);

	useEffect(() => {
		const layer = sheen.current;
		const surface = film.current;
		if (!layer || !surface) return;
		const hover = window.matchMedia(
			"(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
		);
		let frame = 0;
		let idle = 0;
		const hide = () => {
			cancelAnimationFrame(frame);
			window.clearTimeout(idle);
			delete layer.dataset.active;
		};
		const move = ({ pointerType, clientX, clientY }: PointerEvent) => {
			if (!hover.matches || pointerType === "touch") return;
			cancelAnimationFrame(frame);
			window.clearTimeout(idle);
			frame = requestAnimationFrame(() => {
				layer.style.transform = `translate(${clientX}px, ${clientY}px)`;
				// Let the refracted bands drift a little longer than the pointer.
				surface.style.transform = `rotate(${(clientX - clientY) * 0.16}deg)`;
				layer.dataset.active = "true";
				idle = window.setTimeout(hide, 250);
			});
		};

		window.addEventListener("pointermove", move);
		document.documentElement.addEventListener("pointerleave", hide);
		window.addEventListener("blur", hide);
		hover.addEventListener("change", hide);
		return () => {
			cancelAnimationFrame(frame);
			window.clearTimeout(idle);
			window.removeEventListener("pointermove", move);
			document.documentElement.removeEventListener("pointerleave", hide);
			window.removeEventListener("blur", hide);
			hover.removeEventListener("change", hide);
		};
	}, []);

	return (
		<svg
			aria-hidden="true"
			className="pointer-events-none fixed inset-0 -z-10 size-full select-none"
		>
			<defs>
				<pattern
					id="swap-type"
					width="504"
					height="456"
					patternUnits="userSpaceOnUse"
					patternTransform="rotate(-18)"
				>
					<g
						textAnchor="middle"
						fontSize="72"
						fontWeight="800"
						letterSpacing="2"
						fill="black"
						stroke="white"
						strokeWidth="2.5"
						paintOrder="stroke fill"
					>
						<text x="252" y="127">swap</text>
						<text x="0" y="355">swap</text>
						<text x="504" y="355">swap</text>
					</g>
				</pattern>
				<mask id="swap-outline">
					<rect width="100%" height="100%" fill="url(#swap-type)" />
				</mask>
				{/* Distort only the small moving light, keeping the type crisp. */}
				<filter id="swap-refraction" colorInterpolationFilters="sRGB">
					<feTurbulence
						type="fractalNoise"
						baseFrequency=".009 .014"
						numOctaves="2"
						result="ripples"
					/>
					<feDisplacementMap
						in="SourceGraphic"
						in2="ripples"
						scale="110"
						xChannelSelector="R"
						yChannelSelector="G"
					/>
				</filter>
				<radialGradient
					id="swap-film"
					gradientTransform="translate(.38 .48) rotate(-32) scale(.54 .23) translate(-.5 -.5)"
					spreadMethod="reflect"
				>
					<stop stopColor="#4854cd" />
					<stop offset=".22" stopColor="#1abfbb" />
					<stop offset=".36" stopColor="#8fdfad" />
					<stop offset=".46" stopColor="#edb267" />
					<stop offset=".59" stopColor="#e877b5" />
					<stop offset=".76" stopColor="#8f62e6" />
					<stop offset="1" stopColor="#448ddf" />
				</radialGradient>
				<radialGradient id="swap-fade">
					<stop offset=".38" stopColor="white" />
					<stop offset=".68" stopColor="white" stopOpacity=".48" />
					<stop offset="1" stopColor="white" stopOpacity="0" />
				</radialGradient>
				<mask id="swap-spot">
					<circle r="245" fill="url(#swap-fade)" />
				</mask>
			</defs>
			<g mask="url(#swap-outline)">
				<rect
					width="100%"
					height="100%"
					fill="currentColor"
					className="opacity-[.016] dark:opacity-[.02]"
				/>
				<g
					ref={sheen}
					className="opacity-0 transition-opacity duration-250 ease-out data-active:opacity-100 data-active:duration-125"
				>
					<g mask="url(#swap-spot)">
						<circle
							ref={film}
							r="300"
							fill="url(#swap-film)"
							filter="url(#swap-refraction)"
							className="transition-transform duration-250 ease-out"
						/>
					</g>
				</g>
			</g>
		</svg>
	);
}
