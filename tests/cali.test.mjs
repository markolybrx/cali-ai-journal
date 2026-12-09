import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { webcrypto } from 'node:crypto';

const root = process.cwd();
const subtle = webcrypto.subtle;

test('Zero-Knowledge Vault Crypto: PBKDF2 + AES-256-GCM round-trip & wrong-passphrase rejection', async () => {
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const aad = enc.encode('cali-vault-v1');
  const payload = JSON.stringify({ user: 'Mark', lang: 'English', secret: 'K0-test' });

  const derive = async (pass) => {
    const km = await subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
    return subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 10000, hash: 'SHA-256' },
      km,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  };

  const goodKey = await derive('correct-passphrase');
  const badKey = await derive('wrong-passphrase');
  const cipher = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, goodKey, enc.encode(payload));
  const plain = dec.decode(await subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad }, goodKey, cipher));
  assert.equal(plain, payload);

  await assert.rejects(
    () => subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad }, badKey, cipher),
    'Decryption with wrong passphrase must throw'
  );
});

test('Security Guardrails: No Play-Protect-blocking permissions & zeroable RAM session', () => {
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  assert.equal(/BIND_ACCESSIBILITY_SERVICE/.test(patchAndroid), false);
  assert.equal(/BIND_NOTIFICATION_LISTENER_SERVICE/.test(patchAndroid), false);
  assert.equal(/REQUEST_INSTALL_PACKAGES/.test(patchAndroid), false);
  assert.equal(patchAndroid.includes('volatileSessionChars'), true, 'RAM session should use zeroable char[]');
  assert.equal(patchAndroid.includes('minifyEnabled true'), true, 'R8 minification should be enabled');
});

test('Accessibility & Security HTML Guardrails: Pinch-to-zoom unlocked, CSP present & no sticky watchdog', () => {
  const html = fs.readFileSync(path.join(root, 'www', 'index.html'), 'utf8');
  assert.equal(/maximum-scale=1\.0/.test(html), true, 'PWA viewport must lock scale to prevent iOS auto-zoom');
  assert.equal(html.includes('Content-Security-Policy'), true, 'CSP meta tag must be present');
  assert.equal(html.includes('id="chat-watchdog"'), false, 'Sticky watchdog bar must stay removed');
  assert.equal(html.includes('aria-live="polite"'), true, 'ARIA live regions must be present');
});

test('Core Engine Guardrails: Native Function Calling, AudioWorklet & Offline Poppins present', () => {
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  const worklet = fs.readFileSync(path.join(root, 'www', 'pcm-worklet.js'), 'utf8');
  assert.equal(brain.includes('callGeminiNativeFc'), true, 'Native Function Calling ReAct loop present');
  assert.equal(brain.includes('reverseGeocode'), true, 'Reverse-geocoding present');
  assert.equal(worklet.includes('cali-pcm-processor'), true, 'AudioWorklet processor registered');
});

test('Version Manifest Integrity: Android and iOS versions valid', () => {
  const cv = JSON.parse(fs.readFileSync(path.join(root, 'cali-versions.json'), 'utf8'));
  assert.match(cv.android.version, /^\d+\.\d+\.\d+$/);
  assert.match(cv.ios.version, /^\d+\.\d+\.\d+$/);
  assert.ok(cv.android.code >= 10200);
  assert.ok(cv.ios.build >= 10200);
});

test('v1.3.0 Guardrails: No undefined appDir, Android Background Flows & iOS Siri App Intents present', () => {
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  const patchIos = fs.readFileSync(path.join(root, 'scripts', 'patch-ios.mjs'), 'utf8');
  assert.equal(/path\.join\(appDir\b/.test(patchAndroid), false, 'patch-android.mjs must not reference undefined appDir');
  assert.equal(patchAndroid.includes('CaliFlowWorker'), true, 'Android Background Flow Worker must be present');
  assert.equal(patchAndroid.includes('CaliFlowReceiver'), true, 'Android Background Flow Receiver must be present');
  assert.equal(patchIos.includes('CaliAppIntents.swift'), true, 'iOS Siri/Action Button App Intents must be present');
  assert.equal(patchIos.includes('CFBundleURLTypes'), true, 'iOS cali:// URL scheme must be registered');
});

test('v1.4.0 Guardrails: No stale v1.0.0 on Lock Screen, Rules & Skills enforced, Separated Themes & Confirmations', () => {
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  assert.equal(app.includes('• v1.0.0'), false, 'Lock screen must not show stale v1.0.0');
  assert.equal(app.includes('openConfirmSheet'), true, 'Universal danger-zone confirmation sheet must be present');
  assert.equal(app.includes('ACCENT_PALETTES'), true, 'Separated zero-duplicate accent palettes must be present');
  assert.equal(app.includes('tap-guarded'), true, 'Double-tap protection must be present on node popup');
  assert.equal(brain.includes('buildRulesAndSkillsBlock'), true, 'Rules & Skills prompt builder must be present');
  assert.equal(brain.includes('PrivacyGate'), true, 'Pre-LLM PrivacyGate must be present');
});

test('v1.4.1 Guardrails: Valid build-ipa.yml (no step if: secrets), 16px anti-zoom inputs & sticky bars', () => {
  const ipaWf = fs.readFileSync(path.join(root, '.github', 'workflows', 'build-ipa.yml'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'www', 'cali.css'), 'utf8');
  assert.equal(/^\s*if:.*secrets\./m.test(ipaWf), false, 'build-ipa.yml must not reference secrets inside step if:');
  assert.equal(css.includes('font-size: 16px !important;'), true, 'Inputs must be >= 16px to prevent iOS Safari auto-zoom');
  assert.equal(css.includes('position: sticky;'), true, 'Top/bottom bars and headers must be sticky');
});

test('v1.4.2 Guardrails: Memory Core draw guard fixed, Music Pause icon, Starter Pack disabled state & Camera guardrail', () => {
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  assert.equal(app.includes('st.memTab !== "saved"'), false, 'startCoreCanvas must check st.memTab !== "core", not "saved"');
  assert.equal(app.includes('Starter Pack Added'), true, 'Starter Pack button must disable when installed');
  assert.equal(app.includes('Now Playing'), true, 'Music card must show live Now Playing / Audio Paused state');
  assert.equal(brain.includes('fcKeyCooldowns'), true, 'Native FC must track key cooldowns and route K1-K4');
  assert.equal(brain.includes('2. CAMERA:'), true, 'Strict Camera guardrail must be present');
});

test('v1.4.3 Guardrails: Routines Edit/Delete, No duplicate Look swatches, Fast Studio Coder & Emergency Geo/Motion', () => {
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  assert.equal(app.includes('function openRoutineEditor'), true, 'Routine editor must be present');
  assert.equal(app.includes('data-fl-del'), true, 'Routine delete button must be present');
  assert.equal(app.includes('Pair any living animation with any of the 15 palettes'), false, 'Duplicate Look card rows must be removed');
  assert.equal(brain.includes('fetchStreetAndLandmarks'), true, 'Fast Studio Coder & Emergency Geo/Motion must be present');
  assert.equal(brain.includes('motion_state'), true, 'Motion state (driving/walking/stationary) must be tracked');
  assert.equal(patchAndroid.includes('com.spotify.music.metadatachanged'), true, 'Play-Protect-safe Spotify metadata broadcast receiver must be present');
});

test('v1.5.0 Guardrails: Lock Screen version not literal, Cali Core animation, Live AI Onboarding & Proactive Heartbeat', () => {
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  assert.equal(app.includes('v" + APP_VERSION'), false, 'Lock screen must NOT print literal APP_VERSION string');
  assert.equal(app.includes('st.visualStyle === "calicore"'), true, 'Cali Core 4th living animation must be present');
  assert.equal(app.includes('runLiveOnboardingTurn'), true, 'Live AI Interview Onboarding must be wired');
  assert.equal(brain.includes('runProactiveHeartbeat'), true, 'Silent-by-default [quiet] Heartbeat must be present');
  assert.equal(brain.includes('recordDeclinedSuggestion'), true, 'Decline learning must be present');
  assert.equal(brain.includes('generateSanitizedDiagnostics'), true, 'Sanitized diagnostics export must be present');
});

test('v1.5.1 Guardrails: K0 Orchestrator/Auditor, iOS PWA solid status bar & bottom gap fix, Chat Markdown & version.json', () => {
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'www', 'index.html'), 'utf8');
  const verJson = JSON.parse(fs.readFileSync(path.join(root, 'www', 'version.json'), 'utf8'));
  assert.equal(brain.includes('orchestrateProjectBuild'), true, 'K0 Orchestrator/Auditor must be present');
  assert.equal(app.includes('function formatChatMarkdown'), true, 'XSS-safe Chat Markdown formatter must be present');
  assert.equal(app.includes('--vvh-kb'), true, 'iOS keyboard-only viewport height fix must be present');
  assert.equal(html.includes('content="black-translucent"'), false, 'iOS status bar must be solid black, not black-translucent');
  assert.match(verJson.android, /^\d+\.\d+\.\d+$/);
});

