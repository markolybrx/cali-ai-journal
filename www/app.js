(() => {
  'use strict';

  const capPlugins = (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : {};

  const state = {
    version: '0.11.0',
    activeScreen: 'lock-screen',
    screenHistory: [],
    hasVault: false,
    bioAvailable: false,
    bioEnrolled: false,
    overlayStatus: {
      hasOverlayPerm: false,
      hasAccessibility: false,
      orbRunning: false,
      isPopup: false,
      isSilentOrDnd: false,
    },
    popupMode: false,
    stealthMode: false,
    pendingLaunchAction: null,
    pendingPopupFlag: false,
    commsTab: 'notes',
    settingsTab: 'android',
    messages: [],
    attachedImageDataUrl: null,
    chatBusy: false,
    selectedArtId: null,
    editingArt: false,
    selectedMemId: null,
    discoveredModels: { chat: [], voice: [] },
    importedEnvelope: null,
    weatherSummary: null,
    // Sight state
    sightActive: false,
    sightMode: 'guide',
    sightStream: null,
    sightTorch: false,
    sightLiveOn: false,
    sightPrevGray: null,
    sightFrameTimer: null,
    // Live Voice WebSocket state
    voiceWs: null,
    voiceAudioCtx: null,
    voiceMicStream: null,
    voiceProcessor: null,
    voiceMuted: false,
    voiceNextPlayTime: 0,
    voiceResumptionHandle: null,
    voiceActiveMode: 'voice',
    // Memory 3D animation
    memAnimId: null,
    memOrbitYaw: 0,
    memOrbitPitch: 0.2,
    memNodes2D: [],
    // Desk HUD clock
    hudInterval: null,
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg, ms = 2600) {
    const el = $('toast');
    if (!el) return;
    el.textContent = String(msg || '');
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), ms);
  }

  function haptic(pattern = 'light') {
    try {
      if (window.CaliBrain && window.CaliBrain.hapticTap) window.CaliBrain.hapticTap(pattern);
    } catch {}
  }

  function applyThemeFromBrain(brain) {
    const prefs = (brain && brain.preferences) || {};
    const theme = prefs.theme || 'nocturne';
    const accent = prefs.accent || 'marigold';
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-accent', accent);
    document.querySelectorAll('[data-theme-val]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-theme-val') === theme);
    });
    document.querySelectorAll('[data-accent-val]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-accent-val') === accent);
    });
  }

  function applyStealthStyle(enabled) {
    state.stealthMode = Boolean(enabled);
    document.body.classList.toggle('cinema-stealth', state.stealthMode);
  }

  function applyPopupWindowStyle(isPopup) {
    state.popupMode = Boolean(isPopup);
    document.body.classList.toggle('popup-mode', state.popupMode);
    const pill = $('chat-popup-pill');
    const expBtn = $('btn-chat-expand');
    if (pill) pill.classList.toggle('hidden', !state.popupMode);
    if (expBtn) expBtn.classList.toggle('hidden', !state.popupMode);
  }

  function navigateTo(screenId, pushHistory = true) {
    if (state.activeScreen === 'memory-screen' && screenId !== 'memory-screen') {
      stopMemoryCoreCanvas();
    }
    if (state.activeScreen === 'desk-hud-screen' && screenId !== 'desk-hud-screen') {
      clearInterval(state.hudInterval);
      state.hudInterval = null;
    }
    if (pushHistory && state.activeScreen && state.activeScreen !== screenId && state.activeScreen !== 'lock-screen') {
      state.screenHistory.push(state.activeScreen);
      if (state.screenHistory.length > 12) state.screenHistory.shift();
    }
    document.querySelectorAll('.screen').forEach((s) => s.classList.remove('screen-active'));
    const next = $(screenId);
    if (next) next.classList.add('screen-active');
    state.activeScreen = screenId;

    if (screenId === 'dashboard-screen') renderDashboard();
    else if (screenId === 'chat-screen') renderChat();
    else if (screenId === 'artifacts-screen') renderArtifactsList();
    else if (screenId === 'artifact-viewer-screen') renderArtifactScreen();
    else if (screenId === 'research-screen') renderResearchScreen();
    else if (screenId === 'memory-screen') startMemoryCoreCanvas();
    else if (screenId === 'memory-inspector-screen') renderMemoryInspector();
    else if (screenId === 'decisions-screen') renderDecisionsScreen();
    else if (screenId === 'lan-screen') refreshLanScreen();
    else if (screenId === 'settings-screen') renderSettingsScreen();
    else if (screenId === 'desk-hud-screen') startDeskHud();
  }

  // Adaptive wrappers so Part 2 always matches Part 1 signatures safely
  async function invokeRunChatTurn(userText, imageDataUrl) {
    const brain = window.CaliVault.getBrain();
    const fn = window.CaliBrain && window.CaliBrain.runChatTurn;
    if (!fn) throw new Error('CaliBrain.runChatTurn unavailable');
    const sig = fn.toString().slice(0, 180);
    const m = sig.match(/runChatTurn\s*\(([^)]*)\)/);
    const params = m ? m[1].split(',').map((p) => p.trim().split('=')[0].trim()).filter(Boolean) : [];
    const history = state.messages.slice(-16).map((x) => ({ role: x.role, text: x.text }));
    if (!params.length) return await fn(userText, { imageDataUrl, history });
    const args = params.map((p) => {
      if (/brain/i.test(p)) return brain;
      if (/hist|msg|turn/i.test(p)) return history;
      if (/img|image|photo|dataurl/i.test(p)) return imageDataUrl || null;
      if (/opt|cfg|config/i.test(p)) return { imageDataUrl: imageDataUrl || null, history };
      return userText;
    });
    return await fn(...args);
  }

  function extractKeyList(brain) {
    if (!brain) return [];
    const out = [];
    if (Array.isArray(brain.apiKeys)) {
      for (const k of brain.apiKeys) {
        const val = typeof k === 'string' ? k : (k && (k.key || k.value));
        if (val && !out.includes(val)) out.push(val);
      }
    }
    if (brain.apiKey && !out.includes(brain.apiKey)) out.unshift(brain.apiKey);
    if (brain.settings && Array.isArray(brain.settings.apiKeys)) {
      for (const k of brain.settings.apiKeys) {
        const val = typeof k === 'string' ? k : (k && (k.key || k.value));
        if (val && !out.includes(val)) out.push(val);
      }
    }
    return out;
  }

  function getModelConfig(brain) {
    const m = (brain && brain.models) || {};
    return {
      chatPrimary: m.chatPrimary || (brain && brain.chatModel) || '',
      chatSecondary: m.chatSecondary || '',
      voicePrimary: m.voicePrimary || (brain && brain.voiceModel) || '',
      voiceSecondary: m.voiceSecondary || '',
    };
  }

  async function persistBrain(brain) {
    await window.CaliVault.seal(brain);
    try {
      if (window.CaliBrain && window.CaliBrain.syncHomeWidget) {
        await window.CaliBrain.syncHomeWidget(brain, {});
      }
    } catch {}
  }

  // =========================================================================
  // RENDERERS
  // =========================================================================
  function render() {
    if (!window.CaliVault.isUnlocked()) {
      navigateTo('lock-screen', false);
      renderLockScreen();
      return;
    }
    const brain = window.CaliVault.getBrain();
    applyThemeFromBrain(brain);
    if (state.activeScreen === 'lock-screen') {
      navigateTo(state.popupMode ? 'chat-screen' : 'dashboard-screen', false);
    } else {
      navigateTo(state.activeScreen, false);
    }
  }

  function renderLockScreen() {
    const existing = $('lock-existing');
    const setup = $('lock-setup');
    const bioBtn = $('btn-bio-unlock');
    if (state.hasVault) {
      existing.classList.remove('hidden');
      setup.classList.add('hidden');
      bioBtn.classList.toggle('hidden', !(state.bioAvailable && state.bioEnrolled));
    } else {
      existing.classList.add('hidden');
      setup.classList.remove('hidden');
    }
  }

  function renderDashboard() {
    const brain = window.CaliVault.getBrain();
    if (!brain) return;
    applyThemeFromBrain(brain);

    const now = new Date();
    $('dash-date').textContent = now.toLocaleDateString(undefined, {
      weekday: 'long', month: 'short', day: 'numeric',
    });

    const keys = extractKeyList(brain);
    const mc = getModelConfig(brain);
    const modelLabel = mc.chatPrimary || 'Auto-detect models in Brain';
    $('dash-status-line').textContent = `${keys.length} key${keys.length === 1 ? '' : 's'} · ${modelLabel}`;

    try {
      const greeting = window.CaliBrain.generateDynamicGreeting
        ? window.CaliBrain.generateDynamicGreeting(brain)
        : '';
      $('dash-greeting').textContent = greeting || 'Ready whenever you are.';
    } catch {
      $('dash-greeting').textContent = 'Ready whenever you are.';
    }

    // Floating Orb chip state
    const orbBtn = $('btn-dash-orb');
    const orbLbl = $('dash-orb-label');
    const orbOn = Boolean(state.overlayStatus && state.overlayStatus.orbRunning);
    orbBtn.classList.toggle('active', orbOn);
    orbLbl.textContent = orbOn ? 'Orb On' : 'Float Orb';

    // Decisions
    const pending = (brain.decisions || []).filter((d) => d.status === 'pending' || !d.status);
    $('decisions-count').textContent = String(pending.length);
    $('decisions-dot').className = pending.length ? 'dot-accent' : 'dot-muted';
    $('decisions-title').textContent = pending.length ? `${pending.length} pending approval${pending.length === 1 ? '' : 's'}` : 'All caught up';
    $('decisions-sub').textContent = pending.length ? (pending[0].title || pending[0].summary || 'Tap to review') : 'No approvals waiting right now';

    // Background Simulations (Deep Research)
    const jobs = Array.isArray(brain.researchJobs) ? brain.researchJobs : [];
    const resWrap = $('dash-research-list');
    if (!jobs.length) {
      resWrap.innerHTML = '<p class="card-empty">Ask Cali to research a topic asynchronously in the background across your K0-K4 keys.</p>';
    } else {
      resWrap.innerHTML = '';
      jobs.slice(0, 3).forEach((job) => {
        const row = document.createElement('div');
        row.className = 'item-row clickable';
        const pct = Math.max(0, Math.min(100, Number(job.progress || 0)));
        row.innerHTML = `
          <div class="item-row-col">
            <div class="item-title">${escapeHtml(job.topic || 'Research Job')}</div>
            <div class="item-sub">${escapeHtml(job.status || 'queued')} · ${pct}%${job.nextWakeAt ? ' · Auto-wake scheduled' : ''}</div>
            <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
          </div>`;
        row.addEventListener('click', () => navigateTo('research-screen'));
        resWrap.appendChild(row);
      });
    }

    // Comms & Notes tabs
    document.querySelectorAll('[data-comms-tab]').forEach((t) => {
      t.classList.toggle('active', t.getAttribute('data-comms-tab') === state.commsTab);
    });
    renderCommsBody(brain);

    // Today's Flow
    const tasks = Array.isArray(brain.tasks) ? brain.tasks : [];
    const remaining = tasks.filter((t) => !t.done).length;
    $('dash-flow-count').textContent = `${remaining} remaining`;
    const flowEl = $('dash-flow-list');
    if (!tasks.length) {
      flowEl.innerHTML = '<p class="card-empty">No reminders yet.</p>';
    } else {
      flowEl.innerHTML = '';
      tasks.slice(0, 8).forEach((t, idx) => {
        const row = document.createElement('div');
        row.className = 'item-row';
        row.innerHTML = `
          <label style="display:flex;align-items:center;gap:10px;flex:1;cursor:pointer;">
            <input type="checkbox" ${t.done ? 'checked' : ''} />
            <span class="${t.done ? 'done-text' : ''}">${escapeHtml(t.title || t.text || '')}</span>
          </label>
          <button class="icon-btn" type="button" aria-label="Remove">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>`;
        row.querySelector('input').addEventListener('change', async (e) => {
          t.done = e.target.checked;
          await persistBrain(brain);
          renderDashboard();
        });
        row.querySelector('button').addEventListener('click', async () => {
          brain.tasks.splice(idx, 1);
          await persistBrain(brain);
          renderDashboard();
        });
        flowEl.appendChild(row);
      });
    }

    // Memory Core summary
    const mems = Array.isArray(brain.memories) ? brain.memories : [];
    $('dash-memory-summary').textContent = mems.length
      ? `${mems.length} encrypted memory node${mems.length === 1 ? '' : 's'} active in your JARVIS Core.`
      : 'Your JARVIS-tech Memory Core is ready.';

    // Backup / Evolution
    const bInfo = window.CaliVault.getLastBackupInfo ? window.CaliVault.getLastBackupInfo() : null;
    const when = bInfo && bInfo.at ? new Date(bInfo.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Ready';
    const artCount = (brain.artifacts || []).length;
    $('dash-evolution-summary').textContent = `${mems.length} memories · ${artCount} artifacts · Vault sync: ${when}`;
  }

  function renderCommsBody(brain) {
    const body = $('dash-comms-body');
    body.innerHTML = '';
    if (state.commsTab === 'notes') {
      const notes = Array.isArray(brain.notes) ? brain.notes : [];
      if (!notes.length) {
        body.innerHTML = '<p class="card-empty">No active notes. Add one below or ask Cali.</p>';
      } else {
        notes.slice(0, 5).forEach((n, i) => {
          const row = document.createElement('div');
          row.className = 'item-row';
          row.innerHTML = `
            <div class="item-row-col">
              <div class="item-title">${escapeHtml(n.title || n.text || 'Note')}</div>
              <div class="item-sub">${escapeHtml(n.body || n.createdAt || '')}</div>
            </div>
            <button class="icon-btn" type="button"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button>`;
          row.querySelector('button').addEventListener('click', async () => {
            brain.notes.splice(i, 1);
            await persistBrain(brain);
            renderDashboard();
          });
          body.appendChild(row);
        });
      }
      const addRow = document.createElement('div');
      addRow.className = 'inline-add-row';
      addRow.innerHTML = '<input id="input-quick-note" class="input input-sm" type="text" placeholder="Quick note..." /><button id="btn-add-note" class="btn btn-secondary btn-sm" type="button">Save</button>';
      addRow.querySelector('#btn-add-note').addEventListener('click', async () => {
        const inp = addRow.querySelector('#input-quick-note');
        const txt = inp.value.trim();
        if (!txt) return;
        brain.notes = brain.notes || [];
        brain.notes.unshift({ id: 'n_' + Date.now(), title: txt, createdAt: new Date().toLocaleString() });
        await persistBrain(brain);
        renderDashboard();
      });
      body.appendChild(addRow);
    } else if (state.commsTab === 'artifacts') {
      const arts = Array.isArray(brain.artifacts) ? brain.artifacts : [];
      if (!arts.length) {
        body.innerHTML = '<p class="card-empty">No artifacts yet. Ask Cali to draft a doc or run a simulation.</p>';
      } else {
        arts.slice(0, 4).forEach((a) => {
          const row = document.createElement('div');
          row.className = 'item-row clickable';
          row.innerHTML = `<div class="item-row-col"><div class="item-title">${escapeHtml(a.title || 'Untitled')}</div><div class="item-sub">${escapeHtml((a.type || 'markdown').toUpperCase())}</div></div>`;
          row.addEventListener('click', () => openArtifactViewer(a.id));
          body.appendChild(row);
        });
      }
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'item-row';
      wrap.innerHTML = `
        <div class="item-row-col">
          <div class="item-title">Local Weather &amp; Ambient Check</div>
          <div class="item-sub">${escapeHtml(state.weatherSummary || 'Tap Refresh to fetch local weather & alerts.')}</div>
        </div>
        <button class="btn btn-secondary btn-xs" type="button">Refresh</button>`;
      wrap.querySelector('button').addEventListener('click', async () => {
        try {
          state.weatherSummary = 'Checking location & weather...';
          renderCommsBody(brain);
          const loc = await window.CaliBrain.getNativeLocation(brain, true);
          const w = await window.CaliBrain.fetchWeatherAndCalamity(loc);
          state.weatherSummary = (w && (w.summary || w.description || `${w.tempC}C ${w.condition || ''}`)) || 'Weather updated';
          renderCommsBody(brain);
        } catch (err) {
          state.weatherSummary = 'Weather check unavailable: ' + err.message;
          renderCommsBody(brain);
        }
      });
      body.appendChild(wrap);
    }
  }

  function renderChat() {
    const brain = window.CaliVault.getBrain();
    const mc = getModelConfig(brain);
    $('chat-model-sub').textContent = `Self-Learning · ${mc.chatPrimary || 'Auto Failover'}${state.stealthMode ? ' · Cinema Stealth' : ''}`;
    const list = $('chat-messages');
    list.innerHTML = '';

    if (!state.messages.length) {
      const empty = document.createElement('div');
      empty.className = 'msg-wrap cali';
      empty.innerHTML = '<div class="msg-bubble">Hi! Ask me anything, attach a photo, launch Cali Sight, or tap Peek to describe your screen.</div>';
      list.appendChild(empty);
    }

    state.messages.forEach((m) => {
      const wrap = document.createElement('div');
      wrap.className = 'msg-wrap ' + (m.role === 'user' ? 'user' : 'cali');
      if (m.imageDataUrl) {
        const img = document.createElement('img');
        img.className = 'msg-img';
        img.src = m.imageDataUrl;
        wrap.appendChild(img);
      }
      const bub = document.createElement('div');
      bub.className = 'msg-bubble';
      bub.textContent = m.text || '';
      wrap.appendChild(bub);

      if (Array.isArray(m.chips) && m.chips.length) {
        const row = document.createElement('div');
        row.className = 'chip-row';
        m.chips.forEach((chip) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'action-chip';
          b.textContent = typeof chip === 'string' ? chip : (chip.label || chip.prompt || 'Action');
          b.addEventListener('click', () => {
            const prompt = typeof chip === 'string' ? chip : (chip.prompt || chip.label);
            handleChipAction(prompt, m.peekContext || '');
          });
          row.appendChild(b);
        });
        wrap.appendChild(row);
      }

      if (m.meta) {
        const meta = document.createElement('div');
        meta.className = 'msg-meta';
        meta.textContent = m.meta;
        wrap.appendChild(meta);
      }
      list.appendChild(wrap);
    });
    list.scrollTop = list.scrollHeight;
  }

  async function handleChipAction(prompt, peekContext) {
    if (/deep research/i.test(prompt)) {
      const topic = peekContext ? `${prompt}: ${peekContext.slice(0, 220)}` : prompt;
      try {
        await window.CaliBrain.startDeepResearch(topic);
        showToast('Background Deep Research started');
        navigateTo('research-screen');
      } catch (e) {
        showToast('Research error: ' + e.message);
      }
      return;
    }
    if (/save to memory/i.test(prompt) && peekContext) {
      const brain = window.CaliVault.getBrain();
      window.CaliBrain.upsertMemoryInBrain(brain, { action: 'add', category: 'fact', content: peekContext.slice(0, 300) });
      await persistBrain(brain);
      showToast('Saved screen summary to Memory Core');
      return;
    }
    $('input-chat-msg').value = peekContext ? `${prompt} regarding what was on my screen.` : prompt;
    sendChatMessage();
  }

  async function sendChatMessage() {
    if (state.chatBusy) return;
    const inp = $('input-chat-msg');
    const text = inp.value.trim();
    const img = state.attachedImageDataUrl;
    if (!text && !img) return;

    inp.value = '';
    state.attachedImageDataUrl = null;
    $('chat-attach-preview').classList.add('hidden');
    state.messages.push({ role: 'user', text: text || 'Analyze this image', imageDataUrl: img || null });
    state.chatBusy = true;
    renderChat();
    haptic('light');

    try {
      const res = await invokeRunChatTurn(text || 'Analyze this image', img);
      const replyText = typeof res === 'string' ? res : (res && (res.reply || res.text || res.message)) || 'Done.';
      const metaParts = [];
      if (res && res.model) metaParts.push(res.model);
      if (res && res.keyLabel) metaParts.push(res.keyLabel);
      if (res && res.artifactId) metaParts.push('Artifact updated');
      state.messages.push({
        role: 'cali',
        text: replyText,
        meta: metaParts.join(' · ') || 'Synced & backed up',
      });
    } catch (err) {
      state.messages.push({ role: 'cali', text: `Error: ${err.message}`, meta: 'Error' });
    } finally {
      state.chatBusy = false;
      renderChat();
    }
  }

  // =========================================================================
  // PROACTIVE SCREEN PEEK
  // =========================================================================
  async function handleProactiveScreenPeek(existingCapture) {
    navigateTo('chat-screen');
    state.messages.push({
      role: 'cali',
      text: 'Peeking at your screen silently...',
      meta: 'Screen Peek',
    });
    renderChat();

    try {
      let cap = existingCapture;
      if (!cap && window.CaliBrain.consumeScreenPeekNative) {
        cap = await window.CaliBrain.consumeScreenPeekNative();
      }
      if (!cap || (!cap.screenshotBase64 && !cap.screenText && !cap.imageDataUrl)) {
        if (window.CaliBrain.triggerScreenPeekNative) {
          await window.CaliBrain.triggerScreenPeekNative();
          await new Promise((r) => setTimeout(r, 900));
          cap = await window.CaliBrain.consumeScreenPeekNative();
        }
      }
      if (!cap || (!cap.screenshotBase64 && !cap.screenText && !cap.imageDataUrl)) {
        state.messages[state.messages.length - 1] = {
          role: 'cali',
          text: 'Screen Peek needs Accessibility permission first. Open Control Center -> Android -> Screen Peek Service.',
          meta: 'Permission needed',
        };
        renderChat();
        return;
      }

      const res = await window.CaliBrain.analyzeScreenPeek(cap);
      const desc = (res && (res.description || res.summary || res.text)) || 'I captured your screen. What would you like me to do with it?';
      const chips = (res && Array.isArray(res.chips) && res.chips.length)
        ? res.chips
        : ['Explain this', 'Web Search details', 'Save to Memory', 'Deep Research'];
      const previewImg = cap.imageDataUrl || (cap.screenshotBase64 ? `data:image/jpeg;base64,${cap.screenshotBase64}` : null);

      state.messages[state.messages.length - 1] = {
        role: 'cali',
        text: desc,
        imageDataUrl: previewImg,
        chips,
        peekContext: desc,
        meta: 'Proactive Screen Peek · RAM-only capture',
      };
      renderChat();
    } catch (err) {
      state.messages[state.messages.length - 1] = {
        role: 'cali',
        text: 'Screen Peek failed: ' + err.message,
        meta: 'Error',
      };
      renderChat();
    }
  }

  // =========================================================================
  // CALI SIGHT (LIVE CAMERA VISION GUIDE & OBJECT VERIFIER)
  // =========================================================================
  async function startSightScreen(mode = 'guide') {
    state.sightMode = mode === 'confirm' ? 'confirm' : 'guide';
    state.sightActive = true;
    state.sightPrevGray = null;
    updateSightModeUI();
    navigateTo('sight-screen');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      state.sightStream = stream;
      const vid = $('sight-video');
      vid.srcObject = stream;
      await vid.play();
      $('sight-fps-badge').textContent = `${state.sightMode === 'guide' ? 'Guide Mode' : 'Confirm Mode'} · Camera Live`;
    } catch (err) {
      $('sight-transcript').textContent = 'Camera unavailable: ' + err.message;
      showToast('Camera permission needed for Cali Sight');
    }
  }

  function updateSightModeUI() {
    $('btn-sight-guide').classList.toggle('active', state.sightMode === 'guide');
    $('btn-sight-confirm').classList.toggle('active', state.sightMode === 'confirm');
    $('sight-fps-badge').textContent = state.sightLiveOn
      ? `Live ${state.sightMode.toUpperCase()} · Motion-aware FPS`
      : `${state.sightMode === 'guide' ? 'Guide Mode' : 'Confirm Mode'} · Tap screen or Confirm Frame`;
  }

  function captureSightFrame(maxDim = 640, quality = 0.72) {
    const vid = $('sight-video');
    const canvas = $('sight-canvas');
    if (!vid || !vid.videoWidth || !vid.videoHeight) return null;
    const scale = Math.min(1, maxDim / Math.max(vid.videoWidth, vid.videoHeight));
    const w = Math.max(16, Math.round(vid.videoWidth * scale));
    const h = Math.max(16, Math.round(vid.videoHeight * scale));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(vid, 0, 0, w, h);

    // Downsample grayscale 64x64 for motion-aware FPS throttling
    const smallW = 64, smallH = 64;
    const imgData = ctx.getImageData(0, 0, Math.min(w, smallW), Math.min(h, smallH)).data;
    const gray = new Uint8Array(imgData.length / 4);
    for (let i = 0, j = 0; i < imgData.length; i += 4, j++) {
      gray[j] = (imgData[i] * 77 + imgData[i + 1] * 150 + imgData[i + 2] * 29) >> 8;
    }
    return { dataUrl: canvas.toDataURL('image/jpeg', quality), gray };
  }

  async function runSightSnapshotConfirm() {
    const frame = captureSightFrame(768, 0.78);
    if (!frame) {
      showToast('Camera not ready yet');
      return;
    }
    haptic('medium');
    const q = $('input-sight-question').value.trim();
    $('sight-transcript').textContent = 'Analyzing frame...';
    try {
      const res = await window.CaliBrain.analyzeSightSnapshot(frame.dataUrl, state.sightMode, q);
      const txt = typeof res === 'string' ? res : (res && (res.text || res.description || res.answer)) || 'No details returned.';
      $('sight-transcript').textContent = txt;
      if (!state.stealthMode && 'speechSynthesis' in window && !state.sightLiveOn) {
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(txt);
          u.rate = 1.05;
          window.speechSynthesis.speak(u);
        } catch {}
      }
    } catch (err) {
      $('sight-transcript').textContent = 'Vision check error: ' + err.message;
    }
  }

  async function toggleSightTorch() {
    if (!state.sightStream) return;
    const track = state.sightStream.getVideoTracks()[0];
    if (!track || !track.applyConstraints) {
      showToast('Flashlight control not supported on this track');
      return;
    }
    state.sightTorch = !state.sightTorch;
    try {
      await track.applyConstraints({ advanced: [{ torch: state.sightTorch }] });
      showToast(state.sightTorch ? 'Torch On' : 'Torch Off');
    } catch {
      state.sightTorch = false;
      showToast('Torch unavailable on this camera');
    }
  }

  function startSightFrameLoop() {
    clearTimeout(state.sightFrameTimer);
    const tick = () => {
      if (!state.sightActive || !state.sightLiveOn) return;
      const frame = captureSightFrame(512, 0.65);
      let nextDelay = 1000;
      if (frame) {
        let diff = 100;
        if (state.sightPrevGray && window.CaliBrain.computeGrayDiff) {
          try { diff = window.CaliBrain.computeGrayDiff(state.sightPrevGray, frame.gray); } catch {}
        }
        state.sightPrevGray = frame.gray;
        // 1.0 fps when moving, 0.25 fps (4000ms) when scene is steady
        const moving = diff > 8;
        nextDelay = moving ? 1000 : 4000;
        $('sight-fps-badge').textContent = `Live ${state.sightMode.toUpperCase()} · ${moving ? '1.0 fps (moving)' : '0.25 fps (steady)'}`;

        if (state.voiceWs && state.voiceWs.readyState === WebSocket.OPEN) {
          const b64 = frame.dataUrl.split(',')[1];
          state.voiceWs.send(JSON.stringify({
            realtimeInput: {
              mediaChunks: [{ mimeType: 'image/jpeg', data: b64 }],
            },
          }));
        }
      }
      state.sightFrameTimer = setTimeout(tick, nextDelay);
    };
    tick();
  }

  async function toggleSightLiveStream() {
    if (state.sightLiveOn) {
      state.sightLiveOn = false;
      clearTimeout(state.sightFrameTimer);
      stopVoice();
      $('btn-sight-live-toggle').textContent = 'Start Live Voice + Vision Guide';
      updateSightModeUI();
      return;
    }
    state.sightLiveOn = true;
    $('btn-sight-live-toggle').textContent = 'Stop Live Guide';
    updateSightModeUI();
    await startVoiceSession('sight');
    startSightFrameLoop();
  }

  function stopSightScreen() {
    state.sightActive = false;
    state.sightLiveOn = false;
    clearTimeout(state.sightFrameTimer);
    if (state.voiceActiveMode === 'sight') stopVoice();
    if (state.sightStream) {
      state.sightStream.getTracks().forEach((t) => t.stop());
      state.sightStream = null;
    }
    state.sightTorch = false;
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
    handleBackNavigation(true);
  }

  // =========================================================================
  // GEMINI LIVE VOICE + SESSION RESUMPTION + SCREEN-OFF FOREGROUND SERVICE
  // =========================================================================
  async function startVoiceSession(mode = 'voice') {
    const brain = window.CaliVault.getBrain();
    const keys = extractKeyList(brain);
    if (!keys.length) {
      showToast('Add a Gemini API key in Control Center -> Brain first');
      return;
    }
    const candidates = window.CaliBrain.getVoiceCandidates ? window.CaliBrain.getVoiceCandidates(brain) : [];
    const model = candidates[0] || getModelConfig(brain).voicePrimary;
    if (!model) {
      showToast('Detect and select a Voice model in Control Center -> Brain');
      return;
    }

    state.voiceActiveMode = mode;
    if (mode === 'voice') {
      $('voice-overlay').classList.remove('hidden');
      $('voice-status').textContent = `Connecting (${model})...`;
    } else {
      $('sight-transcript').textContent = `Connecting Live Sight (${model})...`;
    }

    try {
      if (window.CaliBrain.setVoiceForegroundActive) {
        await window.CaliBrain.setVoiceForegroundActive(true, mode === 'sight' ? 'Cali Sight Live Guide' : 'Cali Live Voice');
      }
    } catch {}

    let keyIdx = 0;
    const connectAttempt = async () => {
      const apiKey = keys[keyIdx % keys.length];
      const normalizedModel = model.startsWith('models/') ? model : `models/${model}`;
      const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;

      const ws = new WebSocket(wsUrl);
      state.voiceWs = ws;

      ws.onopen = async () => {
        const sysPrompt = mode === 'sight' && window.CaliBrain.getSightSystemInstruction
          ? window.CaliBrain.getSightSystemInstruction(brain, state.sightMode)
          : 'You are Cali, a warm, concise, proactive JARVIS-like personal companion. Answer clearly and naturally.';

        const setupPayload = {
          setup: {
            model: normalizedModel,
            generationConfig: {
              responseModalities: state.stealthMode ? ['TEXT'] : ['AUDIO'],
            },
            systemInstruction: { parts: [{ text: sysPrompt }] },
            contextWindowCompression: { slidingWindow: {} },
            sessionResumption: state.voiceResumptionHandle ? { handle: state.voiceResumptionHandle } : {},
          },
        };
        if (window.CaliBrain.LIVE_VOICE_TOOLS && window.CaliBrain.LIVE_VOICE_TOOLS.length) {
          setupPayload.setup.tools = window.CaliBrain.LIVE_VOICE_TOOLS;
        }
        ws.send(JSON.stringify(setupPayload));

        if (mode === 'voice') $('voice-status').textContent = `Live · ${model}`;
        else $('sight-transcript').textContent = 'Live Sight active. Point your camera and speak anytime.';

        try {
          await startMicCapture(ws);
        } catch (err) {
          showToast('Mic error: ' + err.message);
        }
      };

      ws.onmessage = async (evt) => {
        try {
          const raw = evt.data instanceof Blob ? await evt.data.text() : evt.data;
          const msg = JSON.parse(raw);

          if (msg.sessionResumptionUpdate && msg.sessionResumptionUpdate.newHandle) {
            state.voiceResumptionHandle = msg.sessionResumptionUpdate.newHandle;
          }
          if (msg.goAway) {
            showToast('Rotating Live session seamlessly...');
            try { ws.close(); } catch {}
            setTimeout(() => { if (state.voiceWs) connectAttempt(); }, 400);
            return;
          }
          if (msg.toolCall && Array.isArray(msg.toolCall.functionCalls)) {
            const responses = [];
            for (const fc of msg.toolCall.functionCalls) {
              const out = await window.CaliBrain.executeVoiceTool(fc.name, fc.args || {});
              responses.push({ id: fc.id, name: fc.name, response: { result: out } });
            }
            ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
          }
          const parts = msg.serverContent && msg.serverContent.modelTurn && msg.serverContent.modelTurn.parts;
          if (Array.isArray(parts)) {
            for (const p of parts) {
              if (p.text) {
                if (mode === 'sight') $('sight-transcript').textContent = p.text;
                else $('voice-transcript').textContent = p.text;
              }
              if (p.inlineData && p.inlineData.data && !state.stealthMode) {
                playPcm24k(p.inlineData.data);
              }
            }
          }
        } catch {}
      };

      ws.onerror = () => {
        if (keyIdx + 1 < keys.length) {
          keyIdx++;
          connectAttempt();
        } else {
          showToast('Live Voice connection interrupted');
        }
      };
    };

    connectAttempt();
  }

  async function startMicCapture(ws) {
    if (state.voiceMicStream) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, sampleRate: 16000, echoCancellation: true, noiseSuppression: true },
    });
    state.voiceMicStream = stream;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx({ sampleRate: 16000 });
    state.voiceAudioCtx = ctx;
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    state.voiceProcessor = proc;

    proc.onaudioprocess = (e) => {
      if (state.voiceMuted || !ws || ws.readyState !== WebSocket.OPEN) return;
      const f32 = e.inputBuffer.getChannelData(0);
      const pcm = new Int16Array(f32.length);
      for (let i = 0; i < f32.length; i++) {
        const s = Math.max(-1, Math.min(1, f32[i]));
        pcm[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
      }
      const bytes = new Uint8Array(pcm.buffer);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      ws.send(JSON.stringify({
        realtimeInput: { mediaChunks: [{ mimeType: 'audio/pcm;rate=16000', data: btoa(bin) }] },
      }));
    };
    src.connect(proc);
    proc.connect(ctx.destination);
  }

  function playPcm24k(b64) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!state.voiceAudioCtx) state.voiceAudioCtx = new AudioCtx({ sampleRate: 24000 });
      const ctx = state.voiceAudioCtx;
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const view = new DataView(bytes.buffer);
      const samples = bytes.length / 2;
      const buf = ctx.createBuffer(1, samples, 24000);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < samples; i++) ch[i] = view.getInt16(i * 2, true) / 32768;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      const now = ctx.currentTime;
      const startAt = Math.max(now, state.voiceNextPlayTime);
      src.start(startAt);
      state.voiceNextPlayTime = startAt + buf.duration;
      const orb = $('voice-orb');
      if (orb) {
        orb.classList.add('speaking');
        clearTimeout(playPcm24k._t);
        playPcm24k._t = setTimeout(() => orb.classList.remove('speaking'), Math.max(250, buf.duration * 1000));
      }
    } catch {}
  }

  function stopVoice() {
    try { if (state.voiceWs) state.voiceWs.close(); } catch {}
    state.voiceWs = null;
    try { if (state.voiceProcessor) state.voiceProcessor.disconnect(); } catch {}
    state.voiceProcessor = null;
    try { if (state.voiceMicStream) state.voiceMicStream.getTracks().forEach((t) => t.stop()); } catch {}
    state.voiceMicStream = null;
    try { if (state.voiceAudioCtx) state.voiceAudioCtx.close(); } catch {}
    state.voiceAudioCtx = null;
    state.voiceNextPlayTime = 0;
    $('voice-overlay').classList.add('hidden');
    try {
      if (window.CaliBrain && window.CaliBrain.setVoiceForegroundActive) {
        window.CaliBrain.setVoiceForegroundActive(false, '');
      }
    } catch {}
  }

  // =========================================================================
  // ARTIFACTS STUDIO + IN-ARTIFACT CO-PILOT
  // =========================================================================
  function renderArtifactsList() {
    const brain = window.CaliVault.getBrain();
    const q = ($('input-art-search').value || '').trim().toLowerCase();
    const arts = (brain.artifacts || []).filter((a) =>
      !q || (a.title || '').toLowerCase().includes(q) || (a.content || '').toLowerCase().includes(q)
    );
    const list = $('artifacts-list');
    list.innerHTML = '';
    if (!arts.length) {
      list.innerHTML = '<div class="card"><p class="card-empty">No matching artifacts yet.</p></div>';
      return;
    }
    arts.forEach((a) => {
      const row = document.createElement('div');
      row.className = 'card clickable';
      row.innerHTML = `
        <div class="card-head">
          <span class="card-kicker">${escapeHtml((a.type || 'markdown').toUpperCase())}</span>
          <span class="section-meta">${escapeHtml(a.updatedAt ? new Date(a.updatedAt).toLocaleDateString() : '')}</span>
        </div>
        <div class="card-title-sm">${escapeHtml(a.title || 'Untitled Artifact')}</div>
        <p class="card-sub mt-8">${escapeHtml((a.content || '').slice(0, 120))}</p>`;
      row.addEventListener('click', () => openArtifactViewer(a.id));
      list.appendChild(row);
    });
  }

  function openArtifactViewer(id) {
    state.selectedArtId = id;
    state.editingArt = false;
    navigateTo('artifact-viewer-screen');
  }

  function renderArtifactScreen() {
    const brain = window.CaliVault.getBrain();
    const art = (brain.artifacts || []).find((a) => a.id === state.selectedArtId);
    if (!art) {
      navigateTo('artifacts-screen', false);
      return;
    }
    $('artv-title').textContent = art.title || 'Untitled';
    $('artv-meta').textContent = `${(art.type || 'markdown').toUpperCase()} · ${(art.content || '').length} chars`;
    $('artv-content').textContent = art.content || '';
    $('artv-read-wrap').classList.toggle('hidden', state.editingArt);
    $('artv-edit-wrap').classList.toggle('hidden', !state.editingArt);
    if (state.editingArt) {
      $('artv-edit-title').value = art.title || '';
      $('artv-edit-text').value = art.content || '';
    }
  }

  // =========================================================================
  // BACKGROUND SIMULATIONS (demolab Deep Research)
  // =========================================================================
  function renderResearchScreen() {
    const brain = window.CaliVault.getBrain();
    const jobs = Array.isArray(brain.researchJobs) ? brain.researchJobs : [];
    const list = $('research-jobs-list');
    list.innerHTML = '';
    if (!jobs.length) {
      list.innerHTML = '<div class="card"><p class="card-empty">No simulations yet. Enter a topic above to run parallel multi-key Deep Research.</p></div>';
      return;
    }
    jobs.forEach((job) => {
      const card = document.createElement('div');
      card.className = 'card';
      const pct = Math.max(0, Math.min(100, Number(job.progress || 0)));
      const subQs = Array.isArray(job.subQuestions) ? job.subQuestions.length : 0;
      card.innerHTML = `
        <div class="card-head">
          <span class="card-kicker">${escapeHtml((job.status || 'queued').toUpperCase())}</span>
          <span class="badge-gold">${pct}%</span>
        </div>
        <div class="card-title-sm">${escapeHtml(job.topic || 'Untitled Research')}</div>
        <div class="card-sub mt-8">${subQs} sub-questions${job.statusNote ? ' · ' + escapeHtml(job.statusNote) : ''}</div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        <div class="btn-row mt-8">
          ${job.artifactId ? '<button class="btn btn-primary btn-xs btn-open-art" type="button">Open .md Checkpoint</button>' : ''}
          ${job.status !== 'completed' ? '<button class="btn btn-secondary btn-xs btn-run-job" type="button">Run / Wake Now</button>' : ''}
        </div>`;
      const openBtn = card.querySelector('.btn-open-art');
      if (openBtn) openBtn.addEventListener('click', () => openArtifactViewer(job.artifactId));
      const runBtn = card.querySelector('.btn-run-job');
      if (runBtn) {
        runBtn.addEventListener('click', async () => {
          showToast('Waking research job...');
          try { await window.CaliBrain.runDeepResearchJob(job.id); } catch (e) { showToast(e.message); }
          renderResearchScreen();
        });
      }
      list.appendChild(card);
    });
  }

  // =========================================================================
  // JARVIS-TECH 3D MEMORY CORE (Pure White Brain Light + HUD Rings, Zero Clutter)
  // =========================================================================
  function startMemoryCoreCanvas() {
    const brain = window.CaliVault.getBrain();
    const mems = Array.isArray(brain.memories) ? brain.memories : [];
    $('mem-count-sub').textContent = `${mems.length} luminous memory node${mems.length === 1 ? '' : 's'}`;

    const canvas = $('memory-canvas');
    const ctx = canvas.getContext('2d');
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const spherePts = mems.map((m, idx) => {
      const phi = Math.acos(1 - 2 * ((idx + 0.5) / Math.max(1, mems.length)));
      const theta = Math.PI * (1 + Math.sqrt(5)) * idx;
      return {
        mem: m,
        x: Math.sin(phi) * Math.cos(theta),
        y: Math.cos(phi),
        z: Math.sin(phi) * Math.sin(theta),
      };
    });

    let t = 0;
    const draw = () => {
      if (state.activeScreen !== 'memory-screen') return;
      t += 0.008;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const cx = w / 2;
      const cy = h / 2;
      const rBase = Math.min(w, h) * 0.33;

      ctx.clearRect(0, 0, w, h);

      // 60-tick holographic compass ring
      ctx.save();
      ctx.translate(cx, cy);
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2 + t * 0.25;
        const inner = rBase * 1.12;
        const outer = i % 5 === 0 ? rBase * 1.2 : rBase * 1.16;
        ctx.strokeStyle = i % 5 === 0 ? 'rgba(229, 207, 168, 0.38)' : 'rgba(229, 207, 168, 0.14)';
        ctx.lineWidth = i % 5 === 0 ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
        ctx.stroke();
      }

      // Counter-rotating HUD arc brackets
      ctx.strokeStyle = 'rgba(229, 207, 168, 0.35)';
      ctx.lineWidth = 2;
      for (let k = 0; k < 3; k++) {
        const start = t * 0.6 + (k * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(0, 0, rBase * 0.96, start, start + 0.75);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(158, 194, 230, 0.25)';
      ctx.lineWidth = 1.5;
      for (let k = 0; k < 4; k++) {
        const start = -t * 0.45 + (k * Math.PI) / 2;
        ctx.beginPath();
        ctx.arc(0, 0, rBase * 0.72, start, start + 0.55);
        ctx.stroke();
      }

      // Radar sweep cone
      const sweep = t * 1.1;
      const gradSweep = ctx.createRadialGradient(0, 0, 8, 0, 0, rBase * 1.1);
      gradSweep.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
      gradSweep.addColorStop(1, 'rgba(229, 207, 168, 0)');
      ctx.fillStyle = gradSweep;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, rBase * 1.1, sweep, sweep + 0.45);
      ctx.closePath();
      ctx.fill();

      // Glowing pure-white central brain core
      const coreGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, rBase * 0.36);
      coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      coreGrad.addColorStop(0.28, 'rgba(255, 252, 245, 0.72)');
      coreGrad.addColorStop(0.65, 'rgba(229, 207, 168, 0.18)');
      coreGrad.addColorStop(1, 'rgba(229, 207, 168, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(0, 0, rBase * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Floating luminous memory orbs (zero text clutter, zero connecting lines)
      const yaw = state.memOrbitYaw + t * 0.55;
      const pitch = state.memOrbitPitch;
      const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch), sinP = Math.sin(pitch);

      const projected = spherePts.map((pt) => {
        const x1 = pt.x * cosY - pt.z * sinY;
        const z1 = pt.x * sinY + pt.z * cosY;
        const y2 = pt.y * cosP - z1 * sinP;
        const z2 = pt.y * sinP + z1 * cosP;
        const scale = 0.72 + (z2 + 1) * 0.25;
        return {
          mem: pt.mem,
          sx: cx + x1 * rBase * 0.85,
          sy: cy + y2 * rBase * 0.85,
          sz: z2,
          r: 4.5 + scale * 4.5,
          alpha: 0.35 + (z2 + 1) * 0.32,
        };
      }).sort((a, b) => a.sz - b.sz);

      state.memNodes2D = projected;
      for (const n of projected) {
        const g = ctx.createRadialGradient(n.sx, n.sy, 1, n.sx, n.sy, n.r * 2.2);
        g.addColorStop(0, `rgba(255, 255, 255, ${n.alpha})`);
        g.addColorStop(0.45, `rgba(229, 207, 168, ${n.alpha * 0.75})`);
        g.addColorStop(1, 'rgba(229, 207, 168, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(n.sx, n.sy, n.r * 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      state.memAnimId = requestAnimationFrame(draw);
    };
    stopMemoryCoreCanvas();
    state.memAnimId = requestAnimationFrame(draw);
  }

  function stopMemoryCoreCanvas() {
    if (state.memAnimId) cancelAnimationFrame(state.memAnimId);
    state.memAnimId = null;
  }

  function renderMemoryInspector() {
    const brain = window.CaliVault.getBrain();
    const mems = Array.isArray(brain.memories) ? brain.memories : [];
    const current = mems.find((m) => m.id === state.selectedMemId);
    $('memi-heading').textContent = current ? 'Inspect Memory Node' : 'Add Memory Node';
    $('btn-memi-delete').classList.toggle('hidden', !current);
    $('input-memi-cat').value = (current && current.category) || 'fact';
    $('input-memi-content').value = (current && (current.content || current.text)) || '';

    const list = $('memi-all-list');
    list.innerHTML = '';
    mems.forEach((m) => {
      const row = document.createElement('div');
      row.className = 'item-row clickable';
      row.innerHTML = `<div class="item-row-col"><div class="item-title">${escapeHtml(m.content || m.text || '')}</div><div class="item-sub">${escapeHtml((m.category || 'fact').toUpperCase())}</div></div>`;
      row.addEventListener('click', () => {
        state.selectedMemId = m.id;
        renderMemoryInspector();
      });
      list.appendChild(row);
    });
  }

  // =========================================================================
  // DECISIONS, LAN RADAR, DESK HUD, SETTINGS
  // =========================================================================
  function renderDecisionsScreen() {
    const brain = window.CaliVault.getBrain();
    const list = $('decisions-list');
    const items = (brain.decisions || []).filter((d) => d.status === 'pending' || !d.status);
    list.innerHTML = '';
    if (!items.length) {
      list.innerHTML = '<div class="card"><p class="card-empty">No pending decisions right now.</p></div>';
      return;
    }
    items.forEach((d) => {
      const c = document.createElement('div');
      c.className = 'card';
      c.innerHTML = `
        <div class="card-title-sm">${escapeHtml(d.title || 'Suggestion')}</div>
        <p class="card-sub mt-8">${escapeHtml(d.detail || d.summary || '')}</p>
        <div class="btn-row mt-8">
          <button class="btn btn-primary btn-xs btn-acc" type="button">Approve</button>
          <button class="btn btn-ghost btn-xs btn-dis" type="button">Dismiss</button>
        </div>`;
      c.querySelector('.btn-acc').addEventListener('click', async () => {
        d.status = 'approved';
        await persistBrain(brain);
        renderDecisionsScreen();
      });
      c.querySelector('.btn-dis').addEventListener('click', async () => {
        d.status = 'dismissed';
        await persistBrain(brain);
        renderDecisionsScreen();
      });
      list.appendChild(c);
    });
  }

  async function refreshLanScreen() {
    const card = $('lan-info-card');
    card.innerHTML = '<div class="card-kicker">DEVICE &amp; NETWORK TELEMETRY</div><p class="card-sub mt-8">Scanning native interfaces...</p>';
    try {
      const [lan, tel] = await Promise.all([
        window.CaliBrain.getWifiAndLanInfo ? window.CaliBrain.getWifiAndLanInfo() : {},
        window.CaliBrain.getNativeTelemetry ? window.CaliBrain.getNativeTelemetry() : {},
      ]);
      card.innerHTML = `
        <div class="card-kicker">DEVICE &amp; NETWORK TELEMETRY</div>
        <div class="item-row mt-8"><div class="item-row-col"><div class="item-title">Local IP / Wi-Fi</div><div class="item-sub">${escapeHtml((lan && (lan.ipAddress || lan.ip)) || 'Unknown')} · ${escapeHtml((lan && lan.ssid) || 'Local Network')}</div></div></div>
        <div class="item-row mt-8"><div class="item-row-col"><div class="item-title">Device Telemetry</div><div class="item-sub">${escapeHtml((tel && tel.model) || 'Android')} · Battery ${tel && tel.batteryPct != null ? tel.batteryPct + '%' : 'N/A'}</div></div></div>`;
    } catch (err) {
      card.innerHTML = `<div class="card-kicker">LAN RADAR</div><p class="card-sub mt-8">${escapeHtml(err.message)}</p>`;
    }
  }

  function startDeskHud() {
    const updateClock = () => {
      const now = new Date();
      $('hud-clock').textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      $('hud-date').textContent = now.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    };
    updateClock();
    clearInterval(state.hudInterval);
    state.hudInterval = setInterval(updateClock, 15000);
  }

  async function renderSettingsScreen() {
    const brain = window.CaliVault.getBrain();
    if (!brain) return;

    document.querySelectorAll('[data-set-tab]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-set-tab') === state.settingsTab);
    });
    ['android', 'brain', 'vault', 'appearance'].forEach((t) => {
      $('set-panel-' + t).classList.toggle('hidden', state.settingsTab !== t);
    });

    // Refresh native Android overlay & biometric statuses
    try {
      const [bio, ov] = await Promise.all([
        window.CaliVault.getBiometricStatus(),
        window.CaliBrain.getOverlayStatus(),
      ]);
      state.bioAvailable = Boolean(bio && bio.available);
      state.bioEnrolled = Boolean(bio && bio.enrolled);
      state.overlayStatus = ov || state.overlayStatus;
    } catch {}

    $('set-orb-badge').textContent = state.overlayStatus.orbRunning ? 'Active' : (state.overlayStatus.hasOverlayPerm ? 'Ready' : 'Permission Needed');
    $('btn-set-orb-toggle').textContent = state.overlayStatus.orbRunning ? 'Stop Floating Orb' : 'Start Floating Orb';
    $('set-acc-badge').textContent = state.overlayStatus.hasAccessibility ? 'Enabled' : 'Not Enabled';

    $('set-bio-badge').textContent = state.bioEnrolled ? 'Enrolled' : (state.bioAvailable ? 'Available' : 'Unavailable');
    const shieldOn = Boolean(brain.preferences && brain.preferences.privacyShield);
    $('set-shield-badge').textContent = shieldOn ? 'Protected' : 'Off';

    // Keys list (K0-K4)
    const keys = extractKeyList(brain);
    $('set-key-count').textContent = `${keys.length} / 5 keys`;
    const kList = $('set-keys-list');
    kList.innerHTML = '';
    keys.forEach((k, idx) => {
      const masked = k.length > 10 ? `${k.slice(0, 6)}...${k.slice(-4)}` : '****';
      const row = document.createElement('div');
      row.className = 'item-row';
      row.innerHTML = `
        <div class="item-row-col">
          <div class="item-title">K${idx} · ${idx === 0 ? 'Primary' : 'Failover Pool'}</div>
          <div class="item-sub">${escapeHtml(masked)}</div>
        </div>
        <button class="btn btn-danger btn-xs" type="button">Remove</button>`;
      row.querySelector('button').addEventListener('click', async () => {
        const nextKeys = keys.filter((_, i) => i !== idx);
        brain.apiKeys = nextKeys;
        brain.apiKey = nextKeys[0] || '';
        await persistBrain(brain);
        renderSettingsScreen();
      });
      kList.appendChild(row);
    });

    populateModelSelectors(brain);
  }

  function populateModelSelectors(brain) {
    const mc = getModelConfig(brain);
    const fill = (selId, items, currentVal) => {
      const sel = $(selId);
      const opts = [...new Set([currentVal, ...items].filter(Boolean))];
      sel.innerHTML = '';
      const empty = document.createElement('option');
      empty.value = '';
      empty.textContent = opts.length ? '-- Choose model --' : 'Tap Detect Free Models first';
      sel.appendChild(empty);
      opts.forEach((id) => {
        const o = document.createElement('option');
        o.value = id;
        o.textContent = id;
        if (id === currentVal) o.selected = true;
        sel.appendChild(o);
      });
    };
    const savedDisc = (brain && brain.discoveredModels) || state.discoveredModels;
    fill('sel-chat-primary', savedDisc.chat || [], mc.chatPrimary);
    fill('sel-chat-secondary', savedDisc.chat || [], mc.chatSecondary);
    fill('sel-voice-primary', savedDisc.voice || [], mc.voicePrimary);
    fill('sel-voice-secondary', savedDisc.voice || [], mc.voiceSecondary);
  }

  async function detectModels(freeOnly) {
    const brain = window.CaliVault.getBrain();
    if (!extractKeyList(brain).length) {
      showToast('Add at least one Gemini API key first');
      return;
    }
    $('set-models-status').textContent = 'Scanning API...';
    try {
      const res = await window.CaliBrain.fetchAvailableModels(brain, { freeOnly });
      const chatList = (res && (res.chatModels || res.chat || res.models || [])).map((m) => typeof m === 'string' ? m : (m.id || m.name)).filter(Boolean);
      const voiceList = (res && (res.voiceModels || res.voice || res.liveModels || [])).map((m) => typeof m === 'string' ? m : (m.id || m.name)).filter(Boolean);
      state.discoveredModels = { chat: chatList, voice: voiceList.length ? voiceList : chatList };
      brain.discoveredModels = state.discoveredModels;
      await persistBrain(brain);
      $('set-models-status').textContent = `${chatList.length} chat · ${voiceList.length} voice`;
      populateModelSelectors(brain);
      showToast('Models auto-detected from your API key');
    } catch (err) {
      $('set-models-status').textContent = 'Scan failed';
      showToast('Model scan error: ' + err.message);
    }
  }

  // =========================================================================
  // LAUNCH ACTIONS & NAVIGATION
  // =========================================================================
  async function executeLaunchAction(action, popup) {
    applyPopupWindowStyle(Boolean(popup));
    try {
      const ov = await window.CaliBrain.getOverlayStatus();
      state.overlayStatus = ov || state.overlayStatus;
      if (ov && ov.isSilentOrDnd) applyStealthStyle(true);
    } catch {}

    if (action === 'peek' || action === 'screen_peek') {
      await handleProactiveScreenPeek();
    } else if (action === 'sight' || action === 'camera') {
      await startSightScreen('guide');
    } else if (action === 'voice') {
      navigateTo('dashboard-screen', false);
      await startVoiceSession('voice');
    } else if (action === 'note') {
      state.commsTab = 'notes';
      navigateTo('dashboard-screen', false);
      setTimeout(() => { const el = $('input-quick-note'); if (el) el.focus(); }, 180);
    } else if (action === 'chat' || popup) {
      navigateTo('chat-screen', false);
    } else {
      navigateTo('dashboard-screen', false);
    }
  }

  async function onVaultUnlocked() {
    const brain = window.CaliVault.getBrain();
    applyThemeFromBrain(brain);
    if (brain && brain.preferences && brain.preferences.privacyShield) {
      try { await window.CaliVault.setPrivacyShield(true); } catch {}
    }
    try {
      if (window.CaliBrain.resumePendingResearch) window.CaliBrain.resumePendingResearch();
    } catch {}
    if (state.pendingLaunchAction || state.pendingPopupFlag) {
      const act = state.pendingLaunchAction;
      const pop = state.pendingPopupFlag;
      state.pendingLaunchAction = null;
      state.pendingPopupFlag = false;
      await executeLaunchAction(act, pop);
    } else {
      navigateTo('dashboard-screen', false);
    }
  }

  async function triggerBiometricUnlock(silent = false) {
    try {
      const ok = await window.CaliVault.unlockWithBiometric();
      if (ok) {
        haptic('light');
        await onVaultUnlocked();
      }
    } catch (err) {
      if (!silent) {
        $('lock-error').textContent = err.message || 'Biometric unlock canceled';
        $('lock-error').classList.remove('hidden');
      }
    }
  }

  function handleBackNavigation(skipSightCheck = false) {
    if (!skipSightCheck && state.sightActive) {
      stopSightScreen();
      return true;
    }
    const vo = $('voice-overlay');
    if (vo && !vo.classList.contains('hidden')) {
      stopVoice();
      return true;
    }
    if (state.popupMode) {
      if (window.CaliBrain && window.CaliBrain.closePopupIfActive) {
        window.CaliBrain.closePopupIfActive();
      }
      return true;
    }
    if (state.activeScreen === 'artifact-viewer-screen' && state.editingArt) {
      state.editingArt = false;
      renderArtifactScreen();
      return true;
    }
    if (state.screenHistory.length) {
      const prev = state.screenHistory.pop();
      navigateTo(prev, false);
      return true;
    }
    if (state.activeScreen !== 'dashboard-screen' && window.CaliVault.isUnlocked()) {
      navigateTo('dashboard-screen', false);
      return true;
    }
    return false;
  }

  async function lockNow() {
    if (state.sightActive) stopSightScreen();
    stopVoice();
    window.CaliVault.lock();
    state.messages = [];
    state.importedEnvelope = null;
    state.screenHistory = [];
    navigateTo('lock-screen', false);
    renderLockScreen();
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // =========================================================================
  // EVENT WIRING
  // =========================================================================
  function bindEvents() {
    // Lock / Setup
    $('btn-bio-unlock').addEventListener('click', () => triggerBiometricUnlock(false));
    $('btn-unlock-pass').addEventListener('click', async () => {
      const pass = $('input-unlock-pass').value;
      $('lock-error').classList.add('hidden');
      try {
        await window.CaliVault.unlock(pass);
        $('input-unlock-pass').value = '';
        await onVaultUnlocked();
      } catch (err) {
        $('lock-error').textContent = err.message || 'Incorrect passphrase';
        $('lock-error').classList.remove('hidden');
      }
    });
    $('input-unlock-pass').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') $('btn-unlock-pass').click();
    });
    $('btn-create-vault').addEventListener('click', async () => {
      const name = $('input-setup-name').value.trim() || 'Owner';
      const pass = $('input-setup-pass').value;
      const key = $('input-setup-key').value.trim();
      $('setup-error').classList.add('hidden');
      if (pass.length < 4) {
        $('setup-error').textContent = 'Passphrase must be at least 4 characters.';
        $('setup-error').classList.remove('hidden');
        return;
      }
      try {
        await window.CaliVault.initialize(pass, {
          ownerName: name,
          apiKey: key,
          apiKeys: key ? [key] : [],
        });
        state.hasVault = true;
        await onVaultUnlocked();
      } catch (err) {
        $('setup-error').textContent = err.message || 'Failed to create vault';
        $('setup-error').classList.remove('hidden');
      }
    });
    $('input-import-vault-lock').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const raw = await file.text();
        state.importedEnvelope = JSON.parse(raw);
        showToast('Backup loaded. Enter your passphrase to unlock.');
        state.hasVault = true;
        renderLockScreen();
      } catch {
        showToast('Invalid encrypted vault JSON file');
      }
    });

    // Top bar & Dashboard
    $('btn-top-stealth').addEventListener('click', () => {
      applyStealthStyle(!state.stealthMode);
      showToast(state.stealthMode ? 'Cinema OLED Stealth On' : 'Cinema Stealth Off');
    });
    $('btn-top-lan').addEventListener('click', () => navigateTo('lan-screen'));
    $('btn-top-lock').addEventListener('click', lockNow);
    $('btn-top-artifacts').addEventListener('click', () => navigateTo('artifacts-screen'));
    $('btn-top-memory').addEventListener('click', () => navigateTo('memory-screen'));
    $('btn-top-settings').addEventListener('click', () => navigateTo('settings-screen'));
    $('btn-desk-hud').addEventListener('click', () => navigateTo('desk-hud-screen'));
    $('btn-hud-exit').addEventListener('click', () => handleBackNavigation());
    $('btn-hud-voice').addEventListener('click', () => startVoiceSession('voice'));
    $('btn-hud-sight').addEventListener('click', () => startSightScreen('guide'));

    // In-App Parity Strip
    $('btn-dash-sight').addEventListener('click', () => startSightScreen('guide'));
    $('btn-dash-orb').addEventListener('click', async () => {
      try {
        const next = !state.overlayStatus.orbRunning;
        if (next && !state.overlayStatus.hasOverlayPerm) {
          await window.CaliBrain.requestOverlayPermission();
          showToast('Grant Display Over Apps, then tap Float Orb again');
          return;
        }
        await window.CaliBrain.setFloatingOrbRunning(next);
        state.overlayStatus = await window.CaliBrain.getOverlayStatus();
        renderDashboard();
        showToast(state.overlayStatus.orbRunning ? 'Floating Accessibility Orb Active' : 'Floating Orb Stopped');
      } catch (err) {
        showToast(err.message);
      }
    });
    $('btn-dash-peek').addEventListener('click', () => handleProactiveScreenPeek());
    $('btn-dash-voice').addEventListener('click', () => startVoiceSession('voice'));

    $('card-decisions').addEventListener('click', () => navigateTo('decisions-screen'));
    $('btn-run-sim').addEventListener('click', () => navigateTo('research-screen'));
    $('card-memory-core').addEventListener('click', () => navigateTo('memory-screen'));
    $('btn-fab-chat').addEventListener('click', () => navigateTo('chat-screen'));
    $('btn-dash-backup').addEventListener('click', async () => {
      await persistBrain(window.CaliVault.getBrain());
      showToast('Vault encrypted & synced to Documents/Cali');
      renderDashboard();
    });

    document.querySelectorAll('[data-comms-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        state.commsTab = b.getAttribute('data-comms-tab');
        renderDashboard();
      });
    });

    $('btn-add-flow').addEventListener('click', async () => {
      const inp = $('input-quick-flow');
      const txt = inp.value.trim();
      if (!txt) return;
      const brain = window.CaliVault.getBrain();
      brain.tasks = brain.tasks || [];
      brain.tasks.unshift({ id: 't_' + Date.now(), title: txt, done: false });
      inp.value = '';
      await persistBrain(brain);
      renderDashboard();
    });

    // Chat
    $('btn-chat-back').addEventListener('click', () => handleBackNavigation());
    $('btn-chat-stealth').addEventListener('click', () => {
      applyStealthStyle(!state.stealthMode);
      renderChat();
    });
    $('btn-chat-sight').addEventListener('click', () => startSightScreen('guide'));
    $('btn-chat-voice').addEventListener('click', () => startVoiceSession('voice'));
    $('btn-chat-expand').addEventListener('click', () => {
      applyPopupWindowStyle(false);
      navigateTo('dashboard-screen', false);
    });
    $('chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      sendChatMessage();
    });
    $('input-chat-img').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const dataUrl = window.CaliBrain.compressImageDataUrl
            ? await window.CaliBrain.compressImageDataUrl(reader.result)
            : reader.result;
          state.attachedImageDataUrl = dataUrl;
          $('chat-attach-img').src = dataUrl;
          $('chat-attach-preview').classList.remove('hidden');
        } catch {}
      };
      reader.readAsDataURL(f);
    });
    $('btn-clear-attach').addEventListener('click', () => {
      state.attachedImageDataUrl = null;
      $('chat-attach-preview').classList.add('hidden');
    });

    // Cali Sight
    $('btn-sight-close').addEventListener('click', (e) => { e.stopPropagation(); stopSightScreen(); });
    $('btn-sight-guide').addEventListener('click', (e) => {
      e.stopPropagation();
      state.sightMode = 'guide';
      updateSightModeUI();
      haptic('light');
    });
    $('btn-sight-confirm').addEventListener('click', (e) => {
      e.stopPropagation();
      state.sightMode = 'confirm';
      updateSightModeUI();
      haptic('light');
    });
    $('btn-sight-torch').addEventListener('click', (e) => { e.stopPropagation(); toggleSightTorch(); });
    $('btn-sight-snap').addEventListener('click', (e) => { e.stopPropagation(); runSightSnapshotConfirm(); });
    $('btn-sight-live-toggle').addEventListener('click', (e) => { e.stopPropagation(); toggleSightLiveStream(); });
    $('input-sight-question').addEventListener('click', (e) => e.stopPropagation());
    $('sight-tap-zone').addEventListener('click', (e) => {
      if (e.target === $('sight-tap-zone')) runSightSnapshotConfirm();
    });

    // Voice Overlay
    $('btn-voice-stop').addEventListener('click', stopVoice);
    $('btn-voice-mute').addEventListener('click', () => {
      state.voiceMuted = !state.voiceMuted;
      $('btn-voice-mute').textContent = state.voiceMuted ? 'Unmute Mic' : 'Mute Mic';
    });

    // Artifacts & Co-Pilot
    $('btn-art-back').addEventListener('click', () => handleBackNavigation());
    $('input-art-search').addEventListener('input', renderArtifactsList);
    $('btn-art-new').addEventListener('click', async () => {
      const brain = window.CaliVault.getBrain();
      const art = window.CaliBrain.createOrUpdateArtifact(brain, {
        title: 'New Note ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        type: 'markdown',
        content: '# New Artifact\n\nWrite here or ask Cali below to draft this for you.',
      });
      await persistBrain(brain);
      openArtifactViewer(art.id);
    });
    $('btn-artv-back').addEventListener('click', () => handleBackNavigation());
    $('btn-artv-copy').addEventListener('click', async () => {
      const brain = window.CaliVault.getBrain();
      const art = (brain.artifacts || []).find((a) => a.id === state.selectedArtId);
      if (art) {
        await window.CaliBrain.copyToClipboardNative(art.content || '');
        showToast('Copied artifact to clipboard');
      }
    });
    $('btn-artv-export').addEventListener('click', async () => {
      const brain = window.CaliVault.getBrain();
      const art = (brain.artifacts || []).find((a) => a.id === state.selectedArtId);
      if (art) {
        await window.CaliBrain.exportArtifactToDevice(art);
        showToast('Exported artifact');
      }
    });
    $('btn-artv-edit').addEventListener('click', () => {
      state.editingArt = true;
      renderArtifactScreen();
    });
    $('btn-artv-cancel').addEventListener('click', () => {
      state.editingArt = false;
      renderArtifactScreen();
    });
    $('btn-artv-save').addEventListener('click', async () => {
      const brain = window.CaliVault.getBrain();
      const art = (brain.artifacts || []).find((a) => a.id === state.selectedArtId);
      if (art) {
        art.title = $('artv-edit-title').value.trim() || art.title;
        art.content = $('artv-edit-text').value;
        art.updatedAt = new Date().toISOString();
        await persistBrain(brain);
      }
      state.editingArt = false;
      renderArtifactScreen();
      showToast('Artifact saved');
    });
    $('btn-artv-delete').addEventListener('click', async () => {
      const brain = window.CaliVault.getBrain();
      brain.artifacts = (brain.artifacts || []).filter((a) => a.id !== state.selectedArtId);
      await persistBrain(brain);
      state.selectedArtId = null;
      navigateTo('artifacts-screen', false);
      showToast('Artifact deleted');
    });
    $('artv-copilot-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const inp = $('input-artv-copilot');
      const instr = inp.value.trim();
      if (!instr || !state.selectedArtId) return;
      inp.value = '';
      showToast('Cali is updating your artifact...');
      try {
        await window.CaliBrain.editArtifactWithCali(state.selectedArtId, instr);
        renderArtifactScreen();
        showToast('Artifact updated & backed up');
      } catch (err) {
        showToast('Co-Pilot error: ' + err.message);
      }
    });

    // Deep Research
    $('btn-res-back').addEventListener('click', () => handleBackNavigation());
    $('btn-res-resume').addEventListener('click', async () => {
      showToast('Checking queued research jobs...');
      try { await window.CaliBrain.resumePendingResearch(); } catch {}
      renderResearchScreen();
    });
    $('btn-res-start').addEventListener('click', async () => {
      const inp = $('input-res-topic');
      const topic = inp.value.trim();
      if (!topic) return;
      inp.value = '';
      showToast('Background Deep Research started across K0-K4 keys');
      try {
        await window.CaliBrain.startDeepResearch(topic);
        renderResearchScreen();
      } catch (err) {
        showToast('Research error: ' + err.message);
      }
    });

    // Memory Core interaction
    $('btn-mem-back').addEventListener('click', () => handleBackNavigation());
    $('btn-mem-add-open').addEventListener('click', () => {
      state.selectedMemId = null;
      navigateTo('memory-inspector-screen');
    });
    $('btn-memi-back').addEventListener('click', () => handleBackNavigation());
    $('btn-memi-save').addEventListener('click', async () => {
      const brain = window.CaliVault.getBrain();
      const content = $('input-memi-content').value.trim();
      const category = $('input-memi-cat').value;
      if (!content) return;
      window.CaliBrain.upsertMemoryInBrain(brain, {
        action: state.selectedMemId ? 'update' : 'add',
        id: state.selectedMemId || undefined,
        category,
        content,
      });
      await persistBrain(brain);
      state.selectedMemId = null;
      renderMemoryInspector();
      showToast('Memory saved');
    });
    $('btn-memi-delete').addEventListener('click', async () => {
      const brain = window.CaliVault.getBrain();
      brain.memories = (brain.memories || []).filter((m) => m.id !== state.selectedMemId);
      await persistBrain(brain);
      state.selectedMemId = null;
      renderMemoryInspector();
      showToast('Memory deleted');
    });

    const memCanvas = $('memory-canvas');
    let dragX = null;
    memCanvas.addEventListener('pointerdown', (e) => { dragX = e.clientX; });
    memCanvas.addEventListener('pointermove', (e) => {
      if (dragX === null) return;
      state.memOrbitYaw += (e.clientX - dragX) * 0.008;
      dragX = e.clientX;
    });
    memCanvas.addEventListener('pointerup', (e) => {
      const moved = dragX !== null && Math.abs(e.clientX - dragX) > 6;
      dragX = null;
      if (moved) return;
      const rect = memCanvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const hit = state.memNodes2D.find((n) => Math.hypot(n.sx - x, n.sy - y) <= Math.max(18, n.r * 2));
      if (hit && hit.mem) {
        state.selectedMemId = hit.mem.id;
        haptic('light');
        navigateTo('memory-inspector-screen');
      }
    });

    // Decisions & LAN
    $('btn-dec-back').addEventListener('click', () => handleBackNavigation());
    $('btn-lan-back').addEventListener('click', () => handleBackNavigation());
    $('btn-lan-refresh').addEventListener('click', refreshLanScreen);
    $('btn-wol-send').addEventListener('click', async () => {
      const mac = $('input-wol-mac').value.trim();
      const bcast = $('input-wol-bcast').value.trim() || '255.255.255.255';
      if (!mac) return;
      try {
        await window.CaliBrain.wakeLanDevice(mac, bcast);
        $('lan-action-result').textContent = `Magic packet sent to ${mac}`;
      } catch (err) {
        $('lan-action-result').textContent = 'WoL error: ' + err.message;
      }
    });
    $('btn-speed-test').addEventListener('click', async () => {
      $('lan-action-result').textContent = 'Running speed test...';
      try {
        const res = await window.CaliBrain.runSpeedTest(false);
        $('lan-action-result').textContent = typeof res === 'string' ? res : JSON.stringify(res);
      } catch (err) {
        $('lan-action-result').textContent = 'Speed test error: ' + err.message;
      }
    });

    // Control Center (Settings)
    $('btn-settings-close').addEventListener('click', () => handleBackNavigation());
    document.querySelectorAll('[data-set-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        state.settingsTab = b.getAttribute('data-set-tab');
        renderSettingsScreen();
      });
    });

    $('btn-set-orb-perm').addEventListener('click', async () => {
      await window.CaliBrain.requestOverlayPermission();
      setTimeout(renderSettingsScreen, 800);
    });
    $('btn-set-orb-toggle').addEventListener('click', async () => {
      const next = !state.overlayStatus.orbRunning;
      await window.CaliBrain.setFloatingOrbRunning(next);
      await renderSettingsScreen();
    });
    $('btn-set-acc-open').addEventListener('click', async () => {
      await window.CaliBrain.openAccessibilitySettings();
      setTimeout(renderSettingsScreen, 800);
    });
    $('btn-set-peek-test').addEventListener('click', () => handleProactiveScreenPeek());
    $('btn-set-widget-sync').addEventListener('click', async () => {
      await window.CaliBrain.syncHomeWidget(window.CaliVault.getBrain(), {});
      showToast('Smart Home Screen Widget synced');
    });

    $('btn-add-key').addEventListener('click', async () => {
      const inp = $('input-new-key');
      const val = inp.value.trim();
      if (!val) return;
      const brain = window.CaliVault.getBrain();
      const keys = extractKeyList(brain);
      if (keys.length >= 5) {
        showToast('Maximum 5 keys (K0-K4) reached');
        return;
      }
      if (!keys.includes(val)) keys.push(val);
      brain.apiKeys = keys;
      brain.apiKey = keys[0];
      inp.value = '';
      await persistBrain(brain);
      renderSettingsScreen();
      showToast(`Added K${keys.length - 1} to encrypted pool`);
    });
    $('btn-detect-free').addEventListener('click', () => detectModels(true));
    $('btn-detect-all').addEventListener('click', () => detectModels(false));
    $('btn-save-models').addEventListener('click', async () => {
      const brain = window.CaliVault.getBrain();
      brain.models = {
        chatPrimary: $('sel-chat-primary').value,
        chatSecondary: $('sel-chat-secondary').value,
        voicePrimary: $('sel-voice-primary').value,
        voiceSecondary: $('sel-voice-secondary').value,
      };
      brain.chatModel = brain.models.chatPrimary;
      brain.voiceModel = brain.models.voicePrimary;
      await persistBrain(brain);
      showToast('Model routing saved to vault');
    });

    $('btn-set-bio-enable').addEventListener('click', async () => {
      try {
        await window.CaliVault.enableBiometricUnlock();
        await renderSettingsScreen();
        showToast('Fingerprint / Face ID vault unlock enrolled');
      } catch (err) {
        showToast('Biometric enrollment failed: ' + err.message);
      }
    });
    $('btn-set-bio-disable').addEventListener('click', async () => {
      await window.CaliVault.disableBiometricUnlock();
      await renderSettingsScreen();
      showToast('Biometric unlock disabled');
    });
    $('btn-set-shield-toggle').addEventListener('click', async () => {
      const brain = window.CaliVault.getBrain();
      brain.preferences = brain.preferences || {};
      brain.preferences.privacyShield = !brain.preferences.privacyShield;
      await window.CaliVault.setPrivacyShield(brain.preferences.privacyShield);
      await persistBrain(brain);
      renderSettingsScreen();
    });
    $('btn-set-export').addEventListener('click', async () => {
      try {
        await window.CaliVault.exportToDeviceAndShare();
      } catch (err) {
        showToast('Export error: ' + err.message);
      }
    });
    $('btn-set-lock-now').addEventListener('click', lockNow);

    document.querySelectorAll('[data-theme-val]').forEach((b) => {
      b.addEventListener('click', async () => {
        const brain = window.CaliVault.getBrain();
        brain.preferences = brain.preferences || {};
        brain.preferences.theme = b.getAttribute('data-theme-val');
        applyThemeFromBrain(brain);
        await persistBrain(brain);
      });
    });
    document.querySelectorAll('[data-accent-val]').forEach((b) => {
      b.addEventListener('click', async () => {
        const brain = window.CaliVault.getBrain();
        brain.preferences = brain.preferences || {};
        brain.preferences.accent = b.getAttribute('data-accent-val');
        applyThemeFromBrain(brain);
        await persistBrain(brain);
      });
    });

    // Core Brain Listeners
    if (window.CaliBrain && window.CaliBrain.setResearchListener) {
      window.CaliBrain.setResearchListener(() => {
        if (state.activeScreen === 'dashboard-screen') renderDashboard();
        if (state.activeScreen === 'research-screen') renderResearchScreen();
      });
    }
    if (window.CaliBrain && window.CaliBrain.setUiActionListener) {
      window.CaliBrain.setUiActionListener((type, payload) => {
        if (type === 'open_sight') startSightScreen((payload && payload.mode) || 'guide');
        else if (type === 'open_artifact' && payload && payload.id) openArtifactViewer(payload.id);
        else if (type === 'open_research') navigateTo('research-screen');
        else if (type === 'toast' && payload) showToast(payload.message || payload);
      });
    }

    // Native Android launchAction & Back Button Listeners
    if (capPlugins.CaliNative && capPlugins.CaliNative.addListener) {
      capPlugins.CaliNative.addListener('launchAction', ({ action, popup }) => {
        if (window.CaliVault.isUnlocked()) executeLaunchAction(action, popup);
        else {
          state.pendingLaunchAction = action;
          state.pendingPopupFlag = Boolean(popup);
        }
      });
    }
    if (capPlugins.App && capPlugins.App.addListener) {
      capPlugins.App.addListener('backButton', ({ canGoBack }) => {
        const handled = handleBackNavigation();
        if (!handled && !canGoBack && capPlugins.App.exitApp) capPlugins.App.exitApp();
      });
    }
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') handleBackNavigation();
    });
  }

  // BOOT SEQUENCE
  (async () => {
    bindEvents();
    state.hasVault = await window.CaliVault.hasStoredVault();
    const [bio, ov] = await Promise.all([
      window.CaliVault.getBiometricStatus().catch(() => ({ available: false, enrolled: false })),
      window.CaliBrain.getOverlayStatus().catch(() => state.overlayStatus),
    ]);
    state.bioAvailable = Boolean(bio && bio.available);
    state.bioEnrolled = Boolean(bio && bio.enrolled);
    state.overlayStatus = ov || state.overlayStatus;
    if (state.overlayStatus.isSilentOrDnd) applyStealthStyle(true);

    if (capPlugins.CaliNative && capPlugins.CaliNative.consumeLaunchAction) {
      try {
        const la = await capPlugins.CaliNative.consumeLaunchAction();
        if (la && la.action) {
          state.pendingLaunchAction = la.action;
          state.pendingPopupFlag = Boolean(la.popup);
        }
      } catch {}
    }
    if (state.overlayStatus.isPopup || state.pendingPopupFlag) applyPopupWindowStyle(true);
    render();

    if (state.hasVault && state.bioAvailable && state.bioEnrolled) {
      setTimeout(() => {
        if (!window.CaliVault.isUnlocked()) triggerBiometricUnlock(true);
      }, 250);
    }
  })();
})();
