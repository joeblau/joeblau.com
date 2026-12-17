"use client";

import { ChevronLeft, Coins, DollarSign, X } from "lucide-react";
import { useState } from "react";
import { Drawer } from "vaul";

import { LanguagePanel, LanguageRow } from "@/components/language-drawer";
import { ResizablePanel } from "@/components/resizable-panel";
import {
	SegmentedControl,
	type SegmentOption,
} from "@/components/segmented-control";
import {
	FeeBreakdownPanel,
	FeeBreakdownRow,
	OrderPanel,
	OrderRow,
	type OrderType,
	SlippageControls,
	SlippageRow,
} from "@/components/settings-panels";
import { ThemeSegmentedControl } from "@/components/theme-segmented-control";
import { useLocale, useTranslations } from "@/i18n/locale-provider";
import type { Denomination } from "@/lib/denomination";
import type { NormalizedQuoteFees } from "@/lib/relay";

type View = "menu" | "language" | "order" | "slippage" | "fees";

const DENOMINATION_OPTIONS: SegmentOption<Denomination>[] = [
	{ value: "usd", label: "Dollars", icon: DollarSign },
	{ value: "units", label: "Units", icon: Coins },
];

export interface AppMenuSheetProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	denomination: Denomination;
	onDenominationChange: (value: Denomination) => void;
	orderType: OrderType;
	onOrderTypeChange: (value: OrderType) => void;
	slippage: number;
	onSlippageChange: (value: number) => void;
	fees: NormalizedQuoteFees | null;
	feeLoading?: boolean;
}

export function AppMenuSheet({
	open,
	onOpenChange,
	denomination,
	onDenominationChange,
	orderType,
	onOrderTypeChange,
	slippage,
	onSlippageChange,
	fees,
	feeLoading,
}: AppMenuSheetProps) {
	const t = useTranslations();
	const { locale, setLocale } = useLocale();
	const [view, setView] = useState<View>("menu");
	// +1 = forward push (slide in from the right), -1 = back pop.
	const [direction, setDirection] = useState(1);

	// Reset on open so the outgoing panel stays visible throughout its exit.
	const [prevOpen, setPrevOpen] = useState(open);
	if (prevOpen !== open) {
		setPrevOpen(open);
		if (open) {
			setDirection(1);
			setView("menu");
		}
	}

	const go = (next: View) => {
		const dir = next === "menu" ? -1 : 1;
		setDirection(dir);
		setView(next);
	};

	return (
		<Drawer.Root open={open} onOpenChange={onOpenChange}>
			<Drawer.Portal>
				<Drawer.Overlay className="fixed inset-0 z-50 bg-black/60" />
				<Drawer.Content
					aria-describedby={undefined}
					className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90dvh] max-w-md flex-col overflow-y-auto rounded-t-3xl bg-card outline-none"
				>
					<div className="mx-auto mt-3 h-1.5 w-12 shrink-0 rounded-full bg-foreground/20" />

					<div className="flex flex-col gap-4 px-3 pb-8 pt-4">
						<div className="flex items-center justify-between">
							<div className="flex items-center gap-1">
								{view !== "menu" && (
									<button
										type="button"
										aria-label={t("menu.backAriaLabel")}
										onClick={() => go("menu")}
										className="-ml-2 flex size-9 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
									>
										<ChevronLeft className="size-6" />
									</button>
								)}
								<Drawer.Title className="text-2xl font-bold text-foreground">
									{view === "language"
										? t("menu.titleLanguage")
										: view === "order"
											? t("menu.order")
											: view === "slippage"
												? t("slippage.title")
												: view === "fees"
													? t("menu.feeBreakdown")
													: t("menu.titleMenu")}
								</Drawer.Title>
							</div>
							<Drawer.Close className="flex size-9 cursor-pointer items-center justify-center rounded-full bg-foreground/10 text-muted-foreground transition-colors hover:bg-foreground/15">
								<X className="size-5" />
							</Drawer.Close>
						</div>

						<ResizablePanel activeKey={view} direction={direction}>
							{view === "language" ? (
								<LanguagePanel
									value={locale}
									onSelect={(code) => {
										setLocale(code);
										go("menu");
									}}
								/>
							) : view === "order" ? (
								<OrderPanel
									value={orderType}
									onSelect={(next) => {
										onOrderTypeChange(next);
										go("menu");
									}}
								/>
							) : view === "slippage" ? (
								<SlippageControls value={slippage} onChange={onSlippageChange} />
							) : view === "fees" ? (
								<FeeBreakdownPanel fees={fees} loading={feeLoading} />
							) : (
								<div className="flex flex-col gap-2">
									<LanguageRow
										value={locale}
										onOpen={() => go("language")}
									/>
									<ThemeSegmentedControl />
									<SegmentedControl
										options={DENOMINATION_OPTIONS.map((option) => ({
											...option,
											label:
												option.value === "usd"
													? t("menu.denominationDollars")
													: t("menu.denominationUnits"),
										}))}
										value={denomination}
										onChange={onDenominationChange}
										layoutId="denomination-segment-pill"
									/>
									<div className="flex flex-col gap-2">
										<h3 className="px-2 text-sm font-semibold text-muted-foreground">
											{t("menu.sectionTransaction")}
										</h3>
										<OrderRow
											value={orderType}
											onOpen={() => go("order")}
										/>
										<SlippageRow
											value={slippage}
											onOpen={() => go("slippage")}
										/>
										<FeeBreakdownRow
											total={fees?.totalUsd ?? null}
											loading={feeLoading}
											onOpen={() => go("fees")}
										/>
									</div>
								</div>
							)}
						</ResizablePanel>
					</div>
				</Drawer.Content>
			</Drawer.Portal>
		</Drawer.Root>
	);
}