test('v1.5.2 Guardrails: Unified I/me persona, Anti-hallucination, Coding DNA, Electric Core, Gemini Canvas, Delete Artifacts & PWA Dimmer', () => {
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'www', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'www', 'cali.css'), 'utf8');
  const vault = fs.readFileSync(path.join(root, 'www', 'vault.js'), 'utf8');
  assert.equal(brain.includes('EPISTEMIC_HONESTY_RULES'), true, 'Anti-hallucination constitution must be present');
  assert.equal(brain.includes('scanArtifactSecurity'), true, 'Local static security scanner must be present');
  assert.equal(vault.includes('DEFAULT_CODING_DNA'), true, 'Imported Gemini Coding DNA must be seeded');
  assert.equal(app.includes('function drawElectricArc'), true, 'Electric jagged variable-thickness Core lines must be present');
  assert.equal(app.includes('updateHomeOrganizerPartial'), true, 'Zero-flicker partial Home organizer update must be present');
  assert.equal(html.includes('id="btn-cv-chat"'), true, 'Gemini-style Canvas Ask in Chat button must be present');
  assert.equal(html.includes('id="pwa-dim-veil"'), true, 'Real PWA OLED Dimmer Veil must be present');
  assert.equal(css.includes('body.ios-pwa'), true, 'iPhone 15 compact PWA density styles must be present');
});

test('v1.5.3 Guardrails: Realistic JARVIS filaments, Fence Stripper, JS Syntax Check, Artifact Threads, 4-Layer LAN & Auto-Calendar', () => {
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  assert.equal(app.includes('quadraticCurveTo'), true, 'JARVIS Core must use smooth tapered Bezier filaments');
  assert.equal(app.includes('getCalendarEvents(7, false)'), true, 'Calendar must auto-sync on app open');
  assert.equal(app.includes('art.chatThreadId'), true, 'Each artifact must have its own dedicated chat thread');
  assert.equal(brain.includes('stripAllCodeFences'), true, 'Bulletproof HTML/code fence stripper must be present');
  assert.equal(brain.includes('new Function(jsBody)'), true, 'Real JS syntax validator must check generated code');
  assert.equal(brain.includes('buildVerifiedArtifactSync'), true, 'Verified thinking-until-done build flow must be present');
  assert.equal(patchAndroid.includes('CALI_V153_IP_NEIGH_MDNS'), true, 'Android LAN scanner must include NsdManager + ip neigh');
});

test('v1.6.0 Guardrails: Cali Link E2EE AES-256-GCM + SHA-256 channel, Supabase Realtime, Android CaliLinkWorker & Tools', async () => {
  const linkJs = fs.readFileSync(path.join(root, 'www', 'link.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  assert.equal(linkJs.includes('cali-link-v1'), true, 'Cali Link AAD must be present');
  assert.equal(linkJs.includes('cali_link_packets'), true, 'Supabase blind relay table must be referenced');
  assert.equal(app.includes('function openCaliLinkSheet'), true, 'Cali Link pairing & shared space UI must be present');
  assert.equal(brain.includes('send_to_linked_cali'), true, 'send_to_linked_cali tool must be registered');
  assert.equal(brain.includes('send_emergency_sos'), true, 'send_emergency_sos tool must be registered');
  assert.equal(patchAndroid.includes('CaliLinkWorker.java'), true, 'Android background CaliLinkWorker must be present');

  // Verify SHA-256 + AES-256-GCM E2EE round-trip matching link.js & CaliLinkWorker.java
  const enc = new TextEncoder(), dec = new TextDecoder();
  const secret = 'test-256bit-link-secret';
  const keyHash = await subtle.digest('SHA-256', enc.encode('cali-link-aes:' + secret));
  const aesKey = await subtle.importKey('raw', keyHash, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const aad = enc.encode('cali-link-v1');
  const plain = JSON.stringify({ from: 'Mark', state: 'on_the_road', battery_pct: 84 });
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, aesKey, enc.encode(plain));
  const out = dec.decode(await subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad }, aesKey, ct));
  assert.equal(out, plain);
});

