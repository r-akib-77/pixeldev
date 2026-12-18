# AGENT.md — PixelDev repository guide

A living pixel-art developer portfolio. A walkable 960×608 canvas world where
portfolio sections (About, Skills, Projects, Achievements, Blog, Resume,
Contact) open as panels from in-world hotspots.

**There is no framework, no build step, no dependencies, no package manager.**
Everything is plain HTML + CSS + classic ES6 JavaScript, drawn procedurally
with Canvas 2D. Do not introduce build tooling unless explicitly asked.

---

## 1. Running the site

| Task | Command |
| --- | --- |
| Dev / preview | `python -m http.server 8000` or `npx serve .` → open `http://localhost:8000/` |
| Quick look | Double-click `index.html` (works over `file://` except the resume check) |
| Build | **None** — static files, deploy as-is |
| Lint | **None configured** |
| Tests | **None configured** — deep links below serve as manual/screenshot checks |

- Deep links for testing specific views: `?panel=skills`, `?modal=map`, `?modal=help`.
- The optional resume check does a `fetch HEAD` on `assets/resume.pdf`, which
  only works over HTTP — use the local server when touching the Resume panel.
- Deploy targets are static hosts (Cloudflare Pages / GitHub Pages), no config.

## 2. Structure & entry points

```
index.html            App skeleton: DOM (#app, HUD, controls, #panels, modals)
                      + the entire SVG icon library (inline <symbol id="i-*">)
styles/main.css       ★ Design tokens (:root), HUD, buttons, panel/modal atoms
styles/game.css       Canvas layers, boot overlay, world-anchored prompts
styles/desktop.css    ≥901px layout (fit-camera, bottom navbar)
styles/mobile.css     ≤900px / coarse-pointer (d-pad, sheets, ☰ menu, safe areas)
styles/animations.css Keyframes only (pop, fade, sheet-up, glows…)
scripts/data.js       ★ ALL portfolio content (single source of truth)
scripts/art.js        Palette P, drawing primitives, sprites, thumbnails
scripts/world.js      World painting + SOLIDS / HOTSPOTS / WARP / GLOWS
scripts/audio.js      SND — WebAudio-synthesized sounds (off by default)
scripts/game.js       GAME — loop, input, camera, collisions, ambient FX
scripts/ui.js         UI — HUD, hotspots, navbar, panels (RENDER), modals, toasts
scripts/main.js       Boot sequence: GAME.init → UI.init → deep links → resume check
```

Script tags in `index.html` are classic scripts exposing **globals**:
`DATA`, `ART`, `WORLD`, `SND`, `GAME`, `UI`. **Load order matters**
(data → art → world → audio → game → ui → main) — keep it intact.

There is no router, no store, no API layer. State lives in:

- `DATA` (content, `scripts/data.js`)
- module-level variables inside `UI` (current panel, opened sections)
- `localStorage`: `pixeldev.visits`, `pixeldev.ach.<id>`, sound preference,
  `pixeldev.tutorial`

Layout mode is `body.touch`, toggled by `main.js` at ≤900px width or coarse
pointer; CSS and `game.js` (`isTouch()`) both branch on it.

## 3. UI system

- **Styling**: hand-written vanilla CSS. All colors/fonts/radii/shadows are
  CSS custom properties in `styles/main.css` `:root` (`--bg`, `--panel`,
  `--ink`, `--cyan`, `--gold`, `--font-ui`, `--font-mono`, `--r-*`,
  `--shadow-pop`, `--glow-*`). Change the theme there, not per-rule.
  Layout splits: shared atoms in `main.css`, desktop in `desktop.css`,
  mobile in `mobile.css`, motion in `animations.css`.
- **No component library.** Reusable atoms: `.ctl-btn`, `.nav-btn`,
  `.panel`, `.modal`, `#toast`, `#tip`, `.ic` (icon sizing).
- **Icons**: inline SVG `<symbol id="i-...">` block at the top of
  `index.html`, consumed via the `ico(name)` helper in `ui.js`
  (`<use href="#i-...">`). To add an icon, append a new `<symbol>`;
  do not reference icon ids that don't exist.
- **Global chrome**: `#hud` (profile, top-left), `#controls` (sound/help/
  map/fullscreen, top-right), `#navbar` (desktop bottom nav, built by
  `UI.buildNavbar()` from `DATA.nav`), `#menuBtn` + sheets (mobile),
  `#dpad`/`#interactBtn` (touch), `#panels` + `#backdrop` (content),
  `#toast`/`#tip`/`#sr` (feedback + screen-reader announcements).
- **Panels are rendered from data**, not hand-written HTML: `UI.RENDER`
  in `scripts/ui.js` maps each section id to an HTML renderer; navbar,
  map pins and hotspots are all generated from `DATA.nav` /
  `WORLD.HOTSPOTS`.

## 4. Conventions & gotchas

1. **Content edits go in `scripts/data.js` only** — profile, skills,
   projects, achievements, certificates, blog, resume, contact, and the
   nav order (nav order drives the navbar, panel cycling and deep links).
2. **Adding/moving world objects**: `HOTSPOTS`, `WARP` and `SOLIDS` in
   `scripts/world.js` must stay in sync. If you move furniture or a
   hotspot, update its collision rects (`SOLIDS`) and warp coordinates,
   or the player will walk through/into things. The world is a fixed
   960×608 grid.
3. **Adding a new section** requires touching four places:
   `DATA.nav` (data.js) → `HOTSPOTS`/`WARP` (world.js) → a renderer in
   `UI.RENDER` (ui.js) → optionally an icon `<symbol>` (index.html).
4. **Honesty policy** (intentional, keep it): blog posts are flagged
   `sample: true` with an explanatory note, contact placeholders are
   labeled, the resume panel disables buttons until `assets/resume.pdf`
   actually exists. Don't fake "shipped" states.
5. Sound is off by default and remembered in `localStorage`; hearts/XP/Lv
   are decorative. Game achievements unlock by playing and persist
   locally — don't wire them to anything remote.
6. `main.js` has a global error guard that only `console.warn`s; errors
   won't visibly break the world, so **check the console** when testing.
7. Accessibility is deliberately maintained: focus-visible outlines,
   `aria-label`s on controls, `#sr` live region (`UI.announce`), Esc/✕
   closing, focus restore (`opener`). Preserve these when editing UI.
8. CSS avoids `:has()` (stated browser-support goal) and uses
   `env(safe-area-inset-*)` for notches — keep mobile CSS safe-area aware.
9. No env vars, no auth, no backend, no analytics. Everything runs locally.
10. Keep files in the existing style: IIFE modules with `"use strict"`,
    comment banners, no imports/bundlers, 2-space indentation.

## 5. Read these first (in order)

1. `README.md` — authoritative overview incl. deploy and controls
2. `scripts/data.js` — every piece of content + `nav` (drives the UI)
3. `index.html` — DOM skeleton and the SVG icon library
4. `scripts/ui.js` — HUD, navbar, **RENDER (line ~345)**, modals, toasts
5. `styles/main.css` — design tokens and shared atoms
6. `scripts/world.js` — `SOLIDS` / `HOTSPOTS` / `WARP` (only if editing the world)
7. `scripts/art.js` — palette `P` and sprite painters (only for art changes)
8. `scripts/game.js` — loop/input/camera (only for engine changes)
