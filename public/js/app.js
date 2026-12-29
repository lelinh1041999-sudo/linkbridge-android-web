import {
  ScrcpyWebClient,
  MOTION_ACTION,
  KEY_ACTION,
  POINTER_ID_MOUSE,
  POINTER_ID_FINGER,
  POINTER_ID_PINCH_2,
  encodeTouchEvent,
  encodeScrollEvent,
  encodeKeycodeEvent,
  encodeInjectText,
} from './scrcpy-client.js';
import { CODE_TO_ANDROID_KEYCODE, getAndroidMetaState } from './keymap.js';
import { WebUsbScrcpyDriver } from './webusb-driver.js';
import { createMacOsDesktop } from './macos-desktop.js';

let macDesktop = null;

// ==========================================================================
// Bridge Endpoint Resolution (supports both localhost:3000 & GitHub Pages!)
// ==========================================================================

function isLocalHosted() {
  return ['localhost', '127.0.0.1', 'penguin.linux.test'].includes(location.hostname);
}

function getBridgeBase() {
  const saved = localStorage.getItem('lb_bridge_url');
  if (saved !== null) return saved.trim().replace(/\/+$/, '');
  return isLocalHosted() ? '' : 'http://127.0.0.1:3000';
}

function apiUrl(path) {
  return `${getBridgeBase()}${path}`;
}

// ==========================================================================
// State & DOM References
// ==========================================================================

const $ = (id) => document.getElementById(id);

const dom = {
  appShell: $('app-shell'),
  connDot: $('conn-dot'),
  deviceSelect: $('device-select'),
  btnRefreshDevices: $('btn-refresh-devices'),
  btnWebUsb: $('btn-webusb'),
  btnOpenWifi: $('btn-open-wifi'),
  btnConnectToggle: $('btn-connect-toggle'),
  btnInstallPwa: $('btn-install-pwa'),
  presetSelect: $('preset-select'),
  btnAudioToggle: $('btn-audio-toggle'),
  iconAudioOn: $('icon-audio-on'),
  iconAudioOff: $('icon-audio-off'),
  btnToggleDrawer: $('btn-toggle-drawer'),

  statFps: $('stat-fps'),
  statLatency: $('stat-latency'),
  statRes: $('stat-res'),
  statMbps: $('stat-mbps'),

  phoneBezel: $('phone-bezel'),
  canvas: $('screen-canvas'),
  imeProxy: $('ime-proxy'),
  touchDot1: $('touch-dot-1'),
  touchDot2: $('touch-dot-2'),
  coordHud: $('coord-hud'),
  recBadge: $('rec-badge'),
  screenOverlay: $('screen-overlay'),
  overlayTitle: $('overlay-title'),
  overlayDesc: $('overlay-desc'),
  btnOverlayWebUsb: $('btn-overlay-webusb'),
  btnOverlayWifi: $('btn-overlay-wifi'),
  btnOverlayDemo: $('btn-overlay-demo'),

  hwPower: $('hw-power'),
  hwOled: $('hw-oled'),
  hwVolUp: $('hw-vol-up'),
  hwVolDown: $('hw-vol-down'),
  hwBack: $('hw-back'),
  hwHome: $('hw-home'),
  hwRecents: $('hw-recents'),
  hwNotif: $('hw-notif'),
  hwRotate: $('hw-rotate'),
  hwDarkMode: $('hw-dark-mode'),
  hwVideoKeys: $('hw-video-keys'),
  hwScreenshot: $('hw-screenshot'),
  hwCoord: $('hw-coord'),
  hwFullscreen: $('hw-fullscreen'),
  stageArea: document.querySelector('.stage-area'),
  phoneScreenWrap: document.querySelector('.phone-screen-wrap'),
  videoKeysBadge: $('video-keys-badge'),
  macosLayer: $('macos-desktop-layer'),
  btnVideoBadgeOff: $('btn-video-badge-off'),
  btnVideoPinInline: $('btn-video-pin-inline'),
  videoActionFlash: $('video-action-flash'),
  btnMiniTop: $('btn-mini-top'),
  btnDexTop: $('btn-dex-top'),
  btnMacTop: $('btn-mac-top'),
  btnRatioTop: $('btn-ratio-top'),
  btnFullscreenTop: $('btn-fullscreen-top'),
  fsHud: $('fs-hud'),
  fsHandle: $('fs-handle'),
  fsBack: $('fs-back'),
  fsHome: $('fs-home'),
  fsRecents: $('fs-recents'),
  fsRotate: $('fs-rotate'),
  fsAutoOrient: $('fs-auto-orient'),
  fsFitMode: $('fs-fit-mode'),
  fsFitLabel: $('fs-fit-label'),
  fsDex: $('fs-dex'),
  fsMac: $('fs-mac'),
  fsVideoKeys: $('fs-video-keys'),
  fsOled: $('fs-oled'),
  fsExit: $('fs-exit'),
  ratioPopover: $('ratio-popover'),
  ratioPopTitle: $('ratio-pop-title'),
  ratioPopClose: $('ratio-pop-close'),
  ratioChips: $('ratio-chips'),
  ratioZoom: $('ratio-zoom'),
  ratioZoomVal: $('ratio-zoom-val'),
  ratioSx: $('ratio-sx'),
  ratioSxVal: $('ratio-sx-val'),
  ratioSy: $('ratio-sy'),
  ratioSyVal: $('ratio-sy-val'),
  ratioReset: $('ratio-reset'),

  consoleOutput: $('console-output'),
  consoleForm: $('console-form'),
  consoleInput: $('console-input'),
  btnRecordMacro: $('btn-record-macro'),
  btnToggleMacroEditor: $('btn-toggle-macro-editor'),
  macroPanel: $('macro-panel'),
  macroEditor: $('macro-editor'),
  btnClearMacro: $('btn-clear-macro'),
  btnRunMacro: $('btn-run-macro'),
  btnCopyCli: $('btn-copy-cli'),

  appsSearch: $('apps-search'),
  btnReloadApps: $('btn-reload-apps'),
  appsList: $('apps-list'),

  clipSendInput: $('clip-send-input'),
  btnClipPaste: $('btn-clip-paste'),
  btnClipCopy: $('btn-clip-copy'),
  clipPhoneBox: $('clip-phone-box'),
  btnCopyFromPhone: $('btn-copy-from-phone'),

  setMaxSize: $('set-maxsize'),
  setFps: $('set-fps'),
  setBitrate: $('set-bitrate'),
  setBitrateVal: $('set-bitrate-val'),
  setCodec: $('set-codec'),
  setCodecHint: $('set-codec-hint'),
  setDexRes: $('set-dex-res'),
  setVideoSpaceMode: $('set-video-space-mode'),
  btnPickVideoPause: $('btn-pick-video-pause'),
  setAudio: $('set-audio'),
  setScreenOff: $('set-screenoff'),
  setStayAwake: $('set-stayawake'),
  setRightBack: $('set-rightback'),
  setTouchSwipe: $('set-touchswipe'),
  setInvertSwipe: $('set-invertswipe'),
  btnApplySettings: $('btn-apply-settings'),
  bridgeStatusTag: $('bridge-status-tag'),
  setBridgeUrl: $('set-bridge-url'),
  btnSaveBridge: $('btn-save-bridge'),

  wifiModal: $('wifi-modal'),
  wifiBridgeWarn: $('wifi-bridge-warn'),
  btnCloseWifi: $('btn-close-wifi'),
  pairAddr: $('pair-addr'),
  pairCode: $('pair-code'),
  pairConnectAddr: $('pair-connect-addr'),
  quickConnectAddr: $('quick-connect-addr'),
  btnDoPair: $('btn-do-pair'),
  btnDoPairConnect: $('btn-do-pair-connect'),
  btnWifiAuto: $('btn-wifi-auto'),
  btnWifiHome: $('btn-wifi-home'),
  btnWifiSchool: $('btn-wifi-school'),
  chkAutoTcpip: $('chk-auto-tcpip'),
  btnDoConnect: $('btn-do-connect'),
  btnDoTcpip: $('btn-do-tcpip'),
  wifiFeedback: $('wifi-feedback'),

  toastContainer: $('toast-container'),
};

const PRESETS = {
  wifi720: { maxSize: 720, maxFps: 60, bitRate: 3_000_000 },
  ultra120: { maxSize: 1080, maxFps: 120, bitRate: 12_000_000 },
  balanced60: { maxSize: 1080, maxFps: 60, bitRate: 8_000_000 },
  lowlat720: { maxSize: 720, maxFps: 60, bitRate: 5_000_000 },
  sharp1440: { maxSize: 1440, maxFps: 60, bitRate: 10_000_000 },
  sharp1920: { maxSize: 1920, maxFps: 60, bitRate: 12_000_000 },
  nativeMax: { maxSize: 0, maxFps: 60, bitRate: 16_000_000 },
  dexWork: { maxSize: 1920, maxFps: 60, bitRate: 10_000_000, dex: true, macos: false, turnScreenOff: true, audioMode: 'pc', videoCodec: 'h264' },
  macosWork: { maxSize: 1920, maxFps: 60, bitRate: 10_000_000, dex: false, macos: true, turnScreenOff: true, audioMode: 'pc', videoCodec: 'h264' },
  game120: { maxSize: 1080, maxFps: 120, bitRate: 14_000_000, dex: false, macos: false, turnScreenOff: false, audioMode: 'pc', videoCodec: 'h264' },
};

function loadSavedVideoPausePoint() {
  try {
    const raw = localStorage.getItem('lb_video_pause_pt');
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (p && typeof p.x === 'number' && typeof p.y === 'number') {
      return {
        x: Math.max(0.02, Math.min(0.98, p.x)),
        y: Math.max(0.02, Math.min(0.98, p.y)),
      };
    }
  } catch {}
  return null;
}

function normalizeVideoCodec(v) {
  return v === 'h265' || v === 'av1' ? v : 'h264';
}

const state = {
  bridgeOnline: false,
  mode: 'idle', // 'idle' | 'bridge' | 'webusb' | 'demo'
  devices: [],
  selectedSerial: '',
  connected: false,
  connecting: false,
  demoMode: false,
  macosMode: false,
  displayPowerOn: true,
  audioMuted: false,
  streamAudioMode: null,
  coordHudOn: false,
  videoKeysMode: false,
  pickingVideoPausePoint: false,
  videoPausePoint: loadSavedVideoPausePoint(),
  recordingMacro: false,
  lastRecordTs: 0,
  apps: [],
  cmdHistory: [],
  cmdHistoryIdx: -1,
  webUsbDriver: null,
  deferredInstallPrompt: null,
  darkModeOn: null,
  options: {
    maxSize: 1080,
    maxFps: 60,
    bitRate: 8_000_000,
    videoCodec: normalizeVideoCodec(localStorage.getItem('lb_video_codec')),
    newDisplay: '',
    dexRes: localStorage.getItem('lb_dex_res') || '1920x1080/240',
    videoSpaceMode: localStorage.getItem('lb_video_space_mode') || 'auto',
    audio: true,
    audioDup: false,
    audioMode: 'pc', // 'pc' | 'phone' | 'both'
    stayAwake: false,
    turnScreenOff: false,
    rightClickBack: true,
    touchSwipeScroll: localStorage.getItem('lb_touch_swipe') !== 'false',
    invertTouchSwipe: localStorage.getItem('lb_invert_swipe') === 'true',
  },
};

// ==========================================================================
// PWA Service Worker & Install Button
// ==========================================================================

if ('serviceWorker' in navigator && (location.protocol === 'https:' || isLocalHosted())) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredInstallPrompt = e;
  dom.btnInstallPwa.style.display = 'inline-flex';
});

dom.btnInstallPwa.addEventListener('click', async () => {
  if (!state.deferredInstallPrompt) return;
  state.deferredInstallPrompt.prompt();
  const choice = await state.deferredInstallPrompt.userChoice;
  if (choice.outcome === 'accepted') {
    toast('Đã cài LinhBridge thành ứng dụng riêng!', 'ok');
    dom.btnInstallPwa.style.display = 'none';
  }
  state.deferredInstallPrompt = null;
});

// ==========================================================================
// Toast & Console Helpers
// ==========================================================================

function toast(message, type = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  dom.toastContainer.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 180ms ease';
    setTimeout(() => el.remove(), 200);
  }, 3200);
}

let terminalLogCollector = null;

function appendLog(kind, text, meta = '') {
  if (terminalLogCollector && kind !== 'cmd') {
    terminalLogCollector.push(text);
  }
  const entry = document.createElement('div');
  entry.className = 'log-entry';

  if (kind === 'cmd') {
    const span = document.createElement('span');
    span.className = 'log-cmd';
    span.textContent = `$ ${text}`;
    entry.appendChild(span);
    if (meta) {
      const m = document.createElement('span');
      m.className = 'log-meta';
      m.textContent = meta;
      entry.appendChild(m);
    }
  } else {
    const pre = document.createElement('pre');
    pre.className = kind === 'err' ? 'log-err' : kind === 'sys' ? 'log-sys' : 'log-out';
    pre.textContent = text;
    entry.appendChild(pre);
  }

  dom.consoleOutput.appendChild(entry);
  dom.consoleOutput.scrollTop = dom.consoleOutput.scrollHeight;
}

function setConnectionVisual(mode, title = '', desc = '') {
  dom.connDot.className = 'status-dot';
  if (mode === 'live') {
    dom.connDot.classList.add('live');
    dom.screenOverlay.classList.add('hidden');
    dom.btnConnectToggle.textContent = 'Ngắt kết nối';
    dom.btnConnectToggle.classList.add('btn-danger');
    dom.btnConnectToggle.disabled = false;
  } else if (mode === 'demo') {
    dom.connDot.classList.add('demo');
    dom.screenOverlay.classList.add('hidden');
    dom.btnConnectToggle.textContent = 'Thoát Mô phỏng';
    dom.btnConnectToggle.classList.add('btn-danger');
    dom.btnConnectToggle.disabled = false;
  } else if (mode === 'connecting') {
    dom.connDot.classList.add('connecting');
    dom.overlayTitle.textContent = title || 'Đang kết nối thiết bị...';
    dom.overlayDesc.textContent = desc || 'Đang khởi chạy scrcpy-server v5 và thiết lập luồng H.264 phần cứng.';
    dom.screenOverlay.classList.remove('hidden');
    dom.btnConnectToggle.textContent = 'Đang kết nối...';
    dom.btnConnectToggle.classList.remove('btn-danger');
    dom.btnConnectToggle.disabled = true;
  } else {
    dom.overlayTitle.textContent = title || 'Điều khiển Samsung Galaxy S26';
    dom.overlayDesc.textContent =
      desc || 'Chọn USB trực tiếp (không cần cài gì trên Chrome) hoặc Wi-Fi không dây (với Bridge chạy ngầm trên Chromebook).';
    dom.screenOverlay.classList.remove('hidden');
    dom.btnConnectToggle.textContent = 'Kết nối';
    dom.btnConnectToggle.classList.remove('btn-danger');
    dom.btnConnectToggle.disabled = !state.selectedSerial;
    dom.statFps.textContent = '--';
    dom.statLatency.textContent = '--ms';
    dom.statRes.textContent = '---';
    dom.statMbps.textContent = '-- Mbps';
  }
  if (typeof updateFullscreenLayout === 'function') {
    requestAnimationFrame(() => updateFullscreenLayout());
  }
}

function updateOrientation(width, height) {
  if (!width || !height) return;
  dom.phoneBezel.classList.toggle('is-landscape', width > height);
  dom.statRes.textContent = `${width}×${height}`;
  updateFullscreenLayout(width, height);
  syncPipWindowOrientation(width, height);
}

// ==========================================================================
// Scrcpy WebCodecs Client (shared by Bridge WS & Direct WebUSB!)
// ==========================================================================

let autoReconnectTimer = null;
let autoReconnectAttempts = 0;
let userInitiatedStop = false;

function clearAutoReconnect() {
  if (autoReconnectTimer) {
    clearTimeout(autoReconnectTimer);
    autoReconnectTimer = null;
  }
  autoReconnectAttempts = 0;
}

const client = new ScrcpyWebClient(dom.canvas, {
  onStatus(status, reason) {
    if (status === 'connecting') {
      state.connecting = true;
      state.connected = false;
      setConnectionVisual('connecting', 'Đang kết nối luồng hình ảnh...', reason);
    } else if (status === 'connected') {
      clearAutoReconnect();
      state.connecting = false;
      state.connected = true;
      setConnectionVisual('live');
      if (state.streamAudioMode && state.options.audioMode !== state.streamAudioMode) scheduleAudioModeApply(350);
      const label = state.mode === 'webusb' ? 'WebUSB trực tiếp' : `Bridge (${state.selectedSerial})`;
      appendLog('sys', `[scrcpy v5] Đã kết nối qua ${label} (WebCodecs Hardware Decode).`);
      toast(`Đã kết nối (${state.mode === 'webusb' ? 'WebUSB trực tiếp' : 'Wi-Fi Bridge'})!`, 'ok');
      loadAppsList();
      setTimeout(focusPhoneKeyboard, 80);
      if (notifMirrorEnabled) startNotifMirrorPolling();
      if (isMacOsModeActive()) macDesktop?.onEnter();
    } else if (status === 'disconnected') {
      stopNotifMirrorPolling();
      const wasConnected = state.connected;
      const prevMode = state.mode;
      state.connecting = false;
      state.connected = false;
      imgClipReady = false;
      if (state.mode !== 'demo') {
        state.mode = 'idle';
        state.macosMode = false;
        macDesktop?.onExit();
        setConnectionVisual('idle');
      }
      if (wasConnected) {
        appendLog('sys', reason || 'Đã ngắt kết nối luồng.');
      }
      // Auto-reconnect Wi-Fi Bridge stream if dropped unexpectedly (e.g. Wi-Fi hiccup / Chromebook wake)
      if (!userInitiatedStop && prevMode === 'bridge' && state.selectedSerial && autoReconnectAttempts < 4) {
        autoReconnectAttempts += 1;
        const delayMs = autoReconnectAttempts === 1 ? 1500 : 2800;
        appendLog('sys', `[Auto-Reconnect] Mất kết nối Wi-Fi, đang tự nối lại lần ${autoReconnectAttempts}/4 sau ${(delayMs / 1000).toFixed(1)}s...`);
        toast(`Mất kết nối Wi-Fi — tự nối lại (${autoReconnectAttempts}/4)...`, 'ok');
        autoReconnectTimer = setTimeout(() => {
          autoReconnectTimer = null;
          if (!userInitiatedStop && !state.connected && !state.connecting && state.selectedSerial) {
            startBridgeStream(false, true);
          }
        }, delayMs);
      }
    }
  },

  onMeta(meta) {
    if (meta.width && meta.height) updateOrientation(meta.width, meta.height);
    if (meta.displayPowerOn !== undefined) {
      state.displayPowerOn = Boolean(meta.displayPowerOn);
      dom.hwOled.classList.toggle('is-oled-off', !state.displayPowerOn);
    }
  },

  onResize(w, h) {
    updateOrientation(w, h);
  },

  onServerStats(stats) {
    dom.statMbps.textContent = `${stats.mbps.toFixed(1)} Mbps`;
    if (stats.width && stats.height) dom.statRes.textContent = `${stats.width}×${stats.height}`;
    macDesktop?.updateTelemetry?.({
      fps: dom.statFps.textContent !== '--' ? dom.statFps.textContent : null,
      latencyMs: dom.statLatency.textContent !== '--ms' ? parseInt(dom.statLatency.textContent, 10) : null,
      width: stats.width,
      height: stats.height,
    });
  },

  onLocalStats({ localFps, decodeLatencyMs }) {
    dom.statFps.textContent = String(localFps);
    dom.statLatency.textContent = `${decodeLatencyMs}ms`;
    macDesktop?.updateTelemetry?.({
      fps: localFps,
      latencyMs: decodeLatencyMs,
      width: client.width || dom.canvas.width,
      height: client.height || dom.canvas.height,
    });
  },

  onClipboard(text) {
    // Ignore clipboard echo caused by our own IME typing or image URI clipboard injection
    if (text && (text.startsWith('content://media/') || (text === lastImeClipText && Date.now() - lastImeClipAt < 2500))) {
      return;
    }
    dom.clipPhoneBox.value = text;
    if (text) {
      addClipboardHistory(text, 'S26');
      toast('Đã nhận Clipboard từ điện thoại', 'ok');
      const activeWin = getActiveWindow();
      if (activeWin.document.hasFocus() && activeWin.navigator.clipboard?.writeText) {
        activeWin.navigator.clipboard.writeText(text).catch(() => {});
      }
    }
  },

  onDisplayPower(on) {
    state.displayPowerOn = on;
    dom.hwOled.classList.toggle('is-oled-off', !on);
    dom.fsOled?.classList.toggle('is-oled-off', !on);
    pipOledBtnEl?.classList.toggle('is-on', !on);
    macDesktop?.syncState();
  },

  onAudioMeta(msg) {
    if (msg?.disabled && state.options.audio) toast('S26 không cho thu âm thanh lúc này (đang có app khác thu âm / chặn thu). Thử bấm chuyển lại.', 'err');
  },

  onCodecFallback(fallbackCodec, message) {
    state.options.videoCodec = fallbackCodec || 'h264';
    localStorage.setItem('lb_video_codec', state.options.videoCodec);
    if (dom.setCodec) dom.setCodec.value = state.options.videoCodec;
    saveStreamSettings();
    appendLog('sys', `[Codec] ${message}`);
    toast(message, 'err');
    setTimeout(() => reconnectWithNewSettings(), 150);
  },

  onError(message) {
    state.connecting = false;
    state.connected = false;
    if (!state.demoMode) {
      state.mode = 'idle';
      setConnectionVisual('idle', 'Kết nối không thành công', message);
    }
    appendLog('err', `[Lỗi] ${message}`);
    toast(message, 'err');
  },
});

// ==========================================================================
// Mode 1: Direct WebUSB Connection (100% Browser-Only, Zero Install!)
// ==========================================================================

async function connectWebUsbDirect(restartOnly = false) {
  if (!WebUsbScrcpyDriver.isSupported()) {
    toast('Trình duyệt hiện tại không hỗ trợ WebUSB. Hãy mở bằng Chrome / Edge.', 'err');
    return;
  }
  stopDemoMode();
  readSettingsFromForm();
  state.streamAudioMode = state.options.audioMode;
  if (state.options.audio) await client.ensureAudioContext(true);

  try {
    if (restartOnly && state.webUsbDriver && state.webUsbDriver.adb) {
      client.attachWebUsb(state.webUsbDriver, state.options);
      state.mode = 'webusb';
      await state.webUsbDriver.startStream(state.options);
      return;
    }

    await stopStream();
    state.mode = 'webusb';
    state.connecting = true;
    setConnectionVisual('connecting', 'Đang kết nối USB trực tiếp (WebUSB)...', 'Chọn Samsung S26 trong hộp thoại Chrome.');

    const driver = new WebUsbScrcpyDriver({
      onStatus: (s, msg) => client.cb.onStatus?.(s, msg),
      onMeta: (m) => client.applyMeta(m),
      onServerStats: (st) => client.cb.onServerStats?.(st),
      onClipboard: (t) => client.cb.onClipboard?.(t),
      onDisplayPower: (on) => client.cb.onDisplayPower?.(on),
      onAudioMeta: (m) => client.cb.onAudioMeta?.(m),
      onVideoPacket: (flags, pts, payload) => client.handleVideoPacket(flags, pts, payload),
      onAudioPacket: (flags, pts, payload) => client.handleAudioPacket(flags, pts, payload),
      onError: (msg) => client.cb.onError?.(msg),
    });

    state.webUsbDriver = driver;
    client.attachWebUsb(driver, state.options);

    const info = await driver.connect(state.options);
    dom.deviceSelect.innerHTML = `<option value="webusb">${info.name} (WebUSB trực tiếp)</option>`;
    dom.deviceSelect.value = 'webusb';
  } catch (err) {
    if (state.webUsbDriver) {
      await state.webUsbDriver.disconnect().catch(() => {});
      state.webUsbDriver = null;
    }
    client.disconnect();
    state.mode = 'idle';
    state.connected = false;
    state.connecting = false;
    setConnectionVisual('idle', 'Chưa kết nối được USB', err.message);
    appendLog('err', `[WebUSB] ${err.message}`);
    toast(err.message, 'err');
  }
}

dom.btnWebUsb.addEventListener('click', () => connectWebUsbDirect(false));
dom.btnOverlayWebUsb.addEventListener('click', () => connectWebUsbDirect(false));

// ==========================================================================
// Mode 2: Local / Crostini Wi-Fi Bridge Device Discovery
// ==========================================================================

function updateBridgeUiStatus(online) {
  state.bridgeOnline = online;
  if (dom.bridgeStatusTag) {
    dom.bridgeStatusTag.textContent = online ? '● Đang chạy' : '○ Chưa bật';
    dom.bridgeStatusTag.style.color = online ? 'var(--signal-live)' : 'var(--signal-warn)';
  }
  if (dom.wifiBridgeWarn) {
    dom.wifiBridgeWarn.style.display = online ? 'none' : 'block';
  }
}

async function refreshDevices(autoSelectSerial = null) {
  if (state.mode === 'webusb' && state.connected) return;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(apiUrl('/api/devices'), { signal: controller.signal });
    clearTimeout(timer);
    const data = await res.json();
    updateBridgeUiStatus(true);

    if (!data.adbAvailable && data.error) {
      dom.deviceSelect.innerHTML = `<option value="">Chưa cài ADB trên Crostini</option>`;
      dom.btnConnectToggle.disabled = true;
      return;
    }

    state.devices = data.devices || [];
    const prev = autoSelectSerial || state.selectedSerial;

    dom.deviceSelect.innerHTML = '';
    if (state.devices.length === 0) {
      dom.deviceSelect.innerHTML = `<option value="">Chưa thấy máy (Bấm USB hoặc Wi-Fi)</option>`;
      state.selectedSerial = '';
      if (!state.connected && !state.demoMode) dom.btnConnectToggle.disabled = true;
      return;
    }

    for (const dev of state.devices) {
      const opt = document.createElement('option');
      opt.value = dev.serial;
      const transportTag = dev.transport === 'wifi' ? 'Wi-Fi' : 'USB';
      const batTag = dev.batteryLevel !== null ? ` · ${dev.batteryLevel}%` : '';
      const stateTag = dev.state !== 'device' ? ` [${dev.state}]` : '';
      opt.textContent = `${dev.displayName || dev.serial} (${transportTag}${batTag})${stateTag}`;
      dom.deviceSelect.appendChild(opt);
    }

    const match = state.devices.find((d) => d.serial === prev) || state.devices[0];
    state.selectedSerial = match.serial;
    dom.deviceSelect.value = state.selectedSerial;

    if (!state.connected && !state.demoMode) {
      dom.btnConnectToggle.disabled = match.state !== 'device';
    }
  } catch {
    updateBridgeUiStatus(false);
    if (!state.connected && !state.demoMode) {
      dom.deviceSelect.innerHTML = `<option value="">Chế độ Web (Bấm USB trực tiếp)</option>`;
      state.selectedSerial = '';
      dom.btnConnectToggle.disabled = true;
    }
  }
}

function startBridgeStream(forceRestart = false, isAutoRetry = false) {
  if (!state.selectedSerial) {
    toast('Vui lòng ghép nối Wi-Fi hoặc chọn thiết bị trước.', 'err');
    return;
  }
  userInitiatedStop = false;
  if (!isAutoRetry) clearAutoReconnect();
  stopDemoMode();
  if (state.webUsbDriver) {
    state.webUsbDriver.disconnect().catch(() => {});
    state.webUsbDriver = null;
  }
  state.mode = 'bridge';
  readSettingsFromForm();
  state.streamAudioMode = state.options.audioMode;
  if (state.options.audio) client.ensureAudioContext(true);
  client.connect(state.selectedSerial, state.options, forceRestart, getBridgeBase());
}

async function stopStream() {
  userInitiatedStop = true;
  clearAutoReconnect();
  if (state.videoKeysMode) toggleVideoKeysMode(false, true);
  if (state.demoMode) {
    stopDemoMode();
    return;
  }
  if (state.webUsbDriver) {
    clearDeviceIcons();
    const d = state.webUsbDriver;
    state.webUsbDriver = null;
    await d.disconnect().catch(() => {});
  }
  client.disconnect();
  state.mode = 'idle';
  state.connected = false;
  state.connecting = false;
  state.macosMode = false;
  macDesktop?.onExit();
  setConnectionVisual('idle');
  refreshDevices();
}

dom.deviceSelect.addEventListener('change', () => {
  state.selectedSerial = dom.deviceSelect.value;
  if (state.mode === 'bridge' && state.connected) {
    startBridgeStream(false);
  } else {
    const dev = state.devices.find((d) => d.serial === state.selectedSerial);
    dom.btnConnectToggle.disabled = !dev || dev.state !== 'device';
  }
});

dom.btnRefreshDevices.addEventListener('click', () => {
  refreshDevices();
  toast('Đã làm mới danh sách thiết bị', 'ok');
});

dom.btnConnectToggle.addEventListener('click', () => {
  if (state.connected || state.connecting || state.demoMode) {
    stopStream();
  } else {
    startBridgeStream(false);
  }
});

// ==========================================================================
// Pointer, Multi-touch Pinch, Scroll, Coordinate Picker & Macro Recorder
// ==========================================================================

let activePointerDown = false;
let activePointerId = null;
let dragStartPt = null;
let dragStartTime = 0;

function getPhoneCoords(e) {
  const rect = dom.canvas.getBoundingClientRect();
  const wrapRect = dom.canvas.parentElement?.getBoundingClientRect() || rect;
  const w = state.demoMode ? demo.width : (client.width || dom.canvas.width);
  const h = state.demoMode ? demo.height : (client.height || dom.canvas.height);
  if (!rect.width || !rect.height || !w || !h) return null;

  const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
  return {
    x: Math.round(nx * (w - 1)),
    y: Math.round(ny * (h - 1)),
    w,
    h,
    cssX: e.clientX - wrapRect.left,
    cssY: e.clientY - wrapRect.top,
    mirrorCssX: (rect.left - wrapRect.left) + (rect.width - (e.clientX - rect.left)),
    mirrorCssY: (rect.top - wrapRect.top) + (rect.height - (e.clientY - rect.top)),
    rectW: rect.width,
    rectH: rect.height,
  };
}

function showTouchDots(visible, pt, pinch = false) {
  if (!visible || !pt) {
    dom.touchDot1.classList.remove('visible');
    dom.touchDot2.classList.remove('visible');
    return;
  }
  dom.touchDot1.style.left = `${pt.cssX}px`;
  dom.touchDot1.style.top = `${pt.cssY}px`;
  dom.touchDot1.classList.add('visible');

  if (pinch) {
    dom.touchDot2.style.left = `${pt.mirrorCssX}px`;
    dom.touchDot2.style.top = `${pt.mirrorCssY}px`;
    dom.touchDot2.classList.add('visible');
  } else {
    dom.touchDot2.classList.remove('visible');
  }
}

function sendTouch(action, pt, isPinch = false) {
  if (state.demoMode) {
    demo.handleTouch(action, pt);
    return;
  }
  if (!state.connected) return;

  const useDexMouse = Boolean(state.options.newDisplay) && !isPinch && lastPointerType !== 'touch';
  const pressure = action === MOTION_ACTION.UP ? 0.0 : 1.0;
  client.sendBinary(
    encodeTouchEvent({
      action,
      pointerId: useDexMouse ? POINTER_ID_MOUSE : POINTER_ID_FINGER,
      x: pt.x,
      y: pt.y,
      screenWidth: pt.w,
      screenHeight: pt.h,
      pressure,
      actionButton: useDexMouse && (action === MOTION_ACTION.DOWN || action === MOTION_ACTION.UP) ? 1 : 0,
      buttons: useDexMouse ? (action === MOTION_ACTION.UP ? 0 : 1) : 0,
    })
  );

  if (isPinch) {
    const mx = Math.max(0, Math.min(pt.w - 1, pt.w - 1 - pt.x));
    const my = Math.max(0, Math.min(pt.h - 1, pt.h - 1 - pt.y));
    client.sendBinary(
      encodeTouchEvent({
        action,
        pointerId: POINTER_ID_PINCH_2,
        x: mx,
        y: my,
        screenWidth: pt.w,
        screenHeight: pt.h,
        pressure,
      })
    );
  }
}

function recordMacroLine(line) {
  if (!state.recordingMacro) return;
  const now = Date.now();
  const lines = [];
  if (state.lastRecordTs > 0) {
    const gap = Math.min(5000, now - state.lastRecordTs);
    if (gap >= 120) lines.push(`wait ${gap}`);
  }
  state.lastRecordTs = now;
  lines.push(line);

  const cur = dom.macroEditor.value.trim();
  dom.macroEditor.value = cur ? `${cur}\n${lines.join('\n')}` : lines.join('\n');
  dom.macroEditor.scrollTop = dom.macroEditor.scrollHeight;
}

dom.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ==========================================================================
// Video Keys Mode (Alt+V): Seek ←/→, Play/Pause Space, Volume ↑/↓ (X / DeX)
// ==========================================================================

const VIDEO_BROWSER_PKGS = new Set([
  'com.android.chrome',
  'com.sec.android.app.sbrowser',
  'org.mozilla.firefox',
  'com.brave.browser',
  'com.microsoft.emmx',
]);

const KNOWN_VIDEO_PLAYER_PKGS = new Set([
  'com.twitter.android',
  'com.google.android.youtube',
  'com.android.chrome',
  'com.sec.android.app.sbrowser',
  'org.videolan.vlc',
  'tv.twitch.android.app',
  'com.netflix.mediaclient',
  'com.mxtech.videoplayer.ad',
  'com.mxtech.videoplayer.pro',
]);

let videoTouchBusy = false;
let videoActionQueue = Promise.resolve();
let videoQueuedCount = 0;
let lastVideoOverlayWakeAt = 0;
let lastVideoSeekKeyAt = 0;
let videoFlashTimer = null;
let videoBadgeDimTimer = null;
let videoMediaTimer = null;
let videoMediaProbeInFlight = false;
const videoMediaCtx = {
  focusedPkg: '',
  isBrowserFocused: false,
  canUseMediaKey: false,
  checkedAt: 0,
};

function sleepMs(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function isVideoControlKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  return (
    e.code === 'ArrowLeft' ||
    e.code === 'ArrowRight' ||
    e.code === 'ArrowUp' ||
    e.code === 'ArrowDown' ||
    e.code === 'PageDown' ||
    e.code === 'PageUp' ||
    e.code === 'Space'
  );
}

function wakeVideoBadge() {
  if (!dom.videoKeysBadge) return;
  dom.videoKeysBadge.classList.remove('is-dim');
  clearTimeout(videoBadgeDimTimer);
  if (state.videoKeysMode) {
    videoBadgeDimTimer = setTimeout(() => {
      if (state.videoKeysMode) dom.videoKeysBadge?.classList.add('is-dim');
    }, 3000);
  }
}

function showVideoActionFlash(label) {
  wakeVideoBadge();
  if (!dom.videoActionFlash) return;
  dom.videoActionFlash.textContent = label;
  dom.videoActionFlash.classList.add('visible');
  clearTimeout(videoFlashTimer);
  videoFlashTimer = setTimeout(() => {
    dom.videoActionFlash?.classList.remove('visible');
  }, 650);
}

