// From workers/jb-swap after bun run build, with playwright-core and its Chromium installed:
// node scripts/bench-ui.mjs [runs] [optional path to baseline JSON]
// The production HTML and chunks are served from disk. All network requests are intercepted.
// Set BENCH_BASE to a second built jb-swap directory to interleave baseline and candidate samples.
// Set DWELL=0 for an immediate click, KEYBOARD=1 for desktop pagination, PROFILE=1 for CDP samples.
// Open times mark the first animation frame containing the requested DOM. Visible times
// also require 90% of the sheet to have entered the viewport. Neither measures image decode.
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";

const count = Number(process.argv[2] || 7);
const reference = process.argv[3] && JSON.parse(readFileSync(process.argv[3]));
const keyboard = Boolean(process.env.KEYBOARD);
const fullScroll = Boolean(process.env.FULL_SCROLL);
const profile = Boolean(process.env.PROFILE);
const dwell = Number(process.env.DWELL ?? 600);
const origin = "http://127.0.0.1:33003";
const fixture = readFileSync("src/lib/relay/__fixtures__/quote-eth-usdc.json");
const volume = {
	bySymbol: {
		ETH: 500,
		USDC: 400,
		WETH: 300,
		USDT: 200,
		WBTC: 120,
		DAI: 90,
		OP: 80,
	},
	byChainId: { 8453: 500, 42161: 400, 1: 300 },
};
const builds = process.env.BENCH_BASE ? [process.env.BENCH_BASE, "."] : ["."];
const files = new Map();
const digest = (data) =>
	createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0, 16);
const browser = await chromium.launch({
	args: ["--disable-background-networking"],
});

