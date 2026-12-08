<img src="assets/icon.svg" width="64" height="64" alt="">

# Portfolio/About Me!

A Vista-style logon screen that opens onto a Frutiger Aero desktop: glass windows, a Start orb, a centred desktop hub (profile pill over a row of glossy link orbs; Recycle Bin, Notes and Photos in the top-left corner), a glass Media Player control pill with the current song shown above it, a user folder in Explorer, Notepad, Photo Gallery and Command Prompt.

- **Startup:** a silent progress bar, then the mouse pointer (briefly with its "working in background" ring), then a small black-screen glass orb with blooming light rays, synced to `assets/audio/startup.mp3`, fades into the logon. It runs unattended: if the browser blocks autoplay with sound, the same sequence plays silently. Sign-in is theatrical — the password box is decorative; the arrow or Enter logs on.
- **Music:** the playlist in `config.js` (`music.tracks`, files in `assets/music/`) starts by itself on reaching the desktop. Browsers only allow sound after a click or key, so after a straight-to-desktop reload it starts on the first click instead. With no tracks listed, three original generated ambient tracks are used.
- **Wallpapers:** animated video backgrounds that shuffle: each visit starts on a random one, then the next crossfades in (a seamless loop gets about a minute, a clip plays once through), never the same one twice in a row. Listed in `script.js` (`WALLPAPERS`, where `phoneX` anchors a clip on phone screens and `phone` marks one with its own upright-phone cut), files in `assets/backgrounds/desktop-<id>-*.mp4` plus a poster frame. Each screen gets the copy it can show: 4K on 4K screens, then 1440p, 1080p, or 720p (small screens and data-saver mode; phones stop at 1080p). Credits:
  - "[ISLAND: 2006 Aero Ambience | Wii Menu Beach Channel](https://www.youtube.com/watch?v=TdMuoDG46KU)" by Focusyn Audio — `desktop-island-*`, the 53:24–54:24 section, video only, its end crossfaded into its start to loop; `desktop-island-phone-*` is its cut for upright phones (the beach, with clouds matted from the clip's own sky stacked above it).
  - "Frutiger Aero Landscape 2009" by whitekraw (from Wallpaper Engine) — `desktop-landscape-*`, the untouched 4K original and smaller copies.
  - "[Lucid Skies | Frutiger Aero Ambience](https://www.youtube.com/watch?v=I5NTleOZVg8)" by [Dreamfibre](https://www.youtube.com/@dreamfibre) — `desktop-lounge-*`, the 0:55–1:53 section, video only.
  - "[Tomorrow Awaits | Frutiger Aero Ambience](https://www.youtube.com/watch?v=CIP0YnjSeHg)" by [Dreamfibre](https://www.youtube.com/@dreamfibre) — `desktop-tomorrow-*`, the 53:50–54:49 section, video only.
- **Link orbs:** `assets/icons/orb-*.png`, made with the [Frutiger Aero icon generator](https://www.imageonlinetools.com/frutiger-aero-icon-generator) ("Glass rim" preset, logo 56%, gloss 42% tall at 88%, gradient centre Y 86% / radius 95%); the Twitter bird is Simple Icons' classic logo fed in as a custom SVG in #1da1f2. The brand logos are their owners' trademarks, used here only to link to the profiles.
- **Font:** the now-playing text uses Typo Round (free demo by StudioTypo, `assets/fonts/`); a commercial licence is needed for commercial use.
- **Make it yours:** edit [`config.js`](config.js) — name, avatar, links, an optional Notepad note, extra music, photos. Anything left empty is simply left out.
- **Avatar / screenshots / photos / music:** drop files in `assets/` and point to them from `config.js`.
- **Run locally:** open `index.html` in a browser. No build step.
- **Direct links:** `#documents`, `#links`, `#notepad`, `#photos`, `#wmp`, `#cmd` (or several, e.g. `#links,wmp`) open those windows after logon. Older `#about`, `#projects`, `#music`, `#contact` and `#terminal` links still work.
- **Notepad** keeps what a visitor types in their own browser only (localStorage); nothing is sent anywhere.
- **Visitors can:** pop bubbles, right-click the desktop, change the window color in Personalize, search from the Start menu, and play music from Media Player.
- **Cursors:** the Wii cursor set by Cursor Mania (free for personal non-commercial use), with the Vista I-beam for text (see [`assets/cursors/CREDITS.txt`](assets/cursors/CREDITS.txt)), applied in CSS with each cursor's own hotspot and a standard-cursor fallback; the busy ones are animated frame by frame.
- **Deploy:** any static host works (GitHub Pages, Netlify, Vercel, Cloudflare Pages). Point your custom domain at it. After changing `styles.css`, `script.js` or `config.js`, bump the `?v=` on their links in `index.html` so visitors' browsers fetch the new copies.

Created in [T3 Code](https://t3.codes).
