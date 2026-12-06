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
    return t.length > n ? t.slice(0, n - 1) + "\u2026" : t;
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
    const near = 0.1, far = 24.0, nf = 1.0 / (near - far);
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

  const PART_VS = [
    "attribute vec3 aPos;",
    "attribute vec3 aMeta;",
    "uniform mat4 uMvp;",
    "uniform float uTime;",
    "uniform float uPulse;",
    "uniform float uDpr;",
    "uniform float uCamZ;",
    "varying float vAlpha;",
    "varying float vTier;",
    "void main() {",
    "  vec3 p = aPos;",
    "  float len = length(p) + 0.0001;",
    "  if (aMeta.z > 0.85) {",
    "    float br = 1.0 + sin(uTime * 2.4 + aMeta.y) * 0.065 + uPulse * 0.18;",
    "    p *= br;",
    "  } else {",
    "    float harm = sin(atan(p.z, p.x) * 4.0 + uTime * 1.7) * cos(acos(clamp(p.y / len, -1.0, 1.0)) * 5.0 - uTime * 1.3);",
    "    p += normalize(p) * harm * (0.08 + uPulse * 0.16);",
    "  }",
    "  vec4 clip = uMvp * vec4(p, 1.0);",
    "  gl_Position = clip;",
    "  float relZ = clip.w - uCamZ;",
    "  float front = clamp(0.72 - relZ * 0.34, 0.28, 1.0);",
    "  float sizeScale = 3.25 / max(0.9, uCamZ);",
    "  gl_PointSize = clamp((aMeta.x * uDpr * (5.2 + sizeScale * 1.1)) / max(0.55, clip.w * 0.32), 1.8, 24.0);",
    "  vAlpha = clamp(front * (0.52 + aMeta.z * 0.44), 0.20, 1.0);",
    "  vTier = aMeta.z;",
    "}"
  ].join("\n");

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
    "uniform float uSoft;",
    "varying float vAlpha;",
    "varying float vTier;",
    "void main() {",
    "  vec2 d = gl_PointCoord - vec2(0.5);",
    "  float r2 = dot(d, d);",
    "  if (r2 > 0.25) discard;",
    "  float falloff = exp(-r2 * 10.5);",
    "  float core = exp(-r2 * 32.0);",
    "  vec3 hotCol = mix(vec3(1.0), uPri * 0.35, uLight);",
    "  vec3 col = mix(uPri, uHi, clamp(vTier * 1.1, 0.0, 1.0));",
    "  float hotMix = vTier > 0.85 ? clamp(0.36 + core * 0.58 + uPulse * 0.28, 0.0, 1.0) : clamp(core * 0.52 + uPulse * 0.25, 0.0, 1.0);",
    "  col = mix(col, hotCol, hotMix);",
    "  float alpha = clamp(falloff * vAlpha * uSoft, 0.0, 0.96);",
    "  gl_FragColor = vec4(col, alpha);",
    "}"
  ].join("\n");

  const LINE_VS = [
    "attribute vec3 aPos;",
    "attribute float aBright;",
    "uniform mat4 uMvp;",
    "uniform float uCamZ;",
    "varying float vBright;",
    "void main() {",
    "  vec4 clip = uMvp * vec4(aPos, 1.0);",
    "  gl_Position = clip;",
    "  float relZ = clip.w - uCamZ;",
    "  float front = clamp(0.74 - relZ * 0.34, 0.26, 1.0);",
    "  vBright = aBright * front;",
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
    "uniform float uAlphaScale;",
    "varying float vBright;",
    "void main() {",
    "  vec3 col = mix(uPri, uHi, clamp(vBright * 1.2, 0.0, 1.0));",
    "  gl_FragColor = vec4(col, clamp(vBright * uAlphaScale, 0.08, 0.72));",
    "}"
  ].join("\n");

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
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

  function createCoreGeometry(gl, coreCount, shellCount) {
    const total = coreCount + shellCount;
    const pPos = new Float32Array(total * 3);
    const pMeta = new Float32Array(total * 3);
    for (let i = 0; i < coreCount; i++) {
      const r = 0.04 + Math.pow(seeded(i, 11), 1.45) * 0.32;
      const [x, y, z] = fibPoint(i, coreCount, r);
      pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z;
      pMeta[i * 3] = 2.3 + (1.0 - r / 0.36) * 2.4;
      pMeta[i * 3 + 1] = seeded(i, 12) * 6.283;
      pMeta[i * 3 + 2] = 0.88 + (1.0 - r / 0.36) * 0.12;
    }
    for (let j = 0; j < shellCount; j++) {
      const idx = coreCount + j;
      const r = 0.66 + seeded(j, 21) * 0.34;
      const [x, y, z] = fibPoint(j, shellCount, r);
      pPos[idx * 3] = x; pPos[idx * 3 + 1] = y; pPos[idx * 3 + 2] = z;
      pMeta[idx * 3] = 1.65 + seeded(j, 22) * 1.65;
      pMeta[idx * 3 + 1] = seeded(j, 23) * 6.283;
      pMeta[idx * 3 + 2] = 0.42 + seeded(j, 24) * 0.40;
    }

    const partPosBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, partPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, pPos, gl.STATIC_DRAW);
    const partMetaBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, partMetaBuf);
    gl.bufferData(gl.ARRAY_BUFFER, pMeta, gl.STATIC_DRAW);

    const lPos = [], lBri = [];
    const pushSeg = (x1, y1, z1, x2, y2, z2, b) => { lPos.push(x1, y1, z1, x2, y2, z2); lBri.push(b, b); };
    for (let m = 0; m < 6; m++) {
      const yaw = (m / 6) * Math.PI, cY = Math.cos(yaw), sY = Math.sin(yaw);
      for (let k = 0; k < 44; k++) {
        const a0 = (k / 44) * Math.PI * 2, a1 = ((k + 1) / 44) * Math.PI * 2;
        const x0 = Math.cos(a0) * 0.98, y0 = Math.sin(a0) * 0.98;
        const x1 = Math.cos(a1) * 0.98, y1 = Math.sin(a1) * 0.98;
        pushSeg(x0 * cY, y0, -x0 * sY, x1 * cY, y1, -x1 * sY, 0.42);
      }
    }
    [-0.55, 0, 0.55].forEach((lat) => {
      const rad = Math.sqrt(Math.max(0.05, 0.98 * 0.98 - lat * lat));
      for (let k = 0; k < 44; k++) {
        const a0 = (k / 44) * Math.PI * 2, a1 = ((k + 1) / 44) * Math.PI * 2;
        pushSeg(Math.cos(a0) * rad, lat, Math.sin(a0) * rad, Math.cos(a1) * rad, lat, Math.sin(a1) * rad, lat === 0 ? 0.62 : 0.34);
      }
    });

    const linePosBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, linePosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lPos), gl.STATIC_DRAW);
    const lineBriBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, lineBriBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lBri), gl.STATIC_DRAW);
    return { partPosBuf, partMetaBuf, total, linePosBuf, lineBriBuf, lineCount: lPos.length / 3 };
  }

  function drawFuiBrackets(ctx, x, y, r, color, lw) {
    const s = Math.max(4, r * 0.44);
    ctx.strokeStyle = color;
    ctx.lineWidth = lw || 1.35;
    ctx.beginPath();
    ctx.moveTo(x - r, y - r + s); ctx.lineTo(x - r, y - r); ctx.lineTo(x - r + s, y - r);
    ctx.moveTo(x + r - s, y - r); ctx.lineTo(x + r, y - r); ctx.lineTo(x + r, y - r + s);
    ctx.moveTo(x - r, y + r - s); ctx.lineTo(x - r, y + r); ctx.lineTo(x - r + s, y + r);
    ctx.moveTo(x + r - s, y + r); ctx.lineTo(x + r, y + r); ctx.lineTo(x + r, y + r - s);
    ctx.stroke();
  }

  let activeCleanup = null;
  let livingInst = null;

  window.CaliHarmonicCore = {
    unmount() {
      if (typeof activeCleanup === "function") {
        try { activeCleanup(); } catch {}
        activeCleanup = null;
      }
    },

    unmountLiving() {
      if (livingInst) {
        try {
          const ext = livingInst.gl && livingInst.gl.getExtension("WEBGL_lose_context");
          if (ext) ext.loseContext();
        } catch {}
        if (livingInst.glCanvas && livingInst.glCanvas.parentNode) livingInst.glCanvas.remove();
        livingInst = null;
      }
    },

    syncLiving(targetCanvas, opts) {
      const o = opts || {};
      if (!targetCanvas || !targetCanvas.parentElement) {
        this.unmountLiving();
        return false;
      }
      const parent = targetCanvas.parentElement;
      if (livingInst && livingInst.targetCanvas !== targetCanvas) {
        this.unmountLiving();
      }
      if (!livingInst) {
        const glCanvas = document.createElement("canvas");
        glCanvas.className = "cali-living-gl";
        glCanvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;z-index:0;";
        if (getComputedStyle(parent).position === "static") parent.style.position = "relative";
        parent.insertBefore(glCanvas, targetCanvas);
        const gl = glCanvas.getContext("webgl", { alpha: true, antialias: true, powerPreference: "high-performance" })
                || glCanvas.getContext("experimental-webgl", { alpha: true, antialias: true });
        if (!gl) { glCanvas.remove(); return false; }
        const partProg = createProgram(gl, PART_VS, PART_FS);
        const lineProg = createProgram(gl, LINE_VS, LINE_FS);
        if (!partProg || !lineProg) { glCanvas.remove(); return false; }
        const geo = createCoreGeometry(gl, 1200, 3000);
        livingInst = { targetCanvas, glCanvas, gl, partProg, lineProg, geo, rotY: 0.35 };
      }

      const inst = livingInst;
      const rect = parent.getBoundingClientRect();
      const W = Math.max(120, Math.round(rect.width || 320));
      const H = Math.max(120, Math.round(rect.height || 240));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const tw = Math.round(W * dpr), th = Math.round(H * dpr);
      if (inst.glCanvas.width !== tw || inst.glCanvas.height !== th) {
        inst.glCanvas.width = tw; inst.glCanvas.height = th;
        inst.gl.viewport(0, 0, tw, th);
      }

      const gl = inst.gl;
      const pal = o.palette || { light: false, pri: "#5B46C6", hi: "#8B7CF6" };
      const isLight = Boolean(pal.light);
      const priRgb = hexRgb01(pal.pri || "#5B46C6");
      const hiRgb = hexRgb01(pal.hi || "#8B7CF6");
      const energy = Number(o.energy || 0);
      const ptrX = Number(o.ptrX || 0), ptrY = Number(o.ptrY || 0);
      const t = Number(o.time || 0);
      inst.rotY = t * 0.28 + ptrX * 1.4;
      const rotX = 0.26 + ptrY * 0.9;
      const camZ = 2.95;
      const mvp = buildMvp(W / H, inst.rotY, rotX, camZ);

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      if (isLight) gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      else gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

      gl.useProgram(inst.lineProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, inst.geo.linePosBuf);
      const lp = gl.getAttribLocation(inst.lineProg, "aPos");
      gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, inst.geo.lineBriBuf);
      const lb = gl.getAttribLocation(inst.lineProg, "aBright");
      gl.enableVertexAttribArray(lb); gl.vertexAttribPointer(lb, 1, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(gl.getUniformLocation(inst.lineProg, "uMvp"), false, mvp);
      gl.uniform1f(gl.getUniformLocation(inst.lineProg, "uCamZ"), camZ);
      gl.uniform3fv(gl.getUniformLocation(inst.lineProg, "uPri"), priRgb);
      gl.uniform3fv(gl.getUniformLocation(inst.lineProg, "uHi"), hiRgb);
      gl.uniform1f(gl.getUniformLocation(inst.lineProg, "uLight"), isLight ? 1.0 : 0.0);
      gl.uniform1f(gl.getUniformLocation(inst.lineProg, "uAlphaScale"), isLight ? 0.44 : 0.50);
      gl.drawArrays(gl.LINES, 0, inst.geo.lineCount);

      gl.useProgram(inst.partProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, inst.geo.partPosBuf);
      const pp = gl.getAttribLocation(inst.partProg, "aPos");
      gl.enableVertexAttribArray(pp); gl.vertexAttribPointer(pp, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, inst.geo.partMetaBuf);
      const pm = gl.getAttribLocation(inst.partProg, "aMeta");
      gl.enableVertexAttribArray(pm); gl.vertexAttribPointer(pm, 3, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(gl.getUniformLocation(inst.partProg, "uMvp"), false, mvp);
      gl.uniform1f(gl.getUniformLocation(inst.partProg, "uTime"), t);
      gl.uniform1f(gl.getUniformLocation(inst.partProg, "uPulse"), Math.min(1.4, energy));
      gl.uniform1f(gl.getUniformLocation(inst.partProg, "uDpr"), dpr);
      gl.uniform1f(gl.getUniformLocation(inst.partProg, "uCamZ"), camZ);
      gl.uniform3fv(gl.getUniformLocation(inst.partProg, "uPri"), priRgb);
      gl.uniform3fv(gl.getUniformLocation(inst.partProg, "uHi"), hiRgb);
      gl.uniform1f(gl.getUniformLocation(inst.partProg, "uLight"), isLight ? 1.0 : 0.0);
      gl.uniform1f(gl.getUniformLocation(inst.partProg, "uSoft"), isLight ? 0.72 : 0.85);
      gl.drawArrays(gl.POINTS, 0, inst.geo.total);
      return true;
    },

    mount(opts) {
      this.unmount();
      const o = opts || {};
      const container = o.container;
      const hudCanvas = o.hudCanvas;
      if (!container || !hudCanvas) return false;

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
      if (!gl) { if (glCanvas.parentNode) glCanvas.remove(); return false; }

      const partProg = createProgram(gl, PART_VS, PART_FS);
      const lineProg = createProgram(gl, LINE_VS, LINE_FS);
      if (!partProg || !lineProg) { if (glCanvas.parentNode) glCanvas.remove(); return false; }

      const CORE_COUNT = 1600;
      const SHELL_COUNT = 4200;
      const geo = createCoreGeometry(gl, CORE_COUNT, SHELL_COUNT);

      const hudCtx = hudCanvas.getContext("2d");
      const nodes = Array.isArray(o.nodes) ? o.nodes : [];
      const edges = Array.isArray(o.edges) ? o.edges : [];
      const st = {
        rotY: 0.35, rotX: 0.25, velY: 0.0024, velX: 0.0,
        zoom: 1.0, targetZoom: 1.0, pulse: 0.45,
        selectedId: null, dragMoved: false,
        lastX: 0, lastY: 0, downX: 0, downY: 0, prevPinchDist: 0
      };
      const pointers = new Map();
      let hitNodes = [];
      let animT = 0, rafId = 0, alive = true;

      const worldMap = new Map();
      nodes.forEach((n, i) => {
        const isCore = n.category === "rules" || n.type === "standing_rule" || n.category === "identity";
        const rad = isCore ? 0.62 : (0.88 + (i % 3) * 0.08);
        worldMap.set(n.id, fibPoint(i, Math.max(1, nodes.length), rad));
      });

      function getPinchDistance() {
        const arr = Array.from(pointers.values());
        if (arr.length < 2) return 0;
        return Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y);
      }

      const onDown = (e) => {
        const r = hudCanvas.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        pointers.set(e.pointerId, { x, y });
        try { hudCanvas.setPointerCapture(e.pointerId); } catch {}
        if (pointers.size === 1) {
          st.dragMoved = false;
          st.lastX = st.downX = x;
          st.lastY = st.downY = y;
          st.prevPinchDist = 0;
        } else if (pointers.size === 2) {
          st.dragMoved = true;
          st.prevPinchDist = getPinchDistance();
        }
      };

      const onMove = (e) => {
        if (!pointers.has(e.pointerId)) return;
        const r = hudCanvas.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        pointers.set(e.pointerId, { x, y });
        if (pointers.size >= 2) {
          const d = getPinchDistance();
          if (st.prevPinchDist > 12 && d > 12) {
            st.targetZoom = Math.max(0.55, Math.min(3.0, st.targetZoom * (d / st.prevPinchDist)));
          }
          st.prevPinchDist = d;
          st.dragMoved = true;
          return;
        }
        const dx = x - st.lastX, dy = y - st.lastY;
        if (Math.hypot(x - st.downX, y - st.downY) > 6) st.dragMoved = true;
        st.rotY += dx * 0.0085;
        st.rotX = Math.max(-1.25, Math.min(1.25, st.rotX + dy * 0.0075));
        st.velY = dx * 0.0065;
        st.velX = dy * 0.0055;
        st.lastX = x; st.lastY = y;
      };

      const onUp = (e) => {
        const wasSingleTap = pointers.size === 1 && !st.dragMoved;
        const r = hudCanvas.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        pointers.delete(e.pointerId);
        if (pointers.size < 2) st.prevPinchDist = 0;
        if (pointers.size === 1) {
          const rem = Array.from(pointers.values())[0];
          st.lastX = rem.x; st.lastY = rem.y;
        }
        if (wasSingleTap) {
          let picked = null, bestD = 9999;
          for (let i = hitNodes.length - 1; i >= 0; i--) {
            const h = hitNodes[i];
            const d = Math.hypot(x - h.x, y - h.y);
            if (d <= h.r && d < bestD) { bestD = d; picked = h.node; }
          }
          if (picked) {
            st.selectedId = picked.id;
            st.pulse = 0.9;
            if (typeof o.onSelectNode === "function") o.onSelectNode(picked.id);
          } else {
            st.selectedId = null;
          }
        }
      };

      const onWheel = (e) => {
        e.preventDefault();
        st.targetZoom = Math.max(0.55, Math.min(3.0, st.targetZoom - e.deltaY * 0.001));
      };

      hudCanvas.addEventListener("pointerdown", onDown);
      hudCanvas.addEventListener("pointermove", onMove);
      hudCanvas.addEventListener("pointerup", onUp);
      hudCanvas.addEventListener("pointercancel", onUp);
      hudCanvas.addEventListener("wheel", onWheel, { passive: false });

      if (o.zoomInBtn) o.zoomInBtn.onclick = () => { st.targetZoom = Math.min(3.0, st.targetZoom + 0.25); };
      if (o.zoomOutBtn) o.zoomOutBtn.onclick = () => { st.targetZoom = Math.max(0.55, st.targetZoom - 0.25); };
      if (o.resetBtn) o.resetBtn.onclick = () => {
        st.rotY = 0.35; st.rotX = 0.25; st.velY = 0.0024; st.velX = 0; st.targetZoom = 1.0; st.selectedId = null; st.pulse = 0.6;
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
      const uPCamZ = gl.getUniformLocation(partProg, "uCamZ");
      const uPPri = gl.getUniformLocation(partProg, "uPri");
      const uPHi = gl.getUniformLocation(partProg, "uHi");
      const uPLight = gl.getUniformLocation(partProg, "uLight");
      const uPSoft = gl.getUniformLocation(partProg, "uSoft");

      const locLPos = gl.getAttribLocation(lineProg, "aPos");
      const locLBri = gl.getAttribLocation(lineProg, "aBright");
      const uLMvp = gl.getUniformLocation(lineProg, "uMvp");
      const uLCamZ = gl.getUniformLocation(lineProg, "uCamZ");
      const uLPri = gl.getUniformLocation(lineProg, "uPri");
      const uLHi = gl.getUniformLocation(lineProg, "uHi");
      const uLLight = gl.getUniformLocation(lineProg, "uLight");
      const uLAlpha = gl.getUniformLocation(lineProg, "uAlphaScale");

      function renderFrame() {
        if (!alive) return;
        if (typeof o.isActive === "function" && !o.isActive()) {
          window.CaliHarmonicCore.unmount();
          return;
        }
        if (!document.hidden) {
          const reduced = document.documentElement.getAttribute("data-reduced-motion") === "on";
          animT += reduced ? 0.004 : 0.016;
          if (pointers.size === 0) {
            st.rotY += reduced ? 0.0005 : st.velY;
            st.rotX = Math.max(-1.25, Math.min(1.25, st.rotX + st.velX));
            st.velY += (0.0022 - st.velY) * 0.04;
            st.velX *= 0.92;
          }
          st.zoom += (st.targetZoom - st.zoom) * 0.14;
          st.pulse *= 0.94;

          const { W, H, dpr } = resize();
          const pal = typeof o.getPalette === "function" ? o.getPalette() : { light: false, bg: "#06050B", pri: "#5B46C6", hi: "#8B7CF6", text: "#FFFFFF" };
          const isLight = Boolean(pal.light);
          const bgHex = isLight ? "#ECE9F6" : "#040308";
          const bgRgb = hexRgb01(bgHex);
          const priRgb = hexRgb01(pal.pri || "#5B46C6");
          const hiRgb = hexRgb01(pal.hi || "#8B7CF6");
          const aspect = W / H;
          const baseCamZ = aspect < 0.78 ? 3.55 : 3.2;
          const camZ = baseCamZ / Math.max(0.5, st.zoom);
          const mvp = buildMvp(aspect, st.rotY, st.rotX, camZ);

          gl.clearColor(bgRgb[0], bgRgb[1], bgRgb[2], 1.0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.disable(gl.DEPTH_TEST);
          gl.enable(gl.BLEND);
          if (isLight) gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          else gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

          gl.useProgram(lineProg);
          gl.bindBuffer(gl.ARRAY_BUFFER, geo.linePosBuf);
          gl.enableVertexAttribArray(locLPos); gl.vertexAttribPointer(locLPos, 3, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, geo.lineBriBuf);
          gl.enableVertexAttribArray(locLBri); gl.vertexAttribPointer(locLBri, 1, gl.FLOAT, false, 0, 0);
          gl.uniformMatrix4fv(uLMvp, false, mvp);
          gl.uniform1f(uLCamZ, camZ);
          gl.uniform3fv(uLPri, priRgb);
          gl.uniform3fv(uLHi, hiRgb);
          gl.uniform1f(uLLight, isLight ? 1.0 : 0.0);
          gl.uniform1f(uLAlpha, isLight ? 0.36 : 0.42);
          gl.drawArrays(gl.LINES, 0, geo.lineCount);

          gl.useProgram(partProg);
          gl.bindBuffer(gl.ARRAY_BUFFER, geo.partPosBuf);
          gl.enableVertexAttribArray(locPPos); gl.vertexAttribPointer(locPPos, 3, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, geo.partMetaBuf);
          gl.enableVertexAttribArray(locPMeta); gl.vertexAttribPointer(locPMeta, 3, gl.FLOAT, false, 0, 0);
          gl.uniformMatrix4fv(uPMvp, false, mvp);
          gl.uniform1f(uPTime, animT);
          gl.uniform1f(uPPulse, st.pulse);
          gl.uniform1f(uPDpr, dpr);
          gl.uniform1f(uPCamZ, camZ);
          gl.uniform3fv(uPPri, priRgb);
          gl.uniform3fv(uPHi, hiRgb);
          gl.uniform1f(uPLight, isLight ? 1.0 : 0.0);
          gl.uniform1f(uPSoft, isLight ? 0.62 : 0.72);
          gl.drawArrays(gl.POINTS, 0, geo.total);

          hudCtx.clearRect(0, 0, W, H);
          hitNodes = [];

          const centerSp = project3D(0, 0, 0, mvp, W, H);
          if (centerSp) {
            const coreR = Math.min(W, H) * (0.19 + st.pulse * 0.05) * Math.min(1.25, st.zoom);
            const g = hudCtx.createRadialGradient(centerSp.x, centerSp.y, 2, centerSp.x, centerSp.y, coreR);
            g.addColorStop(0, rgbaHex(isLight ? pal.pri : "#FFFFFF", isLight ? 0.28 : 0.40));
            g.addColorStop(0.42, rgbaHex(pal.hi, isLight ? 0.14 : 0.22));
            g.addColorStop(1, "rgba(0,0,0,0)");
            hudCtx.fillStyle = g;
            hudCtx.beginPath(); hudCtx.arc(centerSp.x, centerSp.y, coreR, 0, Math.PI * 2); hudCtx.fill();
          }

          const pad = 12;
          hudCtx.strokeStyle = rgbaHex(pal.hi, isLight ? 0.24 : 0.20);
          hudCtx.lineWidth = 1;
          hudCtx.beginPath();
          hudCtx.moveTo(pad, pad + 11); hudCtx.lineTo(pad, pad); hudCtx.lineTo(pad + 11, pad);
          hudCtx.moveTo(W - pad - 11, pad); hudCtx.lineTo(W - pad, pad); hudCtx.lineTo(W - pad, pad + 11);
          hudCtx.moveTo(pad, H - pad - 11); hudCtx.lineTo(pad, H - pad); hudCtx.lineTo(pad + 11, H - pad);
          hudCtx.moveTo(W - pad - 11, H - pad); hudCtx.lineTo(W - pad, H - pad); hudCtx.lineTo(W - pad, H - pad - 11);
          hudCtx.stroke();

          const projected = [];
          const projMap = new Map();
          nodes.slice(0, 40).forEach((n) => {
            const wp = worldMap.get(n.id);
            if (!wp) return;
            const sp = project3D(wp[0], wp[1], wp[2], mvp, W, H);
            if (sp) { const entry = { n, sp }; projected.push(entry); projMap.set(n.id, entry); }
          });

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
                hudCtx.strokeStyle = rgbaHex(isLight ? pal.pri : "#FFFFFF", 0.78);
                hudCtx.lineWidth = 1.4;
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
            const relZ = sp.w - camZ;
            const depthF = Math.max(0.32, Math.min(1.0, 0.72 - relZ * 0.36));
            const alpha = dimmed ? 0.16 : (isFocus ? 1.0 : Math.min(1.0, depthF + 0.16));
            const rad = (isFocus ? 6.8 : 4.6) * (0.82 + depthF * 0.24);

            const haloR = rad * (isFocus ? 3.2 : 2.5);
            const ng = hudCtx.createRadialGradient(sp.x, sp.y, rad * 0.25, sp.x, sp.y, haloR);
            if (isLight) {
              ng.addColorStop(0, rgbaHex(pal.pri, alpha * 0.50));
              ng.addColorStop(0.55, rgbaHex(pal.hi, alpha * 0.20));
              ng.addColorStop(1, "rgba(0,0,0,0)");
            } else {
              ng.addColorStop(0, rgbaHex("#FFFFFF", alpha * 0.90));
              ng.addColorStop(0.42, rgbaHex(pal.hi, alpha * 0.56));
              ng.addColorStop(1, "rgba(0,0,0,0)");
            }
            hudCtx.fillStyle = ng;
            hudCtx.beginPath(); hudCtx.arc(sp.x, sp.y, haloR, 0, Math.PI * 2); hudCtx.fill();

            if (isLight) {
              hudCtx.fillStyle = rgbaHex("#FFFFFF", alpha * 0.96);
              hudCtx.beginPath(); hudCtx.arc(sp.x, sp.y, rad + 1.8, 0, Math.PI * 2); hudCtx.fill();
              hudCtx.fillStyle = rgbaHex(isFocus ? "#14131C" : pal.pri, alpha);
              hudCtx.beginPath(); hudCtx.arc(sp.x, sp.y, rad, 0, Math.PI * 2); hudCtx.fill();
              hudCtx.fillStyle = rgbaHex("#FFFFFF", alpha * 0.9);
              hudCtx.beginPath(); hudCtx.arc(sp.x - rad * 0.26, sp.y - rad * 0.26, rad * 0.30, 0, Math.PI * 2); hudCtx.fill();
            } else {
              hudCtx.strokeStyle = rgbaHex(pal.hi, alpha * 0.95);
              hudCtx.lineWidth = isFocus ? 1.9 : 1.3;
              hudCtx.beginPath(); hudCtx.arc(sp.x, sp.y, rad + 2.0, 0, Math.PI * 2); hudCtx.stroke();
              hudCtx.fillStyle = rgbaHex("#FFFFFF", alpha);
              hudCtx.beginPath(); hudCtx.arc(sp.x, sp.y, rad, 0, Math.PI * 2); hudCtx.fill();
            }

            if (isFocus || isLinked) {
              drawFuiBrackets(hudCtx, sp.x, sp.y, rad + (isFocus ? 7 : 5), rgbaHex(isLight ? "#14131C" : "#FFFFFF", 0.95), isFocus ? 1.5 : 1.1);
            }
            if (n.scope === "shared") {
              hudCtx.strokeStyle = rgbaHex(isLight ? pal.pri : "#FFFFFF", alpha * 0.9);
              hudCtx.setLineDash([2.5, 2.5]); hudCtx.lineWidth = 1.2;
              hudCtx.beginPath(); hudCtx.arc(sp.x, sp.y, rad + 4.6, 0, Math.PI * 2); hudCtx.stroke();
              hudCtx.setLineDash([]);
            }

            const showLbl = isFocus || isLinked || (relZ < 0.22 && !dimmed) || st.zoom > 1.25;
            if (showLbl) {
              const lbl = trunc(n.value || n.key || "Memory", isFocus ? 18 : 13);
              hudCtx.font = (isFocus ? "600 9.5px" : "500 8.5px") + " Poppins, system-ui, sans-serif";
              const tw = hudCtx.measureText(lbl).width;
              const pw = tw + 13, ph = 18;
              const px = Math.max(8, Math.min(W - pw - 8, sp.x - pw * 0.5));
              const py = Math.max(48, Math.min(H - ph - 44, sp.y - rad - ph - 6));
              if (isFocus || !overlaps(px - 3, py - 2, pw + 6, ph + 4)) {
                placed.push({ x: px, y: py, w: pw, h: ph });
                hudCtx.strokeStyle = rgbaHex(isLight ? pal.pri : "#FFFFFF", alpha * 0.65);
                hudCtx.lineWidth = 0.9;
                hudCtx.beginPath(); hudCtx.moveTo(sp.x, sp.y - rad - 2); hudCtx.lineTo(sp.x, py + ph); hudCtx.stroke();
                hudCtx.fillStyle = isLight ? "rgba(255,255,255,0.95)" : "rgba(8,8,14,0.92)";
                hudCtx.strokeStyle = rgbaHex(isLight ? pal.pri : pal.hi, isFocus ? 0.95 : 0.52);
                hudCtx.lineWidth = isFocus ? 1.4 : 1.0;
                hudCtx.beginPath(); hudCtx.roundRect(px, py, pw, ph, 6); hudCtx.fill(); hudCtx.stroke();
                hudCtx.fillStyle = isLight ? "#14131C" : "#FFFFFF";
                hudCtx.textAlign = "center";
                hudCtx.textBaseline = "middle";
                hudCtx.fillText(lbl, px + pw * 0.5, py + ph * 0.5 + 0.5);
              }
            }
            hitNodes.push({ id: n.id, x: sp.x, y: sp.y, r: Math.max(22, rad + 12), node: n });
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
        hudCanvas.removeEventListener("pointercancel", onUp);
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
