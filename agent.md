# AGENT.md — PixelDev repository guide

A living pixel-art developer portfolio. A walkable canvas world (960×608,
plus a baked southern-shore extension to row 720 for camera travel) where
portfolio sections (About, Skills, Projects, Achievements, **Open Source**,
Resume, Contact, plus a world-only **Certifications** panel) open from
in-world hotspots. The camera follows the hero (desktop and mobile).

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
| Tests | No formal suite; smoke-test by opening all panels + `node --check` on edited scripts. Deep links below pin specific views. |

- Deep links for testing: `?panel=skills`, `?modal=map`, `?modal=help`
  (nav ids: about, skills, projects, achievements, blog, resume, contact —
  `blog` renders the **Open Source** panel (GitHub contribution graph +
  profile links); `certifications` has no deep link, it
  opens from its world hotspot/map pin).
- The optional resume check does a `fetch HEAD` on `assets/resume.pdf`, which
  only works over HTTP — use the local server when touching the Resume panel.
- Deploy targets are static hosts (Cloudflare Pages / GitHub Pages), no config.

## 2. Structure & entry points

```
index.html            App skeleton: DOM (#app, HUD, controls, #panels, modals),
                      head metadata (Open Graph, Twitter card, JSON-LD)
                      + the entire SVG icon library (inline <symbol id="i-*>",
                      incl. custom brand icons: wordpress, woocommerce,
                      elementor, n8n)
styles/main.css       ★ Design tokens (:root), HUD, buttons, panel/modal atoms,
                      skill tiles, .about-photo pixel frame
styles/game.css       Canvas layers, boot overlay, world-anchored prompts
styles/desktop.css    ≥901px layout (fit-camera, bottom navbar)
styles/mobile.css     ≤900px / coarse-pointer (d-pad, sheets, ☰ menu, safe areas)
styles/animations.css Keyframes only (pop, fade, sheet-up, glows…)
scripts/data.js       ★ ALL portfolio content (single source of truth)
scripts/art.js        Palette P, drawing primitives, sprites, thumbnails;
                      contactScene() bakes at 2× (640×340) for panel clarity
scripts/world.js      World painting (960×608 bake) + SOLIDS / HOTSPOTS / WARP /
                      GLOWS, `EXT_H = 720` and the `ext` southern-shore canvas;
                      signboard text lives in `paintChalkboard()`
scripts/audio.js      SND — WebAudio-synthesized sounds (off by default)
scripts/game.js       GAME — loop, input, follow camera (desktop + mobile),
                      collisions, ambient FX, water-tile void fill
scripts/ui.js         UI — HUD, hotspots, navbar, panels (RENDER), modals,
                      toasts, SKILL_META badge/icon map
scripts/main.js       Boot: GAME.init → UI.init → deep links → resume check
assets/about-photo.webp  Real photo for the About panel (800×800, ~50 KB)
assets/og-card.jpg      1200×630 social-preview card (og:image / twitter:image)
assets/resume.pdf       The CV served by the Resume panel (download name:
                        Rakibul_Hasan_Full_Stack_Developer_CV.pdf)
```

Script tags in `index.html` are classic scripts exposing **globals**:
`DATA`, `ART`, `WORLD`, `SND`, `GAME`, `UI`. **Load order matters**
(data → art → world → audio → game → ui → main) — keep it intact.

There is no router, no store, no API layer. State lives in:

- `DATA` (content, `scripts/data.js`)
- module-level variables inside `UI` (current panel, opened sections)
- `localStorage`: `pixeldev.visits`, `pixeldev.ach.<id>`, sound preference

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
  `.panel`, `.modal`, `.card`, `.chip` (+ `ok/warn/gray`), `.btn` (+ `sm`,
  `ghost`, `primary`, `wide`), `.note`, `.sect-h`, `.skill-tile`,
  `.about-photo`, `.proj-tags`, `#toast`, `.ic` (icon sizing).
- **Icons**: inline SVG `<symbol id="i-...">` block at the top of
  `index.html`, consumed via the `ico(name)` helper in `ui.js`
  (`<use href="#i-...">`). To add an icon, append a `<symbol>` in the same
  stroke style; do not reference icon ids that don't exist.
- **Global chrome**: `#hud` (profile, top-left), `#controls` (sound/help/
  map/fullscreen, top-right), `#navbar` (desktop bottom nav, built from
  `DATA.nav`), `#menuBtn` + sheets (mobile), `#dpad`/`#interactBtn` (touch),
  `#panels` + `#backdrop` (content), `#toast`/`#sr` (feedback + screen-reader
  announcements). The old tutorial tip `#tip` was removed — don't re-add
  references to it.