function enqueueVideoAction(fn) {
  if (videoQueuedCount >= 2) return;
  videoQueuedCount += 1;
  videoActionQueue = videoActionQueue
    .then(async () => {
      videoTouchBusy = true;
      try {
        await fn();
      } finally {
        videoQueuedCount = Math.max(0, videoQueuedCount - 1);
        if (videoQueuedCount === 0) videoTouchBusy = false;
      }
    })
    .catch(() => {
      videoQueuedCount = Math.max(0, videoQueuedCount - 1);
      if (videoQueuedCount === 0) videoTouchBusy = false;
    });
}

function syncVideoOverlayHost(macOn) {
  const host = macOn ? dom.appShell : dom.phoneScreenWrap;
  if (!host) return;
  if (dom.videoKeysBadge && dom.videoKeysBadge.parentNode !== host) {
    host.appendChild(dom.videoKeysBadge);
  }
  if (dom.videoActionFlash && dom.videoActionFlash.parentNode !== host) {
    host.appendChild(dom.videoActionFlash);
  }
}

function getTargetVideoSurface() {
  if (state.demoMode) {
    return { inputClient: null, w: demo.width, h: demo.height };
  }
  const inputClient = getTargetInputClient();
  const isMacWin = inputClient !== client;
  const w = inputClient?.width || (isMacWin ? 0 : dom.canvas.width);
  const h = inputClient?.height || (isMacWin ? 0 : dom.canvas.height);
  return { inputClient, w, h };
}

async function injectFingerTap(x, y, holdMs = 28) {
  const { inputClient, w, h } = getTargetVideoSurface();
  if (!w || !h) return;
  if (state.demoMode) {
    demo.handleTouch(MOTION_ACTION.DOWN, { x, y, w, h });
    await sleepMs(holdMs);
    demo.handleTouch(MOTION_ACTION.UP, { x, y, w, h });
    return;
  }
  if (!state.connected || !inputClient) return;
  inputClient.sendBinary(
    encodeTouchEvent({
      action: MOTION_ACTION.DOWN,
      pointerId: POINTER_ID_FINGER,
      x,
      y,
      screenWidth: w,
      screenHeight: h,
      pressure: 1.0,
      actionButton: 0,
      buttons: 0,
    })
  );
  await sleepMs(holdMs);
  if (!state.connected) return;
  inputClient.sendBinary(
    encodeTouchEvent({
      action: MOTION_ACTION.UP,
      pointerId: POINTER_ID_FINGER,
      x,
      y,
      screenWidth: w,
      screenHeight: h,
      pressure: 0.0,
      actionButton: 0,
      buttons: 0,
    })
  );
}

async function injectFingerSwipe(x1, y1, x2, y2, steps = 7, durationMs = 130) {
  const { inputClient, w, h } = getTargetVideoSurface();
  if (!w || !h) return;
  const totalSteps = Math.max(2, steps);
  const stepDelay = Math.max(8, Math.round(durationMs / totalSteps));
  const sendAt = (action, x, y) => {
    const px = Math.round(Math.max(0, Math.min(w - 1, x)));
    const py = Math.round(Math.max(0, Math.min(h - 1, y)));
    if (state.demoMode) {
      demo.handleTouch(action, { x: px, y: py, w, h });
      return;
    }
    if (!state.connected || !inputClient) return;
    inputClient.sendBinary(
      encodeTouchEvent({
        action,
        pointerId: POINTER_ID_FINGER,
        x: px,
        y: py,
        screenWidth: w,
        screenHeight: h,
        pressure: action === MOTION_ACTION.UP ? 0.0 : 1.0,
        actionButton: 0,
        buttons: 0,
      })
    );
  };

  sendAt(MOTION_ACTION.DOWN, x1, y1);
  for (let i = 1; i <= totalSteps; i++) {
    await sleepMs(stepDelay);
    const t = i / totalSteps;
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    sendAt(MOTION_ACTION.MOVE, x1 + (x2 - x1) * ease, y1 + (y2 - y1) * ease);
  }
  await sleepMs(16);
  sendAt(MOTION_ACTION.UP, x2, y2);
}

function triggerVideoStep(dir) {
  const isNext = dir === 'next';
  enqueueVideoAction(async () => {
    const { w, h } = getTargetVideoSurface();
    if (!w || !h) return;
    const cx = Math.round(w * 0.5);
    const y1 = Math.round(h * (isNext ? 0.72 : 0.26));
    const y2 = Math.round(h * (isNext ? 0.24 : 0.74));
    await injectFingerSwipe(cx, y1, cx, y2, 7, 130);
    lastVideoOverlayWakeAt = Date.now();
    await sleepMs(160);
  });
  showVideoActionFlash(isNext ? '⏭ Video tiếp' : '⏮ Video trước');
}

async function injectDoubleTapDirect(x, y) {
  await injectFingerTap(x, y, 28);
  await sleepMs(65); // Strictly between Android DOUBLE_TAP_MIN_TIME (40ms) and TIMEOUT (300ms)
  await injectFingerTap(x, y, 28);
}

async function refreshVideoMediaContext() {
  if (!state.videoKeysMode || !state.connected || videoMediaProbeInFlight) return;
  if (state.mode !== 'webusb' && !state.selectedSerial) return;
  videoMediaProbeInFlight = true;
  try {
    const res = await aiBridge.runShellAny(
      'dumpsys window | grep -E "mCurrentFocus|mFocusedApp" | tail -n 6; echo "---MS---"; dumpsys media_session | grep -E "package=|active=|state=PlaybackState" | head -n 30'
    );
    const stdout = String(res?.stdout || '');
    const [winPart = '', msPart = ''] = stdout.split('---MS---');

    let focusedPkg = isMacOsModeActive() ? (macDesktop?.getFocusedAppPackage?.() || '') : '';
    if (!focusedPkg) {
      const winLines = winPart.split('\n').map((l) => l.trim()).filter(Boolean);
      for (let i = winLines.length - 1; i >= 0; i--) {
        const m = winLines[i].match(/([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)\//);
        if (m && m[1] !== 'com.android.systemui' && m[1] !== 'com.sec.android.app.launcher') {
          focusedPkg = m[1];
          break;
        }
      }
    }

    const sessions = [];
    let cur = null;
    for (const raw of msPart.split('\n')) {
      const line = raw.trim();
      const pkgM = line.match(/package=([^\s,]+)/);
      if (pkgM) {
        if (cur) sessions.push(cur);
        cur = { pkg: pkgM[1], active: false, playing: false };
      }
      if (!cur) continue;
      if (/active=true/i.test(line)) cur.active = true;
      if (/state=(?:PLAYING\(3\)|3\b|PLAYING\b)/i.test(line)) cur.playing = true;
    }
    if (cur) sessions.push(cur);

    const canUseMediaKey = sessions.some((s) => {
      if (!s.active) return false;
      if (focusedPkg && s.pkg === focusedPkg) return true;
      if (s.playing && (KNOWN_VIDEO_PLAYER_PKGS.has(s.pkg) || s.pkg.startsWith('com.mxtech.') || s.pkg.startsWith('tv.twitch.'))) {
        return true;
      }
      return false;
    });

    videoMediaCtx.focusedPkg = focusedPkg;
    videoMediaCtx.isBrowserFocused = VIDEO_BROWSER_PKGS.has(focusedPkg);
    videoMediaCtx.canUseMediaKey = canUseMediaKey;
    videoMediaCtx.checkedAt = Date.now();
  } catch {
    // Ignore probe errors cleanly
  } finally {
    videoMediaProbeInFlight = false;
  }
}

function triggerVideoSeek(dir) {
  const mode = state.options.videoSpaceMode || 'auto';
  if (mode === 'key-space' || (mode === 'auto' && videoMediaCtx.isBrowserFocused)) {
    const code = dir === 'left' ? 'ArrowLeft' : 'ArrowRight';
    const kc = dir === 'left' ? 21 : 22;
    if (state.demoMode) demo.handleKey(code);
    else if (state.connected) {
      sendKeycode(KEY_ACTION.DOWN, kc, 0);
      sendKeycode(KEY_ACTION.UP, kc, 0);
    }
    showVideoActionFlash(dir === 'left' ? '⏪ Tua lùi' : '⏩ Tua tới');
    return;
  }

  enqueueVideoAction(async () => {
    const { w, h } = getTargetVideoSurface();
    if (!w || !h) return;
    const tx = Math.round(w * (dir === 'left' ? 0.26 : 0.74));
    const ty = Math.round(h * 0.48);
    await injectDoubleTapDirect(tx, ty);
    lastVideoOverlayWakeAt = Date.now();
    await sleepMs(110);
  });
  showVideoActionFlash(dir === 'left' ? '⏪ Tua lùi' : '⏩ Tua tới');
}

function triggerVideoPlayPause() {
  let eff = state.options.videoSpaceMode || 'auto';
  if (eff === 'auto') {
    if (videoMediaCtx.canUseMediaKey) eff = 'media-key';
    else if (videoMediaCtx.isBrowserFocused) eff = 'key-space';
    else eff = 'tap-center';
  } else if (eff === 'custom' && !state.videoPausePoint) {
    eff = 'tap-center';
  }

  if (eff === 'media-key') {
    if (state.demoMode) demo.handleKey('Space');
    else if (state.connected) {
      sendKeycode(KEY_ACTION.DOWN, 85, 0);
      sendKeycode(KEY_ACTION.UP, 85, 0);
    }
    showVideoActionFlash('⏯ Dừng / Phát');
    return;
  }

  if (eff === 'key-space') {
    if (state.demoMode) demo.handleKey('Space');
    else if (state.connected) {
      sendKeycode(KEY_ACTION.DOWN, 62, 0);
      sendKeycode(KEY_ACTION.UP, 62, 0);
    }
    showVideoActionFlash('⏯ Dừng / Phát');
    return;
  }

  if (eff === 'custom') {
    const pinned = state.videoPausePoint;
    enqueueVideoAction(async () => {
      const { w, h } = getTargetVideoSurface();
      if (!w || !h) return;
      if (Date.now() - lastVideoOverlayWakeAt > 2800) {
        await injectFingerTap(Math.round(w * 0.50), Math.round(h * 0.48), 28);
        await sleepMs(220);
      }
      const px = Math.round(pinned.x * Math.max(1, w - 1));
      const py = Math.round(pinned.y * Math.max(1, h - 1));
      await injectFingerTap(px, py, 28);
      lastVideoOverlayWakeAt = Date.now();
      await sleepMs(90);
    });
    showVideoActionFlash('⏯ Dừng / Phát');
    return;
  }

  if (eff === 'wake-center') {
    enqueueVideoAction(async () => {
      const { w, h } = getTargetVideoSurface();
      if (!w || !h) return;
      const cx = Math.round(w * 0.50);
      const cy = Math.round(h * 0.48);
      const needWake = Date.now() - lastVideoOverlayWakeAt > 2800;
      await injectFingerTap(cx, cy, 28);
      if (needWake) {
        await sleepMs(380); // >300ms so X never treats this as double-tap Like
        await injectFingerTap(cx, cy, 28);
      }
      lastVideoOverlayWakeAt = Date.now();
      await sleepMs(90);
    });
    showVideoActionFlash('⏯ Dừng / Phát');
    return;
  }

  // 'tap-center' default fallback
  enqueueVideoAction(async () => {
    const { w, h } = getTargetVideoSurface();
    if (!w || !h) return;
    await injectFingerTap(Math.round(w * 0.50), Math.round(h * 0.48), 28);
    lastVideoOverlayWakeAt = Date.now();
    await sleepMs(90);
  });
  showVideoActionFlash('⏯ Dừng / Phát');
}

function handleVideoControlKeyDown(e) {
  e.preventDefault();
  e.stopPropagation();
  isComposingIme = false;
  resetImeBuffer();

  if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    const now = performance.now();
    if (e.repeat && now - lastVideoSeekKeyAt < 320) return;
    lastVideoSeekKeyAt = now;
    triggerVideoSeek(e.code === 'ArrowLeft' ? 'left' : 'right');
    return;
  }
  if (e.code === 'Space') {
    if (!e.repeat) triggerVideoPlayPause();
    return;
  }
  if (e.code === 'ArrowUp' && e.shiftKey) {
    if (state.demoMode) demo.handleHardware('VOLUME_UP');
    else if (state.connected) {
      sendKeycode(KEY_ACTION.DOWN, 24, 0);
      sendKeycode(KEY_ACTION.UP, 24, 0);
    }
    showVideoActionFlash('🔊 Âm lượng +');
    return;
  }
  if (e.code === 'ArrowDown' && e.shiftKey) {
    if (state.demoMode) demo.handleHardware('VOLUME_DOWN');
    else if (state.connected) {
      sendKeycode(KEY_ACTION.DOWN, 25, 0);
      sendKeycode(KEY_ACTION.UP, 25, 0);
    }
    showVideoActionFlash('🔉 Âm lượng -');
    return;
  }
  if (e.code === 'ArrowDown' || e.code === 'PageDown') {
    if (!e.repeat) triggerVideoStep('next');
    return;
  }
  if (e.code === 'ArrowUp' || e.code === 'PageUp') {
    if (!e.repeat) triggerVideoStep('prev');
  }
}

function stopPickingVideoPausePoint() {
  state.pickingVideoPausePoint = false;
  dom.canvas?.classList.remove('is-picking-pause');
}

function startPickingVideoPausePoint() {
  if (!state.connected && !state.demoMode) {
    toast('Hãy kết nối điện thoại trước rồi mới ghim vị trí nút Tạm dừng.', 'err');
    return;
  }
  state.pickingVideoPausePoint = true;
  dom.canvas?.classList.add('is-picking-pause');
  toast('Hãy bấm chuột 1 lần vào đúng nút Tạm dừng (⏸ / ▶) trên video X để ghim cho phím Space (Esc để hủy).', 'ok');
}

function savePickedVideoPausePoint(pt) {
  const nx = Math.max(0.02, Math.min(0.98, pt.x / Math.max(1, pt.w - 1)));
  const ny = Math.max(0.02, Math.min(0.98, pt.y / Math.max(1, pt.h - 1)));
  state.videoPausePoint = { x: Number(nx.toFixed(4)), y: Number(ny.toFixed(4)) };
  try {
    localStorage.setItem('lb_video_pause_pt', JSON.stringify(state.videoPausePoint));
    localStorage.setItem('lb_video_space_mode', 'custom');
  } catch {}
  state.options.videoSpaceMode = 'custom';
  if (dom.setVideoSpaceMode) dom.setVideoSpaceMode.value = 'custom';
  saveStreamSettings();
  stopPickingVideoPausePoint();
  if (!state.videoKeysMode) toggleVideoKeysMode(true, true);
  toast(`Đã ghim nút Dừng (${Math.round(nx * 100)}%, ${Math.round(ny * 100)}%) cho phím Space!`, 'ok');
}

function toggleVideoKeysMode(forceState, silent = false) {
  const next = typeof forceState === 'boolean' ? forceState : !state.videoKeysMode;
  state.videoKeysMode = next;
  syncVideoOverlayHost(isMacOsModeActive());
  dom.hwVideoKeys?.classList.toggle('is-active', next);
  dom.fsVideoKeys?.classList.toggle('is-accent', next);
  dom.videoKeysBadge?.classList.toggle('visible', next);

  clearInterval(videoMediaTimer);
  videoMediaTimer = null;
  clearTimeout(videoBadgeDimTimer);

  if (next) {
    isComposingIme = false;
    resetImeBuffer();
    wakeVideoBadge();
    refreshVideoMediaContext();
    videoMediaTimer = setInterval(refreshVideoMediaContext, 8000);
    setTimeout(focusPhoneKeyboard, 20);
    if (!silent) {
      toast('Đã bật Phím Video: ←/→ Tua · ↑/↓ Chuyển video · Space Dừng (Shift+↑/↓ Âm lượng · Alt+V tắt)', 'ok');
    }
  } else {
    dom.videoKeysBadge?.classList.remove('is-dim');
    if (state.pickingVideoPausePoint) stopPickingVideoPausePoint();
    if (!silent) {
      toast('Đã tắt Phím Video (trở về gõ phím bình thường)', 'ok');
    }
  }
}

const activeTouchPointers = new Map();

function sendNativeTouch(action, pointerId, pt) {
  if (state.demoMode) {
    demo.handleTouch(action, pt);
    return;
  }
  if (!state.connected) return;
  const pressure = action === MOTION_ACTION.UP ? 0.0 : 1.0;
  client.sendBinary(
    encodeTouchEvent({
      action,
      pointerId: 100n + BigInt(pointerId),
      x: pt.x,
      y: pt.y,
      screenWidth: pt.w,
      screenHeight: pt.h,
      pressure,
    })
  );
}

dom.canvas.addEventListener('pointerdown', (e) => {
  if (!state.connected && !state.demoMode) return;
  e.preventDefault();

  if (state.connected && !state.audioMuted) {
    client.ensureAudioContext();
  }
  lastPointerType = e.pointerType || 'mouse';

  // Native multi-touch passthrough on Chromebook touchscreen (enables real 2-finger pinch-to-zoom!)
  if (e.pointerType === 'touch') {
    dom.imeProxy.readOnly = true;
    if (getActiveDocument().activeElement === dom.imeProxy) dom.imeProxy.blur();

    const pt = getPhoneCoords(e);
    if (!pt) return;
    if (state.pickingVideoPausePoint) {
      savePickedVideoPausePoint(pt);
      return;
    }
    lastVideoOverlayWakeAt = Date.now();
    try { dom.canvas.setPointerCapture(e.pointerId); } catch {}
    activeTouchPointers.set(e.pointerId, { pt, startPt: pt, startTime: Date.now() });
    sendNativeTouch(MOTION_ACTION.DOWN, e.pointerId, pt);
    if (activeTouchPointers.size === 1) showTouchDots(true, pt, false);
    else showTouchDots(false, null);
    return;
  }

  positionImeProxyAt(e.clientX, e.clientY, e.view);
  dom.imeProxy.readOnly = false;
  resetImeBuffer();
  dom.imeProxy.focus({ preventScroll: true });

  if (e.button === 1) return triggerHardwareKey('HOME');
  if (e.button === 2) {
    // In DeX mode (or when rightClickBack is OFF), send a real Android right-click!
    if (state.options.newDisplay || !state.options.rightClickBack) {
      const rpt = getPhoneCoords(e);
      if (rpt && state.connected) {
        client.sendBinary(encodeTouchEvent({
          action: MOTION_ACTION.DOWN,
          pointerId: POINTER_ID_MOUSE,
          x: rpt.x,
          y: rpt.y,
          screenWidth: rpt.w,
          screenHeight: rpt.h,
          pressure: 1.0,
          actionButton: 2,
          buttons: 2,
        }));
        setTimeout(() => {
          if (!state.connected) return;
          client.sendBinary(encodeTouchEvent({
            action: MOTION_ACTION.UP,
            pointerId: POINTER_ID_MOUSE,
            x: rpt.x,
            y: rpt.y,
            screenWidth: rpt.w,
            screenHeight: rpt.h,
            pressure: 0.0,
            actionButton: 2,
            buttons: 0,
          }));
        }, 25);
      }
      return;
    }
    return triggerHardwareKey('BACK');
  }
  if (e.button !== 0) return;

  const pt = getPhoneCoords(e);
  if (!pt) return;

  if (state.pickingVideoPausePoint) {
    savePickedVideoPausePoint(pt);
    return;
  }
  lastVideoOverlayWakeAt = Date.now();

  if (state.coordHudOn && e.shiftKey) {
    dom.consoleInput.value = `tap ${pt.x} ${pt.y}`;
    dom.consoleInput.focus();
    toast(`Đã chép tọa độ: tap ${pt.x} ${pt.y}`, 'ok');
    return;
  }

  try { dom.canvas.setPointerCapture(e.pointerId); } catch {}
  activePointerDown = true;
  activePointerId = e.pointerId;
  dragStartPt = pt;
  dragStartTime = Date.now();

  showTouchDots(true, pt, e.ctrlKey);
  sendTouch(MOTION_ACTION.DOWN, pt, e.ctrlKey);
});

let lastHoverSentAt = 0;
let lastDragMoveSentAt = 0;

dom.canvas.addEventListener('pointermove', (e) => {
  const pt = getPhoneCoords(e);
  if (pt && state.coordHudOn) {
    dom.coordHud.textContent = `x: ${pt.x}, y: ${pt.y}`;
  }

  if (e.pointerType === 'touch') {
    const entry = activeTouchPointers.get(e.pointerId);
    if (!entry || !pt) return;
    entry.pt = pt;
    sendNativeTouch(MOTION_ACTION.MOVE, e.pointerId, pt);
    if (activeTouchPointers.size === 1) showTouchDots(true, pt, false);
    return;
  }

  if (!activePointerDown) {
    // In DeX mode, forward real mouse HOVER_MOVE so window borders, tooltips & title bars react like HDMI DeX
    if (pt && state.connected && state.options.newDisplay && e.pointerType === 'mouse' && !videoTouchBusy) {
      const now = performance.now();
      if (now - lastHoverSentAt >= 33) {
        lastHoverSentAt = now;
        client.sendBinary(
          encodeTouchEvent({
            action: MOTION_ACTION.HOVER_MOVE,
            pointerId: POINTER_ID_MOUSE,
            x: pt.x,
            y: pt.y,
            screenWidth: pt.w,
            screenHeight: pt.h,
            pressure: 0.0,
            actionButton: 0,
            buttons: 0,
          })
        );
      }
    }
    return;
  }
  if (!pt) return;
  if (activePointerId !== null && e.pointerId !== activePointerId) return;
  const now = performance.now();
  if (now - lastDragMoveSentAt < 14) return;
  lastDragMoveSentAt = now;
  showTouchDots(true, pt, e.ctrlKey);
  sendTouch(MOTION_ACTION.MOVE, pt, e.ctrlKey);
});

function finishPointer(e) {
  if (e.pointerType === 'touch') {
    const entry = activeTouchPointers.get(e.pointerId);
    if (!entry) return;
    activeTouchPointers.delete(e.pointerId);
    const pt = getPhoneCoords(e) || entry.pt;
    if (pt) sendNativeTouch(MOTION_ACTION.UP, e.pointerId, pt);
    if (activeTouchPointers.size === 0) showTouchDots(false, null);
    return;
  }

  if (!activePointerDown) return;
  if (activePointerId !== null && e.pointerId !== activePointerId) return;
  activePointerDown = false;
  activePointerId = null;
  const pt = getPhoneCoords(e) || dragStartPt;
  showTouchDots(false, null);
  if (pt) {
    sendTouch(MOTION_ACTION.UP, pt, e.ctrlKey);
    if (state.recordingMacro && dragStartPt) {
      const dist = Math.hypot(pt.x - dragStartPt.x, pt.y - dragStartPt.y);
      const px = (pt.x / Math.max(1, pt.w - 1)).toFixed(4);
      const py = (pt.y / Math.max(1, pt.h - 1)).toFixed(4);
      if (dist < 18) {
        recordMacroLine(`tap_pct ${px} ${py}`);
      } else {
        const sx = (dragStartPt.x / Math.max(1, dragStartPt.w - 1)).toFixed(4);
        const sy = (dragStartPt.y / Math.max(1, dragStartPt.h - 1)).toFixed(4);
        const dur = Math.max(80, Math.min(2000, Date.now() - dragStartTime));
        recordMacroLine(`swipe_pct ${sx} ${sy} ${px} ${py} ${dur}`);
      }
    }
  }
  dragStartPt = null;
}

dom.canvas.addEventListener('pointerup', finishPointer);
dom.canvas.addEventListener('pointercancel', finishPointer);

// ==========================================================================
// 2-Finger Trackpad Touch-Swipe (opens App Drawer, switches pages, scrolls)
// ==========================================================================

const POINTER_ID_WHEEL_SWIPE = -3n;

const wheelSwipe = {
  active: false,
  startX: 0,
  startY: 0,
  curX: 0,
  curY: 0,
  screenW: 0,
  screenH: 0,
  rectW: 0,
  rectH: 0,
  peakSpeed: 0,
  lastAbsDelta: 0,
  lastDirY: 0,
  lastMoveSentAt: 0,
  endTimer: null,
  cooldownUntil: 0,
};

const nativeWheelBuf = {
  dx: 0,
  dy: 0,
  pt: null,
  timer: null,
};

function flushNativeWheel() {
  nativeWheelBuf.timer = null;
  const { dx, dy, pt } = nativeWheelBuf;
  nativeWheelBuf.dx = 0;
  nativeWheelBuf.dy = 0;
  nativeWheelBuf.pt = null;
  if (!pt || !state.connected) return;
  const clamp3 = (v) => Math.max(-3, Math.min(3, v));
  const hScroll = clamp3(-dx);
  const vScroll = clamp3(-dy);
  if (Math.abs(hScroll) < 0.01 && Math.abs(vScroll) < 0.01) return;
  client.sendBinary(
    encodeScrollEvent({
      x: pt.x,
      y: pt.y,
      screenWidth: pt.w,
      screenHeight: pt.h,
      hScroll,
      vScroll,
      buttons: 0,
    })
  );
}

function sendWheelTouch(action, x, y, w, h) {
  client.sendBinary(
    encodeTouchEvent({
      action,
      pointerId: POINTER_ID_WHEEL_SWIPE,
      x,
      y,
      screenWidth: w,
      screenHeight: h,
      pressure: action === MOTION_ACTION.UP ? 0.0 : 1.0,
    })
  );
}

function finishWheelSwipe(fromMomentumSnap = false) {
  if (wheelSwipe.endTimer) {
    clearTimeout(wheelSwipe.endTimer);
    wheelSwipe.endTimer = null;
  }
  if (!wheelSwipe.active) return;
  wheelSwipe.active = false;
  showTouchDots(false, null);

  if (state.connected) {
    sendWheelTouch(
      MOTION_ACTION.UP,
      wheelSwipe.curX,
      wheelSwipe.curY,
      wheelSwipe.screenW,
      wheelSwipe.screenH
    );
  }
  if (fromMomentumSnap) {
    // Swallow ChromeOS trackpad deceleration tail so it does not trigger a second swipe
    wheelSwipe.cooldownUntil = performance.now() + 360;
  }
}

dom.canvas.addEventListener(
  'wheel',
  (e) => {
    if (!state.connected && !state.demoMode) return;
    e.preventDefault();
    const pt = getPhoneCoords(e);
    if (!pt) return;

    if (state.demoMode) {
      const scale = e.deltaMode === 1 ? 0.6 : 1 / 110;
      return demo.handleScroll(Math.max(-3, Math.min(3, -e.deltaY * scale)));
    }

    // Use native Android mouse scroll in DeX mode OR when user turns off 2-finger touch-swipe in Settings
    if (!state.options.touchSwipeScroll || state.options.newDisplay) {
      const scale = e.deltaMode === 1 ? 0.6 : 1 / 110;
      nativeWheelBuf.dx += e.deltaX * scale;
      nativeWheelBuf.dy += e.deltaY * scale;
      nativeWheelBuf.pt = pt;
      if (!nativeWheelBuf.timer) {
        nativeWheelBuf.timer = setTimeout(flushNativeWheel, 28);
      }
      return;
    }

    // Ignore browser pinch-zoom wheel events (ctrlKey) so page doesn't zoom
    if (e.ctrlKey) return;

    const unit = e.deltaMode === 1 ? 28 : 1;
    const rawDy = e.deltaY * unit;
    const absDelta = Math.hypot(e.deltaX * unit, rawDy);
    const dirY = rawDy > 0.5 ? 1 : (rawDy < -0.5 ? -1 : 0);

    const now = performance.now();
    if (!wheelSwipe.active && now < wheelSwipe.cooldownUntil) {
      const sameDir = dirY === 0 || wheelSwipe.lastDirY === 0 || dirY === wheelSwipe.lastDirY;
      const isSharpNewFlick = absDelta > wheelSwipe.lastAbsDelta * 1.5 && absDelta > 28;
      if (sameDir && !isSharpNewFlick && absDelta <= Math.max(wheelSwipe.lastAbsDelta * 1.15, 18)) {
        wheelSwipe.lastAbsDelta = absDelta;
        wheelSwipe.cooldownUntil = Math.max(wheelSwipe.cooldownUntil, now + 180);
        return;
      }
    }

    const sign = state.options.invertTouchSwipe ? 1 : -1;
    const gain = Math.max(0.95, (pt.h / Math.max(340, pt.rectH)) * 0.85);
    const dx = sign * e.deltaX * unit * gain;
    const dy = sign * rawDy * gain;

    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    wheelSwipe.lastAbsDelta = absDelta;
    if (dirY !== 0) wheelSwipe.lastDirY = dirY;

    if (!wheelSwipe.active) {
      // Pad starting touch slightly inward from screen edges so swipe has ample travel
      const sx = Math.round(Math.max(pt.w * 0.16, Math.min(pt.w * 0.84, pt.x)));
      const sy = Math.round(Math.max(pt.h * 0.18, Math.min(pt.h * 0.82, pt.y)));
      wheelSwipe.active = true;
      wheelSwipe.startX = sx;
      wheelSwipe.startY = sy;
      wheelSwipe.curX = sx;
      wheelSwipe.curY = sy;
      wheelSwipe.screenW = pt.w;
      wheelSwipe.screenH = pt.h;
      wheelSwipe.rectW = pt.rectW;
      wheelSwipe.rectH = pt.rectH;
      wheelSwipe.peakSpeed = 0;
      wheelSwipe.lastMoveSentAt = now;

      sendWheelTouch(MOTION_ACTION.DOWN, sx, sy, pt.w, pt.h);
    }

    const nextX = Math.round(Math.max(12, Math.min(wheelSwipe.screenW - 12, wheelSwipe.curX + dx)));
    const nextY = Math.round(Math.max(12, Math.min(wheelSwipe.screenH - 12, wheelSwipe.curY + dy)));
    wheelSwipe.curX = nextX;
    wheelSwipe.curY = nextY;

    if (now - wheelSwipe.lastMoveSentAt >= 16) {
      wheelSwipe.lastMoveSentAt = now;
      sendWheelTouch(MOTION_ACTION.MOVE, nextX, nextY, wheelSwipe.screenW, wheelSwipe.screenH);
    }

    // Visual dot feedback matching current virtual finger position
    showTouchDots(true, {
      cssX: (nextX / Math.max(1, wheelSwipe.screenW)) * wheelSwipe.rectW,
      cssY: (nextY / Math.max(1, wheelSwipe.screenH)) * wheelSwipe.rectH,
      rectW: wheelSwipe.rectW,
      rectH: wheelSwipe.rectH,
    });

    const speed = Math.hypot(dx, dy);
    wheelSwipe.peakSpeed = Math.max(wheelSwipe.peakSpeed, speed);
    const traveled = Math.hypot(nextX - wheelSwipe.startX, nextY - wheelSwipe.startY);
    const hitEdge =
      nextX <= 16 || nextX >= wheelSwipe.screenW - 16 || nextY <= 16 || nextY >= wheelSwipe.screenH - 16;

    // Release crisply at high velocity when user finishes a flick (triggers One UI App Drawer / page snap!)
    const flingDistance = Math.min(wheelSwipe.screenW, wheelSwipe.screenH) * 0.44;
    if ((traveled >= flingDistance && speed < wheelSwipe.peakSpeed * 0.38) || (traveled >= 120 && hitEdge)) {
      finishWheelSwipe(true);
      return;
    }

    if (wheelSwipe.endTimer) clearTimeout(wheelSwipe.endTimer);
    wheelSwipe.endTimer = setTimeout(() => finishWheelSwipe(false), 85);
  },
  { passive: false }
);

// ==========================================================================
// Always-Ready Keyboard & ChromeOS Vietnamese Telex/VNI IME Input
// ==========================================================================

let isComposingIme = false;
let lastImeValue = '';
let lastImeClipText = '';
let lastImeClipAt = 0;
let suppressImeUntil = 0;

let pipWin = null;
let pipPlaceholderEl = null;
let pipResizeObserver = null;
let pipHudEl = null;
let pipHudTimer = null;
const PIP_FIT_STORAGE_KEY = 'linhbridge_pip_fit';
let pipRotateBtnEl = null;
let pipOledBtnEl = null;
let pipNotifBtnEl = null;
let pipLastVideoLandscape = null;
let pendingPipOrientationResize = null;

const NOTIF_MIRROR_KEY = 'lb_notif_mirror';
const IGNORED_NOTIF_PKGS = new Set([
  'android',
  'com.android.systemui',
  'com.sec.android.daemonapp',
  'com.samsung.android.incallui',
  'com.android.providers.downloads',
]);
let notifMirrorEnabled = localStorage.getItem(NOTIF_MIRROR_KEY) === 'true';
let notifPollTimer = null;
let notifPollInFlight = false;
let notifSeeded = false;
const seenNotifSignatures = new Set();

function syncPipActionButtons() {
  pipOledBtnEl?.classList.toggle('is-on', state.displayPowerOn === false);
  pipNotifBtnEl?.classList.toggle('is-on', Boolean(notifMirrorEnabled));
}

async function pollPhoneNotifications() {
  if (!notifMirrorEnabled || !state.connected || state.demoMode || notifPollInFlight) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  notifPollInFlight = true;
  try {
    const cmd = [
      "dumpsys notification --noredact | awk '",
      "/NotificationRecord\\(/ {",
      '  if (pkg != "" && (title != "" || text != "")) print key "\\t" pkg "\\t" title "\\t" text;',
      '  pkg=""; key=""; title=""; text="";',
      '  if (match($0, /pkg=[^ )]+/)) pkg = substr($0, RSTART+4, RLENGTH-4);',
      '  if (match($0, /key=[^ ):]+/)) key = substr($0, RSTART+4, RLENGTH-4);',
      '}',
      '/android\\.title=/ {',
      '  s = $0;',
      '  if (sub(/^.*android\\.title=[A-Za-z0-9_.$]* *\\(/, "", s)) {',
      '    sub(/\\)[[:space:]]*$/, "", s);',
      '    gsub(/[\\t\\r\\n]+/, " ", s);',
      '    if (title == "" && s != "" && s != "null") title = s;',
      '  }',
      '}',
      '/android\\.text=/ {',
      '  s = $0;',
      '  if (sub(/^.*android\\.text=[A-Za-z0-9_.$]* *\\(/, "", s)) {',
      '    sub(/\\)[[:space:]]*$/, "", s);',
      '    gsub(/[\\t\\r\\n]+/, " ", s);',
      '    if (text == "" && s != "" && s != "null") text = s;',
      '  }',
      '}',
      'END { if (pkg != "" && (title != "" || text != "")) print key "\\t" pkg "\\t" title "\\t" text; }',
      "' | head -n 40",
    ].join('\n');
    const res = await aiBridge.runShellAny(cmd);
    const lines = String(res?.stdout || '').split(/\r?\n/).filter(Boolean);
    const currentEntries = [];
    for (const line of lines) {
      const [key = '', pkg = '', title = '', text = ''] = line.split('\t');
      if (!pkg || IGNORED_NOTIF_PKGS.has(pkg)) continue;
      if (!title && !text) continue;
      const sig = `${key}|${title}|${text}`;
      currentEntries.push({ key, pkg, title, text, sig });
    }
    if (!notifSeeded) {
      for (const item of currentEntries) seenNotifSignatures.add(item.sig);
      notifSeeded = true;
      return;
    }
    for (const item of currentEntries) {
      if (seenNotifSignatures.has(item.sig)) continue;
      seenNotifSignatures.add(item.sig);
      while (seenNotifSignatures.size > 300) {
        const oldest = seenNotifSignatures.values().next().value;
        seenNotifSignatures.delete(oldest);
      }
      const appObj = (state.apps || []).find((a) => a.package === item.pkg);
      const appLabel = appObj?.label || item.pkg;
      const n = new Notification(item.title || appLabel, {
        body: item.text || appLabel,
        icon: deviceIconUrls.get(item.pkg) || './icons/icon-192.png',
        tag: item.key || item.sig,
      });
      n.onclick = () => {
        try {
          if (isPipActive()) pipWin.focus();
          else window.focus();
        } catch {}
        if (state.connected && item.pkg) {
          client.sendJson({ type: 'start_app', package: item.pkg });
        }
        n.close();
      };
    }
  } catch {} finally {
    notifPollInFlight = false;
  }
}

function startNotifMirrorPolling() {
  stopNotifMirrorPolling();
  if (!notifMirrorEnabled || !state.connected || state.demoMode) return;
  pollPhoneNotifications();
  notifPollTimer = setInterval(pollPhoneNotifications, 5000);
}

function stopNotifMirrorPolling() {
  if (notifPollTimer) {
    clearInterval(notifPollTimer);
    notifPollTimer = null;
  }
  notifPollInFlight = false;
  notifSeeded = false;
  seenNotifSignatures.clear();
}

async function toggleNotificationMirror(forceState) {
  const next = typeof forceState === 'boolean' ? forceState : !notifMirrorEnabled;
  if (next) {
    if (typeof Notification === 'undefined') {
      toast('Trình duyệt không hỗ trợ Web Notification.', 'err');
      return;
    }
    let perm = Notification.permission;
    if (perm === 'default') {
      perm = await Notification.requestPermission().catch(() => 'denied');
    }
    if (perm !== 'granted') {
      notifMirrorEnabled = false;
      localStorage.setItem(NOTIF_MIRROR_KEY, 'false');
      syncPipActionButtons();
      toast('Bạn cần cho phép Thông báo trên Chrome để nhận thông báo S26.', 'err');
      return;
    }
  }
  notifMirrorEnabled = next;
  localStorage.setItem(NOTIF_MIRROR_KEY, String(next));
  syncPipActionButtons();
  if (next) {
    if (state.connected && !state.demoMode) startNotifMirrorPolling();
    if (isPipActive()) showPipHud('Đã bật đồng bộ thông báo S26');
    toast('Đã bật đồng bộ thông báo S26 lên Chromebook.', 'ok');
  } else {
    stopNotifMirrorPolling();
    if (isPipActive()) showPipHud('Đã tắt đồng bộ thông báo');
    toast('Đã tắt đồng bộ thông báo S26.', 'ok');
  }
}
let pipRotateCheckSeq = 0;
const pipSavedSizeByOrientation = { portrait: null, landscape: null };

function isPipActive() {
  return Boolean(pipWin && !pipWin.closed);
}

function getActiveWindow() {
  return isPipActive() ? pipWin : window;
}

function getActiveDocument() {
  return isPipActive() ? pipWin.document : document;
}

function getPipFitMode() {
  try {
    return localStorage.getItem(PIP_FIT_STORAGE_KEY) === 'fit' ? 'fit' : 'stretch';
  } catch {
    return 'stretch';
  }
}

function showPipHud(text) {
  if (!isPipActive() || !pipHudEl) return;
  pipHudEl.textContent = text;
  pipHudEl.classList.add('is-visible');
  clearTimeout(pipHudTimer);
  pipHudTimer = setTimeout(() => {
    pipHudEl?.classList.remove('is-visible');
  }, 1300);
}

function togglePipFitMode() {
  if (!isPipActive()) return;
  const next = getPipFitMode() === 'stretch' ? 'fit' : 'stretch';
  try {
    localStorage.setItem(PIP_FIT_STORAGE_KEY, next);
  } catch {}
  updateFullscreenLayout();
  showPipHud(next === 'stretch' ? 'Giãn đầy khung' : 'Khóa tỉ lệ gốc');
}

function resizePipToInnerSize(targetInnerW, targetInnerH) {
  if (!isPipActive()) return false;
  const curInnerW = Math.max(120, pipWin.innerWidth || 300);
  const curInnerH = Math.max(120, pipWin.innerHeight || 600);
  const frameW = Math.max(0, Math.min(80, (pipWin.outerWidth || curInnerW) - curInnerW));
  const frameH = Math.max(0, Math.min(120, (pipWin.outerHeight || curInnerH) - curInnerH));
  const availW = Math.max(320, (screen.availWidth || 1366) - 20);
  const availH = Math.max(320, (screen.availHeight || 768) - 20);
  const nextOuterW = Math.max(180, Math.min(availW, Math.round(targetInnerW + frameW)));
  const nextOuterH = Math.max(240, Math.min(availH, Math.round(targetInnerH + frameH)));
  try {
    pipWin.resizeTo(nextOuterW, nextOuterH);
  } catch {
    return false;
  }
  pipWin.requestAnimationFrame(() => updateFullscreenLayout());
  setTimeout(() => {
    if (isPipActive()) updateFullscreenLayout();
  }, 60);
  return true;
}

function resizePipByFactor(factor) {
  if (!isPipActive()) return;
  const shellEl = pipWin.document?.querySelector('.pip-shell');
  const curW = Math.max(120, Math.round(shellEl?.clientWidth || pipWin.innerWidth || 300));
  const curH = Math.max(120, Math.round(shellEl?.clientHeight || pipWin.innerHeight || 600));
  const { w, h } = getCurrentVideoSize();
  const videoAspect = (w && h) ? (w / h) : (curW / curH);
  const frameW = Math.max(0, Math.min(80, (pipWin.outerWidth || curW) - curW));
  const frameH = Math.max(0, Math.min(120, (pipWin.outerHeight || curH) - curH));
  const maxInnerW = Math.max(240, (screen.availWidth || 1366) - 20 - frameW);
  const maxInnerH = Math.max(260, (screen.availHeight || 768) - 20 - frameH);

  let nextW;
  let nextH;
  if (getPipFitMode() === 'fit') {
    nextH = Math.max(240, Math.min(maxInnerH, Math.round(curH * factor)));
    nextW = Math.round(nextH * videoAspect);
    if (nextW > maxInnerW) {
      nextW = maxInnerW;
      nextH = Math.round(nextW / videoAspect);
    }
  } else {
    nextW = Math.max(160, Math.min(maxInnerW, Math.round(curW * factor)));
    nextH = Math.max(220, Math.min(maxInnerH, Math.round(curH * factor)));
    if (factor > 1 && curH >= maxInnerH - 4) {
      nextH = maxInnerH;
      nextW = Math.max(curW, Math.min(Math.min(maxInnerW, Math.round(maxInnerH * videoAspect * 2.0)), Math.round(curW * factor)));
    }
  }

  resizePipToInnerSize(nextW, nextH);
  showPipHud(`${nextW} × ${nextH}`);
  setTimeout(() => {
    if (!isPipActive()) return;
    const s = pipWin.document?.querySelector('.pip-shell');
    const actualW = Math.round(s?.clientWidth || pipWin.innerWidth || nextW);
    const actualH = Math.round(s?.clientHeight || pipWin.innerHeight || nextH);
    if (actualW && actualH) showPipHud(`${actualW} × ${actualH}`);
  }, 70);
}

function hidePipRotateBtn() {
  pipRotateBtnEl?.classList.remove('is-visible');
}

function showPipRotateBtn(targetIsLandscape) {
  if (!isPipActive() || !pipRotateBtnEl) return;
  pipRotateBtnEl.textContent = targetIsLandscape ? '↻ Xoay khung ngang' : '↻ Xoay khung dọc';
  pipRotateBtnEl.classList.add('is-visible');
}

function getTargetPipSizeForOrientation(width, height, isLandscape) {
  const saved = pipSavedSizeByOrientation[isLandscape ? 'landscape' : 'portrait'];
  if (saved && (isLandscape ? saved.width > saved.height : saved.height > saved.width)) {
    return saved;
  }
  return calcPipWindowSize(width, height);
}

function applyPendingPipOrientationResize() {
  if (!isPipActive() || !pendingPipOrientationResize) return false;
  const { width, height, isLandscape } = pendingPipOrientationResize;
  pendingPipOrientationResize = null;
  hidePipRotateBtn();
  const target = getTargetPipSizeForOrientation(width, height, isLandscape);
  resizePipToInnerSize(target.width, target.height);
  showPipHud(isLandscape ? 'Đã xoay khung ngang' : 'Đã xoay khung dọc');
  return true;
}

function syncPipWindowOrientation(width, height, { forceIfMismatched = false } = {}) {
  if (!isPipActive() || !width || !height) return;
  const nextIsLandscape = width > height;
  const shellEl = pipWin.document?.querySelector('.pip-shell');
  const curW = Math.max(120, Math.round(shellEl?.clientWidth || pipWin.innerWidth || 300));
  const curH = Math.max(120, Math.round(shellEl?.clientHeight || pipWin.innerHeight || 600));
  const boxIsLandscape = curW > curH;

  const orientationChanged = pipLastVideoLandscape !== null && pipLastVideoLandscape !== nextIsLandscape;
  if (orientationChanged) {
    if (pipLastVideoLandscape === false && curH > curW) {
      pipSavedSizeByOrientation.portrait = { width: curW, height: curH };
    } else if (pipLastVideoLandscape === true && curW > curH) {
      pipSavedSizeByOrientation.landscape = { width: curW, height: curH };
    }
  }
  pipLastVideoLandscape = nextIsLandscape;

  if (boxIsLandscape === nextIsLandscape) {
    pendingPipOrientationResize = null;
    hidePipRotateBtn();
    return;
  }
  if (!orientationChanged && !forceIfMismatched) return;

  const target = getTargetPipSizeForOrientation(width, height, nextIsLandscape);
  resizePipToInnerSize(target.width, target.height);

  const seq = ++pipRotateCheckSeq;
  setTimeout(() => {
    if (seq !== pipRotateCheckSeq || !isPipActive()) return;
    const s = pipWin.document?.querySelector('.pip-shell');
    const nowW = Math.max(120, Math.round(s?.clientWidth || pipWin.innerWidth || 0));
    const nowH = Math.max(120, Math.round(s?.clientHeight || pipWin.innerHeight || 0));
    if ((nowW > nowH) === nextIsLandscape) {
      pendingPipOrientationResize = null;
      hidePipRotateBtn();
      if (orientationChanged) {
        showPipHud(nextIsLandscape ? 'Đã xoay khung ngang' : 'Đã xoay khung dọc');
      }
    } else {
      pendingPipOrientationResize = { width, height, isLandscape: nextIsLandscape };
      showPipRotateBtn(nextIsLandscape);
    }
  }, 90);
}

function resetPipWindowSize() {
  if (!isPipActive()) return;
  const { w, h } = getCurrentVideoSize();
  pipSavedSizeByOrientation[w > h ? 'landscape' : 'portrait'] = null;
  pendingPipOrientationResize = null;
  hidePipRotateBtn();
  const { width, height } = calcPipWindowSize(w, h);
  resizePipToInnerSize(width, height);
  showPipHud('Cỡ chuẩn (đúng tỉ lệ)');
}

function handlePipShortcutKeyDown(e) {
  if (!isPipActive()) return;
  if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyF' || e.key === 'f' || e.key === 'F')) {
    e.preventDefault();
    e.stopPropagation();
    togglePipFitMode();
    return;
  }
  if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyR' || e.key === 'r' || e.key === 'R')) {
    e.preventDefault();
    e.stopPropagation();
    if (pendingPipOrientationResize) {
      applyPendingPipOrientationResize();
      return;
    }
    if (state.demoMode) demo.rotate();
    else if (state.connected) client.sendJson({ type: 'rotate' });
    showPipHud('Đang xoay màn hình...');
    return;
  }
  if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyO' || e.key === 'o' || e.key === 'O')) {
    e.preventDefault();
    e.stopPropagation();
    togglePhysicalDisplayPower();
    return;
  }
  if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
    if (e.code === 'Equal' || e.code === 'NumpadAdd' || e.key === '=' || e.key === '+') {
      e.preventDefault();
      e.stopPropagation();
      resizePipByFactor(1.12);
      return;
    }
    if (e.code === 'Minus' || e.code === 'NumpadSubtract' || e.key === '-') {
      e.preventDefault();
      e.stopPropagation();
      resizePipByFactor(1 / 1.12);
      return;
    }
    if (e.code === 'Digit0' || e.code === 'Numpad0' || e.key === '0') {
      e.preventDefault();
      e.stopPropagation();
      resetPipWindowSize();
      return;
    }
  }
  if (
    pendingPipOrientationResize &&
    e.key !== 'Escape' &&
    e.key !== 'Shift' &&
    e.key !== 'Control' &&
    e.key !== 'Alt' &&
    e.key !== 'Meta'
  ) {
    applyPendingPipOrientationResize();
  }
}

