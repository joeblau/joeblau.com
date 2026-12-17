interface IconProps {
	className?: string;
}

const SVG_BASE = {
	xmlns: "http://www.w3.org/2000/svg",
	width: 24,
	height: 24,
	viewBox: "0 0 24 24",
	fill: "none",
	stroke: "currentColor",
	strokeWidth: 2,
	strokeLinecap: "round" as const,
	strokeLinejoin: "round" as const,
	"aria-hidden": true as const,
};

export function ArrowUpDownIcon({ className }: IconProps) {
	return (
		<svg {...SVG_BASE} className={className}>
			<path d="m21 16-4 4-4-4" />
			<path d="M17 20V4" />
			<path d="m3 8 4-4 4 4" />
			<path d="M7 4v16" />
		</svg>
	);
}

export function RotateCcwIcon({ className }: IconProps) {
	return (
		<svg {...SVG_BASE} className={className}>
			<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
			<path d="M3 3v5h5" />
		</svg>
	);
}

export function MenuIcon({ className }: IconProps) {
	return (
		<svg {...SVG_BASE} className={className}>
			<path d="M4 5h16" />
			<path d="M4 12h16" />
			<path d="M4 19h16" />
		</svg>
	);
}

export function DeleteIcon({ className }: IconProps) {
	return (
		<svg {...SVG_BASE} className={className}>
			<path d="M10 5a2 2 0 0 0-1.344.519l-6.328 5.74a1 1 0 0 0 0 1.481l6.328 5.741A2 2 0 0 0 10 19h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2z" />
			<path d="m12 9 6 6" />
			<path d="m18 9-6 6" />
		</svg>
	);
}
