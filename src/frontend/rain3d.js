/**
 * Adeia — the rain, as real liquid.
 *
 * transition.js samples every object on screen into beads (position, size,
 * colour) and hands them here. Each bead is a particle with gravity; the
 * liquid is the surface they make together, not the particles themselves:
 *
 *   1. Every particle splats a smooth kernel into a half-float field
 *      (additive), weighted with its colour.
 *   2. One full-screen pass thresholds the field into a surface. Beads that
 *      overlap fuse, and as they pull apart the surface necks and snaps the
 *      way water does, because that is what a metaball surface does.
 *   3. The surface is treated as a height field and lit like glass: a sharp
 *      key highlight and a softbox, Fresnel reflection of a studio, light
 *      through the body tinted by the object's colour (Beer's law, so thick
 *      parts are deeper), dark refracting rims, a caustic on the far side,
 *      and a soft shadow cast down and to the right on the desk.
 *
 * Exposes window.adeiaRain3D(beads, opts) → true if it is running. Anything
 * that throws (no WebGL2, no half-float targets) returns false and
 * transition.js falls back to its flat version.
 */

import * as THREE from "/vendor/three.module.min.js";

const FIELD_VS = `
  attribute vec3 aColor;
  attribute float aRad;
  uniform float uScale;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    gl_PointSize = aRad * 2.0 * 2.2 * uScale;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const FIELD_FS = `
  varying vec3 vColor;
  void main() {
    float q = length(gl_PointCoord - 0.5) * 2.0;
    if (q >= 1.0) discard;
    float k = 1.0 - q * q;
    float f = k * k * k;
    gl_FragColor = vec4(vColor * f, f);
  }`;

const SURFACE_VS = `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const SURFACE_FS = `
  precision highp float;
  uniform sampler2D uField;
  uniform vec2 uTexel;
  uniform vec3 uBg;
  varying vec2 vUv;
  const float T = 0.5;

  float H(vec2 uv) {
    float a = texture2D(uField, uv).a;
    return sqrt(clamp((a - T) / 1.8, 0.0, 1.0));
  }

  vec3 studio(vec3 r) {
    // A bright room above, a dim floor below, one long softbox overhead.
    vec3 c = mix(vec3(0.18, 0.19, 0.22), vec3(0.92, 0.93, 0.96), smoothstep(-0.4, 0.8, r.y));
    float box = smoothstep(0.55, 0.7, r.y) * smoothstep(0.75, 0.35, abs(r.x + 0.15));
    float rim = smoothstep(0.75, 0.95, -r.x) * 0.35;
    return c + box * 1.4 + rim;
  }

  void main() {
    vec4 F = texture2D(uField, vUv);
    float a = F.a;
    float w = max(fwidth(a), 1e-4);
    float inside = smoothstep(T - w, T + w, a);

    // The shadow: the same liquid, offset down-right, soft and tinted.
    vec4 S = texture2D(uField, vUv + vec2(-5.0, 7.0) * uTexel);
    float sh = smoothstep(T * 0.25, T * 1.3, S.a) * 0.26;
    vec3 sTint = S.a > 0.0 ? S.rgb / S.a : vec3(0.0);

    if (inside <= 0.0) {
      // Premultiplied: a darkening, faintly coloured by the liquid above.
      gl_FragColor = vec4(uBg * sTint * sh * 0.35, sh);
      return;
    }

    vec3 col = a > 0.0 ? F.rgb / a : vec3(0.5);
    float h = H(vUv);
    float dx = H(vUv + vec2(uTexel.x, 0.0)) - H(vUv - vec2(uTexel.x, 0.0));
    float dy = H(vUv + vec2(0.0, uTexel.y)) - H(vUv - vec2(0.0, uTexel.y));
    vec3 n = normalize(vec3(-dx * 7.0, -dy * 7.0, 1.0));
    vec3 V = vec3(0.0, 0.0, 1.0);
    float edge = 1.0 - n.z;

    // Light through the body: Beer's law in the object's colour.
    vec3 tint = clamp(col * 1.15, 0.02, 1.0);
    vec3 trans = uBg * pow(tint, vec3(0.3 + 1.25 * h));
    // Refraction at a curved edge shows the dark room, not the bright desk.
    trans *= mix(1.0, 0.18, smoothstep(0.15, 0.85, edge));

    // Caustic: light focused through the drop lands on its far side.
    vec2 Ld = normalize(vec2(-0.55, 0.7));
    float caus = pow(max(dot(normalize(n.xy + 1e-5), -Ld), 0.0), 2.0) * smoothstep(0.05, 0.6, edge) * (1.0 - smoothstep(0.6, 0.95, edge));
    trans += (tint * 0.9 + 0.25) * caus * 0.9;

    // Reflection of the studio, by Fresnel.
    vec3 r = reflect(-V, n);
    float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
    vec3 refl = studio(r);

    // Highlights: a hard key and a smaller fill from the right.
    vec3 L1 = normalize(vec3(-0.45, 0.62, 0.64));
    vec3 L2 = normalize(vec3(0.6, 0.2, 0.75));
    float s1 = pow(max(dot(n, normalize(L1 + V)), 0.0), 380.0) * 2.6;
    float s1b = pow(max(dot(n, normalize(L1 + V)), 0.0), 40.0) * 0.18;
    float s2 = pow(max(dot(n, normalize(L2 + V)), 0.0), 160.0) * 0.6;

    vec3 c = trans * (1.0 - fres) + refl * fres + vec3(s1 + s1b + s2);
    // Premultiplied; the rim fades into the shadow around it.
    gl_FragColor = vec4(mix(uBg * sTint * sh * 0.35, c, inside), mix(sh, 1.0, inside));
  }`;

