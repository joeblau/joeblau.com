# Blaulux

Blaulux Regular is a geometric display face by Joe Blau. This workspace contains
the original drawing, font build, editable specimen and glyph browser for
[blaulux.joeblau.com](https://blaulux.joeblau.com).

## Run the site

Run `bun install` at the repository root, then run `bun run dev` here to open
the specimen at [localhost:33008](http://localhost:33008). Click **Edit text**
to replace the sample. Choose a glyph to see its Unicode value, copy it or
browse the group with the arrow keys.

Run `bun run lint` and `bun run build` to check the TypeScript and produce
`dist/`. Use `bun run preview` to build and serve it through Wrangler on the
same port. The committed font files let Vite build without Python.

## Edit the font

`font/ProCamera-Regular.ttf` is an unchanged copy of the hand-drawn source.
The original uses 1,000 units per em. `font/outlines.py` aligns the drawing to
a 700-unit cap height, 500-unit x-height and 200-unit descenders. Repeated
stems are 88 units wide with 44-unit round ends. The same module draws the
additional letters, accents and symbols.

`font/build.py` handles spacing, composites, metadata and OpenType features.
It generates kerning, combining mark positioning and optional tabular figures
(`font-variant-numeric: tabular-nums`). The repertoire includes printable
ASCII, Latin-1, Latin Extended-A, Windows-1252 and the public printable
characters in Mac Roman.

With `uv` installed, run the following from this directory.

```sh
bun run font
bun run check:font
```

The first command rebuilds the TTF and WOFF2 in `public/fonts/` and the
visible character inventory in `src/characters.json`. The second compares the
two fonts, checks contours, metrics and coverage, and shapes every ordered
pair of visible characters to catch collisions at default spacing. Keep the
generated files alongside changes to the drawings.

## Social previews

Share the homepage at `https://blaulux.joeblau.com/`. It contains the card
tags in its HTML. The Open Graph image is `public/og.png` (1200 × 630).
The X Player Card has a separate thumbnail at `public/player.png` (960 × 960)
and requests a 480 × 480 frame at `/player/`. X controls whether it displays
the interactive card. The full editor also works in a standalone browser.

Vite inserts `src/specimen.html` into both pages. They share the editor in
`src/specimen.ts`. Only the player page permits framing by X and Twitter
origins through `public/_headers`. The sample text stays in the input.

To refresh the images after a font or design change, start `bun run dev` and
run `bun run cards` in a second terminal. The capture script uses uv and
Playwright. Install the matching browser with
`uvx --from playwright==1.66.0 playwright install chromium` or set
`CHROMIUM_PATH` to an existing Chromium executable.

After `bun run build`, run `bun run check:cards` to check the static HTML
and both image dimensions. With Wrangler running, use
`bun run check:cards http://localhost:33008` to check the crawler response
and frame policy. After deployment, repeat with
`bun run check:cards https://blaulux.joeblau.com` to test the public edge.

## Cloudflare

`wrangler.jsonc` configures a static assets Worker called `jb-blaulux` with
the custom domain `blaulux.joeblau.com`. The Worker serves `dist/`, including
the downloadable desktop and web fonts. The source TTF stays outside it.

`.github/workflows/blaulux.yml` at the repository root checks changes on pull
requests and deploys on pushes to `main` using the repository's Cloudflare
credentials. For a local packaging check, run `bun run cf-build` followed by
`bun run wrangler deploy --dry-run`.
