/**
 * Adeia — moving between pages.
 *
 * Any same-origin link: the Explore dock folds away and, at the same moment,
 * whatever is on screen comes apart into water that falls to the bottom of
 * the screen (the rain, below); then the page swooshes down (a cross-document
 * view transition, in os.css) to the next page, whose object reforms out of
 * the water.
 *
 * The next page is prerendered as soon as a link is hovered, pressed or
 * focused, so by the time the melt ends it is already loaded, its models
 * decoded and its shaders built; the change itself is instant. Where the
 * browser cannot prerender, it is prefetched instead.
 *
 * Four melts and four reforms; each destination has its own pairing, from a
 * hash of where it is (look3d.js hashPath), so the new page can work out its
 * reform without being told.
 *
 * Modified clicks, new tabs, downloads, anchors on the same page, sign-in
 * and sign-out, and reduced motion all get the plain browser behaviour.
 */
(() => {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  /* Arriving from another page of the site: hide the still images from the
     very first paint, so the reform starts from water rather than flashing
     the finished object first. hero3d/objects3d clear this once drawn; if
     they never are, it lifts by itself. */
  try {
    const ref = new URL(document.referrer);
    const nav = performance.getEntriesByType("navigation")[0];
    if (ref.origin === location.origin && ref.href !== location.href && nav?.type !== "reload") {
      document.documentElement.classList.add("is-arriving");
      setTimeout(() => document.documentElement.classList.remove("is-arriving"), 4000);
      /* With WebGL2 the objects are rebuilt from the water instead: they
         stay hidden (os.css) and hero3d/objects3d skip their own reform. */
      if (document.createElement("canvas").getContext("webgl2")) {
        document.documentElement.classList.add("is-pouring");
        setTimeout(() => document.documentElement.classList.remove("is-pouring"), 5000);
      }
    }
  } catch {}

  const MELT_MS = 950;
  const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7) >>> 0;
  const canPrerender = HTMLScriptElement.supports?.("speculationrules");
  const warmed = new Set();
  let busy = false;

  const target = (el) => {
    const a = el?.closest?.("a[href]");
    if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return null;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin) return null;
    if (url.pathname === location.pathname && url.search === location.search) return null;
    if (url.pathname.startsWith("/auth")) return null;
    return url;
  };

  function warm(url) {
    if (warmed.has(url.href) || warmed.size > 6) return;
    warmed.add(url.href);
    if (canPrerender) {
      const s = document.createElement("script");
      s.type = "speculationrules";
      s.textContent = JSON.stringify({ prerender: [{ source: "list", urls: [url.href], eagerness: "immediate" }] });
      document.head.append(s);
    } else {
      const l = document.createElement("link");
      l.rel = "prefetch";
      l.href = url.href;
      document.head.append(l);
    }
  }

  for (const type of ["pointerover", "pointerdown", "focusin"]) {
    document.addEventListener(type, (e) => { const u = target(e.target); if (u) warm(u); }, { passive: true });
  }

  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const url = target(e.target);
    if (!url) return;
    e.preventDefault();
    if (busy) return;
    busy = true;
    warm(url);
    dispatchEvent(new Event("adeia:dock-close"));
    const ms = rain() ? RAIN_MS : MELT_MS;
    if (ms === MELT_MS) {
      dispatchEvent(new CustomEvent("adeia:melt", { detail: { mode: hash(url.pathname + url.search) % 4, ms } }));
    }
    setTimeout(() => { location.href = url.href; }, ms - 60);
  });

  addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    busy = false;
    document.querySelector("canvas.rain")?.remove();
    document.documentElement.classList.remove("is-raining");
    for (const el of hidden.splice(0)) el.style.visibility = "";
  });

  /* ---------- the rain ----------
     Leaving the page, every object on screen comes apart into beads of
     its own colour, sampled from its picture, and the beads drop off it
     bottom row first, fall the height of the screen under gravity, splash
     on the bottom edge and pool there. One 2D canvas over everything, so
     the water is free to leave the box its object was drawn in.
     Returns false when there is nothing on screen to rain, and the old
     in-place melt plays instead. */
  const RAIN_MS = 1350;
  const hidden = [];
  const poster = new Image();
  poster.src = "/3d/hero.webp";
  // The liquid renderer, loaded while the page is idle so it is ready by the click.
  const loadRain3D = () => {
    if (document.querySelector("script[data-rain3d]")) return;
    const s = document.createElement("script");
    s.type = "module";
    s.src = "/rain3d.js?v=1795152204255";
    s.dataset.rain3d = "";
    document.head.append(s);
  };
  const root = document.documentElement;
  if (root.classList.contains("is-pouring")) loadRain3D();
  else if ("requestIdleCallback" in window) requestIdleCallback(loadRain3D, { timeout: 2500 });
  else setTimeout(loadRain3D, 1200);

  /* ---------- the pour ----------
     Arriving: the page swooshes in without its objects, and the pool the
     last page left at the bottom leaps up and rebuilds them. When the
     water has the shape, the real object takes its place. */
  async function pour() {
    const finish = () => root.classList.remove("is-pouring");
    try {
      if (document.prerendering) await new Promise((r) => document.addEventListener("prerenderingchange", r, { once: true }));
      if (document.readyState === "loading") await new Promise((r) => document.addEventListener("DOMContentLoaded", r, { once: true }));
      const t0 = performance.now();
      while (typeof window.adeiaPour3D !== "function" && performance.now() - t0 < 1500) await new Promise((r) => setTimeout(r, 30));
      if (typeof window.adeiaPour3D !== "function") return finish();
      const pics = [...document.querySelectorAll('img[src*="/3d/icon-"], img[data-obj], img.desk__hero'), poster].filter((i) => !i.complete);
      await Promise.race([Promise.all(pics.map((i) => new Promise((r) => { i.addEventListener("load", r, { once: true }); i.addEventListener("error", r, { once: true }); }))), new Promise((r) => setTimeout(r, 900))]);
      // The live wordmark, if this page has one, so the water takes its pose.
      if (document.querySelector(".desk__hero") && !window.adeiaHeroSnap) {
        await new Promise((r) => { addEventListener("adeia:hero-ready", r, { once: true }); setTimeout(r, 1500); });
      }
      const beads = sample(true);
      if (!beads.length) return finish();
      const big = [...document.querySelectorAll(".desk__hero, .os-page-art, img[src*='/3d/icon-']")].find((e) => e.getBoundingClientRect().width > 4);
      const formed = window.adeiaPour3D(beads, { vw: innerWidth, vh: innerHeight, floor: innerHeight - 8, bg: groundOf(big || document.body) });
      if (!formed) return finish();
      const fade = await formed;
      finish();
      fade();
    } catch (err) {
      console.warn("pour:", err);
      finish();
    }
  }
  if (root.classList.contains("is-pouring")) pour();

  /* Every object on screen as beads: one per sampled opaque pixel of its
     picture, sized to tile it, coloured from it. `go` is when it moves:
     bottom rows first, for the drip and for the pour alike. */
  function sample(live) {
    const vw = innerWidth, vh = innerHeight;
    // The liquid can afford finer beads than the flat version.
    const fine = live ? 0.8 : 1;
    const onScreen = (r) => r.width > 4 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
    const sources = [];
    for (const img of document.querySelectorAll('img[src*="/3d/icon-"], img[data-obj]')) {
      if (img.closest(".os-dock, .boot") || !img.complete || !img.naturalWidth) continue;
      const r = img.getBoundingClientRect();
      if (onScreen(r)) sources.push({ pic: img, r, step: r.width > 200 ? 9 * fine : 5 });
    }
    for (const hero of document.querySelectorAll(".desk__hero")) {
      const r = hero.getBoundingClientRect();
      if (!onScreen(r)) continue;
      // The live wordmark at its pose right now, else its still.
      let pic = hero.tagName === "IMG" ? hero : poster;
      if (hero.tagName === "CANVAS" && window.adeiaHeroSnap) { try { pic = window.adeiaHeroSnap(); } catch {} }
      if (pic.width && (pic.tagName === "CANVAS" || (pic.complete && pic.naturalWidth))) sources.push({ pic, r, step: live ? 7 : 13, hero });
    }
    const beads = [];
    const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    for (const { pic, r, step, hero } of sources) {
      const cols = Math.max(1, Math.round(r.width / step)), rows = Math.max(1, Math.round(r.height / step));
      probe.canvas.width = cols; probe.canvas.height = rows;
      probe.clearRect(0, 0, cols, rows);
      try { probe.drawImage(pic, 0, 0, cols, rows); } catch { continue; }
      let px;
      try { px = probe.getImageData(0, 0, cols, rows).data; } catch { continue; }
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4;
        if (px[i + 3] < (live ? 70 : 110)) continue;
        const sx = r.width / cols, sy = r.height / rows;
        const fromBottom = 1 - (y + 0.5) / rows;
        const go = fromBottom * 380 + Math.random() * 260;
        beads.push({
          // Jittered off the sampling grid, so it reads as liquid, not pixels.
          x: r.left + (x + 0.5 + (Math.random() - 0.5) * (live ? 0.35 : 0.7)) * sx,
          y: r.top + (y + 0.5 + (Math.random() - 0.5) * (live ? 0.35 : 0.7)) * sy,
          vx: (Math.random() - 0.5) * 60, vy: 0,
          rad: Math.min(sx, sy) * (live ? (hero ? 0.66 : 0.72) + Math.random() * 0.1 : 0.5 + Math.random() * 0.22),
          c: `${px[i]},${px[i + 1]},${px[i + 2]}`,
          go, rise: go,
          state: 0, flat: 0,
        });
      }
    }
    const MAX = live ? 8000 : 2600;
    if (beads.length > MAX) {
      for (let i = beads.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [beads[i], beads[j]] = [beads[j], beads[i]]; }
      beads.length = MAX;
    }
    return beads;
  }

  /* The colour the water sits on: the first painted background behind the
     biggest object, so a page's art in a white window refracts white. */
  function groundOf(el) {
    let bg = "";
    while (el && (!bg || /rgba\(0, 0, 0, 0\)|transparent/.test(bg))) {
      bg = getComputedStyle(el).backgroundColor;
      el = el.parentElement;
    }
    return (bg.match(/[\d.]+/g) || [237, 234, 235]).slice(0, 3).map((v) => v / 255);
  }

  function rain() {
    const vw = innerWidth, vh = innerHeight;
    const live = typeof window.adeiaRain3D === "function";
    const beads = sample(live);
    if (!beads.length) return false;

    /* The objects themselves go the instant their beads appear. */
    const vanish = () => {
      document.documentElement.classList.add("is-raining");
      for (const el of document.querySelectorAll("canvas.objects3d, .desk__hero, img[src*='/3d/icon-'], img[data-obj]")) {
        if (el.closest(".os-dock")) continue;
        hidden.push(el);
        el.style.visibility = "hidden";
      }
    };

    if (live) {
      if (window.adeiaRain3D(beads, { vw, vh, floor: vh - 8, bg: groundOf(document.body) })) { vanish(); return true; }
    }
    vanish();

    const cv = document.createElement("canvas");
    cv.className = "rain";
    cv.setAttribute("aria-hidden", "true");
    const dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = vw * dpr; cv.height = vh * dpr;
    document.body.append(cv);
    const g = cv.getContext("2d");
    g.scale(dpr, dpr);

    /* A highlight sprite laid over each bead's colour: a darker rim, a
       bright glint up and to the left. Drawn once. */
    const S = 64, hl = document.createElement("canvas");
    hl.width = hl.height = S;
    const h2 = hl.getContext("2d");
    let grad = h2.createRadialGradient(S / 2, S / 2, S * 0.18, S / 2, S / 2, S / 2);
    grad.addColorStop(0, "rgba(255,255,255,0)");
    grad.addColorStop(0.75, "rgba(0,0,30,0.12)");
    grad.addColorStop(1, "rgba(0,0,30,0.38)");
    h2.fillStyle = grad; h2.beginPath(); h2.arc(S / 2, S / 2, S / 2, 0, 7); h2.fill();
    grad = h2.createRadialGradient(S * 0.36, S * 0.32, 0, S * 0.36, S * 0.32, S * 0.2);
    grad.addColorStop(0, "rgba(255,255,255,0.95)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    h2.fillStyle = grad; h2.beginPath(); h2.arc(S / 2, S / 2, S / 2, 0, 7); h2.fill();

    const floor = vh - 8, G = 3400, splash = [];
    const t0 = performance.now();
    let last = t0;
    const frame = (now) => {
      if (!cv.isConnected) return;
      const el = now - t0, dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      g.clearRect(0, 0, vw, vh);
      for (const b of beads) {
        if (b.state === 0 && el > b.go) b.state = 1;
        if (b.state === 1) {
          b.vy += G * dt;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          if (b.y + b.rad >= floor) {
            b.y = floor - b.rad * 0.35;
            b.state = 2;
            const n = b.rad > 3 ? 2 : 1;
            for (let k = 0; k < n; k++) splash.push({ x: b.x, y: floor - 2, vx: (Math.random() - 0.5) * 260, vy: -(180 + Math.random() * 260), rad: b.rad * 0.35, c: b.c, life: 1 });
          }
        }
        if (b.state === 2) b.flat = Math.min(1, b.flat + dt * 7);
        // Falling beads stretch along their speed; landed ones spread flat.
        const stretch = b.state === 1 ? 1 + Math.min(b.vy / 1400, 0.9) : 1;
        const rx = b.rad * (1 + b.flat * 1.4) / Math.sqrt(stretch), ry = b.rad * stretch * (1 - b.flat * 0.65);
        const grow = b.state === 0 ? Math.min(1, el / 140) : 1;
        g.save();
        g.translate(b.x, b.y);
        g.scale(grow, grow);
        g.fillStyle = `rgba(${b.c},0.86)`;
        g.beginPath();
        g.ellipse(0, 0, rx, ry, 0, 0, 7);
        g.fill();
        g.drawImage(hl, -rx, -ry, rx * 2, ry * 2);
        g.restore();
      }
      for (const s of splash) {
        s.vy += G * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt * 2.4;
        if (s.life <= 0 || s.y > floor) continue;
        g.globalAlpha = s.life;
        g.fillStyle = `rgba(${s.c},0.9)`;
        g.beginPath(); g.arc(s.x, s.y, Math.max(0.6, s.rad), 0, 7); g.fill();
        g.drawImage(hl, s.x - s.rad, s.y - s.rad, s.rad * 2, s.rad * 2);
        g.globalAlpha = 1;
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    return true;
  }
})();