- **Panels are rendered from data**, not hand-written HTML: `UI.RENDER`
  maps each section id to an HTML renderer; navbar, map pins and hotspots
  are generated from `DATA.nav` / `WORLD.HOTSPOTS`.
- **Skill tiles** read `SKILL_META` (ui.js): each item maps to either a site
  icon (`{icon:"atom"}`) or a brand-colored badge (`{bg, fg, lab}`). Every
  item in `DATA.skills` MUST have an entry — the
  fallback path renders an unstyled badge.
- **Open Source panel** (`RENDER.blog`): fetches the last year of GitHub
  contributions from the public API
  `github-contributions-api.jogruber.de/v4/<user>` (CORS-enabled), draws
  the heatmap with inline styles (no extra CSS file), and falls back to a
  link if `fetch`/the network is unavailable. Profile links come from
  `DATA.contact` + `DATA.cpJudges` (only entries with a `url`), and the
  contributed repositories come from `DATA.openSource`.
- **Email links**: the About "Let's Connect" button and the Contact "Email Me"
  card share `connectMailto()` (ui.js), which builds a URL-encoded `mailto:`
  from `DATA.contact.email` + `DATA.contact.connect` (subject/body, CRLF line
  breaks). Keep the button markup/styling untouched when editing it.
- **Metadata**: base head tags (description, canonical, Open Graph, Twitter
  card, JSON-LD Person+WebSite) live in `index.html`; opening a panel also
  updates the document title, description and OG/Twitter title/description
  via `applyMeta()` (ui.js) from `DATA.meta.sections`, and closing restores
  the base metadata.

## 4. Section map (current)

| Panel | Renderer key | Source data | Notes |
| --- | --- | --- | --- |
| About | `about` | `DATA.profile` | Real photo `assets/about-photo.webp` in `.about-photo` pixel frame; "Let's Connect" opens a prefilled mailto |
| Skills | `skills` | `DATA.skills` | Categories incl. CMS & Platforms, Testing, Automation |
| Projects | `projects` | `DATA.projects` | Optional `repo` field renders a GitHub button (card + details modal) |
| Achievements | `achievements` | `DATA.achievements` | ICPC 2026 entry only |
| Open Source | `blog` (id unchanged) | `DATA.openSource`, `DATA.contact`, `DATA.cpJudges` | GitHub contribution heatmap (live API, fallback link) + contributed-repo list + GitHub/LinkedIn/Codeforces chips; old blog posts preserved in a commented block in data.js |
| Resume | `resume` | `DATA.resume.file` | `assets/resume.pdf` is included; buttons enable after the HEAD check; downloads as `Rakibul_Hasan_Full_Stack_Developer_CV.pdf` |
| Contact | `contact` | `DATA.contact` | Art baked at 2× (`ART.contactScene()`); "Email Me" shares the prefilled mailto |
| Certifications | `certifications` | `DATA.certificates` | **Extra panel, not in the navbar** — built from `EXTRA_PANELS` (ui.js), opens from the world hotspot (`id: "certs"`, `section: "certifications"`) and its map pin |

## 5. Camera, world size & viewport

- **One camera system** (`scripts/game.js`): `updateCamera()` (scale),
  `followTarget()` (where the camera wants to be), `updateFollow(dt)` (eased
  lerp, `FOLLOW_RATE = 9`; `prefers-reduced-motion` → instant), `clampCam()`
  (world bounds; centers an axis when the world is smaller than the viewport).
- **Scale is never changed by the follow** — desktop uses the original
  `cover/fit/roomFit` formula against the 960×608 world; touch uses its
  original `×1.3` zoom. Only the camera *position* follows.
- **First view is preserved**: desktop starts at the old room-centered view
  and only begins following on the hero's first step (`unlockFirstMove`);
  touch snaps hero-centered once (`camInit`) and eases afterwards.
- **Touch free-area centering**: after first movement, `measureInsets()`
  (run on resize only, never per frame) measures the HUD/notch band and the
  d-pad/interact band, and the hero centers in the free area between them.
  The bottom clamp is relaxed by that band height in free-area mode; the
  water tile covers those rows.
- **No empty space, ever**: `draw()` paints the `data.ext` shore strip below
  the island and tiles a 256×256 water tile into any exposed region
  (left/right/above/below).
