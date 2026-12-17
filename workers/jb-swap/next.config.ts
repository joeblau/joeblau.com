import type { NextConfig } from "next";

const SECURITY_HEADERS = [
	{ key: "X-Frame-Options", value: "DENY" },
	{ key: "X-Content-Type-Options", value: "nosniff" },
	{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
	{
		key: "Permissions-Policy",
		value: "camera=(self), microphone=(), geolocation=()",
	},
	{
		key: "Content-Security-Policy",
		value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
	},
];

const nextConfig: NextConfig = {
	poweredByHeader: false,
	experimental: {
		// Inline the global CSS directly into SSR HTML <style> tags in production,
		// eliminating the external render-blocking stylesheet round trip on 4G.
		inlineCss: true,
	},
	turbopack: {},
	async headers() {
		return [
			{
				source: "/(.*)",
				headers: SECURITY_HEADERS,
			},
		];
	},
};

export default nextConfig;

import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
initOpenNextCloudflareForDev();
