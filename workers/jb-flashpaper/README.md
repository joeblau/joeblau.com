# jb-flashpaper

Static landing page for the Flashpaper iPhone app. Vite builds the home page,
`/privacy` and `/terms` for the Cloudflare Worker at `flashpaper.joeblau.com`.

Install dependencies with `bun install` at the repository root. From this directory,
run `bun run dev` for [local development](http://localhost:33007), `bun run lint`
for ESLint, `bun run build` for type checking and a production build, or
`bun run preview` to test that build in Wrangler.

## TestFlight

The download button in `index.html` links directly to the public Flashpaper
invitation. Update its `href` if the invitation changes in App Store Connect.

## Media

The app's `Flashpaper.icon` supplies the icon, scorched edge and flame textures.
The sheet comes from `FlashpaperSheet.imageset/Charcoal.jpg`. The portrait and
landscape backgrounds are still frames of the Three.js scene with the page
content hidden. They also serve visitors who disable JavaScript, WebGL or motion.

The seven camera previews in `public/scenes` combine iOS Simulator captures
with a sample grid of two friends and six groups. The app's `CameraOverlayView`
renders its 80-point gradient behind the controls in each capture. The scenes
shuffle on each visit.
Tap the phone to see the current scene full screen. Tap again or press Escape
to return to the page.
The motion control pauses both the camera rotation and the embers. The kindling
loop starts by default. If the browser blocks autoplay, the page retries on
the first click, tap or keypress unless the visitor has muted it. See
`public/licenses.txt` for the media sources.

The 1200 × 630 Open Graph assets are `public/og.jpg` and `public/og.mp4`.
Both show the phone upright. The eight-second video features four camera
views and the kindling audio.

## Before publishing

The legal pages are drafts based on the app's current behavior. Confirm the
contact address, provider details and data practices before publishing.