function isTypingInWebUi(el = getActiveDocument().activeElement) {
  if (!el || el === dom.imeProxy) return false;
  if (el.closest?.('dialog[open]')) return true;
  if (macDesktop?.isOverlayFocused()) return true;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

let lastPointerType = 'mouse';
let lastImeAnchor = null;

function positionImeProxyAt(clientX, clientY, sourceWin = window) {
  if (!dom.imeProxy) return;
  const proxyWin = dom.imeProxy.ownerDocument?.defaultView || window;
  if (sourceWin && sourceWin !== proxyWin) return;
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
  const vw = proxyWin.innerWidth || 1280;
  const vh = proxyWin.innerHeight || 720;
  const isComposingVis = dom.imeProxy.classList.contains('is-cjk-composing');
  const boxW = isComposingVis ? (parseFloat(dom.imeProxy.style.width) || 160) : 160;
  const x = Math.max(12, Math.min(vw - boxW - 12, Math.round(clientX)));
  const y = Math.max(34, Math.min(vh - 44, Math.round(clientY - 12)));
  const movedFar = !lastImeAnchor || Math.hypot(x - lastImeAnchor.x, y - lastImeAnchor.y) > 8;
  lastImeAnchor = { x, y };
  const wasFocused = proxyWin.document.activeElement === dom.imeProxy;
  if (wasFocused && movedFar && !isComposingIme) {
    // Briefly re-anchor focus so ChromeOS IMF refreshes the candidate popup bounds
    dom.imeProxy.blur();
  }
  dom.imeProxy.style.left = `${x}px`;
  dom.imeProxy.style.top = `${y}px`;
  if (wasFocused && movedFar && !isComposingIme) {
    dom.imeProxy.focus({ preventScroll: true });
  }
}

function ensureDefaultImeAnchor() {
  if (lastImeAnchor || !dom.imeProxy) return;
  const rect = dom.canvas?.getBoundingClientRect?.();
  if (rect && rect.width > 40 && rect.height > 40) {
    positionImeProxyAt(rect.left + rect.width * 0.4, rect.top + rect.height * 0.4, window);
  }
}

function setCjkPreeditVisible(visible, text = '') {
  if (!dom.imeProxy) return;
  if (visible && text) {
    const widthPx = Math.min(420, Math.max(96, Math.round(text.length * 18 + 30)));
    dom.imeProxy.style.width = `${widthPx}px`;
    dom.imeProxy.classList.add('is-cjk-composing');
    if (lastImeAnchor) {
      const vw = window.innerWidth || 1280;
      const clampedX = Math.max(12, Math.min(vw - widthPx - 12, lastImeAnchor.x));
      dom.imeProxy.style.left = `${clampedX}px`;
    }
  } else {
    dom.imeProxy.classList.remove('is-cjk-composing');
    dom.imeProxy.style.width = '';
  }
}

function focusPhoneKeyboard() {
  if (lastPointerType === 'touch') return;
  if (!state.connected && !state.demoMode) return;
  if (macDesktop?.isOverlayFocused()) return;
  const activeDoc = getActiveDocument();
  if (activeDoc.querySelector('dialog[open]')) return;
  if (isTypingInWebUi(activeDoc.activeElement)) return;
  dom.imeProxy.readOnly = false;
  ensureDefaultImeAnchor();
  dom.imeProxy.focus({ preventScroll: true });
}

function resetImeBuffer() {
  dom.imeProxy.value = '';
  lastImeValue = '';
  setCjkPreeditVisible(false);
}

const CJK_KANA_RE = /[\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/;
const META_CTRL_COMBINED = 0x3000; // META_CTRL_ON (0x1000) | META_CTRL_LEFT_ON (0x2000)
let textInputQueue = Promise.resolve();
let textInputPending = 0;
const DOUBLE_ENTER_SEND_MS = 550;
let lastEnterTapAt = 0;
let skipEnterKeyupCode = '';
let pendingCtrlVPasteSeq = 0;
let handledPasteSeq = 0;

function enqueueTextInput(fn) {
  textInputPending += 1;
  textInputQueue = textInputQueue
    .then(fn)
    .catch(() => {})
    .finally(() => {
      textInputPending = Math.max(0, textInputPending - 1);
    });
  return textInputQueue;
}

function sendCtrlVKeystrokes() {
  if (!state.connected) return;
  sendKeycode(KEY_ACTION.DOWN, 113, META_CTRL_COMBINED); // KEYCODE_CTRL_LEFT
  sendKeycode(KEY_ACTION.DOWN, 50, META_CTRL_COMBINED);  // KEYCODE_V
  sendKeycode(KEY_ACTION.UP, 50, META_CTRL_COMBINED);    // KEYCODE_V
  sendKeycode(KEY_ACTION.UP, 113, 0);                    // KEYCODE_CTRL_LEFT
}

const DOC_EDITOR_PACKAGES = new Set([
  'com.microsoft.office.word',
  'com.samsung.android.app.notes',
  'com.google.android.apps.docs.editors.docs',
  'com.google.android.apps.docs',
]);

const TAB_SEND_PACKAGES = {
  'com.facebook.orca': 2,
};

let focusedPkgCache = { pkg: '', ts: 0 };
let focusedPkgInflight = null;
let focusedPkgWarmTimer = 0;
const FOCUSED_PKG_CACHE_TTL_MS = 3000;
const IGNORED_FOCUS_PACKAGES = new Set([
  'com.samsung.android.honeyboard',
  'com.google.android.inputmethod.latin',
  'com.android.systemui',
]);

function invalidateFocusedPkgCache() {
  focusedPkgCache = { pkg: '', ts: 0 };
}

function parseFocusedPackage(out) {
  for (const line of String(out || '').split('\n')) {
    const m = line.match(/\s([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)\//);
    if (m && !IGNORED_FOCUS_PACKAGES.has(m[1])) return m[1];
  }
  return '';
}

function refreshFocusedPackage(timeoutMs = 700) {
  if (state.demoMode || !state.connected || state.options.newDisplay) return Promise.resolve('');
  if (focusedPkgInflight) return focusedPkgInflight;
  const run = (async () => {
    try {
      const res = await Promise.race([
        aiBridge.runShellAny("(dumpsys window displays 2>/dev/null || dumpsys window) | grep -E 'mCurrentFocus|mFocusedApp' | grep -v '=null' | head -n 4"),
        new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs)),
      ]);
      const pkg = parseFocusedPackage(res?.stdout);
      if (pkg) focusedPkgCache = { pkg, ts: Date.now() };
      return pkg;
    } catch {
      return '';
    } finally {
      focusedPkgInflight = null;
    }
  })();
  focusedPkgInflight = run;
  return run;
}

function scheduleFocusedPackageWarm(delayMs = 180) {
  clearTimeout(focusedPkgWarmTimer);
  focusedPkgWarmTimer = setTimeout(() => { refreshFocusedPackage(900).catch(() => {}); }, delayMs);
}

async function getFocusedPackageFast() {
  if (state.demoMode || !state.connected || state.options.newDisplay) return '';
  const age = Date.now() - focusedPkgCache.ts;
  if (focusedPkgCache.pkg && age <= FOCUSED_PKG_CACHE_TTL_MS) return focusedPkgCache.pkg;
  const pkg = await refreshFocusedPackage(700);
  if (pkg) return pkg;
  return focusedPkgCache.pkg && Date.now() - focusedPkgCache.ts <= 10000 ? focusedPkgCache.pkg : '';
}

function sendCtrlEnterKeystrokes() {
  if (!state.connected) return;
  sendKeycode(KEY_ACTION.DOWN, 113, META_CTRL_COMBINED); // KEYCODE_CTRL_LEFT
  sendKeycode(KEY_ACTION.DOWN, 66, META_CTRL_COMBINED);  // KEYCODE_ENTER
  sendKeycode(KEY_ACTION.UP, 66, META_CTRL_COMBINED);    // KEYCODE_ENTER
  sendKeycode(KEY_ACTION.UP, 113, 0);                    // KEYCODE_CTRL_LEFT
}

function sendSmartChatSubmit({ deletePrevNewline = false, enterKeycode = 66 } = {}) {
  if (!state.connected) return Promise.resolve();
  return enqueueTextInput(async () => {
    if (!state.connected) return;
    const pkg = await getFocusedPackageFast();
    if (deletePrevNewline && DOC_EDITOR_PACKAGES.has(pkg)) {
      sendKeycode(KEY_ACTION.DOWN, enterKeycode, 0);
      sendKeycode(KEY_ACTION.UP, enterKeycode, 0);
      return;
    }
    if (deletePrevNewline) {
      sendKeycode(KEY_ACTION.DOWN, 67, 0);
      sendKeycode(KEY_ACTION.UP, 67, 0);
      await sleepMs(65);
      if (!state.connected) return;
    }
    const tabCount = TAB_SEND_PACKAGES[pkg] || 0;
    if (tabCount > 0) {
      for (let i = 0; i < tabCount; i++) {
        sendKeycode(KEY_ACTION.DOWN, 61, 0);
        sendKeycode(KEY_ACTION.UP, 61, 0);
        await sleepMs(65);
        if (!state.connected) return;
      }
      sendKeycode(KEY_ACTION.DOWN, 66, 0);
      sendKeycode(KEY_ACTION.UP, 66, 0);
      return;
    }
    sendCtrlEnterKeystrokes();
  });
}

const IMGCLIP_VERSION = '1';
let imgClipDexB64Cache = null;
let imgClipReady = false;

async function ensureImgClipDexOnPhone() {
  if (!state.connected) return false;
  if (imgClipReady) return true;
  try {
    const check = await aiBridge.runShellAny(
      `[ -r /data/local/tmp/imgclip.dex ] && [ "$(cat /data/local/tmp/imgclip.ver 2>/dev/null)" = "${IMGCLIP_VERSION}" ] && echo OK || echo NEED`
    );
    if (check?.stdout && check.stdout.includes('OK')) {
      imgClipReady = true;
      return true;
    }
    if (!imgClipDexB64Cache) {
      const res = await fetch('./bin/imgclip.dex');
      if (!res.ok) return false;
      const buf = new Uint8Array(await res.arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
      imgClipDexB64Cache = btoa(bin);
    }
    const pushCmd =
      `rm -f /data/local/tmp/imgclip.dex && ` +
      `printf '%s' '${imgClipDexB64Cache}' | base64 -d > /data/local/tmp/imgclip.dex && ` +
      `chmod 444 /data/local/tmp/imgclip.dex && ` +
      `printf '%s' '${IMGCLIP_VERSION}' > /data/local/tmp/imgclip.ver && echo OK`;
    const wr = await aiBridge.runShellAny(pushCmd);
    if (wr?.stdout && wr.stdout.includes('OK')) {
      imgClipReady = true;
      return true;
    }
  } catch (err) {
    console.warn('[ensureImgClipDexOnPhone]', err);
  }
  return false;
}

async function pastePhoneImageFromPath(remotePath, mimeType = 'image/png') {
  if (!state.connected || !remotePath) return false;
  const ready = await ensureImgClipDexOnPhone();
  if (!ready) return false;
  try {
    const sq = (s) => `'${String(s || '').replace(/'/g, `'\\''`)}'`;
    const mime = mimeType && mimeType.startsWith('image/') ? mimeType : 'image/png';
    const cmd = `CLASSPATH=/data/local/tmp/imgclip.dex app_process / ImgClip ${sq(remotePath)} ${sq(mime)}`;
    const res = await aiBridge.runShellAny(cmd);
    const out = `${res?.stdout || ''}\n${res?.stderr || ''}`;
    if (!/OK\s+content:\/\//.test(out)) {
      console.warn('[ImgClip failed]', out);
      return false;
    }
    await sleepMs(100);
    if (!state.connected) return false;
    sendCtrlVKeystrokes();
    return true;
  } catch (err) {
    console.warn('[pastePhoneImageFromPath]', err);
    return false;
  }
}

async function pasteImageFileToPhone(imgFile) {
  if (!imgFile) return;
  toast('Đang dán ảnh sang S26...', 'ok');
  const results = await uploadFilesToPhone([imgFile], { silent: true });
  const uploaded = results[0];
  if (!uploaded?.ok) {
    toast(uploaded?.error || 'Không gửi được ảnh sang S26.', 'err');
    return;
  }
  if (uploaded.remotePath) {
    const pasted = await pastePhoneImageFromPath(uploaded.remotePath, imgFile.type || 'image/png');
    if (pasted) {
      toast('Đã dán ảnh trực tiếp vào điện thoại!', 'ok');
      return;
    }
  }
  toast('Đã gửi ảnh vào /Download (mở Bộ sưu tập để chọn).', 'ok');
}

function sendClipboardPaste(text, { suppressEcho = false } = {}) {
  const str = String(text ?? '');
  if (!str) return Promise.resolve();
  if (state.demoMode) {
    demo.appendText(str);
    return Promise.resolve();
  }
  if (!state.connected) return Promise.resolve();
  return enqueueTextInput(async () => {
    if (!state.connected) return;
    if (suppressEcho) {
      lastImeClipText = str;
      lastImeClipAt = Date.now();
    }
    // Set Android clipboard WITHOUT scrcpy KEYCODE_PASTE (279), which Microsoft Word ignores;
    // then wait briefly for Android ClipboardService to commit and paste via Ctrl+V (works in Word + all Android apps).
    const targetClient = getTargetInputClient();
    targetClient.sendJson({ type: 'clipboard', text: str, paste: false });
    await sleepMs(45);
    if (!state.connected) return;
    sendCtrlVKeystrokes();
    await sleepMs(25);
  });
}

function sendTypedText(text) {
  if (!text) return;
  if (state.demoMode) return demo.appendText(text);
  if (!state.connected) return;
  if (/^[\x20-\x7e]+$/.test(text)) {
    enqueueTextInput(() => {
      if (state.connected) getTargetInputClient().sendBinary(encodeInjectText(text));
    });
  } else {
    sendClipboardPaste(text, { suppressEcho: true });
  }
}

function sendBackspaceCount(count) {
  if (count <= 0) return;
  if (state.demoMode) {
    for (let i = 0; i < count; i++) demo.handleKey('Backspace');
    return;
  }
  if (!state.connected) return;
  enqueueTextInput(async () => {
    for (let i = 0; i < count; i++) {
      if (!state.connected) return;
      sendKeycode(KEY_ACTION.DOWN, 67, 0);
      sendKeycode(KEY_ACTION.UP, 67, 0);
      if (count > 1 && i < count - 1) await sleepMs(12);
    }
    await sleepMs(20);
  });
}

function syncImeDiff(curr, allowReset = true) {
  if (Date.now() < suppressImeUntil) {
    resetImeBuffer();
    return;
  }
  const prev = lastImeValue;
  let k = 0;
  const minLen = Math.min(prev.length, curr.length);
  while (k < minLen && prev[k] === curr[k]) k++;

  const delCount = prev.length - k;
  const added = curr.slice(k);

  if (delCount > 0) sendBackspaceCount(delCount);
  if (added.length > 0) sendTypedText(added);

  if (allowReset && (!curr || /[\s\n]$/.test(curr) || CJK_KANA_RE.test(curr) || curr.length > 40)) {
    resetImeBuffer();
  } else {
    lastImeValue = curr;
  }
}

dom.imeProxy.addEventListener('compositionstart', () => {
  isComposingIme = true;
});

dom.imeProxy.addEventListener('compositionupdate', () => {
  const curr = dom.imeProxy.value;
  // For Japanese/Chinese/Korean IME, ChromeOS shows its own candidate popup;
  // wait for compositionend so Word doesn't get spammed with Backspace + clipboard paste per kana.
  if (CJK_KANA_RE.test(curr)) {
    setCjkPreeditVisible(true, curr);
    return;
  }
  setCjkPreeditVisible(false);
  syncImeDiff(curr, false);
});

dom.imeProxy.addEventListener('compositionend', (e) => {
  isComposingIme = false;
  setCjkPreeditVisible(false);
  const curr = dom.imeProxy.value;
  if (curr) {
    syncImeDiff(curr, true);
  } else if (e.data) {
    syncImeDiff(e.data, true);
  } else if (lastImeValue) {
    // Composition was canceled (e.g. Esc) after an initial ASCII romaji key was sent
    syncImeDiff('', true);
  }
});

dom.imeProxy.addEventListener('input', () => {
  const curr = dom.imeProxy.value;
  if (isComposingIme && CJK_KANA_RE.test(curr)) {
    setCjkPreeditVisible(true, curr);
    return;
  }
  if (!isComposingIme) setCjkPreeditVisible(false);
  syncImeDiff(curr, !isComposingIme);
});

dom.imeProxy.addEventListener('blur', () => setCjkPreeditVisible(false));

const DIRECT_CONTROL_CODES = new Set([
  'Enter', 'NumpadEnter', 'Tab', 'Escape', 'Delete',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown',
]);

function isLocalWebShortcut(e) {
  if (isPipActive() && e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
    if (
      e.code === 'Equal' || e.code === 'NumpadAdd' || e.key === '=' || e.key === '+' ||
      e.code === 'Minus' || e.code === 'NumpadSubtract' || e.key === '-' ||
      e.code === 'Digit0' || e.code === 'Numpad0' || e.key === '0'
    ) {
      return true;
    }
  }
  if (!e.altKey || e.ctrlKey || e.metaKey) return false;
  return e.code === 'KeyF' || e.code === 'KeyM' || e.code === 'KeyH' || e.code === 'KeyV' || e.code === 'KeyR' || e.code === 'KeyO';
}

const IME_SWITCH_CODES = new Set([
  'Lang1', 'Lang2', 'KanaMode', 'Eisu', 'Alphanumeric',
]);

function isSystemImeSwitchShortcut(e) {
  // ChromeOS: Ctrl+Space / Ctrl+Shift+Space switches input language; Windows/macOS: Meta+Space or Alt+Shift
  // Never include e.key === 'Process' here: IMEs emit 'Process' on every composing keystroke!
  if (e.code === 'Space' && (e.ctrlKey || e.metaKey) && !e.altKey) return true;
  if (IME_SWITCH_CODES.has(e.code) || e.key === 'Zenkaku' || e.key === 'Hankaku' || e.key === 'KanjiMode' || e.key === 'Alphanumeric') return true;
  if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && e.altKey) return true;
  if ((e.code === 'AltLeft' || e.code === 'AltRight') && e.shiftKey) return true;
  return false;
}

const IS_MAC_HOST = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');

function isHostSystemShortcut(e) {
  // Never lock Chromebook/OS screenshot, top-row function keys, window/tab switching, reload, or DevTools shortcuts
  if (e.code === 'PrintScreen' || e.key === 'PrintScreen' || e.key === 'Snapshot') return true;
  if (/^F([1-9]|1[0-2])$/.test(e.code)) return true; // Chromebook Show Windows (F5) screenshot, Brightness, Volume, F12 DevTools
  if (!IS_MAC_HOST && (e.metaKey || e.code === 'MetaLeft' || e.code === 'MetaRight' || e.key === 'Meta')) return true; // ChromeOS Search+Shift+S, Search+V, Search+L, etc.
  if (e.altKey && e.code === 'Tab') return true;
  if (e.ctrlKey && e.code === 'Tab') return true;
  if (e.ctrlKey && e.shiftKey && (e.code === 'KeyR' || e.code === 'KeyI' || e.code === 'KeyJ' || e.code === 'KeyC' || e.code === 'KeyQ' || e.code === 'KeyL')) return true;
  return false;
}

async function handlePhoneKeyDown(e) {
  if (!state.connected && !state.demoMode) return;
  if (macDesktop?.isOverlayFocused()) return;
  if (isLocalWebShortcut(e) || isHostSystemShortcut(e)) return;
  if (isSystemImeSwitchShortcut(e)) {
    resetImeBuffer();
    return;
  }
  if (state.videoKeysMode && isVideoControlKey(e)) {
    handleVideoControlKeyDown(e);
    return;
  }
  const isEnterKey = e.code === 'Enter' || e.code === 'NumpadEnter';
  const hasCjkCompose = CJK_KANA_RE.test(dom.imeProxy.value || lastImeValue);
  if (isEnterKey && (isComposingIme || e.isComposing || e.key === 'Process' || e.keyCode === 229) && !hasCjkCompose) {
    if (dom.imeProxy.value !== lastImeValue) {
      syncImeDiff(dom.imeProxy.value, true);
    }
    suppressImeUntil = Date.now() + 60;
    isComposingIme = false;
    resetImeBuffer();
  } else if (isComposingIme || e.isComposing || e.key === 'Process' || e.keyCode === 229) {
    return;
  }

  // Backspace: let #ime-proxy handle it if buffer has pending word (for Telex), else send directly to phone
  if (e.code === 'Backspace') {
    if (lastImeValue.length > 0) return;
    e.preventDefault();
    if (state.demoMode) return demo.handleKey('Backspace');
    sendKeycode(KEY_ACTION.DOWN, 67, getAndroidMetaState(e));
    return;
  }

  // Ctrl+V -> let native 'paste' event handle image/text cleanly across main tab and PiP window,
  // with active-window Clipboard API fallback after 90ms if browser did not fire 'paste'.
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyV') {
    dom.imeProxy.readOnly = false;
    resetImeBuffer();
    const seq = ++pendingCtrlVPasteSeq;
    setTimeout(async () => {
      if (handledPasteSeq === seq) return;
      const activeNav = getActiveWindow().navigator;
      try {
        if (activeNav?.clipboard?.read) {
          const items = await activeNav.clipboard.read();
          for (const item of items) {
            const imgType = item.types.find((t) => t.startsWith('image/'));
            if (imgType) {
              const blob = await item.getType(imgType);
              const ext = imgType.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
              const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
              const imgFile = new File([blob], `paste-${stamp}.${ext}`, { type: imgType });
              await pasteImageFileToPhone(imgFile);
              return;
            }
          }
        }
      } catch {}
      try {
        const clipText = await activeNav?.clipboard?.readText?.();
        if (clipText) {
          if (state.demoMode) demo.appendText(clipText);
          else sendClipboardPaste(clipText);
          toast('Đã dán chữ từ Clipboard máy tính', 'ok');
          return;
        }
      } catch {}
      if (!state.demoMode) sendCtrlVKeystrokes();
    }, 90);
    return;
  }

  if (
    isEnterKey &&
    (e.ctrlKey || e.metaKey) &&
    !e.altKey &&
    !e.shiftKey &&
    !state.demoMode
  ) {
    e.preventDefault();
    resetImeBuffer();
    skipEnterKeyupCode = e.code;
    lastEnterTapAt = 0;
    sendSmartChatSubmit({
      deletePrevNewline: false,
      enterKeycode: CODE_TO_ANDROID_KEYCODE[e.code] || 66,
    });
    if (state.recordingMacro) recordMacroLine('key CTRL_ENTER');
    return;
  }

  if (
    isEnterKey &&
    !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && !e.repeat && !state.demoMode
  ) {
    const nowEnter = performance.now();
    if (lastEnterTapAt > 0 && nowEnter - lastEnterTapAt <= DOUBLE_ENTER_SEND_MS) {
      lastEnterTapAt = 0;
      e.preventDefault();
      resetImeBuffer();
      skipEnterKeyupCode = e.code;
      sendSmartChatSubmit({
        deletePrevNewline: true,
        enterKeycode: CODE_TO_ANDROID_KEYCODE[e.code] || 66,
      });
      toast('Đã gửi (Enter ×2)', 'ok');
      if (isPipActive()) showPipHud('Đã gửi (Enter ×2)');
      return;
    }
    lastEnterTapAt = nowEnter;
    if (!focusedPkgCache.pkg || Date.now() - focusedPkgCache.ts > 1200) {
      refreshFocusedPackage(700).catch(() => {});
    }
  } else if (e.code !== 'ControlLeft' && e.code !== 'ControlRight') {
    lastEnterTapAt = 0;
  }

  const isShortcut = (e.ctrlKey || e.metaKey || e.altKey) && CODE_TO_ANDROID_KEYCODE[e.code];
  if (DIRECT_CONTROL_CODES.has(e.code) || isShortcut) {
    e.preventDefault();
    resetImeBuffer();
    const kc = CODE_TO_ANDROID_KEYCODE[e.code];
    if (!kc) return;
    if (state.demoMode) return demo.handleKey(e.code);
    if (isEnterKey) {
      const meta = getAndroidMetaState(e);
      skipEnterKeyupCode = e.code;
      enqueueTextInput(() => {
        if (!state.connected) return;
        sendKeycode(KEY_ACTION.DOWN, kc, meta);
        sendKeycode(KEY_ACTION.UP, kc, meta);
      });
    } else {
      sendKeycode(KEY_ACTION.DOWN, kc, getAndroidMetaState(e));
    }
    if (state.recordingMacro && DIRECT_CONTROL_CODES.has(e.code)) {
      recordMacroLine(`key ${e.code.toUpperCase()}`);
    }
  }
}

dom.imeProxy.addEventListener('keydown', handlePhoneKeyDown);

dom.imeProxy.addEventListener('keyup', (e) => {
  if (skipEnterKeyupCode && e.code === skipEnterKeyupCode) {
    skipEnterKeyupCode = '';
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyV') return;
  if (state.videoKeysMode && isVideoControlKey(e)) return;
  if (!state.connected || isComposingIme || e.isComposing || e.key === 'Process' || e.keyCode === 229) return;
  if (isLocalWebShortcut(e) || isSystemImeSwitchShortcut(e) || isHostSystemShortcut(e)) return;
  if (e.code === 'Backspace' && lastImeValue.length === 0) {
    return sendKeycode(KEY_ACTION.UP, 67, getAndroidMetaState(e));
  }
  const isShortcut = (e.ctrlKey || e.metaKey || e.altKey) && CODE_TO_ANDROID_KEYCODE[e.code];
  if (DIRECT_CONTROL_CODES.has(e.code) || isShortcut) {
    const kc = CODE_TO_ANDROID_KEYCODE[e.code];
    if (kc) sendKeycode(KEY_ACTION.UP, kc, getAndroidMetaState(e));
  }
});

// Global auto-capture: whenever user starts typing while NOT inside a web input box,
// route keyboard immediately to Samsung S26 without requiring a click on the phone canvas!
function handleGlobalPhoneAutoCaptureKeyDown(e) {
  if (!state.connected && !state.demoMode) return;
  if (macDesktop?.isOverlayFocused()) return;
  if (isLocalWebShortcut(e) || isSystemImeSwitchShortcut(e) || isHostSystemShortcut(e)) return;
  const activeDoc = getActiveDocument();
  if (activeDoc.activeElement === dom.imeProxy) return;
  if (isTypingInWebUi(e.target) || isTypingInWebUi(activeDoc.activeElement)) return;
  if (activeDoc.querySelector('dialog[open]')) return;

  if (state.videoKeysMode && isVideoControlKey(e)) {
    handleVideoControlKeyDown(e);
    dom.imeProxy.readOnly = false;
    dom.imeProxy.focus({ preventScroll: true });
    return;
  }

  // Physical keyboard press: re-enable keyboard proxy immediately
  lastPointerType = 'mouse';

  // Focus hidden IME proxy immediately so this key and all subsequent Telex keys go to phone
  dom.imeProxy.readOnly = false;
  dom.imeProxy.focus({ preventScroll: true });

  // Handle control keys immediately on the first keystroke
  if (e.code === 'Backspace' || DIRECT_CONTROL_CODES.has(e.code) || ((e.ctrlKey || e.metaKey) && CODE_TO_ANDROID_KEYCODE[e.code])) {
    handlePhoneKeyDown(e);
  }
}

window.addEventListener('keydown', (e) => {
  if (macDesktop && isMacOsModeActive() && macDesktop.handleGlobalKeyDown(e)) {
    e.stopPropagation();
  }
}, true);

window.addEventListener('keydown', handleGlobalPhoneAutoCaptureKeyDown);

// Keep keyboard ready after clicking phone stage with mouse/trackpad or returning to tab (never on touch!)
window.addEventListener('focus', () => setTimeout(focusPhoneKeyboard, 30));
document.querySelector('.stage-area')?.addEventListener('pointerup', (e) => {
  lastPointerType = e.pointerType || 'mouse';
  scheduleFocusedPackageWarm(180);
  if (e.pointerType === 'touch') {
    if (getActiveDocument().activeElement === dom.imeProxy) dom.imeProxy.blur();
    return;
  }
  setTimeout(focusPhoneKeyboard, 10);
});

function getTargetInputClient() {
  if (isMacOsModeActive()) {
    const appWinClient = macDesktop?.getFocusedAppClient?.();
    if (appWinClient) return appWinClient;
  }
  return client;
}

function sendKeycode(action, keycode, metaState = 0) {
  getTargetInputClient().sendBinary(encodeKeycodeEvent(action, keycode, 0, metaState));
}

// ==========================================================================
// Hardware Control Rail
// ==========================================================================

function triggerHardwareKey(name) {
  if (state.demoMode) {
    demo.handleHardware(name);
    if (state.recordingMacro) recordMacroLine(`key ${name}`);
    return;
  }
  if (!state.connected) return toast('Hãy kết nối thiết bị trước.', 'err');
  if (name === 'HOME' || name === 'APP_SWITCH' || name === 'BACK') {
    invalidateFocusedPkgCache();
    scheduleFocusedPackageWarm(350);
  }
  if (name === 'BACK') client.sendJson({ type: 'back_or_screen_on' });
  else client.sendJson({ type: 'key', keycode: name });
  if (state.recordingMacro) recordMacroLine(`key ${name}`);
}

dom.hwPower.addEventListener('click', () => triggerHardwareKey('POWER'));
dom.hwVolUp.addEventListener('click', () => triggerHardwareKey('VOLUME_UP'));
dom.hwVolDown.addEventListener('click', () => triggerHardwareKey('VOLUME_DOWN'));
dom.hwBack.addEventListener('click', () => triggerHardwareKey('BACK'));
dom.hwHome.addEventListener('click', () => triggerHardwareKey('HOME'));
dom.hwRecents.addEventListener('click', () => triggerHardwareKey('APP_SWITCH'));

function sendDisplayPower(on) {
  const next = Boolean(on);
  state.displayPowerOn = next;
  dom.hwOled?.classList.toggle('is-oled-off', !next);
  dom.fsOled?.classList.toggle('is-oled-off', !next);
  syncPipActionButtons();
  macDesktop?.syncState?.();
  const sent = client.sendJson({ type: 'display_power', on: next });
  if (!sent && state.mode === 'bridge' && state.selectedSerial) {
    fetch(apiUrl(`/api/device/${encodeURIComponent(state.selectedSerial)}/display-power`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ on: next }),
    }).catch(() => {});
  }
}

function togglePhysicalDisplayPower() {
  const next = !state.displayPowerOn;
  if (state.demoMode) {
    state.displayPowerOn = next;
    dom.hwOled?.classList.toggle('is-oled-off', !next);
    dom.fsOled?.classList.toggle('is-oled-off', !next);
    syncPipActionButtons();
    macDesktop?.syncState();
    if (isPipActive()) showPipHud(next ? 'Đã bật màn hình S26' : 'Đã tắt màn hình S26');
    toast(next ? 'Đã bật màn hình điện thoại' : 'Đã tắt màn hình OLED trên ĐT', 'ok');
    return;
  }
  if (!state.connected) {
    if (isPipActive()) showPipHud('Chưa kết nối thiết bị');
    return toast('Chưa kết nối thiết bị.', 'err');
  }
  sendDisplayPower(next);
  if (isPipActive()) showPipHud(next ? 'Đã bật màn hình S26' : 'Đã tắt màn hình S26');
  toast(next ? 'Đã bật màn hình vật lý trên ĐT' : 'Đã tắt màn hình OLED trên ĐT (vẫn thao tác trên web)', 'ok');
}

dom.hwOled.addEventListener('click', togglePhysicalDisplayPower);

dom.hwNotif.addEventListener('click', () => {
  if (state.demoMode) return demo.toggleNotif();
  if (!state.connected) return toast('Chưa kết nối thiết bị.', 'err');
  client.sendJson({ type: 'expand_notifications' });
});

dom.hwRotate.addEventListener('click', () => {
  if (state.demoMode) return demo.rotate();
  if (!state.connected) return toast('Chưa kết nối thiết bị.', 'err');
  client.sendJson({ type: 'rotate' });
});

dom.hwDarkMode?.addEventListener('click', async () => {
  if (!state.connected && !state.demoMode) {
    return toast('Hãy kết nối điện thoại trước.', 'err');
  }
  try {
    let nextDark = state.darkModeOn === null ? true : !state.darkModeOn;
    if (state.demoMode) {
      state.darkModeOn = nextDark;
      dom.hwDarkMode.classList.toggle('is-active', nextDark);
      macDesktop?.syncState?.();
      toast(nextDark ? 'Đã bật Nền tối (Dark Mode)' : 'Đã tắt Nền tối (Light Mode)', 'ok');
      return;
    }
    if (state.darkModeOn === null) {
      const check = await aiBridge.runShellAny('cmd uimode night');
      const out = String(check?.stdout || '').toLowerCase();
      if (out.includes('yes')) nextDark = false;
      else if (out.includes('no')) nextDark = true;
    }
    const cmd = nextDark ? 'cmd uimode night yes' : 'cmd uimode night no';
    const res = await aiBridge.runShellAny(cmd);
    if (res && res.ok === false) {
      return toast(`Không đổi được Dark Mode: ${res.error || 'Lỗi'}`, 'err');
    }
    state.darkModeOn = nextDark;
    dom.hwDarkMode.classList.toggle('is-active', nextDark);
    macDesktop?.syncState?.();
    toast(nextDark ? 'Đã bật Chế độ tối (Dark Mode) trên S26 và Web' : 'Đã tắt Chế độ tối (Light Mode)', 'ok');
  } catch (err) {
    toast(`Lỗi bật/tắt Dark Mode: ${err.message}`, 'err');
  }
});

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function captureCanvasPngBlob() {
  return new Promise((resolve, reject) => {
    dom.canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Không thể xuất ảnh PNG từ màn hình hiện tại.'));
    }, 'image/png');
  });
}

dom.hwScreenshot.addEventListener('click', async () => {
  if (state.demoMode) {
    try {
      const blob = await captureCanvasPngBlob();
      downloadBlob(blob, `linhbridge-demo-${Date.now()}.png`);
      toast('Đã lưu ảnh màn hình (PNG)', 'ok');
    } catch (err) {
      toast(`Lỗi chụp ảnh: ${err.message}`, 'err');
    }
    return;
  }
  // When DeX virtual display is active, capture directly from the live DeX canvas using Blob URL (avoids 2MB data: URL limit on 2K PNG!)
  if (state.options.newDisplay && state.connected && dom.canvas.width > 0 && dom.canvas.height > 0) {
    try {
      const blob = await captureCanvasPngBlob();
      downloadBlob(blob, `s26-dex-${Date.now()}.png`);
      toast('Đã lưu ảnh chụp màn hình DeX (PNG)!', 'ok');
    } catch (err) {
      toast(`Lỗi chụp ảnh DeX: ${err.message}`, 'err');
    }
    return;
  }
  if (state.mode === 'webusb' && state.webUsbDriver) {
    try {
      toast('Đang chụp ảnh màn hình gốc qua USB...', 'ok');
      const blob = await state.webUsbDriver.takeScreenshotBlob();
      downloadBlob(blob, `s26-screenshot-${Date.now()}.png`);
      toast('Đã lưu ảnh chụp màn hình (PNG)!', 'ok');
    } catch (err) {
      toast(`Lỗi chụp ảnh: ${err.message}`, 'err');
    }
    return;
  }
  if (!state.selectedSerial) return toast('Chưa chọn thiết bị.', 'err');
  try {
    toast('Đang tải ảnh chụp màn hình gốc...', 'ok');
    const res = await fetch(apiUrl(`/api/device/${encodeURIComponent(state.selectedSerial)}/screenshot`));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    downloadBlob(blob, `s26-screenshot-${Date.now()}.png`);
    toast('Đã lưu ảnh chụp màn hình (PNG)!', 'ok');
  } catch (err) {
    // Fallback to live canvas if bridge screenshot endpoint fails
    if (state.connected && dom.canvas.width > 0 && dom.canvas.height > 0) {
      try {
        const blob = await captureCanvasPngBlob();
        downloadBlob(blob, `s26-screenshot-${Date.now()}.png`);
        toast('Đã lưu ảnh chụp từ luồng hiển thị (PNG)!', 'ok');
        return;
      } catch {}
    }
    toast(`Lỗi chụp ảnh: ${err.message}`, 'err');
  }
});

dom.hwCoord.addEventListener('click', () => {
  state.coordHudOn = !state.coordHudOn;
  dom.hwCoord.classList.toggle('is-active', state.coordHudOn);
  dom.coordHud.classList.toggle('visible', state.coordHudOn);
  if (state.coordHudOn) toast('Bật thước tọa độ: giữ Shift + Click lên màn hình để lấy lệnh tap', 'ok');
});

// ==========================================================================
// Fullscreen Controller (Auto-fit Chromebook screen for Portrait & Landscape)
// ==========================================================================

const FS_MODES = ['fit', 'fill', 'stretch', '16:9', '16:10', '4:3'];
const FS_MODE_LABELS = {
  fit: 'Gốc',
  fill: 'Tràn viền',
  stretch: 'Kéo kín',
  '16:9': '16:9',
  '16:10': '16:10',
  '4:3': '4:3',
};
const FIXED_RATIOS = {
  '16:9': 16 / 9,
  '16:10': 16 / 10,
  '4:3': 4 / 3,
};

let fsHudHideTimer = null;

function isFullscreenActive() {
  return Boolean(document.fullscreenElement && dom.stageArea && document.fullscreenElement === dom.stageArea);
}

function isMiniModeActive() {
  return Boolean(isPipActive() || dom.appShell?.classList.contains('is-mini-mode'));
}

function isMacOsModeActive() {
  return Boolean(state.macosMode) && Boolean(state.connected || state.demoMode) && !isMiniModeActive();
}

function isHudModeActive() {
  return isFullscreenActive() || Boolean(dom.appShell?.classList.contains('is-mini-mode'));
}

function getCurrentVideoSize(overrideW, overrideH) {
  const w = overrideW || (state.demoMode ? demo.width : (client.width || dom.canvas.width || 380));
  const h = overrideH || (state.demoMode ? demo.height : (client.height || dom.canvas.height || 820));
  return { w, h };
}

function getDisplayConfig(isLandscape) {
  const key = isLandscape ? 'linhbridge_display_cfg_land' : 'linhbridge_display_cfg_port';
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        mode: FS_MODES.includes(parsed.mode) ? parsed.mode : 'fit',
        zoom: Math.max(100, Math.min(160, Number(parsed.zoom) || 100)),
        scaleX: Math.max(60, Math.min(150, Number(parsed.scaleX) || 100)),
        scaleY: Math.max(60, Math.min(150, Number(parsed.scaleY) || 100)),
      };
    }
  } catch {}
  // Fallback migration from older linhbridge_fs_mode_* key
  const legacyKey = isLandscape ? 'linhbridge_fs_mode_land' : 'linhbridge_fs_mode_port';
  const legacyMode = localStorage.getItem(legacyKey);
  return {
    mode: FS_MODES.includes(legacyMode) ? legacyMode : 'fit',
    zoom: 100,
    scaleX: 100,
    scaleY: 100,
  };
}

function saveDisplayConfig(isLandscape, cfg) {
  const key = isLandscape ? 'linhbridge_display_cfg_land' : 'linhbridge_display_cfg_port';
  localStorage.setItem(key, JSON.stringify({
    mode: FS_MODES.includes(cfg.mode) ? cfg.mode : 'fit',
    zoom: Math.max(100, Math.min(160, Math.round(Number(cfg.zoom) || 100))),
    scaleX: Math.max(60, Math.min(150, Math.round(Number(cfg.scaleX) || 100))),
    scaleY: Math.max(60, Math.min(150, Math.round(Number(cfg.scaleY) || 100))),
  }));
}

function isCustomDisplayConfig(cfg) {
  return cfg.mode !== 'fit' || cfg.zoom !== 100 || cfg.scaleX !== 100 || cfg.scaleY !== 100;
}

function syncRatioPopoverUi(isLandscape, cfg) {
  if (!dom.ratioPopover) return;
  if (dom.ratioPopTitle) {
    dom.ratioPopTitle.textContent = `Tỉ lệ hiển thị (${isLandscape ? 'Xoay ngang' : 'Xoay dọc'})`;
  }
  dom.ratioChips?.querySelectorAll('.ratio-chip').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.ratioMode === cfg.mode);
  });
  if (dom.ratioZoom) dom.ratioZoom.value = String(cfg.zoom);
  if (dom.ratioZoomVal) dom.ratioZoomVal.textContent = `${cfg.zoom}%`;
  if (dom.ratioSx) dom.ratioSx.value = String(cfg.scaleX);
  if (dom.ratioSxVal) dom.ratioSxVal.textContent = `${cfg.scaleX}%`;
  if (dom.ratioSy) dom.ratioSy.value = String(cfg.scaleY);
  if (dom.ratioSyVal) dom.ratioSyVal.textContent = `${cfg.scaleY}%`;
  dom.btnRatioTop?.classList.toggle('is-active', isCustomDisplayConfig(cfg));
}

function toggleRatioPopover(forceOpen) {
  if (!dom.ratioPopover) return;
  const open = typeof forceOpen === 'boolean' ? forceOpen : !dom.ratioPopover.classList.contains('is-open');
  dom.ratioPopover.classList.toggle('is-open', open);
  if (open) {
    const { w, h } = getCurrentVideoSize();
    const isLandscape = w > h;
    syncRatioPopoverUi(isLandscape, getDisplayConfig(isLandscape));
    if (isHudModeActive()) {
      clearTimeout(fsHudHideTimer);
      dom.fsHud?.classList.remove('is-hidden');
    }
  } else if (isHudModeActive()) {
    showFsHudTemporarily(2200);
  }
}

// Track pointer type globally (capture phase) so touch vs mouse state is always accurate
window.addEventListener('pointerdown', (e) => {
  lastPointerType = e.pointerType || 'mouse';
  if (e.pointerType === 'touch') {
    dom.imeProxy.readOnly = true;
    if (getActiveDocument().activeElement === dom.imeProxy) dom.imeProxy.blur();
  }
  if (
    dom.ratioPopover?.classList.contains('is-open') &&
    !dom.ratioPopover.contains(e.target) &&
    !dom.btnRatioTop?.contains(e.target) &&
    !dom.fsFitMode?.contains(e.target)
  ) {
    toggleRatioPopover(false);
  }
  if (
    isHudModeActive() &&
    isFsHudVisible() &&
    !dom.fsHud?.contains(e.target) &&
    !dom.fsHandle?.contains(e.target) &&
    !dom.ratioPopover?.contains(e.target)
  ) {
    hideFsHud();
  }
}, true);

function updateFullscreenLayout(overrideW, overrideH) {
  const active = isFullscreenActive();
  const mini = isMiniModeActive();
  const macOn = isMacOsModeActive();
  const edgeToEdge = active || mini || macOn;
  const isLive = Boolean(state.connected || state.demoMode);
  dom.stageArea?.classList.toggle('is-fullscreen', active);
  dom.appShell?.classList.toggle('is-macos-mode', macOn);
  syncVideoOverlayHost(macOn);
  if (!macOn) dom.appShell?.classList.remove('mac-drawer-open');
  dom.phoneBezel?.classList.toggle('is-live', isLive);
  dom.hwFullscreen?.classList.toggle('is-active', active);
  dom.btnFullscreenTop?.classList.toggle('is-active', active);
  dom.btnMiniTop?.classList.toggle('is-active', mini);
  const dexOn = Boolean(state.options.newDisplay);
  const macBtnOn = Boolean(state.macosMode);
  dom.btnDexTop?.classList.toggle('is-active', dexOn);
  dom.fsDex?.classList.toggle('is-accent', dexOn);
  dom.btnMacTop?.classList.toggle('is-active', macBtnOn);
  dom.fsMac?.classList.toggle('is-accent', macBtnOn);

  if (isPipActive()) {
    const { w, h } = getCurrentVideoSize(overrideW, overrideH);
    const shellEl = pipWin.document?.querySelector('.pip-shell');
    const boxW = Math.max(120, Math.round(shellEl?.clientWidth || pipWin.innerWidth || 300));
    const boxH = Math.max(120, Math.round(shellEl?.clientHeight || pipWin.innerHeight || 640));
    if (w && h) {
      const videoAspect = w / h;
      const boxAspect = boxW / boxH;
      const distortion = Math.max(videoAspect / boxAspect, boxAspect / videoAspect);
      const shouldStretch = getPipFitMode() === 'stretch' && distortion <= 2.2;
      if (shouldStretch) {
        dom.canvas.style.width = `${boxW}px`;
        dom.canvas.style.height = `${boxH}px`;
      } else {
        const scale = Math.min(boxW / w, boxH / h);
        dom.canvas.style.width = `${Math.max(80, Math.round(w * scale))}px`;
        dom.canvas.style.height = `${Math.max(80, Math.round(h * scale))}px`;
      }
    } else {
      dom.canvas.style.width = '100%';
      dom.canvas.style.height = '100%';
    }
    if (dom.phoneScreenWrap) {
      dom.phoneScreenWrap.style.width = '100%';
      dom.phoneScreenWrap.style.height = '100%';
    }
    return;
  }

  // When idle (showing onboarding overlay), let CSS size the onboarding card naturally
  if (!edgeToEdge && !isLive) {
    dom.canvas.style.width = '';
    dom.canvas.style.height = '';
    if (dom.phoneScreenWrap) {
      dom.phoneScreenWrap.style.width = '';
      dom.phoneScreenWrap.style.height = '';
    }
    return;
  }

  const { w, h } = getCurrentVideoSize(overrideW, overrideH);
  const stageW = dom.stageArea?.clientWidth || window.innerWidth || screen.width;
  const stageH = dom.stageArea?.clientHeight || window.innerHeight || screen.height;
  if (!w || !h || !stageW || !stageH) return;

  const isLandscape = w > h;
  const cfg = getDisplayConfig(isLandscape);

  let boxW;
  let boxH;
  if (edgeToEdge) {
    if (macOn && !active && !mini) {
      const stageFull = Boolean(macDesktop?.isStageFull?.());
      boxW = stageFull ? stageW : Math.max(320, stageW - 64);
      boxH = stageFull ? Math.max(240, stageH - 26) : Math.max(240, stageH - 134);
    } else {
      boxW = stageW;
      boxH = stageH;
    }
  } else {
    const isPortraitCb = stageH > stageW;
    const hwRailReserve = isPortraitCb ? 56 : 74;
    const bezelPad = isPortraitCb ? 24 : 44;
    const hintReserve = isPortraitCb ? 14 : 42;
    boxW = Math.max(220, stageW - hwRailReserve - bezelPad);
    boxH = Math.max(220, stageH - bezelPad - hintReserve);
  }

  let baseW;
  let baseH;
  if (cfg.mode === 'stretch') {
    baseW = boxW;
    baseH = boxH;
  } else if (cfg.mode === 'fill') {
    const scale = Math.max(boxW / w, boxH / h);
    baseW = w * scale;
    baseH = h * scale;
  } else if (FIXED_RATIOS[cfg.mode]) {
    const r = isLandscape ? FIXED_RATIOS[cfg.mode] : (1 / FIXED_RATIOS[cfg.mode]);
    if (boxW / boxH > r) {
      baseH = boxH;
      baseW = boxH * r;
    } else {
      baseW = boxW;
      baseH = boxW / r;
    }
  } else {
    const scale = Math.min(boxW / w, boxH / h);
    baseW = w * scale;
    baseH = h * scale;
  }

  const cssW = Math.max(120, Math.round(baseW * (cfg.zoom / 100) * (cfg.scaleX / 100)));
  const cssH = Math.max(120, Math.round(baseH * (cfg.zoom / 100) * (cfg.scaleY / 100)));

  dom.canvas.style.width = `${cssW}px`;
  dom.canvas.style.height = `${cssH}px`;

  if (dom.phoneScreenWrap) {
    if (edgeToEdge) {
      dom.phoneScreenWrap.style.width = '';
      dom.phoneScreenWrap.style.height = '';
    } else {
      dom.phoneScreenWrap.style.width = `${Math.min(boxW, cssW)}px`;
      dom.phoneScreenWrap.style.height = `${Math.min(boxH, cssH)}px`;
    }
  }

  const labelSuffix = cfg.zoom !== 100 ? ` ${cfg.zoom}%` : '';
  if (dom.fsFitLabel) {
    dom.fsFitLabel.textContent = `${FS_MODE_LABELS[cfg.mode] || 'Gốc'}${labelSuffix}`;
  }
  if (dom.fsOled) {
    dom.fsOled.classList.toggle('is-oled-off', !state.displayPowerOn);
  }
  syncRatioPopoverUi(isLandscape, cfg);
  if (macOn) macDesktop?.syncState();
}

function hideFsHud() {
  if (!dom.fsHud) return;
  clearTimeout(fsHudHideTimer);
  dom.fsHud.classList.add('is-hidden');
}

function isFsHudVisible() {
  return Boolean(dom.fsHud && !dom.fsHud.classList.contains('is-hidden'));
}

function toggleFsHud() {
  if (!isHudModeActive()) return;
  if (isFsHudVisible()) {
    toggleRatioPopover(false);
    hideFsHud();
  } else {
    showFsHudTemporarily(4000);
  }
}

function showFsHudTemporarily(ms = 2600) {
  if (!dom.fsHud || !isHudModeActive()) return;
  dom.fsHud.classList.remove('is-hidden');
  clearTimeout(fsHudHideTimer);
  fsHudHideTimer = setTimeout(() => {
    const popoverOpen = dom.ratioPopover?.classList.contains('is-open');
    const hoveredWithMouse = lastPointerType !== 'touch' && dom.fsHud.matches(':hover');
    if (isHudModeActive() && !hoveredWithMouse && !popoverOpen) {
      dom.fsHud.classList.add('is-hidden');
    }
  }, ms);
}

function toggleFullscreen() {
  if (!dom.stageArea) return;
  if (!document.fullscreenElement) {
    dom.stageArea.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}

function calcPipWindowSize(w, h) {
  const vw = Math.max(240, Number(w) || 380);
  const vh = Math.max(240, Number(h) || 820);
  if (vh > vw) {
    const pipH = Math.min(700, Math.max(460, Math.round((screen.availHeight || 768) * 0.82)));
    const pipW = Math.max(240, Math.min(460, Math.round(pipH * (vw / vh))));
    return { width: pipW, height: pipH };
  }
  const pipW = Math.max(480, Math.min(840, Math.round((screen.availWidth || 1366) * 0.60)));
  const pipH = Math.max(240, Math.min(480, Math.round(pipW * (vh / vw))));
  return { width: pipW, height: pipH };
}

function captureCanvasSnapshot(canvas) {
  if (!canvas || !canvas.width || !canvas.height) return null;
  try {
    const snap = document.createElement('canvas');
    snap.width = canvas.width;
    snap.height = canvas.height;
    const sctx = snap.getContext('2d', { alpha: false });
    if (!sctx) return null;
    sctx.drawImage(canvas, 0, 0);
    return snap;
  } catch {
    return null;
  }
}

function copyStylesToPipWindow(targetDoc) {
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const cssText = Array.from(sheet.cssRules).map((rule) => rule.cssText).join('\n');
      const style = targetDoc.createElement('style');
      style.textContent = cssText;
      targetDoc.head.appendChild(style);
    } catch {
      if (sheet.href) {
        const link = targetDoc.createElement('link');
        link.rel = 'stylesheet';
        if (sheet.media && sheet.media.mediaText) link.media = sheet.media.mediaText;
        link.href = sheet.href;
        targetDoc.head.appendChild(link);
      }
    }
  }
  const pipStyle = targetDoc.createElement('style');
  pipStyle.textContent = `
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #000000;
      display: flex;
      align-items: center;
      justify-content: center;
      user-select: none;
    }
    .pip-shell {
      position: relative;
      width: 100%;
      height: 100%;
      padding: 4px;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #0a0c10;
      overflow: hidden;
    }
    .pip-shell .phone-screen-wrap {
      width: 100% !important;
      height: 100% !important;
      min-width: 0 !important;
      min-height: 0 !important;
      max-width: none !important;
      max-height: none !important;
      border-radius: 14px !important;
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12) !important;
      background: #000000 !important;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }
    .pip-shell #screen-canvas {
      display: block !important;
      max-width: none !important;
      max-height: none !important;
      min-width: 0 !important;
      min-height: 0 !important;
      flex-shrink: 0;
      touch-action: none;
      background: #000000;
    }
    .pip-shell .screen-overlay {
      overflow-y: auto;
      justify-content: flex-start;
      padding: 18px 14px;
    }
    .pip-shell .video-keys-badge {
      top: 10px;
      left: 10px;
    }
    .pip-bottom-zone {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      height: 38px;
      z-index: 75;
    }
    .pip-bar {
      position: fixed;
      bottom: 10px;
      top: auto;
      left: 50%;
      transform: translate(-50%, 6px);
      opacity: 0;
      pointer-events: none;
      transition: opacity 160ms ease, transform 160ms ease;
      z-index: 80;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 6px;
      border-radius: 999px;
      background: rgba(16, 18, 24, 0.84);
      border: 1px solid rgba(255, 255, 255, 0.14);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
    }
    .pip-bottom-zone:hover + .pip-bar,
    .pip-bar:hover,
    .pip-bar:focus-within {
      opacity: 1;
      pointer-events: auto;
      transform: translate(-50%, 0);
    }
    .pip-btn {
      width: 26px;
      height: 26px;
      padding: 0;
      border: none;
      border-radius: 999px;
      background: transparent;
      color: #e6ebf5;
      font-size: 13px;
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: background 120ms ease, color 120ms ease;
    }
    .pip-btn:hover {
      background: rgba(255, 255, 255, 0.14);
      color: #ffffff;
    }
    .pip-btn.is-on {
      background: rgba(10, 132, 255, 0.9);
      color: #ffffff;
    }
    .pip-top-zone {
      position: fixed;
      top: 0;
      left: 0;
      right: 0;
      height: 34px;
      z-index: 75;
    }
    .pip-top-bar {
      position: fixed;
      top: 8px;
      left: 50%;
      transform: translate(-50%, -6px);
      opacity: 0;
      pointer-events: none;
      transition: opacity 160ms ease, transform 160ms ease;
      z-index: 85;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 4px 7px;
      border-radius: 999px;
      background: rgba(16, 18, 24, 0.86);
      border: 1px solid rgba(255, 255, 255, 0.14);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
    }
    .pip-top-zone:hover + .pip-top-bar,
    .pip-top-bar:hover,
    .pip-top-bar:focus-within {
      opacity: 1;
      pointer-events: auto;
      transform: translate(-50%, 0);
    }
    .pip-drop-overlay {
      position: fixed;
      inset: 6px;
      border-radius: 14px;
      border: 2px dashed rgba(96, 165, 250, 0.85);
      background: rgba(10, 14, 24, 0.84);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      z-index: 98;
      display: none;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 16px;
      text-align: center;
      color: #eff6ff;
      font-size: 13px;
      font-weight: 600;
      pointer-events: none;
    }
    .pip-drop-overlay.is-visible {
      display: flex;
    }
    .pip-drop-sub {
      font-size: 11px;
      font-weight: 400;
      color: rgba(239, 246, 255, 0.72);
    }
    .pip-hud-toast {
      position: fixed;
      top: 10px;
      left: 50%;
      transform: translate(-50%, -6px);
      z-index: 90;
      padding: 5px 11px;
      border-radius: 999px;
      background: rgba(16, 18, 24, 0.86);
      border: 1px solid rgba(255, 255, 255, 0.16);
      color: #eef2ff;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.01em;
      white-space: nowrap;
      pointer-events: none;
      opacity: 0;
      transition: opacity 150ms ease, transform 150ms ease;
    }
    .pip-hud-toast.is-visible {
      opacity: 1;
      transform: translate(-50%, 0);
    }
    .pip-rotate-btn {
      position: fixed;
      top: 10px;
      left: 50%;
      transform: translate(-50%, -6px);
      z-index: 95;
      padding: 6px 13px;
      border-radius: 999px;
      border: 1px solid rgba(110, 168, 255, 0.45);
      background: rgba(18, 24, 38, 0.92);
      color: #eef4ff;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
      cursor: pointer;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.5);
      pointer-events: none;
      opacity: 0;
      transition: opacity 150ms ease, transform 150ms ease, background 120ms ease;
    }
    .pip-rotate-btn.is-visible {
      opacity: 1;
      pointer-events: auto;
      transform: translate(-50%, 0);
    }
    .pip-rotate-btn:hover {
      background: rgba(34, 54, 92, 0.96);
    }
  `;
  targetDoc.head.appendChild(pipStyle);
}

function restoreFromMiniPip() {
  if (pipResizeObserver) {
    try { pipResizeObserver.disconnect(); } catch {}
    pipResizeObserver = null;
  }
  clearTimeout(pipHudTimer);
  pipHudTimer = null;
  pipHudEl = null;
  pipRotateBtnEl = null;
  pipOledBtnEl = null;
  pipNotifBtnEl = null;
  pipLastVideoLandscape = null;
  pendingPipOrientationResize = null;
  pipRotateCheckSeq += 1;
  const snapshot = captureCanvasSnapshot(dom.canvas);
  if (dom.phoneBezel && dom.phoneScreenWrap && dom.phoneScreenWrap.parentNode !== dom.phoneBezel) {
    if (pipPlaceholderEl && pipPlaceholderEl.parentNode) {
      pipPlaceholderEl.remove();
    }
    dom.phoneBezel.appendChild(dom.phoneScreenWrap);
  } else if (pipPlaceholderEl && pipPlaceholderEl.parentNode) {
    pipPlaceholderEl.remove();
  }
  pipPlaceholderEl = null;
  pipWin = null;
  client.setRenderWindow(window);
  if (state.demoMode) demo.syncRenderWindow();
  dom.btnMiniTop?.classList.remove('is-active');
  clearTimeout(cursorIdleTimer);
  setCursorIdle(false);
  updateFullscreenLayout();
  if (snapshot) client.repaintFromCanvas(snapshot);
  requestAnimationFrame(() => {
    updateFullscreenLayout();
    if (snapshot) client.repaintFromCanvas(snapshot);
  });
}

function closeMiniPip() {
  if (pipWin && !pipWin.closed) {
    const win = pipWin;
    restoreFromMiniPip();
    try { win.close(); } catch {}
  } else {
    restoreFromMiniPip();
  }
}

async function openMiniPip() {
  if (isPipActive()) {
    pipWin.focus();
    return;
  }
  const { w, h } = getCurrentVideoSize();
  const { width, height } = calcPipWindowSize(w, h);
  const win = await window.documentPictureInPicture.requestWindow({
    width,
    height,
    disallowReturnToOpener: true,
  });

  if (document.fullscreenElement) {
    document.exitFullscreen?.().catch(() => {});
  }

  pipWin = win;
  pipLastVideoLandscape = (w && h) ? (w > h) : null;
  win.document.title = 'LinhBridge — Samsung S26';
  copyStylesToPipWindow(win.document);

  const placeholder = document.createElement('div');
  placeholder.id = 'pip-placeholder';
  placeholder.className = 'pip-placeholder';
  placeholder.innerHTML = `
    <div class="pip-placeholder-icon" aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="6" y="2" width="12" height="20" rx="2.5"></rect>
        <line x1="12" y1="18" x2="12.01" y2="18"></line>
      </svg>
    </div>
    <div class="pip-placeholder-title">Đang mở khung điện thoại nổi (Chế độ Gọn)</div>
    <div class="pip-placeholder-sub">Khung luôn nổi trên mọi cửa sổ khác — bạn có thể kéo, chỉnh kích thước và thao tác trực tiếp.</div>
  `;
  const returnMainBtn = document.createElement('button');
  returnMainBtn.type = 'button';
  returnMainBtn.className = 'btn btn-primary';
  returnMainBtn.textContent = 'Thu về tab chính';
  returnMainBtn.addEventListener('click', () => closeMiniPip());
  placeholder.appendChild(returnMainBtn);

  pipPlaceholderEl = placeholder;
  if (dom.phoneBezel) {
    dom.phoneBezel.appendChild(placeholder);
  }

  const snapshot = captureCanvasSnapshot(dom.canvas);
  const shell = win.document.createElement('div');
  shell.className = 'pip-shell';
  if (dom.phoneScreenWrap) {
    shell.appendChild(dom.phoneScreenWrap);
  }

  const hud = win.document.createElement('div');
  hud.className = 'pip-hud-toast';
  shell.appendChild(hud);
  pipHudEl = hud;

  const rotateBtn = win.document.createElement('button');
  rotateBtn.type = 'button';
  rotateBtn.className = 'pip-rotate-btn';
  rotateBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
  });
  rotateBtn.addEventListener('pointerup', (e) => {
    e.stopPropagation();
  });
  rotateBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    applyPendingPipOrientationResize();
  });
  shell.appendChild(rotateBtn);
  pipRotateBtnEl = rotateBtn;

  const topZone = win.document.createElement('div');
  topZone.className = 'pip-top-zone';
  const topBar = win.document.createElement('div');
  topBar.className = 'pip-top-bar';
  const makePipTopBtn = (label, title, onClick) => {
    const b = win.document.createElement('button');
    b.type = 'button';
    b.className = 'pip-btn';
    b.textContent = label;
    b.title = title;
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.addEventListener('pointerup', (e) => e.stopPropagation());
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return b;
  };
  const btnBack = makePipTopBtn('‹', 'Quay lại (Back)', () => triggerHardwareKey('BACK'));
  const btnHome = makePipTopBtn('○', 'Màn hình chính (Home)', () => triggerHardwareKey('HOME'));
  const btnRecents = makePipTopBtn('▢', 'Đa nhiệm (Recents)', () => triggerHardwareKey('APP_SWITCH'));
  pipOledBtnEl = makePipTopBtn('☾', 'Tắt / Bật màn hình ĐT (Alt+O)', () => togglePhysicalDisplayPower());
  pipNotifBtnEl = makePipTopBtn('🔔', 'Đồng bộ thông báo S26 lên Chromebook', () => toggleNotificationMirror());
  const btnReturn = makePipTopBtn('↗', 'Thu về tab chính (Alt+M)', () => closeMiniPip());
  topBar.append(btnBack, btnHome, btnRecents, pipOledBtnEl, pipNotifBtnEl, btnReturn);
  syncPipActionButtons();

  const pipDropEl = win.document.createElement('div');
  pipDropEl.className = 'pip-drop-overlay';
  pipDropEl.innerHTML = `<div>Thả tệp để gửi sang S26</div><div class="pip-drop-sub">Ảnh, video, tài liệu hoặc .APK</div>`;

  let pipDragDepth = 0;
  shell.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    pipDragDepth += 1;
    pipDropEl.classList.add('is-visible');
  });
  shell.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  shell.addEventListener('dragleave', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    pipDragDepth = Math.max(0, pipDragDepth - 1);
    if (pipDragDepth === 0) pipDropEl.classList.remove('is-visible');
  });
  shell.addEventListener('drop', (e) => {
    e.preventDefault();
    pipDragDepth = 0;
    pipDropEl.classList.remove('is-visible');
    if (e.dataTransfer?.files?.length) {
      showPipHud('Đang gửi tệp sang S26...');
      uploadFilesToPhone(e.dataTransfer.files);
    }
  });

  shell.append(topZone, topBar, pipDropEl);

  win.document.body.appendChild(shell);

  dom.appShell?.classList.remove('is-mini-mode');
  clearTimeout(cursorIdleTimer);
  setCursorIdle(false);
  client.setRenderWindow(win);
  if (state.demoMode) demo.syncRenderWindow();

  const RO = win.ResizeObserver || window.ResizeObserver;
  if (RO) {
    pipResizeObserver = new RO(() => updateFullscreenLayout());
    pipResizeObserver.observe(shell);
  }
  win.addEventListener('resize', () => updateFullscreenLayout());
  win.addEventListener('focus', () => setTimeout(focusPhoneKeyboard, 30));
  win.addEventListener('keydown', handlePipShortcutKeyDown, true);
  win.addEventListener('keydown', (e) => handleDoubleBExitMini(e), true);
  win.addEventListener('keydown', (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyM' || e.key === 'm' || e.key === 'M')) {
      e.preventDefault();
      closeMiniPip();
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyV' || e.key === 'v' || e.key === 'V')) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) toggleVideoKeysMode();
      return;
    }
    handleGlobalPhoneAutoCaptureKeyDown(e);
  });
  win.addEventListener('paste', handlePhonePasteEvent);
  win.addEventListener('pointerup', (e) => {
    lastPointerType = e.pointerType || 'mouse';
    if (e.target.closest?.('.pip-bar, .pip-top-bar, .pip-rotate-btn')) return;
    scheduleFocusedPackageWarm(180);
    if (pendingPipOrientationResize) {
      applyPendingPipOrientationResize();
    }
    if (e.pointerType === 'touch') {
      if (win.document.activeElement === dom.imeProxy) dom.imeProxy.blur();
      return;
    }
    setTimeout(focusPhoneKeyboard, 10);
  });
  win.addEventListener('pagehide', () => restoreFromMiniPip());

  updateFullscreenLayout();
  if (snapshot) client.repaintFromCanvas(snapshot);
  win.requestAnimationFrame(() => {
    updateFullscreenLayout();
    if (snapshot) client.repaintFromCanvas(snapshot);
  });
  setTimeout(() => {
    if (isPipActive()) {
      updateFullscreenLayout();
      if (snapshot) client.repaintFromCanvas(snapshot);
      const cur = getCurrentVideoSize();
      syncPipWindowOrientation(cur.w, cur.h, { forceIfMismatched: true });
    }
  }, 80);
  setTimeout(focusPhoneKeyboard, 60);
  toast('Đã tách khung điện thoại nổi (đóng cửa sổ hoặc Alt+M để thu về tab).', 'ok');
}

async function toggleMiniMode(forceState) {
  if (!dom.appShell) return;
  const next = typeof forceState === 'boolean' ? forceState : !isMiniModeActive();
  if (!next) {
    if (isPipActive()) closeMiniPip();
    dom.appShell.classList.remove('is-mini-mode');
    clearTimeout(fsHudHideTimer);
    clearTimeout(cursorIdleTimer);
    setCursorIdle(false);
    dom.fsHud?.classList.remove('is-hidden');
    updateFullscreenLayout();
    requestAnimationFrame(() => updateFullscreenLayout());
    return;
  }

  if ('documentPictureInPicture' in window && typeof window.documentPictureInPicture?.requestWindow === 'function') {
    try {
      await openMiniPip();
      return;
    } catch (err) {
      console.warn('[PiP fallback to inline mini mode]', err);
      toast('Không mở được cửa sổ nổi PiP — đang dùng Chế độ Gọn trong tab.', 'ok');
    }
  }

  dom.appShell.classList.toggle('is-mini-mode', true);
  updateFullscreenLayout();
  requestAnimationFrame(() => updateFullscreenLayout());
  showFsHudTemporarily(2000);
  toast('Chế độ Gọn — bấm vạch mảnh mép trên hoặc nhấn Alt+H để mở thanh điều khiển (Esc / Alt+M để thoát).', 'ok');
}

window.addEventListener('beforeunload', () => {
  if (isPipActive()) closeMiniPip();
});

function resolveDexDisplaySpec() {
  const pref = state.options.dexRes || '1920x1080/240';
  if (pref !== 'auto') return pref;
  // Auto-calculate clean even-aligned resolution matching current browser viewport (max 1920x1080)
  const vw = Math.max(800, window.innerWidth || 1366);
  const vh = Math.max(480, window.innerHeight || 768);
  const scale = Math.min(1920 / vw, 1080 / vh, 1.5);
  const w = Math.max(800, Math.round((vw * scale) / 8) * 8);
  const h = Math.max(480, Math.round((vh * scale) / 8) * 8);
  const dpi = w <= 1440 ? 160 : 220;
  return `${w}x${h}/${dpi}`;
}

function toggleDexMode(forceState) {
  const turningOn = typeof forceState === 'boolean' ? forceState : !state.options.newDisplay;
  if (turningOn && state.macosMode) {
    state.macosMode = false;
    macDesktop?.onExit();
  }
  state.options.newDisplay = turningOn ? resolveDexDisplaySpec() : '';
  saveStreamSettings();
  updateFullscreenLayout();
  if (state.connected) {
    toast(
      turningOn
        ? `Đang mở Màn hình rời DeX (${state.options.newDisplay}) — độc lập với màn hình S26!`
        : 'Đang thoát Màn hình rời DeX về màn hình chính S26...',
      'ok'
    );
    reconnectWithNewSettings();
  } else {
    toast(
      turningOn
        ? `Đã bật chế độ DeX (${state.options.newDisplay}) — bấm Kết nối để mở màn hình rời!`
        : 'Đã tắt chế độ DeX.',
      'ok'
    );
  }
}

function toggleMacOsMode(forceState) {
  const turningOn = typeof forceState === 'boolean' ? forceState : !state.macosMode;
  if (turningOn && state.options.newDisplay) {
    state.options.newDisplay = '';
    saveStreamSettings();
  }
  if (!state.connected && !state.demoMode) {
    state.macosMode = turningOn;
    updateFullscreenLayout();
    toast(
      turningOn
        ? 'Đã bật sẵn chế độ MacBook Desktop — kết nối USB-C, Wi-Fi hoặc Mô phỏng để dùng!'
        : 'Đã tắt chế độ MacBook Desktop.',
      'ok'
    );
    return;
  }

  state.macosMode = turningOn;
  updateFullscreenLayout();
  if (turningOn) {
    macDesktop?.onEnter();
    toast('Đã bật MacBook Desktop — bấm app trên Dock hoặc Launchpad để mở cửa sổ độc lập!', 'ok');
  } else {
    macDesktop?.onExit();
    toast('Đã thoát MacBook Desktop về giao diện điện thoại.', 'ok');
  }
}

dom.hwFullscreen?.addEventListener('click', toggleFullscreen);
dom.btnFullscreenTop?.addEventListener('click', toggleFullscreen);
dom.btnMiniTop?.addEventListener('click', () => toggleMiniMode());
dom.btnDexTop?.addEventListener('click', () => toggleDexMode());
dom.fsDex?.addEventListener('click', () => {
  toggleDexMode();
  showFsHudTemporarily(2500);
});
dom.btnMacTop?.addEventListener('click', () => toggleMacOsMode());
dom.fsMac?.addEventListener('click', () => {
  toggleMacOsMode();
  showFsHudTemporarily(2500);
});
dom.hwVideoKeys?.addEventListener('click', () => {
  dom.hwVideoKeys.blur();
  toggleVideoKeysMode();
});
dom.fsVideoKeys?.addEventListener('click', () => {
  dom.fsVideoKeys.blur();
  toggleVideoKeysMode();
  showFsHudTemporarily(2500);
});
dom.btnVideoBadgeOff?.addEventListener('click', () => {
  dom.btnVideoBadgeOff.blur();
  toggleVideoKeysMode(false);
});
dom.btnVideoPinInline?.addEventListener('click', (e) => {
  e.stopPropagation();
  dom.btnVideoPinInline.blur();
  startPickingVideoPausePoint();
});
dom.fsExit?.addEventListener('click', () => {
  if (isFullscreenActive()) {
    document.exitFullscreen?.().catch(() => {});
  } else if (isMiniModeActive()) {
    toggleMiniMode(false);
  }
});

dom.btnRatioTop?.addEventListener('click', () => toggleRatioPopover());
dom.fsFitMode?.addEventListener('click', () => toggleRatioPopover());
dom.ratioPopClose?.addEventListener('click', () => toggleRatioPopover(false));

dom.ratioChips?.addEventListener('click', (e) => {
  const btn = e.target.closest('.ratio-chip');
  if (!btn) return;
  const mode = btn.dataset.ratioMode;
  if (!FS_MODES.includes(mode)) return;
  const { w, h } = getCurrentVideoSize();
  const isLandscape = w > h;
  const cfg = getDisplayConfig(isLandscape);
  cfg.mode = mode;
  saveDisplayConfig(isLandscape, cfg);
  updateFullscreenLayout();
});

function bindRatioSlider(inputEl, prop) {
  inputEl?.addEventListener('input', () => {
    const { w, h } = getCurrentVideoSize();
    const isLandscape = w > h;
    const cfg = getDisplayConfig(isLandscape);
    cfg[prop] = Number(inputEl.value);
    saveDisplayConfig(isLandscape, cfg);
    updateFullscreenLayout();
  });
}
bindRatioSlider(dom.ratioZoom, 'zoom');
bindRatioSlider(dom.ratioSx, 'scaleX');
bindRatioSlider(dom.ratioSy, 'scaleY');

dom.ratioReset?.addEventListener('click', () => {
  const { w, h } = getCurrentVideoSize();
  const isLandscape = w > h;
  saveDisplayConfig(isLandscape, { mode: 'fit', zoom: 100, scaleX: 100, scaleY: 100 });
  updateFullscreenLayout();
  toast('Đã đặt lại tỉ lệ về mặc định (100%).', 'ok');
});

dom.fsBack?.addEventListener('click', () => dom.hwBack?.click());
dom.fsHome?.addEventListener('click', () => dom.hwHome?.click());
dom.fsRecents?.addEventListener('click', () => dom.hwRecents?.click());
dom.fsRotate?.addEventListener('click', () => {
  dom.hwRotate?.click();
  showFsHudTemporarily(2800);
});
dom.fsOled?.addEventListener('click', () => {
  dom.hwOled?.click();
  setTimeout(() => dom.fsOled?.classList.toggle('is-oled-off', !state.displayPowerOn), 120);
  showFsHudTemporarily(2500);
});

document.addEventListener('fullscreenchange', () => {
  lastFullscreenVKeyAt = 0;
  updateFullscreenLayout();
  requestAnimationFrame(() => updateFullscreenLayout());
  setTimeout(() => updateFullscreenLayout(), 160);
  setTimeout(() => updateFullscreenLayout(), 360);
  if (isFullscreenActive()) {
    showFsHudTemporarily(2000);
    setTimeout(focusPhoneKeyboard, 80);
  } else {
    clearTimeout(fsHudHideTimer);
    dom.fsHud?.classList.remove('is-hidden');
  }
});

// Observe actual .stage-area dimension changes (fullscreen animations, drawer collapse, Chromebook fold)
if (typeof ResizeObserver !== 'undefined' && dom.stageArea) {
  const stageRo = new ResizeObserver(() => {
    updateFullscreenLayout();
  });
  stageRo.observe(dom.stageArea);
}

let autoOrientOnFold = localStorage.getItem('linhbridge_auto_orient_fold') !== 'false';
let lastCbPortrait = null;
let lastAutoRotateTs = 0;

function syncAutoOrientUi() {
  if (!dom.fsAutoOrient) return;
  dom.fsAutoOrient.classList.toggle('is-accent', autoOrientOnFold);
}
syncAutoOrientUi();

function handleChromebookOrientationChange(fromUserAction = false) {
  const vw = window.innerWidth || screen.width;
  const vh = window.innerHeight || screen.height;
  if (!vw || !vh) return;
  const cbIsPortrait = vh > vw;

  dom.appShell?.classList.toggle('is-tablet-portrait', cbIsPortrait);

  // When Chromebook is folded vertically into Tablet Portrait mode:
  if (cbIsPortrait && lastCbPortrait !== true) {
    // Auto-collapse right drawer so the vertical phone fills the vertical Chromebook
    if (!dom.appShell?.classList.contains('drawer-collapsed')) {
      dom.appShell?.classList.add('drawer-collapsed');
      dom.btnToggleDrawer?.classList.remove('is-active');
    }

    // If phone is currently Landscape, auto-rotate it to Portrait to match the folded Chromebook!
    if (autoOrientOnFold && (state.connected || state.demoMode)) {
      const { w, h } = getCurrentVideoSize();
      const now = Date.now();
      if (w > h && now - lastAutoRotateTs > 1500) {
        lastAutoRotateTs = now;
        if (state.demoMode) demo.rotate();
        else client.sendJson({ type: 'rotate' });
        if (!fromUserAction) {
          toast('Đã phát hiện gập Chromebook dọc → tự xoay điện thoại theo chiều dọc!', 'ok');
        }
      }
    }
  }

  lastCbPortrait = cbIsPortrait;
  if (isFullscreenActive()) {
    updateFullscreenLayout();
  }
}

dom.fsHandle?.addEventListener('click', () => {
  toggleFsHud();
});

dom.fsAutoOrient?.addEventListener('click', () => {
  autoOrientOnFold = !autoOrientOnFold;
  localStorage.setItem('linhbridge_auto_orient_fold', String(autoOrientOnFold));
  syncAutoOrientUi();
  toast(
    autoOrientOnFold
      ? 'Bật tự xoay dọc theo Chromebook khi gập máy'
      : 'Tắt tự xoay theo Chromebook (xoay thủ công)',
    'ok'
  );
  if (autoOrientOnFold) {
    lastCbPortrait = null;
    handleChromebookOrientationChange(true);
  }
  showFsHudTemporarily(2800);
});

window.addEventListener('resize', () => {
  handleChromebookOrientationChange(false);
});

if (screen.orientation && screen.orientation.addEventListener) {
  screen.orientation.addEventListener('change', () => {
    setTimeout(() => handleChromebookOrientationChange(false), 120);
  });
}

// Initialize layout immediately if already opened in vertical folded mode
handleChromebookOrientationChange(true);

let cursorIdleTimer = null;

function setCursorIdle(idle) {
  dom.stageArea?.classList.toggle('is-cursor-idle', Boolean(idle));
}

function resetCursorIdleTimer(ms = 2200) {
  clearTimeout(cursorIdleTimer);
  setCursorIdle(false);
  if (!isHudModeActive()) return;
  cursorIdleTimer = setTimeout(() => {
    const popoverOpen = dom.ratioPopover?.classList.contains('is-open');
    const hudHovered = lastPointerType !== 'touch' && dom.fsHud?.matches(':hover');
    if (isHudModeActive() && !popoverOpen && !hudHovered) {
      setCursorIdle(true);
    }
  }, ms);
}

dom.stageArea?.addEventListener('pointermove', () => {
  if (!isHudModeActive()) {
    if (dom.stageArea.classList.contains('is-cursor-idle')) {
      clearTimeout(cursorIdleTimer);
      setCursorIdle(false);
    }
    return;
  }
  resetCursorIdleTimer(2200);
});

dom.stageArea?.addEventListener('pointerdown', () => {
  if (isHudModeActive()) resetCursorIdleTimer(2200);
  else if (dom.stageArea.classList.contains('is-cursor-idle')) {
    clearTimeout(cursorIdleTimer);
    setCursorIdle(false);
  }
});

document.addEventListener('fullscreenchange', () => {
  if (isHudModeActive()) resetCursorIdleTimer(2200);
  else {
    clearTimeout(cursorIdleTimer);
    setCursorIdle(false);
  }
});

dom.fsHud?.addEventListener('pointerenter', () => {
  if (!isFsHudVisible()) return;
  clearTimeout(fsHudHideTimer);
  clearTimeout(cursorIdleTimer);
  setCursorIdle(false);
});

dom.fsHud?.addEventListener('pointerleave', () => {
  if (!isFsHudVisible()) return;
  showFsHudTemporarily(1200);
  resetCursorIdleTimer(2200);
});

const DOUBLE_V_EXIT_MS = 380;
let lastFullscreenVKeyAt = 0;

window.addEventListener('keydown', (e) => {
  if (!dom.stageArea) {
    lastFullscreenVKeyAt = 0;
    return;
  }
  const activeDoc = getActiveDocument();
  if (isTypingInWebUi(e.target) || isTypingInWebUi(activeDoc.activeElement) || activeDoc.querySelector('dialog[open]')) {
    lastFullscreenVKeyAt = 0;
    return;
  }
  if (e.code !== 'KeyV' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) {
    lastFullscreenVKeyAt = 0;
    return;
  }
  const now = performance.now();
  if (lastFullscreenVKeyAt > 0 && now - lastFullscreenVKeyAt <= DOUBLE_V_EXIT_MS) {
    lastFullscreenVKeyAt = 0;
    e.preventDefault();
    e.stopPropagation();
    suppressImeUntil = Date.now() + 160;
    isComposingIme = false;
    resetImeBuffer();
    if (getActiveDocument().activeElement === dom.imeProxy) dom.imeProxy.blur();
    const wasFullscreen = Boolean(document.fullscreenElement);
    toggleFullscreen();
    toast(wasFullscreen ? 'Đã thoát toàn màn hình (ấn V ×2)' : 'Đã bật toàn màn hình (ấn V ×2)', 'ok');
    return;
  }
  lastFullscreenVKeyAt = now;
}, true);

let lastMiniBKeyAt = 0;

function handleDoubleBExitMini(e) {
  const inMini = isMiniModeActive() || isPipActive();
  if (e.code !== 'KeyB' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) {
    lastMiniBKeyAt = 0;
    return;
  }
  if (!inMini) {
    const activeDoc = getActiveDocument();
    if (
      !dom.stageArea ||
      isTypingInWebUi(e.target) ||
      isTypingInWebUi(activeDoc.activeElement) ||
      activeDoc.querySelector('dialog[open]')
    ) {
      lastMiniBKeyAt = 0;
      return;
    }
  }
  const now = performance.now();
  if (lastMiniBKeyAt > 0 && now - lastMiniBKeyAt <= DOUBLE_V_EXIT_MS) {
    lastMiniBKeyAt = 0;
    e.preventDefault();
    e.stopPropagation();
    suppressImeUntil = Date.now() + 160;
    isComposingIme = false;
    resetImeBuffer();
    if (getActiveDocument().activeElement === dom.imeProxy) dom.imeProxy.blur();
    toggleMiniMode(!inMini);
    toast(inMini ? 'Đã thoát chế độ Gọn (ấn B ×2)' : 'Đã bật chế độ Gọn (ấn B ×2)', 'ok');
    return;
  }
  lastMiniBKeyAt = now;
}

window.addEventListener('keydown', handleDoubleBExitMini, true);

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.pickingVideoPausePoint) {
    e.preventDefault();
    stopPickingVideoPausePoint();
    toast('Đã hủy chọn vị trí nút Tạm dừng.', 'ok');
    return;
  }
  if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyF' || e.key === 'f' || e.key === 'F')) {
    e.preventDefault();
    toggleFullscreen();
  } else if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyM' || e.key === 'm' || e.key === 'M')) {
    e.preventDefault();
    toggleMiniMode();
  } else if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyV' || e.key === 'v' || e.key === 'V')) {
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) toggleVideoKeysMode();
  } else if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyH' || e.key === 'h' || e.key === 'H')) {
    if (isHudModeActive()) {
      e.preventDefault();
      toggleFsHud();
    }
  } else if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyO' || e.key === 'o' || e.key === 'O')) {
    e.preventDefault();
    togglePhysicalDisplayPower();
  } else if (e.key === 'Escape' && isMiniModeActive() && !isFullscreenActive()) {
    e.preventDefault();
    toggleMiniMode(false);
  }
});

const AUDIO_MODES = ['pc', 'phone', 'both'];
const AUDIO_MODE_LABELS = {
  pc: 'Loa PC',
  phone: 'Loa S26',
  both: 'Cả 2',
};

let audioApplyTimer = null;
function scheduleAudioModeApply(delay = 600) {
  clearTimeout(audioApplyTimer);
  audioApplyTimer = setTimeout(() => {
    audioApplyTimer = null;
    if (!state.connected || state.connecting) return; // 'connected' handler will re-check
    if (state.options.audioMode !== state.streamAudioMode) reconnectWithNewSettings();
  }, delay);
}

function syncAudioModeUi() {
  const mode = AUDIO_MODES.includes(state.options.audioMode) ? state.options.audioMode : 'pc';
  state.options.audioMode = mode;
  state.options.audio = mode !== 'phone';
  state.options.audioDup = mode === 'both';
  state.audioMuted = mode === 'phone';
  client.setAudioMuted(state.audioMuted);

  const labelEl = $('audio-mode-label');
  if (labelEl) labelEl.textContent = AUDIO_MODE_LABELS[mode];
  dom.btnAudioToggle?.classList.toggle('is-active', mode !== 'phone');
  if (dom.iconAudioOn) dom.iconAudioOn.style.display = mode === 'phone' ? 'none' : '';
  if (dom.iconAudioOff) dom.iconAudioOff.style.display = mode === 'phone' ? '' : 'none';
  if (dom.setAudio) dom.setAudio.checked = state.options.audio;
  macDesktop?.syncState();
}

dom.btnAudioToggle.addEventListener('click', () => {
  const cur = AUDIO_MODES.includes(state.options.audioMode) ? state.options.audioMode : 'pc';
  const next = AUDIO_MODES[(AUDIO_MODES.indexOf(cur) + 1) % AUDIO_MODES.length];
  state.options.audioMode = next;
  syncAudioModeUi();
  saveStreamSettings();
  const msgMap = {
    pc: 'Âm thanh: Phát ra loa máy tính (S26 im tiếng)',
    phone: 'Âm thanh: Trả về loa / tai nghe của S26 (máy tính im)',
    both: 'Âm thanh: Phát đồng thời cả S26 & máy tính',
  };
  toast(msgMap[next], 'ok');
  scheduleAudioModeApply();
});

dom.btnToggleDrawer.addEventListener('click', () => {
  const collapsed = dom.appShell.classList.toggle('drawer-collapsed');
  dom.btnToggleDrawer.classList.toggle('is-active', !collapsed);
});

// ==========================================================================
// Drawer Tabs & Settings Sync
// ==========================================================================

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
      b.setAttribute('aria-selected', String(b === btn));
    });
    document.querySelectorAll('.tab-pane').forEach((p) => {
      p.classList.toggle('active', p.id === `pane-${target}`);
    });
    if (target === 'apps' && state.apps.length === 0 && (state.connected || state.selectedSerial)) {
      loadAppsList();
    }
  });
});

const STREAM_SETTINGS_KEY = 'lb_stream_settings_v1';

const VIDEO_SPACE_MODES = ['auto', 'tap-center', 'wake-center', 'media-key', 'key-space', 'custom'];

function saveStreamSettings() {
  try {
    localStorage.setItem(STREAM_SETTINGS_KEY, JSON.stringify({
      preset: dom.presetSelect?.value || 'balanced60',
      maxSize: state.options.maxSize,
      maxFps: state.options.maxFps,
      bitRate: state.options.bitRate,
      videoCodec: state.options.videoCodec,
      newDisplay: state.options.newDisplay || '',
      dexRes: state.options.dexRes || '1920x1080/240',
      videoSpaceMode: state.options.videoSpaceMode || 'auto',
      audio: state.options.audio,
      audioDup: state.options.audioDup,
      audioMode: state.options.audioMode || 'pc',
      turnScreenOff: state.options.turnScreenOff,
      stayAwake: state.options.stayAwake,
      rightClickBack: state.options.rightClickBack,
    }));
  } catch {}
}

function loadSavedStreamSettings() {
  try {
    const raw = localStorage.getItem(STREAM_SETTINGS_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved.maxSize !== undefined && !Number.isNaN(Number(saved.maxSize))) {
      state.options.maxSize = Number(saved.maxSize);
    }
    if (saved.maxFps) state.options.maxFps = Number(saved.maxFps);
    if (saved.bitRate) state.options.bitRate = Number(saved.bitRate);
    if (saved.videoCodec === 'h264' || saved.videoCodec === 'h265' || saved.videoCodec === 'av1') {
      state.options.videoCodec = saved.videoCodec;
    }
    if (typeof saved.dexRes === 'string' && saved.dexRes) {
      state.options.dexRes = saved.dexRes;
    }
    if (typeof saved.videoSpaceMode === 'string' && VIDEO_SPACE_MODES.includes(saved.videoSpaceMode)) {
      state.options.videoSpaceMode = saved.videoSpaceMode;
    }
    if (typeof saved.newDisplay === 'string') {
      state.options.newDisplay = saved.newDisplay;
    }
    if (AUDIO_MODES.includes(saved.audioMode)) {
      state.options.audioMode = saved.audioMode;
      state.options.audio = saved.audioMode !== 'phone';
      state.options.audioDup = saved.audioMode === 'both';
    } else if (typeof saved.audio === 'boolean') {
      state.options.audio = saved.audio;
      state.options.audioMode = saved.audio ? 'pc' : 'phone';
      state.options.audioDup = false;
    }
    if (typeof saved.turnScreenOff === 'boolean') state.options.turnScreenOff = saved.turnScreenOff;
    if (typeof saved.stayAwake === 'boolean') state.options.stayAwake = saved.stayAwake;
    if (typeof saved.rightClickBack === 'boolean') state.options.rightClickBack = saved.rightClickBack;
    if (saved.preset && dom.presetSelect && PRESETS[saved.preset]) {
      dom.presetSelect.value = saved.preset;
    }
  } catch {}
}

function syncSettingsFormFromState() {
  if (dom.setMaxSize) dom.setMaxSize.value = String(state.options.maxSize);
  if (dom.setFps) dom.setFps.value = String(state.options.maxFps);
  const mbps = Math.max(2, Math.min(24, Math.round((state.options.bitRate || 8_000_000) / 1_000_000)));
  if (dom.setBitrate) dom.setBitrate.value = String(mbps);
  if (dom.setBitrateVal) dom.setBitrateVal.textContent = `${mbps} Mbps`;
  if (dom.setCodec) dom.setCodec.value = state.options.videoCodec;
  if (dom.setDexRes) dom.setDexRes.value = state.options.dexRes || '1920x1080/240';
  if (dom.setVideoSpaceMode) dom.setVideoSpaceMode.value = state.options.videoSpaceMode || 'auto';
  syncAudioModeUi();
  if (dom.setScreenOff) dom.setScreenOff.checked = Boolean(state.options.turnScreenOff);
  if (dom.setStayAwake) dom.setStayAwake.checked = Boolean(state.options.stayAwake);
  if (dom.setRightBack) dom.setRightBack.checked = Boolean(state.options.rightClickBack);
  const dexOn = Boolean(state.options.newDisplay);
  const macBtnOn = Boolean(state.macosMode);
  dom.btnDexTop?.classList.toggle('is-active', dexOn);
  dom.fsDex?.classList.toggle('is-accent', dexOn);
  dom.btnMacTop?.classList.toggle('is-active', macBtnOn);
  dom.fsMac?.classList.toggle('is-accent', macBtnOn);
}

function readSettingsFromForm() {
  state.options.maxSize = Number(dom.setMaxSize.value);
  state.options.maxFps = Number(dom.setFps.value);
  state.options.bitRate = Number(dom.setBitrate.value) * 1_000_000;
  if (dom.setCodec) {
    state.options.videoCodec = normalizeVideoCodec(dom.setCodec.value);
    localStorage.setItem('lb_video_codec', state.options.videoCodec);
  }
  if (dom.setDexRes) {
    state.options.dexRes = dom.setDexRes.value || '1920x1080/240';
    localStorage.setItem('lb_dex_res', state.options.dexRes);
    if (state.options.newDisplay) {
      state.options.newDisplay = resolveDexDisplaySpec();
    }
  }
  if (dom.setVideoSpaceMode && VIDEO_SPACE_MODES.includes(dom.setVideoSpaceMode.value)) {
    state.options.videoSpaceMode = dom.setVideoSpaceMode.value;
    localStorage.setItem('lb_video_space_mode', state.options.videoSpaceMode);
  }
  const wantAudio = dom.setAudio.checked;
  if (!wantAudio) {
    state.options.audioMode = 'phone';
  } else if (state.options.audioMode === 'phone') {
    state.options.audioMode = 'pc';
  }
  syncAudioModeUi();
  state.options.turnScreenOff = dom.setScreenOff.checked;
  state.options.stayAwake = dom.setStayAwake.checked;
  state.options.rightClickBack = dom.setRightBack.checked;
  if (dom.setTouchSwipe) state.options.touchSwipeScroll = dom.setTouchSwipe.checked;
  if (dom.setInvertSwipe) state.options.invertTouchSwipe = dom.setInvertSwipe.checked;
  saveStreamSettings();
}

loadSavedStreamSettings();
syncSettingsFormFromState();

(async () => {
  if (state.options.videoCodec === 'h264' || state.options.videoCodec === 'h265') {
    const h264Ok = await ScrcpyWebClient.isH264Supported();
    if (!h264Ok && (await ScrcpyWebClient.isAv1Supported())) {
      state.options.videoCodec = 'av1';
      if (dom.setCodec) dom.setCodec.value = 'av1';
      appendLog('sys', '[Codec] Trình duyệt không hỗ trợ H.264 — tự động chọn AV1.');
    }
  }
})();

[dom.setMaxSize, dom.setFps, dom.setBitrate, dom.setAudio, dom.setScreenOff, dom.setStayAwake].forEach((el) => {
  el?.addEventListener('change', () => readSettingsFromForm());
});

if (dom.setDexRes) {
  dom.setDexRes.addEventListener('change', () => {
    readSettingsFromForm();
    if (state.connected && state.options.newDisplay) {
      toast(`Đang đổi độ phân giải DeX sang ${state.options.newDisplay}...`, 'ok');
      reconnectWithNewSettings();
    } else {
      toast(`Đã lưu độ phân giải DeX: ${state.options.dexRes}`, 'ok');
    }
  });
}

dom.setVideoSpaceMode?.addEventListener('change', () => {
  const mode = dom.setVideoSpaceMode.value;
  if (mode === 'custom' && !state.videoPausePoint) {
    startPickingVideoPausePoint();
    return;
  }
  readSettingsFromForm();
  toast('Đã cập nhật cách hoạt động phím Space cho Phím Video.', 'ok');
});

dom.btnPickVideoPause?.addEventListener('click', () => {
  dom.btnPickVideoPause.blur();
  startPickingVideoPausePoint();
});

if (dom.setCodec) {
  dom.setCodec.value = state.options.videoCodec;
  dom.setCodec.addEventListener('change', async () => {
    readSettingsFromForm();
    if (dom.setCodec.value === 'h265') {
      const ok = await ScrcpyWebClient.isHevcSupported();
      if (!ok) {
        toast('Chrome trên máy này báo chưa hỗ trợ giải mã phần cứng H.265 — nếu bị màn hình đen hãy đổi lại H.264.', 'warn');
      } else {
        toast('Chromebook hỗ trợ giải mã phần cứng H.265! Bấm "Áp dụng cài đặt" để dùng.', 'ok');
      }
    } else if (dom.setCodec.value === 'av1') {
      const ok = await ScrcpyWebClient.isAv1Supported();
      if (!ok) {
        toast('Trình duyệt trên máy này báo chưa hỗ trợ giải mã AV1 — nếu bị màn hình đen hãy đổi lại H.264.', 'warn');
      } else {
        toast('Trình duyệt hỗ trợ giải mã AV1! Bấm "Áp dụng cài đặt" để dùng.', 'ok');
      }
    }
  });
}

if (dom.setTouchSwipe) {
  dom.setTouchSwipe.checked = state.options.touchSwipeScroll;
  dom.setTouchSwipe.addEventListener('change', () => {
    state.options.touchSwipeScroll = dom.setTouchSwipe.checked;
    localStorage.setItem('lb_touch_swipe', String(state.options.touchSwipeScroll));
  });
}

if (dom.setInvertSwipe) {
  dom.setInvertSwipe.checked = state.options.invertTouchSwipe;
  dom.setInvertSwipe.addEventListener('change', () => {
    state.options.invertTouchSwipe = dom.setInvertSwipe.checked;
    localStorage.setItem('lb_invert_swipe', String(state.options.invertTouchSwipe));
  });
}

dom.setBitrate.addEventListener('input', () => {
  dom.setBitrateVal.textContent = `${dom.setBitrate.value} Mbps`;
});

dom.setRightBack.addEventListener('change', () => {
  state.options.rightClickBack = dom.setRightBack.checked;
  saveStreamSettings();
});

function reconnectWithNewSettings() {
  if (!state.connected) return;
  if (state.mode === 'webusb') connectWebUsbDirect(true);
  else if (state.mode === 'bridge') startBridgeStream(true);
}

dom.presetSelect.addEventListener('change', () => {
  const p = PRESETS[dom.presetSelect.value];
  if (!p) return;
  dom.setMaxSize.value = String(p.maxSize);
  dom.setFps.value = String(p.maxFps);
  dom.setBitrate.value = String(Math.round(p.bitRate / 1_000_000));
  dom.setBitrateVal.textContent = `${dom.setBitrate.value} Mbps`;
  if (typeof p.dex === 'boolean') {
    state.options.newDisplay = p.dex ? resolveDexDisplaySpec() : '';
  }
  if (typeof p.macos === 'boolean') {
    state.macosMode = p.macos;
    if (p.macos) state.options.newDisplay = '';
  }
  if (typeof p.turnScreenOff === 'boolean' && dom.setScreenOff) {
    dom.setScreenOff.checked = p.turnScreenOff;
  }
  if (p.videoCodec && dom.setCodec) {
    dom.setCodec.value = p.videoCodec;
  }
  if (p.audioMode && AUDIO_MODES.includes(p.audioMode)) {
    state.options.audioMode = p.audioMode;
    state.options.audio = p.audioMode !== 'phone';
    state.options.audioDup = p.audioMode === 'both';
    if (dom.setAudio) dom.setAudio.checked = state.options.audio;
  }
  readSettingsFromForm();
  syncSettingsFormFromState();
  updateFullscreenLayout();
  if (state.connected || state.demoMode) {
    if (typeof p.macos === 'boolean') {
      if (p.macos) macDesktop?.onEnter();
      else macDesktop?.onExit();
    }
    if (state.connected && !state.macosMode) {
      toast('Đang áp dụng cấu hình Profile mới...', 'ok');
      reconnectWithNewSettings();
    }
  }
});

dom.btnApplySettings.addEventListener('click', () => {
  readSettingsFromForm();
  if (state.connected) {
    reconnectWithNewSettings();
    toast('Đã áp dụng cài đặt & tải lại luồng', 'ok');
  } else {
    toast('Đã lưu cài đặt cho lần kết nối tiếp theo', 'ok');
  }
});

dom.setBridgeUrl.value = getBridgeBase() || location.origin;
dom.btnSaveBridge.addEventListener('click', () => {
  const val = dom.setBridgeUrl.value.trim().replace(/\/+$/, '');
  if (!val || val === location.origin) localStorage.removeItem('lb_bridge_url');
  else localStorage.setItem('lb_bridge_url', val);
  refreshDevices();
  toast('Đã lưu địa chỉ Wi-Fi Bridge', 'ok');
});

// ==========================================================================
// Direct Client-Side Touch/Swipe Injector (works on both WebUSB & Bridge!)
// ==========================================================================

async function injectTapDirect(x, y) {
  const w = client.width || dom.canvas.width;
  const h = client.height || dom.canvas.height;
  client.sendBinary(encodeTouchEvent({ action: MOTION_ACTION.DOWN, x, y, screenWidth: w, screenHeight: h, pressure: 1 }));
  await new Promise((r) => setTimeout(r, 25));
  client.sendBinary(encodeTouchEvent({ action: MOTION_ACTION.UP, x, y, screenWidth: w, screenHeight: h, pressure: 0 }));
}

async function injectSwipeDirect(x1, y1, x2, y2, durationMs = 260) {
  const w = client.width || dom.canvas.width;
  const h = client.height || dom.canvas.height;
  const steps = Math.max(4, Math.min(30, Math.round(durationMs / 16)));
  const stepMs = Math.max(8, Math.round(durationMs / steps));
  client.sendBinary(encodeTouchEvent({ action: MOTION_ACTION.DOWN, x: x1, y: y1, screenWidth: w, screenHeight: h, pressure: 1 }));
  for (let i = 1; i <= steps; i++) {
    await new Promise((r) => setTimeout(r, stepMs));
    const t = i / steps;
    client.sendBinary(
      encodeTouchEvent({
        action: MOTION_ACTION.MOVE,
        x: x1 + (x2 - x1) * t,
        y: y1 + (y2 - y1) * t,
        screenWidth: w,
        screenHeight: h,
        pressure: 1,
      })
    );
  }
  client.sendBinary(encodeTouchEvent({ action: MOTION_ACTION.UP, x: x2, y: y2, screenWidth: w, screenHeight: h, pressure: 0 }));
}

// ==========================================================================
// Command Console & Macro Engine (supports WebUSB, Wi-Fi Bridge & Demo!)
// ==========================================================================

const HELP_TEXT = [
  'Các lệnh điều khiển nhanh (< 5ms trên cả WebUSB & Wi-Fi):',
  '  tap <x> <y>                    Chạm tọa độ (x, y)',
  '  swipe <x1> <y1> <x2> <y2> [ms] Vuốt từ điểm 1 sang điểm 2',
  '  text <nội dung>                Nhập chữ (hỗ trợ Tiếng Việt)',
  '  key <HOME|BACK|ENTER|POWER|VOLUME_UP|VOLUME_DOWN|APP_SWITCH>',
  '  app <package>                  Mở ứng dụng (vd: app com.android.chrome)',
  '  screen <on|off>                Bật/tắt màn hình OLED vật lý trên ĐT',
  '  rotate | notif | clear         Xoay màn hình / kéo thông báo / xóa log',
  '  <lệnh adb shell bất kỳ>        Vd: dumpsys battery, wm size, pm list packages -3',
].join('\n');

async function executeCommandLine(rawLine) {
  const line = String(rawLine || '').trim();
  if (!line) return;

  const parts = line.split(/\s+/);
  const cmd = parts[0].toLowerCase();

  if (cmd === 'help' || cmd === '?') {
    appendLog('cmd', line);
    appendLog('out', HELP_TEXT);
    return;
  }
  if (cmd === 'clear' || cmd === 'cls') {
    dom.consoleOutput.innerHTML = '';
    return;
  }
  if (cmd === 'wait' || cmd === 'sleep') {
    const ms = Math.min(30000, Math.max(0, Number(parts[1]) || 300));
    appendLog('cmd', line, `${ms}ms`);
    await new Promise((r) => setTimeout(r, ms));
    return;
  }

  if (state.demoMode) {
    appendLog('cmd', line, 'demo · 1ms');
    const out = demo.runCommand(cmd, parts.slice(1), line);
    if (out) appendLog('out', out);
    return;
  }

  // Fast direct-stream commands (work on BOTH WebUSB and Bridge with <5ms latency!)
  if (state.connected) {
    const t0 = performance.now();
    if (cmd === 'tap' && parts.length >= 3) {
      await injectTapDirect(Number(parts[1]), Number(parts[2]));
      appendLog('cmd', line, `${state.mode} · ${Math.round(performance.now() - t0)}ms`);
      return;
    }
    if (cmd === 'tap_pct' && parts.length >= 3) {
      const w = client.width || dom.canvas.width || 1080;
      const h = client.height || dom.canvas.height || 2340;
      const px = Math.max(0, Math.min(1, Number(parts[1]) || 0));
      const py = Math.max(0, Math.min(1, Number(parts[2]) || 0));
      await injectTapDirect(Math.round(px * (w - 1)), Math.round(py * (h - 1)));
      appendLog('cmd', line, `${state.mode} · ${Math.round(performance.now() - t0)}ms`);
      return;
    }
    if (cmd === 'swipe_pct' && parts.length >= 5) {
      const w = client.width || dom.canvas.width || 1080;
      const h = client.height || dom.canvas.height || 2340;
      const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
      const x1 = Math.round(clamp01(parts[1]) * (w - 1));
      const y1 = Math.round(clamp01(parts[2]) * (h - 1));
      const x2 = Math.round(clamp01(parts[3]) * (w - 1));
      const y2 = Math.round(clamp01(parts[4]) * (h - 1));
      const dur = Number(parts[5]) || 260;
      await injectSwipeDirect(x1, y1, x2, y2, dur);
      appendLog('cmd', line, `${state.mode} · ${Math.round(performance.now() - t0)}ms`);
      return;
    }
    if (cmd === 'tap_text' && parts.length >= 2) {
      const query = line.slice(parts[0].length).trim().replace(/^["']|["']$/g, '').toLowerCase();
      if (!query) return;
      try {
        const uiRes = await aiBridge.handleCommand({ action: 'ui' });
        const els = uiRes?.elements || [];
        const match = els.find((el) =>
          (el.text && el.text.toLowerCase().includes(query)) ||
          (el.desc && el.desc.toLowerCase().includes(query))
        );
        if (!match) {
          appendLog('cmd', line);
          appendLog('err', `Không tìm thấy nút chứa chữ "${query}" trên màn hình.`);
          return;
        }
        const cw = client.width || dom.canvas.width || 1080;
        const ch = client.height || dom.canvas.height || 2340;
        const sx = state.options.newDisplay ? match.x : Math.round((match.x / 1080) * cw);
        const sy = state.options.newDisplay ? match.y : Math.round((match.y / 2340) * ch);
        await injectTapDirect(sx, sy);
        appendLog('cmd', line, `đã bấm "${match.text || match.desc}" (${sx}, ${sy})`);
      } catch (err) {
        appendLog('cmd', line);
        appendLog('err', `Lỗi tap_text: ${err.message}`);
      }
      return;
    }
    if (cmd === 'swipe' && parts.length >= 5) {
      await injectSwipeDirect(Number(parts[1]), Number(parts[2]), Number(parts[3]), Number(parts[4]), Number(parts[5]) || 260);
      appendLog('cmd', line, `${state.mode} · ${Math.round(performance.now() - t0)}ms`);
      return;
    }
    if (cmd === 'key' && parts.length >= 2) {
      client.sendJson({ type: 'key', keycode: parts[1] });
      appendLog('cmd', line, `${state.mode} · 1ms`);
      return;
    }
    if ((cmd === 'text' || cmd === 'paste') && parts.length >= 2) {
      sendTypedText(line.slice(cmd.length).trim());
      appendLog('cmd', line, `${state.mode} · 1ms`);
      return;
    }
    if (cmd === 'app' && parts.length >= 2) {
      client.sendJson({ type: 'start_app', package: parts[1] });
      appendLog('cmd', line, state.mode);
      return;
    }
    if (cmd === 'screen' && parts.length >= 2) {
      sendDisplayPower(parts[1].toLowerCase() === 'on');
      appendLog('cmd', line, state.mode);
      return;
    }
    if (cmd === 'rotate') {
      client.sendJson({ type: 'rotate' });
      appendLog('cmd', line, state.mode);
      return;
    }
    if (cmd === 'notif') {
      client.sendJson({ type: 'expand_notifications' });
      appendLog('cmd', line, state.mode);
      return;
    }
  }

  if (cmd === 'battery' || cmd === 'pin') {
    try {
      const out = await aiBridge.runShellAny('dumpsys battery');
      const raw = (out.stdout || '').split('\n').slice(0, 35).join('\n');
      const getNum = (key) => {
        const m = raw.match(new RegExp(`^\\s*${key}:\\s*(-?\\d+)`, 'm'));
        return m ? Number(m[1]) : null;
      };
      const getBool = (key) => new RegExp(`^\\s*${key}:\\s*true`, 'm').test(raw);
      const level = getNum('level');
      const tempRaw = getNum('temperature');
      const voltRaw = getNum('voltage');
      const status = getNum('status');
      const chargeSrc = getBool('AC powered')
        ? 'Đang sạc nhanh/AC'
        : getBool('USB powered')
          ? 'Đang sạc USB'
          : getBool('Wireless powered')
            ? 'Đang sạc không dây'
            : status === 5
              ? 'Đã đầy pin'
              : 'Đang dùng pin';
      const lines = [
        `Pin: ${level !== null ? `${level}%` : '--'} (${chargeSrc})`,
        `Nhiệt độ: ${tempRaw !== null ? `${(tempRaw / 10).toFixed(1)}°C` : '--'}`,
        `Điện áp: ${voltRaw !== null ? `${(voltRaw / 1000).toFixed(2)}V` : '--'}`,
      ];
      appendLog('cmd', 'battery', `${out.durationMs ?? 0}ms`);
      appendLog('out', lines.join('\n'));
    } catch (err) {
      appendLog('cmd', 'battery');
      appendLog('err', err.message);
    }
    return;
  }

  // Shell execution over Direct WebUSB!
  if (state.mode === 'webusb' && state.webUsbDriver) {
    try {
      const out = await state.webUsbDriver.runShell(line);
      appendLog('cmd', line, `webusb shell · ${out.durationMs}ms`);
      if (out.stdout?.trim()) appendLog('out', out.stdout.trim());
    } catch (err) {
      appendLog('cmd', line);
      appendLog('err', err.message);
    }
    return;
  }

  // Shell / fallback commands over Bridge API
  if (!state.selectedSerial) {
    appendLog('cmd', line);
    appendLog('err', 'Chưa kết nối thiết bị. Bấm "USB trực tiếp", "Wi-Fi", hoặc "Mô phỏng".');
    return;
  }

  const serialEnc = encodeURIComponent(state.selectedSerial);
  try {
    const res = await fetch(apiUrl(`/api/device/${serialEnc}/shell`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command: line }),
    });
    const data = await res.json();
    appendLog('cmd', line, `adb shell · ${data.durationMs ?? 0}ms`);
    if (data.stdout?.trim()) appendLog('out', data.stdout.trim());
    if (data.stderr?.trim()) appendLog('err', data.stderr.trim());
  } catch (err) {
    appendLog('cmd', line);
    appendLog('err', err.message);
  }
}

dom.consoleForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const cmd = dom.consoleInput.value.trim();
  if (!cmd) return;
  state.cmdHistory.push(cmd);
  state.cmdHistoryIdx = state.cmdHistory.length;
  dom.consoleInput.value = '';
  executeCommandLine(cmd);
});

dom.consoleInput.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowUp' && state.cmdHistoryIdx > 0) {
    e.preventDefault();
    dom.consoleInput.value = state.cmdHistory[--state.cmdHistoryIdx];
  } else if (e.key === 'ArrowDown') {
    if (state.cmdHistoryIdx < state.cmdHistory.length - 1) {
      e.preventDefault();
      dom.consoleInput.value = state.cmdHistory[++state.cmdHistoryIdx];
    } else {
      state.cmdHistoryIdx = state.cmdHistory.length;
      dom.consoleInput.value = '';
    }
  }
});

document.querySelectorAll('[data-quick-cmd]').forEach((btn) => {
  btn.addEventListener('click', () => executeCommandLine(btn.dataset.quickCmd));
});

dom.btnRecordMacro.addEventListener('click', () => {
  state.recordingMacro = !state.recordingMacro;
  state.lastRecordTs = 0;
  dom.btnRecordMacro.classList.toggle('recording', state.recordingMacro);
  dom.btnRecordMacro.textContent = state.recordingMacro ? '■ Dừng ghi' : '● Ghi Macro';
  dom.recBadge.classList.toggle('visible', state.recordingMacro);
  if (state.recordingMacro) {
    dom.macroPanel.classList.add('open');
    toast('Đang ghi Macro: chạm/vuốt lên màn hình điện thoại để tạo lệnh tự động', 'ok');
  }
});

dom.btnToggleMacroEditor.addEventListener('click', () => dom.macroPanel.classList.toggle('open'));
dom.btnClearMacro.addEventListener('click', () => { dom.macroEditor.value = ''; });

function expandMacroLines(rawLines) {
  const out = [];
  let i = 0;
  while (i < rawLines.length) {
    const m = rawLines[i].match(/^repeat\s+(\d+)$/i);
    if (m) {
      const count = Math.min(50, Math.max(1, Number(m[1]) || 1));
      const block = [];
      i += 1;
      while (i < rawLines.length && !/^end$/i.test(rawLines[i])) {
        block.push(rawLines[i]);
        i += 1;
      }
      for (let k = 0; k < count; k += 1) out.push(...block);
      i += 1; // skip 'end'
    } else if (!/^end$/i.test(rawLines[i])) {
      out.push(rawLines[i]);
      i += 1;
    } else {
      i += 1;
    }
  }
  return out;
}

dom.btnRunMacro.addEventListener('click', async () => {
  const rawLines = dom.macroEditor.value.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const lines = expandMacroLines(rawLines);
  if (lines.length === 0) return toast('Chưa có lệnh nào trong kịch bản Macro.', 'err');
  dom.btnRunMacro.disabled = true;
  appendLog('sys', `▶ Bắt đầu chạy Macro (${lines.length} bước)...`);
  for (const line of lines) await executeCommandLine(line);
  appendLog('sys', '✓ Hoàn tất chạy Macro.');
  dom.btnRunMacro.disabled = false;
});

dom.btnCopyCli.addEventListener('click', async () => {
  const lines = dom.macroEditor.value.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (lines.length === 0) return toast('Chưa có lệnh nào để copy.', 'err');
  const bashScript = [
    '#!/usr/bin/env bash',
    'set -e',
    ...lines.map((l) => {
      const [c, ...rest] = l.split(/\s+/);
      if (c === 'wait') return `sleep ${(Number(rest[0] || 300) / 1000).toFixed(2)}`;
      if (c === 'text') return `./bin/phone-ctl text "${rest.join(' ').replace(/"/g, '\\"')}"`;
      return `./bin/phone-ctl ${l}`;
    }),
  ].join('\n');
  try {
    await navigator.clipboard.writeText(bashScript);
    toast('Đã chép script bash (dùng ./bin/phone-ctl trên Crostini)', 'ok');
  } catch {
    appendLog('out', bashScript);
  }
});

