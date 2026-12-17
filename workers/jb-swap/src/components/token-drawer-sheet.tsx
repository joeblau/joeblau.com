"use client";

import Avatar from "boring-avatars";
import {
	Flame,
	FlaskConical,
	Lock,
	LogOut,
	Scan,
	Search,
	SlidersHorizontal,
	X,
} from "lucide-react";
import {
	Fragment,
	memo,
	useCallback,
	useEffect,
	useEffectEvent,
	useMemo,
	useRef,
	useState,
} from "react";
import { Drawer } from "vaul";

import { HapticButton } from "@/components/haptic-button";
import { QrScanner } from "@/components/qr-scanner";
import { TokenAmount } from "@/components/token-amount";
import { ConnectWalletControl } from "@/components/wallet-connect";
import { useTranslations } from "@/i18n/locale-provider";
import { extractEvmAddress, isValidSolanaAddress } from "@/lib/evm-address";
import { MAX_SLIPPAGE_FRACTION } from "@/lib/relay/constants";
import type { RelayChainOption } from "@/lib/relay/token-list";
import type { RelayVmType } from "@/lib/relay/types";
import { formatPlainDecimal, formatSignedUsd } from "@/lib/relay/units";
import {
	filterHeldTokens,
	filterRankedCatalog,
	getRelayRankedCatalog,
	normalizeSearchQuery,
} from "@/lib/token-catalog";
import { price, tokenKey, type TokenRow } from "@/lib/token-row";
import { useVolumeRanking } from "@/lib/use-volume-ranking";
import { cn } from "@/lib/utils";

export type TokenBoxVariant = "from" | "to";

const AVATAR_COLORS = ["#7dd3fc", "#3b82f6", "#2563eb", "#1e3a8a", "#0ea5e9"];

/** A whole viewport at the row's 60px minimum, leaving the header and
 * inter-row gaps as overscan. Keep at least one page on short screens. */
function rowsPerPage() {
	return typeof window === "undefined" ? 12 : Math.max(12, Math.ceil(window.innerHeight / 60));
}

