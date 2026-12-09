(function () {
  "use strict";

  const TILE_SIZE = 256;
  const tileCache = new Map();
  let activeMiniInst = null;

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

  function parseGeofence(str) {
    if (!str) return null;
    const parts = String(str).split(",").map((x) => parseFloat(x.trim()));
    if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return null;
    return { lat: parts[0], lon: parts[1], radius: Number.isFinite(parts[2]) ? Math.max(80, parts[2]) : 220 };
  }
  function buildZoneCircleGeoJson(zones) {
    const features = [];
    (zones || []).forEach((z) => {
      if (!z || !Number.isFinite(z.lat) || !Number.isFinite(z.lon)) return;
      const rMeters = z.radius || 220;
      const latDeg = rMeters / 111320;
      const lonDeg = rMeters / (111320 * Math.max(0.2, Math.cos(z.lat * Math.PI / 180)));
      const ring = [];
      for (let i = 0; i <= 32; i++) {
        const a = (i / 32) * Math.PI * 2;
        ring.push([z.lon + Math.cos(a) * lonDeg, z.lat + Math.sin(a) * latDeg]);
      }
      features.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [ring] }, properties: { kind: z.kind || "place" } });
    });
    return { type: "FeatureCollection", features };
  }
  function makePlaceMarkerEl(kind, label, isLight, pri) {
    const wrap = document.createElement("div");
    wrap.style.cssText = "display:flex;align-items:center;gap:4px;padding:3px 8px;border-radius:999px;pointer-events:none;font-family:Poppins,system-ui,sans-serif;font-size:9.5px;font-weight:600;box-shadow:0 3px 10px rgba(0,0,0,0.32);border:1px solid " + (isLight ? "rgba(20,20,30,0.18)" : "rgba(255,255,255,0.22)") + ";background:" + (isLight ? "rgba(255,255,255,0.94)" : "rgba(14,15,24,0.92)") + ";color:" + (isLight ? "#14131C" : "#FFFFFF") + ";";
    const svg = kind === "home"
      ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="' + pri + '" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>'
      : '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="' + pri + '" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/></svg>';
    wrap.innerHTML = svg + "<span>" + label + "</span>";
    return wrap;
  }
  function computeFitView(points) {
    const valid = (points || []).filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon));
    if (!valid.length) return { lat: 14.676, lon: 121.0437, zoom: 14 };
    if (valid.length === 1) return { lat: valid[0].lat, lon: valid[0].lon, zoom: 15.8 };
    let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
    for (const p of valid) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
    }
    const span = Math.max(maxLat - minLat, maxLon - minLon);
    let zoom = 15.8;
    if (span > 0.35) zoom = 10.2;
    else if (span > 0.16) zoom = 11.4;
    else if (span > 0.08) zoom = 12.4;
    else if (span > 0.035) zoom = 13.4;
    else if (span > 0.015) zoom = 14.4;
    else if (span > 0.004) zoom = 15.2;
    return { lat: (minLat + maxLat) * 0.5, lon: (minLon + maxLon) * 0.5, zoom };
  }

  function getOpenFreeMapStyle(isLight, is3d) {
    if (is3d) return "https://tiles.openfreemap.org/styles/liberty";
    return isLight
      ? "https://tiles.openfreemap.org/styles/positron"
      : "https://tiles.openfreemap.org/styles/dark";
  }

  function canUseMapLibre() {
    if (typeof window === "undefined" || !window.maplibregl || typeof window.maplibregl.Map !== "function") return false;
    if (navigator.onLine === false) return false;
    try {
      const c = document.createElement("canvas");
      const gl = c.getContext("webgl2") || c.getContext("webgl") || c.getContext("experimental-webgl");
      if (!gl) return false;
      const ext = gl.getExtension("WEBGL_lose_context");
      if (ext) ext.loseContext();
      return true;
    } catch { return false; }
  }

  function initMapLibreWorker() {
    try {
      if (window.maplibregl && typeof window.maplibregl.setWorkerUrl === "function") {
        const wUrl = new URL("./vendor/maplibre-gl-csp-worker.js", window.location.href).href;
        window.maplibregl.setWorkerUrl(wUrl);
      }
    } catch {}
  }

  function makePinElement(label, color, isLight, urgent, shiftPx, below, headingDeg) {
    const wrap = document.createElement("div");
    wrap.style.cssText = "position:relative;display:flex;flex-direction:column;align-items:center;pointer-events:none;transform:translateX(" + (shiftPx || 0) + "px);";
    const pill = document.createElement("div");
    pill.textContent = label || "";
    pill.style.cssText = "padding:2px 8px;border-radius:999px;font-family:Poppins,system-ui,sans-serif;font-size:10px;font-weight:600;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,0.35);border:1px solid " +
      (urgent ? "#FB7185" : (isLight ? "rgba(20,20,30,0.18)" : "rgba(255,255,255,0.20)")) +
      ";background:" + (isLight ? "rgba(255,255,255,0.95)" : "rgba(10,11,18,0.92)") +
      ";color:" + (isLight ? "#14131C" : "#FFFFFF") + ";" +
      (below ? "order:2;margin-top:4px;" : "order:0;margin-bottom:4px;");
    const dotWrap = document.createElement("div");
    dotWrap.style.cssText = "order:1;position:relative;width:22px;height:22px;display:flex;align-items:center;justify-content:center;";
    if (Number.isFinite(headingDeg)) {
      dotWrap.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" style="transform:rotate(' + Math.round(headingDeg) + 'deg);filter:drop-shadow(0 2px 6px rgba(0,0,0,0.5));"><polygon points="12,2 21,21 12,16.5 3,21" fill="' + color + '" stroke="' + (isLight ? '#FFFFFF' : '#090B10') + '" stroke-width="2" stroke-linejoin="round"/></svg>';
    } else {
      const halo = document.createElement("span");
      halo.style.cssText = "position:absolute;inset:-4px;border-radius:50%;background:" + (urgent ? "rgba(244,63,94,0.38)" : (isLight ? "rgba(24,24,27,0.18)" : "rgba(255,255,255,0.22)")) + ";";
      const dot = document.createElement("span");
      dot.style.cssText = "position:relative;width:13px;height:13px;border-radius:50%;background:" + (urgent ? "#E11D48" : color) + ";border:2.4px solid " + (isLight ? "#FFFFFF" : "#090B10") + ";box-shadow:0 2px 8px rgba(0,0,0,0.45);";
      dotWrap.appendChild(halo);
      dotWrap.appendChild(dot);
    }
    if (label) wrap.appendChild(pill);
    wrap.appendChild(dotWrap);
    return wrap;
  }

  function buildGeoJsonRoute(coords) {
    const line = Array.isArray(coords) ? coords.map((c) => [Number(c[1]), Number(c[0])]).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])) : [];
    return {
      type: "FeatureCollection",
      features: line.length >= 2 ? [{ type: "Feature", geometry: { type: "LineString", coordinates: line }, properties: {} }] : []
    };
  }

  function mountMapLibreInstance(canvas, getState, interactive) {
    const parent = canvas && canvas.parentElement;
    if (!parent) return null;
    initMapLibreWorker();

    const prevHost = parent.querySelector(".cali-ml-host");
    if (prevHost) prevHost.remove();
    const host = document.createElement("div");
    host.className = "cali-ml-host";
    host.style.cssText = "position:absolute;inset:0;width:100%;height:100%;z-index:1;";
    parent.insertBefore(host, canvas);
    canvas.style.opacity = "0";
    canvas.style.pointerEvents = "none";

    const d0 = getState();
    const pts = [];
    if (d0.myPos) pts.push(d0.myPos);
    if (d0.partnerPos) pts.push(d0.partnerPos);
    if (d0.myTrip && Number.isFinite(d0.myTrip.destLat)) pts.push({ lat: d0.myTrip.destLat, lon: d0.myTrip.destLon });
    const fit = computeFitView(pts);

    let is3d = false;
    let followMode = Boolean(interactive && d0.myTrip);
    let curStyleUrl = getOpenFreeMapStyle(Boolean(d0.isLight), false);
    const map = new window.maplibregl.Map({
      container: host,
      style: curStyleUrl,
      center: [fit.lon, fit.lat],
      zoom: fit.zoom,
      pitch: 0,
      interactive: Boolean(interactive),
      attributionControl: false
    });

    let markers = [];
    let destroyed = false;

    function syncOverlays() {
      if (destroyed) return;
      const d = getState();
      const isLight = Boolean(d.isLight);
      const pri = d.pri || (isLight ? "#18181B" : "#CBD5E1");
      markers.forEach((m) => { try { m.remove(); } catch {} });
      markers = [];

      const myP = d.myPos && Number.isFinite(d.myPos.lat) && Number.isFinite(d.myPos.lon) ? d.myPos : null;
      const ptP = d.partnerPos && Number.isFinite(d.partnerPos.lat) && Number.isFinite(d.partnerPos.lon) ? d.partnerPos : null;
      const sameSpot = Boolean(myP && ptP && Math.hypot(myP.lat - ptP.lat, myP.lon - ptP.lon) < 0.00035);

      const homeZ = d.homePos || parseGeofence(d.homeGeofence);
      const workZ = d.workPos || parseGeofence(d.workGeofence);
      if (homeZ) {
        const hel = makePlaceMarkerEl("home", "Home", isLight, pri);
        markers.push(new window.maplibregl.Marker({ element: hel, anchor: "center" }).setLngLat([homeZ.lon, homeZ.lat]).addTo(map));
      }
      if (workZ) {
        const wel = makePlaceMarkerEl("work", "Work", isLight, pri);
        markers.push(new window.maplibregl.Marker({ element: wel, anchor: "center" }).setLngLat([workZ.lon, workZ.lat]).addTo(map));
      }
      if (d.myTrip && Number.isFinite(d.myTrip.destLat) && Number.isFinite(d.myTrip.destLon)) {
        const el = makePinElement("Dest", pri, isLight, false, 0, false);
        markers.push(new window.maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([d.myTrip.destLon, d.myTrip.destLat]).addTo(map));
      }
      if (d.partnerTrip && Number.isFinite(d.partnerTrip.destLat) && Number.isFinite(d.partnerTrip.destLon)) {
        const el = makePinElement("Dest", "#10B981", isLight, false, 0, false);
        markers.push(new window.maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([d.partnerTrip.destLon, d.partnerTrip.destLat]).addTo(map));
      }
      if (ptP) {
        const el = makePinElement(ptP.label || "Partner", "#10B981", isLight, Boolean(d.partnerSos), sameSpot ? 18 : 0, sameSpot);
        markers.push(new window.maplibregl.Marker({ element: el, anchor: sameSpot ? "top" : "bottom" }).setLngLat([ptP.lon, ptP.lat]).addTo(map));
      }
      if (myP) {
        const el = makePinElement(myP.label || "Me", pri, isLight, false, sameSpot ? -18 : 0, false, myP.heading);
        markers.push(new window.maplibregl.Marker({ element: el, anchor: Number.isFinite(myP.heading) ? "center" : "bottom" }).setLngLat([myP.lon, myP.lat]).addTo(map));
        if (followMode && interactive) {
          map.easeTo({ center: [myP.lon, myP.lat], zoom: Math.max(15.8, map.getZoom()), pitch: 46, bearing: Number.isFinite(myP.heading) ? myP.heading : map.getBearing(), duration: 550 });
        }
      }

      if (map.isStyleLoaded()) {
        const zList = [];
        if (homeZ) zList.push(Object.assign({ kind: "home" }, homeZ));
        if (workZ) zList.push(Object.assign({ kind: "work" }, workZ));
        const zoneData = buildZoneCircleGeoJson(zList);
        if (map.getSource("cali-zones")) {
          map.getSource("cali-zones").setData(zoneData);
        } else {
          map.addSource("cali-zones", { type: "geojson", data: zoneData });
          map.addLayer({ id: "cali-zones-fill", type: "fill", source: "cali-zones", paint: { "fill-color": pri, "fill-opacity": isLight ? 0.12 : 0.14 } });
          map.addLayer({ id: "cali-zones-line", type: "line", source: "cali-zones", paint: { "line-color": pri, "line-width": 1.4, "line-opacity": 0.55 } });
        }
        const myData = buildGeoJsonRoute(d.myTrip && d.myTrip.routeCoords);
        const ptData = buildGeoJsonRoute(d.partnerTrip && d.partnerTrip.routeCoords);
        if (map.getSource("cali-my-route")) {
          map.getSource("cali-my-route").setData(myData);
        } else {
          map.addSource("cali-my-route", { type: "geojson", data: myData });
          map.addLayer({
            id: "cali-my-route-line",
            type: "line",
            source: "cali-my-route",
            layout: { "line-join": "round", "line-cap": "round" },
            paint: { "line-color": pri, "line-width": 4, "line-dasharray": [2, 1.5] }
          });
        }
        if (map.getSource("cali-pt-route")) {
          map.getSource("cali-pt-route").setData(ptData);
        } else {
          map.addSource("cali-pt-route", { type: "geojson", data: ptData });
          map.addLayer({
            id: "cali-pt-route-line",
            type: "line",
            source: "cali-pt-route",
            layout: { "line-join": "round", "line-cap": "round" },
            paint: { "line-color": "#10B981", "line-width": 4, "line-dasharray": [2, 1.5] }
          });
        }
      }
    }

    map.on("dragstart", () => { if (followMode) { followMode = false; if (typeof d0.onFollowChange === "function") d0.onFollowChange(false); } });
    map.on("load", syncOverlays);
    map.on("style.load", syncOverlays);
    map.on("error", () => {});

    return {
      isVector: true,
      redraw() {
        if (destroyed) return;
        const d = getState();
        const wantStyle = getOpenFreeMapStyle(Boolean(d.isLight), is3d);
        if (wantStyle !== curStyleUrl) {
          curStyleUrl = wantStyle;
          map.setStyle(curStyleUrl);
        } else {
          syncOverlays();
        }
      },
      toggle3D() {
        if (destroyed) return false;
        is3d = !is3d;
        const d = getState();
        curStyleUrl = getOpenFreeMapStyle(Boolean(d.isLight), is3d);
        map.setStyle(curStyleUrl);
        map.easeTo({ pitch: is3d ? 50 : 0, duration: 420 });
        return is3d;
      },
      resize() { if (!destroyed) { try { map.resize(); } catch {} } },
      setFollow(on) { followMode = Boolean(on); if (followMode) this.redraw(); return followMode; },
      isFollowing() { return followMode; },
      zoomIn() { if (!destroyed) map.zoomIn({ duration: 240 }); },
      zoomOut() { if (!destroyed) map.zoomOut({ duration: 240 }); },
      focus(lat, lon, z) {
        if (!destroyed && Number.isFinite(lat) && Number.isFinite(lon)) {
          map.flyTo({ center: [lon, lat], zoom: z || 16.2, duration: 480 });
        }
      },
      fitAll() {
        if (destroyed) return;
        const d = getState();
        const list = [];
        if (d.myPos) list.push(d.myPos);
        if (d.partnerPos) list.push(d.partnerPos);
        if (d.myTrip && Number.isFinite(d.myTrip.destLat)) list.push({ lat: d.myTrip.destLat, lon: d.myTrip.destLon });
        const f = computeFitView(list);
        map.flyTo({ center: [f.lon, f.lat], zoom: f.zoom, duration: 480 });
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        markers.forEach((m) => { try { m.remove(); } catch {} });
        markers = [];
        try { map.remove(); } catch {}
        try { host.remove(); } catch {}
        canvas.style.opacity = "1";
        canvas.style.pointerEvents = "";
      }
    };
  }

  function buildFallbackTileUrl(z, tx, y, isLight, useArcGis) {
    if (useArcGis) {
      const layer = isLight ? "World_Light_Gray_Base" : "World_Dark_Gray_Base";
      return "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/" + layer + "/MapServer/tile/" + z + "/" + y + "/" + tx;
    }
    return "https://tile.openstreetmap.org/" + z + "/" + tx + "/" + y + ".png";
  }

  function getFallbackTile(z, x, y, isLight, onLoad) {
    const maxT = Math.pow(2, z);
    const tx = ((x % maxT) + maxT) % maxT;
    if (y < 0 || y >= maxT) return null;
    const key = (isLight ? "L" : "D") + "/" + z + "/" + tx + "/" + y;
    if (tileCache.has(key)) return tileCache.get(key);
    const img = new Image();
    const entry = { img, loaded: false, isArcGis: false };
    tileCache.set(key, entry);
    if (tileCache.size > 120) tileCache.delete(tileCache.keys().next().value);
    img.onload = () => { entry.loaded = true; if (typeof onLoad === "function") onLoad(); };
    img.onerror = () => {
      if (!entry.isArcGis) { entry.isArcGis = true; img.src = buildFallbackTileUrl(z, tx, y, isLight, true); }
    };
    img.src = buildFallbackTileUrl(z, tx, y, isLight, false);
    return entry;
  }

  function drawCanvasFallback(canvas, cfg) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(180, Math.round(rect.width || 320));
    const H = Math.max(100, Math.round(rect.height || 140));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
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

    const cxW = lonToX(centerLon, z), cyW = latToY(centerLat, z);
    const leftW = cxW - W * 0.5, topW = cyW - H * 0.5;
    const x0 = Math.floor(leftW / TILE_SIZE), y0 = Math.floor(topW / TILE_SIZE);
    const x1 = Math.floor((leftW + W) / TILE_SIZE), y1 = Math.floor((topW + H) / TILE_SIZE);

    ctx.save();
    for (let tx = x0; tx <= x1; tx++) {
      for (let ty = y0; ty <= y1; ty++) {
        const t = getFallbackTile(z, tx, ty, isLight, () => { if (typeof cfg.requestRedraw === "function") cfg.requestRedraw(); });
        if (t && t.loaded) {
          ctx.filter = t.isArcGis ? "none" : (isLight ? "grayscale(85%)" : "invert(94%) hue-rotate(180deg) grayscale(84%) brightness(86%)");
          ctx.drawImage(t.img, Math.round(tx * TILE_SIZE - leftW), Math.round(ty * TILE_SIZE - topW), TILE_SIZE, TILE_SIZE);
        }
      }
    }
    ctx.filter = "none";
    ctx.restore();

    const toPt = (lat, lon) => ({ x: lonToX(lon, z) - leftW, y: latToY(lat, z) - topW });
    const myPt = cfg.myPos && Number.isFinite(cfg.myPos.lat) ? toPt(cfg.myPos.lat, cfg.myPos.lon) : null;
    const ptPt = cfg.partnerPos && Number.isFinite(cfg.partnerPos.lat) ? toPt(cfg.partnerPos.lat, cfg.partnerPos.lon) : null;
    const over = Boolean(myPt && ptPt && Math.hypot(myPt.x - ptPt.x, myPt.y - ptPt.y) < 18);
    const pin = (px, py, col) => {
      ctx.fillStyle = col; ctx.strokeStyle = isLight ? "#FFFFFF" : "#090B10"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    };
    if (ptPt) pin(ptPt.x + (over ? 12 : 0), ptPt.y, cfg.partnerSos ? "#E11D48" : "#10B981");
    if (myPt) pin(myPt.x - (over ? 12 : 0), myPt.y, pri);
  }

  window.CaliLiveMap = {
    parseGeofence,
    destroyMiniMap() {
      if (activeMiniInst) {
        try { activeMiniInst.destroy(); } catch {}
        activeMiniInst = null;
      }
    },

    renderMiniMap(canvas, data) {
      this.destroyMiniMap();
      if (!canvas) return;
      const d = data || {};
      if (canUseMapLibre()) {
        try {
          activeMiniInst = mountMapLibreInstance(canvas, () => d, false);
          if (activeMiniInst) return;
        } catch {}
      }
      const pts = [];
      if (d.myPos) pts.push(d.myPos);
      if (d.partnerPos) pts.push(d.partnerPos);
      const fit = computeFitView(pts);
      const draw = () => drawCanvasFallback(canvas, Object.assign({}, d, fit, { requestRedraw: draw }));
      draw();
    },

    mountInteractive(canvas, getState) {
      if (!canvas) return null;
      if (canUseMapLibre()) {
        try {
          const ctrl = mountMapLibreInstance(canvas, getState, true);
          if (ctrl) return ctrl;
        } catch {}
      }
      const d0 = getState();
      const pts = [];
      if (d0.myPos) pts.push(d0.myPos);
      if (d0.partnerPos) pts.push(d0.partnerPos);
      const fit = computeFitView(pts);
      const view = { lat: fit.lat, lon: fit.lon, zoom: Math.round(fit.zoom) };
      const redraw = () => drawCanvasFallback(canvas, Object.assign({}, getState(), view, { requestRedraw: redraw }));
      redraw();
      return {
        isVector: false,
        redraw,
        toggle3D() { return false; },
        zoomIn() { view.zoom = Math.min(18, view.zoom + 1); redraw(); },
        zoomOut() { view.zoom = Math.max(4, view.zoom - 1); redraw(); },
        focus(lat, lon, z) { if (Number.isFinite(lat) && Number.isFinite(lon)) { view.lat = lat; view.lon = lon; if (z) view.zoom = Math.round(z); redraw(); } },
        fitAll() { const f = computeFitView([getState().myPos, getState().partnerPos]); view.lat = f.lat; view.lon = f.lon; view.zoom = Math.round(f.zoom); redraw(); },
        destroy() {}
      };
    }
  };
})();