// ==========================================================================
// Apps Launcher (with Pinned Quick Dock) & 2-Way Clipboard History
// ==========================================================================

const PINNED_APPS_KEY = 'lb_pinned_apps_v1';
let pinnedAppsSet = new Set();
try {
  const savedPins = JSON.parse(localStorage.getItem(PINNED_APPS_KEY) || '[]');
  if (Array.isArray(savedPins)) pinnedAppsSet = new Set(savedPins);
} catch {}

function savePinnedApps() {
  try {
    localStorage.setItem(PINNED_APPS_KEY, JSON.stringify([...pinnedAppsSet]));
  } catch {}
}

function setAppsListMessage(text) {
  dom.appsList.textContent = '';
  const box = document.createElement('div');
  box.className = 'tip-box';
  box.textContent = text;
  dom.appsList.appendChild(box);
}

const deviceIconUrls = new Map();
let iconLoadSeq = 0;

function openIconCacheDb() {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    try {
      const req = indexedDB.open('lb_device_icons_v3', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('icons')) {
          db.createObjectStore('icons');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readCachedIcons(db, deviceKey, pkgs) {
  const hit = new Map();
  if (!db || !pkgs.length) return hit;
  await Promise.all(
    pkgs.map(
      (pkg) =>
        new Promise((res) => {
          try {
            const tx = db.transaction('icons', 'readonly');
            const req = tx.objectStore('icons').get(`${deviceKey}:${pkg}`);
            req.onsuccess = () => {
              if (req.result instanceof Blob) hit.set(pkg, req.result);
              res();
            };
            req.onerror = () => res();
          } catch {
            res();
          }
        })
    )
  );
  return hit;
}

async function writeCachedIcons(db, deviceKey, blobMap) {
  if (!db || !blobMap || blobMap.size === 0) return;
  try {
    await new Promise((res) => {
      const tx = db.transaction('icons', 'readwrite');
      const store = tx.objectStore('icons');
      for (const [pkg, blob] of blobMap.entries()) {
        store.put(blob, `${deviceKey}:${pkg}`);
      }
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    });
  } catch {}
}

function clearDeviceIcons() {
  iconLoadSeq += 1;
  for (const url of deviceIconUrls.values()) {
    try { URL.revokeObjectURL(url); } catch {}
  }
  deviceIconUrls.clear();
}

const DOCK_ICON_PRIORITY = new Set([
  'com.android.chrome',
  'com.facebook.katana',
  'com.facebook.orca',
  'com.zing.zalo',
  'jp.naver.line.android',
  'com.google.android.youtube',
  'com.google.android.gm',
  'com.samsung.android.app.notes',
  'com.sec.android.gallery3d',
  'com.sec.android.app.camera',
  'com.android.settings',
  'org.telegram.messenger',
  'com.zhiliaoapp.musically',
  'com.ss.android.ugc.trill',
  'com.android.vending',
  'com.samsung.android.dialer',
  'com.samsung.android.app.contacts',
]);

async function loadAllDeviceIcons() {
  const isWebUsb = state.mode === 'webusb' && Boolean(state.webUsbDriver);
  const serial = isWebUsb ? (state.webUsbDriver.serial || state.selectedSerial || 'default') : state.selectedSerial;
  if (!isWebUsb && !serial) return;

  const seq = ++iconLoadSeq;
  const allApps = Array.isArray(state.apps) ? state.apps : [];
  if (allApps.length === 0) return;

  const deviceKey = 'shared';
  const db = await openIconCacheDb();
  if (seq !== iconLoadSeq) return;

  const allPkgs = Array.from(new Set(allApps.map((a) => a.package).filter(Boolean)));
  const cached = await readCachedIcons(db, deviceKey, allPkgs);
  if (seq !== iconLoadSeq) return;
  if (cached.size > 0) {
    for (const [pkg, blob] of cached.entries()) {
      if (!deviceIconUrls.has(pkg)) {
        deviceIconUrls.set(pkg, URL.createObjectURL(blob));
      }
    }
    macDesktop?.syncApps?.();
  }

  const missing = allPkgs.filter((p) => !deviceIconUrls.has(p));
  if (missing.length === 0) return;

  // Dock-priority apps first so the bottom Dock populates immediately
  const dockFirst = [];
  const rest = [];
  let headCount = 0;
  for (const pkg of missing) {
    if (pinnedAppsSet.has(pkg) || DOCK_ICON_PRIORITY.has(pkg) || headCount < 10) {
      dockFirst.push(pkg);
      headCount += 1;
    } else {
      rest.push(pkg);
    }
  }

  const applyExtractedBlobs = async (blobs) => {
    if (seq !== iconLoadSeq || !blobs || blobs.size === 0) return;
    for (const [pkg, blob] of blobs.entries()) {
      const old = deviceIconUrls.get(pkg);
      if (old) try { URL.revokeObjectURL(old); } catch {}
      deviceIconUrls.set(pkg, URL.createObjectURL(blob));
    }
    await writeCachedIcons(db, deviceKey, blobs);
    if (seq === iconLoadSeq) macDesktop?.syncApps?.();
  };

  const fetchAdbIconBatch = async (pkgs) => {
    const res = await fetch(apiUrl(`/api/device/${encodeURIComponent(serial)}/app-icons`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ packages: pkgs, size: 128, inline: true }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const blobs = new Map();
    if (data?.iconsBase64 && typeof data.iconsBase64 === 'object') {
      for (const [pkg, b64] of Object.entries(data.iconsBase64)) {
        if (!b64 || typeof b64 !== 'string') continue;
        try {
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          blobs.set(pkg, new Blob([bytes], { type: 'image/png' }));
        } catch {}
      }
    } else {
      const icons = data?.icons || {};
      await Promise.all(
        Object.entries(icons).map(async ([pkg, relUrl]) => {
          if (!relUrl) return;
          try {
            const imgRes = await fetch(apiUrl(relUrl));
            if (imgRes.ok) {
              const blob = await imgRes.blob();
              if (blob.size > 32) blobs.set(pkg, blob);
            }
          } catch {}
        })
      );
    }
    await applyExtractedBlobs(blobs);
  };

  if (dockFirst.length > 0) {
    try {
      if (isWebUsb) {
        const dockBlobs = await state.webUsbDriver.extractAppIcons(dockFirst, 128);
        await applyExtractedBlobs(dockBlobs);
      } else {
        await fetchAdbIconBatch(dockFirst);
      }
    } catch (err) {
      if (seq === iconLoadSeq) {
        appendLog('warn', `[Icon thật] Lỗi batch Dock: ${err.message}`);
      }
    }
  }
  const chunkSize = isWebUsb ? 15 : 25;
  for (let i = 0; i < rest.length; i += chunkSize) {
    if (seq !== iconLoadSeq) return;
    if (isWebUsb && (state.mode !== 'webusb' || !state.webUsbDriver)) return;
    if (!isWebUsb && state.selectedSerial !== serial) return;
    const chunk = rest.slice(i, i + chunkSize);
    try {
      if (isWebUsb) {
        const blobs = await state.webUsbDriver.extractAppIcons(chunk, 128);
        await applyExtractedBlobs(blobs);
      } else {
        await fetchAdbIconBatch(chunk);
      }
    } catch (err) {
      if (seq === iconLoadSeq) {
        appendLog('warn', `[Icon thật] Bỏ qua 1 nhóm (${chunk.length} app): ${err.message}`);
      }
    }
  }
  if (seq === iconLoadSeq) {
    appendLog('sys', `[Icon thật] Đã đồng bộ icon từ điện thoại (${deviceIconUrls.size}/${allPkgs.length} app).`);
  }
}

function mergePreserveAppLabels(prevApps, nextApps) {
  const prevMap = new Map();
  for (const a of Array.isArray(prevApps) ? prevApps : []) {
    if (a?.package && a?.label && a.label !== a.package) {
      prevMap.set(a.package, a.label);
    }
  }
  return (Array.isArray(nextApps) ? nextApps : []).map((a) => {
    const lbl = String(a?.label || '').trim();
    if ((!lbl || lbl === a?.package) && prevMap.has(a?.package)) {
      return { ...a, label: prevMap.get(a.package) };
    }
    return a;
  });
}

async function loadAppsList() {
  if (state.demoMode) {
    state.apps = [
      { label: 'Google Chrome', package: 'com.android.chrome' },
      { label: 'Zalo', package: 'com.zing.zalo' },
      { label: 'Facebook', package: 'com.facebook.katana' },
      { label: 'Messenger', package: 'com.facebook.orca' },
      { label: 'YouTube', package: 'com.google.android.youtube' },
      { label: 'Gmail', package: 'com.google.android.gm' },
      { label: 'Samsung Notes', package: 'com.samsung.android.app.notes' },
      { label: 'Camera', package: 'com.sec.android.app.camera' },
      { label: 'Telegram', package: 'org.telegram.messenger' },
      { label: 'Settings', package: 'com.android.settings' },
    ];
    return renderAppsList();
  }
  if (state.mode === 'webusb' && state.webUsbDriver) {
    setAppsListMessage('Đang tải danh sách ứng dụng qua USB...');
    try {
      const next = await state.webUsbDriver.listApps();
      state.apps = mergePreserveAppLabels(state.apps, next);
      renderAppsList();
      loadAllDeviceIcons();
    } catch (err) {
      setAppsListMessage(`Lỗi tải ứng dụng: ${err.message}`);
    }
    return;
  }
  if (!state.selectedSerial) return;
  setAppsListMessage('Đang tải danh sách ứng dụng...');
  try {
    const res = await fetch(apiUrl(`/api/device/${encodeURIComponent(state.selectedSerial)}/apps`));
    const data = await res.json();
    state.apps = mergePreserveAppLabels(state.apps, data.apps || []);
    renderAppsList();
    loadAllDeviceIcons();
  } catch (err) {
    setAppsListMessage(`Lỗi tải ứng dụng: ${err.message}`);
  }
}

function createAppRow(app, isPinned) {
  const row = document.createElement('div');
  row.className = 'app-row';
  row.style.cursor = 'pointer';

  const info = document.createElement('div');
  info.className = 'app-info';
  const nameEl = document.createElement('span');
  nameEl.className = 'app-name';
  nameEl.textContent = app.label;
  const pkgEl = document.createElement('span');
  pkgEl.className = 'app-pkg';
  pkgEl.textContent = app.package;
  info.append(nameEl, pkgEl);

  const actions = document.createElement('div');
  actions.className = 'app-row-actions';

  const pinBtn = document.createElement('button');
  pinBtn.type = 'button';
  pinBtn.className = `app-pin-btn${isPinned ? ' is-pinned' : ''}`;
  pinBtn.title = isPinned ? 'Bỏ ghim ứng dụng' : 'Ghim lên đầu danh sách';
  pinBtn.textContent = isPinned ? '★' : '☆';
  pinBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (pinnedAppsSet.has(app.package)) pinnedAppsSet.delete(app.package);
    else pinnedAppsSet.add(app.package);
    savePinnedApps();
    renderAppsList();
  });

  const openBtn = document.createElement('span');
  openBtn.className = 'btn btn-sm';
  openBtn.textContent = 'Mở';

  actions.append(pinBtn, openBtn);
  row.append(info, actions);
  row.addEventListener('click', () => executeCommandLine(`app ${app.package}`));
  return row;
}

function renderAppsList() {
  const q = dom.appsSearch.value.trim().toLowerCase();
  const filtered = state.apps.filter(
    (a) => a.label.toLowerCase().includes(q) || a.package.toLowerCase().includes(q)
  );
  if (filtered.length === 0) {
    setAppsListMessage('Không tìm thấy ứng dụng phù hợp.');
    return;
  }
  dom.appsList.textContent = '';

  const pinned = filtered.filter((a) => pinnedAppsSet.has(a.package));
  const others = filtered.filter((a) => !pinnedAppsSet.has(a.package));

  if (pinned.length > 0) {
    const hdr = document.createElement('div');
    hdr.className = 'apps-section-label';
    hdr.textContent = `Đã ghim (${pinned.length})`;
    dom.appsList.appendChild(hdr);
    for (const app of pinned) dom.appsList.appendChild(createAppRow(app, true));

    if (others.length > 0) {
      const hdr2 = document.createElement('div');
      hdr2.className = 'apps-section-label';
      hdr2.textContent = 'Tất cả ứng dụng';
      dom.appsList.appendChild(hdr2);
    }
  }
  for (const app of others) dom.appsList.appendChild(createAppRow(app, false));
  macDesktop?.syncApps?.();
}

dom.appsSearch.addEventListener('input', renderAppsList);
dom.btnReloadApps.addEventListener('click', loadAppsList);

// 2-Way Clipboard History (keeps last 10 unique items in current session)
const clipboardHistory = [];
const clipHistoryListEl = $('clip-history-list');

function renderClipboardHistory() {
  if (!clipHistoryListEl) return;
  clipHistoryListEl.textContent = '';
  for (const entry of clipboardHistory) {
    const item = document.createElement('div');
    item.className = 'clip-history-item';

    const txt = document.createElement('span');
    txt.className = 'clip-history-text';
    txt.title = entry.text;
    txt.textContent = `[${entry.src}] ${entry.text}`;

    const btns = document.createElement('div');
    btns.className = 'clip-history-btns';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-sm';
    copyBtn.textContent = 'Chép';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(entry.text);
        toast('Đã chép vào Chromebook!', 'ok');
      } catch {
        dom.clipPhoneBox.value = entry.text;
      }
    });

    const sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.className = 'btn btn-sm';
    sendBtn.textContent = 'Dán S26';
    sendBtn.addEventListener('click', () => {
      if (!state.connected) return toast('Cần kết nối điện thoại trước.', 'err');
      sendClipboardPaste(entry.text);
      toast('Đã dán vào điện thoại!', 'ok');
    });

    btns.append(copyBtn, sendBtn);
    item.append(txt, btns);
    clipHistoryListEl.appendChild(item);
  }
}