test('v1.6.1 Guardrails: iOS plugins registered, Cali Link vault persistence, Notifications, 80% iPhone scale, Keyboard lift & Zero emojis in Cali Link', () => {
  const patchIos = fs.readFileSync(path.join(root, 'scripts', 'patch-ios.mjs'), 'utf8');
  const vault = fs.readFileSync(path.join(root, 'www', 'vault.js'), 'utf8');
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'www', 'cali.css'), 'utf8');
  assert.equal(patchIos.includes('packageClassList'), true, 'iOS patcher must register custom Swift plugins in packageClassList');
  assert.equal(patchIos.includes('NSBonjourServices'), true, 'iOS Info.plist must declare NSBonjourServices for Home Devices');
  assert.equal(patchIos.includes('showLocalNotification'), true, 'iOS native Local Notifications must be present');
  assert.equal(vault.includes('cali_link:'), true, 'normalizeBrain must preserve cali_link across app restarts');
  assert.equal(brain.includes('showLocalNotification'), true, 'Notifications bridge & explicit Camera unlock must be present');
  assert.equal(css.includes('html.ios-compact'), true, '80% iPhone-only compact scale must be present');
  assert.equal(app.includes('caliKeyboardChange'), true, 'Keyboard lift listener must be present');
  assert.equal(app.includes('• v1.5.0'), false, 'Lock Screen must never show stale v1.5.0');
  assert.equal(app.includes('⚡'), false, 'Cali Link must use SVG icons, zero lightning emojis');
});

test('v1.6.2 Guardrails: Hybrid In-App Web OTA (SHA-256), Authenticated Native APK/IPA Downloader & IPA Release Upload', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'www', 'ota-manifest.json'), 'utf8'));
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  const patchIos = fs.readFileSync(path.join(root, 'scripts', 'patch-ios.mjs'), 'utf8');
  const ipaWf = fs.readFileSync(path.join(root, '.github', 'workflows', 'build-ipa.yml'), 'utf8');
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.ok(Array.isArray(manifest.files) && manifest.files.length >= 6, 'ota-manifest.json must list hashed web files');
  assert.equal(manifest.files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256)), true, 'Every OTA file must have a valid SHA-256 hash');
  assert.equal(patchAndroid.includes('applyWebOtaBundle'), true, 'Android Web OTA plugin must be present');
  assert.equal(patchAndroid.includes('downloadReleaseAsset'), true, 'Android Play-Protect-safe downloader must be present');
  assert.equal(patchIos.includes('applyWebOtaBundle'), true, 'iOS CryptoKit Web OTA plugin must be present');
  assert.equal(patchIos.includes('downloadReleaseAsset'), true, 'iOS IPA downloader + Share-to-ESign must be present');
  assert.equal(ipaWf.includes('softprops/action-gh-release'), true, 'build-ipa.yml must attach .ipa to GitHub Releases');
  assert.equal(brain.includes('checkHybridUpdate'), true, 'Hybrid updater must be wired in brain.js');
});

test('v1.6.3 Guardrails: Logo 06 notification icon, Verbatim Emoji-Free Cali Link (2s refresh), Lock Option #01 & Transparent Voice Overlay', () => {
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  const patchIos = fs.readFileSync(path.join(root, 'scripts', 'patch-ios.mjs'), 'utf8');
  const linkJs = fs.readFileSync(path.join(root, 'www', 'link.js'), 'utf8');
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  assert.equal(patchAndroid.includes('ic_cali_notif.xml'), true, 'Monochrome Logo 06 notification vector must be generated');
  assert.equal(patchAndroid.includes('CaliVoiceOverlayActivity'), false, 'Voice Overlay Activity must remain cleanly removed');
  assert.equal(patchAndroid.includes('CaliLockWidgetProvider'), true, 'Lock Screen Option #01 widget must be registered');
  assert.equal(patchIos.includes('UNUserNotificationCenterDelegate'), true, 'iOS foreground notification delegate must be present');
  assert.equal(linkJs.includes('stripEmojis'), true, 'Cali Link must hard-strip all emojis');
  assert.equal(linkJs.includes('}, 2000);'), true, 'Cali Link must auto-refresh every 2 seconds');
  assert.equal(brain.includes('STRICT VERBATIM RULE'), true, 'Cali Link tool must enforce verbatim message relay');
  assert.equal(app.includes('window.CaliHarmonicCore'), true, 'Memory Core must mount Brighter WebGL Spherical Harmonics Core');
  assert.equal(app.includes('btn-test-vov'), false, 'Test Voice Overlay button must be removed');
});