/* One liquid: a canvas, a field target, the surface pass. `step(now)` is
   handed the particle arrays to fill each frame and returns how many are
   live; the engine splats and shades them. */
function liquid({ vw, vh, bg, cap, step }) {
  const canvas = document.createElement("canvas");
  canvas.className = "rain";
  canvas.setAttribute("aria-hidden", "true");
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: false });
  if (!renderer.capabilities.isWebGL2) { renderer.dispose(); throw new Error("webgl2"); }
  const dpr = Math.min(devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(dpr);
  renderer.setSize(vw, vh, false);
  renderer.setClearColor(0x000000, 0);

  const pos = new Float32Array(cap * 3), color = new Float32Array(cap * 3), rad = new Float32Array(cap);
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const radAttr = new THREE.BufferAttribute(rad, 1).setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(color, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("position", posAttr);
  geo.setAttribute("aRad", radAttr);
  geo.setAttribute("aColor", colAttr);

  const points = new THREE.Points(geo, new THREE.ShaderMaterial({
    vertexShader: FIELD_VS, fragmentShader: FIELD_FS,
    uniforms: { uScale: { value: dpr } },
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
  }));
  points.frustumCulled = false;
  const fieldScene = new THREE.Scene();
  fieldScene.add(points);
  const fieldCam = new THREE.OrthographicCamera(0, vw, vh, 0, -1, 1);

  const W = Math.round(vw * dpr), Hh = Math.round(vh * dpr);
  const target = new THREE.WebGLRenderTarget(W, Hh, { type: THREE.HalfFloatType, depthBuffer: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: SURFACE_VS, fragmentShader: SURFACE_FS,
    uniforms: {
      uField: { value: target.texture },
      uTexel: { value: new THREE.Vector2(1 / W, 1 / Hh) },
      uBg: { value: new THREE.Vector3(...bg) },
    },
    depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  }));
  quad.frustumCulled = false;
  const surfScene = new THREE.Scene();
  surfScene.add(quad);
  const surfCam = new THREE.Camera();

  const draw = (now) => {
    const n = step(now, pos, rad, color);
    geo.setDrawRange(0, n);
    posAttr.needsUpdate = radAttr.needsUpdate = colAttr.needsUpdate = true;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(fieldScene, fieldCam);
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(surfScene, surfCam);
  };
  draw(performance.now());
  document.body.append(canvas);
  const loop = (now) => {
    if (!canvas.isConnected) { renderer.dispose(); target.dispose(); return; }
    draw(now);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return canvas;
}

const rgb = (c) => c.split(",").map((v) => v / 255);

/* Leaving: the beads drip off their objects, fall, splash and pool. */
window.adeiaRain3D = (beads, { vw, vh, floor, bg }) => {
  try {
    const CAP = beads.length + 1800;
    const P = beads.map((b) => ({ ...b, g: 0.85 + Math.random() * 0.3, r0: b.rad, col: rgb(b.c) }));
    const G = 3200, t0 = performance.now();
    let last = t0;
    liquid({ vw, vh, bg, cap: CAP, step(now, pos, rad, color) {
      const el = now - t0, dt = Math.min(0.033, Math.max(0, now - last) / 1000);
      last = now;
      for (let i = 0; i < P.length; i++) {
        const b = P[i];
        if (b.state === 0 && el > b.go) b.state = 1;
        if (b.state === 1) {
          b.vy += G * b.g * dt;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          // Shed a touch of size as it falls: drops thin out from the mass.
          b.rad = Math.max(b.r0 * 0.78, b.rad - dt * b.r0 * 0.25);
          if (b.y + b.rad * 0.5 >= floor) {
            b.state = 2;
            b.y = floor - b.rad * 0.45;
            if (b.vy > 900 && P.length < CAP - 3 && Math.random() < 0.35) {
              for (let k = 0; k < 2; k++) {
                P.push({ x: b.x, y: floor - b.rad, vx: (Math.random() - 0.5) * 320, vy: -(200 + Math.random() * 320), rad: b.rad * 0.38, r0: b.rad * 0.38, g: 1, state: 3, life: 1, col: b.col });
              }
            }
            b.vx = (Math.random() - 0.5) * 140;
          }
        } else if (b.state === 2) {
          // On the floor: spreads, slides, and joins the pool.
          b.x += b.vx * dt;
          b.vx *= 1 - dt * 6;
          b.rad = Math.min(b.r0 * 1.35, b.rad + dt * b.r0 * 1.2);
          b.y = floor - b.rad * 0.45;
        } else if (b.state === 3) {
          b.vy += G * dt; b.x += b.vx * dt; b.y += b.vy * dt;
          b.life -= dt * 2.2;
          if (b.y >= floor - b.rad * 0.4) { b.y = floor - b.rad * 0.4; b.vy = 0; b.vx *= 0.8; }
          if (b.life <= 0) b.rad = Math.max(0, b.rad - dt * 20);
        }
        const grow = b.state === 0 ? Math.min(1, 0.7 + el / 200) : 1;
        pos[i * 3] = b.x;
        pos[i * 3 + 1] = vh - b.y;
        rad[i] = b.rad * grow;
        color.set(b.col, i * 3);
      }
      return P.length;
    } });
    return true;
  } catch (err) {
    console.warn("rain3d: falling back to the flat rain", err);
    return false;
  }
};

/* Arriving: the pool the last page left is on the floor of this one. Each
   bead leaps from it on a thrown arc, timed to land exactly on its place in
   an object, bottom rows first so the shape fills like a mould. Resolves
   when the shape is whole; the caller shows the real object and calls
   the returned fade. */
window.adeiaPour3D = (beads, { vw, vh, floor, bg }) => {
  try {
    const G = 3200, t0 = performance.now();
    const P = beads.map((b) => {
      const tf = 0.5 + Math.random() * 0.14;
      const x0 = b.x + (Math.random() - 0.5) * 90, y0 = floor - b.rad * 0.45;
      return {
        col: rgb(b.c), rad: b.rad, x0, y0, tx: b.x, ty: b.y, tf,
        vx: (b.x - x0) / tf, vy: (b.y - y0) / tf - 0.5 * G * tf,
        go: b.rise,
      };
    });
    const total = Math.max(...P.map((b) => b.go + b.tf * 1000)) + 90;
    let canvas;
    const done = new Promise((resolve) => {
      canvas = liquid({ vw, vh, bg, cap: P.length, step(now, pos, rad, color) {
        const el = now - t0;
        for (let i = 0; i < P.length; i++) {
          const b = P[i];
          const t = (el - b.go) / 1000;
          let x, y, r;
          if (t <= 0) {
            // Still in the pool: flat, spread, waiting its turn.
            x = b.x0; y = b.y0; r = b.rad * 1.3;
          } else if (t < b.tf) {
            x = b.x0 + b.vx * t;
            y = b.y0 + b.vy * t + 0.5 * G * t * t;
            r = b.rad * (1.3 - 0.45 * Math.min(1, t / 0.12) + 0.15 * (t / b.tf));
          } else {
            // Landed in its place; a little wobble as the surface settles.
            const k = Math.exp(-(t - b.tf) * 9);
            x = b.tx; y = b.ty + Math.sin((t - b.tf) * 30) * 2.5 * k; r = b.rad;
          }
          pos[i * 3] = x;
          pos[i * 3 + 1] = vh - y;
          rad[i] = r;
          color.set(b.col, i * 3);
        }
        if (el > total) resolve();
        return P.length;
      } });
    });
    const fade = () => {
      canvas.style.transition = "opacity 0.32s ease";
      canvas.style.opacity = "0";
      setTimeout(() => canvas.remove(), 400);
    };
    return done.then(() => fade);
  } catch (err) {
    console.warn("rain3d: no pour", err);
    return null;
  }
};