function addClipboardHistory(text, src = 'S26') {
  const clean = String(text || '').trim();
  if (!clean) return;
  const idx = clipboardHistory.findIndex((e) => e.text === clean);
  if (idx !== -1) clipboardHistory.splice(idx, 1);
  clipboardHistory.unshift({ text: clean, src });
  if (clipboardHistory.length > 10) clipboardHistory.pop();
  renderClipboardHistory();
  macDesktop?.onClipboardUpdated?.();
}

dom.btnClipPaste.addEventListener('click', () => {
  const text = dom.clipSendInput.value;
  if (!text) return toast('Nhập nội dung cần gửi trước.', 'err');
  addClipboardHistory(text, 'PC');
  if (state.demoMode) {
    demo.appendText(text);
    return toast('Đã dán vào chế độ Mô phỏng', 'ok');
  }
  if (!state.connected) return toast('Cần kết nối điện thoại trước.', 'err');
  sendClipboardPaste(text);
  toast('Đã gửi & dán vào điện thoại!', 'ok');
});

dom.btnClipCopy.addEventListener('click', () => {
  const text = dom.clipSendInput.value;
  if (!text) return toast('Nhập nội dung cần chép trước.', 'err');
  addClipboardHistory(text, 'PC');
  if (!state.connected) return toast('Cần kết nối điện thoại trước.', 'err');
  client.sendJson({ type: 'clipboard', text, paste: false });
  toast('Đã đồng bộ sang Clipboard điện thoại!', 'ok');
});