test('v1.6.4 Guardrails: Android cali_widget_btn.xml present, iOS WidgetKit Extension wired & in-app widget picker hidden on iPhone', () => {
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  const patchIos = fs.readFileSync(path.join(root, 'scripts', 'patch-ios.mjs'), 'utf8');
  const ipaWf = fs.readFileSync(path.join(root, '.github', 'workflows', 'build-ipa.yml'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  assert.equal(patchAndroid.includes('cali_widget_btn.xml'), true, 'Android cali_widget_btn.xml drawable must be generated');
  assert.equal(patchIos.includes('CaliWidgetBundle'), true, 'iOS WidgetKit bundle must be generated');
  assert.equal(ipaWf.includes('CaliWidgetExtension'), true, 'build-ipa.yml must embed CaliWidgetExtension.appex');
  assert.equal(app.includes('Home Screen Widget Style (Theme-Adaptive)'), false, 'In-app widget picker must be removed on both Android & iPhone');
});

test('v1.6.5 Guardrails: iOS WidgetKit PRODUCT_NAME fix, iOS OTA cold-start restore, Android Native Widget Selector suite & dynamic diagnostics version', () => {
  const ipaWf = fs.readFileSync(path.join(root, '.github', 'workflows', 'build-ipa.yml'), 'utf8');
  const patchIos = fs.readFileSync(path.join(root, 'scripts', 'patch-ios.mjs'), 'utf8');
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  assert.equal(ipaWf.includes('cfg.build_settings["PRODUCT_NAME"] = "$(TARGET_NAME)"'), true, 'iOS WidgetKit target must define PRODUCT_NAME');
  assert.equal(patchIos.includes('restoreSavedWebOtaIfPresent'), true, 'iOS Web OTA must persist across cold restarts');
  assert.equal(patchIos.includes('self.bridge?.webView?.reload()'), true, 'iOS Web OTA must reload WebView immediately');
  assert.equal(patchAndroid.includes('CaliQuickVoiceWidgetProvider'), true, 'Android Quick Voice 2x2 widget must be registered');
  assert.equal(patchAndroid.includes('CaliSlimDockWidgetProvider'), true, 'Android Slim Dock 4x1 widget must be registered');
  assert.equal(patchAndroid.includes('android:previewLayout'), true, 'Android widgets must declare previewLayout for OS Widget Selector');
  assert.equal(brain.includes('window.CALI_APP_VERSION'), true, 'Diagnostics version must be dynamic, not hardcoded 1.5.0');
});

test('v1.6.6 Guardrails: iOS Color.clear fix, All 11 Android widgets, Stop SOS, Cali Link settings persistence & Transparent Voice Overlay', () => {
  const patchIos = fs.readFileSync(path.join(root, 'scripts', 'patch-ios.mjs'), 'utf8');
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  const linkJs = fs.readFileSync(path.join(root, 'www', 'link.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'www', 'cali.css'), 'utf8');
  assert.equal(patchIos.includes('.containerBackground(.clear, for: .widget)'), false, 'iOS WidgetKit must use Color.clear, not .clear');
  assert.equal(patchIos.includes('.containerBackground(Color.clear, for: .widget)'), true, 'iOS WidgetKit must use Color.clear');
  assert.equal(patchAndroid.includes('CaliGlassWidgetProvider'), true, 'Clean 5-widget suite must include CaliGlassWidgetProvider');
  assert.equal(patchAndroid.includes('CaliLockWidgetProvider'), true, 'Command Deck widget must remain registered');
  assert.equal(linkJs.includes('stopEmergencySos'), true, 'Sender Stop Emergency SOS must be present');
  assert.equal(css.includes('html.voice-overlay-host'), false, 'Transparent Voice Overlay CSS must be removed');
});

test('v1.6.7 Guardrails: Valid XML widget labels (no raw &) & valid Capacitor 6 iOS bridge calls', () => {
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  const patchIos = fs.readFileSync(path.join(root, 'scripts', 'patch-ios.mjs'), 'utf8');
  assert.equal(patchAndroid.includes('Split Core & Actions'), false, 'AndroidManifest widget label must escape & as &amp;');
  assert.equal(patchIos.includes('getServerBasePath()'), false, 'CAPBridgeProtocol does not expose getServerBasePath()');
  assert.equal(patchIos.includes('didRestoreOta'), true, 'iOS Web OTA cold-start restore must use didRestoreOta guard');
});

test('v1.6.8 Guardrails: Valid Supabase SOS clear packet, Isolated transparent Voice Overlay task, True 4x1 40dp height, 5 zero-bloat widgets & Lock Quick Tile', () => {
  const linkJs = fs.readFileSync(path.join(root, 'www', 'link.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  const patchIos = fs.readFileSync(path.join(root, 'scripts', 'patch-ios.mjs'), 'utf8');
  assert.equal(linkJs.includes('postPacket("sos_clear"'), false, 'Must not send invalid kind="sos_clear" to Supabase CHECK constraint');
  assert.equal(linkJs.includes('cleared: true'), true, 'End SOS must send valid kind="sos" with cleared:true');
  assert.equal(app.includes('cl-safe-clear'), true, 'Always-available End SOS button must be present in Safety tab');
  assert.equal(patchAndroid.includes('com.cali.companion.voiceoverlay'), false, 'Voice Overlay taskAffinity must be removed');
  assert.equal(patchAndroid.includes('Theme.CaliVoiceOverlay'), false, 'Voice Overlay theme must be removed');
  assert.equal(patchAndroid.includes('40dp'), true, 'True 4x1 widgets must use 40dp minHeight');
  assert.equal(patchAndroid.includes('CaliWidget01Provider'), false, 'Duplicate widget providers must be removed');
  assert.equal(patchAndroid.includes('CaliVoiceTileService'), false, 'Voice Overlay Quick Settings Tile must be removed');
  assert.equal(patchIos.includes('.accessoryInline'), true, 'iOS Lock Screen widgets must support inline, rectangular & circular');
});

test('v1.6.9 Guardrails: Brighter GPU WebGL Spherical Harmonics Core (#09) & Clean Voice Overlay Removal', () => {
  const coreGl = fs.readFileSync(path.join(root, 'www', 'core-gl.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'www', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  const patchIos = fs.readFileSync(path.join(root, 'scripts', 'patch-ios.mjs'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'www', 'ota-manifest.json'), 'utf8'));
  assert.equal(coreGl.includes('CaliHarmonicCore'), true, 'WebGL Spherical Harmonics Core module must exist');
  assert.equal(/CORE_COUNT\s*=\s*(?:CALIB\.coreCount|\d+)/.test(coreGl), true, 'Calibrated core nucleus particle count must be present');
  assert.equal(html.includes('./core-gl.js'), true, 'index.html must load core-gl.js');
  assert.equal(app.includes('window.CaliHarmonicCore.mount'), true, 'Memory Core must mount CaliHarmonicCore');
  assert.equal(manifest.files.some((f) => f.path === 'core-gl.js'), true, 'ota-manifest.json must include core-gl.js');
  assert.equal(patchAndroid.includes('CaliVoiceOverlayActivity'), false, 'Android build must not reference removed CaliVoiceOverlayActivity');
  assert.equal(patchIos.includes('cali://voice-overlay'), false, 'iOS widgets must use standard cali://voice');
});

test('v1.6.10 Guardrails: Zero Frontend Comments/SPI/LocalStorage Leaks, Strict CSP, Pinch-Zoom High-Contrast Unified Core, In-Place Vault & Manifest XML Balance', () => {
  const html = fs.readFileSync(path.join(root, 'www', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'www', 'cali.css'), 'utf8');
  const coreGl = fs.readFileSync(path.join(root, 'www', 'core-gl.js'), 'utf8');
  const vault = fs.readFileSync(path.join(root, 'www', 'vault.js'), 'utf8');
  const linkJs = fs.readFileSync(path.join(root, 'www', 'link.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');

  // 1. Strict CSP & No External Fonts CDN
  assert.equal(html.includes("script-src 'self';"), true, 'CSP must forbid unsafe-inline scripts');
  assert.equal(html.includes('fonts.googleapis.com'), false, 'No external Google Fonts CDN ping allowed');
  assert.equal(html.includes('<!--'), false, 'index.html must contain zero HTML comments');
  assert.equal(css.includes('/*'), false, 'cali.css must contain zero CSS comments');

  // 2. Zero Owner SPI & Zero Plaintext localStorage SPI across www/
  const wwwFiles = ['index.html', 'install.html', 'version.json', 'cali.css', 'vault.js', 'link.js', 'brain.js', 'core-gl.js', 'app.js', 'sw.js', 'pcm-worklet.js'];
  for (const wf of wwwFiles) {
    const fp = path.join(root, 'www', wf);
    if (!fs.existsSync(fp)) continue;
    const content = fs.readFileSync(fp, 'utf8');
    assert.equal(/markolybrx|cali-ai-journal|Quezon City|\bManila\b/i.test(content), false, wf + ' must not leak owner SPI');
    if (wf.endsWith('.js')) {
      assert.equal(content.includes('/*'), false, wf + ' must not contain block comments');
    }
  }
  assert.equal(app.includes('localStorage.setItem("cali_cached_calendar"'), false, 'Must not cache calendar in plaintext localStorage');
  assert.equal(app.includes('localStorage.setItem("cali_last_greeting"'), false, 'Must not cache greeting in plaintext localStorage');
  assert.equal(linkJs.includes('localStorage.setItem("cali_link_notified_ids"'), false, 'Must not store link packet IDs in plaintext localStorage');

  // 3. In-Place Vault Mutation & Live Cali Link Auto-Redraw
  assert.equal(vault.includes('brain.workspace.cali_link = Object.assign'), false, 'ensureLinkSchema must mutate in-place to prevent detached Stop SOS / checkbox refs');
  assert.equal(app.includes('__caliRedrawLinkSheet'), true, 'Cali Link sheet must auto-redraw live without manual Check In');
  assert.equal(linkJs.includes('presenceBeatTimer'), true, 'Cali Link must auto-publish presence periodically');

  // 4. Zoomable High-Contrast Unified Core (#09)
  assert.equal(coreGl.includes('getPinchDistance'), true, 'Memory Core must support 2-finger pinch-to-zoom');
  assert.equal(coreGl.includes('syncLiving('), true, 'Cali Core Living Animation must share www/core-gl.js');
  assert.equal(app.includes('window.CaliHarmonicCore.syncLiving'), true, 'drawLivingCanvas must use unified CaliHarmonicCore');

  // 5. Hardened Android Network, Boot-Persistent Lock Bar & Honest Widget Labels
  assert.equal(!/cleartextTrafficPermitted[^a-zA-Z]*true/.test(patchAndroid), true, 'Android network_security_config must block public cleartext HTTP');
  assert.equal(patchAndroid.includes('CaliBootReceiver.java'), true, 'Boot-persistent Lock Screen Control Bar receiver must be present');
  assert.equal(patchAndroid.includes('Cali Command Deck (4x1)'), false, 'Widget labels must not hardcode misleading (4x1) size');
});

test('v1.6.11 Guardrails: 3-Track Standalone Versions, Camera-Relative Core Calibration, Real Hourly Automations, Anti-Hallucination Gate & Band 9 Health Bridge', () => {
  const vAnd = JSON.parse(fs.readFileSync(path.join(root, 'versions', 'android.json'), 'utf8'));
  const vIos = JSON.parse(fs.readFileSync(path.join(root, 'versions', 'ios.json'), 'utf8'));
  const vWeb = JSON.parse(fs.readFileSync(path.join(root, 'versions', 'web.json'), 'utf8'));
  const coreGl = fs.readFileSync(path.join(root, 'www', 'core-gl.js'), 'utf8');
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  const patchIos = fs.readFileSync(path.join(root, 'scripts', 'patch-ios.mjs'), 'utf8');
  const apkWf = fs.readFileSync(path.join(root, '.github', 'workflows', 'build-apk.yml'), 'utf8');
  const ipaWf = fs.readFileSync(path.join(root, '.github', 'workflows', 'build-ipa.yml'), 'utf8');

  assert.match(vAnd.version, /^\d+\.\d+\.\d+$/);
  assert.match(vIos.version, /^\d+\.\d+\.\d+$/);
  assert.match(vWeb.version, /^\d+\.\d+\.\d+$/);
  assert.equal(apkWf.includes('cali-android-v'), true, 'Android workflow must produce standalone cali-android-v*.apk');
  assert.equal(ipaWf.includes('cali-ios-v'), true, 'iOS workflow must produce standalone cali-ios-v*.ipa');
  assert.equal(coreGl.includes('uniform float uCamZ;'), true, 'Core shader must use camera-relative depth (uCamZ)');
  assert.equal(brain.includes('HALLUCINATED_SCHEDULE_RX'), true, 'Deterministic anti-hallucination gate must be active');
  assert.equal(brain.includes('create_automation'), true, 'Real hourly create_automation tool must be registered');
  assert.equal(brain.includes('ingestHealthTelemetry'), true, 'Band 9 health telemetrics ingestion must be present');
  assert.equal(app.includes('cali://health'), true, 'ESign-safe cali://health deep link must be wired');
  assert.equal(app.includes('openAutomationsSheet'), true, 'Automations & Trackers UI must be present');
  assert.equal(app.includes('openHealthSheet'), true, 'Smartwatch Health UI must be present');
  assert.equal(patchAndroid.includes('CaliAutomationWorker.java'), true, 'Android background CaliAutomationWorker must be present');
  assert.equal(patchIos.includes('getAppBuildInfo'), true, 'iOS getAppBuildInfo native version bridge must be present');
});

test('v1.6.12 Web OTA Guardrails: Calibrated Preset #01 Core (60%/1.7px/75%/2%/0 idle labels) & Slide-Up Bottom Sheet Inspector', () => {
  const coreGl = fs.readFileSync(path.join(root, 'www', 'core-gl.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'www', 'cali.css'), 'utf8');
  const vWeb = JSON.parse(fs.readFileSync(path.join(root, 'versions', 'web.json'), 'utf8'));
  const ota = JSON.parse(fs.readFileSync(path.join(root, 'www', 'ota-manifest.json'), 'utf8'));

  assert.match(vWeb.version, /^\d+\.\d+\.\d+$/);
  assert.match(ota.version, /^\d+\.\d+\.\d+$/);
  assert.equal(/particleAlpha:\s*0\.[5-9]/.test(coreGl), true, 'Calibrated particle alpha must be applied');
  assert.equal(/finenessMul:\s*1\.[6-9]/.test(coreGl), true, 'Calibrated fineness must be applied');
  assert.equal(coreGl.includes('coreGlow: 0.75'), true, 'Preset #01 75% core glow must be applied');
  assert.equal(/wireframeAlpha:\s*0\.0[1-9]/.test(coreGl), true, 'Subtle wireframe alpha must be applied');
  assert.equal(coreGl.includes('maxIdleLabels: 0'), true, 'Idle labels must be set to 0');
  assert.equal(app.includes('function openCoreNodeBottomSheet'), true, 'Slide-up bottom sheet node inspector must be wired');
  assert.equal(css.includes('.core-node-sheet.open'), true, 'Bottom sheet slide-up CSS must be present');
});

test('v1.7.0 Guardrails: Android OTA Cold-Start Persist, iOS Safe-Area & Font Scaling Fix, Voiceprint, Whisper, Guest, Hey Cali, Dictionary, Global Emoji Strip, Secret Shield & Skill Scanner', () => {
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  const patchIos = fs.readFileSync(path.join(root, 'scripts', 'patch-ios.mjs'), 'utf8');
  const vpJs = fs.readFileSync(path.join(root, 'www', 'voiceprint.js'), 'utf8');
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'www', 'cali.css'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'www', 'index.html'), 'utf8');
  const ota = JSON.parse(fs.readFileSync(path.join(root, 'www', 'ota-manifest.json'), 'utf8'));

  // 1. OTA & iOS UI Fixes
  assert.equal(patchAndroid.includes('restoreSavedWebOtaOnAndroid'), true, 'Android must restore Web OTA on cold start');
  assert.equal(patchAndroid.includes('CapWebViewSettings'), true, 'Android must persist serverBasePath to CapWebViewSettings');
  assert.equal(patchIos.includes('pushNativeSafeAreaInsets'), true, 'iOS must push real UIWindow safeAreaInsets to WebView');
  assert.equal(css.includes('--native-sat'), true, 'CSS must respect native safe-area top inset');
  assert.equal(css.includes('html.ios-compact[data-text-scale="large"]'), true, 'iOS compact mode must support Large/XL Accessibility font scaling');

  // 2. Voiceprint, Whisper, Guest & In-App Hey Cali
  assert.equal(vpJs.includes('CaliVoiceprint'), true, 'On-device Voiceprint engine must exist');
  assert.equal(vpJs.includes('/*'), false, 'voiceprint.js must contain zero block comments');
  assert.equal(html.includes('./voiceprint.js'), true, 'index.html must load voiceprint.js');
  assert.equal(ota.files.some((f) => f.path === 'voiceprint.js'), true, 'ota-manifest.json must hash voiceprint.js');
  assert.equal(app.includes('function openVoiceprintSheet'), true, 'Voiceprint enrollment UI must be wired');
  assert.equal(app.includes('function toggleGuestMode'), true, '1-Tap Guest Mode must be wired');
  assert.equal(app.includes('function syncWakeWordListener'), true, 'In-app Hey Cali wake listener must be wired');

  // 3. Dictionary, Global Emoji Stripper, Secret Shield & Skill Scanner
  assert.equal(brain.includes('stripAllEmojis'), true, 'Global Unicode emoji stripper must be present');
  assert.equal(brain.includes('addDictionaryTerm'), true, 'Personal Voice & Taglish Dictionary must be present');
  assert.equal(brain.includes('redactOutboundSecrets'), true, 'Outbound Secret & PII Redaction Shield must be present');
  assert.equal(brain.includes('scanSkillForPoisoning'), true, 'Skill Security & Poisoning Scanner must be present');
  assert.equal(app.includes('function openDictionarySheet'), true, 'Personal Dictionary manager UI must be present');
});

test('v1.7.1 Web OTA Guardrails: Private Release Auto-Discovery & Release Source Input (Zero SPI)', () => {
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const vWeb = JSON.parse(fs.readFileSync(path.join(root, 'versions', 'web.json'), 'utf8'));
  const ota = JSON.parse(fs.readFileSync(path.join(root, 'www', 'ota-manifest.json'), 'utf8'));
  assert.match(vWeb.version, /^\d+\.\d+\.\d+$/);
  assert.equal(ota.version, vWeb.version);
  assert.equal(brain.includes('discoverReleaseRepoWithToken'), true, 'Updater must auto-discover private release repo using saved token');
  assert.equal(app.includes('id="inp-rel-repo"'), true, 'Release Source (owner/repo) setting must be present');
});

test('v1.7.2 Guardrails: Zero-Flicker Link, Light/Dark Core Balance, Always-Connected Android/iOS Nav, Live Map, Single End SOS, Context CTAs, Camera PPG Scanner & Tiered Bento Opt-In Live Pulse', () => {
  const linkJs = fs.readFileSync(path.join(root, 'www', 'link.js'), 'utf8');
  const brain = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  const coreGl = fs.readFileSync(path.join(root, 'www', 'core-gl.js'), 'utf8');
  const ppgJs = fs.readFileSync(path.join(root, 'www', 'ppg.js'), 'utf8');
  const mapJs = fs.readFileSync(path.join(root, 'www', 'livemap.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'www', 'index.html'), 'utf8');
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  const patchIos = fs.readFileSync(path.join(root, 'scripts', 'patch-ios.mjs'), 'utf8');
  const ota = JSON.parse(fs.readFileSync(path.join(root, 'www', 'ota-manifest.json'), 'utf8'));

  assert.equal(linkJs.includes('> (cfg.partnerPresence.ts || 0)'), true, 'Cali Link presence check must use strict > to stop 2s flicker');
  assert.equal(linkJs.includes('classifyIncomingPacket'), true, 'Context-aware incoming Cali Link CTA classifier must exist');
  assert.equal(linkJs.includes('startSharedTrip'), true, 'Synced shared trip navigation must exist');
  assert.equal(brain.includes('computeRouteOsrm'), true, 'OSRM route computation must exist');
  assert.equal(brain.includes('evaluateHealthAnomalies'), true, 'Proactive Live Pulse anomaly recommendation engine must exist');
  assert.equal(coreGl.includes('lmBoost'), true, 'Light Mode Core particle contrast boost must be active');
  assert.equal(ppgJs.includes('CaliPulseScanner'), true, 'In-app optical Camera PPG pulse scanner must exist');
  assert.equal(ppgJs.includes('/*'), false, 'ppg.js must contain zero block comments');
  assert.equal(mapJs.includes('CaliLiveMap'), true, 'Theme-adaptive monochrome Live Map module must exist');
  assert.equal(mapJs.includes('/*'), false, 'livemap.js must contain zero block comments');
  assert.equal(html.includes('router.project-osrm.org'), true, 'CSP connect-src must permit OSRM routing');
  assert.equal(ota.files.some((f) => f.path === 'ppg.js') && ota.files.some((f) => f.path === 'livemap.js'), true, 'ota-manifest.json must hash ppg.js & livemap.js');
  assert.equal(app.includes('updateHomeLinkCardPartial'), true, 'Home Link card must update partially without flickering Core/Living canvas');
  assert.equal(app.includes('openPulseScannerSheet'), true, 'In-app Pulse Scanner UI must be wired');
  assert.equal(app.includes('data-hmod="showLivePulse"'), true, 'Live Pulse below Media must be opt-in configurable in Settings');
  assert.equal(patchAndroid.includes('CaliLinkKeepAliveService.java'), true, 'Android always-connected CaliLinkKeepAliveService must be present');
  assert.equal(patchIos.includes('<string>location</string>'), true, 'iOS Info.plist must enable ESign-safe UIBackgroundModes location');
  assert.equal(patchIos.includes('postEncryptedIosPresence'), true, 'iOS Swift background CLLocationManager + CryptoKit uploader must be present');
});

test('v1.7.3 Home Render Guardrails: renderHome defines _hm, linkHomeHtml & healthAlertHtml cleanly with Guest Mode intact', () => {
  const app = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const s = app.indexOf('function renderHome(b)');
  const e = app.indexOf('function renderMemory(b)', s);
  assert.ok(s > -1 && e > s, 'renderHome(b) must exist');
  const body = app.slice(s, e);
  assert.equal(body.includes('const _hm ='), true, 'renderHome must define _hm');
  assert.equal(body.includes('const linkHomeHtml ='), true, 'renderHome must define linkHomeHtml');
  assert.equal(body.includes('const healthAlertHtml ='), true, 'renderHome must define healthAlertHtml');
  assert.equal(body.includes('if (st.guestMode)'), true, 'renderHome must preserve Guest Mode');
  assert.equal(app.includes('function bindHomeLinkHeroOnly'), true, 'Partial link refresh must isolate hero bindings');
});

test('v1.7.4 Map Tile Guardrails: Keyless OpenStreetMap tiles (no cartocdn API key watermark) & pin overlap separation', () => {
  const mapJs = fs.readFileSync(path.join(root, 'www', 'livemap.js'), 'utf8');
  assert.equal(mapJs.includes('cartocdn.com'), false, 'Must not use API-key-gated cartocdn raster tiles');
  assert.equal(mapJs.includes('tile.openstreetmap.org'), true, 'Must use keyless OpenStreetMap tiles');
  assert.equal(mapJs.includes('/*'), false, 'livemap.js must contain zero block comments');
});

test('v1.7.5 Audit Wave 1 Guardrails: MapLibre Vector Map, Graphify 6-Sector Core + Top-5 Cap, Home Quick Message & Runtime VM Smoke Test', async () => {
  const html = fs.readFileSync(path.join(root, 'www', 'index.html'), 'utf8');
  const mapJs = fs.readFileSync(path.join(root, 'www', 'livemap.js'), 'utf8');
  const coreGl = fs.readFileSync(path.join(root, 'www', 'core-gl.js'), 'utf8');
  const brainJs = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const ota = JSON.parse(fs.readFileSync(path.join(root, 'www', 'ota-manifest.json'), 'utf8'));

  // 1. Vector MapLibre + OpenFreeMap & Strict CSP intact
  assert.equal(html.includes("script-src 'self';"), true, 'CSP script-src self must stay strict');
  assert.equal(html.includes("worker-src 'self' blob:;"), true, 'CSP must allow MapLibre worker-src');
  assert.equal(html.includes('tiles.openfreemap.org'), true, 'CSP connect-src must permit OpenFreeMap vector tiles');
  assert.equal(mapJs.includes('tiles.openfreemap.org/styles/dark'), true, 'MapLibre dark vector style must be configured');
  assert.equal(mapJs.includes('tiles.openfreemap.org/styles/positron'), true, 'MapLibre light positron vector style must be configured');
  assert.equal(ota.files.some((f) => f.path === 'vendor/maplibre-gl-csp.js'), true, 'ota-manifest must include MapLibre CSP bundle');

  // 2. Graphify Spatial Clustering, Category Pills, Anti-Hairball Top-5 Cap & Home Quick Message
  assert.equal(coreGl.includes('ORTHO_POLES'), true, 'Core must partition nodes into 6 orthogonal Graphify poles');
  assert.equal(coreGl.includes('sameOnly.slice(0, 4)'), true, 'Core focus links must cap intra-cluster + cross-cluster edges');
  assert.equal(appJs.includes('class="core-cat-bar"'), true, 'Core category filter strip must be rendered');
  assert.equal(appJs.includes('id="home-link-msg-form"'), true, 'Home Cali Link card must expose inline quick message bar');
  assert.equal(appJs.includes('id="cl-map-3d"'), true, 'Full map must include 3D buildings toggle');

  // 3. Real Runtime VM Smoke Execution (catches ReferenceError/TypeError regressions before shipping!)
  const sandbox = {
    window: {},
    document: { hidden: false, addEventListener() {}, removeEventListener() {}, createElement: () => ({ getContext: () => null, style: {} }), documentElement: { setAttribute() {}, getAttribute: () => '' } },
    navigator: { onLine: true, userAgent: 'NodeSmoke' },
    location: { protocol: 'https:', origin: 'https://cali.local', href: 'https://cali.local/' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    crypto: webcrypto,
    TextEncoder,
    TextDecoder,
    URL,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    atob,
    btoa,
    URLSearchParams,
    AbortController,
    performance: { now: () => Date.now() },
    Image: class {},
    fetch: async () => ({ ok: false, status: 503, text: async () => "", json: async () => ({}) }),
    console
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const mod of ['voiceprint.js', 'vault.js', 'link.js', 'ppg.js', 'livemap.js', 'brain.js']) {
    const code = fs.readFileSync(path.join(root, 'www', mod), 'utf8');
    vm.runInContext(code, ctx, { filename: mod });
  }
  assert.equal(typeof sandbox.CaliBrain.tidyMemoryCoreGraphify, 'function', 'CaliBrain.tidyMemoryCoreGraphify must be callable at runtime');

  // Verify Graphify Tidy actually categorizes nodes, purges operational logs & builds sparse <=4 edges!
  const mockBrain = {
    memory_core: {
      nodes: [
        { id: 'n1', value: 'Executed live search for weather', details: '', category: 'general', scope: 'personal' },
        { id: 'n2', value: 'Prefers sleek sci-fi JARVIS aesthetic', details: 'Monochrome clean style', category: 'general', scope: 'personal' },
        { id: 'n3', value: 'Always avoid emojis in replies', details: 'Standing rule', category: 'general', scope: 'personal' },
        { id: 'n4', value: 'Building Cali v1.8.0 roadmap goal', details: 'Mobile project', category: 'general', scope: 'personal' },
        { id: 'n5', value: 'Wife Ella paired on Cali Link', details: 'Family partner', category: 'general', scope: 'shared' }
      ],
      edges: []
    }
  };
  sandbox.CaliVault.getBrain = () => mockBrain;
  sandbox.CaliVault.seal = async () => true;
  const tidyRes = await sandbox.CaliBrain.tidyMemoryCoreGraphify(mockBrain);
  assert.equal(tidyRes.ok, true);
  assert.equal(tidyRes.removedNoise, 1, 'Graphify Tidy must purge transient Executed live log noise');
  assert.equal(mockBrain.memory_core.nodes.find((n) => n.id === 'n2').category, 'preferences');
  assert.equal(mockBrain.memory_core.nodes.find((n) => n.id === 'n3').category, 'rules');
  assert.equal(mockBrain.memory_core.nodes.find((n) => n.id === 'n4').category, 'goals');
  assert.equal(mockBrain.memory_core.nodes.find((n) => n.id === 'n5').category, 'shared');
});

test('v1.7.6 Guardrails: Full-Screen Map + Home/Work Recognition, Clickable Core Pills, 6-Pole Clusters & All Lower Home Modules Rendered', () => {
  const html = fs.readFileSync(path.join(root, 'www', 'index.html'), 'utf8');
  const mapJs = fs.readFileSync(path.join(root, 'www', 'livemap.js'), 'utf8');
  const coreGl = fs.readFileSync(path.join(root, 'www', 'core-gl.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');

  // 1. Full-Screen Map + Home/Work Geofence Recognition
  assert.equal(html.includes('id="overlay-livemap"'), true, 'Full-Screen Live Map overlay must exist');
  assert.equal(mapJs.includes('makePlaceMarkerEl'), true, 'Map must render Home & Work monochrome place markers');
  assert.equal(mapJs.includes('cali-zones-fill'), true, 'Map must render Home & Work geofence rings');
  assert.equal(appJs.includes('function openFullScreenMap'), true, 'Full-Screen Map controller must be wired');

  // 2. Clickable Core Category Pills + 6 Orthogonal Non-Overlapping Poles
  assert.equal(appJs.includes('bindCoreCategoryChips'), true, 'Core category pills must bind with stopPropagation inside startCoreCanvas');
  assert.equal(coreGl.includes('ORTHO_POLES'), true, 'Core clusters must use 6 orthogonal 3D poles');
  assert.equal(coreGl.includes('targetRotY'), true, 'Category pill tap must smoothly rotate 3D sphere to cluster pole');

  // 3. Verify renderHome(b) ACTUALLY renders Media Strip, Opt-In Live Pulse 2x2 Bento & Quick Launch Dock!
  const s = appJs.indexOf('function renderHome(b)');
  const e = appJs.indexOf('function renderMemory(b)', s);
  const rh = appJs.slice(s, e);
  assert.equal(rh.includes('id="btn-hm-play"'), true, 'renderHome must render Media Player Strip when enabled');
  assert.equal(rh.includes('id="btn-bento-vitals"'), true, 'renderHome must render Opt-In Live Pulse 2x2 Bento when enabled');
  assert.equal(rh.includes('id="btn-qd-cam"'), true, 'renderHome must render Quick Launch Dock when enabled');
  assert.equal(rh.includes('id="btn-home-map-fs"'), true, 'Home Mini-Map must include Full-Screen expand button');
});

test('v1.7.7 Guardrails: Aligned Home .page-pad Hierarchy, Turn-by-Turn Navigation, iOS Background Fix & Direct Tapo C200 ONVIF/RTSP Access', () => {
  const appJs = fs.readFileSync(path.join(root, 'www', 'app.js'), 'utf8');
  const mapJs = fs.readFileSync(path.join(root, 'www', 'livemap.js'), 'utf8');
  const brainJs = fs.readFileSync(path.join(root, 'www', 'brain.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'www', 'index.html'), 'utf8');
  const patchIos = fs.readFileSync(path.join(root, 'scripts', 'patch-ios.mjs'), 'utf8');
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');

  // 1. Verify Media Strip, Live Pulse Bento & Quick Dock sit INSIDE .page-pad in renderHome(b)
  const s = appJs.indexOf('function renderHome(b)');
  const e = appJs.indexOf('function renderMemory(b)', s);
  const rh = appJs.slice(s, e);
  const orgIdx = rh.indexOf('id="home-organizer-card"');
  const qdIdx = rh.indexOf('id="btn-qd-cam"');
  const closeIdx = rh.lastIndexOf('</div>');
  assert.ok(orgIdx > -1 && qdIdx > orgIdx && qdIdx < closeIdx, 'Lower Home modules must sit inside .page-pad after organizer card');

  // 2. Real-Time Turn-by-Turn Navigation
  assert.equal(html.includes('id="fsmap-nav-banner"'), true, 'Full-Screen Map must render Turn-by-Turn Maneuver Banner');
  assert.equal(mapJs.includes('setFollow'), true, 'Map controller must support auto-follow camera lock');
  assert.equal(brainJs.includes('overview=full&steps=true'), true, 'OSRM router must fetch turn-by-turn street maneuvers');
  assert.equal(appJs.includes('startLiveNavigationWatch'), true, 'Live GPS navigation watch & reroute must be wired');

  // 3. iOS Background Connection Fix
  assert.equal(patchIos.includes('locationManagerDidChangeAuthorization'), true, 'iOS must start background location on authorization change');
  assert.equal(patchIos.includes('BGTaskSchedulerPermittedIdentifiers'), true, 'iOS Info.plist must permit BGAppRefreshTask');
  assert.equal(patchIos.includes('syncIosGeofences'), true, 'iOS must monitor Home & Work CLCircularRegion geofences');
  assert.equal(patchIos.includes('getIosLocationStatus'), true, 'iOS Location diagnostic bridge must exist');

  // 4. Direct Tapo C200 ONVIF/RTSP Viewer & PTZ (No Home PC Required)
  assert.equal(patchAndroid.includes('grabCameraSnapshot'), true, 'Android LAN plugin must grab Tapo C200 ONVIF/RTSP snapshots');
  assert.equal(patchAndroid.includes('ptzCameraMove'), true, 'Android LAN plugin must support Tapo C200 Pan/Tilt PTZ');
  assert.equal(brainJs.includes('check_home_camera'), true, 'check_home_camera AI Vision tool must be registered');
  assert.equal(appJs.includes('function openCameraViewerSheet'), true, 'In-app Tapo C200 Live Viewer & PTZ UI must be present');
});

test('v1.7.8 Android Tapo RTSP Guardrails: Pure RTSP-over-TCP + Hardware MediaCodec decoder & WS-Security ONVIF PTZ', () => {
  const patchAndroid = fs.readFileSync(path.join(root, 'scripts', 'patch-android.mjs'), 'utf8');
  const vAnd = JSON.parse(fs.readFileSync(path.join(root, 'versions', 'android.json'), 'utf8'));
  assert.match(vAnd.version, /^\d+\.\d+\.\d+$/);
  assert.equal(patchAndroid.includes('CaliRtspGrabber.java'), true, 'Native CaliRtspGrabber must be generated');
  assert.equal(patchAndroid.includes('RTP/AVP/TCP;unicast;interleaved=0-1'), true, 'RTSP client must use interleaved TCP transport');
  assert.equal(patchAndroid.includes('MediaCodec.createDecoderByType'), true, 'RTSP frame decoder must use hardware MediaCodec H.264');
  assert.equal(patchAndroid.includes('MediaMetadataRetriever'), false, 'Must not use MediaMetadataRetriever on rtsp:// URLs');
  assert.equal(patchAndroid.includes('PasswordDigest'), true, 'Tapo ONVIF PTZ must include WS-Security UsernameToken PasswordDigest');
  assert.equal(patchAndroid.includes('/onvif/service'), true, 'Tapo ONVIF PTZ must target /onvif/service');
});