async function flow(root, menu) {
	const page = await browser.newPage({
		viewport: keyboard
			? { width: 1280, height: 850 }
			: { width: 390, height: 844 },
		isMobile: !keyboard,
		hasTouch: !keyboard,
		serviceWorkers: "block",
		locale: "en-US",
	});
	const cdp = await page.context().newCDPSession(page);
	await cdp.send("Performance.enable");
	await cdp.send("Emulation.setCPUThrottlingRate", { rate: 3 });
	const stats = async () =>
		Object.fromEntries(
			(await cdp.send("Performance.getMetrics")).metrics.map((m) => [
				m.name,
				m.value,
			]),
		);
	const errors = [],
		net = [],
		quotes = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await page.route("**/*", async (route) => {
		const req = route.request(),
			url = new URL(req.url()),
			path = url.pathname;
		let ms = 80,
			body,
			contentType = "application/json",
			bytes = 0;
		if (
			url.origin === origin &&
			(path === "/" || path.startsWith("/_next/static/"))
		) {
			const file = join(
				root,
				".next",
				path === "/"
					? "server/app/index.html"
					: decodeURIComponent(path.slice(7)),
			);
			if (!files.has(file)) {
				const data = readFileSync(file);
				files.set(file, { data, size: gzipSync(data).length });
			}
			({ data: body, size: bytes } = files.get(file));
			contentType =
				path === "/"
					? "text/html; charset=utf-8"
					: path.endsWith(".js")
						? "application/javascript"
						: path.endsWith(".css")
							? "text/css"
							: "font/woff2";
			ms += bytes / 1250; // 80 ms latency + 10 Mbps transfer per asset
		} else if (path === "/api/volume") {
			ms = 180;
			body = JSON.stringify(volume);
		} else if (req.resourceType() === "image") {
			contentType = "image/svg+xml";
			body =
				'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="16"/></svg>';
		} else if (path.endsWith("/token/price")) {
			ms = 120;
			body = JSON.stringify({
				price:
					url.searchParams.get("address") === "0x" + "0".repeat(40) ? 1800 : 1,
			});
		} else if (path.includes("/quote")) {
			ms = 180;
			body = fixture;
			quotes.push(req.postDataJSON());
		} else {
			errors.push("unhandled " + path);
			return route.abort();
		}
		net.push({ path, ms: Math.round(ms), bytes, type: req.resourceType() });
		await sleep(ms);
		await route.fulfill({
			body,
			contentType,
			headers: {
				"access-control-allow-origin": "*",
				"cache-control": "public,max-age=60",
			},
		});
	});
	await page.addInitScript(() => {
		const original = document.addEventListener;
		document.addEventListener = function (type, ...rest) {
			if (type === "paste") window.readyAt = performance.now();
			return original.call(this, type, ...rest);
		};
		window.frameUntil = async (fn) => {
			const start = performance.now();
			do {
				await new Promise(requestAnimationFrame);
				if (fn()) return performance.now();
			} while (performance.now() - start < 4000);
			throw Error(
				"timeout " + fn + " " + document.body.innerText.slice(0, 500),
			);
		};
	});
	try {
		await page.goto(origin, { waitUntil: "domcontentloaded" });
		await page.waitForFunction(() => window.readyAt, undefined, {
			timeout: 4000,
		});
		await sleep(dwell);
		const pre = net.length;
		const before = await stats();
		if (profile) {
			await cdp.send("Profiler.enable");
			await cdp.send("Profiler.start");
		}
		if (keyboard) {
			await page.evaluate(() => {
				window.addEventListener(
					"keydown",
					(e) => {
						if (e.ctrlKey && e.key === "f") window.shortcut = performance.now();
					},
					true,
				);
				document.addEventListener("focusin", (e) => {
					if (e.target.placeholder === "Search name or paste address") {
						window.focused = performance.now();
					}
				});
			});
			await page.keyboard.press("Control+f");
			const input = page.getByPlaceholder("Search name or paste address");
			await page.getByText("Hot", { exact: true }).waitFor();
			await page.waitForFunction(() => window.focused, undefined, {
				timeout: 4000,
			});
			const focus = await page.evaluate(() => window.focused - window.shortcut);
			await sleep(520);
			const { times, selection } = await input.evaluate(async (field) => {
				const times = [],
					selection = [];
				for (let i = 0; i < 140; i++) {
					await new Promise(requestAnimationFrame);
					const event = new KeyboardEvent("keydown", {
						bubbles: true,
						cancelable: true,
						key: i < 70 ? "ArrowDown" : "ArrowUp",
					});
					const t = performance.now();
					field.dispatchEvent(event);
					await Promise.resolve();
					const active = document.querySelector('button[data-active="true"]');
					times.push(performance.now() - t);
					const rows = document.querySelectorAll("button[data-active]");
					if (active !== rows[i < 70 ? i + 1 : 139 - i])
						throw Error("Unexpected highlight at " + i);
					selection.push(active.textContent);
				}
				return { times, selection };
			});
			assert.deepEqual(errors, []);
			times.sort((a, b) => a - b);
			return {
				out: { selection: digest(selection) },
				metrics: { focus, arrow: times[70], arrowP95: times[133] },
			};
		}
		const result = await page.evaluate(async (menu) => {
			const q = (s) => document.querySelector(s);
			const read = () =>
				Array.from(
					document.querySelectorAll("button[data-active]"),
					(e) => e.textContent,
				);
			const at = performance.now();
			q(
				menu ? '[aria-label="Menu"]' : '[aria-label="Select From token"]',
			).click();
			const opened = await frameUntil(() =>
				menu
					? q('[role="dialog"]')?.textContent.includes("Language")
					: q("button[data-active]"),
			);
			const ranked = menu
				? opened
				: await (q('[role="dialog"]').textContent.includes("Hot")
						? Promise.resolve(opened)
						: frameUntil(() =>
								q('[role="dialog"]')?.textContent.includes("Hot"),
							));
			const snapshot = menu ? q('[role="dialog"]').textContent : read();
			return {
				at,
				opened,
				ranked,
				snapshot,
				ready: window.readyAt,
				fcp: performance.getEntriesByName("first-contentful-paint")[0]
					?.startTime,
			};
		}, menu);
		const after = await stats();
		if (profile) {
			const { profile: p } = await cdp.send("Profiler.stop");
			const hits = {};
			for (const { callFrame: f, hitCount: n } of p.nodes) {
				if (!n) continue;
				const k =
					(f.functionName || "<anonymous>") + " " + f.url.split("/").pop();
				hits[k] = (hits[k] || 0) + n;
			}
			console.error(
				"CPU",
				Object.entries(hits)
					.sort((a, b) => b[1] - a[1])
					.slice(0, 12),
				"network",
				net.slice(0, pre),
				net.slice(pre).filter((x) => x.type !== "image"),
			);
		}
		const visibleAt = await page.evaluate(() =>
			frameUntil(() => {
				const sheet = document.querySelector('[role="dialog"]');
				const bounds = sheet.getBoundingClientRect();
				return bounds.bottom <= window.innerHeight + bounds.height * 0.1;
			}),
		);
		const msTask = (after.TaskDuration - before.TaskDuration) * 1000;
		const out = { snapshot: digest(result.snapshot) };
		const metrics = menu
			? {
					menu: result.opened - result.at,
					menuTask: msTask,
					menuVisible: visibleAt - result.at,
				}
			: {
					fcp: result.fcp,
					hydrated: result.ready,
					firstRows: result.opened - result.at,
					ranked: result.ranked - result.at,
					pickerTask: msTask,
					rankedVisible: visibleAt - result.at,
					layout: 1000 * (after.LayoutDuration - before.LayoutDuration),
					nodes: after.Nodes - before.Nodes,
					preClickJS: net
						.slice(0, pre)
						.filter((r) => r.type === "script")
						.reduce((n, r) => n + r.bytes, 0),
					pickerJS: net
						.slice(pre)
						.filter((r) => r.type === "script")
						.reduce((n, r) => n + r.bytes, 0),
					openJS: net.slice(pre).filter((r) => r.type === "script").length,
				};
		if (!menu) {
			const flow = await page.evaluate(async (fullScroll) => {
				const q = (s) => document.querySelector(s);
				const rows = () =>
					Array.from(document.querySelectorAll("button[data-active]"));
				// Read the same number of results independent of the initial page size.
				// FULL_SCROLL also checks order and reachability through the last row.
				const readPage = async () => {
					const list = q(".scroll-fade");
					let size = rows().length;
					while (fullScroll || size < 60) {
						list.scrollTop = list.scrollHeight;
						await new Promise(requestAnimationFrame);
						await new Promise(requestAnimationFrame);
						const next = rows().length;
						if (next === size) break;
						size = next;
					}
					list.scrollTop = 0;
					await new Promise(requestAnimationFrame);
					return rows()
						.slice(0, fullScroll ? undefined : 60)
						.map((e) => e.textContent);
				};
				const pick = (name, chain) =>
					rows().find(
						(e) =>
							e.querySelector("p").textContent === name &&
							e.querySelectorAll("p")[1].textContent === chain,
					);
				const wait = (ms) => new Promise((r) => setTimeout(r, ms));
				const input = q('input[placeholder^="Search"]');
				const search = (term) => {
					Object.getOwnPropertyDescriptor(
						HTMLInputElement.prototype,
						"value",
					).set.call(input, term);
					input.dispatchEvent(new Event("input", { bubbles: true }));
				};
				await wait(520);
				const t = performance.now();
				search("usdc");
				const searched = await frameUntil(
					() =>
						!q('[role="dialog"]').textContent.includes("Hot") && rows().length,
				);
				const filtered = await readPage();
				const reset = performance.now();
				search("");
				const cleared = await frameUntil(() =>
					q('[role="dialog"]').textContent.includes("Hot"),
				);
				const unfiltered = await readPage();
				const selectedAt = performance.now();
				pick("Ether", "Base").click();
				await frameUntil(() => !q('[role="dialog"]'));
				const to = performance.now();
				q('[aria-label="Select To token"]').click();
				const toOpen = await frameUntil(() => q("button[data-active]"));
				await wait(520);
				[...document.querySelectorAll('[role="dialog"] button')]
					.find((b) => b.textContent === "Arbitrum")
					.click();
				await frameUntil(() => pick("USD Coin", "Arbitrum"));
				pick("USD Coin", "Arbitrum").click();
				await frameUntil(() => !q('[role="dialog"]'));
				await wait(180);
				const amount = performance.now();
				q('[aria-label="9"]').click();
				const digit = await frameUntil(() =>
					document.body.textContent.includes("Fee …"),
				);
				const fee = await frameUntil(() =>
					/Fee [^—…]/.test(document.body.textContent),
				);
				const output = document.querySelectorAll("section")[1].innerText;
				const values = Array.from(
					document.querySelectorAll('[role="textbox"]'),
					(node) =>
						node.querySelector("number-flow-react")?._data?.valueAsString ??
						node.textContent,
				);
				const slip = performance.now();
				[...document.querySelectorAll("button")]
					.find((b) => b.textContent.startsWith("Slippage "))
					.click();
				const panel = await frameUntil(() => q('input[placeholder="Custom"]'));
				return {
					unfiltered,
					filtered,
					output,
					values,
					preset: q('input[placeholder="Custom"]').value,
					metrics: {
						search: searched - t,
						clear: cleared - reset,
						scrollAndClear: selectedAt - reset,
						close: to - selectedAt,
						toOpen: toOpen - to,
						key: digit - amount,
						quote: fee - amount,
						slippage: panel - slip,
					},
				};
			}, fullScroll);
			assert.deepEqual(
				result.snapshot,
				flow.unfiltered.slice(0, result.snapshot.length),
			);
			assert.equal(
				flow.unfiltered.length,
				fullScroll
					? JSON.parse(readFileSync("src/data/relay-token-list.json")).tokens
							.length
					: 60,
			);
			out.snapshot = digest(flow.unfiltered);
			if (profile)
				console.error(
					flow.output,
					flow.values,
					quotes,
					net.filter((x) => x.type !== "image").slice(-14),
				);
			assert.equal(quotes.length, 1);
			assert.deepEqual(flow.values, ["$9", "$8.49"]);
			assert.equal(quotes[0].amount, "5000000000000000");
			assert.equal(flow.preset, "0.5");
			Object.assign(out, {
				search: digest(flow.filtered),
				quote: quotes[0],
				fee: flow.output.match(/Fee [^\n]+/)?.[0],
				preset: flow.preset,
			});
			Object.assign(metrics, flow.metrics, {
				volumeCalls: net.filter((r) => r.path === "/api/volume").length,
				images: net.filter((r) => r.type === "image").length,
			});
		}
		assert.deepEqual(errors, []);
		return { out, metrics };
	} catch (e) {
		console.error(errors, quotes, net.slice(-8));
		throw e;
	} finally {
		await page.close();
	}
}
function summarize(runs) {
	return Object.fromEntries(
		Object.keys(runs[0]).map((k) => {
			const v = runs.map((r) => r[k]).sort((a, b) => a - b);
			return [k, [v[0], v[Math.floor(v.length / 2)], v.at(-1)]];
		}),
	);
}

try {
	let output;
	const samples = new Map(builds.map((root) => [root, []]));
	for (let i = 0; i <= count; i++) {
		for (const root of i % 2 ? builds.toReversed() : builds) {
			const a = await flow(root, false);
			const b = keyboard ? null : await flow(root, true);
			const answers = b ? { ...a.out, menu: b.out.snapshot } : a.out;
			output ??= answers;
			assert.deepEqual(answers, reference?.output ?? output);
			const row = Object.fromEntries(
				Object.entries({ ...a.metrics, ...b?.metrics }).map(([k, v]) => [
					k,
					Math.round(v * 10) / 10,
				]),
			);
			console.error(i, root, row);
			if (i) samples.get(root).push(row);
		}
	}
	const report = (root) => ({
		summary: summarize(samples.get(root)),
		runs: samples.get(root),
	});
	const baseline = process.env.BENCH_BASE && report(process.env.BENCH_BASE);
	console.log(JSON.stringify({ output, ...report("."), baseline }, null, 2));
} finally {
	await browser.close();
}