dom.btnCopyFromPhone.addEventListener('click', async () => {
  const text = dom.clipPhoneBox.value;
  if (!text) return toast('Clipboard từ điện thoại đang trống.', 'err');
  try {
    await navigator.clipboard.writeText(text);
    toast('Đã sao chép sang Chromebook!', 'ok');
  } catch {
    dom.clipPhoneBox.select();
    document.execCommand('copy');
  }
});

// ==========================================================================
// Wireless Debugging Modal & Saved 1-Click Wi-Fi Address
// ==========================================================================

const DEFAULT_HOME_WIFI_ADDR = '';
const DEFAULT_SCHOOL_WIFI_ADDR = '';

function classifyWifiProfile(addr) {
  const ip = String(addr || '').split(':')[0];
  if (/^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.43\.)/.test(ip)) return 'home';
  return 'school';
}

function getHomeWifiAddr() {
  return (localStorage.getItem('lb_wifi_home') || DEFAULT_HOME_WIFI_ADDR).trim();
}

function getSchoolWifiAddr() {
  return (localStorage.getItem('lb_wifi_school') || DEFAULT_SCHOOL_WIFI_ADDR).trim();
}

function getSavedWifiAddr() {
  return (localStorage.getItem('lb_last_wifi_addr') || getSchoolWifiAddr()).trim();
}

