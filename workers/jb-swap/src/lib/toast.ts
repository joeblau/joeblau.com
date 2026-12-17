type ToastKind = "success" | "error";

interface QueuedToast {
	kind: ToastKind;
	message: string;
}

type SonnerModule = typeof import("sonner");

let requested = false;
let toasterMounted = false;
let sonnerModule: SonnerModule | null = null;
let sonnerPromise: Promise<SonnerModule> | null = null;
const pending: QueuedToast[] = [];
const listeners = new Set<() => void>();

function emit(): void {
	for (const listener of listeners) listener();
}

function flush(): void {
	if (!toasterMounted || !sonnerModule || pending.length === 0) return;
	const batch = pending.splice(0, pending.length);
	for (const item of batch) {
		sonnerModule.toast[item.kind](item.message);
	}
}

export function loadSonner(): Promise<SonnerModule> {
	if (!sonnerPromise) {
		sonnerPromise = import("sonner").then((mod) => {
			sonnerModule = mod;
			flush();
			return mod;
		});
	}
	return sonnerPromise;
}

function enqueue(kind: ToastKind, message: string): void {
	if (!requested) {
		requested = true;
		emit();
	}
	if (toasterMounted && sonnerModule) {
		sonnerModule.toast[kind](message);
		return;
	}
	pending.push({ kind, message });
	void loadSonner();
}

export function subscribeToastRequested(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function getToastRequestedSnapshot(): boolean {
	return requested;
}

export function getToastRequestedServerSnapshot(): boolean {
	return false;
}

/** Called by `Toaster` once `SonnerToaster` has mounted and subscribed. */
export function markToasterMounted(mounted: boolean): void {
	toasterMounted = mounted;
	if (mounted) flush();
}

export const toast = {
	success(message: string): void {
		enqueue("success", message);
	},
	error(message: string): void {
		enqueue("error", message);
	},
};
