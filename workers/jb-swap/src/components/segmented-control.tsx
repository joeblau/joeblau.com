"use client";

import type { ComponentType } from "react";

import { HapticButton } from "@/components/haptic-button";
import { cn } from "@/lib/utils";

/**
 * Generic icon + label segmented control. A single pill slides smoothly between
 * equal-width segments using pure CSS `transform` transitions (zero JS layout
 * measurement or animation library overhead). Mirrors the look of
 * ThemeSegmentedControl so menu rows stay visually consistent.
 */
export interface SegmentOption<T extends string> {
	value: T;
	label: string;
	icon: ComponentType<{ className?: string }>;
}

export function SegmentedControl<T extends string>({
	options,
	value,
	onChange,
	className,
}: {
	options: SegmentOption<T>[];
	value: T;
	onChange: (value: T) => void;
	/** Kept for API compatibility; pill transitions via CSS transform. */
	layoutId?: string;
	className?: string;
}) {
	const activeIndex = Math.max(
		0,
		options.findIndex((o) => o.value === value),
	);
	const count = Math.max(1, options.length);

	return (
		<div
			className={cn(
				"relative grid items-center rounded-full bg-foreground/[0.06] p-1",
				className,
			)}
			style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
		>
			<div aria-hidden className="pointer-events-none absolute inset-1">
				<span
					className="block h-full rounded-full bg-background shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
					style={{
						width: `${100 / count}%`,
						transform: `translateX(${activeIndex * 100}%)`,
					}}
				/>
			</div>
			{options.map(({ value: optionValue, label, icon: Icon }) => {
				const isActive = value === optionValue;
				return (
					<HapticButton
						key={optionValue}
						type="button"
						wrapperClassName="grid"
						onClick={() => onChange(optionValue)}
						aria-pressed={isActive}
						className={cn(
							"relative flex items-center justify-center gap-2 rounded-full px-3 py-2.5 text-sm font-medium transition-colors",
							isActive
								? "text-foreground"
								: "text-muted-foreground hover:text-foreground",
						)}
					>
						<span className="relative flex items-center gap-2">
							<Icon className="size-4" />
							{label}
						</span>
					</HapticButton>
				);
			})}
		</div>
	);
}
