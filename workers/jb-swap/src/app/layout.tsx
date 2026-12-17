import type { Metadata } from "next";
import "@bloxwap/font/css/sans-core";
import "@bloxwap/font/css/sans-sc";
import "@bloxwap/font/css/sans-kr";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/toaster";
import { WalletProvider } from "@/components/wallet-provider";
import { LocaleProvider } from "@/i18n/locale-provider";

export const metadata: Metadata = {
	title: "Swap — Joe Blau",
	description: "Swap",
	openGraph: {
		type: "website",
		locale: "en_US",
		url: "https://swap.joeblau.com",
		title: "Swap — Joe Blau",
		description: "Swap",
	},
};

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html lang="en" suppressHydrationWarning>
			<body className="font-sans antialiased">
				<ThemeProvider attribute="class" defaultTheme="system" enableSystem>
					<WalletProvider>
						<LocaleProvider>{children}</LocaleProvider>
					</WalletProvider>
					<Toaster />
				</ThemeProvider>
			</body>
		</html>
	);
}
