/* ============================================================
   PixelDev â€” game.js
   Lightweight game engine: requestAnimationFrame loop, keyboard
   + touch input, normalized diagonal movement, AABB collision,
   camera (fit on desktop / follow on touch), hotspots proximity,
   and ambient FX (water shimmer, glows, fireflies, petals,
   cat frames, flickering code screens, digital clock).
   Rendering is canvas-only; all UI is DOM (see ui.js).
   ============================================================ */

const GAME = (() => {
  "use strict";

  let data = null;                 // built world (WORLD.build())
  let canvas = null, ctx = null;
  let cssW = 0, cssH = 0, dpr = 1;
  let cam = { x: 0, y: 0, s: 1 };  // world coords at top-left + scale (css px per world px)

  const player = {
    x: 484, y: 330, dir: "down",
    moving: false, animT: 0, frameIdx: 0,
    speed: 92, sprites: null, shadow: null
  };

  let keys = new Set();
  let touchDir = null;             // "up"|"down"|"left"|"right"|null
  let waterTile = null;            // 256x256 water tile used to fill any area outside the world
  let followOn = false;            // camera follows the hero once they first move
  let firstView = { x: 0, y: 0 };  // starting room view (unchanged from the old fixed camera)
  let view = { top: 0, right: 0, bottom: 0, left: 0 }; /* UI bands (css px) the hero should stay clear of */
  let camInit = false;             /* first touch frame snaps; later resizes ease */
  let useFreeArea = false;         /* touch: center in the free area once the hero first moves */
  const FOLLOW_RATE = 9;           /* lerp speed (1/s) — light easing, not a hard lock */
  let paused = false;
  let hidden = false;
  let reduced = false;
  let raf = 0;
  let lastT = 0;
  let elapsed = 0;

  /* callbacks wired by ui.js/main.js */
  const cb = { onHotspot: null, onNear: null, onFrame: null };

  /* FX state */
  let fireflies = [], petals = [];
  let catT = 0, catFrame = 0;
  let screenT = 0, screenIdx = 0;
  let clockCanvas = null;
  let nearSpot = null;
  let nearCheckT = 0;

  /* ================================================================
     INIT
     ================================================================ */
  function init(canvasEl){
    canvas = canvasEl;
    ctx = canvas.getContext("2d");
    data = WORLD.build();
    player.sprites = ART.buildCharSprites();
    bakeGlowSprites();
    bakeWaterTile();
    player.shadow = ART.bake(26, 12, g => {
      const grd = g.createRadialGradient(13, 6, 1, 13, 6, 12);
      grd.addColorStop(0, "rgba(4,7,18,.45)");
      grd.addColorStop(1, "rgba(4,7,18,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 26, 12);
    });
    reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduced){
      /* static particles: still visible but frozen */
      for (let i = 0; i < 12; i++) fireflies.push(newFirefly(true));
      for (let i = 0; i < 8; i++) petals.push(newPetal(true));
    }

    clockCanvas = ART.bake(24, 10, g => {});
    drawClock();

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", () => keys.clear());
    document.addEventListener("visibilitychange", () => {
      hidden = document.hidden;
      if (!hidden){ lastT = 0; if (!paused) start(); }
    });
    window.addEventListener("resize", resize);
    /* mobile: address-bar show/hide and rotation must recompute bounds
       (the eased follow absorbs them, so the view never jumps) */
    window.addEventListener("orientationchange", resize);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", resize);
    resize();
    lastT = 0;
    start();
    return data;
  }

  function resize(){
    if (!canvas) return;
    /* measure the STAGE, never the canvas itself: the canvas carries a
       pinned inline size (below) for a crisp 1:1 device-pixel mapping, and
       with position:absolute + inset:0 that inline size wins over the
       viewport — so the canvas's own rect goes stale and it would never
       grow on maximize/fullscreen, leaving a black strip below it. */
    const rect = canvas.parentElement.getBoundingClientRect();
    /* whole-pixel CSS size so backing store maps 1:1 to device pixels
       (a fractional CSS size makes the browser resample the whole canvas,
       which reads as softness on 125%/150% zoom displays) */
    cssW = Math.max(1, Math.round(rect.width));
    cssH = Math.max(1, Math.round(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    /* keep CSS size pinned to the stage, independent of attribute size */
    canvas.style.width = cssW + "px";
    canvas.style.height = cssH + "px";
    measureInsets();
    updateCamera();
  }

  /* free-area insets (touch only): the HUD/notch band at the top and the
     d-pad + interact band at the bottom, measured once per resize (never
     per frame) so the hero can be centered in the area not covered by UI.
     Desktop keeps zero insets — its behavior is unchanged. */
  function measureInsets(){
    view.top = view.right = view.bottom = view.left = 0;
    if (!isTouch() || !canvas) return;
    const stage = canvas.getBoundingClientRect();
    const fromTop = sel => {
      const n = document.querySelector(sel);
      if (!n) return 0;
      const r = n.getBoundingClientRect();
      return r.height ? Math.max(0, Math.round(r.bottom - stage.top)) : 0;
    };
    const fromBottom = sel => {
      const n = document.querySelector(sel);
      if (!n) return 0;
      const r = n.getBoundingClientRect();
      return r.height ? Math.max(0, Math.round(stage.bottom - r.top)) : 0;
    };
    view.top = Math.max(fromTop("#hud"), fromTop("#controls"), fromTop("#menuBtn"));
    view.bottom = Math.max(fromBottom("#dpad"), fromBottom("#interactBtn"));
  }

  /* ---------------- camera ---------------- */
  function updateCamera(){
    const W = data.W, H = data.H;
    const worldH = data.EXT_H || H;
    if (!isTouch()){
      /* fit whole world, cover viewport but never crop the room —
         SCALE IS UNCHANGED; only the camera position now follows the hero */
      const cover = Math.max(cssW / W, cssH / H);
      const fit   = Math.min(cssW / W, cssH / H);
      const roomFit = Math.min(
        (cssW - 16) / (data.ROOM.x1 - data.ROOM.x0 + 60),
        (cssH - 16) / (data.ROOM.y1 - data.ROOM.y0 + 60)
      );
      cam.s = Math.max(fit, Math.min(cover, roomFit));
      /* starting view = the old fixed camera (room centered) */
      firstView.x = (W - cssW / cam.s) / 2;
      firstView.y = (H - cssH / cam.s) / 2;
      if (!followOn){ cam.x = firstView.x; cam.y = firstView.y; }
    } else {
      /* mobile: zoom in a bit and follow the player */
      let s = Math.min(
        cssW / (data.ROOM.x1 - data.ROOM.x0 + 80),
        cssH / (data.ROOM.y1 - data.ROOM.y0 + 40)
      ) * 1.3;
      /* guarantee the world covers the viewport in both axes (no black voids) */
      s = Math.max(s, cssW / data.W, cssH / data.H);
      cam.s = s;
      followOn = true;
      /* touch starts hero-centered, exactly as before; later resizes
         (address bar, rotation) only re-clamp so the view never jumps */
      if (!camInit){
        const t2 = followTarget();
        cam.x = t2[0]; cam.y = t2[1];
        camInit = true;
      }
    }
    clampCam();
  }
  /* clamp to world bounds; if the world is smaller than the viewport on an
     axis, center it on that axis. On touch (after first move) the bottom
     bound is relaxed by the control-band height so the hero can always sit
     above the d-pad — the water fill covers those extra rows, so no empty
     space ever shows. Desktop bounds are unchanged. */
  function clampCam(){
    const vw = cssW / cam.s, vh = cssH / cam.s;
    const worldH = (data.EXT_H || data.H) + ((isTouch() && useFreeArea) ? view.bottom / cam.s : 0);
    cam.x = vw >= data.W ? (data.W - vw) / 2
                         : Math.max(0, Math.min(data.W - vw, cam.x));
    cam.y = vh >= worldH ? (worldH - vh) / 2
                         : Math.max(0, Math.min(worldH - vh, cam.y));
  }
  /* where the camera wants to be: hero near the center of the screen.
     Desktop: unchanged (screen center, -10 world px body offset).
     Touch: centered in the FREE area between the HUD band and the
     d-pad / interact band, so the hero is never hidden behind them. */
  function followTarget(){
    const vw = cssW / cam.s, vh = cssH / cam.s;
    const worldH = (data.EXT_H || data.H) + ((isTouch() && useFreeArea) ? view.bottom / cam.s : 0);
    let tx, ty;
    if (isTouch() && useFreeArea){
      const freeCx = (view.left + (cssW - view.right)) / 2;
      const freeCy = (view.top + (cssH - view.bottom)) / 2;
      tx = player.x - freeCx / cam.s;
      ty = player.y - freeCy / cam.s - 10;
    } else {
      tx = player.x - vw / 2;
      ty = player.y - vh / 2 - 10;   /* hero's body sits just under center */
    }
    if (vw >= data.W) tx = (data.W - vw) / 2;
    else tx = Math.max(0, Math.min(data.W - vw, tx));
    if (vh >= worldH) ty = (worldH - vh) / 2;
    else ty = Math.max(0, Math.min(worldH - vh, ty));
    return [tx, ty];
  }
  /* eased follow — reduced motion snaps almost instantly */
  function updateFollow(dt){
    if (!followOn) return;
    const t2 = followTarget();
    const k = reduced ? 1 : 1 - Math.exp(-dt * FOLLOW_RATE);
    cam.x += (t2[0] - cam.x) * k;
    cam.y += (t2[1] - cam.y) * k;
    if (Math.abs(t2[0] - cam.x) < 0.02) cam.x = t2[0];
    if (Math.abs(t2[1] - cam.y) < 0.02) cam.y = t2[1];
    clampCam();
  }
  function isTouch(){ return document.body.classList.contains("touch"); }

  /* ================================================================
     INPUT
     ================================================================ */
  const KEYMAP = {
    w: "up", W: "up", ArrowUp: "up",
    s: "down", S: "down", ArrowDown: "down",
    a: "left", A: "left", ArrowLeft: "left",
    d: "right", D: "right", ArrowRight: "right"
  };
  function onKeyDown(e){
    if (e.key === "e" || e.key === "E"){
      if (cb.onHotspot && nearSpot && !paused) cb.onHotspot(nearSpot);
      return;
    }
    const dir = KEYMAP[e.key];
    if (dir){ keys.add(dir); e.preventDefault(); }
  }
  function onKeyUp(e){
    const dir = KEYMAP[e.key];
    if (dir) keys.delete(dir);
  }
  function setTouchDir(dir){
    touchDir = dir;
    if (dir) unlockFirstMove();
  }

  /* ================================================================
     MOVEMENT + COLLISION
     ================================================================ */
  function currentDirInput(){
    let dx = 0, dy = 0;
    if (keys.has("up")) dy -= 1;
    if (keys.has("down")) dy += 1;
    if (keys.has("left")) dx -= 1;
    if (keys.has("right")) dx += 1;
    if (touchDir){
      if (touchDir === "up") dy = -1;
      else if (touchDir === "down") dy = 1;
      else if (touchDir === "left") dx = -1;
      else if (touchDir === "right") dx = 1;
    }
    return [dx, dy];
  }

  function blocked(x, y){
    /* feet box: 10x6 centered at (x, y) */
    const fx0 = x - 5, fy0 = y - 6, fx1 = x + 5, fy1 = y;
    for (const s of data.SOLIDS){
      if (fx0 < s.x + s.w && fx1 > s.x && fy0 < s.y + s.h && fy1 > s.y) return true;
    }
    /* world bounds */
    if (x < 6 || y < 10 || x > data.W - 6 || y > data.H - 2) return true;
    return false;
  }

  function move(dt){
    const [dx, dy] = currentDirInput();
    const moving = dx !== 0 || dy !== 0;
    player.moving = moving;
    if (moving){
      unlockFirstMove();
      /* normalize diagonal speed */
      const n = Math.hypot(dx, dy);
      const vx = dx / n * player.speed, vy = dy / n * player.speed;
      /* axis-separated sweep so we slide along walls */
      if (dx !== 0 && !blocked(player.x + vx * dt, player.y)) player.x += vx * dt;
      if (dy !== 0 && !blocked(player.x, player.y + vy * dt)) player.y += vy * dt;
      /* facing */
      if (Math.abs(dx) >= Math.abs(dy) && dx !== 0) player.dir = dx < 0 ? "left" : "right";
      else if (dy !== 0) player.dir = dy < 0 ? "up" : "down";
      /* walk animation */
      player.animT += dt;
      if (player.animT > 0.13){ player.animT = 0; player.frameIdx = (player.frameIdx + 1) % 4; }
      if (Math.random() < 0.06) SND.sfx.step();
    } else {
      player.frameIdx = 0;
      player.animT = 0;
    }
  }

  let movedOnce = false;
  function unlockFirstMove(){
    if (movedOnce) return;
    movedOnce = true;
    followOn = true;                 /* the camera starts following on first step */
    useFreeArea = true;              /* touch: hero centers in the free area from here on */
    try { localStorage.setItem("pixeldev.ach.first", "1"); } catch (e) {}
  }

  /* ================================================================
     HOTSPOT PROXIMITY
     ================================================================ */
  function checkNear(){
    const px0 = player.x - 5 - 24, py0 = player.y - 6 - 24;
    const px1 = player.x + 5 + 24, py1 = player.y + 24;
    let best = null, bestD = 1e9;
    for (const h of data.HOTSPOTS){
      for (const r of h.rects){
        if (px0 < r.x + r.w && px1 > r.x && py0 < r.y + r.h && py1 > r.y){
          const d = Math.hypot(player.x - (r.x + r.w / 2), player.y - (r.y + r.h / 2));
          if (d < bestD){ bestD = d; best = h; }
        }
      }
    }
    if (best !== nearSpot){
      nearSpot = best;
      if (cb.onNear) cb.onNear(nearSpot);
    }
  }
  function interactNearest(){
    if (nearSpot && cb.onHotspot && !paused) cb.onHotspot(nearSpot);
    else SND.sfx.denied();
  }

  /* ================================================================
     FX
     ================================================================ */
  function newFirefly(still){
    const z = data.FIREFLY_ZONES[(Math.random() * data.FIREFLY_ZONES.length) | 0];
    return {
      x: z.x + Math.random() * z.w, y: z.y + Math.random() * z.h,
      t: Math.random() * 10, sp: 0.3 + Math.random() * 0.5,
      drift: Math.random() * Math.PI * 2, still: !!still
    };
  }
  function newPetal(still){
    return {
      x: data.PETAL_ZONE.x + Math.random() * data.PETAL_ZONE.w,
      y: data.PETAL_ZONE.y + Math.random() * data.PETAL_ZONE.h,
      t: Math.random() * 10, sp: 9 + Math.random() * 7, still: !!still
    };
  }

  /* water tile — same style as the world's water (base + sparse noise +
     moon glints). Tiled into any area the camera sees outside the world,
     so a letterboxed axis can never show an empty strip. */
  function bakeWaterTile(){
    const P = ART.P;
    waterTile = ART.bake(256, 256, g => {
      g.fillStyle = P.water0; g.fillRect(0, 0, 256, 256);
      const r = ART.rng(303);
      for (let y = 0; y < 256; y += 1)
        for (let x = 0; x < 256; x += 1)
          if (r() < 0.0022){ g.fillStyle = P.water2; g.fillRect(x, y, 1, 1); }
      for (let a = 0; a < 6; a++){
        const gx = 10 + ((r() * 236) | 0), gy = 10 + ((r() * 236) | 0);
        g.fillStyle = "#3f6fd1"; g.fillRect(gx, gy, 1, 1);
        g.fillStyle = "#24509e"; g.fillRect(gx + 1, gy, 1, 1);
      }
    });
  }

  let glowWarm = null, glowCool = null, glowFirefly = null, petalSprite = null;
  function bakeGlowSprites(){
    glowWarm = ART.glowSpriteRGBA(96, "255,180,84");
    glowCool = ART.glowSpriteRGBA(96, "130,180,255");
    glowFirefly = ART.glowSpriteRGBA(24, "216,255,158");
    petalSprite = ART.bake(5, 4, g => {
      ART.R(g, 1, 0, 3, 1, "#ffb8d0"); ART.R(g, 0, 1, 5, 2, "#ff9fc0"); ART.R(g, 1, 3, 3, 1, "#e8799e");
    });
  }

  function drawClock(){
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    clockCanvas = ART.bake(22, 6, g => {
      ART.text3(g, 0, 0, hh + ":" + mm, "#ff5f57", 1);
    });
  }

  /* ================================================================
     RENDER
     ================================================================ */
  function draw(){
    const s = cam.s * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#071227";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    /* snap camera to device pixels for crisp alignment */
    const ox = Math.round(cam.x * s) / s, oy = Math.round(cam.y * s) / s;
    ctx.setTransform(s, 0, 0, s, -ox * s, -oy * s);

    /* static world + southern-shore extension (camera travel below the door) */
    ctx.drawImage(data.canvas, 0, 0);
    if (data.ext) ctx.drawImage(data.ext, 0, data.H);

    /* fill anything outside the world with tiled water, so a letterboxed
       axis can never show an empty strip */
    if (waterTile){
      const vw = cssW / cam.s, vh = cssH / cam.s;
      const worldH = data.EXT_H || data.H;
      const x0 = ox, y0 = oy, x1 = ox + vw, y1 = oy + vh;
      const rects = [];
      if (y1 > worldH) rects.push([x0, worldH, x1, y1]);
      if (y0 < 0) rects.push([x0, y0, x1, 0]);
      if (x0 < 0) rects.push([x0, y0, 0, y1]);
      if (x1 > data.W) rects.push([data.W, y0, x1, y1]);
      for (const rc of rects){
        ctx.save();
        ctx.beginPath();
        ctx.rect(rc[0], rc[1], rc[2] - rc[0], rc[3] - rc[1]);
        ctx.clip();
        const tx0 = Math.floor(rc[0] / 256) * 256, ty0 = Math.floor(rc[1] / 256) * 256;
        for (let ty = ty0; ty < rc[3]; ty += 256)
          for (let tx = tx0; tx < rc[2]; tx += 256)
            ctx.drawImage(waterTile, tx, ty);
        ctx.restore();
      }
    }

    /* ---- water shimmer ---- */
    if (!reduced){
      ctx.save();
      for (const sp of data.seeds){
        const a = Math.pow(Math.abs(Math.sin(elapsed * sp.speed + sp.phase)), 6) * 0.55;
        if (a < 0.04) continue;
        ctx.globalAlpha = a;
        ctx.fillStyle = "#5d86e8";
        ctx.fillRect(sp.x, sp.y, 3, 1);
      }
      ctx.restore();
    }

    /* ---- sleeping cat frames ---- */
    ctx.drawImage(data.cat[catFrame], data.catPos.x, data.catPos.y);

    /* ---- flickering monitor code ---- */
    for (const sc of data.screens){
      const v = sc.variants[(screenIdx + sc.rect.x) % sc.variants.length];
      ctx.drawImage(v, sc.rect.x, sc.rect.y);
    }

    /* ---- digital clock ---- */
    ctx.drawImage(clockCanvas, 607, 89);

    /* ---- glows (additive) ---- */
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const puls = reduced ? 0.8 : (0.72 + Math.sin(elapsed * 2.1) * 0.14);
    for (const gl of data.GLOWS){
      const img = gl.rgb.startsWith("255,180") ? glowWarm : glowCool;
      const a = gl.flick ? puls + Math.sin(elapsed * 9 + gl.x) * gl.flick : puls;
      ctx.globalAlpha = Math.max(0.1, Math.min(1, a * 0.55));
      ctx.drawImage(img, gl.x - gl.r / 2, gl.y - gl.r / 2, gl.r, gl.r);
    }
    ctx.restore();

    /* ---- player shadow + sprite ---- */
    const spr = player.sprites[player.dir];
    const f = [ "idle", "a", "idle", "b" ][player.frameIdx];
    /* drawn a touch larger (4/3) than the baked 12x20 sprite for presence */
    const pw = 16, ph = 26;
    ctx.drawImage(player.shadow, Math.round(player.x - 14), Math.round(player.y - 4), 28, 12);
    ctx.drawImage(spr[f], Math.round(player.x - pw / 2), Math.round(player.y - ph + 1), pw, ph);

    /* ---- fireflies + petals ---- */
    if (fireflies.length){
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const ff of fireflies){
        const a = reduced ? 0.5 : (0.35 + Math.sin(elapsed * ff.sp * 3 + ff.t) * 0.35);
        if (a <= 0.05) continue;
        ctx.globalAlpha = a;
        ctx.drawImage(glowFirefly, ff.x - 12, ff.y - 12, 24, 24);
        ctx.globalAlpha = Math.min(1, a + 0.3);
        ctx.fillStyle = "#eaffc0";
        ctx.fillRect(ff.x, ff.y, 1.6, 1.6);
      }
      ctx.restore();
    }
    if (petals.length){
      ctx.save();
      ctx.globalAlpha = 0.8;
      for (const pt of petals) ctx.drawImage(petalSprite, pt.x, pt.y);
      ctx.restore();
    }

    /* frame callback for DOM overlay positioning */
    if (cb.onFrame) cb.onFrame();
  }

  /* ================================================================
     LOOP
     ================================================================ */
  function start(){
    if (raf) return;
    lastT = 0;
    raf = requestAnimationFrame(loop);
  }
  function stop(){ if (raf){ cancelAnimationFrame(raf); raf = 0; } }

  function loop(t){
    raf = requestAnimationFrame(loop);
    if (!lastT){ lastT = t; return; }
    let dt = (t - lastT) / 1000;
    lastT = t;
    if (dt > 0.12) dt = 0.12;

    if (!paused){
      elapsed += dt;
      move(dt);
      checkNear();
      updateFollow(dt);
      /* fx timers */
      if (!reduced){
        catT += dt; if (catT > 1.4){ catT = 0; catFrame = 1 - catFrame; }
        screenT += dt; if (screenT > 0.85){ screenT = 0; screenIdx++; }
        /* move fireflies */
        for (const ff of fireflies){
          ff.t += dt * ff.sp;
          ff.x += Math.cos(ff.drift + ff.t) * 6 * dt;
          ff.y += Math.sin(ff.drift * 1.7 + ff.t * 1.3) * 4 * dt;
        }
        /* petals fall */
        for (const pt of petals){
          pt.y += pt.sp * dt;
          pt.x += Math.sin(pt.y * 0.06 + pt.t) * 12 * dt;
          if (pt.y > data.H - 30) { Object.assign(pt, newPetal(false)); pt.y = data.PETAL_ZONE.y; }
        }
      } else {
        for (const pt of petals) if (pt.y > data.H - 30) Object.assign(pt, newPetal(true));
      }
      const d = new Date();
      if (d.getSeconds() === 0) drawClock();
    }
    draw();
  }

  /* ================================================================
     PUBLIC API
     ================================================================ */
  return {
    init,
    resize,
    setPaused(p){
      paused = !!p;
      if (paused) keys.clear();
    },
    isPaused(){ return paused; },
    setTouchDir,
    interactNearest,
    get nearSpot(){ return nearSpot; },
    get player(){ return player; },
    get worldData(){ return data; },
    get cam(){ return cam; },
    /** world coords -> css px within the canvas */
    toScreen(wx, wy){
      return { x: (wx - cam.x) * cam.s, y: (wy - cam.y) * cam.s };
    },
    warp(x, y){
      const p = WORLD.findFree(data, x, y);
      player.x = p[0]; player.y = p[1];
      followOn = true;               /* the camera glides to the new spot */
      useFreeArea = true;
      SND.sfx.warp();
    },
    /** back to the starting room view (used by the map's "Room view" chip) */
    resetView(){
      followOn = false;
      cam.x = firstView.x; cam.y = firstView.y;
      clampCam();
    },
    /** register hotspot callbacks */
    on(h){ Object.assign(cb, h); }
  };
})();


