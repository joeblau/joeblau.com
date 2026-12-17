"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Family-wallet-style resizable container. The outer box smoothly transitions
 * its height to whatever the active view measures, while views cross-fade and
 * slide in the push/pop direction via pure CSS keyframes — so navigating
 * between sheet views morphs the sheet without pulling in framer-motion.
 */
export function ResizablePanel({
	activeKey,
	direction,
	children,
	className,
}: {
	activeKey: string;
	direction: number;
	children: ReactNode;
	className?: string;
}) {
	const measureRef = useRef<HTMLDivElement>(null);
	const [height, setHeight] = useState<number | null>(null);
	const [prevKey, setPrevKey] = useState(activeKey);
	const [hasNavigated, setHasNavigated] = useState(false);

	if (activeKey !== prevKey) {
		setPrevKey(activeKey);
		setHasNavigated(true);
	}

	useLayoutEffect(() => {
		const el = measureRef.current;
		if (!el) return;
		const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
		observer.observe(el);
		setHeight(el.offsetHeight);
		return () => observer.disconnect();
	}, []);

	return (
		<div
			className={cn(
				"relative overflow-hidden transition-[height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
				className,
			)}
			style={height !== null ? { height } : undefined}
		>
			<div ref={measureRef}>
				<div
					key={activeKey}
					className={cn(
						"w-full",
						hasNavigated &&
							(direction >= 0
								? "animate-panel-in-right"
								: "animate-panel-in-left"),
					)}
				>
					{children}
				</div>
			</div>
		</div>
	);
}