function saveWifiAddr(addr, explicitProfile = null) {
  const clean = String(addr || '').trim();
  if (!clean) return;
  localStorage.setItem('lb_last_wifi_addr', clean);
  const profile = explicitProfile || classifyWifiProfile(clean);
  if (profile === 'home') {
    localStorage.setItem('lb_wifi_home', clean);
  } else {
    localStorage.setItem('lb_wifi_school', clean);
  }
  if (dom.quickConnectAddr) dom.quickConnectAddr.value = clean;
  updateSavedWifiUi();
}

function updateSavedWifiUi() {
  const home = getHomeWifiAddr();
  const school = getSchoolWifiAddr();
  const last = getSavedWifiAddr();
  if (dom.quickConnectAddr && !dom.quickConnectAddr.value) {
    dom.quickConnectAddr.value = last;
  }
  if (dom.btnOverlayWifi) {
    dom.btnOverlayWifi.textContent = 'Kết nối Wi-Fi tự động (Nhà & Trường)';
  }
  if (dom.btnWifiHome) {
    dom.btnWifiHome.textContent = `Ở nhà (${home.split(':')[0]})`;
    dom.btnWifiHome.title = `Hotspot: ${home}`;
  }
  if (dom.btnWifiSchool) {
    dom.btnWifiSchool.textContent = `Ở trường (${school.split(':')[0]})`;
    dom.btnWifiSchool.title = `Wi-Fi trường: ${school}`;
  }
}

function selectWifiModalTab(tabName) {
  document.querySelectorAll('.modal-tab').forEach((t) => t.classList.toggle('active', t.dataset.mtab === tabName));
  document.querySelectorAll('.modal-pane').forEach((p) => p.classList.toggle('active', p.id === `mpane-${tabName}`));
}

function setModalFeedback(ok, text) {
  dom.wifiFeedback.className = `modal-feedback ${ok ? 'ok' : 'err'}`;
  dom.wifiFeedback.textContent = text;
}

function openWifiModal() {
  dom.wifiFeedback.className = 'modal-feedback';
  dom.wifiFeedback.textContent = '';
  if (dom.quickConnectAddr) dom.quickConnectAddr.value = getSavedWifiAddr();
  selectWifiModalTab('connect');
  refreshDevices();
  dom.wifiModal.showModal();
}

updateSavedWifiUi();

dom.btnOpenWifi.addEventListener('click', openWifiModal);
async function runAutoWifiConnect(fromOverlay = false) {
  const candidates = [getSavedWifiAddr(), getSchoolWifiAddr(), getHomeWifiAddr()];
  if (fromOverlay) {
    toast('Đang tự dò Samsung S26 (Hotspot & Wi-Fi trường)...', 'ok');
    setConnectionVisual('connecting', 'Đang tự dò Wi-Fi (Nhà & Trường)...', 'Đang tìm Samsung S26 trên Hotspot hoặc Wi-Fi hiện tại.');
  } else {
    setModalFeedback(true, 'Đang tự dò Samsung S26 trên Hotspot & Wi-Fi trường...');
  }
  try {
    const res = await fetch(apiUrl('/api/adb/autoconnect'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ candidates }),
    });
    const data = await res.json();
    if (data.ok && data.address) {
      saveWifiAddr(data.address, data.profile);
      const label = data.profile === 'home' ? 'Hotspot ở nhà' : 'Wi-Fi ở trường';
      toast(`Đã nối ${label}: ${data.address}`, 'ok');
      await refreshDevices(data.address);
      if (dom.wifiModal.open) dom.wifiModal.close();
      startBridgeStream(false);
      return true;
    }
    if (fromOverlay) {
      setConnectionVisual('idle');
      openWifiModal();
    }
    setModalFeedback(false, data.message || 'Không tìm thấy máy mở cổng 5555.');
    return false;
  } catch {
    if (fromOverlay) {
      setConnectionVisual('idle');
      openWifiModal();
    }
    setModalFeedback(false, 'Không kết nối được Bridge Wi-Fi tại ' + (getBridgeBase() || location.origin));
    return false;
  }
}

// 1-click smart dual-network Wi-Fi reconnect from the main overlay!
dom.btnOverlayWifi.addEventListener('click', async () => {
  if (state.bridgeOnline) {
    await runAutoWifiConnect(true);
  } else {
    openWifiModal();
  }
});
dom.btnCloseWifi.addEventListener('click', () => dom.wifiModal.close());
dom.wifiModal.addEventListener('click', (e) => { if (e.target === dom.wifiModal) dom.wifiModal.close(); });

document.querySelectorAll('.modal-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    selectWifiModalTab(tab.dataset.mtab);
    dom.wifiFeedback.className = 'modal-feedback';
  });
});

dom.btnDoPair.addEventListener('click', async () => {
  const address = dom.pairAddr.value.trim();
  const code = dom.pairCode.value.trim();
  if (!address || !code) return setModalFeedback(false, 'Hãy nhập đủ IP:Port ghép nối và mã 6 chữ số.');

  dom.btnDoPair.disabled = true;
  setModalFeedback(true, 'Đang ghép nối với Samsung S26...');
  try {
    const res = await fetch(apiUrl('/api/adb/pair'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address, code }),
    });
    const data = await res.json();
    setModalFeedback(data.ok, data.message);
    if (data.ok) {
      const ipOnly = address.split(':')[0];
      if (ipOnly && !dom.pairConnectAddr.value) {
        dom.pairConnectAddr.value = `${ipOnly}:`;
        dom.pairConnectAddr.focus();
      }
      toast('Ghép nối thành công! Nhập IP:Port chính để kết nối.', 'ok');
    }
  } catch {
    setModalFeedback(false, 'Không kết nối được Bridge Wi-Fi tại ' + (getBridgeBase() || location.origin) + '. Hãy chạy ./install-app.sh trên Chromebook.');
  } finally {
    dom.btnDoPair.disabled = false;
  }
});

async function handleWirelessConnect(address, explicitProfile = null) {
  const clean = String(address || '').trim();
  if (!clean) return setModalFeedback(false, 'Hãy nhập địa chỉ IP:Port (vd: 192.168.3.39:5555).');

  setModalFeedback(true, `Đang kết nối tới ${clean}...`);
  try {
    const res = await fetch(apiUrl('/api/adb/connect'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: clean }),
    });
    const data = await res.json();
    if (!data.ok) {
      setModalFeedback(false, data.message);
      return;
    }

    let finalAddr = clean;
    const portPart = clean.includes(':') ? clean.split(':').pop() : '5555';
    if (portPart !== '5555' && dom.chkAutoTcpip && dom.chkAutoTcpip.checked) {
      setModalFeedback(true, `Đã nối ${clean}! Đang tự cố định sang cổng 5555...`);
      try {
        const tcpRes = await fetch(apiUrl('/api/adb/tcpip'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ serial: clean, port: 5555 }),
        });
        const tcpData = await tcpRes.json();
        if (tcpData.ok && tcpData.wifiAddress) {
          finalAddr = tcpData.wifiAddress;
        }
      } catch {}
    }

    setModalFeedback(true, `Đã kết nối thành công tại ${finalAddr}!`);
    saveWifiAddr(finalAddr, explicitProfile);
    await refreshDevices(finalAddr);
    setTimeout(() => {
      dom.wifiModal.close();
      startBridgeStream(false);
    }, 450);
  } catch {
    setModalFeedback(false, 'Không kết nối được Bridge Wi-Fi. Hãy chạy ./install-app.sh trên Chromebook hoặc dùng chế độ USB trực tiếp.');
  }
}

if (dom.btnWifiAuto) dom.btnWifiAuto.addEventListener('click', () => runAutoWifiConnect(false));
if (dom.btnWifiHome) dom.btnWifiHome.addEventListener('click', () => handleWirelessConnect(getHomeWifiAddr(), 'home'));
if (dom.btnWifiSchool) dom.btnWifiSchool.addEventListener('click', () => handleWirelessConnect(getSchoolWifiAddr(), 'school'));
dom.btnDoPairConnect.addEventListener('click', () => handleWirelessConnect(dom.pairConnectAddr.value));
const runQuickManualConnect = () => {
  let raw = String(dom.quickConnectAddr.value || '').trim();
  if (/^\d{4,5}$/.test(raw)) {
    const baseIp = (getSavedWifiAddr() || getSchoolWifiAddr() || '192.168.3.39:5555').split(':')[0];
    raw = `${baseIp}:${raw}`;
  }
  handleWirelessConnect(raw);
};
dom.btnDoConnect.addEventListener('click', runQuickManualConnect);
dom.quickConnectAddr?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    runQuickManualConnect();
  }
});

dom.btnDoTcpip.addEventListener('click', async () => {
  // Mode A: S26 is connected directly via Chrome WebUSB (no Linux USB passthrough needed!)
  if (state.mode === 'webusb' && state.webUsbDriver) {
    dom.btnDoTcpip.disabled = true;
    setModalFeedback(true, 'Đang mở cổng Wi-Fi ADB 5555 trực tiếp qua WebUSB...');
    try {
      const res = await state.webUsbDriver.enableTcpip(5555);
      const wifiAddr = res.wifiAddress || '';
      if (wifiAddr) {
        saveWifiAddr(wifiAddr);
        if (dom.quickConnectAddr) dom.quickConnectAddr.value = wifiAddr;
      }

      if (wifiAddr && state.bridgeOnline) {
        setModalFeedback(true, `Đã mở cổng 5555 tại ${wifiAddr}! Đang tự nối sang Wi-Fi Bridge...`);
        // Give S26 adbd ~1.2s to restart in tcpip mode, then connect Bridge & switch smoothly
        await new Promise((r) => setTimeout(r, 1200));
        const connRes = await fetch(apiUrl('/api/adb/connect'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ address: wifiAddr }),
        });
        const connData = await connRes.json();
        if (connData.ok) {
          setModalFeedback(true, `Đã chuyển sang Wi-Fi (${wifiAddr}) thành công! M có thể rút cáp USB ngay.`);
          await refreshDevices(wifiAddr);
          setTimeout(() => {
            dom.wifiModal.close();
            startBridgeStream(false);
          }, 500);
        } else {
          setModalFeedback(
            true,
            `Đã mở cổng 5555 tại ${wifiAddr} (có thể rút cáp USB). Bridge báo: ${connData.message || 'hãy bấm Kết nối nhanh ở tab bên cạnh'}.`
          );
        }
      } else {
        setModalFeedback(
          true,
          wifiAddr
            ? `Đã mở cổng Wi-Fi ADB 5555 tại ${wifiAddr}! M có thể rút cáp USB và nối qua Wi-Fi Bridge.`
            : 'Đã mở cổng Wi-Fi ADB 5555 qua WebUSB! Hãy xem IP của S26 rồi nối vào cổng 5555.'
        );
      }
    } catch (err) {
      setModalFeedback(false, `Lỗi mở cổng 5555 qua WebUSB: ${err.message}`);
    } finally {
      dom.btnDoTcpip.disabled = false;
    }
    return;
  }

  // Mode B: S26 USB cable is passed into Linux Crostini Bridge
  const usbDev = state.devices.find((d) => d.transport === 'usb' && d.state === 'device');
  if (!usbDev) {
    return setModalFeedback(false, 'Chưa thấy thiết bị USB (hãy bấm "USB trực tiếp" trước, hoặc truyền cáp vào Bridge Crostini).');
  }
  dom.btnDoTcpip.disabled = true;
  setModalFeedback(true, `Đang bật Wi-Fi ADB cho ${usbDev.displayName}...`);
  try {
    const res = await fetch(apiUrl('/api/adb/tcpip'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serial: usbDev.serial, port: 5555 }),
    });
    const data = await res.json();
    setModalFeedback(data.ok, data.ok ? `Đã mở Wi-Fi tại ${data.wifiAddress}! Có thể rút cáp USB.` : (data.stderr || 'Thất bại'));
    if (data.ok && data.wifiAddress) {
      saveWifiAddr(data.wifiAddress);
      await refreshDevices(data.wifiAddress);
      setTimeout(() => {
        dom.wifiModal.close();
        startBridgeStream(false);
      }, 600);
    }
  } catch (err) {
    setModalFeedback(false, err.message);
  } finally {
    dom.btnDoTcpip.disabled = false;
  }
});

// ==========================================================================
// Interactive Samsung S26 Demo Simulator
// ==========================================================================

const demo = {
  width: 540,
  height: 1170,
  raf: null,
  rafWin: null,
  _drawFn: null,
  activeApp: 'Home',
  notifOpen: false,
  scrollY: 0,
  noteText: 'Xin chào từ Chromebook!\nThử gõ phím hoặc chạy lệnh: tap, swipe, key HOME...',
  ripples: [],
  landscape: false,
  desktopMode: false,
  desktopTile: 'center',

  setDesktopMode(on) {
    this.desktopMode = Boolean(on);
    if (this.desktopMode) {
      this.landscape = true;
      this.width = 1280;
      this.height = 720;
      if (this.activeApp === 'Home') this.activeApp = 'Samsung Notes';
    } else {
      this.landscape = false;
      this.width = 540;
      this.height = 1170;
    }
    dom.canvas.width = this.width;
    dom.canvas.height = this.height;
    updateOrientation(this.width, this.height);
  },

  setDesktopTile(mode) {
    this.desktopTile = mode || 'center';
  },

  syncRenderWindow() {
    if (!state.demoMode || !this._drawFn) return;
    if (this.raf) {
      try { (this.rafWin || window).cancelAnimationFrame(this.raf); } catch {}
      this.raf = null;
      this.rafWin = null;
    }
    const host = getActiveWindow();
    this.rafWin = host;
    this.raf = host.requestAnimationFrame(this._drawFn);
  },

  start() {
    state.demoMode = true;
    state.mode = 'demo';
    this.landscape = false;
    this.width = 540;
    this.height = 1170;
    dom.canvas.width = this.width;
    dom.canvas.height = this.height;
    updateOrientation(this.width, this.height);
    setConnectionVisual('demo');
    dom.statFps.textContent = '60';
    dom.statLatency.textContent = '4ms';
    dom.statMbps.textContent = 'Demo';
    loadAppsList();
    if (state.macosMode) macDesktop?.onEnter();
    appendLog('sys', '[Mô phỏng] Đã bật Samsung S26 Simulator. Thử click icon, gõ phím, hoặc chạy lệnh: tap 135 520, key HOME.');

    this._drawFn = () => {
      if (!state.demoMode) return;
      this.render();
      const host = getActiveWindow();
      this.rafWin = host;
      this.raf = host.requestAnimationFrame(this._drawFn);
    };
    this.syncRenderWindow();
  },

  stop() {
    state.demoMode = false;
    state.mode = 'idle';
    if (this.raf) {
      try { (this.rafWin || window).cancelAnimationFrame(this.raf); } catch {}
    }
    this.raf = null;
    this.rafWin = null;
    this._drawFn = null;
    setConnectionVisual('idle');
  },

  rotate() {
    this.landscape = !this.landscape;
    [this.width, this.height] = [this.height, this.width];
    dom.canvas.width = this.width;
    dom.canvas.height = this.height;
    updateOrientation(this.width, this.height);
  },

  toggleNotif() { this.notifOpen = !this.notifOpen; },
  appendText(txt) { this.activeApp = 'Samsung Notes'; this.noteText += txt; },

  handleKey(code) {
    if (code === 'Backspace') this.noteText = this.noteText.slice(0, -1);
    else if (code === 'Enter') this.noteText += '\n';
    else if (code === 'Escape') this.handleHardware('BACK');
  },

  handleHardware(name) {
    if (name === 'HOME') { this.activeApp = 'Home'; this.notifOpen = false; }
    else if (name === 'BACK') { if (this.notifOpen) this.notifOpen = false; else this.activeApp = 'Home'; }
    else if (name === 'APP_SWITCH') { this.activeApp = 'Đa nhiệm'; }
  },

  handleScroll(v) { this.scrollY = Math.max(0, Math.min(300, this.scrollY - v * 12)); },

  handleTouch(action, pt) {
    if (action === MOTION_ACTION.DOWN) {
      this.ripples.push({ x: pt.x, y: pt.y, t: performance.now() });
      if (this.activeApp === 'Home' && !this.landscape && pt.y > 460 && pt.y < 600) {
        if (pt.x < 180) this.activeApp = 'Samsung Notes';
        else if (pt.x < 360) this.activeApp = 'Chrome';
        else this.activeApp = 'Cài đặt';
      }
    }
  },

  runCommand(cmd, args, raw) {
    if (cmd === 'tap') {
      const x = Number(args[0]) || 270;
      const y = Number(args[1]) || 540;
      this.handleTouch(MOTION_ACTION.DOWN, { x, y });
      return `Simulated tap at (${x}, ${y})`;
    }
    if (cmd === 'swipe') {
      this.ripples.push({ x: Number(args[0]) || 270, y: Number(args[1]) || 800, t: performance.now() });
      this.ripples.push({ x: Number(args[2]) || 270, y: Number(args[3]) || 300, t: performance.now() + 80 });
      return `Simulated swipe (${args.slice(0, 4).join(' -> ')})`;
    }
    if (cmd === 'text' || cmd === 'paste') {
      const txt = raw.slice(cmd.length).trim();
      this.appendText(txt);
      return `Injected text: "${txt}"`;
    }
    if (cmd === 'key') { this.handleHardware((args[0] || '').toUpperCase()); return `Sent key ${args[0]}`; }
    if (cmd === 'app') { this.activeApp = args[0] || 'App'; return `Launched ${this.activeApp}`; }
    if (cmd === 'screen') {
      state.displayPowerOn = args[0] === 'on';
      dom.hwOled.classList.toggle('is-oled-off', !state.displayPowerOn);
      return `OLED physical display: ${state.displayPowerOn ? 'ON' : 'OFF'}`;
    }
    if (cmd === 'rotate') { this.rotate(); return `Rotated to ${this.width}x${this.height}`; }
    if (raw.includes('battery')) return 'level: 92\nstatus: 2 (Charging)\ntemperature: 312 (31.2°C)';
    if (raw.includes('wm size')) return `Physical size: 1440x3120\nStream size: ${this.width}x${this.height}`;
    if (!raw) return '';
    return `zsh: command not found: ${cmd || raw}`;
  },

  render() {
    const ctx = dom.canvas.getContext('2d');
    const w = this.width;
    const h = this.height;
    if (this.desktopMode) {
      // macOS Sonoma / Sequoia inspired ambient wallpaper + simulated Android Freeform Window
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#0f172a');
      bg.addColorStop(0.42, '#1e1b4b');
      bg.addColorStop(0.75, '#0f3d56');
      bg.addColorStop(1, '#09111e');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const orb1 = ctx.createRadialGradient(w * 0.25, h * 0.28, 20, w * 0.25, h * 0.28, w * 0.48);
      orb1.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
      orb1.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = orb1;
      ctx.fillRect(0, 0, w, h);

      const orb2 = ctx.createRadialGradient(w * 0.78, h * 0.65, 20, w * 0.78, h * 0.65, w * 0.45);
      orb2.addColorStop(0, 'rgba(236, 72, 153, 0.24)');
      orb2.addColorStop(1, 'rgba(236, 72, 153, 0)');
      ctx.fillStyle = orb2;
      ctx.fillRect(0, 0, w, h);

      if (this.activeApp !== 'Home') {
        let wx = 170;
        let wy = 46;
        let ww = w - 340;
        let wh = h - 140;
        if (this.desktopTile === 'left') { wx = 18; wy = 24; ww = Math.round(w / 2) - 24; wh = h - 112; }
        else if (this.desktopTile === 'right') { wx = Math.round(w / 2) + 6; wy = 24; ww = Math.round(w / 2) - 24; wh = h - 112; }
        else if (this.desktopTile === 'full') { wx = 16; wy = 18; ww = w - 32; wh = h - 102; }

        ctx.fillStyle = 'rgba(15, 20, 32, 0.88)';
        roundRect(ctx, wx, wy, ww, wh, 16);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.lineWidth = 1.5;
        roundRect(ctx, wx, wy, ww, wh, 16);
        ctx.stroke();

        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        roundRect(ctx, wx, wy, ww, 42, 16);
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.font = '600 17px Inter, sans-serif';
        ctx.fillText(`Android Freeform · ${this.activeApp}`, wx + 22, wy + 27);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '400 14px Inter, sans-serif';
        ctx.fillText('Mở Launchpad / Spotlight hoặc bấm phím mũi tên Ctrl+Alt+←/→ để chia cửa sổ', wx + 22, wy + 72);

        if (this.activeApp === 'Samsung Notes') {
          ctx.fillStyle = '#e2e8f0';
          ctx.font = '400 18px Inter, sans-serif';
          this.noteText.split('\n').forEach((ln, idx) => ctx.fillText(ln, wx + 24, wy + 116 + idx * 30));
        }
      }

      const tNow = performance.now();
      this.ripples = this.ripples.filter((r) => tNow - r.t < 420);
      for (const r of this.ripples) {
        const p = Math.max(0, (tNow - r.t) / 420);
        ctx.strokeStyle = `rgba(56, 189, 248, ${1 - p})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(r.x, r.y, 12 + p * 36, 0, Math.PI * 2);
        ctx.stroke();
      }
      return;
    }

    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#0d1b26');
    bg.addColorStop(0.5, '#111824');
    bg.addColorStop(1, '#0a1017');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const orb = ctx.createRadialGradient(w * 0.72, h * 0.24, 10, w * 0.72, h * 0.24, w * 0.75);
    orb.addColorStop(0, 'rgba(56, 189, 248, 0.22)');
    orb.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = orb;
    ctx.fillRect(0, 0, w, h);

    const timeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    ctx.fillStyle = '#e5ebf5';
    ctx.font = '600 18px Inter, sans-serif';
    ctx.fillText(timeStr, 28, 38);
    ctx.textAlign = 'right';
    ctx.fillText('Wi-Fi · 5G · 88%', w - 28, 38);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#050608';
    ctx.beginPath();
    ctx.arc(w / 2, 32, 11, 0, Math.PI * 2);
    ctx.fill();

    if (this.activeApp === 'Home') {
      ctx.fillStyle = '#f8fafc';
      ctx.font = '300 76px Inter, sans-serif';
      ctx.fillText(timeStr, 36, 190);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 20px Inter, sans-serif';
      ctx.fillText('Samsung Galaxy S26 · Chế độ Mô phỏng', 38, 228);

      ctx.fillStyle = 'rgba(255,255,255,0.09)';
      roundRect(ctx, 32, 280, w - 64, 56, 28);
      ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '400 18px Inter, sans-serif';
      ctx.fillText('Tìm kiếm hoặc bấm vào ứng dụng bên dưới...', 56, 315);

      const icons = [
        { label: 'Notes', color: '#f59e0b', x: 64 },
        { label: 'Chrome', color: '#38bdf8', x: Math.round(w / 2 - 42) },
        { label: 'Cài đặt', color: '#10b981', x: w - 148 },
      ];
      for (const ic of icons) {
        ctx.fillStyle = ic.color;
        roundRect(ctx, ic.x, 480, 84, 84, 24);
        ctx.fill();
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '500 16px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(ic.label, ic.x + 42, 592);
        ctx.textAlign = 'left';
      }
    } else {
      ctx.fillStyle = '#131720';
      roundRect(ctx, 18, 64, w - 36, h - 130, 20);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.font = '600 22px Inter, sans-serif';
      ctx.fillText(this.activeApp, 42, 114);
      ctx.fillStyle = '#64748b';
      ctx.font = '400 14px Inter, sans-serif';
      ctx.fillText('Nhấn nút Home hoặc chuột phải để quay về màn hình chính', 42, 142);

      if (this.activeApp === 'Samsung Notes') {
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '400 19px Inter, sans-serif';
        this.noteText.split('\n').forEach((ln, idx) => ctx.fillText(ln, 42, 200 + idx * 30 - this.scrollY));
      }
    }

    if (this.notifOpen) {
      ctx.fillStyle = 'rgba(12, 15, 22, 0.94)';
      roundRect(ctx, 14, 58, w - 28, 250, 22);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 18px Inter, sans-serif';
      ctx.fillText('Thông báo · LinhBridge sẵn sàng', 38, 108);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '400 15px Inter, sans-serif';
      ctx.fillText('Hỗ trợ cả WebUSB trực tiếp & Wi-Fi Bridge', 38, 142);
    }

    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    roundRect(ctx, w / 2 - 70, h - 22, 140, 5, 3);
    ctx.fill();

    const tNow = performance.now();
    this.ripples = this.ripples.filter((r) => tNow - r.t < 420);
    for (const r of this.ripples) {
      const p = Math.max(0, (tNow - r.t) / 420);
      ctx.strokeStyle = `rgba(56, 189, 248, ${1 - p})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 12 + p * 36, 0, Math.PI * 2);
      ctx.stroke();
    }
  },
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function stopDemoMode() {
  if (state.demoMode) {
    state.macosMode = false;
    macDesktop?.onExit();
    demo.stop();
  }
}
dom.btnOverlayDemo.addEventListener('click', () => demo.start());

// ==========================================================================
// AI Cloud Relay Bridge (lets cloud AI see screen & control phone)
// ==========================================================================

const aiBridge = {
  ws: null,
  pingTimer: null,
  connected: false,
  roomId: localStorage.getItem('lb_ai_room') || `LB-${Math.floor(1000 + Math.random() * 9000)}`,
  token: localStorage.getItem('lb_ai_token') || (() => {
    const arr = new Uint8Array(12);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  })(),

  saveCreds() {
    localStorage.setItem('lb_ai_room', this.roomId);
    localStorage.setItem('lb_ai_token', this.token);
  },

  regenerate() {
    this.roomId = `LB-${Math.floor(1000 + Math.random() * 9000)}`;
    const arr = new Uint8Array(12);
    crypto.getRandomValues(arr);
    this.token = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
    this.saveCreds();
    $('ai-room-id').value = this.roomId;
    $('ai-room-token').value = this.token;
    if (this.connected) {
      this.disconnect();
      this.connect();
    }
  },

  setFeedback(ok, text) {
    const el = $('ai-feedback');
    el.className = `modal-feedback ${ok ? 'ok' : 'err'}`;
    el.textContent = text;
  },

  updateButtonUi() {
    const btn = $('btn-ai-bridge');
    const lbl = $('ai-bridge-btn-label');
    const chip = $('btn-ai-bridge-chip');
    const toggle = $('btn-ai-toggle');
    btn?.classList.toggle('is-active', this.connected);
    if (lbl) lbl.textContent = this.connected ? `AI: ${this.roomId}` : 'AI Bridge';
    if (chip) {
      chip.textContent = this.connected ? `● AI: ${this.roomId}` : 'AI Bridge';
      chip.style.borderColor = this.connected ? 'rgba(16,185,129,0.6)' : 'rgba(56,189,248,0.45)';
      chip.style.color = this.connected ? '#10b981' : 'var(--accent)';
    }
    if (toggle) {
      toggle.textContent = this.connected ? 'Ngắt AI Bridge' : 'Bật AI Bridge';
      toggle.classList.toggle('btn-danger', this.connected);
      toggle.classList.toggle('btn-primary', !this.connected);
    }
  },

  connect(isAutoRetry = false) {
    const rawUrl = $('ai-relay-url').value.trim().replace(/\/+$/, '');
    if (!rawUrl) {
      this.setFeedback(false, 'Vui lòng nhập URL Cloud Relay (Cloudflare Worker hoặc Render).');
      return;
    }
    localStorage.setItem('lb_ai_relay_url', rawUrl);
    this.saveCreds();
    this.disconnect(true);
    this.wantConnected = true;

    const wsBase = rawUrl.replace(/^http:\/\//i, 'ws://').replace(/^https:\/\//i, 'wss://');
    const wsUrl = `${wsBase}/room/${encodeURIComponent(this.roomId)}?token=${encodeURIComponent(this.token)}`;
    this.setFeedback(true, isAutoRetry ? 'Đang tự động kết nối lại Cloud Relay...' : 'Đang kết nối tới Cloud Relay...');

    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      this.connected = true;
      this.retryCount = 0;
      this.updateButtonUi();
      this.setFeedback(true, `Đã bật AI Bridge! Phòng: ${this.roomId}`);
      if (!isAutoRetry) toast(`AI Bridge đã bật (${this.roomId})`, 'ok');
      appendLog('sys', `[AI Bridge] Đã kết nối Cloud Relay (Phòng ${this.roomId}).`);
      this.pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
      }, 20000);
    };

    ws.onmessage = async (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'pong' || msg.type === 'relay_ready' || !msg.id) return;
        const reply = await this.handleCommand(msg);
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ id: msg.id, ...reply }));
        }
      } catch (err) {
        // Ignore malformed
      }
    };

    ws.onerror = () => {
      this.setFeedback(false, 'Không kết nối được tới Cloud Relay. Kiểm tra lại URL.');
    };

    ws.onclose = () => {
      if (this.ws === ws) {
        this.ws = null;
        this.connected = false;
        if (this.pingTimer) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        this.updateButtonUi();
        if (this.wantConnected && (this.retryCount || 0) < 5) {
          this.retryCount = (this.retryCount || 0) + 1;
          const delayMs = Math.min(8000, this.retryCount * 2200);
          this.setFeedback(false, `Mất kết nối Relay — tự nối lại sau ${(delayMs / 1000).toFixed(1)}s...`);
          this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            if (this.wantConnected && !this.connected) this.connect(true);
          }, delayMs);
        }
      }
    };
  },

  disconnect(keepIntent = false) {
    if (!keepIntent) {
      this.wantConnected = false;
      this.retryCount = 0;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try { old.close(); } catch {}
    }
    this.connected = false;
    this.updateButtonUi();
  },

  async runShellAny(command) {
    if (state.demoMode) {
      return { ok: true, stdout: demo.runCommand('shell', [], command), stderr: '' };
    }
    if (state.mode === 'webusb' && state.webUsbDriver) {
      return state.webUsbDriver.runShell(command);
    }
    if (state.selectedSerial) {
      const res = await fetch(apiUrl(`/api/device/${encodeURIComponent(state.selectedSerial)}/shell`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command }),
      });
      return res.json();
    }
    throw new Error('Chưa kết nối điện thoại trên LinhBridge.');
  },

  cbStream: null,
  cbVideo: null,

  async toggleChromebookShare() {
    if (this.cbStream) {
      this.stopChromebookShare();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      this.setFeedback(false, 'Trình duyệt không hỗ trợ chia sẻ màn hình (getDisplayMedia).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 5, max: 10 }, width: { max: 1920 } },
        audio: false,
      });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      this.cbStream = stream;
      this.cbVideo = video;

      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        this.stopChromebookShare();
      });

      const btn = $('btn-cb-share');
      if (btn) {
        btn.textContent = '● Đang chia sẻ màn Chromebook (Bấm để dừng)';
        btn.classList.add('btn-danger');
      }
      toast('Đã bật chia sẻ màn hình Chromebook cho AI xem!', 'ok');
      this.setFeedback(true, 'AI có thể chụp xem màn hình Chromebook khi bạn yêu cầu.');
    } catch (err) {
      this.setFeedback(false, `Đã hủy chia sẻ màn hình: ${err.message}`);
    }
  },

  stopChromebookShare() {
    if (this.cbStream) {
      for (const t of this.cbStream.getTracks()) {
        try { t.stop(); } catch {}
      }
      this.cbStream = null;
    }
    if (this.cbVideo) {
      this.cbVideo.srcObject = null;
      this.cbVideo = null;
    }
    const btn = $('btn-cb-share');
    if (btn) {
      btn.textContent = 'Chia sẻ màn hình Chromebook cho AI xem';
      btn.classList.remove('btn-danger');
    }
  },

  async handleCommand(msg) {
    const action = String(msg.action || '').toLowerCase();
    try {
      if (action === 'chromebook_screen') {
        if (!this.cbVideo || !this.cbStream || this.cbVideo.videoWidth === 0) {
          return {
            ok: false,
            error: 'Chưa bật chia sẻ màn hình Chromebook. Hãy bấm "Chia sẻ màn hình Chromebook" trong AI Bridge.',
          };
        }
        const q = Number(msg.quality) || 0.82;
        const off = document.createElement('canvas');
        off.width = this.cbVideo.videoWidth;
        off.height = this.cbVideo.videoHeight;
        off.getContext('2d').drawImage(this.cbVideo, 0, 0, off.width, off.height);
        const dataUrl = off.toDataURL('image/jpeg', q);
        return {
          ok: true,
          width: off.width,
          height: off.height,
          imageBase64: dataUrl.split(',')[1] || '',
        };
      }

      if (action === 'screenshot') {
        const q = Number(msg.quality) || 0.85;
        const dataUrl = dom.canvas.toDataURL('image/jpeg', q);
        const base64 = dataUrl.split(',')[1] || '';
        return {
          ok: true,
          width: client.width || dom.canvas.width,
          height: client.height || dom.canvas.height,
          imageBase64: base64,
        };
      }

      if (action === 'ui') {
        const res = await this.runShellAny('uiautomator dump /sdcard/.lb_ui.xml >/dev/null 2>&1 && cat /sdcard/.lb_ui.xml');
        const xml = res.stdout || '';
        const elements = [];
        const nodeRe = /<node\s+([^>]+?)\/?>/g;
        let m;
        while ((m = nodeRe.exec(xml)) !== null) {
          const attrs = m[1];
          const getAttr = (k) => {
            const am = attrs.match(new RegExp(`${k}="([^"]*)"`));
            return am ? am[1] : '';
          };
          const text = getAttr('text');
          const desc = getAttr('content-desc');
          const id = getAttr('resource-id').split('/').pop() || '';
          const clickable = getAttr('clickable') === 'true';
          const bounds = getAttr('bounds');
          const bm = bounds.match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
          if (!bm) continue;
          if (!text && !desc && !clickable) continue;
          const x = Math.round((Number(bm[1]) + Number(bm[3])) / 2);
          const y = Math.round((Number(bm[2]) + Number(bm[4])) / 2);
          elements.push({ text, desc, id, clickable, x, y });
        }
        return { ok: true, elements: elements.slice(0, 120) };
      }

      if (action === 'tap') {
        await executeCommandLine(`tap ${Number(msg.x)} ${Number(msg.y)}`);
        return { ok: true };
      }
      if (action === 'swipe') {
        await executeCommandLine(
          `swipe ${Number(msg.x1)} ${Number(msg.y1)} ${Number(msg.x2)} ${Number(msg.y2)} ${Number(msg.durationMs) || 260}`
        );
        return { ok: true };
      }
      if (action === 'text') {
        await executeCommandLine(`text ${msg.text || ''}`);
        return { ok: true };
      }
      if (action === 'key') {
        await executeCommandLine(`key ${msg.keycode || 'HOME'}`);
        return { ok: true };
      }
      if (action === 'app') {
        await executeCommandLine(`app ${msg.package || ''}`);
        return { ok: true };
      }
      if (action === 'screen') {
        await executeCommandLine(`screen ${msg.on ? 'on' : 'off'}`);
        return { ok: true };
      }
      if (action === 'shell') {
        const out = await this.runShellAny(msg.command || '');
        return { ok: out.ok !== false, stdout: out.stdout || '', stderr: out.stderr || '' };
      }

      return { ok: false, error: `Lệnh không hỗ trợ: ${action}` };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  },
};

const DEFAULT_AI_RELAY_URL = 'https://linhbridge-relay.onrender.com';

function getStartAllCommand() {
  const relayUrl = ($('ai-relay-url')?.value.trim() || localStorage.getItem('lb_ai_relay_url') || DEFAULT_AI_RELAY_URL).replace(/\/+$/, '');
  return `cd ~/linkbridge-android-web && ./start-all.sh ${relayUrl}`;
}

