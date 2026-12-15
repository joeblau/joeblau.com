import assert from "node:assert/strict";

// Check dist in CI, or pass a Wrangler/production origin to test crawler responses.
const origin = process.argv[2];
const production = "https://blaulux.joeblau.com";
async function read(path) {
  if (!origin) {
    return new Response(Bun.file("dist" + path + (path.endsWith("/") ? "index.html" : "")));
  }
  const res = await fetch(new URL(path, origin), { headers: { "User-Agent": "Twitterbot/1.0" } });
  assert.equal(res.status, 200, path);
  return res;
}

const tags = new Map();
const home = await read("/");
await new HTMLRewriter().on("head meta", {
  element(el) {
    const key = el.getAttribute("name") || el.getAttribute("property");
    if (!key?.match(/^(twitter|og):/)) return;
    assert(!tags.has(key), "Duplicate " + key);
    tags.set(key, el.getAttribute("content"));
  },
}).transform(home).text();

assert.equal(tags.get("twitter:card"), "player");
assert.equal(tags.get("twitter:player"), production + "/player/");
assert.equal(tags.get("twitter:player:width"), "480");
assert.equal(tags.get("twitter:player:height"), "480");
assert(!tags.has("twitter:player:stream"));
assert(tags.get("twitter:site")?.startsWith("@"));
for (const [prefix, width, height] of [["og", 1200, 630], ["twitter", 960, 960]]) {
  for (const field of ["title", "description", "image", "image:alt"]) {
    assert(tags.get(prefix + ":" + field), field);
  }
  const url = new URL(tags.get(prefix + ":image"));
  assert.equal(url.origin, production);
  const image = await read(url.pathname);
  assert.equal(image.headers.get("content-type")?.split(";")[0], "image/png");
  const data = new DataView(await image.arrayBuffer());
  assert.equal(data.getUint32(16), width);
  assert.equal(data.getUint32(20), height);
}

const player = await read(origin ? "/player/?autoplay=1&auto_play=true" : "/player/");
assert.match(await player.text(), /<input id="sample"/);
if (origin) {
  assert(!player.headers.has("x-frame-options"));
  const policy = player.headers.get("content-security-policy");
  assert.match(policy, /frame-ancestors 'self' https:\/\/x\.com https:\/\/\*\.x\.com https:\/\/twitter\.com https:\/\/\*\.twitter\.com/);
}
console.log("Verified Open Graph and X Player Card assets on " + (origin || "disk"));