- **Resize safety**: `resize()` measures `canvas.parentElement` (#app) — never
  the canvas itself, whose pinned inline size would otherwise make the rect
  stale and freeze the canvas at its load-time height (that caused a black
  band on maximize/fullscreen). `orientationchange` and `visualViewport`
  resize are also wired; resizes only re-clamp, so the view eases instead of
  jumping.
- **Map**: shows the hero "you" pin; the legend has a **Room view** chip that
  warps to the start and calls `game.resetView()`.
- Labels/hotspots are world-space (`game.toScreen` each frame), so they move
  with the camera; HUD, controls, dock and touch controls are fixed DOM.

## 6. Conventions & gotchas

1. **Content edits go in `scripts/data.js` only** — profile, skills,
   openSource, cpJudges, projects (incl. optional `repo`), achievements,
   certificates, resume, contact (incl. `connect` subject/body), and nav
   order (nav drives the navbar, panel cycling and deep links). Skill names
   must match a `SKILL_META` key (ui.js).
2. **Adding/moving world objects**: `HOTSPOTS`, `WARP` and `SOLIDS` in
   `scripts/world.js` must stay in sync. If you move furniture or a
   hotspot, update its collision rects (`SOLIDS`) and warp coordinates.
   The world is a fixed 960×608 grid. Hotspot `section` must match a
   renderer key and a built panel (nav ids + `certifications`).
3. **Adding a navbar section** requires four places: `DATA.nav` (data.js)
   → `HOTSPOTS`/`WARP` (world.js) → renderer in `UI.RENDER` (ui.js) →
   optionally an icon `<symbol>` (index.html). A world-only panel (like
   Certifications) instead goes in `EXTRA_PANELS` (ui.js).
4. **Production copy**: the site ships clean — no "sample"/"placeholder"/
   dev-instruction text in visible UI. The resume panel stays honest: if
   `assets/resume.pdf` is ever missing, the buttons disable themselves
   (the HEAD check). Don't reintroduce demo copy.
5. **Crispness rules** (keep them): canvas CSS size is rounded to whole
   pixels and sized for DPR, measured from the **stage (#app)** — see the
   camera section; `ctx.imageSmoothingEnabled = false` is set per frame;
   camera translation, the player shadow and DOM label positions are snapped
   to whole pixels. The real About photo is the one image that must stay
   smooth — `.about-photo img{image-rendering:auto}` overrides the global
   `img,canvas{image-rendering:pixelated}` rule.
6. **Scroll/zoom guards on touch**: `touch-action:none` on the canvas,
   d-pad and interact button; `overscroll-behavior:none` on `html,body` and
   `#app`; `#app` is `100vh` with a `100dvh` override. Don't add
   `touch-action:none` to `#app` itself — it would break panel scrolling.
7. Sound is off by default and remembered in `localStorage`; hearts/XP/Lv
   are decorative. Game achievements unlock by playing and persist locally.
8. `main.js` has a global error guard that only `console.warn`s; errors
   won't visibly break the world, so **check the console** when testing.
9. Accessibility is deliberately maintained: focus-visible outlines,
   `aria-label`s on controls, `#sr` live region (`UI.announce`), Esc/✕
   closing, focus restore (`opener`). Preserve these when editing UI.
10. CSS avoids `:has()` and uses `env(safe-area-inset-*)` for notches —
    keep mobile CSS safe-area aware.
11. No env vars, no auth, no backend, no analytics. Everything runs locally.
12. Keep files in the existing style: IIFE modules with `"use strict"`,
    comment banners, no imports/bundlers, 2-space indentation.

## 7. Read these first (in order)

1. `README.md` — overview incl. deploy and controls (pre-dates recent edits;
   this file is more current)
2. `scripts/data.js` — every piece of content + `nav` (drives the UI)
3. `index.html` — DOM skeleton and the SVG icon library
4. `scripts/ui.js` — HUD, navbar, `SKILL_META` (~line 356), `RENDER`
   (~line 481), `EXTRA_PANELS`, map (incl. "Room view" chip), toasts
5. `styles/main.css` — design tokens and shared atoms
6. `scripts/world.js` — `SOLIDS` / `HOTSPOTS` / `WARP`, `EXT_H`/`ext`,
   `paintChalkboard()` (signboard text: "WELCOME TO RAKIB LAND")
7. `scripts/art.js` — palette `P` and sprite painters (only for art changes)
8. `scripts/game.js` — loop/input/**camera** (`updateCamera`, `followTarget`,
   `updateFollow`, `clampCam`, `measureInsets`, `resize`, `resetView`)