function syncStartAllCmdUi() {
  const cmd = getStartAllCommand();
  document.querySelectorAll('.startall-cmd-text').forEach((el) => {
    el.textContent = cmd;
  });
}

aiBridge.saveCreds();
$('ai-relay-url').value = localStorage.getItem('lb_ai_relay_url') || DEFAULT_AI_RELAY_URL;
$('ai-room-id').value = aiBridge.roomId;
$('ai-room-token').value = aiBridge.token;
syncStartAllCmdUi();

$('ai-relay-url')?.addEventListener('input', syncStartAllCmdUi);

document.querySelectorAll('.btn-copy-startall').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const cmd = getStartAllCommand();
    try {
      await navigator.clipboard.writeText(cmd);
      const orig = btn.textContent;
      btn.textContent = 'Đã copy!';
      toast('Đã copy lệnh mở Local + Phòng AI! Dán vào Terminal Linux là chạy.', 'ok');
      setTimeout(() => { btn.textContent = orig; }, 1600);
    } catch {
      toast('Không tự copy được — hãy bôi đen đoạn lệnh bên dưới để copy.', 'err');
    }
  });
});

const openAiModal = () => {
  syncStartAllCmdUi();
  $('ai-feedback').className = 'modal-feedback';
  $('ai-modal').showModal();
};
$('btn-ai-bridge')?.addEventListener('click', openAiModal);
$('btn-ai-bridge-chip')?.addEventListener('click', openAiModal);
$('btn-close-ai')?.addEventListener('click', () => $('ai-modal').close());
$('ai-modal')?.addEventListener('click', (e) => { if (e.target === $('ai-modal')) $('ai-modal').close(); });

$('btn-ai-toggle').addEventListener('click', () => {
  if (aiBridge.connected) aiBridge.disconnect();
  else aiBridge.connect();
});
$('btn-cb-share')?.addEventListener('click', () => aiBridge.toggleChromebookShare());
$('btn-ai-regen').addEventListener('click', () => aiBridge.regenerate());
async function copyAiBridgeInfo() {
  const relayUrl = $('ai-relay-url').value.trim() || DEFAULT_AI_RELAY_URL;
  const info = `Relay: ${relayUrl}\nRoom: ${aiBridge.roomId}\nToken: ${aiBridge.token}`;
  try {
    await navigator.clipboard.writeText(info);
    toast('Đã copy thông tin AI Bridge để gửi cho AI!', 'ok');
  } catch {
    // Clipboard API may be blocked on an insecure origin or by browser policy.
    const field = document.createElement('textarea');
    field.value = info;
    field.setAttribute('readonly', '');
    field.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    if (copied) {
      toast('Đã copy thông tin AI Bridge để gửi cho AI!', 'ok');
    } else {
      if (!$('ai-modal').open) openAiModal();
      aiBridge.setFeedback(false, 'Không tự copy được. Hãy chọn và copy thông tin bên dưới.');
      const fallback = $('ai-feedback');
      fallback.textContent = info;
      fallback.style.userSelect = 'text';
      fallback.style.whiteSpace = 'pre-wrap';
    }
  }
}
$('btn-ai-copy').addEventListener('click', copyAiBridgeInfo);
$('btn-ai-copy-chip')?.addEventListener('click', copyAiBridgeInfo);

// ==========================================================================
// Screen Video Recorder (Canvas Video + Phone Audio -> WebM Download)
// ==========================================================================

const hwRecordVideo = $('hw-record-video');
let screenRecorder = null;
let screenRecordChunks = [];
let screenRecordTimer = null;
let screenRecordStartedAt = 0;

function formatRecTime(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function stopScreenRecording() {
  if (screenRecordTimer) {
    clearInterval(screenRecordTimer);
    screenRecordTimer = null;
  }
  hwRecordVideo?.classList.remove('is-recording');
  if (dom.recBadge && !state.recordingMacro) {
    dom.recBadge.classList.remove('visible');
    dom.recBadge.textContent = '● ĐANG GHI MACRO';
  }
  if (screenRecorder && screenRecorder.state !== 'inactive') {
    try { screenRecorder.stop(); } catch {}
  }
}

async function toggleScreenRecording() {
  if (screenRecorder && screenRecorder.state !== 'inactive') {
    stopScreenRecording();
    return;
  }
  if (!state.connected && !state.demoMode) {
    toast('Hãy kết nối điện thoại trước khi quay video.', 'warn');
    return;
  }
  if (typeof MediaRecorder === 'undefined' || typeof dom.canvas?.captureStream !== 'function') {
    toast('Trình duyệt không hỗ trợ quay video màn hình.', 'err');
    return;
  }

  try {
    if (state.connected && !state.audioMuted) {
      await client.ensureAudioContext();
    }
    const videoStream = dom.canvas.captureStream(30);
    const tracks = [...videoStream.getVideoTracks()];
    const audioStream = client.getAudioStream?.();
    if (audioStream) {
      tracks.push(...audioStream.getAudioTracks());
    }
    const combined = new MediaStream(tracks);
    const mimeCandidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    screenRecordChunks = [];
    screenRecorder = new MediaRecorder(combined, mimeType ? { mimeType, videoBitsPerSecond: 6_000_000 } : undefined);

    screenRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) screenRecordChunks.push(ev.data);
    };
    screenRecorder.onstop = () => {
      videoStream.getTracks().forEach((t) => t.stop());
      if (screenRecordChunks.length > 0) {
        const blob = new Blob(screenRecordChunks, { type: mimeType || 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        a.href = url;
        a.download = `LinhBridge-S26-${stamp}.webm`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        toast(`Đã lưu video quay màn hình (${(blob.size / (1024 * 1024)).toFixed(1)} MB)!`, 'ok');
      }
      screenRecordChunks = [];
      screenRecorder = null;
    };

    screenRecorder.start(500);
    screenRecordStartedAt = Date.now();
    hwRecordVideo?.classList.add('is-recording');
    if (dom.recBadge) {
      dom.recBadge.textContent = '● QUAY 00:00';
      dom.recBadge.classList.add('visible');
    }
    screenRecordTimer = setInterval(() => {
      const sec = Math.floor((Date.now() - screenRecordStartedAt) / 1000);
      if (dom.recBadge) dom.recBadge.textContent = `● QUAY ${formatRecTime(sec)}`;
    }, 500);
    toast(audioStream ? 'Đang quay video màn hình S26 (có âm thanh)...' : 'Đang quay video màn hình S26...', 'ok');
  } catch (err) {
    toast(`Không thể quay video: ${err.message}`, 'err');
    stopScreenRecording();
  }
}

hwRecordVideo?.addEventListener('click', toggleScreenRecording);

// ==========================================================================
// 2-Way File Transfer: Drag & Drop Upload (Chromebook -> S26) + Pull (S26 -> Chromebook)
// ==========================================================================

const dropOverlay = $('drop-overlay');
const btnFileUpload = $('btn-file-upload');
const fileUploadInput = $('file-upload-input');
const fileDirTabs = $('file-dir-tabs');
const btnReloadFiles = $('btn-reload-files');
const phoneFilesList = $('phone-files-list');
let activePhoneDir = 'camera';
let dragDepth = 0;

function formatBytesShort(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function uploadFilesToPhone(fileList, { silent = false } = {}) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return [];
  const results = [];

  if (state.mode === 'webusb' && state.webUsbDriver) {
    for (const file of files) {
      if (!silent) toast(`Đang gửi "${file.name}" (${formatBytesShort(file.size)}) qua USB sang S26...`, 'ok');
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const data = await state.webUsbDriver.pushFile(file.name, bytes);
        results.push({
          ok: true,
          name: data.name || file.name,
          remotePath: data.remotePath || '',
          mimeType: file.type || '',
          installed: Boolean(data.installed),
        });
        if (!silent) {
          if (data.installed) {
            toast(`Đã cài đặt APK "${data.name}" qua USB lên S26 thành công!`, 'ok');
          } else {
            toast(`Đã gửi "${data.name}" vào /Download (hiện ngay trong Bộ sưu tập)!`, 'ok');
          }
        }
      } catch (err) {
        results.push({ ok: false, name: file.name, error: err.message });
        if (!silent) toast(`Lỗi gửi "${file.name}" qua USB: ${err.message}`, 'err');
      }
    }
    if (activePhoneDir === 'downloads') loadPhoneFiles('downloads');
    return results;
  }

  const serial = state.selectedSerial || dom.deviceSelect?.value;
  if (!serial) {
    if (!silent) toast('Hãy kết nối điện thoại (USB trực tiếp hoặc Wi-Fi Bridge) trước khi gửi file.', 'warn');
    return files.map((file) => ({ ok: false, name: file.name, error: 'Chưa kết nối điện thoại.' }));
  }

  for (const file of files) {
    if (!silent) toast(`Đang gửi "${file.name}" (${formatBytesShort(file.size)}) sang S26...`, 'ok');
    try {
      const res = await fetch(apiUrl(`/api/device/${encodeURIComponent(serial)}/push`), {
        method: 'POST',
        headers: { 'X-File-Name': encodeURIComponent(file.name) },
        body: file,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const errMsg = data.error || `Gửi "${file.name}" thất bại.`;
        results.push({ ok: false, name: file.name, error: errMsg });
        if (!silent) toast(errMsg, 'err');
      } else {
        results.push({
          ok: true,
          name: data.name || file.name,
          remotePath: data.remotePath || '',
          mimeType: file.type || '',
          installed: Boolean(data.installed),
        });
        if (!silent) {
          if (data.installed) {
            toast(`Đã cài đặt APK "${data.name}" lên S26 thành công!`, 'ok');
          } else {
            toast(`Đã gửi "${data.name}" vào /Download (hiện ngay trong Bộ sưu tập)!`, 'ok');
          }
        }
      }
    } catch (err) {
      results.push({ ok: false, name: file.name, error: err.message });
      if (!silent) toast(`Lỗi gửi "${file.name}": ${err.message}`, 'err');
    }
  }
  if (activePhoneDir === 'downloads') loadPhoneFiles('downloads');
  return results;
}

function handlePhonePasteEvent(e) {
  if (!state.connected && !state.demoMode) return;
  const activeDoc = getActiveDocument();
  if (isTypingInWebUi(e.target) || isTypingInWebUi(activeDoc.activeElement)) return;
  if (activeDoc.querySelector('dialog[open]')) return;

  handledPasteSeq = pendingCtrlVPasteSeq;
  e.preventDefault();
  resetImeBuffer();

  const items = Array.from(e.clipboardData?.items || []);
  const files = [];
  for (const it of items) {
    if (it.kind === 'file') {
      const f = it.getAsFile();
      if (f) {
        if (!f.name || f.name === 'image.png') {
          const ext = (f.type?.split('/')[1] || 'png').replace('jpeg', 'jpg');
          const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
          files.push(new File([f], `paste-${stamp}.${ext}`, { type: f.type || 'image/png' }));
        } else {
          files.push(f);
        }
      }
    }
  }
  if (files.length === 1 && files[0].type?.startsWith('image/')) {
    if (state.demoMode) return;
    pasteImageFileToPhone(files[0]);
    return;
  }
  if (files.length > 0) {
    if (state.demoMode) return;
    uploadFilesToPhone(files);
    return;
  }

  const clipText = e.clipboardData?.getData('text/plain');
  if (clipText) {
    if (state.demoMode) demo.appendText(clipText);
    else sendClipboardPaste(clipText);
    toast('Đã dán chữ từ Clipboard máy tính', 'ok');
    return;
  }

  if (!state.demoMode) sendCtrlVKeystrokes();
}

window.addEventListener('paste', handlePhonePasteEvent);

if (dom.stageArea && dropOverlay) {
  dom.stageArea.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepth += 1;
    dropOverlay.classList.add('is-visible');
  });
  dom.stageArea.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  dom.stageArea.addEventListener('dragleave', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.classList.remove('is-visible');
  });
  dom.stageArea.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.classList.remove('is-visible');
    if (e.dataTransfer?.files?.length) {
      uploadFilesToPhone(e.dataTransfer.files);
    }
  });
}

btnFileUpload?.addEventListener('click', () => fileUploadInput?.click());
fileUploadInput?.addEventListener('change', () => {
  if (fileUploadInput.files?.length) {
    uploadFilesToPhone(fileUploadInput.files);
    fileUploadInput.value = '';
  }
});

function setPhoneFilesMessage(text) {
  if (!phoneFilesList) return;
  phoneFilesList.textContent = '';
  const el = document.createElement('div');
  el.className = 'muted-note';
  el.style.fontSize = '12px';
  el.textContent = text;
  phoneFilesList.appendChild(el);
}

async function loadPhoneFiles(dir = activePhoneDir) {
  activePhoneDir = dir;
  fileDirTabs?.querySelectorAll('[data-phone-dir]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.phoneDir === dir);
  });
  if (!phoneFilesList) return;
  const isUsb = state.mode === 'webusb' && state.webUsbDriver;
  const serial = state.selectedSerial || dom.deviceSelect?.value;
  if (!isUsb && !serial) {
    setPhoneFilesMessage('Hãy kết nối S26 (USB trực tiếp hoặc Wi-Fi Bridge) để duyệt file.');
    return;
  }
  setPhoneFilesMessage('Đang tải danh sách từ S26...');
  try {
    let data;
    if (isUsb) {
      data = await state.webUsbDriver.listFiles(dir);
    } else {
      const res = await fetch(apiUrl(`/api/device/${encodeURIComponent(serial)}/files?dir=${encodeURIComponent(dir)}`));
      data = await res.json();
      if (!res.ok) data.ok = false;
    }
    if (!data || !data.ok) {
      setPhoneFilesMessage(data?.error || 'Không đọc được thư mục.');
      return;
    }
    if (!data.files || data.files.length === 0) {
      setPhoneFilesMessage('Thư mục này chưa có file nào.');
      return;
    }
    phoneFilesList.textContent = '';
    for (const f of data.files) {
      const row = document.createElement('div');
      row.className = 'phone-file-row';
      const meta = document.createElement('div');
      meta.className = 'phone-file-meta';
      const nameEl = document.createElement('span');
      nameEl.className = 'phone-file-name';
      nameEl.textContent = f.name;
      nameEl.title = f.name;
      const subEl = document.createElement('span');
      subEl.className = 'phone-file-sub';
      const dt = f.mtime ? new Date(f.mtime * 1000).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '';
      subEl.textContent = `${formatBytesShort(f.size)}${dt ? ' · ' + dt : ''}`;
      meta.appendChild(nameEl);
      meta.appendChild(subEl);

      if (isUsb) {
        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'btn btn-sm';
        dlBtn.textContent = 'Tải về';
        dlBtn.addEventListener('click', async () => {
          dlBtn.disabled = true;
          dlBtn.textContent = 'Đang tải...';
          try {
            const blob = await state.webUsbDriver.pullFileBlob(f.path);
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = f.name;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 5000);
            toast(`Đã tải "${f.name}" qua USB về máy tính!`, 'ok');
          } catch (err) {
            toast(`Lỗi tải "${f.name}": ${err.message}`, 'err');
          } finally {
            dlBtn.disabled = false;
            dlBtn.textContent = 'Tải về';
          }
        });
        row.appendChild(meta);
        row.appendChild(dlBtn);
      } else {
        const dlBtn = document.createElement('a');
        dlBtn.className = 'btn btn-sm';
        dlBtn.textContent = 'Tải về';
        dlBtn.href = apiUrl(`/api/device/${encodeURIComponent(serial)}/pull?path=${encodeURIComponent(f.path)}`);
        dlBtn.download = f.name;
        row.appendChild(meta);
        row.appendChild(dlBtn);
      }
      phoneFilesList.appendChild(row);
    }
  } catch (err) {
    setPhoneFilesMessage(`Lỗi: ${err.message}`);
  }
}

fileDirTabs?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-phone-dir]');
  if (btn) loadPhoneFiles(btn.dataset.phoneDir);
});
btnReloadFiles?.addEventListener('click', () => loadPhoneFiles(activePhoneDir));

// ==========================================================================
// macOS / MacBook Desktop Shell Integration
// ==========================================================================

function createDemoAppWindowClient(canvas, opts, handlers) {
  const [wStr, hStr] = String(opts.newDisplay || '960x620').split('/')[0].split('x');
  const w = Number(wStr) || 960;
  const h = Number(hStr) || 620;
  canvas.width = w;
  canvas.height = h;
  const ctx2d = canvas.getContext('2d');
  let stopped = false;
  let rafId = null;
  let notesText = `Ghi chú trong cửa sổ ${opts.label || opts.package}\nĐây là cửa sổ app Android độc lập (không có thanh DeX)!`;
  const clicks = [];

  const draw = () => {
    if (stopped) return;
    const isChrome = /chrome/i.test(`${opts.package} ${opts.label}`);
    if (isChrome) {
      ctx2d.fillStyle = '#ffffff';
      ctx2d.fillRect(0, 0, w, h);

      // Clean minimal Google start page (no duplicate header, no debug text)
      const cx = w / 2;
      const cy = Math.max(150, h * 0.36);
      ctx2d.font = '600 54px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
      ctx2d.textAlign = 'center';
      const letters = [
        ['G', '#4285f4'], ['o', '#ea4335'], ['o', '#fbbc05'],
        ['g', '#4285f4'], ['l', '#34a853'], ['e', '#ea4335'],
      ];
      let lx = cx - 92;
      for (const [ch, col] of letters) {
        ctx2d.fillStyle = col;
        ctx2d.fillText(ch, lx, cy);
        lx += ch === 'l' ? 24 : 36;
      }
      ctx2d.textAlign = 'left';

      const boxW = Math.min(540, w - 120);
      const boxX = (w - boxW) / 2;
      const boxY = cy + 28;
      ctx2d.fillStyle = '#ffffff';
      roundRect(ctx2d, boxX, boxY, boxW, 44, 22);
      ctx2d.fill();
      ctx2d.strokeStyle = '#dfe1e5';
      ctx2d.lineWidth = 1.2;
      ctx2d.stroke();
      ctx2d.fillStyle = '#5f6368';
      ctx2d.font = '400 15px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
      ctx2d.fillText('Tìm kiếm trên Google hoặc nhập một URL', boxX + 22, boxY + 27);
    } else {
      const labelLow = `${opts.package} ${opts.label}`.toLowerCase();
      if (/youtube/i.test(labelLow)) {
        ctx2d.fillStyle = '#0f0f0f';
        ctx2d.fillRect(0, 0, w, h);
        const pad = 24;
        const playerW = w - pad * 2;
        const playerH = Math.min(Math.round(h * 0.62), Math.round(playerW * 9 / 16));
        ctx2d.fillStyle = '#18181b';
        roundRect(ctx2d, pad, 18, playerW, playerH, 12);
        ctx2d.fill();
        ctx2d.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx2d.beginPath();
        ctx2d.moveTo(pad + playerW / 2 - 14, 18 + playerH / 2 - 18);
        ctx2d.lineTo(pad + playerW / 2 + 20, 18 + playerH / 2);
        ctx2d.lineTo(pad + playerW / 2 - 14, 18 + playerH / 2 + 18);
        ctx2d.closePath();
        ctx2d.fill();
        ctx2d.fillStyle = '#f1f5f9';
        ctx2d.font = '600 16px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
        ctx2d.fillText('Video đang phát — Chế độ MacBook', pad, 18 + playerH + 30);
        ctx2d.fillStyle = '#94a3b8';
        ctx2d.font = '400 13px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
        ctx2d.fillText('LinhBridge Studio • 60 FPS', pad, 18 + playerH + 54);
      } else if (/zalo|messenger/i.test(labelLow)) {
        ctx2d.fillStyle = '#ffffff';
        ctx2d.fillRect(0, 0, w, h);
        ctx2d.fillStyle = '#f3f4f6';
        roundRect(ctx2d, 22, 24, Math.min(430, w - 80), 42, 16);
        ctx2d.fill();
        ctx2d.fillStyle = '#1d1d1f';
        ctx2d.font = '400 14px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
        ctx2d.fillText('Xin chào! Cửa sổ chat chạy song song với các app khác.', 38, 50);

        const bubbleW = Math.min(340, w - 100);
        ctx2d.fillStyle = /zalo/i.test(labelLow) ? '#dbeafe' : '#0a84ff';
        roundRect(ctx2d, Math.max(22, w - bubbleW - 22), 82, bubbleW, 42, 16);
        ctx2d.fill();
        ctx2d.fillStyle = /zalo/i.test(labelLow) ? '#1e3a8a' : '#ffffff';
        ctx2d.fillText('Đã nhận file và đồng bộ Clipboard!', Math.max(38, w - bubbleW - 6), 108);
      } else if (/facebook/i.test(labelLow)) {
        ctx2d.fillStyle = '#f0f2f5';
        ctx2d.fillRect(0, 0, w, h);
        const cardW = Math.min(620, w - 48);
        const cardX = (w - cardW) / 2;
        ctx2d.fillStyle = '#ffffff';
        roundRect(ctx2d, cardX, 20, cardW, Math.min(260, h - 40), 12);
        ctx2d.fill();
        ctx2d.fillStyle = '#e5e7eb';
        ctx2d.beginPath();
        ctx2d.arc(cardX + 34, 52, 18, 0, Math.PI * 2);
        ctx2d.fill();
        ctx2d.fillStyle = '#1d1d1f';
        ctx2d.font = '600 14px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
        ctx2d.fillText('Bảng tin', cardX + 64, 50);
        ctx2d.fillStyle = '#6b7280';
        ctx2d.font = '400 12px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
        ctx2d.fillText('Vừa xong', cardX + 64, 67);
        ctx2d.fillStyle = '#1d1d1f';
        ctx2d.font = '400 14px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
        ctx2d.fillText('Ứng dụng Android đang chạy độc lập trên Desktop.', cardX + 20, 108);
      } else if (/gmail/i.test(labelLow)) {
        ctx2d.fillStyle = '#ffffff';
        ctx2d.fillRect(0, 0, w, h);
        const mails = [
          ['Google Workspace', 'Bản tóm tắt hoạt động tuần này', '09:41'],
          ['LinhBridge', 'Kết nối USB-C / Wi-Fi đã sẵn sàng', '09:15'],
          ['GitHub', 'Pull request mới cần xem xét', 'Hôm qua'],
        ];
        mails.forEach(([sender, subj, time], i) => {
          const y = 20 + i * 54;
          ctx2d.fillStyle = '#1d1d1f';
          ctx2d.font = '600 13.5px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
          ctx2d.fillText(sender, 24, y + 20);
          ctx2d.fillStyle = '#4b5563';
          ctx2d.font = '400 13.5px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
          ctx2d.fillText(subj, 200, y + 20);
          ctx2d.fillStyle = '#9ca3af';
          ctx2d.font = '400 12px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
          ctx2d.fillText(time, Math.max(24, w - 84), y + 20);
          ctx2d.fillStyle = '#e5e7eb';
          ctx2d.fillRect(20, y + 40, w - 40, 1);
        });
      } else if (/notes/i.test(labelLow)) {
        ctx2d.fillStyle = '#ffffff';
        ctx2d.fillRect(0, 0, w, h);
        ctx2d.fillStyle = '#1d1d1f';
        ctx2d.font = '400 15px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
        notesText.split('\n').forEach((ln, idx) => ctx2d.fillText(ln, 24, 36 + idx * 26));
      } else {
        ctx2d.fillStyle = '#ffffff';
        ctx2d.fillRect(0, 0, w, h);
        ctx2d.fillStyle = '#f3f4f6';
        roundRect(ctx2d, 24, 24, w - 48, Math.min(180, h - 48), 12);
        ctx2d.fill();
        ctx2d.fillStyle = '#1d1d1f';
        ctx2d.font = '400 14px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
        ctx2d.fillText('Nội dung ứng dụng Android đang chạy ở chế độ mô phỏng.', 42, 60);
      }
    }

    const now = performance.now();
    for (let i = clicks.length - 1; i >= 0; i--) {
      const p = (now - clicks[i].t) / 400;
      if (p >= 1) { clicks.splice(i, 1); continue; }
      ctx2d.strokeStyle = `rgba(59, 130, 246, ${1 - p})`;
      ctx2d.lineWidth = 3;
      ctx2d.beginPath();
      ctx2d.arc(clicks[i].x, clicks[i].y, 10 + p * 28, 0, Math.PI * 2);
      ctx2d.stroke();
    }
    rafId = requestAnimationFrame(draw);
  };

  setTimeout(() => {
    if (stopped) return;
    handlers.onMeta?.({ width: w, height: h });
    handlers.onStatus?.('connected');
    rafId = requestAnimationFrame(draw);
  }, 60);

  return {
    width: w,
    height: h,
    sendBinary(buf) {
      if (stopped || !buf) return false;
      const dv = buf instanceof DataView ? buf : new DataView(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength);
      if (dv.getUint8(0) === 2 && dv.byteLength >= 20 && dv.getUint8(1) === 0) {
        clicks.push({ x: dv.getInt32(10), y: dv.getInt32(14), t: performance.now() });
      }
      return true;
    },
    sendJson(msg) {
      if (msg?.type === 'clipboard' && msg.text) notesText += `\n${msg.text}`;
      return true;
    },
    async stop() {
      stopped = true;
      if (rafId) cancelAnimationFrame(rafId);
      handlers.onStatus?.('disconnected');
    },
  };
}

macDesktop = createMacOsDesktop({
  root: dom.macosLayer,
  getBridgeBase,
  getState: () => state,
  getApps: () => state.apps,
  getPinnedApps: () => pinnedAppsSet,
  getDeviceIconUrl: (pkg) => deviceIconUrls.get(pkg) || '',
  getClipboardHistory: () => clipboardHistory,
  getDisplaySize: () => ({
    w: state.demoMode ? demo.width : (client.width || dom.canvas.width || 1920),
    h: state.demoMode ? demo.height : (client.height || dom.canvas.height || 1080),
  }),
  toast,
  runShell: (cmd) => aiBridge.runShellAny(cmd),
  createAppWindowClient: async (canvas, opts, handlers) => {
    if (state.demoMode) {
      return createDemoAppWindowClient(canvas, opts, handlers);
    }
    if (state.mode === 'webusb' && state.webUsbDriver) {
      const winCodec = state.options.videoCodec === 'av1' ? 'av1' : 'h264';
      const winClient = new ScrcpyWebClient(canvas, {
        onStatus: (s, msg) => handlers.onStatus?.(s, msg),
        onMeta: (m) => handlers.onMeta?.(m),
        onResize: (w, h) => handlers.onMeta?.({ width: w, height: h }),
        onError: (msg) => handlers.onError?.(msg),
      });
      const handle = await state.webUsbDriver.createAppStream(
        {
          newDisplay: opts.newDisplay,
          startApp: opts.package,
          bitRate: opts.bitRate || Math.max(8_000_000, state.options.bitRate || 12_000_000),
          maxFps: Math.min(60, state.options.maxFps || 60),
          videoCodec: winCodec,
        },
        {
          onStatus: (s, msg) => winClient.cb.onStatus?.(s, msg),
          onMeta: (m) => winClient.applyMeta(m),
          onVideoPacket: (flags, pts, payload) => winClient.handleVideoPacket(flags, pts, payload),
          onError: (msg) => winClient.cb.onError?.(msg),
        }
      );
      winClient.attachWebUsb(handle, {
        audio: false,
        videoCodec: winCodec,
      });
      return {
        get width() { return winClient.width; },
        get height() { return winClient.height; },
        get lastFrameTime() { return winClient.lastFrameTime || 0; },
        sendBinary: (buf) => winClient.sendBinary(buf),
        sendJson: (msg) => winClient.sendJson(msg),
        stop: async () => {
          winClient.disconnect();
          await handle.stop().catch(() => {});
        },
      };
    }

    if (!state.selectedSerial) throw new Error('Chưa kết nối thiết bị.');
    const winCodec = state.options.videoCodec === 'av1' ? 'av1' : 'h264';
    const winClient = new ScrcpyWebClient(canvas, {
      onStatus: (s, msg) => handlers.onStatus?.(s, msg),
      onMeta: (m) => handlers.onMeta?.(m),
      onResize: (w, h) => handlers.onMeta?.({ width: w, height: h }),
      onError: (msg) => handlers.onError?.(msg),
    });
    winClient.connect(
      state.selectedSerial,
      {
        maxSize: 0,
        bitRate: opts.bitRate || Math.max(8_000_000, state.options.bitRate || 12_000_000),
        maxFps: Math.min(60, state.options.maxFps || 60),
        audio: false,
        stayAwake: false,
        turnScreenOff: false,
        videoCodec: winCodec,
        newDisplay: opts.newDisplay,
        vdSystemDecorations: false,
        vdDestroyContent: true,
        startApp: opts.package,
        win: opts.winId,
      },
      false,
      getBridgeBase()
    );
    return {
      get width() { return winClient.width; },
      get height() { return winClient.height; },
      get lastFrameTime() { return winClient.lastFrameTime || 0; },
      sendBinary: (buf) => winClient.sendBinary(buf),
      sendJson: (msg) => winClient.sendJson(msg),
      stop: async () => {
        winClient.disconnect();
      },
    };
  },
  onLaunchApp: (pkg, label) => {
    if (state.demoMode) {
      demo.activeApp = label || pkg;
      toast(`Đã mở ${label || pkg} (Mô phỏng)`, 'ok');
      return;
    }
    executeCommandLine(`app ${pkg}`);
  },
  onReloadApps: () => loadAppsList(),
  onTogglePinApp: (pkg) => {
    if (pinnedAppsSet.has(pkg)) pinnedAppsSet.delete(pkg);
    else pinnedAppsSet.add(pkg);
    savePinnedApps();
    renderAppsList();
  },
  onExitMacMode: () => toggleMacOsMode(false),
  onSwitchToDex: () => toggleDexMode(true),
  onToggleFullscreen: () => toggleFullscreen(),
  onToggleDrawer: () => {
    dom.appShell?.classList.toggle('mac-drawer-open');
  },
  onPhoneUnlocked: () => {
    state.displayPowerOn = true;
    dom.hwOled?.classList.remove('is-oled-off');
    dom.fsOled?.classList.remove('is-oled-off');
  },
  onToggleOled: () => togglePhysicalDisplayPower(),
  onToggleDarkMode: () => dom.hwDarkMode?.click(),
  onCycleAudio: () => dom.btnAudioToggle?.click(),
  onHardwareKey: (name) => triggerHardwareKey(name),
  onScreenshot: () => dom.hwScreenshot?.click(),
  onUploadClick: () => fileUploadInput?.click(),
  onChangeResolution: (res) => {
    if (dom.setDexRes) dom.setDexRes.value = res;
    state.options.dexRes = res;
    localStorage.setItem('lb_dex_res', res);
    if (state.options.newDisplay) {
      state.options.newDisplay = resolveDexDisplaySpec();
    }
    saveStreamSettings();
    if (state.connected) {
      toast(`Đang đổi độ phân giải MacBook Desktop: ${state.options.newDisplay}...`, 'ok');
      reconnectWithNewSettings();
    } else {
      toast(`Đã chọn độ phân giải: ${res}`, 'ok');
    }
  },
  onListFiles: async (dir) => {
    if (state.demoMode) {
      const demoFiles = {
        camera: [
          { name: '20261214_194500.jpg', path: '/sdcard/DCIM/Camera/20261214_194500.jpg', size: 2_840_120, mtime: 1797245100 },
          { name: '20261214_181205.mp4', path: '/sdcard/DCIM/Camera/20261214_181205.mp4', size: 18_420_000, mtime: 1797239525 },
        ],
        screenshots: [
          { name: 'Screenshot_20261214_S26.png', path: '/sdcard/DCIM/Screenshots/Screenshot_20261214_S26.png', size: 920_400, mtime: 1797241200 },
        ],
        downloads: [
          { name: 'Tai-lieu-du-an.pdf', path: '/sdcard/Download/Tai-lieu-du-an.pdf', size: 1_450_000, mtime: 1797230400 },
        ],
      };
      return demoFiles[dir] || [];
    }
    if (state.mode === 'webusb' && state.webUsbDriver) {
      const data = await state.webUsbDriver.listFiles(dir);
      if (!data?.ok) throw new Error(data?.error || 'Không đọc được thư mục USB.');
      return data.files || [];
    }
    const serial = state.selectedSerial || dom.deviceSelect?.value;
    if (!serial) throw new Error('Chưa kết nối thiết bị.');
    const res = await fetch(apiUrl(`/api/device/${encodeURIComponent(serial)}/files?dir=${encodeURIComponent(dir)}`));
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'Không đọc được thư mục.');
    return data.files || [];
  },
  onDownloadFile: async (file, btnEl) => {
    if (state.demoMode) {
      toast(`[Mô phỏng] Đã tải "${file.name}"`, 'ok');
      return;
    }
    if (state.mode === 'webusb' && state.webUsbDriver) {
      if (btnEl) btnEl.disabled = true;
      try {
        const blob = await state.webUsbDriver.pullFileBlob(file.path);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        toast(`Đã tải "${file.name}" qua USB!`, 'ok');
      } finally {
        if (btnEl) btnEl.disabled = false;
      }
      return;
    }
    const serial = state.selectedSerial || dom.deviceSelect?.value;
    if (!serial) return;
    const a = document.createElement('a');
    a.href = apiUrl(`/api/device/${encodeURIComponent(serial)}/pull?path=${encodeURIComponent(file.path)}`);
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  },
  onRunCommand: async (cmd) => {
    const logs = [];
    terminalLogCollector = logs;
    try {
      await executeCommandLine(cmd);
    } finally {
      terminalLogCollector = null;
    }
    return logs.join('\n') || 'Đã thực thi.';
  },
  onSendClipboard: (text, paste) => {
    if (!text) return toast('Nhập nội dung trước.', 'err');
    addClipboardHistory(text, 'MacBook');
    if (state.demoMode) {
      demo.appendText(text);
      toast('Đã dán vào chế độ Mô phỏng', 'ok');
      return;
    }
    if (!state.connected) return toast('Cần kết nối điện thoại trước.', 'err');
    if (paste) {
      sendClipboardPaste(text);
      toast('Đã gửi & dán vào cửa sổ đang chọn!', 'ok');
    } else {
      getTargetInputClient().sendJson({ type: 'clipboard', text, paste: false });
      toast('Đã đồng bộ sang Clipboard cửa sổ đang chọn!', 'ok');
    }
  },
  onWindowFocused: (pt) => {
    if (pt && Number.isFinite(pt.clientX) && Number.isFinite(pt.clientY)) {
      positionImeProxyAt(pt.clientX, pt.clientY, window);
    }
    setTimeout(focusPhoneKeyboard, 20);
  },
  onCopyLocal: async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Đã sao chép vào Clipboard máy tính', 'ok');
    } catch {}
  },
  onDemoTile: (mode) => demo.setDesktopTile(mode),
  onStageModeChanged: () => updateFullscreenLayout(),
});

// ==========================================================================
// Boot
// ==========================================================================

appendLog('sys', 'LinhBridge v2 sẵn sàng (WebUSB trực tiếp + Wi-Fi Bridge + scrcpy v5.0.1). Gõ "help" để xem lệnh.');
if (!ScrcpyWebClient.isWebCodecsSupported()) {
  appendLog('err', 'Cảnh báo: Trình duyệt không hỗ trợ WebCodecs VideoDecoder. Hãy mở bằng Chrome.');
}
if (!WebUsbScrcpyDriver.isSupported()) {
  dom.btnWebUsb.title = 'Trình duyệt không hỗ trợ WebUSB (hãy dùng Chrome / Edge)';
}

refreshDevices();
setInterval(() => {
  if (!state.connected && !state.connecting) refreshDevices();
}, 6000);