/** Shorten a wallet address (EVM or Solana) to `1234…wxyz` for display. */
function truncateAddress(addr: string) {
	return addr.length <= 12 ? addr : `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

const chainIcon = (chainId: number) =>
	`https://assets.relay.link/icons/${chainId}/light.png`;

/** Format a slippage fraction as a percent string with trailing zeros trimmed. */
function formatPct(fraction: number) {
	const clamped = Math.max(0, Math.min(fraction, MAX_SLIPPAGE_FRACTION));
	return `${formatPlainDecimal(clamped * 100, 4, "round")}%`;
}

/**
 * Test amount: 1% of holdings, capped at ~$1 worth of the asset.
 * Always formatted as a plain non-scientific decimal string (never `"5e-7"`).
 */
function computeTest(token: TokenRow): string {
	const amount = Number.parseFloat(token.amount) || 0;
	const unitPrice = price(token);
	if (!(amount > 0) || !(unitPrice > 0)) return "0";
	const test = Math.min(0.01 * amount, 1 / unitPrice);
	return formatPlainDecimal(test, Math.min(8, token.decimals), "truncate");
}

function extractSolanaOrEvm(vmType?: RelayVmType) {
	if (vmType === "svm") {
		return (raw: string): string | null => {
			const trimmed =
				raw.trim().replace(/^solana:/i, "").split(/[?#]/)[0] ?? "";
			return isValidSolanaAddress(trimmed) ? trimmed : null;
		};
	}
	return extractEvmAddress;
}

function ChainBadge({
	chainId,
	className,
}: {
	chainId: number;
	className?: string;
}) {
	return (
		// eslint-disable-next-line @next/next/no-img-element
		<img
			src={chainIcon(chainId)}
			alt=""
			loading="lazy"
			decoding="async"
			referrerPolicy="no-referrer"
			className={cn(
				"size-4 rounded-full bg-card object-cover ring-2 ring-card",
				className,
			)}
		/>
	);
}

function TokenIcon({ token }: { token: TokenRow }) {
	return (
		<div className="relative size-11 shrink-0">
			{/* eslint-disable-next-line @next/next/no-img-element */}
			<img
				src={token.logo}
				alt={token.name}
				loading="lazy"
				decoding="async"
				referrerPolicy="no-referrer"
				className="size-11 rounded-full bg-background object-cover"
			/>
			<ChainBadge
				chainId={token.chainId}
				className="absolute bottom-0 right-0"
			/>
		</div>
	);
}

function AssetStack({
	token,
	seed,
}: {
	token: TokenRow;
	seed: string;
}) {
	return (
		<div className="relative h-14 w-7 shrink-0">
			<div className="absolute left-1/2 top-0 size-7 -translate-x-1/2 overflow-hidden rounded-full ring-2 ring-card">
				<Avatar size={28} name={seed} variant="marble" colors={AVATAR_COLORS} />
			</div>
			{/* eslint-disable-next-line @next/next/no-img-element */}
			<img
				src={chainIcon(token.chainId)}
				alt={token.chain}
				decoding="async"
				referrerPolicy="no-referrer"
				className="absolute left-1/2 top-3.5 size-7 -translate-x-1/2 rounded-full bg-card object-cover ring-2 ring-card"
			/>
			{/* eslint-disable-next-line @next/next/no-img-element */}
			<img
				src={token.logo}
				alt={token.name}
				decoding="async"
				referrerPolicy="no-referrer"
				className="absolute left-1/2 top-7 size-7 -translate-x-1/2 rounded-full bg-card object-cover ring-2 ring-card"
			/>
		</div>
	);
}

function ClickablePill({
	onClick,
	disabled,
	children,
}: {
	onClick: (e: React.MouseEvent) => void;
	disabled?: boolean;
	children: React.ReactNode;
}) {
	return (
		<HapticButton
			type="button"
			disabled={disabled}
			onClick={onClick}
			wrapperClassName="pointer-events-auto inline-grid"
			className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-foreground/[0.07] px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-foreground/[0.12] disabled:cursor-not-allowed disabled:opacity-50"
		>
			{children}
		</HapticButton>
	);
}

function SelectedMeta({
	variant,
	token,
	onSetAmount,
	onSetMax,
	slippage,
	fee,
	feeLoading,
	onOpenSlippage,
	disabled,
}: {
	variant: TokenBoxVariant;
	token: TokenRow;
	onSetAmount?: (amount: string) => void;
	onSetMax?: (token: TokenRow) => void;
	slippage?: number;
	fee?: number | null;
	feeLoading?: boolean;
	onOpenSlippage?: () => void;
	disabled?: boolean;
}) {
	const t = useTranslations();
	const feeAmount = feeLoading
		? "…"
		: fee != null
			? formatSignedUsd(fee)
			: "—";
	if (variant === "to") {
		return (
			<div className="flex flex-col items-end gap-2">
				<ClickablePill
					disabled={disabled}
					onClick={(e) => {
						e.stopPropagation();
						onOpenSlippage?.();
					}}
				>
					<SlidersHorizontal className="size-3.5" />
					{t("tokenDrawer.meta.slippage", {
						percent: formatPct(slippage ?? 0.005),
					})}
				</ClickablePill>
				<span className="text-sm text-muted-foreground">
					{t("tokenDrawer.meta.fee", { amount: feeAmount })}
				</span>
			</div>
		);
	}
	const amountNum = Number.parseFloat(token.amount);
	if (!(amountNum > 0)) return null;
	return (
		<div className="flex flex-col items-end gap-2">
			<div className="flex gap-2">
				<ClickablePill
					disabled={disabled}
					onClick={(e) => {
						e.stopPropagation();
						onSetAmount?.(computeTest(token));
					}}
				>
					<FlaskConical className="size-3.5" />
					{t("tokenDrawer.action.test")}
				</ClickablePill>
				<ClickablePill
					disabled={disabled}
					onClick={(e) => {
						e.stopPropagation();
						if (onSetMax) onSetMax(token);
						else onSetAmount?.(token.amount);
					}}
				>
					{t("tokenDrawer.action.max")}
				</ClickablePill>
			</div>
			<span className="text-sm text-muted-foreground">
				<TokenAmount value={token.amount} /> {token.symbol}
			</span>
		</div>
	);
}

export function SelectedHeader({
	variant,
	token,
	displayAddress,
	onSetAmount,
	onSetMax,
	slippage,
	fee,
	feeLoading,
	onOpenSlippage,
	disabled,
}: {
	variant: TokenBoxVariant;
	token: TokenRow;
	displayAddress?: string | null;
	onSetAmount?: (amount: string) => void;
	onSetMax?: (token: TokenRow) => void;
	slippage?: number;
	fee?: number | null;
	feeLoading?: boolean;
	onOpenSlippage?: () => void;
	disabled?: boolean;
}) {
	const t = useTranslations();
	const trimmedAddr = displayAddress?.trim() || null;
	return (
		<div className="flex items-start justify-between gap-3">
			<div className="flex items-center gap-3">
				<AssetStack token={token} seed={trimmedAddr ?? tokenKey(token)} />
				<div className="flex flex-col leading-none -space-y-0.5">
					<span className="text-sm text-muted-foreground">
						{trimmedAddr ? truncateAddress(trimmedAddr) : t("wallet.notConnected")}
					</span>
					<span className="text-sm text-muted-foreground">{token.chain}</span>
					<span className="text-base font-semibold text-foreground">
						{token.name}
					</span>
				</div>
			</div>
			<SelectedMeta
				variant={variant}
				token={token}
				onSetAmount={onSetAmount}
				onSetMax={onSetMax}
				slippage={slippage}
				fee={fee}
				feeLoading={feeLoading}
				onOpenSlippage={onOpenSlippage}
				disabled={disabled}
			/>
		</div>
	);
}

const ChainFilters = memo(function ChainFilters({
	chains,
	activeChainId,
	onSelect,
}: {
	chains: RelayChainOption[];
	activeChainId: number | null;
	onSelect: (chainId: number | null) => void;
}) {
	const t = useTranslations();
	return (
		<div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
			<button
				type="button"
				onClick={() => onSelect(null)}
				className={cn(
					"flex shrink-0 cursor-pointer items-center gap-2 rounded-full py-2 pl-2 pr-4 text-sm font-semibold transition-colors",
					activeChainId === null
						? "bg-foreground text-background"
						: "bg-foreground/[0.06] text-foreground hover:bg-foreground/10",
				)}
			>
				<span className="size-6 rounded-full border-2 border-current" />
				{t("tokenDrawer.filter.all")}
			</button>
			{chains.map((c) => (
				<button
					key={c.chainId}
					type="button"
					onClick={() => onSelect(c.chainId)}
					className={cn(
						"flex shrink-0 cursor-pointer items-center gap-2 rounded-full py-2 pl-2 pr-4 text-sm font-semibold transition-colors",
						activeChainId === c.chainId
							? "bg-foreground text-background"
							: "bg-foreground/[0.06] text-foreground hover:bg-foreground/10",
					)}
				>
					{/* eslint-disable-next-line @next/next/no-img-element */}
					<img
						src={c.icon}
						alt=""
						loading="lazy"
						decoding="async"
						referrerPolicy="no-referrer"
						className="size-6 rounded-full bg-background object-cover"
					/>
					{c.name}
				</button>
			))}
		</div>
	);
});

const TokenOption = memo(function TokenOption({
	token,
	active,
	isSelected,
	onSelect,
}: {
	token: TokenRow;
	active: boolean;
	isSelected: boolean;
	onSelect: (token: TokenRow) => void;
}) {
	const t = useTranslations();
	return (
		<HapticButton
			type="button"
			data-active={active}
			wrapperClassName="mb-2 block w-full"
			onClick={() => onSelect(token)}
			className={cn(
				"flex w-full cursor-pointer items-center gap-3 rounded-full py-2 pl-2 pr-4 text-left transition-colors",
				active
					? "bg-foreground/10"
					: "hover:bg-foreground/10",
				isSelected && "opacity-50",
			)}
		>
			<TokenIcon token={token} />
			<div className="min-w-0 flex-1">
				<p className="font-semibold text-foreground">
					{token.name}
				</p>
				<p className="text-sm text-muted-foreground">
					{token.chain}
					{isSelected ? t("tokenDrawer.row.selectedSuffix") : ""}
				</p>
			</div>
			{Number.parseFloat(token.amount) > 0 && (
				<div className="text-right">
					<p className="font-semibold text-foreground">
						<TokenAmount value={token.amount} />
					</p>
					<p className="text-sm text-muted-foreground">
						{token.usd}
					</p>
				</div>
			)}
		</HapticButton>
	);
});

export interface TokenDrawerSheetProps {
	variant: TokenBoxVariant;
	label: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	selected: TokenRow | null;
	onSelect?: (token: TokenRow) => void;
	connected?: boolean;
	hasEvmWallet?: boolean;
	heldTokens?: TokenRow[] | null;
	heldLoading?: boolean;
	walletAddress?: string | null;
	recipientAddress?: string;
	onRecipientAddressChange?: (addr: string) => void;
	recipientInvalid?: boolean;
	onConnect?: () => void;
	onDisconnect?: () => void;
	genAddress?: boolean;
	onToggleGenAddress?: () => void;
}

export function TokenDrawerSheet({
	variant,
	label,
	open,
	onOpenChange,
	selected,
	onSelect,
	connected,
	hasEvmWallet,
	heldTokens,
	heldLoading,
	walletAddress,
	recipientAddress,
	onRecipientAddressChange,
	recipientInvalid,
	onConnect,
	onDisconnect,
	genAddress,
	onToggleGenAddress,
}: TokenDrawerSheetProps) {
	const t = useTranslations();
	const { data: volumeData } = useVolumeRanking();
	const direction = variant === "from" ? "withdraw" : "deposit";

	const [activeIndex, setActiveIndex] = useState(0);
	const [visibleCount, setVisibleCount] = useState(rowsPerPage);
	const [query, setQuery] = useState("");
	const [activeChainId, setActiveChainId] = useState<number | null>(null);
	const [scanning, setScanning] = useState(false);

	// Reset ephemeral drawer UI state whenever `open` transitions.
	const [prevOpen, setPrevOpen] = useState(open);
	if (open !== prevOpen) {
		setPrevOpen(open);
		if (!open) {
			if (scanning) setScanning(false);
		} else {
			setActiveIndex(0);
			setVisibleCount(rowsPerPage());
		}
	}

	const searchRef = useRef<HTMLInputElement>(null);
	const listRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!open) return;
		const onResize = () => {
			const page = rowsPerPage();
			setVisibleCount((count) => Math.max(count, page));
		};
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, [open]);

	const isConnectedHeldView = variant === "from" && Boolean(connected);
	const isSolanaOnlyFrom = isConnectedHeldView && !hasEvmWallet;

	// The portal can mount after this component or stay mounted through a quick
	// reopen. Focus at either point, without bringing up a mobile keyboard.
	const attachSearch = useCallback(
		(input: HTMLInputElement | null) => {
			searchRef.current = input;
			if (!input || !open) return;
			if (window.matchMedia("(min-width: 768px) and (pointer: fine)").matches) {
				input.focus({ preventScroll: true });
			}
		},
		[open],
	);

	const catalog = useMemo(
		() => (open ? getRelayRankedCatalog(volumeData, direction) : null),
		[open, volumeData, direction],
	);

	// Pre-ranked catalog + bitmask fuzzy search + O(N) Top-6 Hot selection.
	const { hot, displayList } = useMemo(() => {
		if (!open) {
			return { hot: [] as TokenRow[], displayList: [] as TokenRow[] };
		}
		const normalizedQuery = normalizeSearchQuery(query);
		if (isConnectedHeldView) {
			return {
				hot: [] as TokenRow[],
				displayList: filterHeldTokens(
					heldTokens,
					activeChainId,
					normalizedQuery,
				),
			};
		}
		if (!catalog) {
			return { hot: [] as TokenRow[], displayList: [] as TokenRow[] };
		}
		return filterRankedCatalog(catalog, activeChainId, normalizedQuery);
	}, [open, isConnectedHeldView, heldTokens, query, activeChainId, catalog]);

	const sortedChains = useMemo(() => {
		if (!open || !catalog) return [];
		return isConnectedHeldView
			? catalog.sortedBalanceChains
			: catalog.sortedAllChains;
	}, [open, catalog, isConnectedHeldView]);

	const clampedActiveIndex =
		displayList.length === 0
			? 0
			: Math.min(activeIndex, displayList.length - 1);

	// Always mount the highlighted row, even for batched key repeats.
	const rowCount = Math.max(visibleCount, clampedActiveIndex + 1);
	const visibleRows = useMemo(
		() => displayList.slice(0, rowCount),
		[displayList, rowCount],
	);

	const showMore = () => {
		if (rowCount >= displayList.length) return;
		// Grow in larger batches during a long scroll so traversing hundreds
		// of results doesn't force a full list reconciliation every few rows.
		const step = Math.min(80, rowCount * 2);
		setVisibleCount(Math.min(displayList.length, rowCount + step));
	};

	const selectedKey = selected !== null ? tokenKey(selected) : null;

	const resetList = useCallback(() => {
		listRef.current?.scrollTo({ top: 0 });
		setActiveIndex(0);
		setVisibleCount(rowsPerPage());
	}, []);

	const selectChain = useCallback(
		(chainId: number | null) => {
			setActiveChainId(chainId);
			resetList();
		},
		[resetList],
	);

	const selectToken = useCallback(
		(tok: TokenRow) => {
			onOpenChange(false);
			setQuery("");
			onSelect?.(tok);
		},
		[onOpenChange, onSelect],
	);

	// Keyboard navigation while open: never hijack Enter inside the "To" address
	// input, inside buttons (chain chips / cancel / close), or while Privy's modal is open.
	const onListKey = useEffectEvent((e: KeyboardEvent) => {
		if (document.getElementById("privy-dialog")) return;
		const target = e.target as HTMLElement | null;
		const inNonSearchInput =
			target != null &&
			target !== searchRef.current &&
			(target.tagName === "INPUT" ||
				target.tagName === "TEXTAREA" ||
				target.isContentEditable);
		if (inNonSearchInput) return;

		if (e.key === "ArrowDown") {
			e.preventDefault();
			if (clampedActiveIndex + 1 >= rowCount - 5) showMore();
			setActiveIndex((i) => Math.max(0, Math.min(i + 1, displayList.length - 1)));
		} else if (e.key === "ArrowUp") {
			e.preventDefault();
			setActiveIndex((i) =>
				Math.max(0, Math.min(i, displayList.length - 1) - 1),
			);
		} else if (e.key === "Enter") {
			if (target && target.tagName === "BUTTON") return;
			const item = displayList[clampedActiveIndex];
			if (item) {
				e.preventDefault();
				selectToken(item);
			}
		}
	});

	useEffect(() => {
		if (!open) return;
		window.addEventListener("keydown", onListKey);
		return () => window.removeEventListener("keydown", onListKey);
	}, [open]);

	useEffect(() => {
		if (!open) return;
		listRef.current
			?.querySelector('[data-active="true"]')
			?.scrollIntoView({ block: "nearest" });
	}, [clampedActiveIndex, open]);

	const handleListScroll = () => {
		const el = listRef.current;
		if (el && el.scrollTop + el.clientHeight >= el.scrollHeight - 240) {
			showMore();
		}
	};

	return (
		<Drawer.Root open={open} onOpenChange={onOpenChange}>
			<Drawer.Portal>
				<Drawer.Overlay className="fixed inset-0 z-50 bg-black/60" />
				<Drawer.Content
					aria-describedby={undefined}
					className={cn(
						"fixed inset-x-0 bottom-0 z-50 mx-auto flex h-[88dvh] max-h-[88dvh] max-w-md flex-col rounded-t-3xl bg-card outline-none",
						scanning && "overflow-y-auto",
					)}
				>
					<div className="mx-auto mt-3 h-1.5 w-12 shrink-0 rounded-full bg-foreground/20" />

					<div className="flex shrink-0 flex-col gap-4 px-3 pt-4">
						<div className="flex items-center justify-between">
							<Drawer.Title className="text-2xl font-bold text-foreground">
								{label}
							</Drawer.Title>
							<Drawer.Close className="flex size-9 cursor-pointer items-center justify-center rounded-full bg-foreground/10 text-muted-foreground transition-colors hover:bg-foreground/15">
								<X className="size-5" />
							</Drawer.Close>
						</div>

						{variant === "from" ? (
							connected ? (
								<div className="flex items-stretch gap-3">
									<div className="flex flex-1 items-center gap-3 rounded-2xl bg-foreground/[0.06] px-4 py-3.5">
										<div className="size-7 shrink-0 overflow-hidden rounded-full">
											<Avatar
												size={28}
												name={walletAddress ?? "wallet"}
												variant="marble"
												colors={AVATAR_COLORS}
											/>
										</div>
										<span className="flex-1 text-lg font-semibold text-foreground">
											{walletAddress
												? truncateAddress(walletAddress)
												: t("wallet.notConnected")}
										</span>
										<Lock className="size-4 shrink-0 text-muted-foreground" />
									</div>
									<button
										type="button"
										onClick={() => onDisconnect?.()}
										aria-label={t("wallet.logOut")}
										className="flex shrink-0 items-center justify-center rounded-2xl bg-foreground/[0.06] px-5 text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground active:scale-95"
									>
										<LogOut className="size-5" />
									</button>
								</div>
							) : (
								<ConnectWalletControl
									onConnect={() => {
										// Close the modal Vaul drawer before opening Privy's
										// HeadlessUI dialog so the two modals never fight over
										// body pointer-events, FocusScope, or Escape/Enter keys.
										onOpenChange(false);
										onConnect?.();
									}}
									genAddress={genAddress ?? false}
									onToggleGenAddress={() => onToggleGenAddress?.()}
								/>
							)
						) : scanning ? (
							<div
								key="scanner"
								className="animate-fade-in flex flex-col gap-3 overflow-hidden"
							>
								<QrScanner
									extract={extractSolanaOrEvm(selected?.vmType)}
									onScan={(addr) => {
										onRecipientAddressChange?.(addr);
										setScanning(false);
									}}
								/>
								<HapticButton
									type="button"
									onClick={() => setScanning(false)}
									wrapperClassName="block w-full"
									className="h-12 w-full rounded-2xl bg-foreground/[0.06] text-base font-semibold text-foreground transition-colors hover:bg-foreground/10"
								>
									{t("tokenDrawer.action.cancel")}
								</HapticButton>
							</div>
						) : (
							<div key="input" className="flex flex-col gap-1.5">
								<div className="flex gap-2">
									<input
										type="text"
										value={recipientAddress ?? ""}
										onChange={(e) =>
											onRecipientAddressChange?.(e.target.value)
										}
										placeholder={
											walletAddress
												? truncateAddress(walletAddress)
												: t("tokenDrawer.input.addressPlaceholder")
										}
										maxLength={128}
										autoComplete="off"
										autoCorrect="off"
										spellCheck={false}
										className={cn(
											"h-[3.25rem] min-w-0 flex-1 rounded-2xl bg-foreground/[0.06] px-4 text-base text-foreground placeholder:text-muted-foreground focus:outline-none",
											recipientInvalid && "ring-1 ring-destructive",
										)}
									/>
									<HapticButton
										type="button"
										onClick={() => setScanning(true)}
										aria-label={t("tokenDrawer.action.scanQrAriaLabel")}
										wrapperClassName="grid size-[3.25rem] shrink-0"
										className="flex size-full items-center justify-center rounded-2xl bg-foreground/[0.06] text-muted-foreground transition-colors hover:bg-foreground/10"
									>
										<Scan className="size-5" />
									</HapticButton>
								</div>
								{recipientInvalid && (
									<p className="px-2 text-xs text-destructive">
										{t("tokenDrawer.invalidRecipient")}
									</p>
								)}
							</div>
						)}

						<div className="flex items-center gap-3 rounded-2xl bg-foreground/[0.06] px-4 py-3">
							<Search className="size-5 shrink-0 text-muted-foreground" />
							<input
								ref={attachSearch}
								type="text"
								value={query}
								maxLength={128}
								onChange={(e) => {
									setQuery(e.target.value);
									resetList();
								}}
								placeholder={t("tokenDrawer.input.searchPlaceholder")}
								className="flex-1 bg-transparent text-base text-foreground placeholder:text-muted-foreground focus:outline-none"
							/>
						</div>

						{sortedChains.length > 0 && (
							<ChainFilters
								chains={sortedChains}
								activeChainId={activeChainId}
								onSelect={selectChain}
							/>
						)}
					</div>

					<div
						ref={listRef}
						onScroll={handleListScroll}
						className="scroll-fade scrollbar-subtle mt-2 min-h-0 flex-1 overflow-y-auto px-3 pb-8"
					>
						{displayList.length === 0 && (
							<p className="py-8 text-center text-sm text-muted-foreground">
								{isSolanaOnlyFrom
									? t("wallet.solanaUnsupportedFrom")
									: isConnectedHeldView && heldLoading
										? t("wallet.loadingTokens")
										: t("tokenDrawer.empty.noTokensFound")}
							</p>
						)}
						{visibleRows.map((token, i) => {
							const key = tokenKey(token);
							const isSelected = selectedKey !== null && selectedKey === key;
							return (
								<Fragment key={key}>
									{hot.length > 0 && i === 0 && (
										<div className="flex items-center gap-1.5 px-2 pb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
											<Flame className="size-3.5" />
											{t("tokenDrawer.section.hot")}
										</div>
									)}
									{hot.length > 0 && i === hot.length && (
										<div className="px-2 pb-1.5 pt-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
											{t("tokenDrawer.section.all")}
										</div>
									)}
									<TokenOption
										token={token}
										active={i === clampedActiveIndex}
										isSelected={isSelected}
										onSelect={selectToken}
									/>
								</Fragment>
							);
						})}
					</div>
				</Drawer.Content>
			</Drawer.Portal>
		</Drawer.Root>
	);
}
