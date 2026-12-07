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
    const h = String(hex || "#CBD5E1").replace("#", "");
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

  function buildMvp(aspect, rotY, rotX, camZ, yShift) {
    const fov = 44 * Math.PI / 180;
    const f = 1.0 / Math.tan(fov * 0.5);
    const near = 0.1, far = 24.0, nf = 1.0 / (near - far);
    const cY = Math.cos(rotY), sY = Math.sin(rotY), cX = Math.cos(rotX), sX = Math.sin(rotX);
    const mv = new Float32Array([
      cY,           sX * sY,       -cX * sY,      0,
      0,            cX,            sX,            0,
      sY,           -sX * cY,      cX * cY,       0,
      0,            yShift || 0,   -camZ,         1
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
    "uniform float uSizeMul;",
    "varying float vAlpha;",
    "varying float vTier;",
    "void main() {",
    "  vec3 p = aPos;",
    "  float len = length(p) + 0.0001;",
    "  if (aMeta.z > 0.85) {",
    "    float br = 1.0 + sin(uTime * 1.9 + aMeta.y) * 0.055 + uPulse * 0.14;",
    "    p *= br;",
    "  } else {",
    "    float harm = sin(atan(p.z, p.x) * 4.0 + uTime * 1.35) * cos(acos(clamp(p.y / len, -1.0, 1.0)) * 5.0 - uTime * 1.05);",
    "    p += normalize(p) * harm * (0.065 + uPulse * 0.11);",
    "  }",
    "  vec4 clip = uMvp * vec4(p, 1.0);",
    "  gl_Position = clip;",
    "  float relZ = clip.w - uCamZ;",
    "  float front = clamp(0.68 - relZ * 0.36, 0.18, 1.0);",
    "  float pxSize = aMeta.x * uSizeMul * uDpr * (3.3 / max(1.2, clip.w));",
    "  gl_PointSize = clamp(pxSize, 1.0, 7.5);",
    "  vAlpha = front * (0.38 + aMeta.z * 0.42);",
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
    "uniform float uSoft;",
    "varying float vAlpha;",
    "varying float vTier;",
    "void main() {",
    "  vec2 d = gl_PointCoord - vec2(0.5);",
    "  float r2 = dot(d, d);",
    "  if (r2 > 0.25) discard;",
    "  float falloff = exp(-r2 * 16.0);",
    "  vec3 darkCol = mix(uPri, uHi, clamp(vTier * 0.85, 0.0, 1.0));",
    "  vec3 lightCol = mix(uPri * 0.55, uHi * 0.72, clamp(vTier * 0.65, 0.0, 1.0));",
    "  vec3 col = mix(darkCol, lightCol, uLight);",
    "  float lmBoost = mix(1.0, 1.48, uLight);",
    "  float alpha = clamp(falloff * vAlpha * uSoft * lmBoost, 0.0, 0.92);",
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
    "  float front = clamp(0.72 - relZ * 0.36, 0.18, 1.0);",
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
    "uniform float uAlphaScale;",
    "varying float vBright;",
    "void main() {",
    "  vec3 col = mix(uPri, uHi, clamp(vBright, 0.0, 1.0));",
    "  gl_FragColor = vec4(col, clamp(vBright * uAlphaScale, 0.008, 0.55));",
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
      const r = 0.06 + Math.pow(seeded(i, 11), 0.9) * 0.28;
      const [x, y, z] = fibPoint(i, coreCount, r);
      pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z;
      pMeta[i * 3] = 1.0 + (1.0 - r / 0.34) * 0.7;
      pMeta[i * 3 + 1] = seeded(i, 12) * 6.283;
      pMeta[i * 3 + 2] = 0.86 + (1.0 - r / 0.34) * 0.14;
    }
    for (let j = 0; j < shellCount; j++) {
      const idx = coreCount + j;
      const r = 0.72 + seeded(j, 21) * 0.27;
      const [x, y, z] = fibPoint(j, shellCount, r);
      pPos[idx * 3] = x; pPos[idx * 3 + 1] = y; pPos[idx * 3 + 2] = z;
      pMeta[idx * 3] = 0.75 + seeded(j, 22) * 0.75;
      pMeta[idx * 3 + 1] = seeded(j, 23) * 6.283;
      pMeta[idx * 3 + 2] = 0.25 + seeded(j, 24) * 0.48;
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
      for (let k = 0; k < 48; k++) {
        const a0 = (k / 48) * Math.PI * 2, a1 = ((k + 1) / 48) * Math.PI * 2;
        const x0 = Math.cos(a0) * 0.99, y0 = Math.sin(a0) * 0.99;
        const x1 = Math.cos(a1) * 0.99, y1 = Math.sin(a1) * 0.99;
        pushSeg(x0 * cY, y0, -x0 * sY, x1 * cY, y1, -x1 * sY, 0.45);
      }
    }
    [-0.55, 0, 0.55].forEach((lat) => {
      const rad = Math.sqrt(Math.max(0.05, 0.99 * 0.99 - lat * lat));
      for (let k = 0; k < 48; k++) {
        const a0 = (k / 48) * Math.PI * 2, a1 = ((k + 1) / 48) * Math.PI * 2;
        pushSeg(Math.cos(a0) * rad, lat, Math.sin(a0) * rad, Math.cos(a1) * rad, lat, Math.sin(a1) * rad, lat === 0 ? 0.65 : 0.35);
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
    ctx.lineWidth = lw || 1.3;
    ctx.beginPath();
    ctx.moveTo(x - r, y - r + s); ctx.lineTo(x - r, y - r); ctx.lineTo(x - r + s, y - r);
    ctx.moveTo(x + r - s, y - r); ctx.lineTo(x + r, y - r); ctx.lineTo(x + r, y - r + s);
    ctx.moveTo(x - r, y + r - s); ctx.lineTo(x - r, y + r); ctx.lineTo(x - r + s, y + r);
    ctx.moveTo(x + r - s, y + r); ctx.lineTo(x + r, y + r); ctx.lineTo(x + r, y + r - s);
    ctx.stroke();
  }

  const CALIB = {
    coreCount: 900,
    shellCount: 3200,
    particleAlpha: 0.78,
    finenessMul: 1.9,
    coreGlow: 0.75,
    wireframeAlpha: 0.06,
    maxIdleLabels: 0
  };

  let activeCleanup = null;
  let activeController = null;
  let livingInst = null;

  window.CaliHarmonicCore = {
    CALIB,

    setSelected(nodeId) {
      if (activeController && typeof activeController.setSelected === "function") {
        activeController.setSelected(nodeId || null);
      }
    },
    setCategoryFilter(cat) {
      if (activeController && typeof activeController.setCategoryFilter === "function") {
        activeController.setCategoryFilter(cat || "all");
      }
    },
    rebuildClusters() {
      if (activeController && typeof activeController.rebuildClusters === "function") {
        activeController.rebuildClusters();
      }
    },

    pulse(amount) {
      if (activeController && typeof activeController.pulse === "function") {
        activeController.pulse(amount);
      }
    },

    unmount() {
      if (typeof activeCleanup === "function") {
        try { activeCleanup(); } catch {}
        activeCleanup = null;
      }
      activeController = null;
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
        const geo = createCoreGeometry(gl, CALIB.coreCount, CALIB.shellCount);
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
      inst.rotY = t * 0.24 + ptrX * 1.4;
      const rotX = 0.24 + ptrY * 0.9;
      const camZ = 3.05;
      const mvp = buildMvp(W / H, inst.rotY, rotX, camZ, 0);

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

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
      gl.uniform1f(gl.getUniformLocation(inst.lineProg, "uAlphaScale"), CALIB.wireframeAlpha);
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
      gl.uniform1f(gl.getUniformLocation(inst.partProg, "uSizeMul"), CALIB.finenessMul);
      gl.uniform3fv(gl.getUniformLocation(inst.partProg, "uPri"), priRgb);
      gl.uniform3fv(gl.getUniformLocation(inst.partProg, "uHi"), hiRgb);
      gl.uniform1f(gl.getUniformLocation(inst.partProg, "uLight"), isLight ? 1.0 : 0.0);
      gl.uniform1f(gl.getUniformLocation(inst.partProg, "uSoft"), isLight ? Math.min(0.95, CALIB.particleAlpha * 1.25) : CALIB.particleAlpha);
      gl.drawArrays(gl.POINTS, 0, inst.geo.total);

      const tCtx = targetCanvas.getContext("2d");
      if (tCtx) {
        const cSp = project3D(0, 0, 0, mvp, W, H);
        if (cSp) {
          const coreR = Math.min(W, H) * (0.24 + Math.min(0.12, energy * 0.08));
          const g = tCtx.createRadialGradient(cSp.x, cSp.y, 1, cSp.x, cSp.y, coreR);
          g.addColorStop(0, rgbaHex(isLight ? pal.pri : pal.hi, CALIB.coreGlow * (isLight ? 0.52 : 0.72)));
          g.addColorStop(0.45, rgbaHex(pal.pri, CALIB.coreGlow * (isLight ? 0.16 : 0.28)));
          g.addColorStop(1, "rgba(0,0,0,0)");
          tCtx.fillStyle = g;
          tCtx.beginPath(); tCtx.arc(cSp.x, cSp.y, coreR, 0, Math.PI * 2); tCtx.fill();
        }
      }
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

      const CORE_COUNT = CALIB.coreCount;
      const SHELL_COUNT = CALIB.shellCount;
      const geo = createCoreGeometry(gl, CORE_COUNT, SHELL_COUNT);

      const hudCtx = hudCanvas.getContext("2d");
      const getNodes = () => (typeof o.getNodes === "function" ? o.getNodes() : (Array.isArray(o.nodes) ? o.nodes : []));
      const getEdges = () => (typeof o.getEdges === "function" ? o.getEdges() : (Array.isArray(o.edges) ? o.edges : []));

      const st = {
        rotY: 0.35, rotX: 0.24, velY: 0.0020, velX: 0.0,
        zoom: 1.0, targetZoom: 1.0,
        yShift: 0.0, targetYShift: 0.0,
        pulse: 0.35, selectedId: null, dragMoved: false,
        lastX: 0, lastY: 0, downX: 0, downY: 0, prevPinchDist: 0
      };
      const pointers = new Map();
      let hitNodes = [];
      let animT = 0, rafId = 0, alive = true;

      const ORTHO_POLES = {
        rules:       { dir: [0,  1,  0], rotY:  0.25, rotX: -0.92 },
        identity:    { dir: [0,  1,  0], rotY:  0.25, rotX: -0.92 },
        people:      { dir: [1,  0,  0], rotY: -1.57, rotX:  0.10 },
        goals:       { dir: [0,  0,  1], rotY:  0.00, rotX:  0.10 },
        preferences: { dir: [-1, 0,  0], rotY:  1.57, rotX:  0.10 },
        routines:    { dir: [0,  0, -1], rotY:  3.14, rotX:  0.10 },
        shared:      { dir: [0, -1,  0], rotY:  0.25, rotX:  0.92 },
        general:     { dir: [0,  0,  1], rotY:  0.00, rotX:  0.10 }
      };
      function normGraphCat(n) {
        if (!n) return "preferences";
        if (n.scope === "shared") return "shared";
        const raw = String(n.category || n.type || "").toLowerCase();
        if (raw.includes("rule") || raw.includes("ident")) return "rules";
        if (raw.includes("peop") || raw.includes("fam") || raw.includes("part")) return "people";
        if (raw.includes("goal") || raw.includes("proj") || raw.includes("work")) return "goals";
        if (raw.includes("rout") || raw.includes("habit") || raw.includes("sched") || raw.includes("health")) return "routines";
        if (raw.includes("pref") || raw.includes("style") || raw.includes("like")) return "preferences";
        return "preferences";
      }
      function tangentBasis(d) {
        const up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
        const u = [up[1] * d[2] - up[2] * d[1], up[2] * d[0] - up[0] * d[2], up[0] * d[1] - up[1] * d[0]];
        const ul = Math.hypot(u[0], u[1], u[2]) || 1;
        u[0] /= ul; u[1] /= ul; u[2] /= ul;
        const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
        return { u, v };
      }
      const worldMap = new Map();
      let activeCategoryFilter = "all";
      let targetRotY = null, targetRotX = null;
      function syncWorldMap(list, forceRebuild) {
        if (forceRebuild) worldMap.clear();
        const buckets = new Map();
        list.forEach((n) => {
          if (!n || !n.id) return;
          const c = normGraphCat(n);
          if (!buckets.has(c)) buckets.set(c, []);
          buckets.get(c).push(n);
        });
        buckets.forEach((items, cat) => {
          const pole = ORTHO_POLES[cat] || ORTHO_POLES.preferences;
          const d = pole.dir;
          const { u, v } = tangentBasis(d);
          const count = Math.max(1, items.length);
          items.forEach((n, idx) => {
            if (!forceRebuild && worldMap.has(n.id)) return;
            const ringIdx = idx === 0 ? 0 : (idx <= 6 ? 1 : 2);
            const localR = ringIdx === 0 ? 0.0 : (ringIdx === 1 ? 0.15 : 0.24);
            const slotTotal = ringIdx === 1 ? Math.min(6, count - 1) : Math.max(1, count - 7);
            const slotNum = ringIdx === 1 ? (idx - 1) : (idx - 7);
            const ang = (slotNum / Math.max(1, slotTotal)) * Math.PI * 2 + (ringIdx === 2 ? 0.45 : 0);
            const offU = Math.cos(ang) * localR;
            const offV = Math.sin(ang) * localR;
            const baseDist = 0.88;
            const px = d[0] * baseDist + u[0] * offU + v[0] * offV;
            const py = d[1] * baseDist + u[1] * offU + v[1] * offV;
            const pz = d[2] * baseDist + u[2] * offU + v[2] * offV;
            const len = Math.hypot(px, py, pz) || 1;
            const finalR = cat === "rules" ? 0.80 : 0.90;
            worldMap.set(n.id, [(px / len) * finalR, (py / len) * finalR, (pz / len) * finalR]);
          });
        });
      }
      syncWorldMap(getNodes(), true);

      activeController = {
        setSelected(id) {
          st.selectedId = id || null;
          st.targetYShift = id ? 0.42 : 0.0;
          if (id) st.pulse = 0.72;
        },
        pulse(amt) {
          st.pulse = Math.max(st.pulse, Number(amt) || 0.85);
        },
        setCategoryFilter(cat) {
          activeCategoryFilter = String(cat || "all").toLowerCase();
          st.selectedId = null;
          st.targetYShift = 0.0;
          st.pulse = 0.55;
          if (activeCategoryFilter !== "all" && ORTHO_POLES[activeCategoryFilter]) {
            targetRotY = ORTHO_POLES[activeCategoryFilter].rotY;
            targetRotX = ORTHO_POLES[activeCategoryFilter].rotX;
            st.velY = 0; st.velX = 0;
          } else {
            targetRotY = null; targetRotX = null;
          }
        },
        rebuildClusters() {
          syncWorldMap(getNodes(), true);
          st.pulse = 0.8;
        }
      };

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
        targetRotY = null; targetRotX = null;
        st.rotY += dx * 0.0085;
        st.rotX = Math.max(-1.25, Math.min(1.25, st.rotX + dy * 0.0075));
        st.velY = dx * 0.006;
        st.velX = dy * 0.005;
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
            st.targetYShift = 0.42;
            st.pulse = 0.72;
            if (typeof o.onSelectNode === "function") o.onSelectNode(picked.id);
          } else {
            st.selectedId = null;
            st.targetYShift = 0.0;
            if (typeof o.onSelectNode === "function") o.onSelectNode(null);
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
        st.rotY = 0.35; st.rotX = 0.24; st.velY = 0.0020; st.velX = 0; st.targetZoom = 1.0;
        st.selectedId = null; st.targetYShift = 0.0; st.pulse = 0.45;
        if (typeof o.onSelectNode === "function") o.onSelectNode(null);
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
      const uPSizeMul = gl.getUniformLocation(partProg, "uSizeMul");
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
            if (targetRotY !== null && targetRotX !== null) {
              let dY = ((targetRotY - st.rotY + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
              let dX = targetRotX - st.rotX;
              st.rotY += dY * 0.14;
              st.rotX += dX * 0.14;
              if (Math.abs(dY) < 0.015 && Math.abs(dX) < 0.015) { targetRotY = null; targetRotX = null; st.velY = 0.0008; }
            } else {
              st.rotY += reduced ? 0.0005 : st.velY;
              st.rotX = Math.max(-1.25, Math.min(1.25, st.rotX + st.velX));
              st.velY += (0.0018 - st.velY) * 0.04;
              st.velX *= 0.92;
            }
          }
          st.zoom += (st.targetZoom - st.zoom) * 0.14;
          st.yShift += (st.targetYShift - st.yShift) * 0.12;
          st.pulse *= 0.94;

          const { W, H, dpr } = resize();
          const pal = typeof o.getPalette === "function" ? o.getPalette() : { light: false, bg: "#050608", pri: "#CBD5E1", hi: "#F8FAFC", text: "#FFFFFF" };
          const isLight = Boolean(pal.light);
          const bgHex = isLight ? "#EFEFF5" : "#040407";
          const bgRgb = hexRgb01(bgHex);
          const priRgb = hexRgb01(pal.pri || "#CBD5E1");
          const hiRgb = hexRgb01(pal.hi || "#F8FAFC");
          const aspect = W / H;
          const baseCamZ = aspect < 0.78 ? 3.55 : 3.2;
          const camZ = baseCamZ / Math.max(0.5, st.zoom);
          const mvp = buildMvp(aspect, st.rotY, st.rotX, camZ, st.yShift);

          gl.clearColor(bgRgb[0], bgRgb[1], bgRgb[2], 1.0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.disable(gl.DEPTH_TEST);
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

          if (CALIB.wireframeAlpha > 0) {
            gl.useProgram(lineProg);
            gl.bindBuffer(gl.ARRAY_BUFFER, geo.linePosBuf);
            gl.enableVertexAttribArray(locLPos); gl.vertexAttribPointer(locLPos, 3, gl.FLOAT, false, 0, 0);
            gl.bindBuffer(gl.ARRAY_BUFFER, geo.lineBriBuf);
            gl.enableVertexAttribArray(locLBri); gl.vertexAttribPointer(locLBri, 1, gl.FLOAT, false, 0, 0);
            gl.uniformMatrix4fv(uLMvp, false, mvp);
            gl.uniform1f(uLCamZ, camZ);
            gl.uniform3fv(uLPri, priRgb);
            gl.uniform3fv(uLHi, hiRgb);
            gl.uniform1f(uLAlpha, CALIB.wireframeAlpha * (st.selectedId ? 0.55 : 1.0));
            gl.drawArrays(gl.LINES, 0, geo.lineCount);
          }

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
          gl.uniform1f(uPSizeMul, CALIB.finenessMul);
          gl.uniform3fv(uPPri, priRgb);
          gl.uniform3fv(uPHi, hiRgb);
          gl.uniform1f(uPLight, isLight ? 1.0 : 0.0);
          gl.uniform1f(uPSoft, CALIB.particleAlpha * (st.selectedId ? 0.65 : 1.0));
          gl.drawArrays(gl.POINTS, 0, geo.total);

          hudCtx.clearRect(0, 0, W, H);
          hitNodes = [];

          const centerSp = project3D(0, 0, 0, mvp, W, H);
          if (centerSp && CALIB.coreGlow > 0) {
            const coreR = Math.min(W, H) * (0.20 + st.pulse * 0.03) * Math.min(1.25, st.zoom);
            const g = hudCtx.createRadialGradient(centerSp.x, centerSp.y, 1, centerSp.x, centerSp.y, coreR);
            g.addColorStop(0, rgbaHex(isLight ? pal.pri : pal.hi, CALIB.coreGlow * (isLight ? 0.45 : 0.72)));
            g.addColorStop(0.45, rgbaHex(pal.pri, CALIB.coreGlow * (isLight ? 0.16 : 0.28)));
            g.addColorStop(1, "rgba(0,0,0,0)");
            hudCtx.fillStyle = g;
            hudCtx.beginPath(); hudCtx.arc(centerSp.x, centerSp.y, coreR, 0, Math.PI * 2); hudCtx.fill();
          }

          const nodes = getNodes();
          const edges = getEdges();
          syncWorldMap(nodes, false);

          const projected = [];
          const projMap = new Map();
          const filteredNodes = activeCategoryFilter === "all" ? nodes : nodes.filter((n) => normGraphCat(n) === activeCategoryFilter);
          filteredNodes.slice(0, 48).forEach((n) => {
            const wp = worldMap.get(n.id);
            if (!wp) return;
            const sp = project3D(wp[0], wp[1], wp[2], mvp, W, H);
            if (sp) { const entry = { n, sp }; projected.push(entry); projMap.set(n.id, entry); }
          });

          const focusLinks = new Set();
          if (st.selectedId) {
            const selNode = projMap.get(st.selectedId) && projMap.get(st.selectedId).n;
            const selCat = normGraphCat(selNode);
            const scored = [];
            edges.forEach((e) => {
              const otherId = e.source_id === st.selectedId ? e.target_id : (e.target_id === st.selectedId ? e.source_id : null);
              if (!otherId || !projMap.has(otherId)) return;
              const oNode = projMap.get(otherId).n;
              const sameC = normGraphCat(oNode) === selCat ? 2.0 : 0.0;
              const wt = Number(e.weight || 1.0) + sameC;
              scored.push({ id: otherId, wt });
            });
            const sameOnly = scored.filter((x) => x.wt >= 2.0).sort((a, b) => b.wt - a.wt);
            const crossOnly = scored.filter((x) => x.wt < 2.0 && x.wt >= 3.0).sort((a, b) => b.wt - a.wt);
            sameOnly.slice(0, 4).concat(crossOnly.slice(0, 1)).forEach((item) => focusLinks.add(item.id));
            const srcE = projMap.get(st.selectedId);
            if (srcE) {
              focusLinks.forEach((lid) => {
                const dstE = projMap.get(lid);
                if (!dstE) return;
                hudCtx.strokeStyle = rgbaHex(isLight ? pal.pri : "#FFFFFF", 0.72);
                hudCtx.lineWidth = 1.25;
                hudCtx.beginPath(); hudCtx.moveTo(srcE.sp.x, srcE.sp.y); hudCtx.lineTo(dstE.sp.x, dstE.sp.y); hudCtx.stroke();
              });
            }
          }

          projected.sort((a, b) => b.sp.w - a.sp.w);
          const placed = [];
          const overlaps = (x, y, w, h) => placed.some((b) => !(x + w < b.x || x > b.x + b.w || y + h < b.y || y > b.y + b.h));
          let idleLabelsDrawn = 0;

          projected.forEach(({ n, sp }) => {
            const isFocus = st.selectedId === n.id;
            const isLinked = st.selectedId && focusLinks.has(n.id);
            const dimmed = Boolean(st.selectedId) && !isFocus && !isLinked;
            const relZ = sp.w - camZ;
            const depthF = Math.max(0.28, Math.min(1.0, 0.72 - relZ * 0.36));
            const alpha = dimmed ? 0.14 : (isFocus ? 1.0 : Math.min(1.0, depthF + 0.15));
            const rad = (isFocus ? 5.2 : 2.95) * (0.82 + depthF * 0.22);

            const haloR = rad * (isFocus ? 2.8 : 1.85);
            const ng = hudCtx.createRadialGradient(sp.x, sp.y, rad * 0.25, sp.x, sp.y, haloR);
            ng.addColorStop(0, rgbaHex(isLight ? pal.pri : "#FFFFFF", alpha * (isLight ? 0.28 : 0.46)));
            ng.addColorStop(0.5, rgbaHex(pal.hi, alpha * 0.28));
            ng.addColorStop(1, "rgba(0,0,0,0)");
            hudCtx.fillStyle = ng;
            hudCtx.beginPath(); hudCtx.arc(sp.x, sp.y, haloR, 0, Math.PI * 2); hudCtx.fill();

            if (isLight) {
              hudCtx.fillStyle = rgbaHex("#FFFFFF", alpha * 0.88);
              hudCtx.beginPath(); hudCtx.arc(sp.x, sp.y, rad + 1.0, 0, Math.PI * 2); hudCtx.fill();
              hudCtx.fillStyle = rgbaHex(isFocus ? "#14131C" : pal.pri, alpha);
              hudCtx.beginPath(); hudCtx.arc(sp.x, sp.y, rad, 0, Math.PI * 2); hudCtx.fill();
            } else {
              hudCtx.strokeStyle = rgbaHex(pal.hi, alpha * 0.85);
              hudCtx.lineWidth = isFocus ? 1.4 : 0.75;
              hudCtx.beginPath(); hudCtx.arc(sp.x, sp.y, rad + 1.5, 0, Math.PI * 2); hudCtx.stroke();
              hudCtx.fillStyle = rgbaHex("#FFFFFF", alpha);
              hudCtx.beginPath(); hudCtx.arc(sp.x, sp.y, rad, 0, Math.PI * 2); hudCtx.fill();
            }

            if (isFocus || isLinked) {
              drawFuiBrackets(hudCtx, sp.x, sp.y, rad + (isFocus ? 7 : 5), rgbaHex(isLight ? "#14131C" : "#FFFFFF", 0.92), isFocus ? 1.4 : 1.0);
            }
            if (n.scope === "shared") {
              hudCtx.strokeStyle = rgbaHex(isLight ? pal.pri : "#FFFFFF", alpha * 0.78);
              hudCtx.setLineDash([2, 2]); hudCtx.lineWidth = 1.0;
              hudCtx.beginPath(); hudCtx.arc(sp.x, sp.y, rad + 4.4, 0, Math.PI * 2); hudCtx.stroke();
              hudCtx.setLineDash([]);
            }

            const allowIdle = idleLabelsDrawn < CALIB.maxIdleLabels && relZ < 0.05 && !dimmed;
            if (isFocus || isLinked || allowIdle) {
              const lbl = trunc(n.value || n.key || "Memory", isFocus ? 18 : 13);
              hudCtx.font = (isFocus ? "600 9.5px" : "500 8.4px") + " Poppins, system-ui, sans-serif";
              const tw = hudCtx.measureText(lbl).width;
              const pw = tw + 12, ph = 18;
              const px = Math.max(8, Math.min(W - pw - 8, sp.x - pw * 0.5));
              const maxY = st.selectedId ? (H * 0.50) : (H - ph - 44);
              const py = Math.max(48, Math.min(maxY, sp.y - rad - ph - 6));
              if (isFocus || !overlaps(px - 4, py - 3, pw + 8, ph + 6)) {
                placed.push({ x: px, y: py, w: pw, h: ph });
                if (!isFocus && !isLinked) idleLabelsDrawn++;
                hudCtx.strokeStyle = rgbaHex(isLight ? pal.pri : "#FFFFFF", alpha * 0.45);
                hudCtx.lineWidth = 0.8;
                hudCtx.beginPath(); hudCtx.moveTo(sp.x, sp.y - rad - 2); hudCtx.lineTo(sp.x, py + ph); hudCtx.stroke();
                hudCtx.fillStyle = isLight ? "rgba(255,255,255,0.92)" : "rgba(9,10,16,0.86)";
                hudCtx.strokeStyle = rgbaHex(isLight ? pal.pri : pal.hi, isFocus ? 0.9 : 0.36);
                hudCtx.lineWidth = isFocus ? 1.2 : 0.85;
                hudCtx.beginPath(); hudCtx.roundRect(px, py, pw, ph, 6); hudCtx.fill(); hudCtx.stroke();
                hudCtx.fillStyle = isLight ? "#14131C" : "#FFFFFF";
                hudCtx.textAlign = "center"; hudCtx.textBaseline = "middle";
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
