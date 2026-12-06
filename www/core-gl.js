/**
 * Cali v1.6.9 — Brighter GPU WebGL Spherical Harmonics Core (#09) + HiDPI FUI HUD
 * Zero external 3D library dependencies. Runs natively on Android WebView, iOS WKWebView & PWA.
 */
(function () {
  "use strict";

  if (typeof CanvasRenderingContext2D !== "undefined" && !CanvasRenderingContext2D.prototype.roundRect) {
    CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
      const rad = Math.min(typeof r === "number" ? r : 0, Math.abs(w) / 2, Math.abs(h) / 2);
      this.moveTo(x + rad, y);
      this.arcTo(x + w, y, x + w, y + h, rad);
      this.arcTo(x + w, y + h, x, y + h, rad);
      this.arcTo(x, y + h, x, y, rad);
      this.arcTo(x, y, x + w, y, rad);
      this.closePath();
      return this;
    };
  }

  function hexRgb01(hex) {
    const h = String(hex || "#5B46C6").replace("#", "");
    const f = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    const n = parseInt(f, 16) || 0;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function rgbaHex(hex, a) {
    const [r, g, b] = hexRgb01(hex);
    return "rgba(" + Math.round(r * 255) + "," + Math.round(g * 255) + "," + Math.round(b * 255) + "," + Math.max(0, Math.min(1, a)) + ")";
  }

  function trunc(s, n) {
    const t = String(s || "");
    return t.length > n ? t.slice(0, n - 1) + "…" : t;
  }

  function seeded(i, salt) {
    const x = Math.sin((i + 1) * 127.1 + (salt || 0) * 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  function fibPoint(i, total, r) {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / Math.max(1, total));
    const th = Math.PI * (1 + Math.sqrt(5)) * i;
    return [Math.sin(phi) * Math.cos(th) * r, Math.cos(phi) * r, Math.sin(phi) * Math.sin(th) * r];
  }

  function buildMvp(aspect, rotY, rotX, camZ) {
    const fov = 44 * Math.PI / 180;
    const f = 1.0 / Math.tan(fov * 0.5);
    const near = 0.1, far = 20.0, nf = 1.0 / (near - far);
    const cY = Math.cos(rotY), sY = Math.sin(rotY), cX = Math.cos(rotX), sX = Math.sin(rotX);
    const mv = new Float32Array([
      cY,           sX * sY,       -cX * sY,      0,
      0,            cX,            sX,            0,
      sY,           -sX * cY,      cX * cY,       0,
      0,            0,             -camZ,         1
    ]);
    const proj = new Float32Array([
      f / aspect,   0,   0,                       0,
      0,            f,   0,                       0,
      0,            0,   (far + near) * nf,      -1,
      0,            0,   (2 * far * near) * nf,   0
    ]);
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          proj[0 * 4 + r] * mv[c * 4 + 0] +
          proj[1 * 4 + r] * mv[c * 4 + 1] +
          proj[2 * 4 + r] * mv[c * 4 + 2] +
          proj[3 * 4 + r] * mv[c * 4 + 3];
      }
    }
    return out;
  }

  function project3D(x, y, z, mvp, W, H) {
    const cx = mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12];
    const cy = mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13];
    const cw = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15];
    if (cw <= 0.05) return null;
    return { x: (cx / cw * 0.5 + 0.5) * W, y: (0.5 - cy / cw * 0.5) * H, w: cw };
  }

  // GPU Vertex Shader: Dual-Shell Bright Incandescent Nucleus + Spherical Harmonics Standing Waves
  const PART_VS = [
    "attribute vec3 aPos;",
    "attribute vec3 aMeta;", // x = size, y = phase, z = tier (0..1, >0.85 = bright inner nucleus)
    "uniform mat4 uMvp;",
    "uniform float uTime;",
    "uniform float uPulse;",
    "uniform float uDpr;",
    "varying float vAlpha;",
    "varying float vTier;",
    "void main() {",
    "  vec3 p = aPos;",
    "  float len = length(p) + 0.0001;",
    "  if (aMeta.z > 0.85) {",
    "    float br = 1.0 + sin(uTime * 2.6 + aMeta.y) * 0.075 + uPulse * 0.16;",
    "    p *= br;",
    "  } else {",
    "    float harm = sin(atan(p.z, p.x) * 4.0 + uTime * 1.8) * cos(acos(clamp(p.y / len, -1.0, 1.0)) * 5.0 - uTime * 1.4);",
    "    p += normalize(p) * harm * (0.085 + uPulse * 0.14);",
    "  }",
    "  vec4 clip = uMvp * vec4(p, 1.0);",
    "  gl_Position = clip;",
    "  float depth = max(0.38, clip.w);",
    "  gl_PointSize = clamp((aMeta.x * uDpr * 5.2) / depth, 1.4, 28.0);",
    "  float brightBoost = aMeta.z > 0.85 ? 1.28 : 1.05;",
    "  vAlpha = clamp((1.48 - depth * 0.22) * (0.62 + aMeta.z * 0.42) * brightBoost, 0.12, 1.0);",
    "  vTier = aMeta.z;",
    "}"
  ].join("\n");

  // GPU Fragment Shader: Boosted Optical Radiance & White-Hot Incandescent Core
  const PART_FS = [
    "#ifdef GL_FRAGMENT_PRECISION_HIGH",
    "precision highp float;",
    "#else",
    "precision mediump float;",
    "#endif",
    "uniform vec3 uPri;",
    "uniform vec3 uHi;",
    "uniform float uLight;",
    "uniform float uPulse;",
    "varying float vAlpha;",
    "varying float vTier;",
    "void main() {",
    "  vec2 d = gl_PointCoord - vec2(0.5);",
    "  float r2 = dot(d, d);",
    "  if (r2 > 0.25) discard;",
    "  float falloff = exp(-r2 * 11.0) * 1.18;",
    "  float core = exp(-r2 * 34.0) * 1.25;",
    "  vec3 hotCol = mix(vec3(1.0), uPri * 0.35, uLight);",
    "  vec3 col = mix(uPri, uHi, clamp(vTier * 1.15, 0.0, 1.0));",
    "  float hotMix = vTier > 0.85 ? clamp(0.45 + core * 0.75 + uPulse * 0.35, 0.0, 1.0) : clamp(core * 0.88 + uPulse * 0.38, 0.0, 1.0);",
    "  col = mix(col, hotCol, hotMix);",
    "  float alpha = clamp(falloff * vAlpha * (uLight > 0.5 ? 0.90 : 0.98), 0.0, 1.0);",
    "  gl_FragColor = vec4(col, alpha);",
    "}"
  ].join("\n");

  // Hardware 3D Meridian & Equator Containment Lines
  const LINE_VS = [
    "attribute vec3 aPos;",
    "attribute float aBright;",
    "uniform mat4 uMvp;",
    "varying float vBright;",
    "void main() {",
    "  vec4 clip = uMvp * vec4(aPos, 1.0);",
    "  gl_Position = clip;",
    "  vBright = aBright * clamp(1.4 - clip.w * 0.22, 0.16, 1.0);",
    "}"
  ].join("\n");

  const LINE_FS = [
    "#ifdef GL_FRAGMENT_PRECISION_HIGH",
    "precision highp float;",
    "#else",
    "precision mediump float;",
    "#endif",
    "uniform vec3 uPri;",
    "uniform vec3 uHi;",
    "uniform float uLight;",
    "varying float vBright;",
    "void main() {",
    "  vec3 hotCol = mix(vec3(1.0), uPri * 0.45, uLight);",
    "  vec3 col = mix(uPri, uHi, clamp(vBright, 0.0, 1.0));",
    "  col = mix(col, hotCol, clamp((vBright - 0.55) * 1.4, 0.0, 1.0));",
    "  gl_FragColor = vec4(col, clamp(vBright * (uLight > 0.5 ? 0.55 : 0.72), 0.05, 0.92));",
    "}"
  ].join("\n");

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return null;
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null;
  }

  let activeCleanup = null;

  function drawFuiBrackets(ctx, x, y, r, color, lw) {
    const s = Math.max(4, r * 0.42);
    ctx.strokeStyle = color;
    ctx.lineWidth = lw || 1.25;
    ctx.beginPath();
    ctx.moveTo(x - r, y - r + s); ctx.lineTo(x - r, y - r); ctx.lineTo(x - r + s, y - r);
    ctx.moveTo(x + r - s, y - r); ctx.lineTo(x + r, y - r); ctx.lineTo(x + r, y - r + s);
    ctx.moveTo(x - r, y + r - s); ctx.lineTo(x - r, y + r); ctx.lineTo(x - r + s, y + r);
    ctx.moveTo(x + r - s, y + r); ctx.lineTo(x + r, y + r); ctx.lineTo(x + r, y + r - s);
    ctx.stroke();
  }

  window.CaliHarmonicCore = {
    unmount() {
      if (typeof activeCleanup === "function") {
        try { activeCleanup(); } catch {}
        activeCleanup = null;
      }
    },

    mount(opts) {
      this.unmount();
      const o = opts || {};
      const container = o.container;
      const hudCanvas = o.hudCanvas;
      if (!container || !hudCanvas) return false;

      // Ensure a dedicated WebGL canvas sits cleanly underneath the HiDPI FUI HUD canvas
      let glCanvas = container.querySelector("#jarvis-core-gl");
      if (!glCanvas) {
        glCanvas = document.createElement("canvas");
        glCanvas.id = "jarvis-core-gl";
        glCanvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;z-index:1;";
        container.insertBefore(glCanvas, hudCanvas);
      }
      hudCanvas.style.position = "relative";
      hudCanvas.style.zIndex = "2";
      hudCanvas.style.background = "transparent";
      hudCanvas.style.touchAction = "none";

      const gl = glCanvas.getContext("webgl", { alpha: false, antialias: true, powerPreference: "high-performance" })
              || glCanvas.getContext("experimental-webgl", { alpha: false, antialias: true });
      if (!gl) {
        if (glCanvas.parentNode) glCanvas.remove();
        return false;
      }

      const partProg = createProgram(gl, PART_VS, PART_FS);
      const lineProg = createProgram(gl, LINE_VS, LINE_FS);
      if (!partProg || !lineProg) {
        if (glCanvas.parentNode) glCanvas.remove();
        return false;
      }

      // Build 5,800 GPU Particles: 1,600 Bright Incandescent Core Nucleus + 4,200 Spherical Harmonic Shell
      const CORE_COUNT = 1600;
      const SHELL_COUNT = 4200;
      const TOTAL = CORE_COUNT + SHELL_COUNT;
      const pPos = new Float32Array(TOTAL * 3);
      const pMeta = new Float32Array(TOTAL * 3);

      for (let i = 0; i < CORE_COUNT; i++) {
        const r = 0.04 + Math.pow(seeded(i, 11), 1.45) * 0.34;
        const [x, y, z] = fibPoint(i, CORE_COUNT, r);
        pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z;
        pMeta[i * 3] = 2.6 + (1.0 - r / 0.38) * 3.0; // larger glowing nucleus points
        pMeta[i * 3 + 1] = seeded(i, 12) * 6.283;
        pMeta[i * 3 + 2] = 0.88 + (1.0 - r / 0.38) * 0.12; // >0.85 triggers white-hot core shader tier
      }
      for (let j = 0; j < SHELL_COUNT; j++) {
        const idx = CORE_COUNT + j;
        const r = 0.64 + seeded(j, 21) * 0.36;
        const [x, y, z] = fibPoint(j, SHELL_COUNT, r);
        pPos[idx * 3] = x; pPos[idx * 3 + 1] = y; pPos[idx * 3 + 2] = z;
        pMeta[idx * 3] = 1.7 + seeded(j, 22) * 1.9;
        pMeta[idx * 3 + 1] = seeded(j, 23) * 6.283;
        pMeta[idx * 3 + 2] = 0.42 + seeded(j, 24) * 0.42;
      }

      const partPosBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, partPosBuf);
      gl.bufferData(gl.ARRAY_BUFFER, pPos, gl.STATIC_DRAW);

      const partMetaBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, partMetaBuf);
      gl.bufferData(gl.ARRAY_BUFFER, pMeta, gl.STATIC_DRAW);

      // Build Precision 3D Meridian & Latitude Containment Rings
      const lPos = [], lBri = [];
      const pushSeg = (x1, y1, z1, x2, y2, z2, b) => { lPos.push(x1, y1, z1, x2, y2, z2); lBri.push(b, b); };
      for (let m = 0; m < 6; m++) {
        const yaw = (m / 6) * Math.PI, cY = Math.cos(yaw), sY = Math.sin(yaw);
        const sub = 48;
        for (let k = 0; k < sub; k++) {
          const a0 = (k / sub) * Math.PI * 2, a1 = ((k + 1) / sub) * Math.PI * 2;
          const x0 = Math.cos(a0) * 0.98, y0 = Math.sin(a0) * 0.98;
          const x1 = Math.cos(a1) * 0.98, y1 = Math.sin(a1) * 0.98;
          pushSeg(x0 * cY, y0, -x0 * sY, x1 * cY, y1, -x1 * sY, 0.36);
        }
      }
      [-0.55, 0, 0.55].forEach((lat) => {
        const rad = Math.sqrt(Math.max(0.05, 0.98 * 0.98 - lat * lat));
        const sub = 48;
        for (let k = 0; k < sub; k++) {
          const a0 = (k / sub) * Math.PI * 2, a1 = ((k + 1) / sub) * Math.PI * 2;
          pushSeg(Math.cos(a0) * rad, lat, Math.sin(a0) * rad, Math.cos(a1) * rad, lat, Math.sin(a1) * rad, lat === 0 ? 0.58 : 0.30);
        }
      });

      const linePosBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, linePosBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lPos), gl.STATIC_DRAW);
      const lineBriBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, lineBriBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lBri), gl.STATIC_DRAW);
      const lineCount = lPos.length / 3;

      const hudCtx = hudCanvas.getContext("2d");
      const nodes = Array.isArray(o.nodes) ? o.nodes : [];
      const edges = Array.isArray(o.edges) ? o.edges : [];
      const st = {
        rotY: 0.35, rotX: 0.25, velY: 0.0028, velX: 0.0,
        zoom: 1.0, targetZoom: 1.0, pulse: 0.55,
        selectedId: null, dragging: false, dragMoved: false,
        lastX: 0, lastY: 0, downX: 0, downY: 0, pinchDist: 0
      };
      let hitNodes = [];
      let animT = 0;
      let rafId = 0;
      let alive = true;

      // Precompute 3D world positions for vault memories (Rules/Identity near bright inner core!)
      const worldMap = new Map();
      nodes.forEach((n, i) => {
        const isCore = n.category === "rules" || n.type === "standing_rule" || n.category === "identity";
        const rad = isCore ? 0.58 : (0.86 + (i % 3) * 0.07);
        worldMap.set(n.id, fibPoint(i, Math.max(1, nodes.length), rad));
      });

      const onDown = (e) => {
        const r = hudCanvas.getBoundingClientRect();
        st.dragging = true; st.dragMoved = false;
        st.lastX = st.downX = e.clientX - r.left;
        st.lastY = st.downY = e.clientY - r.top;
        try { hudCanvas.setPointerCapture(e.pointerId); } catch {}
      };
      const onMove = (e) => {
        if (!st.dragging) return;
        const r = hudCanvas.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        const dx = x - st.lastX, dy = y - st.lastY;
        if (Math.hypot(x - st.downX, y - st.downY) > 6) st.dragMoved = true;
        st.rotY += dx * 0.0085;
        st.rotX = Math.max(-1.25, Math.min(1.25, st.rotX + dy * 0.0075));
        st.velY = dx * 0.0065;
        st.velX = dy * 0.0055;
        st.lastX = x; st.lastY = y;
      };
      const onUp = (e) => {
        if (!st.dragging) return;
        const r = hudCanvas.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        const wasTap = !st.dragMoved;
        st.dragging = false;
        if (wasTap) {
          let picked = null, bestD = 9999;
          for (let i = hitNodes.length - 1; i >= 0; i--) {
            const h = hitNodes[i];
            const d = Math.hypot(x - h.x, y - h.y);
            if (d <= h.r && d < bestD) { bestD = d; picked = h.node; }
          }
          if (picked) {
            st.selectedId = picked.id;
            st.pulse = 1.0;
            if (typeof o.onSelectNode === "function") o.onSelectNode(picked.id);
          } else {
            st.selectedId = null;
          }
        }
      };
      const onWheel = (e) => {
        e.preventDefault();
        st.targetZoom = Math.max(0.65, Math.min(1.85, st.targetZoom - e.deltaY * 0.0008));
      };

      hudCanvas.addEventListener("pointerdown", onDown);
      hudCanvas.addEventListener("pointermove", onMove);
      hudCanvas.addEventListener("pointerup", onUp);
      hudCanvas.addEventListener("wheel", onWheel, { passive: false });

      if (o.zoomInBtn) o.zoomInBtn.onclick = () => { st.targetZoom = Math.min(1.85, st.targetZoom + 0.18); };
      if (o.zoomOutBtn) o.zoomOutBtn.onclick = () => { st.targetZoom = Math.max(0.65, st.targetZoom - 0.18); };
      if (o.resetBtn) o.resetBtn.onclick = () => {
        st.rotY = 0.35; st.rotX = 0.25; st.velY = 0.0028; st.velX = 0; st.targetZoom = 1.0; st.selectedId = null; st.pulse = 0.7;
      };

      function resize() {
        const rect = container.getBoundingClientRect();
        const W = Math.max(200, Math.round(rect.width || 360));
        const H = Math.max(260, Math.round(rect.height || 420));
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const tw = Math.round(W * dpr), th = Math.round(H * dpr);
        if (glCanvas.width !== tw || glCanvas.height !== th) {
          glCanvas.width = tw; glCanvas.height = th;
          gl.viewport(0, 0, tw, th);
        }
        if (hudCanvas.width !== tw || hudCanvas.height !== th) {
          hudCanvas.width = tw; hudCanvas.height = th;
        }
        hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { W, H, dpr };
      }

      const locPPos = gl.getAttribLocation(partProg, "aPos");
      const locPMeta = gl.getAttribLocation(partProg, "aMeta");
      const uPMvp = gl.getUniformLocation(partProg, "uMvp");
      const uPTime = gl.getUniformLocation(partProg, "uTime");
      const uPPulse = gl.getUniformLocation(partProg, "uPulse");
      const uPDpr = gl.getUniformLocation(partProg, "uDpr");
      const uPPri = gl.getUniformLocation(partProg, "uPri");
      const uPHi = gl.getUniformLocation(partProg, "uHi");
      const uPLight = gl.getUniformLocation(partProg, "uLight");

      const locLPos = gl.getAttribLocation(lineProg, "aPos");
      const locLBri = gl.getAttribLocation(lineProg, "aBright");
      const uLMvp = gl.getUniformLocation(lineProg, "uMvp");
      const uLPri = gl.getUniformLocation(lineProg, "uPri");
      const uLHi = gl.getUniformLocation(lineProg, "uHi");
      const uLLight = gl.getUniformLocation(lineProg, "uLight");

      function renderFrame() {
        if (!alive) return;
        if (typeof o.isActive === "function" && !o.isActive()) {
          window.CaliHarmonicCore.unmount();
          return;
        }
        if (!document.hidden) {
          const reduced = document.documentElement.getAttribute("data-reduced-motion") === "on";
          animT += reduced ? 0.004 : 0.016;
          if (!st.dragging) {
            st.rotY += reduced ? 0.0005 : st.velY;
            st.rotX = Math.max(-1.25, Math.min(1.25, st.rotX + st.velX));
            st.velY += (0.0026 - st.velY) * 0.04;
            st.velX *= 0.92;
          }
          st.zoom += (st.targetZoom - st.zoom) * 0.12;
          st.pulse *= 0.94;

          const { W, H, dpr } = resize();
          const pal = typeof o.getPalette === "function" ? o.getPalette() : { light: false, bg: "#06050B", pri: "#5B46C6", hi: "#8B7CF6", text: "#FFFFFF" };
          const isLight = Boolean(pal.light);
          const bgHex = isLight ? "#ECE9F6" : "#040308";
          const bgRgb = hexRgb01(bgHex);
          const priRgb = hexRgb01(pal.pri || "#5B46C6");
          const hiRgb = hexRgb01(pal.hi || "#8B7CF6");
          const camZ = 3.2 / Math.max(0.55, st.zoom);
          const mvp = buildMvp(W / H, st.rotY, st.rotX, camZ);

          // 1. WebGL GPU Pass
          gl.clearColor(bgRgb[0], bgRgb[1], bgRgb[2], 1.0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.disable(gl.DEPTH_TEST);
          gl.enable(gl.BLEND);
          if (isLight) gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          else gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

          // 1a. Hardware 3D Meridian Lines
          gl.useProgram(lineProg);
          gl.bindBuffer(gl.ARRAY_BUFFER, linePosBuf);
          gl.enableVertexAttribArray(locLPos);
          gl.vertexAttribPointer(locLPos, 3, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, lineBriBuf);
          gl.enableVertexAttribArray(locLBri);
          gl.vertexAttribPointer(locLBri, 1, gl.FLOAT, false, 0, 0);
          gl.uniformMatrix4fv(uLMvp, false, mvp);
          gl.uniform3fv(uLPri, priRgb);
          gl.uniform3fv(uLHi, hiRgb);
          gl.uniform1f(uLLight, isLight ? 1.0 : 0.0);
          gl.drawArrays(gl.LINES, 0, lineCount);

          // 1b. 5,800 Bright Spherical Harmonic + Nucleus GPU Particles
          gl.useProgram(partProg);
          gl.bindBuffer(gl.ARRAY_BUFFER, partPosBuf);
          gl.enableVertexAttribArray(locPPos);
          gl.vertexAttribPointer(locPPos, 3, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, partMetaBuf);
          gl.enableVertexAttribArray(locPMeta);
          gl.vertexAttribPointer(locPMeta, 3, gl.FLOAT, false, 0, 0);
          gl.uniformMatrix4fv(uPMvp, false, mvp);
          gl.uniform1f(uPTime, animT);
          gl.uniform1f(uPPulse, st.pulse);
          gl.uniform1f(uPDpr, dpr);
          gl.uniform3fv(uPPri, priRgb);
          gl.uniform3fv(uPHi, hiRgb);
          gl.uniform1f(uPLight, isLight ? 1.0 : 0.0);
          gl.drawArrays(gl.POINTS, 0, TOTAL);

          // 2. HiDPI Precision FUI HUD Pass (Bright Core Bloom + Anti-Collision Pills + Focus Fade)
          hudCtx.clearRect(0, 0, W, H);
          hitNodes = [];

          // Extra Luminous Center Core Halo (makes the core pop brightly!)
          const centerSp = project3D(0, 0, 0, mvp, W, H);
          if (centerSp) {
            const coreR = Math.min(W, H) * (0.21 + st.pulse * 0.05) * Math.min(1.25, st.zoom);
            const g = hudCtx.createRadialGradient(centerSp.x, centerSp.y, 2, centerSp.x, centerSp.y, coreR);
            g.addColorStop(0, rgbaHex(isLight ? pal.pri : "#FFFFFF", isLight ? 0.42 : 0.72));
            g.addColorStop(0.28, rgbaHex(pal.hi, isLight ? 0.22 : 0.44));
            g.addColorStop(0.65, rgbaHex(pal.pri, isLight ? 0.08 : 0.16));
            g.addColorStop(1, "rgba(0,0,0,0)");
            hudCtx.fillStyle = g;
            hudCtx.beginPath(); hudCtx.arc(centerSp.x, centerSp.y, coreR, 0, Math.PI * 2); hudCtx.fill();
          }

          // Perimeter Micro-Reticle Corners
          const pad = 12;
          hudCtx.strokeStyle = rgbaHex(pal.hi, isLight ? 0.22 : 0.18);
          hudCtx.lineWidth = 1;
          hudCtx.beginPath();
          hudCtx.moveTo(pad, pad + 11); hudCtx.lineTo(pad, pad); hudCtx.lineTo(pad + 11, pad);
          hudCtx.moveTo(W - pad - 11, pad); hudCtx.lineTo(W - pad, pad); hudCtx.lineTo(W - pad, pad + 11);
          hudCtx.moveTo(pad, H - pad - 11); hudCtx.lineTo(pad, H - pad); hudCtx.lineTo(pad + 11, H - pad);
          hudCtx.moveTo(W - pad - 11, H - pad); hudCtx.lineTo(W - pad, H - pad); hudCtx.lineTo(W - pad, H - pad - 11);
          hudCtx.stroke();

          // Project Vault Memory Nodes
          const projected = [];
          const projMap = new Map();
          nodes.slice(0, 36).forEach((n) => {
            const wp = worldMap.get(n.id);
            if (!wp) return;
            const sp = project3D(wp[0], wp[1], wp[2], mvp, W, H);
            if (sp) { const entry = { n, sp }; projected.push(entry); projMap.set(n.id, entry); }
          });

          // Focus-linked neighbors
          const focusLinks = new Set();
          if (st.selectedId) {
            edges.forEach((e) => {
              if (e.source_id === st.selectedId) focusLinks.add(e.target_id);
              else if (e.target_id === st.selectedId) focusLinks.add(e.source_id);
            });
            const srcE = projMap.get(st.selectedId);
            if (srcE) {
              focusLinks.forEach((lid) => {
                const dstE = projMap.get(lid);
                if (!dstE) return;
                hudCtx.strokeStyle = rgbaHex(pal.hi, 0.62);
                hudCtx.lineWidth = 1.2;
                hudCtx.beginPath(); hudCtx.moveTo(srcE.sp.x, srcE.sp.y); hudCtx.lineTo(dstE.sp.x, dstE.sp.y); hudCtx.stroke();
              });
            }
          }

          projected.sort((a, b) => b.sp.w - a.sp.w);
          const placed = [];
          const overlaps = (x, y, w, h) => placed.some((b) => !(x + w < b.x || x > b.x + b.w || y + h < b.y || y > b.y + b.h));

          projected.forEach(({ n, sp }) => {
            const isFocus = st.selectedId === n.id;
            const isLinked = st.selectedId && focusLinks.has(n.id);
            const dimmed = Boolean(st.selectedId) && !isFocus && !isLinked;
            const depthF = Math.max(0.24, Math.min(1.0, (4.2 - sp.w) / 2.1));
            const alpha = dimmed ? 0.14 : (isFocus ? 1.0 : depthF);
            const rad = (isFocus ? 5.8 : 3.6) * (0.78 + depthF * 0.35);

            if (isFocus || isLinked) {
              drawFuiBrackets(hudCtx, sp.x, sp.y, rad + (isFocus ? 7 : 5), rgbaHex(isFocus ? (isLight ? pal.pri : "#FFFFFF") : pal.hi, 0.92), isFocus ? 1.4 : 1.0);
            }
            if (n.scope === "shared") {
              hudCtx.strokeStyle = rgbaHex(pal.hi, alpha * 0.85);
              hudCtx.setLineDash([2, 2]); hudCtx.lineWidth = 1;
              hudCtx.beginPath(); hudCtx.arc(sp.x, sp.y, rad + 3.5, 0, Math.PI * 2); hudCtx.stroke();
              hudCtx.setLineDash([]);
            }
            hudCtx.fillStyle = rgbaHex(isFocus ? (isLight ? pal.pri : "#FFFFFF") : pal.hi, alpha);
            hudCtx.beginPath(); hudCtx.arc(sp.x, sp.y, rad, 0, Math.PI * 2); hudCtx.fill();

            const showLbl = isFocus || isLinked || (depthF > 0.54 && !dimmed);
            if (showLbl) {
              const lbl = trunc(n.value || n.key || "Memory", isFocus ? 18 : 13);
              hudCtx.font = (isFocus ? "600 9.5px" : "500 8.5px") + " Poppins, system-ui, sans-serif";
              const tw = hudCtx.measureText(lbl).width;
              const pw = tw + 13, ph = 18;
              const px = Math.max(8, Math.min(W - pw - 8, sp.x - pw * 0.5));
              const py = Math.max(48, Math.min(H - ph - 44, sp.y - rad - ph - 5));
              if (isFocus || !overlaps(px - 3, py - 2, pw + 6, ph + 4)) {
                placed.push({ x: px, y: py, w: pw, h: ph });
                hudCtx.strokeStyle = rgbaHex(pal.hi, alpha * 0.55);
                hudCtx.lineWidth = 0.8;
                hudCtx.beginPath(); hudCtx.moveTo(sp.x, sp.y - rad - 1); hudCtx.lineTo(sp.x, py + ph); hudCtx.stroke();
                hudCtx.fillStyle = isLight ? "rgba(255,255,255,0.92)" : "rgba(8,8,14,0.88)";
                hudCtx.strokeStyle = rgbaHex(isFocus ? pal.hi : pal.pri, isFocus ? 0.92 : 0.36);
                hudCtx.lineWidth = isFocus ? 1.2 : 0.85;
                hudCtx.beginPath(); hudCtx.roundRect(px, py, pw, ph, 6); hudCtx.fill(); hudCtx.stroke();
                hudCtx.fillStyle = pal.text || (isLight ? "#14131C" : "#FFFFFF");
                hudCtx.textAlign = "center";
                hudCtx.textBaseline = "middle";
                hudCtx.fillText(lbl, px + pw * 0.5, py + ph * 0.5 + 0.5);
              }
            }
            hitNodes.push({ id: n.id, x: sp.x, y: sp.y, r: Math.max(20, rad + 11), node: n });
          });
        }
        rafId = requestAnimationFrame(renderFrame);
      }

      activeCleanup = () => {
        alive = false;
        cancelAnimationFrame(rafId);
        hudCanvas.removeEventListener("pointerdown", onDown);
        hudCanvas.removeEventListener("pointermove", onMove);
        hudCanvas.removeEventListener("pointerup", onUp);
        hudCanvas.removeEventListener("wheel", onWheel);
        try {
          const ext = gl.getExtension("WEBGL_lose_context");
          if (ext) ext.loseContext();
        } catch {}
        if (glCanvas && glCanvas.parentNode) glCanvas.remove();
      };

      renderFrame();
      return true;
    }
  };
})();
