import { SwapCard } from "@/components/swap-card";
import { SwapWatermark } from "@/components/swap-watermark";

export default function Home() {
	return (
		<main className="isolate flex min-h-screen flex-col items-center justify-center p-3">
			<SwapWatermark />
			<SwapCard />
		</main>
	);
}
