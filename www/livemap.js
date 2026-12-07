(function () {
  "use strict";

  const TILE_SIZE = 256;
  const tileCache = new Map();

  function lonToX(lon, z) {
    return ((lon + 180) / 360) * Math.pow(2, z) * TILE_SIZE;
  }
  function latToY(lat, z) {
    const rad = Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180;
    return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, z) * TILE_SIZE;
  }
  function xToLon(x, z) {
    return (x / (Math.pow(2, z) * TILE_SIZE)) * 360 - 180;
  }
  function yToLat(y, z) {
    const n = Math.PI - (2 * Math.PI * y) / (Math.pow(2, z) * TILE_SIZE);
    return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  }

  function buildTileUrl(z, tx, y, isLight, useFallback) {
    if (useFallback) {
      const layer = isLight ? "World_Light_Gray_Base" : "World_Dark_Gray_Base";
      return "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/" + layer + "/MapServer/tile/" + z + "/" + y + "/" + tx;
    }
    return "https://tile.openstreetmap.org/" + z + "/" + tx + "/" + y + ".png";
  }

  function getTileImage(z, x, y, isLight, onLoad) {
    const maxT = Math.pow(2, z);
    const tx = ((x % maxT) + maxT) % maxT;
    if (y < 0 || y >= maxT) return null;
    const key = (isLight ? "L" : "D") + "/" + z + "/" + tx + "/" + y;
    if (tileCache.has(key)) return tileCache.get(key);
    const img = new Image();
    const entry = { img, loaded: false, failed: false, isFallback: false };
    tileCache.set(key, entry);
    if (tileCache.size > 140) {
      const firstKey = tileCache.keys().next().value;
      tileCache.delete(firstKey);
    }
    img.onload = () => {
      entry.loaded = true;
      if (typeof onLoad === "function") onLoad();
    };
    img.onerror = () => {
      if (!entry.isFallback) {
        entry.isFallback = true;
        img.src = buildTileUrl(z, tx, y, isLight, true);
      } else {
        entry.failed = true;
      }
    };
    img.src = buildTileUrl(z, tx, y, isLight, false);
    return entry;
  }

  function drawMapFrame(canvas, cfg) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(180, Math.round(rect.width || 320));
    const H = Math.max(100, Math.round(rect.height || 140));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isLight = Boolean(cfg.isLight);
    const pri = cfg.pri || (isLight ? "#18181B" : "#CBD5E1");
    const z = Math.max(3, Math.min(18, Math.round(cfg.zoom || 15)));
    const centerLat = Number.isFinite(cfg.lat) ? cfg.lat : 14.676;
    const centerLon = Number.isFinite(cfg.lon) ? cfg.lon : 121.0437;

    ctx.fillStyle = isLight ? "#E8EAEE" : "#0B0C12";
    ctx.fillRect(0, 0, W, H);

    const cxWorld = lonToX(centerLon, z);
    const cyWorld = latToY(centerLat, z);
    const leftWorld = cxWorld - W * 0.5;
    const topWorld = cyWorld - H * 0.5;

    const x0 = Math.floor(leftWorld / TILE_SIZE);
    const y0 = Math.floor(topWorld / TILE_SIZE);
    const x1 = Math.floor((leftWorld + W) / TILE_SIZE);
    const y1 = Math.floor((topWorld + H) / TILE_SIZE);

    let anyTile = false;
    ctx.save();
    for (let tx = x0; tx <= x1; tx++) {
      for (let ty = y0; ty <= y1; ty++) {
        const t = getTileImage(z, tx, ty, isLight, () => {
          if (typeof cfg.requestRedraw === "function") cfg.requestRedraw();
        });
        if (t && t.loaded) {
          anyTile = true;
          if (!t.isFallback) {
            ctx.filter = isLight
              ? "grayscale(85%) brightness(102%) contrast(98%)"
              : "invert(94%) hue-rotate(180deg) grayscale(84%) brightness(86%) contrast(108%)";
          } else {
            ctx.filter = "none";
          }
          ctx.drawImage(t.img, Math.round(tx * TILE_SIZE - leftWorld), Math.round(ty * TILE_SIZE - topWorld), TILE_SIZE, TILE_SIZE);
        }
      }
    }
    ctx.filter = "none";
    ctx.restore();

    if (!anyTile) {
      ctx.strokeStyle = isLight ? "rgba(20,20,30,0.08)" : "rgba(255,255,255,0.06)";
      ctx.lineWidth = 1;
      for (let gx = 0; gx < W; gx += 32) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke(); }
      for (let gy = 0; gy < H; gy += 32) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke(); }
    }

    const toPt = (lat, lon) => ({ x: lonToX(lon, z) - leftWorld, y: latToY(lat, z) - topWorld });

    const drawRoute = (coords, col) => {
      if (!Array.isArray(coords) || coords.length < 2) return;
      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = 3.4;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      coords.forEach((c, idx) => {
        const pt = toPt(Number(c[0]), Number(c[1]));
        if (idx === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();
      ctx.restore();
    };

    if (cfg.myTrip && Array.isArray(cfg.myTrip.routeCoords)) drawRoute(cfg.myTrip.routeCoords, pri);
    if (cfg.partnerTrip && Array.isArray(cfg.partnerTrip.routeCoords)) drawRoute(cfg.partnerTrip.routeCoords, "#10B981");

    const drawPinAt = (px, py, label, color, urgent, labelBelow) => {
      ctx.fillStyle = urgent ? "rgba(244,63,94,0.32)" : (isLight ? "rgba(24,24,27,0.22)" : "rgba(255,255,255,0.22)");
      ctx.beginPath(); ctx.arc(px, py, urgent ? 16 : 12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = urgent ? "#E11D48" : color;
      ctx.strokeStyle = isLight ? "#FFFFFF" : "#090B10";
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (label) {
        ctx.font = "600 10px Poppins, system-ui, sans-serif";
        const tw = ctx.measureText(label).width;
        const pw = tw + 12, ph = 18;
        const bx = Math.max(6, Math.min(W - pw - 6, px - pw * 0.5));
        const by = labelBelow ? Math.min(H - ph - 6, py + 12) : Math.max(6, py - 28);
        ctx.fillStyle = isLight ? "rgba(255,255,255,0.94)" : "rgba(10,10,16,0.90)";
        ctx.strokeStyle = urgent ? "#FB7185" : (isLight ? "rgba(20,20,30,0.18)" : "rgba(255,255,255,0.18)");
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.roundRect(bx, by, pw, ph, 9); ctx.fill(); ctx.stroke();
        ctx.fillStyle = isLight ? "#14131C" : "#FFFFFF";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(label, bx + pw * 0.5, by + ph * 0.5 + 0.5);
      }
    };

    if (cfg.myTrip && Number.isFinite(cfg.myTrip.destLat) && Number.isFinite(cfg.myTrip.destLon)) {
      const dp = toPt(cfg.myTrip.destLat, cfg.myTrip.destLon);
      drawPinAt(dp.x, dp.y, "Dest", pri, false, false);
    }
    if (cfg.partnerTrip && Number.isFinite(cfg.partnerTrip.destLat) && Number.isFinite(cfg.partnerTrip.destLon)) {
      const pdp = toPt(cfg.partnerTrip.destLat, cfg.partnerTrip.destLon);
      drawPinAt(pdp.x, pdp.y, "Dest", "#10B981", false, false);
    }

    const myPt = cfg.myPos && Number.isFinite(cfg.myPos.lat) && Number.isFinite(cfg.myPos.lon) ? toPt(cfg.myPos.lat, cfg.myPos.lon) : null;
    const ptPt = cfg.partnerPos && Number.isFinite(cfg.partnerPos.lat) && Number.isFinite(cfg.partnerPos.lon) ? toPt(cfg.partnerPos.lat, cfg.partnerPos.lon) : null;
    const overlapping = Boolean(myPt && ptPt && Math.hypot(myPt.x - ptPt.x, myPt.y - ptPt.y) < 18);

    if (ptPt) {
      drawPinAt(ptPt.x + (overlapping ? 14 : 0), ptPt.y, cfg.partnerPos.label || "Partner", "#10B981", Boolean(cfg.partnerSos), overlapping);
    }
    if (myPt) {
      drawPinAt(myPt.x - (overlapping ? 14 : 0), myPt.y, cfg.myPos.label || "Me", pri, false, false);
    }

    ctx.font = "500 8.5px Poppins, system-ui, sans-serif";
    ctx.fillStyle = isLight ? "rgba(20,20,30,0.55)" : "rgba(255,255,255,0.45)";
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText("OSM", 8, H - 5);
  }

  function computeFitView(points) {
    const valid = (points || []).filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon));
    if (!valid.length) return { lat: 14.676, lon: 121.0437, zoom: 14 };
    if (valid.length === 1) return { lat: valid[0].lat, lon: valid[0].lon, zoom: 16 };
    let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
    for (const p of valid) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
    }
    const span = Math.max(maxLat - minLat, maxLon - minLon);
    let zoom = 16;
    if (span > 0.35) zoom = 10;
    else if (span > 0.16) zoom = 11;
    else if (span > 0.08) zoom = 12;
    else if (span > 0.035) zoom = 13;
    else if (span > 0.015) zoom = 14;
    else if (span > 0.005) zoom = 15;
    return { lat: (minLat + maxLat) * 0.5, lon: (minLon + maxLon) * 0.5, zoom };
  }

  window.CaliLiveMap = {
    renderMiniMap(canvas, data) {
      if (!canvas) return;
      const d = data || {};
      const pts = [];
      if (d.myPos) pts.push(d.myPos);
      if (d.partnerPos) pts.push(d.partnerPos);
      if (d.myTrip && Number.isFinite(d.myTrip.destLat)) pts.push({ lat: d.myTrip.destLat, lon: d.myTrip.destLon });
      const fit = computeFitView(pts);
      const draw = () => drawMapFrame(canvas, Object.assign({}, d, fit, { requestRedraw: draw }));
      draw();
    },

    mountInteractive(canvas, getState) {
      if (!canvas) return null;
      const initData = getState();
      const pts = [];
      if (initData.myPos) pts.push(initData.myPos);
      if (initData.partnerPos) pts.push(initData.partnerPos);
      const fit = computeFitView(pts);
      const view = { lat: fit.lat, lon: fit.lon, zoom: fit.zoom };
      const ptrs = new Map();
      let lastX = 0, lastY = 0, pinchD = 0;

      const redraw = () => {
        const d = getState();
        drawMapFrame(canvas, Object.assign({}, d, view, { requestRedraw: redraw }));
      };

      const onDown = (e) => {
        const r = canvas.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        ptrs.set(e.pointerId, { x, y });
        try { canvas.setPointerCapture(e.pointerId); } catch {}
        if (ptrs.size === 1) { lastX = x; lastY = y; pinchD = 0; }
        else if (ptrs.size === 2) {
          const a = Array.from(ptrs.values());
          pinchD = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
        }
      };

      const onMove = (e) => {
        if (!ptrs.has(e.pointerId)) return;
        const r = canvas.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        ptrs.set(e.pointerId, { x, y });
        if (ptrs.size >= 2) {
          const a = Array.from(ptrs.values());
          const d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
          if (pinchD > 20 && Math.abs(d - pinchD) > 22) {
            view.zoom = Math.max(4, Math.min(18, view.zoom + (d > pinchD ? 1 : -1)));
            pinchD = d;
            redraw();
          }
          return;
        }
        const dx = x - lastX, dy = y - lastY;
        lastX = x; lastY = y;
        const z = Math.round(view.zoom);
        const nx = lonToX(view.lon, z) - dx;
        const ny = latToY(view.lat, z) - dy;
        view.lon = xToLon(nx, z);
        view.lat = yToLat(ny, z);
        redraw();
      };

      const onUp = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinchD = 0; };

      canvas.style.touchAction = "none";
      canvas.addEventListener("pointerdown", onDown);
      canvas.addEventListener("pointermove", onMove);
      canvas.addEventListener("pointerup", onUp);
      canvas.addEventListener("pointercancel", onUp);

      redraw();
      return {
        redraw,
        zoomIn() { view.zoom = Math.min(18, view.zoom + 1); redraw(); },
        zoomOut() { view.zoom = Math.max(4, view.zoom - 1); redraw(); },
        focus(lat, lon, z) {
          if (Number.isFinite(lat) && Number.isFinite(lon)) { view.lat = lat; view.lon = lon; if (z) view.zoom = z; redraw(); }
        },
        fitAll() {
          const d = getState();
          const list = [];
          if (d.myPos) list.push(d.myPos);
          if (d.partnerPos) list.push(d.partnerPos);
          if (d.myTrip && Number.isFinite(d.myTrip.destLat)) list.push({ lat: d.myTrip.destLat, lon: d.myTrip.destLon });
          const f = computeFitView(list);
          view.lat = f.lat; view.lon = f.lon; view.zoom = f.zoom;
          redraw();
        },
        destroy() {
          canvas.removeEventListener("pointerdown", onDown);
          canvas.removeEventListener("pointermove", onMove);
          canvas.removeEventListener("pointerup", onUp);
          canvas.removeEventListener("pointercancel", onUp);
        }
      };
    }
  };
})();
