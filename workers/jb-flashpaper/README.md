# jb-flashpaper

Static landing page for Flashpaper on iPhone and Android. Vite builds the home page,
`/privacy` and `/terms` for the Cloudflare Worker at `flashpaper.joeblau.com`.

Install dependencies with `bun install` at the repository root. From this directory,
run `bun run dev` for [local development](http://localhost:33007), `bun run lint`
for ESLint, `bun run build` for type checking and a production build, or
`bun run preview` to test that build in Wrangler.

## Beta downloads

The TestFlight button in `index.html` links to the public iPhone invitation.
OpenTest links to Google Play's testing opt-in page for the Android release
package `com.joeblau.flashpaper`.

## Media

The app's `Flashpaper.icon` supplies the icon, scorched edge and flame textures.
The sheet comes from `FlashpaperSheet.imageset/Charcoal.jpg`. The portrait and
landscape backgrounds are still frames of the Three.js scene with the page
content hidden. They also serve visitors who disable JavaScript, WebGL or motion.

The seven 660 × 1435 camera previews in `public/scenes` are iOS Simulator
captures with a sample grid of two friends and six groups. The app's
`CameraOverlayView` renders both columns of glass buttons over each photo.
From top to bottom, the left column shows activity, weather and location.
The right column shows the edit lock, text, Music Sync and drawing tools.

The scenes shuffle on each visit.
Tap the phone to see the current scene full screen. Tap again or press Escape
to return to the page.
The motion control pauses both the camera rotation and the embers. The page
tries to play the kindling loop on load. If the browser blocks autoplay, the
page retries on the first click, tap or keypress. The speaker shows muted
until playback starts and whenever the browser suspends audio. See
`public/licenses.txt` for the media sources.

The 1200 × 630 Open Graph assets are `public/og.jpg` and `public/og.mp4`.
Both show the phone upright. The still shows the Golden Gate Bridge. The
eight-second video starts with the same scene, then cycles through Mount
Fuji, the northern lights and Manhattan with the kindling audio. When the
camera UI changes, refresh both files along with the seven previews and
increment `?v=` on the Open Graph and Twitter media URLs in `index.html`.

Only the video needs special routing. The Worker
serves byte ranges so Apple can check the first two bytes before downloading
the preview. With Wrangler running, check for HTTP 206 and a two-byte body
using `curl -sS -D - -o /dev/null -r 0-1 http://localhost:33007/og.mp4`.

## Privacy and account requests

The [privacy policy](https://flashpaper.joeblau.com/privacy) and
[terms](https://flashpaper.joeblau.com/terms) cover Android, iPhone and the site.
Use [the account deletion section](https://flashpaper.joeblau.com/privacy#delete-account)
for the Google Play web deletion link. It lets people email `im@joeblau.com`
without signing in or reinstalling Flashpaper.
