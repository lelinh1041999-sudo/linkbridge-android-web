/**
 * LinhBridge — Pure Multi-Window macOS Sonoma / Sequoia Desktop OS
 * Every Android app runs in its own independent macOS Window via scrcpy
 * (`vd_system_decorations=false`, `vd_destroy_content=true`) over USB-C, Wi-Fi, or Demo Mode.
 * Real phone app icons are fetched & cached from `/api/app-icon/:pkg` with SVG fallback.
 */

import {
  MOTION_ACTION,
  POINTER_ID_MOUSE,
  encodeTouchEvent,
  encodeScrollEvent,
} from './scrcpy-client.js';

const MAC_AUTOHIDE_KEY = 'lb_mac_dock_autohide';
const MAC_WALLPAPER_KEY = 'lb_mac_wallpaper';
const MAC_CLEAR_ICONS_KEY = 'lb_mac_clear_icons';
const MAC_OPEN_FULL_KEY = 'lb_mac_open_full';
const MAC_SHARPNESS_KEY = 'lb_mac_sharpness';
const MAC_DENSITY_KEY = 'lb_mac_density';
const MAC_APP_PREFS_KEY = 'lb_mac_app_prefs';

const SHARPNESS_PRESETS = {
  standard: { label: 'Tiêu chuẩn', winW: 1280, winH: 800, winDpi: 200, fullW: 1440, fullH: 816, fullDpi: 180, portW: 540, portH: 960, portDpi: 240, bitRate: 6_000_000 },
  hd: { label: 'Sắc nét 1080p', winW: 1440, winH: 900, winDpi: 220, fullW: 1920, fullH: 1080, fullDpi: 240, portW: 720, portH: 1280, portDpi: 300, bitRate: 12_000_000 },
  retina: { label: 'Siêu nét 2K', winW: 1680, winH: 1050, winDpi: 260, fullW: 2560, fullH: 1440, fullDpi: 320, portW: 900, portH: 1600, portDpi: 360, bitRate: 20_000_000 },
};

const DENSITY_PRESETS = {
  compact: { label: 'Gọn như PC', targetCssDpi: 140, targetPortCssDpi: 155, minShortDp: 600 },
  balanced: { label: 'Vừa', targetCssDpi: 195, targetPortCssDpi: 195, minShortDp: 540 },
  large: { label: 'Lớn', targetCssDpi: 250, targetPortCssDpi: 245, minShortDp: 440 },
};

const MOBILE_COLUMN_APPS = new Set([
  'com.facebook.katana',
  'com.facebook.lite',
  'com.instagram.android',
  'com.instagram.barcelona',
  'com.ss.android.ugc.trill',
  'com.zhiliaoapp.musically',
  'com.shopee.vn',
  'com.shopee.jp',
]);

const strippedIconCache = new Map(); // pkg -> transparent PNG dataURL

function stripIconBackground(img, cacheKey) {
  if (strippedIconCache.has(cacheKey)) return strippedIconCache.get(cacheKey);
  try {
    const size = 96;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, size, size);
    const imgData = ctx.getImageData(0, 0, size, size);
    const d = imgData.data;

    // Sample outer border pixels to detect dominant uniform background
    const samples = [];
    const pts = [
      [1, 1], [size - 2, 1], [1, size - 2], [size - 2, size - 2],
      [Math.floor(size / 2), 1], [Math.floor(size / 2), size - 2],
      [1, Math.floor(size / 2)], [size - 2, Math.floor(size / 2)],
    ];
    for (const [sx, sy] of pts) {
      const idx = (sy * size + sx) * 4;
      if (d[idx + 3] < 24) {
        // Already transparent
        return null;
      }
      samples.push([d[idx], d[idx + 1], d[idx + 2]]);
    }

    const colorDist = (r1, g1, b1, r2, g2, b2) =>
      Math.hypot(r1 - r2, g1 - g2, b1 - b2);

    // Find dominant sample among border points
    let bestSeed = samples[0];
    let bestCount = 0;
    for (const s of samples) {
      const cnt = samples.filter((o) => colorDist(s[0], s[1], s[2], o[0], o[1], o[2]) <= 36).length;
      if (cnt > bestCount) {
        bestCount = cnt;
        bestSeed = s;
      }
    }

    if (bestCount < 5) {
      // Non-uniform edge artwork: apply soft circular-squircle alpha mask
      return null;
    }

    const [br, bg, bb] = bestSeed;
    const visited = new Uint8Array(size * size);
    const queue = new Int32Array(size * size);
    let head = 0;
    let tail = 0;

    const tryPush = (x, y) => {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      const p = y * size + x;
      if (visited[p]) return;
      const idx = p * 4;
      const dist = colorDist(d[idx], d[idx + 1], d[idx + 2], br, bg, bb);
      if (dist <= 72) {
        visited[p] = 1;
        queue[tail++] = p;
      }
    };

    for (let x = 0; x < size; x++) {
      tryPush(x, 0);
      tryPush(x, size - 1);
    }
    for (let y = 0; y < size; y++) {
      tryPush(0, y);
      tryPush(size - 1, y);
    }

    let cleared = 0;
    while (head < tail) {
      const p = queue[head++];
      const idx = p * 4;
      const dist = colorDist(d[idx], d[idx + 1], d[idx + 2], br, bg, bb);
      if (dist <= 44) {
        d[idx + 3] = 0;
        cleared++;
        const x = p % size;
        const y = (p - x) / size;
        tryPush(x + 1, y);
        tryPush(x - 1, y);
        tryPush(x, y + 1);
        tryPush(x, y - 1);
      } else if (dist <= 72) {
        const factor = (dist - 44) / 28;
        d[idx + 3] = Math.round(d[idx + 3] * factor);
      }
    }

    // Safety guard: never wipe >82% of an icon
    if (cleared > size * size * 0.82) {
      return null;
    }

    ctx.putImageData(imgData, 0, 0);
    const outUrl = c.toDataURL('image/png');
    strippedIconCache.set(cacheKey, outUrl);
    return outUrl;
  } catch {
    return null;
  }
}

function classifyAppCategory(app) {
  const s = `${app.package || ''} ${app.label || ''}`.toLowerCase();
  if (/facebook|orca|messenger|zalo|line|telegram|tiktok|musically|trill|instagram|whatsapp|discord|twitter|x\.com|threads/.test(s)) {
    return 'social';
  }
  if (/chrome|gmail|\.gm\b|docs|drive|notes|word|excel|powerpoint|copilot|myfiles|files|coccoc|browser|calendar|clock|settings/.test(s)) {
    return 'work';
  }
  if (/youtube|spotify|camera|gallery|photos|music|netflix|game/.test(s)) {
    return 'media';
  }
  return 'other';
}

const KNOWN_APP_LABELS = {
  'com.android.settings': 'Settings',
  'com.android.chrome': 'Google Chrome',
  'com.google.android.youtube': 'YouTube',
  'com.google.android.gm': 'Gmail',
  'com.google.android.apps.maps': 'Google Maps',
  'com.google.android.apps.docs': 'Google Drive',
  'com.google.android.googlequicksearchbox': 'Google',
  'com.android.vending': 'Play Store',
  'com.sec.android.app.camera': 'Camera',
  'com.sec.android.gallery3d': 'Photos',
  'com.sec.android.app.myfiles': 'My Files',
  'com.samsung.android.app.notes': 'Samsung Notes',
  'com.sec.android.app.sbrowser': 'Samsung Internet',
  'com.samsung.android.messaging': 'Messages',
  'com.samsung.android.dialer': 'Phone',
  'com.facebook.katana': 'Facebook',
  'com.facebook.orca': 'Messenger',
  'com.zing.zalo': 'Zalo',
  'jp.naver.line.android': 'LINE',
  'org.telegram.messenger': 'Telegram',
  'com.zhiliaoapp.musically': 'TikTok',
  'com.ss.android.ugc.trill': 'TikTok',
  'com.instagram.android': 'Instagram',
  'com.spotify.music': 'Spotify',
  'com.whatsapp': 'WhatsApp',
  'com.discord': 'Discord',
  'com.microsoft.office.word': 'Word',
  'com.microsoft.office.excel': 'Excel',
  'com.microsoft.office.powerpoint': 'PowerPoint',
  'com.microsoft.copilot': 'Copilot',
  'com.coccoc.trinhduyet': 'Cốc Cốc',
};

const DOCK_PRIORITY_PACKAGES = [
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
];

const SYSTEM_NOISE_RE = /overlay|provider|service|daemon|knox|bixby|allshare|aodservice|smartmirroring|rubin|honeyboard|accessibility|wallpaper|theme|configupdater|facerecognition|biometric|companion|framework|res\.overlay|launcher\.overlay/i;

const SQUIRCLE_PALETTES = [
  ['#3b82f6', '#1d4ed8'],
  ['#0ea5e9', '#0284c7'],
  ['#10b981', '#059669'],
  ['#f59e0b', '#d97706'],
  ['#ec4899', '#be185d'],
  ['#8b5cf6', '#6d28d9'],
  ['#f43f5e', '#e11d48'],
  ['#14b8a6', '#0f766e'],
];

function hashString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function prettifyApp(app) {
  const pkg = app.package || '';
  const rawLabel = (app.label || '').trim();
  if (rawLabel && rawLabel !== pkg && !/^android$/i.test(rawLabel) && rawLabel.toLowerCase() !== 'app') {
    return { package: pkg, label: rawLabel };
  }
  if (KNOWN_APP_LABELS[pkg]) return { package: pkg, label: KNOWN_APP_LABELS[pkg] };
  return { package: pkg, label: rawLabel || pkg || 'App' };
}

function isLaunchableUserApp(app) {
  return Boolean(app?.package);
}

function sfIcon(name, size = 15) {
  const icons = {
    wifi: '<path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><circle cx="12" cy="19.5" r="1.2" fill="currentColor" stroke="none"/>',
    usb: '<circle cx="10" cy="7" r="1.3"/><circle cx="4" cy="20" r="1.3"/><path d="M4.8 19.2 19 5"/><path d="m21 3-3 1 2 2Z"/><path d="M9.3 7.7 5 12l2 5"/><path d="m10 14 5 2 3.5-3.5"/>',
    volume: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9.5 9.5 0 0 1 0 14"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
    contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 0 0-18Z" fill="currentColor" stroke="none"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
    camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
    photo: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
    fullscreen: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>',
    phone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><line x1="12" y1="18" x2="12.01" y2="18"/>',
    desktop: '<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>',
    back: '<polyline points="15 18 9 12 15 6"/>',
    video: '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/>',
    'file-pdf': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><rect x="6" y="13" width="12" height="5" rx="1" fill="#ef4444" stroke="none"/><path d="M8 10h4" stroke="#ef4444"/>',
    'file-ppt': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><rect x="7" y="12" width="10" height="6" rx="1" stroke="#f97316"/><path d="M12 12v6" stroke="#f97316"/>',
    'file-md': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><polyline points="7 17 7 13 9.5 15.5 12 13 12 17" stroke="#3b82f6"/><path d="M15 13v4M13.5 15.5 15 17l1.5-1.5" stroke="#3b82f6"/>',
    'file-doc': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="14" y2="17"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    apps: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;">${icons[name] || ''}</svg>`;
}

function createRefractionMap(width, height, radius, strength) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx2d = canvas.getContext('2d');
  if (!ctx2d) return null;

  const smoothstep = (a, b, x) => {
    const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
    return t * t * (3 - 2 * t);
  };
  const sdBox = (px, py, bx, by) => {
    const dx = Math.abs(px) - bx;
    const dy = Math.abs(py) - by;
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
  };

  const hx = w / 2;
  const hy = h / 2;
  const minHalf = Math.min(hx, hy);
  const r = Math.min(radius, minHalf);
  const offsets = new Float32Array(w * h * 2);
  let max = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - hx;
      const py = y + 0.5 - hy;
      const d = sdBox(px, py, hx - r, hy - r) - r;
      const ratio = Math.min(Math.max(1 - Math.abs(d) / minHalf, 0), 1);
      const len = Math.max(Math.hypot(px, py), 0.0001);
      const k = strength * Math.pow(ratio, 4.2) * smoothstep(1.5, -0.5, d);
      const ox = (-px / len) * k * w;
      const oy = (-py / len) * k * h;
      offsets[(y * w + x) * 2] = ox;
      offsets[(y * w + x) * 2 + 1] = oy;
      max = Math.max(max, Math.abs(ox), Math.abs(oy));
    }
  }

  const scale = Math.max(max * 2, 1);
  const image = ctx2d.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    image.data[i * 4] = Math.round((offsets[i * 2] / scale + 0.5) * 255);
    image.data[i * 4 + 1] = Math.round((offsets[i * 2 + 1] / scale + 0.5) * 255);
    image.data[i * 4 + 2] = 128;
    image.data[i * 4 + 3] = 255;
  }
  ctx2d.putImageData(image, 0, 0);
  return { href: canvas.toDataURL(), scale };
}

function buildLiquidGlassSvgDefs() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'mac-lg-svg-defs');
  svg.setAttribute('aria-hidden', 'true');
  const defs = document.createElementNS(ns, 'defs');

  const specs = [
    { id: 'mac-lg-dock', w: 260, h: 48, r: 24, strength: 0.135, chroma: 0.075 },
    { id: 'mac-lg-widget', w: 220, h: 132, r: 22, strength: 0.115, chroma: 0.065 },
    { id: 'mac-lg-panel', w: 240, h: 220, r: 22, strength: 0.095, chroma: 0.055 },
  ];

  const channels = [
    { factor: (c) => 1 + c, matrix: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', result: 'r' },
    { factor: () => 1, matrix: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', result: 'g' },
    { factor: (c) => 1 - c, matrix: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0', result: 'b' },
  ];

  for (const s of specs) {
    const map = createRefractionMap(s.w, s.h, s.r, s.strength);
    if (!map) continue;
    const filter = document.createElementNS(ns, 'filter');
    filter.setAttribute('id', s.id);
    filter.setAttribute('x', '0');
    filter.setAttribute('y', '0');
    filter.setAttribute('width', '100%');
    filter.setAttribute('height', '100%');
    filter.setAttribute('color-interpolation-filters', 'sRGB');

    const feImage = document.createElementNS(ns, 'feImage');
    feImage.setAttribute('href', map.href);
    feImage.setAttribute('x', '0');
    feImage.setAttribute('y', '0');
    feImage.setAttribute('width', '100%');
    feImage.setAttribute('height', '100%');
    feImage.setAttribute('preserveAspectRatio', 'none');
    feImage.setAttribute('result', 'map');
    filter.appendChild(feImage);

    for (const ch of channels) {
      const disp = document.createElementNS(ns, 'feDisplacementMap');
      disp.setAttribute('in', 'SourceGraphic');
      disp.setAttribute('in2', 'map');
      disp.setAttribute('scale', String((map.scale * ch.factor(s.chroma)).toFixed(2)));
      disp.setAttribute('xChannelSelector', 'R');
      disp.setAttribute('yChannelSelector', 'G');
      disp.setAttribute('result', `d_${ch.result}`);

      const cm = document.createElementNS(ns, 'feColorMatrix');
      cm.setAttribute('in', `d_${ch.result}`);
      cm.setAttribute('type', 'matrix');
      cm.setAttribute('values', ch.matrix);
      cm.setAttribute('result', ch.result);

      filter.append(disp, cm);
    }

    const blendRG = document.createElementNS(ns, 'feBlend');
    blendRG.setAttribute('in', 'r');
    blendRG.setAttribute('in2', 'g');
    blendRG.setAttribute('mode', 'screen');
    blendRG.setAttribute('result', 'rg');

    const blendRGB = document.createElementNS(ns, 'feBlend');
    blendRGB.setAttribute('in', 'rg');
    blendRGB.setAttribute('in2', 'b');
    blendRGB.setAttribute('mode', 'screen');

    filter.append(blendRG, blendRGB);
    defs.appendChild(filter);
  }

  svg.appendChild(defs);
  return svg;
}

function attachLiquidGlassSheen(el) {
  if (!el) return;
  let raf = 0;
  let lastX = 0;
  let lastY = 0;
  const flush = () => {
    raf = 0;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    el.style.setProperty('--lg-mx', `${Math.round(lastX - rect.left)}px`);
    el.style.setProperty('--lg-my', `${Math.round(lastY - rect.top)}px`);
  };
  el.addEventListener('pointermove', (e) => {
    lastX = e.clientX;
    lastY = e.clientY;
    el.style.setProperty('--lg-hover', '1');
    if (!raf) raf = requestAnimationFrame(flush);
  }, { passive: true });
  el.addEventListener('pointerleave', () => {
    el.style.setProperty('--lg-hover', '0');
  }, { passive: true });
}

function makeRichSvg(innerMarkup, viewBox = '0 0 64 64', size = 46) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', viewBox);
  svg.innerHTML = innerMarkup;
  return svg;
}

function buildFallbackSvg(kind, pkg = '', label = '', size = 46, borderless = false) {
  const key = `${kind} ${pkg} ${label}`.toLowerCase();

  if (kind === 'finder') {
    return makeRichSvg(`
      <defs>
        <linearGradient id="mfL" x1="0" y1="0" x2="0.15" y2="1">
          <stop offset="0" stop-color="#60d5ff"/>
          <stop offset="0.52" stop-color="#1d9bf0"/>
          <stop offset="1" stop-color="#005ce6"/>
        </linearGradient>
        <linearGradient id="mfR" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#ffffff"/>
          <stop offset="0.55" stop-color="#dbeafe"/>
          <stop offset="1" stop-color="#9cc2ff"/>
        </linearGradient>
        <linearGradient id="mfEdge" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="rgba(0,0,0,0.22)"/>
          <stop offset="1" stop-color="rgba(0,0,0,0)"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="64" height="64" fill="url(#mfR)"/>
      <path d="M0 0h34.5c-3.8 14-5.4 24.5-3.2 35h7.2c-2.6 10-4.2 18.5-4.5 29H0V0Z" fill="url(#mfL)"/>
      <path d="M34.5 0c-3.8 14-5.4 24.5-3.2 35h7.2c-2.6 10-4.2 18.5-4.5 29h3.5c.3-10.5 1.9-19 4.5-29h-7.2c-2.2-10.5-.6-21 3.2-35h-3.5Z" fill="url(#mfEdge)"/>
      <rect x="17.5" y="19" width="3.8" height="8.5" rx="1.9" fill="#0f172a"/>
      <rect x="43" y="19" width="3.8" height="8.5" rx="1.9" fill="#0f172a"/>
      <path d="M15.5 41.5c8.5 7 24.5 7 33 0" fill="none" stroke="#0f172a" stroke-width="3" stroke-linecap="round"/>
    `, '0 0 64 64', size);
  }

  if (kind === 'launchpad') {
    return makeRichSvg(`
      <defs>
        <linearGradient id="mlpbg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#e0f2fe"/>
          <stop offset="0.5" stop-color="#eef2ff"/>
          <stop offset="1" stop-color="#fce7f3"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="64" height="64" fill="url(#mlpbg)"/>
      <rect x="9" y="9" width="12.5" height="12.5" rx="3.8" fill="#ff5f57"/>
      <rect x="25.75" y="9" width="12.5" height="12.5" rx="3.8" fill="#febc2e"/>
      <rect x="42.5" y="9" width="12.5" height="12.5" rx="3.8" fill="#28c840"/>
      <rect x="9" y="25.75" width="12.5" height="12.5" rx="3.8" fill="#38bdf8"/>
      <rect x="25.75" y="25.75" width="12.5" height="12.5" rx="3.8" fill="#6366f1"/>
      <rect x="42.5" y="25.75" width="12.5" height="12.5" rx="3.8" fill="#a855f7"/>
      <rect x="9" y="42.5" width="12.5" height="12.5" rx="3.8" fill="#ec4899"/>
      <rect x="25.75" y="42.5" width="12.5" height="12.5" rx="3.8" fill="#14b8a6"/>
      <rect x="42.5" y="42.5" width="12.5" height="12.5" rx="3.8" fill="#f97316"/>
    `, '0 0 64 64', size);
  }

  if (kind === 'terminal') {
    return makeRichSvg(`
      <defs>
        <linearGradient id="mtm" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#3a3d46"/>
          <stop offset="1" stop-color="#17191e"/>
        </linearGradient>
        <linearGradient id="mtmIn" x1="0" y1="0" x2="0.2" y2="1">
          <stop offset="0" stop-color="#111318"/>
          <stop offset="1" stop-color="#07080c"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="64" height="64" fill="url(#mtm)"/>
      <rect x="5" y="5" width="54" height="54" rx="11" fill="url(#mtmIn)" stroke="rgba(255,255,255,0.16)" stroke-width="1.2"/>
      <path d="M15 21.5 25.5 30 15 38.5" fill="none" stroke="#f8fafc" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="29" y1="39.5" x2="43.5" y2="39.5" stroke="#34d399" stroke-width="3.8" stroke-linecap="round"/>
    `, '0 0 64 64', size);
  }

  if (kind === 'clipboard') {
    return makeRichSvg(`
      <defs>
        <linearGradient id="mcbBg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#ffd54f"/>
          <stop offset="1" stop-color="#f59e0b"/>
        </linearGradient>
        <linearGradient id="mcbClip" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#f8fafc"/>
          <stop offset="1" stop-color="#cbd5e1"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="64" height="64" fill="url(#mcbBg)"/>
      <rect x="13" y="13" width="38" height="42" rx="6.5" fill="#ffffff" stroke="rgba(180,83,9,0.22)" stroke-width="1"/>
      <rect x="21" y="8" width="22" height="9" rx="4.5" fill="url(#mcbClip)" stroke="rgba(100,116,139,0.35)" stroke-width="1"/>
      <line x1="20" y1="26" x2="44" y2="26" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round"/>
      <line x1="20" y1="34" x2="44" y2="34" stroke="#cbd5e1" stroke-width="2.6" stroke-linecap="round"/>
      <line x1="20" y1="42" x2="35" y2="42" stroke="#cbd5e1" stroke-width="2.6" stroke-linecap="round"/>
    `, '0 0 64 64', size);
  }

  if (kind === 'screenshot') {
    return makeRichSvg(`
      <defs>
        <linearGradient id="mshot" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#60a5fa"/>
          <stop offset="0.55" stop-color="#3b82f6"/>
          <stop offset="1" stop-color="#1d4ed8"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="64" height="64" fill="url(#mshot)"/>
      <path d="M15 23v-6a2.5 2.5 0 0 1 2.5-2.5h6M40.5 14.5h6A2.5 2.5 0 0 1 49 17v6M49 41v6a2.5 2.5 0 0 1-2.5 2.5h-6M23.5 49.5h-6A2.5 2.5 0 0 1 15 47v-6" fill="none" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round"/>
      <rect x="21.5" y="23" width="21" height="18" rx="4" fill="rgba(255,255,255,0.2)" stroke="#ffffff" stroke-width="2.2"/>
      <circle cx="32" cy="32" r="4" fill="#ffffff"/>
    `, '0 0 64 64', size);
  }

  if (kind === 'downloads') {
    return makeRichSvg(`
      <defs>
        <linearGradient id="mdl" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#7dd3fc"/>
          <stop offset="0.55" stop-color="#0ea5e9"/>
          <stop offset="1" stop-color="#0369a1"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="64" height="64" fill="url(#mdl)"/>
      <circle cx="32" cy="32" r="20" fill="rgba(255,255,255,0.16)" stroke="rgba(255,255,255,0.35)" stroke-width="1.2"/>
      <path d="M32 20v19m0 0-7.5-7.5M32 39l7.5-7.5" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="22" y1="45.5" x2="42" y2="45.5" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round"/>
    `, '0 0 64 64', size);
  }

  if (kind === 'trash') {
    return makeRichSvg(`
      <defs>
        <linearGradient id="mtrBg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#475569"/>
          <stop offset="1" stop-color="#1e293b"/>
        </linearGradient>
        <linearGradient id="mtr" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="#cbd5e1"/>
          <stop offset="0.45" stop-color="#f8fafc"/>
          <stop offset="1" stop-color="#94a3b8"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="64" height="64" fill="url(#mtrBg)"/>
      <path d="M18 19h28l-3 31.5a4 4 0 0 1-4 3.5H25a4 4 0 0 1-4-3.5L18 19Z" fill="url(#mtr)"/>
      <ellipse cx="32" cy="19" rx="14.5" ry="3.8" fill="#e2e8f0" stroke="#94a3b8" stroke-width="0.9"/>
      <line x1="25.5" y1="26" x2="26.5" y2="46" stroke="#475569" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="32" y1="26" x2="32" y2="46" stroke="#475569" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="38.5" y1="26" x2="37.5" y2="46" stroke="#475569" stroke-width="2.2" stroke-linecap="round"/>
    `, '0 0 64 64', size);
  }

  if (/sec\.android\.app\.camera|camera/.test(key)) {
    return makeRichSvg(`
      <defs>
        <linearGradient id="mcamBody" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#f1f5f9"/>
          <stop offset="0.48" stop-color="#cbd5e1"/>
          <stop offset="1" stop-color="#94a3b8"/>
        </linearGradient>
        <linearGradient id="mcamBand" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#27272a"/>
          <stop offset="1" stop-color="#09090b"/>
        </linearGradient>
        <radialGradient id="mlensRing" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.65" stop-color="#18181b"/>
          <stop offset="0.88" stop-color="#52525b"/>
          <stop offset="1" stop-color="#e4e4e7"/>
        </radialGradient>
        <radialGradient id="mlensGlass" cx="0.38" cy="0.34" r="0.68">
          <stop offset="0" stop-color="#38bdf8"/>
          <stop offset="0.36" stop-color="#1e40af"/>
          <stop offset="0.72" stop-color="#0f172a"/>
          <stop offset="1" stop-color="#020617"/>
        </radialGradient>
      </defs>
      <rect x="0" y="0" width="64" height="64" fill="url(#mcamBody)"/>
      <rect x="0" y="16" width="64" height="36" fill="url(#mcamBand)"/>
      <circle cx="32" cy="34" r="18.5" fill="url(#mlensRing)"/>
      <circle cx="32" cy="34" r="14" fill="#09090b" stroke="#3f3f46" stroke-width="1.2"/>
      <circle cx="32" cy="34" r="10.2" fill="url(#mlensGlass)"/>
      <circle cx="28" cy="29.5" r="3" fill="#e0f2fe" opacity="0.85"/>
      <circle cx="36" cy="38" r="1.8" fill="#a855f7" opacity="0.55"/>
      <circle cx="52" cy="22" r="2.2" fill="#fbbf24"/>
      <rect x="11" y="7" width="11" height="4.5" rx="2" fill="#64748b"/>
    `, '0 0 64 64', size);
  }

  if (kind === 'exit') {
    return makeRichSvg(`
      <rect x="0" y="0" width="64" height="64" fill="#334155"/>
      <rect x="19" y="10" width="26" height="44" rx="6" fill="rgba(255,255,255,0.12)" stroke="#f8fafc" stroke-width="3"/>
      <circle cx="32" cy="47" r="2.2" fill="#f8fafc"/>
    `, '0 0 64 64', size);
  }

  if (/chrome/.test(key)) {
    return makeRichSvg(`
      <rect x="0" y="0" width="64" height="64" fill="#ffffff"/>
      <circle cx="32" cy="32" r="24" fill="#fbbc05"/>
      <path d="M11.2 20A24 24 0 0 1 52.8 20H32Z" fill="#ea4335"/>
      <path d="M11.2 20A24 24 0 0 0 32 56L42.5 38Z" fill="#34a853"/>
      <circle cx="32" cy="32" r="10.8" fill="#ffffff"/>
      <circle cx="32" cy="32" r="8.4" fill="#1a73e8"/>
    `, '0 0 64 64', size);
  }

  if (/youtube/.test(key)) {
    return makeRichSvg(`
      <rect x="0" y="0" width="64" height="64" fill="#ffffff"/>
      <rect x="8" y="15.5" width="48" height="33" rx="10" fill="#ff0000"/>
      <polygon points="27,24 41,32 27,40" fill="#ffffff"/>
    `, '0 0 64 64', size);
  }

  if (/facebook\.katana|facebook/.test(key)) {
    return makeRichSvg(`
      <defs><linearGradient id="mfb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1993ff"/><stop offset="1" stop-color="#0866ff"/></linearGradient></defs>
      <rect x="0" y="0" width="64" height="64" fill="url(#mfb)"/>
      <path d="M36 58V37h7l1-8h-8v-5c0-2.4.7-4 4.2-4H44v-7.2c-.8-.1-3.3-.3-6.2-.3-6.2 0-10.3 3.8-10.3 10.6V29h-7v8h7v21h8.5Z" fill="#ffffff"/>
    `, '0 0 64 64', size);
  }

  if (/facebook\.orca|messenger/.test(key)) {
    return makeRichSvg(`
      <defs><linearGradient id="mmsg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0099ff"/><stop offset="0.55" stop-color="#a033ff"/><stop offset="1" stop-color="#ff5280"/></linearGradient></defs>
      <rect x="0" y="0" width="64" height="64" fill="#ffffff"/>
      <path d="M32 10c-12.7 0-22.5 9.1-22.5 21 0 6.5 3.1 12.3 8.2 16.1V55l7.8-4.3c2.1.6 4.2.9 6.5.9 12.7 0 22.5-9.1 22.5-21C54.5 19.1 44.7 10 32 10Z" fill="url(#mmsg)"/>
      <path d="M19 35l9-9.5 5 5.2 9-5.2-9 9.5-5-5.2L19 35Z" fill="#ffffff"/>
    `, '0 0 64 64', size);
  }

  if (/zalo/.test(key)) {
    return makeRichSvg(`
      <defs><linearGradient id="mzalo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e88ff"/><stop offset="1" stop-color="#005ce6"/></linearGradient></defs>
      <rect x="0" y="0" width="64" height="64" fill="url(#mzalo)"/>
      <path d="M11 16h42a6 6 0 0 1 6 6v19a6 6 0 0 1-6 6H25l-10 6.5V47h-4a6 6 0 0 1-6-6V22a6 6 0 0 1 6-6Z" fill="rgba(255,255,255,0.14)"/>
      <text x="32" y="38" text-anchor="middle" font-family="Inter,sans-serif" font-weight="800" font-size="16" fill="#ffffff">Zalo</text>
    `, '0 0 64 64', size);
  }

  if (/line\.android|\bline\b/.test(key)) {
    return makeRichSvg(`
      <rect x="0" y="0" width="64" height="64" fill="#06c755"/>
      <ellipse cx="32" cy="31" rx="22" ry="17" fill="rgba(255,255,255,0.16)"/>
      <text x="32" y="36" text-anchor="middle" font-family="Inter,sans-serif" font-weight="800" font-size="14" fill="#ffffff">LINE</text>
    `, '0 0 64 64', size);
  }

  if (/\.gm\b|gmail/.test(key)) {
    return makeRichSvg(`
      <rect x="0" y="0" width="64" height="64" fill="#ffffff"/>
      <path d="M10 18v28h9V27l13 10 13-10v19h9V18l-22 16.5L10 18Z" fill="#ea4335"/>
      <path d="M10 18v28h9V27z" fill="#4285f4"/>
      <path d="M54 18v28h-9V27z" fill="#34a853"/>
    `, '0 0 64 64', size);
  }

  if (/notes|keep/.test(key)) {
    return makeRichSvg(`
      <defs><linearGradient id="mnotes" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbbf24"/><stop offset="1" stop-color="#f59e0b"/></linearGradient></defs>
      <rect x="0" y="0" width="64" height="64" fill="#ffffff"/>
      <rect x="0" y="0" width="64" height="18" fill="url(#mnotes)"/>
      <line x1="0" y1="18" x2="64" y2="18" stroke="#e2e8f0" stroke-width="1"/>
      <line x1="12" y1="30" x2="52" y2="30" stroke="#cbd5e1" stroke-width="2.4" stroke-linecap="round"/>
      <line x1="12" y1="40" x2="52" y2="40" stroke="#cbd5e1" stroke-width="2.4" stroke-linecap="round"/>
      <line x1="12" y1="50" x2="36" y2="50" stroke="#cbd5e1" stroke-width="2.4" stroke-linecap="round"/>
    `, '0 0 64 64', size);
  }

  if (/gallery|photos/.test(key)) {
    return makeRichSvg(`
      <rect x="0" y="0" width="64" height="64" fill="#ffffff"/>
      <ellipse cx="32" cy="16" rx="6" ry="11" fill="#f97316" opacity="0.92"/>
      <ellipse cx="43" cy="21" rx="6" ry="11" transform="rotate(45 43 21)" fill="#eab308" opacity="0.92"/>
      <ellipse cx="48" cy="32" rx="11" ry="6" fill="#22c55e" opacity="0.92"/>
      <ellipse cx="43" cy="43" rx="6" ry="11" transform="rotate(-45 43 43)" fill="#06b6d4" opacity="0.92"/>
      <ellipse cx="32" cy="48" rx="6" ry="11" fill="#3b82f6" opacity="0.92"/>
      <ellipse cx="21" cy="43" rx="6" ry="11" transform="rotate(45 21 43)" fill="#8b5cf6" opacity="0.92"/>
      <ellipse cx="16" cy="32" rx="11" ry="6" fill="#ec4899" opacity="0.92"/>
      <ellipse cx="21" cy="21" rx="6" ry="11" transform="rotate(-45 21 21)" fill="#ef4444" opacity="0.92"/>
    `, '0 0 64 64', size);
  }

  if (/settings/.test(key)) {
    return makeRichSvg(`
      <defs>
        <linearGradient id="msetCh" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#94a3b8"/>
          <stop offset="0.5" stop-color="#64748b"/>
          <stop offset="1" stop-color="#334155"/>
        </linearGradient>
        <linearGradient id="msetGear" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#f8fafc"/>
          <stop offset="1" stop-color="#94a3b8"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="64" height="64" fill="url(#msetCh)"/>
      <circle cx="32" cy="32" r="22" fill="#1e293b" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
      <circle cx="32" cy="32" r="15.5" fill="none" stroke="url(#msetGear)" stroke-width="5.5" stroke-dasharray="5.2 3.4"/>
      <circle cx="32" cy="32" r="12" fill="none" stroke="url(#msetGear)" stroke-width="3.2"/>
      <circle cx="32" cy="32" r="6.5" fill="#0f172a" stroke="#cbd5e1" stroke-width="1.8"/>
    `, '0 0 64 64', size);
  }

  if (/tiktok|musically|trill/.test(key)) {
    return makeRichSvg(`
      <rect x="0" y="0" width="64" height="64" fill="#09090b"/>
      <path d="M36 12v25a9 9 0 1 1-6.5-8.6v5.6a3.6 3.6 0 1 0 2.5 3.4V12h4c1.5 4.8 5.2 8.2 10 9v5c-4-.3-7.4-1.9-10-4.4Z" fill="#25f4ee" transform="translate(-1.5,-1)"/>
      <path d="M36 12v25a9 9 0 1 1-6.5-8.6v5.6a3.6 3.6 0 1 0 2.5 3.4V12h4c1.5 4.8 5.2 8.2 10 9v5c-4-.3-7.4-1.9-10-4.4Z" fill="#fe2c55" transform="translate(1.5,1)"/>
      <path d="M36 12v25a9 9 0 1 1-6.5-8.6v5.6a3.6 3.6 0 1 0 2.5 3.4V12h4c1.5 4.8 5.2 8.2 10 9v5c-4-.3-7.4-1.9-10-4.4Z" fill="#ffffff"/>
    `, '0 0 64 64', size);
  }

  if (/telegram/.test(key)) {
    return makeRichSvg(`
      <defs><linearGradient id="mtg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#37aee2"/><stop offset="1" stop-color="#1e96c8"/></linearGradient></defs>
      <rect x="0" y="0" width="64" height="64" fill="url(#mtg)"/>
      <path d="M47 18L15 30.5c-2.1.8-2.1 2.1-.4 2.6l8.1 2.5 18.8-11.8c.9-.6 1.7-.3 1 .4L27.3 38l-.6 8.3c.8 0 1.2-.4 1.6-.8l4-3.9 8.3 6.1c1.5.8 2.6.4 3-1.4L49 20.4c.5-2.1-.8-3.1-2-2.4Z" fill="#ffffff"/>
    `, '0 0 64 64', size);
  }

  if (/myfiles|files/.test(key)) {
    return makeRichSvg(`
      <rect x="0" y="0" width="64" height="64" fill="#ffffff"/>
      <path d="M10 19h17l4 4h23a4 4 0 0 1 4 4v20a5 5 0 0 1-5 5H11a5 5 0 0 1-5-5V23a4 4 0 0 1 4-4Z" fill="#38bdf8"/>
    `, '0 0 64 64', size);
  }

  const pal = SQUIRCLE_PALETTES[hashString(pkg || label) % SQUIRCLE_PALETTES.length];
  const el = document.createElement('div');
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.style.borderRadius = borderless ? '50%' : `${Math.round(size * 0.24)}px`;
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.style.background = pal[0];
  const letter = document.createElement('span');
  letter.style.fontWeight = '700';
  letter.style.fontSize = `${Math.round(size * 0.43)}px`;
  letter.style.color = '#ffffff';
  letter.textContent = (label || pkg || 'A').trim().charAt(0).toUpperCase();
  el.appendChild(letter);
  return el;
}

export function renderAppIconBadge(pkg = '', label = '', sizePx = 46, iconBaseUrl = '', clearBg = false, deviceIconUrl = '') {
  const wrap = document.createElement('div');
  if (deviceIconUrl) {
    wrap.className = 'mac-app-badge-wrap is-device-icon';
    wrap.style.width = `${sizePx}px`;
    wrap.style.height = `${sizePx}px`;
    wrap.style.borderRadius = `${Math.round(sizePx * 0.225)}px`;
    const img = document.createElement('img');
    img.className = 'mac-app-icon-img is-loaded is-device-icon';
    img.alt = '';
    img.decoding = 'async';
    img.src = deviceIconUrl;
    wrap.appendChild(img);
    return wrap;
  }

  wrap.className = 'mac-app-badge-wrap';
  wrap.style.width = `${sizePx}px`;
  wrap.style.height = `${sizePx}px`;
  wrap.style.borderRadius = `${Math.round(sizePx * 0.225)}px`;
  const fallbackEl = buildFallbackSvg('app', pkg, label, sizePx, false);
  wrap.appendChild(fallbackEl);

  if (pkg && pkg.includes('.')) {
    const img = document.createElement('img');
    img.className = 'mac-app-icon-img';
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.crossOrigin = 'anonymous';
    img.addEventListener('load', () => {
      fallbackEl.style.opacity = '0';
      img.classList.add('is-loaded');
    });
    img.addEventListener('error', () => {
      fallbackEl.style.opacity = '1';
      img.remove();
    });
    img.src = `${iconBaseUrl}/api/app-icon/${encodeURIComponent(pkg)}`;
    wrap.appendChild(img);
  }
  return wrap;
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatFinderDate(mtimeSec) {
  const sec = Number(mtimeSec) || 0;
  if (!sec) return '—';
  const d = new Date(sec * 1000);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${mi}`;
}

export function createMacOsDesktop(ctx) {
  const root = ctx.root;
  if (!root) throw new Error('Missing #macos-desktop-layer');

  let active = false;
  let clockTimer = null;
  let lockTimer = null;
  let deviceLocked = false;
  let lockCheckInFlight = false;
  let openDropdown = null;
  let spotlightOpen = false;
  let launchpadOpen = false;
  let ccOpen = false;
  let dockAutoHide = localStorage.getItem(MAC_AUTOHIDE_KEY) === 'true';
  let openAppsFullScreen = localStorage.getItem(MAC_OPEN_FULL_KEY) === 'true';
  let appSharpness = SHARPNESS_PRESETS[localStorage.getItem(MAC_SHARPNESS_KEY)] ? localStorage.getItem(MAC_SHARPNESS_KEY) : 'hd';
  let appDensity = DENSITY_PRESETS[localStorage.getItem(MAC_DENSITY_KEY)] ? localStorage.getItem(MAC_DENSITY_KEY) : 'balanced';
  let appPrefs = (() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(MAC_APP_PREFS_KEY) || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  })();
  function getAppPref(pkg) {
    return (pkg && appPrefs[pkg]) || null;
  }
  function saveAppPref(pkg, patch) {
    if (!pkg || !patch) return;
    const next = { ...(appPrefs[pkg] || {}), ...patch };
    for (const k of Object.keys(next)) {
      if (next[k] === null || next[k] === undefined) delete next[k];
    }
    appPrefs[pkg] = next;
    try { localStorage.setItem(MAC_APP_PREFS_KEY, JSON.stringify(appPrefs)); } catch {}
  }
  function clearAppPrefs() {
    appPrefs = {};
    try { localStorage.removeItem(MAC_APP_PREFS_KEY); } catch {}
  }
  let desktopPoliciesApplied = false;
  let wallpaper = localStorage.getItem(MAC_WALLPAPER_KEY) || 'tahoe';
  let wallpaperList = [];
  let wallpaperCategory = 'Tất cả';
  const LEGACY_WALLPAPERS = new Set(['tahoe', 'sequoia', 'sonoma', 'ventura']);
  let clearIcons = localStorage.getItem(MAC_CLEAR_ICONS_KEY) === 'true';
  let appsCategory = 'all';
  let batteryLevel = null;
  let batteryCharging = false;
  let activeAppName = 'Finder';
  let spotlightMatches = [];
  let spotlightSelIdx = 0;
  let finderDir = 'camera';
  let utilTopZ = 60;
  let appWinZ = 22;
  let focusedAppPkg = null;
  let simBrightness = 82;
  let simVolume = 70;
  const termHistory = [];
  let termHistIdx = -1;

  // Active independent Android app windows (pkg -> window record)
  const appWindows = new Map();

  const iconBase = () => (ctx.getBridgeBase?.() || '');

  const SYSTEM_DOCK_ITEMS = [
    { id: 'finder', label: 'Finder', kind: 'finder', onClick: () => openWindow('finder') },
    { id: 'launchpad', label: 'Launchpad', kind: 'launchpad', onClick: () => toggleLaunchpad() },
    { id: 'clipboard', label: 'Clipboard', kind: 'clipboard', onClick: () => openWindow('clipboard') },
    { id: 'terminal', label: 'Terminal', kind: 'terminal', onClick: () => openWindow('terminal') },
    { id: 'screenshot', label: 'Chụp màn hình', kind: 'screenshot', onClick: () => ctx.onScreenshot?.() },
    { id: 'settings', label: 'Cài đặt MacBook', kind: 'settings', onClick: () => openWindow('settings') },
  ];

  root.innerHTML = '';

  // 0. macOS Sequoia/Sonoma Wallpaper & Desktop Widgets
  const wallpaperEl = document.createElement('div');
  wallpaperEl.className = 'mac-wallpaper';
  wallpaperEl.dataset.wallpaper = wallpaper;

  const widgetsEl = document.createElement('aside');
  widgetsEl.className = 'mac-desktop-widgets';
  widgetsEl.innerHTML = `
    <div class="mac-widget-card">
      <div class="mac-w-clock-day" id="mac-w-day">THỨ HAI</div>
      <div class="mac-w-clock-time" id="mac-w-time">20:20</div>
      <div class="mac-w-clock-sub" id="mac-w-date">14 tháng 12, 2026</div>
    </div>
    <div class="mac-widget-card">
      <div class="mac-w-dev-head">
        <span class="mac-w-dev-title">Samsung Galaxy S26</span>
        <span class="mac-w-dev-pill" id="mac-w-conn">USB-C</span>
      </div>
      <div style="font-size:12px;color:rgba(255,255,255,0.85);display:flex;justify-content:space-between;">
        <span>Pin thiết bị</span>
        <strong id="mac-w-bat">--%</strong>
      </div>
      <div class="mac-w-bat-bar"><div class="mac-w-bat-fill" id="mac-w-bat-fill"></div></div>
      <div style="display:flex;gap:6px;">
        <button type="button" class="mac-w-restore-btn" id="mac-w-launchpad">Launchpad</button>
        <button type="button" class="mac-w-restore-btn" id="mac-w-spotlight">Tìm App</button>
      </div>
    </div>
  `;

  // 1. Menu Bar (Dynamic app menus, clean native tray)
  const menubar = document.createElement('header');
  menubar.className = 'mac-menubar';
  menubar.innerHTML = `
    <div class="mac-menu-left">
      <div class="mac-menu-item-wrap">
        <button type="button" class="mac-menu-btn mac-menu-brand" data-mac-menu="apple" title="LinhBridge MacBook Menu">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.33c.64-.78 1.08-1.86.96-2.94-.93.04-2.06.62-2.72 1.4-.58.68-1.1 1.79-.96 2.84 1.04.08 2.08-.52 2.72-1.3"/></svg>
        </button>
        <div class="mac-dropdown" data-mac-dd="apple"></div>
      </div>
      <span class="mac-active-app" id="mac-active-app">Finder</span>
      <div id="mac-menu-dynamic" style="display:flex;align-items:center;gap:1px;"></div>
    </div>
    <div class="mac-menu-right">
      <span class="mac-tray-btn" id="mac-conn-tray" title="Trạng thái kết nối">${sfIcon('wifi', 13)}</span>
      <button type="button" class="mac-tray-btn" id="mac-btn-spotlight" title="Spotlight Search (Alt+Space)">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.5" y2="16.5"/></svg>
      </button>
      <button type="button" class="mac-tray-btn" id="mac-btn-cc" title="Control Center">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2.2" fill="currentColor"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="15" cy="17" r="2.2" fill="currentColor"/></svg>
      </button>
      <span class="mac-tray-btn" id="mac-battery-wrap" title="Pin điện thoại">
        <svg width="18" height="11" viewBox="0 0 24 14" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1" y="2" width="19" height="10" rx="2.5"/><rect id="mac-bat-svg-fill" x="3.2" y="4" width="14" height="6" rx="1" fill="currentColor" stroke="none"/><path d="M22 5v4" stroke-linecap="round"/></svg>
        <span class="mac-battery-text" id="mac-battery-text">--%</span>
      </span>
      <span class="mac-clock" id="mac-clock">--:--</span>
    </div>
  `;

  // 2. Floating Dock & True Fullscreen Top Edge Sensor
  const topHoverZone = document.createElement('div');
  topHoverZone.className = 'mac-top-hover-zone';

  const dockHoverZone = document.createElement('div');
  dockHoverZone.className = 'mac-dock-hover-zone';

  const dockWrap = document.createElement('div');
  dockWrap.className = 'mac-dock-wrap';
  const dockEl = document.createElement('nav');
  dockEl.className = 'mac-dock';
  dockEl.setAttribute('aria-label', 'MacBook Dock');
  dockWrap.appendChild(dockEl);

  let dockMagResetTimer = null;
  dockEl.addEventListener('pointermove', (e) => {
    if (dockMagResetTimer) {
      clearTimeout(dockMagResetTimer);
      dockMagResetTimer = null;
    }
    dockEl.classList.add('is-magnifying');
    const items = dockEl.querySelectorAll('.mac-dock-item');
    items.forEach((item) => {
      const rect = item.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const dist = Math.abs(e.clientX - centerX);
      const radius = 92;
      const scale = dist < radius ? 1 + 0.36 * Math.cos((dist / radius) * (Math.PI / 2)) : 1;
      item.style.setProperty('--dock-scale', scale.toFixed(3));
    });
  });
  dockEl.addEventListener('pointerleave', () => {
    dockEl.querySelectorAll('.mac-dock-item').forEach((item) => {
      item.style.setProperty('--dock-scale', '1');
    });
    if (dockMagResetTimer) clearTimeout(dockMagResetTimer);
    dockMagResetTimer = setTimeout(() => {
      dockEl.classList.remove('is-magnifying');
      dockMagResetTimer = null;
    }, 130);
  });

  // 3. Spotlight
  const spotlightBackdrop = document.createElement('div');
  spotlightBackdrop.className = 'mac-spotlight-backdrop';
  spotlightBackdrop.innerHTML = `
    <div class="mac-spotlight" role="dialog" aria-label="Spotlight Search">
      <div class="mac-spotlight-input-row">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.1" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.5" y2="16.5"/></svg>
        <input id="mac-spotlight-input" class="mac-spotlight-input" type="search" placeholder="Spotlight: mở app thành cửa sổ Mac riêng, hành động, hoặc lệnh..." autocomplete="off" />
      </div>
      <div id="mac-spotlight-results" class="mac-spotlight-results"></div>
      <div class="mac-spotlight-foot">
        <span>↑/↓ chọn · Enter mở · Esc đóng</span>
        <span>Alt + Space</span>
      </div>
    </div>
  `;

  // 4. macOS 26 Tahoe Floating Liquid Glass Apps Drawer
  const launchpadEl = document.createElement('div');
  launchpadEl.className = 'mac-launchpad';
  launchpadEl.innerHTML = `
    <div class="mac-apps-window" role="dialog" aria-label="Ứng dụng">
      <div class="mac-launchpad-top">
        <input id="mac-launchpad-search" class="mac-launchpad-search" type="search" placeholder="Tìm ứng dụng trên điện thoại..." autocomplete="off" />
        <button type="button" class="mac-cc-btn" id="mac-lp-reload" style="flex:0 0 auto; width:auto;">↻ Tải lại</button>
        <button type="button" class="mac-cc-btn" id="mac-lp-close" style="flex:0 0 auto; width:auto;">Đóng</button>
      </div>
      <div class="mac-apps-cats" id="mac-apps-cats">
        <span class="mac-apps-cat-lens" aria-hidden="true"></span>
        <button type="button" class="mac-apps-cat-btn is-active" data-app-cat="all">Tất cả</button>
        <button type="button" class="mac-apps-cat-btn" data-app-cat="social">Mạng xã hội</button>
        <button type="button" class="mac-apps-cat-btn" data-app-cat="work">Công việc</button>
        <button type="button" class="mac-apps-cat-btn" data-app-cat="media">Giải trí</button>
        <button type="button" class="mac-apps-cat-btn" data-app-cat="other">Khác</button>
      </div>
      <div id="mac-launchpad-grid" class="mac-launchpad-grid"></div>
    </div>
  `;

  // 5. macOS Control Center (Circular Icon Modules + Glass Sliders)
  const ccEl = document.createElement('div');
  ccEl.className = 'mac-cc';
  ccEl.innerHTML = `
    <div class="mac-cc-grid">
      <button type="button" class="mac-cc-card is-active" id="mac-cc-conn">
        <span class="mac-cc-circle" id="mac-cc-conn-icon">${sfIcon('wifi', 15)}</span>
        <span class="mac-cc-card-text">
          <span class="mac-cc-card-title" id="mac-cc-conn-title">Kết nối</span>
          <span class="mac-cc-card-sub" id="mac-cc-conn-sub">USB-C / Wi-Fi</span>
        </span>
      </button>
      <button type="button" class="mac-cc-card" id="mac-cc-audio">
        <span class="mac-cc-circle">${sfIcon('volume', 15)}</span>
        <span class="mac-cc-card-text">
          <span class="mac-cc-card-title">Âm thanh</span>
          <span class="mac-cc-card-sub" id="mac-cc-audio-sub">Loa PC</span>
        </span>
      </button>
      <button type="button" class="mac-cc-card" id="mac-cc-oled">
        <span class="mac-cc-circle">${sfIcon('moon', 15)}</span>
        <span class="mac-cc-card-text">
          <span class="mac-cc-card-title">Màn hình ĐT</span>
          <span class="mac-cc-card-sub" id="mac-cc-oled-sub">Đang bật</span>
        </span>
      </button>
      <button type="button" class="mac-cc-card" id="mac-cc-dark">
        <span class="mac-cc-circle">${sfIcon('contrast', 15)}</span>
        <span class="mac-cc-card-text">
          <span class="mac-cc-card-title">Nền tối</span>
          <span class="mac-cc-card-sub">Dark Mode ĐT</span>
        </span>
      </button>
    </div>
    <div class="mac-cc-slider-box">
      <div class="mac-cc-slider-head">
        <span>Độ sáng màn hình</span>
        <span id="mac-cc-bright-val">82%</span>
      </div>
      <div class="mac-cc-slider-row">
        ${sfIcon('sun', 14)}
        <input id="mac-cc-bright" class="mac-cc-range" type="range" min="10" max="100" value="82" aria-label="Độ sáng" />
      </div>
    </div>
    <div class="mac-cc-slider-box">
      <div class="mac-cc-slider-head">
        <span>Âm lượng</span>
        <span id="mac-cc-vol-val">70%</span>
      </div>
      <div class="mac-cc-slider-row">
        ${sfIcon('volume', 14)}
        <input id="mac-cc-vol" class="mac-cc-range" type="range" min="0" max="100" value="70" aria-label="Âm lượng" />
      </div>
    </div>
    <div class="mac-cc-actions">
      <button type="button" class="mac-cc-btn" id="mac-cc-settings">${sfIcon('settings', 13)} Cài đặt MacBook</button>
      <button type="button" class="mac-cc-btn" id="mac-cc-fullscreen">${sfIcon('fullscreen', 13)} Toàn MH</button>
    </div>
    <div class="mac-cc-actions">
      <button type="button" class="mac-cc-btn" id="mac-cc-phone">${sfIcon('home', 13)} Điện thoại</button>
      <button type="button" class="mac-cc-btn" id="mac-cc-dex">${sfIcon('fullscreen', 13)} Samsung DeX</button>
    </div>
  `;

  const TRAFFIC_LIGHTS_HTML = `
    <div class="mac-traffic-lights">
      <button type="button" class="mac-tl mac-tl-close" title="Đóng"><svg class="mac-tl-glyph" viewBox="0 0 8 8" aria-hidden="true"><path d="M1.7 1.7 6.3 6.3M6.3 1.7 1.7 6.3" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/></svg></button>
      <button type="button" class="mac-tl mac-tl-min" title="Thu nhỏ"><svg class="mac-tl-glyph" viewBox="0 0 8 8" aria-hidden="true"><path d="M1.5 4h5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/></svg></button>
      <button type="button" class="mac-tl mac-tl-max" title="Phóng to / Thu gọn"><svg class="mac-tl-glyph mac-tl-glyph-fs" viewBox="0 0 8 8" aria-hidden="true"><polygon points="1.4,4.7 1.4,6.6 3.3,6.6" fill="currentColor"/><polygon points="6.6,3.3 6.6,1.4 4.7,1.4" fill="currentColor"/></svg><svg class="mac-tl-glyph mac-tl-glyph-plus" viewBox="0 0 8 8" aria-hidden="true"><path d="M4 1.5v5M1.5 4h5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/></svg></button>
    </div>
  `;

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Alt') root.classList.add('is-alt-down');
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Alt') root.classList.remove('is-alt-down');
  });
  window.addEventListener('blur', () => root.classList.remove('is-alt-down'));

  function setFocusedWindowEl(targetEl) {
    root.querySelectorAll('.mac-window.is-focused, .mac-app-window.is-focused').forEach((w) => {
      if (w !== targetEl) w.classList.remove('is-focused');
    });
    if (targetEl) targetEl.classList.add('is-focused');
  }

  const UTIL_MENU_NAMES = {
    finder: 'Finder',
    terminal: 'Terminal',
    clipboard: 'Clipboard',
    settings: 'Cài đặt MacBook',
  };

  // 6. Floating Utility Windows (Finder, Terminal, Clipboard, System Settings)
  const finderWin = createUtilityWindowShell('finder', 'Finder — Tệp trên điện thoại', 660, 420, 70, 56, { split: true });
  finderWin.body.innerHTML = `
    <div class="mac-finder-layout">
      <aside class="mac-finder-sidebar">
        <div class="mac-split-side-head" data-mac-drag-handle="1">${TRAFFIC_LIGHTS_HTML}</div>
        <div class="mac-finder-sec">Thiết bị</div>
        <button type="button" class="mac-finder-nav is-active" data-mac-dir="camera">${sfIcon('camera', 14)} Ảnh chụp</button>
        <button type="button" class="mac-finder-nav" data-mac-dir="screenshots">${sfIcon('photo', 14)} Ảnh màn hình</button>
        <button type="button" class="mac-finder-nav" data-mac-dir="downloads">${sfIcon('download', 14)} Download</button>
      </aside>
      <div class="mac-finder-main">
        <div class="mac-finder-toolbar" data-mac-drag-handle="1">
          <div class="mac-finder-tb-left">
            <div class="mac-finder-nav-arrows">
              <button type="button" class="mac-finder-arrow-btn" id="mac-finder-back" title="Quay lại" disabled>‹</button>
              <button type="button" class="mac-finder-arrow-btn" id="mac-finder-fwd" title="Tiến tới" disabled>›</button>
            </div>
            <span id="mac-finder-title" class="mac-finder-title">Ảnh chụp</span>
            <span id="mac-finder-path" class="mac-finder-path">/sdcard/DCIM/Camera</span>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0;">
            <button type="button" class="mac-win-pill-btn" id="mac-finder-upload">+ Gửi file</button>
            <button type="button" class="mac-win-pill-btn" id="mac-finder-reload" title="Tải lại">↻</button>
          </div>
        </div>
        <div class="mac-finder-cols">
          <span>Tên</span>
          <span>Ngày sửa đổi</span>
          <span>Kích thước</span>
        </div>
        <div id="mac-finder-list" class="mac-finder-list"></div>
      </div>
    </div>
  `;
  finderWin.bindSplitChrome();

  const terminalWin = createUtilityWindowShell('terminal', 'Terminal — ADB & LinhBridge Shell', 560, 340, 120, 76);
  terminalWin.body.innerHTML = `
    <div class="mac-term-body">
      <div id="mac-term-out" class="mac-term-out">LinhBridge MacBook Terminal sẵn sàng. Gõ: help, battery, wm size, key HOME...</div>
      <form id="mac-term-form" class="mac-term-form">
        <span class="mac-term-prompt">s26 ~ %</span>
        <input id="mac-term-input" class="mac-term-input" type="text" placeholder="Nhập lệnh ADB / LinhBridge..." autocomplete="off" />
      </form>
    </div>
  `;

  const clipboardWin = createUtilityWindowShell('clipboard', 'Clipboard — Đồng bộ 2 chiều', 440, 330, 160, 88);
  clipboardWin.body.innerHTML = `
    <div class="mac-clip-body">
      <textarea id="mac-clip-send" class="mac-clip-textarea" placeholder="Nhập hoặc dán chữ Tiếng Việt để dán sang cửa sổ đang chọn..."></textarea>
      <div class="mac-cc-actions">
        <button type="button" class="mac-cc-btn is-primary" id="mac-clip-paste">Gửi &amp; Dán ngay</button>
        <button type="button" class="mac-cc-btn" id="mac-clip-copy">Chỉ chép Clipboard</button>
      </div>
      <div class="mac-clip-section-title">Nhận từ điện thoại &amp; Lịch sử</div>
      <div id="mac-clip-hist" class="mac-clip-hist"></div>
    </div>
  `;

  const settingsWin = createUtilityWindowShell('settings', 'Cài đặt MacBook', 640, 460, 110, 56, { split: true });
  settingsWin.body.innerHTML = `
    <div class="mac-settings-layout">
      <aside class="mac-settings-sidebar">
        <div class="mac-split-side-head" data-mac-drag-handle="1">${TRAFFIC_LIGHTS_HTML}</div>
        <button type="button" class="mac-settings-nav is-active" data-settings-tab="wallpaper">${sfIcon('photo', 14)} Hình nền</button>
        <button type="button" class="mac-settings-nav" data-settings-tab="display">${sfIcon('fullscreen', 14)} Màn hình &amp; Độ nét</button>
        <button type="button" class="mac-settings-nav" data-settings-tab="dock">${sfIcon('apps', 14)} Dock &amp; Cửa sổ</button>
        <button type="button" class="mac-settings-nav" data-settings-tab="system">${sfIcon('settings', 14)} Hệ thống</button>
      </aside>
      <div class="mac-settings-main">
        <div class="mac-settings-toolbar" data-mac-drag-handle="1">
          <span class="mac-settings-pane-title" id="mac-settings-pane-title">Hình nền</span>
        </div>
        <div class="mac-settings-panels">
          <div class="mac-settings-panel is-active" data-settings-panel="wallpaper">
            <div>
              <div class="mac-set-group-label">Hình nền Desktop</div>
              <div class="mac-set-group">
                <div class="mac-set-row" style="flex-direction:column;align-items:stretch;gap:10px;">
                  <div class="mac-wall-header">
                    <div class="mac-wall-cats" id="mac-wall-cats">
                      <button type="button" class="mac-wall-chip is-active" data-wall-cat="Tất cả">Tất cả</button>
                      <button type="button" class="mac-wall-chip" data-wall-cat="macOS">macOS</button>
                      <button type="button" class="mac-wall-chip" data-wall-cat="Thiên nhiên">Thiên nhiên</button>
                      <button type="button" class="mac-wall-chip" data-wall-cat="Trừu tượng">Trừu tượng</button>
                    </div>
                    <span class="mac-wall-count" id="mac-wall-count">Đang tải...</span>
                  </div>
                  <div class="mac-wall-grid" id="mac-wall-grid"></div>
                </div>
              </div>
            </div>
            <div>
              <div class="mac-set-group-label">Biểu tượng ứng dụng</div>
              <div class="mac-set-group">
                <div class="mac-set-row">
                  <div>
                    <div class="mac-set-row-label">Kiểu icon Dock &amp; Launchpad</div>
                    <div class="mac-set-row-sub">Squircle chuẩn hoặc kính trong Tahoe</div>
                  </div>
                  <div class="mac-cc-wall-row">
                    <button type="button" class="mac-wall-chip" data-icon-style="squircle">Squircle</button>
                    <button type="button" class="mac-wall-chip" data-icon-style="clear">Kính trong</button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="mac-settings-panel" data-settings-panel="display">
            <div>
              <div class="mac-set-group-label">Chất lượng hình ảnh cửa sổ app</div>
              <div class="mac-set-group">
                <div class="mac-set-row">
                  <div>
                    <div class="mac-set-row-label">Độ nét truyền tải</div>
                    <div class="mac-set-row-sub">Áp dụng khi mở mới hoặc cập nhật cửa sổ Android</div>
                  </div>
                  <div class="mac-cc-wall-row">
                    <button type="button" class="mac-wall-chip" data-sharpness="standard">Tiêu chuẩn</button>
                    <button type="button" class="mac-wall-chip" data-sharpness="hd">Sắc nét 1080p</button>
                    <button type="button" class="mac-wall-chip" data-sharpness="retina">Siêu nét 2K</button>
                  </div>
                </div>
                <div class="mac-set-row">
                  <div>
                    <div class="mac-set-row-label">Mật độ hiển thị (DPI)</div>
                    <div class="mac-set-row-sub">Tự động giữ đúng cỡ chữ theo màn hình (mặc định: Vừa)</div>
                  </div>
                  <div class="mac-cc-wall-row">
                    <button type="button" class="mac-wall-chip" data-density="compact">Gọn như PC</button>
                    <button type="button" class="mac-wall-chip" data-density="balanced">Vừa</button>
                    <button type="button" class="mac-wall-chip" data-density="large">Lớn</button>
                  </div>
                </div>
                <div class="mac-set-row">
                  <div>
                    <div class="mac-set-row-label">Kích thước &amp; DPI nhớ riêng từng app</div>
                    <div class="mac-set-row-sub">Tự nhớ vị trí, cỡ cửa sổ và độ thu phóng bạn đã chỉnh cho mỗi app</div>
                  </div>
                  <button type="button" class="mac-wall-chip" id="mac-set-reset-app-prefs">Đặt lại mặc định</button>
                </div>
              </div>
            </div>
          </div>

          <div class="mac-settings-panel" data-settings-panel="dock">
            <div>
              <div class="mac-set-group-label">Thanh Dock &amp; Hành vi cửa sổ</div>
              <div class="mac-set-group">
                <div class="mac-set-row">
                  <div>
                    <div class="mac-set-row-label">Tự động ẩn thanh Dock</div>
                    <div class="mac-set-row-sub">Rê chuột xuống cạnh dưới để hiện Dock</div>
                  </div>
                  <button type="button" role="switch" aria-checked="false" class="mac-switch" id="mac-set-autohide"><span class="mac-switch-knob"></span></button>
                </div>
                <div class="mac-set-row">
                  <div>
                    <div class="mac-set-row-label">Mở ứng dụng mới toàn màn hình</div>
                    <div class="mac-set-row-sub">Mở rộng tối đa đến mép trên Dock</div>
                  </div>
                  <button type="button" role="switch" aria-checked="false" class="mac-switch" id="mac-set-openfull"><span class="mac-switch-knob"></span></button>
                </div>
              </div>
            </div>
            <div>
              <div class="mac-set-group-label">Sắp xếp cửa sổ đang chọn</div>
              <div class="mac-set-group">
                <div class="mac-set-row">
                  <div class="mac-set-row-label">Bố cục nhanh</div>
                  <div class="mac-cc-wall-row">
                    <button type="button" class="mac-cc-btn" id="mac-set-tile-left">Nửa trái</button>
                    <button type="button" class="mac-cc-btn" id="mac-set-tile-right">Nửa phải</button>
                    <button type="button" class="mac-cc-btn" id="mac-set-tile-full">Phóng to</button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="mac-settings-panel" data-settings-panel="system">
            <div>
              <div class="mac-set-group-label">Phiên kết nối LinhBridge</div>
              <div class="mac-set-group">
                <div class="mac-set-row">
                  <div>
                    <div class="mac-set-row-label">Bảng điều khiển ADB &amp; USB-C</div>
                    <div class="mac-set-row-sub">Mở ngăn kéo lệnh và cấu hình gốc</div>
                  </div>
                  <button type="button" class="mac-cc-btn" id="mac-set-drawer">Mở Bảng Lệnh</button>
                </div>
                <div class="mac-set-row">
                  <div>
                    <div class="mac-set-row-label">Chuyển sang Samsung DeX</div>
                    <div class="mac-set-row-sub">Mở màn hình rời 16:9 kiểu Samsung DeX</div>
                  </div>
                  <button type="button" class="mac-cc-btn" id="mac-set-dex">Mở DeX</button>
                </div>
                <div class="mac-set-row">
                  <div>
                    <div class="mac-set-row-label">Giao diện MacBook Desktop</div>
                    <div class="mac-set-row-sub">Quay lại giao diện điện thoại thông thường</div>
                  </div>
                  <button type="button" class="mac-cc-btn is-danger" id="mac-set-exit">Về Điện thoại</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
  settingsWin.bindSplitChrome();

  const dockCtx = document.createElement('div');
  dockCtx.className = 'mac-dock-ctx';

  const appWindowsContainer = document.createElement('div');
  appWindowsContainer.className = 'mac-app-windows-host';

  const lgSvgDefs = buildLiquidGlassSvgDefs();
  attachLiquidGlassSheen(dockEl);
  attachLiquidGlassSheen(ccEl);
  attachLiquidGlassSheen(spotlightBackdrop.querySelector('.mac-spotlight'));
  attachLiquidGlassSheen(launchpadEl.querySelector('.mac-apps-window'));
  widgetsEl.querySelectorAll('.mac-widget-card').forEach(attachLiquidGlassSheen);

  root.append(
    lgSvgDefs,
    wallpaperEl,
    widgetsEl,
    appWindowsContainer,
    topHoverZone,
    menubar,
    dockHoverZone,
    dockWrap,
    dockCtx,
    ccEl,
    finderWin.el,
    terminalWin.el,
    clipboardWin.el,
    settingsWin.el,
    launchpadEl,
    spotlightBackdrop
  );

  for (const el of [widgetsEl, menubar, dockWrap, dockCtx, ccEl, finderWin.el, terminalWin.el, clipboardWin.el, settingsWin.el, launchpadEl, spotlightBackdrop]) {
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('pointerup', (e) => e.stopPropagation());
  }

  function clampWindowToViewport(el) {
    if (!el || el.classList.contains('is-maximized')) return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const maxW = Math.max(280, vw - 24);
    const maxH = Math.max(220, vh - 108);
    let w = parseFloat(el.style.width) || el.offsetWidth || 520;
    let h = parseFloat(el.style.height) || el.offsetHeight || 380;
    if (w > maxW) {
      w = maxW;
      el.style.width = `${Math.round(w)}px`;
    }
    if (h > maxH) {
      h = maxH;
      el.style.height = `${Math.round(h)}px`;
    }
    const curL = parseFloat(el.style.left);
    const curT = parseFloat(el.style.top);
    const maxL = Math.max(12, vw - w - 12);
    const maxT = Math.max(30, vh - h - 78);
    const left = Math.max(12, Math.min(maxL, Number.isFinite(curL) ? curL : 32));
    const top = Math.max(30, Math.min(maxT, Number.isFinite(curT) ? curT : 38));
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  }

  function makeWindowDraggableAndResizable(el, dragTargets, resizeHandle, onFocus, onUnmaximize, onResizeEnd, onDragEnd) {
    el.addEventListener('pointerdown', () => onFocus?.());
    const handles = Array.isArray(dragTargets) ? dragTargets : [dragTargets];

    for (const handleEl of handles) {
      if (!handleEl) continue;
      handleEl.addEventListener('dblclick', (e) => {
        if (e.target.closest('button')) return;
        const maxBtn = el.querySelector('.mac-tl-max');
        if (maxBtn) maxBtn.click();
        else el.classList.toggle('is-maximized');
      });

      let dragState = null;
      handleEl.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        if (el.classList.contains('is-maximized')) {
          const ratioX = Math.max(0.15, Math.min(0.85, e.clientX / Math.max(1, window.innerWidth)));
          el.classList.remove('is-maximized');
          const restoredRect = el.getBoundingClientRect();
          const newLeft = Math.max(8, Math.min(window.innerWidth - 160, Math.round(e.clientX - restoredRect.width * ratioX)));
          el.style.left = `${newLeft}px`;
          el.style.top = '32px';
          dragState = { dx: Math.round(restoredRect.width * ratioX), dy: Math.max(8, Math.min(26, e.clientY - 32)) };
          onUnmaximize?.();
        } else {
          const rect = el.getBoundingClientRect();
          dragState = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
        }
        try { handleEl.setPointerCapture(e.pointerId); } catch {}
      });
      handleEl.addEventListener('pointermove', (e) => {
        if (!dragState) return;
        const maxX = Math.max(20, window.innerWidth - 120);
        const maxY = Math.max(34, window.innerHeight - 84);
        el.style.left = `${Math.max(-el.offsetWidth + 120, Math.min(maxX, e.clientX - dragState.dx))}px`;
        el.style.top = `${Math.max(28, Math.min(maxY, e.clientY - dragState.dy))}px`;
      });
      handleEl.addEventListener('pointerup', () => {
        if (!dragState) return;
        dragState = null;
        onDragEnd?.();
      });
      handleEl.addEventListener('pointercancel', () => {
        if (!dragState) return;
        dragState = null;
        onDragEnd?.();
      });
    }

    if (resizeHandle) {
      const bindResizeGrip = (gripEl, dir) => {
        if (!gripEl) return;
        let resState = null;
        gripEl.addEventListener('pointerdown', (e) => {
          if (el.classList.contains('is-maximized')) return;
          e.stopPropagation();
          onFocus?.();
          const rect = el.getBoundingClientRect();
          resState = {
            startX: e.clientX,
            startY: e.clientY,
            w: rect.width,
            h: rect.height,
            left: rect.left,
            top: rect.top,
          };
          try { gripEl.setPointerCapture(e.pointerId); } catch {}
        });
        gripEl.addEventListener('pointermove', (e) => {
          if (!resState) return;
          const dx = e.clientX - resState.startX;
          const dy = e.clientY - resState.startY;
          if (dir.includes('e')) {
            const nw = Math.max(300, Math.min(window.innerWidth - resState.left - 8, resState.w + dx));
            el.style.width = `${Math.round(nw)}px`;
          }
          if (dir.includes('s')) {
            const nh = Math.max(260, Math.min(window.innerHeight - resState.top - 8, resState.h + dy));
            el.style.height = `${Math.round(nh)}px`;
          }
          if (dir.includes('w')) {
            const maxW = Math.max(300, resState.left + resState.w - 8);
            const nw = Math.max(300, Math.min(maxW, resState.w - dx));
            el.style.width = `${Math.round(nw)}px`;
            el.style.left = `${Math.round(resState.left + (resState.w - nw))}px`;
          }
          if (dir.includes('n')) {
            const maxH = Math.max(260, resState.top + resState.h - 28);
            const nh = Math.max(260, Math.min(maxH, resState.h - dy));
            el.style.height = `${Math.round(nh)}px`;
            el.style.top = `${Math.round(resState.top + (resState.h - nh))}px`;
          }
        });
        const finishResize = () => {
          if (!resState) return;
          resState = null;
          onResizeEnd?.();
        };
        gripEl.addEventListener('pointerup', finishResize);
        gripEl.addEventListener('pointercancel', finishResize);
      };

      bindResizeGrip(resizeHandle, 'se');
      for (const dir of ['e', 'w', 's', 'n', 'sw', 'ne']) {
        const edge = document.createElement('div');
        edge.className = `mac-win-edge mac-win-edge-${dir}`;
        el.appendChild(edge);
        bindResizeGrip(edge, dir);
      }
    }
  }

  function createUtilityWindowShell(id, title, width, height, left, top, options = {}) {
    const isSplit = Boolean(options.split);
    const el = document.createElement('section');
    el.className = isSplit ? 'mac-window is-split-win' : 'mac-window';
    el.dataset.macWindow = id;
    const safeW = Math.min(width, Math.max(300, window.innerWidth - 32));
    const safeH = Math.min(height, Math.max(240, window.innerHeight - 120));
    const safeL = Math.max(12, Math.min(window.innerWidth - safeW - 12, left));
    const safeT = Math.max(34, Math.min(window.innerHeight - safeH - 86, top));
    el.style.width = `${safeW}px`;
    el.style.height = `${safeH}px`;
    el.style.left = `${safeL}px`;
    el.style.top = `${safeT}px`;

    const body = document.createElement('div');
    body.className = 'mac-win-body';
    const resizeHandle = document.createElement('div');
    resizeHandle.className = 'mac-win-resize';
    resizeHandle.title = 'Kéo để đổi kích thước';

    const raiseUtility = () => {
      if (utilTopZ >= 72) {
        const wins = Array.from(root.querySelectorAll('.mac-window')).sort(
          (a, b) => (Number(a.style.zIndex) || 60) - (Number(b.style.zIndex) || 60)
        );
        let z = 60;
        for (const w of wins) {
          if (w === el) continue;
          w.style.zIndex = String(Math.min(71, z++));
        }
        utilTopZ = Math.min(72, z);
      } else {
        utilTopZ += 1;
      }
      el.style.zIndex = String(utilTopZ);
      setFocusedWindowEl(el);
      if (typeof renderMenuBarForApp === 'function') {
        renderMenuBarForApp(UTIL_MENU_NAMES[id] || 'Finder');
      }
    };

    const wireTrafficLights = (scopeEl) => {
      scopeEl.querySelector('.mac-traffic-lights')?.addEventListener('pointerdown', (e) => e.stopPropagation());
      scopeEl.querySelector('.mac-tl-close')?.addEventListener('click', (e) => {
        e.stopPropagation();
        el.classList.remove('is-open', 'is-maximized', 'is-focused');
        if (focusedAppPkg && appWindows.has(focusedAppPkg)) {
          const w = appWindows.get(focusedAppPkg);
          setFocusedWindowEl(w.el);
          renderMenuBarForApp(w.label);
        } else {
          renderMenuBarForApp('Finder');
        }
        renderDock();
      });
      scopeEl.querySelector('.mac-tl-min')?.addEventListener('click', (e) => {
        e.stopPropagation();
        el.classList.remove('is-open', 'is-focused');
        if (focusedAppPkg && appWindows.has(focusedAppPkg)) {
          const w = appWindows.get(focusedAppPkg);
          setFocusedWindowEl(w.el);
          renderMenuBarForApp(w.label);
        } else {
          renderMenuBarForApp('Finder');
        }
        renderDock();
      });
      scopeEl.querySelector('.mac-tl-max')?.addEventListener('click', (e) => {
        e.stopPropagation();
        el.classList.toggle('is-maximized');
      });
    };

    if (isSplit) {
      el.append(body, resizeHandle);
      return {
        el,
        body,
        bindSplitChrome() {
          const dragHandles = Array.from(body.querySelectorAll('[data-mac-drag-handle]'));
          makeWindowDraggableAndResizable(el, dragHandles, resizeHandle, raiseUtility);
          wireTrafficLights(body);
        },
      };
    }

    const titlebar = document.createElement('div');
    titlebar.className = 'mac-win-titlebar';
    titlebar.innerHTML = `
      ${TRAFFIC_LIGHTS_HTML}
      <span class="mac-win-title"></span>
      <span style="width:52px;"></span>
    `;
    titlebar.querySelector('.mac-win-title').textContent = title;

    el.append(titlebar, body, resizeHandle);
    makeWindowDraggableAndResizable(el, titlebar, resizeHandle, raiseUtility);
    wireTrafficLights(titlebar);

    return { el, body };
  }

  // ========================================================================
  // Independent Per-App macOS Windows (Zero DeX, Pure App Virtual Display)
  // ========================================================================

  function updateAppWindowCount() {
    const count = appWindows.size;
    const el = menubar.querySelector('#mac-telem');
    if (el) el.textContent = count > 0 ? `${count} cửa sổ app` : 'Desktop sạch';
  }

  function focusAppWindow(pkg) {
    focusedAppPkg = pkg;
    if (appWinZ >= 51) {
      let z = 22;
      const sorted = Array.from(appWindows.values()).sort((a, b) => (Number(a.el.style.zIndex) || 22) - (Number(b.el.style.zIndex) || 22));
      for (const w of sorted) {
        w.el.style.zIndex = String(z++);
      }
      appWinZ = z;
    }
    appWinZ += 1;

    for (const [k, w] of appWindows.entries()) {
      const isMe = k === pkg;
      if (isMe) {
        setFocusedWindowEl(w.el);
        w.el.style.zIndex = String(appWinZ);
        w.el.classList.remove('is-minimized');
        activeAppName = w.label;
        renderMenuBarForApp(activeAppName);
      }
    }
  }

  function wireCanvasInput(canvas, winRecord) {
    let pointerDown = false;
    let lastHoverAt = 0;
    let lastMoveAt = 0;
    let wheelTimer = null;
    let pendingWheel = { dx: 0, dy: 0, pt: null };

    const flushWheel = () => {
      wheelTimer = null;
      const { dx, dy, pt } = pendingWheel;
      pendingWheel.dx = 0;
      pendingWheel.dy = 0;
      pendingWheel.pt = null;
      if (!pt || !winRecord.connected) return;
      const clamp3 = (v) => Math.max(-3, Math.min(3, v));
      const hScroll = clamp3(-dx / 110);
      const vScroll = clamp3(-dy / 110);
      if (Math.abs(hScroll) < 0.01 && Math.abs(vScroll) < 0.01) return;
      winRecord.sendBinary(encodeScrollEvent({
        x: pt.x, y: pt.y, screenWidth: pt.w, screenHeight: pt.h,
        hScroll,
        vScroll,
        buttons: 0,
      }));
    };

    const getCoords = (e) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const w = winRecord.client?.width || canvas.width || 960;
      const h = winRecord.client?.height || canvas.height || 620;
      const scale = Math.min(rect.width / w, rect.height / h);
      const drawW = w * scale;
      const drawH = h * scale;
      const offX = rect.left + (rect.width - drawW) / 2;
      const offY = rect.top + (rect.height - drawH) / 2;
      const nx = Math.max(0, Math.min(1, (e.clientX - offX) / Math.max(1, drawW)));
      const ny = Math.max(0, Math.min(1, (e.clientY - offY) / Math.max(1, drawH)));
      return {
        x: Math.round(nx * (w - 1)),
        y: Math.round(ny * (h - 1)),
        w,
        h,
      };
    };

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    canvas.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      focusAppWindow(winRecord.package);
      ctx.onWindowFocused?.({ clientX: e.clientX, clientY: e.clientY });
      const pt = getCoords(e);
      if (!pt || !winRecord.connected) return;

      if (e.button === 2) {
        winRecord.sendJson({ type: 'key', keycode: 'BACK' });
        return;
      }

      if (e.button !== 0) return;
      try { canvas.setPointerCapture(e.pointerId); } catch {}
      pointerDown = true;
      lastMoveAt = performance.now();
      winRecord.sendBinary(encodeTouchEvent({
        action: MOTION_ACTION.DOWN,
        pointerId: POINTER_ID_MOUSE,
        x: pt.x, y: pt.y, screenWidth: pt.w, screenHeight: pt.h,
        pressure: 1.0, actionButton: 1, buttons: 1,
      }));
    });

    canvas.addEventListener('pointermove', (e) => {
      const pt = getCoords(e);
      if (!pt || !winRecord.connected) return;
      const now = performance.now();
      if (pointerDown) {
        if (now - lastMoveAt < 16) return;
        lastMoveAt = now;
        winRecord.sendBinary(encodeTouchEvent({
          action: MOTION_ACTION.MOVE,
          pointerId: POINTER_ID_MOUSE,
          x: pt.x, y: pt.y, screenWidth: pt.w, screenHeight: pt.h,
          pressure: 1.0, actionButton: 0, buttons: 1,
        }));
      } else if (e.pointerType === 'mouse') {
        if (now - lastHoverAt >= 33) {
          lastHoverAt = now;
          winRecord.sendBinary(encodeTouchEvent({
            action: MOTION_ACTION.HOVER_MOVE,
            pointerId: POINTER_ID_MOUSE,
            x: pt.x, y: pt.y, screenWidth: pt.w, screenHeight: pt.h,
            pressure: 0.0, actionButton: 0, buttons: 0,
          }));
        }
      }
    });

    const endPointer = (e) => {
      if (!pointerDown) return;
      pointerDown = false;
      try { canvas.releasePointerCapture(e.pointerId); } catch {}
      const pt = getCoords(e);
      if (!pt || !winRecord.connected) return;
      winRecord.sendBinary(encodeTouchEvent({
        action: MOTION_ACTION.UP,
        pointerId: POINTER_ID_MOUSE,
        x: pt.x, y: pt.y, screenWidth: pt.w, screenHeight: pt.h,
        pressure: 0.0, actionButton: 1, buttons: 0,
      }));
      if (e.pointerType !== 'touch') ctx.onWindowFocused?.({ clientX: e.clientX, clientY: e.clientY });
    };
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const pt = getCoords(e);
      if (!pt || !winRecord.connected) return;
      const unit = e.deltaMode === 1 ? 28 : 1;
      pendingWheel.dx += e.deltaX * unit;
      pendingWheel.dy += e.deltaY * unit;
      pendingWheel.pt = pt;
      if (!wheelTimer) {
        wheelTimer = setTimeout(flushWheel, 28);
      }
    }, { passive: false });
  }

  function ensureDesktopDisplayPolicies() {
    const st = ctx.getState?.() || {};
    if (st.demoMode || !st.connected || desktopPoliciesApplied) return;
    desktopPoliciesApplied = true;
    ctx.runShell?.('settings put global force_resizable_activities 1')?.catch?.(() => {});
  }

  function isWebApkPackage(pkg) {
    return /^org\.chromium\.webapk\./i.test(String(pkg || ''));
  }

  async function listVirtualDisplayIds() {
    try {
      const res = await ctx.runShell?.(
        "dumpsys window displays | grep -oE 'Display: mDisplayId=[1-9][0-9]* \\(organized\\)' | grep -oE '[1-9][0-9]*' | sort -u"
      );
      return String(res?.stdout || '')
        .split(/\s+/)
        .map((s) => s.trim())
        .filter((s) => /^[1-9][0-9]*$/.test(s));
    } catch {
      return [];
    }
  }

  function applyVirtualDisplayOrientationOverride() {
    const st = ctx.getState?.() || {};
    if (st.demoMode || !st.connected) return;
    const cmd = "for d in $(dumpsys display | grep -oE 'displayId=[1-9][0-9]*' | cut -d= -f2 | sort -u); do wm set-ignore-orientation-request -d \"$d\" true 2>/dev/null; done";
    ctx.runShell?.(cmd)?.catch?.(() => {});
  }

  function computeDpiForMin600dp(shortSidePx, maxDpi = 560, { densityKey = appDensity, isPortrait = false, pixelScale = 1 } = {}) {
    const shortPx = Math.max(240, Number(shortSidePx) || 600);
    const d = DENSITY_PRESETS[densityKey] || DENSITY_PRESETS.balanced;
    const scale = Math.max(0.5, Math.min(3.0, Number(pixelScale) || 1));
    const targetCssDpi = isPortrait ? d.targetPortCssDpi : d.targetCssDpi;
    let dpi = Math.round((targetCssDpi * scale) / 10) * 10;
    if (!isPortrait && d.minShortDp && (shortPx * 160) / dpi < d.minShortDp) {
      dpi = Math.floor(((shortPx * 160) / d.minShortDp) / 10) * 10;
    }
    return Math.max(120, Math.min(560, Number(maxDpi) || 560, dpi));
  }

  function computeDisplaySizeForRect(rectW, rectH, isMax = false, densityKey = appDensity) {
    const p = SHARPNESS_PRESETS[appSharpness] || SHARPNESS_PRESETS.hd;
    const rawW = Math.max(240, Number(rectW) || 800);
    const rawH = Math.max(180, Number(rectH) || 500);
    const ratio = Math.min(2.6, Math.max(0.4, rawW / rawH));
    const baseLong = isMax ? p.fullW : Math.max(p.winW, Math.round(rawW * 1.25));
    const baseShort = isMax ? p.fullH : Math.max(p.winH, Math.round(rawH * 1.25));
    let w;
    let h;
    if (ratio >= 1) {
      h = Math.min(isMax ? Math.max(p.fullH, 900) : 1080, Math.max(480, baseShort));
      w = Math.round((h * ratio) / 8) * 8;
      if (w > Math.max(baseLong, 1920)) {
        w = Math.round(Math.min(2560, Math.max(baseLong, 1920)) / 8) * 8;
        h = Math.round((w / ratio) / 8) * 8;
      }
    } else {
      w = Math.min(720, Math.max(360, Math.round(rawW * 1.15)));
      h = Math.round((w / ratio) / 8) * 8;
    }
    w = Math.max(320, Math.min(2560, Math.round(w / 8) * 8));
    h = Math.max(240, Math.min(1600, Math.round(h / 8) * 8));
    const pixelScale = Math.max(0.5, Math.min(3.0, Math.min(w / rawW, h / rawH)));
    const dpi = computeDpiForMin600dp(Math.min(w, h), 560, { densityKey, isPortrait: w < h, pixelScale });
    return { w, h, dpi, spec: `${w}x${h}/${dpi}`, bitRate: p.bitRate };
  }

  function computeFullDisplaySpec(headerH = 36, densityKey = appDensity) {
    const availW = Math.max(800, window.innerWidth || 1280);
    const availH = Math.max(400, window.innerHeight || 720);
    return computeDisplaySizeForRect(availW, availH, true, densityKey);
  }

  function computeWindowDisplaySpec(portrait, densityKey = appDensity) {
    const p = SHARPNESS_PRESETS[appSharpness] || SHARPNESS_PRESETS.hd;
    if (portrait) {
      const pixelScale = Math.max(0.5, Math.min(3.0, p.portW / 420));
      const dpi = computeDpiForMin600dp(Math.min(p.portW, p.portH), 560, { densityKey, isPortrait: true, pixelScale });
      return { w: p.portW, h: p.portH, dpi, spec: `${p.portW}x${p.portH}/${dpi}`, bitRate: p.bitRate };
    }
    const pixelScale = Math.max(0.5, Math.min(3.0, p.winH / 640));
    const dpi = computeDpiForMin600dp(Math.min(p.winW, p.winH), 560, { densityKey, isPortrait: false, pixelScale });
    return { w: p.winW, h: p.winH, dpi, spec: `${p.winW}x${p.winH}/${dpi}`, bitRate: p.bitRate };
  }

  function applyLockOverlayToWindows(locked) {
    for (const w of appWindows.values()) {
      w.lockOverlay?.classList.toggle('is-visible', Boolean(locked));
      if (!locked && w.lockOverlay) {
        const inp = w.lockOverlay.querySelector('.mac-lock-pin-input');
        if (inp) inp.value = '';
        w.lockOverlay.querySelector('.mac-lock-pin-form')?.classList.remove('is-open');
      }
    }
  }

  async function openAndroidAppWindow(rawApp, opts = {}) {
    const app = prettifyApp(rawApp);
    if (!app.package) return;

    const existing = appWindows.get(app.package);
    if (existing) {
      focusAppWindow(app.package);
      applyDockAutoHide();
      renderDock();
      return;
    }

    const savedPref = getAppPref(app.package);
    const portrait = typeof opts.portrait === 'boolean'
      ? opts.portrait
      : (typeof savedPref?.portrait === 'boolean' ? savedPref.portrait : MOBILE_COLUMN_APPS.has(app.package));
    const winDensity = (savedPref?.density && DENSITY_PRESETS[savedPref.density]) ? savedPref.density : appDensity;

    const isDemoChrome = Boolean((ctx.getState?.() || {}).demoMode && /chrome/i.test(`${app.package} ${app.label}`));
    const headerH = isDemoChrome ? 76 : 36;
    const hasSavedSize = Boolean(savedPref?.w >= 280 && savedPref?.h >= 220);
    const startFull = portrait
      ? false
      : (opts.fullScreen !== undefined ? Boolean(opts.fullScreen) : (hasSavedSize ? false : Boolean(openAppsFullScreen)));
    const idx = appWindows.size;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    let winW;
    let winH;
    if (hasSavedSize) {
      winW = Math.min(vw - 24, Math.max(300, Math.round(savedPref.w)));
      winH = Math.min(vh - 108, Math.max(240, Math.round(savedPref.h)));
    } else if (portrait) {
      const maxPortH = Math.max(360, Math.min(720, vh - 130));
      winH = maxPortH + headerH;
      winW = Math.min(480, Math.round(maxPortH * 0.62));
    } else {
      const maxContentH = Math.max(240, Math.min(500, vh - 158 - (headerH - 36)));
      const maxContentW = Math.max(360, Math.min(820, vw - (vw >= 980 ? 310 : 48)));
      let contentW = Math.min(maxContentW, Math.round(maxContentH * (1024 / 640)));
      let contentH = Math.round(contentW * (640 / 1024));
      if (contentH > maxContentH) {
        contentH = maxContentH;
        contentW = Math.round(contentH * (1024 / 640));
      }
      winW = contentW;
      winH = contentH + headerH;
    }
    const maxRight = Math.max(12, vw - winW - (vw >= 980 ? 276 : 12));
    const defaultLeft = portrait
      ? Math.max(12, Math.round((vw - winW) / 2))
      : Math.max(12, Math.min(maxRight, 32 + ((idx * 38) % 180)));
    const defaultTop = portrait
      ? Math.max(30, Math.min(Math.max(30, vh - winH - 78), 36))
      : Math.max(30, Math.min(Math.max(30, vh - winH - 78), 38 + ((idx * 26) % 110)));
    const left = typeof savedPref?.left === 'number'
      ? Math.max(8, Math.min(Math.max(8, vw - winW - 8), Math.round(savedPref.left)))
      : defaultLeft;
    const top = typeof savedPref?.top === 'number'
      ? Math.max(28, Math.min(Math.max(28, vh - winH - 74), Math.round(savedPref.top)))
      : defaultTop;

    const el = document.createElement('section');
    el.className = `mac-app-window is-focused${startFull ? ' is-maximized' : ''}${isDemoChrome ? ' is-demo-chrome' : ''}`;
    el.dataset.appPackage = app.package;
    el.style.width = `${Math.min(winW, Math.max(280, vw - 24))}px`;
    el.style.height = `${Math.min(winH, Math.max(220, vh - 108))}px`;
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    if (!startFull) clampWindowToViewport(el);

    const titlebar = document.createElement('div');
    titlebar.className = isDemoChrome ? 'mac-win-titlebar mac-chrome-tabbar' : 'mac-win-titlebar';

    const tlWrap = document.createElement('div');
    tlWrap.innerHTML = TRAFFIC_LIGHTS_HTML;
    const tlGroup = tlWrap.firstElementChild;

    let chromeToolbar = null;
    if (isDemoChrome) {
      const tabStrip = document.createElement('div');
      tabStrip.className = 'mac-chrome-tabs';
      const activeTab = document.createElement('div');
      activeTab.className = 'mac-chrome-tab is-active';
      const miniIcon = document.createElement('div');
      miniIcon.className = 'mac-win-app-mini';
      miniIcon.appendChild(renderAppIconBadge(app.package, app.label, 16, iconBase(), false));
      const tabTitle = document.createElement('span');
      tabTitle.className = 'mac-win-title';
      tabTitle.textContent = 'Google Chrome';
      const tabClose = document.createElement('span');
      tabClose.className = 'mac-chrome-tab-close';
      tabClose.textContent = '×';
      activeTab.append(miniIcon, tabTitle, tabClose);

      const newTabBtn = document.createElement('button');
      newTabBtn.type = 'button';
      newTabBtn.className = 'mac-chrome-newtab';
      newTabBtn.title = 'Thẻ mới';
      newTabBtn.textContent = '+';
      tabStrip.append(activeTab, newTabBtn);
      titlebar.append(tlGroup, tabStrip);

      chromeToolbar = document.createElement('div');
      chromeToolbar.className = 'mac-chrome-toolbar';
      chromeToolbar.innerHTML = `
        <div class="mac-chrome-nav-group">
          <button type="button" class="mac-chrome-nav-btn" title="Quay lại (Back)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><polyline points="12 19 5 12 12 5"/></svg></button>
          <button type="button" class="mac-chrome-nav-btn" title="Tiến tới"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><polyline points="12 5 19 12 12 19"/></svg></button>
          <button type="button" class="mac-chrome-nav-btn" title="Tải lại"><svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg></button>
        </div>
        <div class="mac-chrome-omnibox">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.6;flex-shrink:0;"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          <input type="text" class="mac-chrome-url" value="https://google.com" aria-label="Thanh địa chỉ" />
        </div>
      `;
    } else {
      const titleMid = document.createElement('div');
      titleMid.className = 'mac-win-title-mid';
      const titleSpan = document.createElement('span');
      titleSpan.className = 'mac-win-title';
      titleSpan.textContent = app.label;
      titleMid.append(titleSpan);

      const spacer = document.createElement('span');
      spacer.style.width = '52px';
      titlebar.append(tlGroup, titleMid, spacer);
    }

    const canvasWrap = document.createElement('div');
    canvasWrap.className = 'mac-app-canvas-wrap';
    const canvas = document.createElement('canvas');
    canvas.className = 'mac-app-canvas';
    canvas.width = portrait ? 460 : 960;
    canvas.height = portrait ? 780 : 620;

    const loadingEl = document.createElement('div');
    loadingEl.className = 'mac-app-loading';
    loadingEl.textContent = `Đang mở ${app.label}...`;

    const lockOverlay = document.createElement('div');
    lockOverlay.className = `mac-lock-overlay${deviceLocked ? ' is-visible' : ''}`;
    lockOverlay.innerHTML = `
      <div class="mac-lock-overlay-ico">${sfIcon('lock', 20)}</div>
      <span>Điện thoại đang khóa, hãy mở khóa để tiếp tục</span>
      <button type="button" class="mac-lock-unlock-btn">Mở khóa bằng bàn phím</button>
      <form class="mac-lock-pin-form">
        <div class="mac-lock-pin-row">
          <input type="password" class="mac-lock-pin-input" autocomplete="off" placeholder="Nhập PIN / mật khẩu..." />
          <button type="submit" class="mac-lock-pin-submit">Mở</button>
        </div>
        <div class="mac-lock-pin-hint">Không lưu mật khẩu — chỉ gửi 1 lần sang S26</div>
      </form>
    `;
    const unlockBtn = lockOverlay.querySelector('.mac-lock-unlock-btn');
    const pinForm = lockOverlay.querySelector('.mac-lock-pin-form');
    const pinInput = lockOverlay.querySelector('.mac-lock-pin-input');
    lockOverlay.addEventListener('pointerdown', (e) => e.stopPropagation());
    lockOverlay.addEventListener('keydown', (e) => e.stopPropagation());
    unlockBtn?.addEventListener('click', () => {
      pinForm?.classList.add('is-open');
      setTimeout(() => pinInput?.focus(), 30);
      ctx.runShell?.('input keyevent KEYCODE_WAKEUP && sleep 0.25 && input swipe 540 1900 540 500 220')?.catch?.(() => {});
    });
    pinForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = pinInput?.value || '';
      if (pinInput) pinInput.value = '';
      if (!code) {
        pinInput?.focus();
        return;
      }
      const safeShellText = code.replace(/ /g, '%s').replace(/'/g, "'\\''");
      await ctx.runShell?.(`input text '${safeShellText}' && input keyevent KEYCODE_ENTER`)?.catch?.(() => {});
      setTimeout(() => { pollDeviceLockState?.(); }, 600);
    });

    canvasWrap.append(canvas, loadingEl, lockOverlay);

    const resizeHandle = document.createElement('div');
    resizeHandle.className = 'mac-win-resize';
    resizeHandle.title = 'Kéo để đổi kích thước cửa sổ';

    if (chromeToolbar) el.append(titlebar, chromeToolbar, canvasWrap, resizeHandle);
    else el.append(titlebar, canvasWrap, resizeHandle);
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('pointerup', (e) => e.stopPropagation());
    appWindowsContainer.appendChild(el);

    let streamSeq = 0;
    let activeDisplaySpec = '';
    let activeDisplayInfo = null;
    let activeDisplayDpi = 220;
    let lastSentSize = { w: 0, h: 0 };
    let lastReceivedSize = { w: 0, h: 0 };
    let resizeTimer = null;

    function logDisplayDiag(event) {
      const box = canvasWrap.getBoundingClientRect();
      const shortPx = Math.min(lastReceivedSize.w || lastSentSize.w || 0, lastReceivedSize.h || lastSentSize.h || 0);
      console.log('[LinhBridge display-diag]', {
        app: app.label,
        event,
        canvasBox: `${Math.round(box.width)}x${Math.round(box.height)}`,
        canvasBuffer: `${canvas.width}x${canvas.height}`,
        sent: `${lastSentSize.w}x${lastSentSize.h}`,
        received: `${lastReceivedSize.w}x${lastReceivedSize.h}`,
        dpi: activeDisplayDpi,
        shortDp: activeDisplayDpi && shortPx ? Math.round((shortPx * 160) / activeDisplayDpi) : 0,
      });
    }

    const winRecord = {
      id: `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      package: app.package,
      label: app.label,
      portrait,
      density: winDensity,
      el,
      canvas,
      loadingEl,
      lockOverlay,
      connected: false,
      client: null,
      sendBinary: (buf) => winRecord.client?.sendBinary?.(buf),
      sendJson: (obj) => winRecord.client?.sendJson?.(obj),
      resizeToCurrentBox: (delayMs = 240) => {
        if (resizeTimer) {
          clearTimeout(resizeTimer);
          resizeTimer = null;
        }
        const measureAndSend = () => {
          requestAnimationFrame(() => {
            if (!appWindows.has(app.package)) return;
            const isMax = el.classList.contains('is-maximized');
            const rect = canvasWrap.getBoundingClientRect();
            if (rect.width < 120 || rect.height < 120) return;
            const target = computeDisplaySizeForRect(rect.width, rect.height, isMax, winRecord.density);
            lastSentSize = { w: target.w, h: target.h };
            const currentShortDp = activeDisplayDpi
              ? (Math.min(target.w, target.h) * 160) / activeDisplayDpi
              : 0;
            const minShortDp = (DENSITY_PRESETS[winRecord.density] || DENSITY_PRESETS.balanced).minShortDp || 540;
            const dpiChanged = Math.abs((target.dpi || activeDisplayDpi) - activeDisplayDpi) >= 20;
            if ((ctx.getState?.() || {}).demoMode) {
              logDisplayDiag(isMax ? 'maximize-demo' : 'resize-demo');
              return;
            }
            if (winRecord.connected && winRecord.client && !dpiChanged && currentShortDp >= minShortDp) {
              activeDisplayInfo = target;
              activeDisplaySpec = `${target.w}x${target.h}/${activeDisplayDpi}`;
              logDisplayDiag(isMax ? 'resize_display_max' : 'resize_display');
              winRecord.sendJson({ type: 'resize_display', width: target.w, height: target.h });
              setTimeout(() => applyVirtualDisplayOrientationOverride(), 220);
            } else {
              logDisplayDiag(dpiChanged ? 'reattach_for_dpi' : 'reattach_for_600dp');
              attachAppStream(target, isMax ? 'Đang chuyển toàn màn hình...' : 'Đang đổi kích thước...');
            }
          });
        };
        if (delayMs > 0) resizeTimer = setTimeout(measureAndSend, delayMs);
        else measureAndSend();
      },
      resumeAfterUnlock: () => {
        if ((ctx.getState?.() || {}).demoMode || !appWindows.has(app.package)) return;
        const unlockAt = performance.now();
        winRecord.sendJson({ type: 'reset_video' });
        setTimeout(() => {
          if (!appWindows.has(app.package) || deviceLocked) return;
          const lastT = winRecord.client?.lastFrameTime || 0;
          if (!winRecord.connected || lastT < unlockAt) {
            const target = activeDisplayInfo || (el.classList.contains('is-maximized') ? computeFullDisplaySpec(headerH, winRecord.density) : computeWindowDisplaySpec(winRecord.portrait, winRecord.density));
            attachAppStream(target, 'Đang khôi phục hình ảnh...');
          }
        }, 1400);
      },
      setMaximized: async (nextMax) => {
        const wantMax = Boolean(nextMax);
        const curMax = el.classList.contains('is-maximized');
        if (wantMax === curMax) return;
        el.classList.toggle('is-maximized', wantMax);
        applyDockAutoHide();
        winRecord.resizeToCurrentBox(240);
      },
      setDensity: (nextDensity) => {
        if (!DENSITY_PRESETS[nextDensity]) return;
        winRecord.density = nextDensity;
        saveAppPref(app.package, { density: nextDensity });
        const rect = canvasWrap.getBoundingClientRect();
        const isMax = el.classList.contains('is-maximized');
        const target = (rect.width >= 120 && rect.height >= 120)
          ? computeDisplaySizeForRect(rect.width, rect.height, isMax, winRecord.density)
          : (isMax ? computeFullDisplaySpec(headerH, winRecord.density) : computeWindowDisplaySpec(winRecord.portrait, winRecord.density));
        ctx.toast?.(`${app.label}: mật độ "${DENSITY_PRESETS[nextDensity].label}" (${target.dpi} DPI)`, 'ok');
        attachAppStream(target, 'Đang đổi mật độ hiển thị...');
      },
      refreshQuality: (opts = {}) => {
        if (opts.forceDensity && DENSITY_PRESETS[opts.forceDensity]) {
          winRecord.density = opts.forceDensity;
          saveAppPref(app.package, { density: null });
        } else if (!getAppPref(app.package)?.density) {
          winRecord.density = appDensity;
        }
        const rect = canvasWrap.getBoundingClientRect();
        const isMax = el.classList.contains('is-maximized');
        const target = (rect.width >= 120 && rect.height >= 120)
          ? computeDisplaySizeForRect(rect.width, rect.height, isMax, winRecord.density)
          : (isMax ? computeFullDisplaySpec(headerH, winRecord.density) : computeWindowDisplaySpec(winRecord.portrait, winRecord.density));
        return attachAppStream(target, 'Đang cập nhật hiển thị...');
      },
      destroy: async () => {
        if (resizeTimer) {
          clearTimeout(resizeTimer);
          resizeTimer = null;
        }
        try { canvasRO?.disconnect(); } catch {}
        streamSeq += 1;
        winRecord.connected = false;
        try { await winRecord.client?.stop?.(); } catch {}
        winRecord.client = null;
        el.remove();
        appWindows.delete(app.package);
        if (focusedAppPkg === app.package) {
          const next = Array.from(appWindows.keys()).pop() || null;
          if (next) focusAppWindow(next);
          else {
            focusedAppPkg = null;
            activeAppName = 'Finder';
            renderMenuBarForApp('Finder');
          }
        }
        applyDockAutoHide();
        updateAppWindowCount();
        renderDock();
      },
    };

    async function attachAppStream(displayInfo, loadingLabel) {
      const mySeq = ++streamSeq;
      activeDisplayInfo = displayInfo;
      activeDisplaySpec = displayInfo.spec;
      activeDisplayDpi = displayInfo.dpi || Number(String(displayInfo.spec || '').split('/')[1]) || 220;
      lastSentSize = { w: displayInfo.w, h: displayInfo.h };
      lastReceivedSize = { w: 0, h: 0 };
      logDisplayDiag('attach');
      winRecord.connected = false;
      const oldClient = winRecord.client;
      winRecord.client = null;
      if (oldClient) {
        try { await oldClient.stop?.(); } catch {}
        await new Promise((r) => setTimeout(r, 280));
      }
      if (mySeq !== streamSeq || !appWindows.has(app.package)) return;

      canvas.width = displayInfo.w;
      canvas.height = displayInfo.h;
      loadingEl.textContent = loadingLabel || `Đang mở ${app.label}...`;
      loadingEl.classList.remove('is-hidden');
      ensureDesktopDisplayPolicies();
      let orientedThisStream = false;

      const webApk = isWebApkPackage(app.package) && !(ctx.getState?.() || {}).demoMode;
      const safePkg = String(app.package).replace(/[^a-zA-Z0-9._-]/g, '');
      let beforeDisplayIds = new Set();
      let webApkMovedThisStream = false;
      if (webApk) {
        await ctx.runShell?.(
          `for t in $(dumpsys activity activities | grep -oE 'Task\\{[^}]+ #[0-9]+ [^}]*${safePkg}' | grep -oE '#[0-9]+' | tr -d '#' | sort -u); do cmd activity stack remove "$t" 2>/dev/null || am stack remove "$t" 2>/dev/null; done; am force-stop ${safePkg} 2>/dev/null`
        )?.catch?.(() => {});
        const prevIds = await listVirtualDisplayIds();
        if (mySeq !== streamSeq || !appWindows.has(app.package)) return;
        beforeDisplayIds = new Set(prevIds);
      }

      try {
        const client = await ctx.createAppWindowClient(canvas, {
          winId: `${winRecord.id}_${mySeq}`,
          package: app.package,
          label: app.label,
          newDisplay: displayInfo.spec,
          bitRate: displayInfo.bitRate,
        }, {
          onStatus: (status) => {
            if (mySeq !== streamSeq) return;
            if (status === 'connected') {
              winRecord.connected = true;
              loadingEl.classList.add('is-hidden');
            } else if (status === 'disconnected') {
              winRecord.connected = false;
            }
          },
          onMeta: ({ width, height }) => {
            if (mySeq !== streamSeq) return;
            if (width && height) {
              winRecord.connected = true;
              loadingEl.classList.add('is-hidden');
              lastReceivedSize = { w: width, height };
              logDisplayDiag('video_meta');
              if (!orientedThisStream) {
                orientedThisStream = true;
                applyVirtualDisplayOrientationOverride();
              }
              if (webApk && !webApkMovedThisStream) {
                webApkMovedThisStream = true;
                (async () => {
                  await new Promise((r) => setTimeout(r, 800));
                  const afterIds = await listVirtualDisplayIds();
                  if (mySeq !== streamSeq || !appWindows.has(app.package)) return;
                  const targetId = afterIds.find((id) => !beforeDisplayIds.has(id)) || afterIds[afterIds.length - 1];
                  if (targetId) {
                    await ctx.runShell?.(
                      `for t in $(dumpsys activity activities | grep -oE 'Task\\{[^}]+ #[0-9]+ [^}]*${safePkg}' | grep -oE '#[0-9]+' | tr -d '#' | sort -u); do cmd activity display move-stack "$t" ${targetId} 2>/dev/null; done`
                    );
                  }
                })().catch(() => {});
              }
            }
          },
          onError: (msg) => {
            if (mySeq !== streamSeq) return;
            loadingEl.textContent = msg || `Không mở được ${app.label}`;
            loadingEl.classList.remove('is-hidden');
          },
        });
        if (mySeq !== streamSeq || !appWindows.has(app.package)) {
          try { await client?.stop?.(); } catch {}
          return;
        }
        winRecord.client = client;
      } catch (err) {
        if (mySeq !== streamSeq) return;
        loadingEl.textContent = err.message || `Lỗi mở ${app.label}`;
        loadingEl.classList.remove('is-hidden');
      }
    }

    appWindows.set(app.package, winRecord);
    focusAppWindow(app.package);
    applyDockAutoHide();
    updateAppWindowCount();
    renderDock();

    const persistWindowBox = (includeSize) => {
      if (el.classList.contains('is-maximized')) return;
      const patch = {
        left: Math.round(parseFloat(el.style.left) || el.offsetLeft || 12),
        top: Math.round(parseFloat(el.style.top) || el.offsetTop || 32),
        portrait: winRecord.portrait,
      };
      if (includeSize && el.offsetWidth >= 280 && el.offsetHeight >= 220) {
        patch.w = Math.round(el.offsetWidth);
        patch.h = Math.round(el.offsetHeight);
      }
      saveAppPref(app.package, patch);
    };

    makeWindowDraggableAndResizable(
      el,
      titlebar,
      resizeHandle,
      () => focusAppWindow(app.package),
      () => {
        applyDockAutoHide();
        winRecord.resizeToCurrentBox(240);
      },
      () => {
        persistWindowBox(true);
        winRecord.resizeToCurrentBox(0);
      },
      () => persistWindowBox(false)
    );
    let canvasRO = null;
    if (typeof ResizeObserver === 'function') {
      canvasRO = new ResizeObserver(() => {
        if (!appWindows.has(app.package) || el.classList.contains('is-minimized') || !winRecord.connected) return;
        const isMax = el.classList.contains('is-maximized');
        const rect = canvasWrap.getBoundingClientRect();
        if (rect.width < 120 || rect.height < 120) return;
        const target = computeDisplaySizeForRect(rect.width, rect.height, isMax, winRecord.density);
        if (Math.abs(target.w - lastSentSize.w) > 16 || Math.abs(target.h - lastSentSize.h) > 16) {
          winRecord.resizeToCurrentBox(180);
        }
      });
      canvasRO.observe(canvasWrap);
    }
    wireCanvasInput(canvas, winRecord);

    tlGroup.addEventListener('pointerdown', (e) => e.stopPropagation());
    tlGroup.querySelector('.mac-tl-close').addEventListener('click', (e) => {
      e.stopPropagation();
      winRecord.destroy();
    });
    tlGroup.querySelector('.mac-tl-min').addEventListener('click', (e) => {
      e.stopPropagation();
      el.classList.add('is-minimized');
      el.classList.remove('is-focused');
      if (focusedAppPkg === app.package) {
        focusedAppPkg = null;
        activeAppName = 'Finder';
        renderMenuBarForApp('Finder');
      }
      applyDockAutoHide();
      renderDock();
    });
    tlGroup.querySelector('.mac-tl-max').addEventListener('click', (e) => {
      e.stopPropagation();
      winRecord.setMaximized(!el.classList.contains('is-maximized'));
    });

    winRecord.toggleOrientation = async () => {
      const nextPortrait = !winRecord.portrait;
      saveAppPref(app.package, { portrait: nextPortrait, w: null, h: null });
      await winRecord.destroy();
      openAndroidAppWindow(app, { portrait: nextPortrait, fullScreen: false });
    };

    if (chromeToolbar) {
      chromeToolbar.querySelector('.mac-chrome-nav-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        winRecord.sendJson({ type: 'key', keycode: 'BACK' });
      });
    }

    const initialDisplay = startFull
      ? computeFullDisplaySpec(headerH, winRecord.density)
      : ((ctx.getState?.() || {}).demoMode ? computeWindowDisplaySpec(portrait, winRecord.density) : computeDisplaySizeForRect(winW, winH - headerH, false, winRecord.density));
    await attachAppStream(initialDisplay);
  }

  function openWindow(id) {
    closePopovers();
    const map = {
      finder: finderWin.el,
      terminal: terminalWin.el,
      clipboard: clipboardWin.el,
      settings: settingsWin.el,
    };
    const winEl = map[id];
    if (!winEl) return;
    if (utilTopZ >= 72) {
      const wins = Array.from(root.querySelectorAll('.mac-window')).sort(
        (a, b) => (Number(a.style.zIndex) || 60) - (Number(b.style.zIndex) || 60)
      );
      let z = 60;
      for (const w of wins) {
        if (w === winEl) continue;
        w.style.zIndex = String(Math.min(71, z++));
      }
      utilTopZ = Math.min(72, z);
    } else {
      utilTopZ += 1;
    }
    winEl.style.zIndex = String(utilTopZ);
    winEl.classList.add('is-open');
    clampWindowToViewport(winEl);
    setFocusedWindowEl(winEl);
    if (typeof renderMenuBarForApp === 'function') renderMenuBarForApp(UTIL_MENU_NAMES[id] || 'Finder');
    if (id === 'finder') loadFinderFiles(finderDir);
    if (id === 'terminal') setTimeout(() => root.querySelector('#mac-term-input')?.focus(), 40);
    if (id === 'clipboard') {
      renderClipboardHistory();
      setTimeout(() => root.querySelector('#mac-clip-send')?.focus(), 40);
    }
    if (id === 'settings') syncState();
    renderDock();
  }

  function closePopovers() {
    openDropdown = null;
    menubar.querySelectorAll('.mac-dropdown').forEach((d) => d.classList.remove('is-open'));
    menubar.querySelectorAll('.mac-menu-btn').forEach((b) => b.classList.remove('is-open'));
    ccOpen = false;
    ccEl.classList.remove('is-open');
    menubar.querySelector('#mac-btn-cc')?.classList.remove('is-active');
    dockCtx.classList.remove('is-open');
  }

  const wallpaperLumaCache = new Map();
  let menuToneReqSeq = 0;

  function getActiveWallpaperUrl() {
    if (LEGACY_WALLPAPERS.has(wallpaper)) {
      const darkOn = Boolean((ctx.getState?.() || {}).darkModeOn);
      return `./wallpapers/${wallpaper}-${darkOn ? 'dark' : 'light'}.webp`;
    }
    const item = wallpaperList.find((w) => w.id === wallpaper);
    const file = item ? item.file : `${wallpaper.replace(/[^a-z0-9_-]/gi, '')}.webp`;
    return file ? `./wallpapers/${file}` : '';
  }

  function updateMenuBarToneFromWallpaper() {
    const url = getActiveWallpaperUrl();
    if (!url) {
      menubar.classList.remove('is-light-bar');
      return;
    }
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const cacheKey = `${url}|${Math.round((vw / vh) * 10)}`;
    if (wallpaperLumaCache.has(cacheKey)) {
      menubar.classList.toggle('is-light-bar', wallpaperLumaCache.get(cacheKey) >= 152);
      return;
    }
    const seq = ++menuToneReqSeq;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (seq !== menuToneReqSeq) return;
      try {
        const nw = img.naturalWidth || 1920;
        const nh = img.naturalHeight || 1080;
        const vpRatio = vw / Math.max(1, vh);
        const imgRatio = nw / Math.max(1, nh);
        let sx = 0;
        let sw = nw;
        let sy = 0;
        let sh = nh * (26 / Math.max(1, vh));
        if (vpRatio >= imgRatio) {
          const visH = nw / vpRatio;
          sy = Math.max(0, (nh - visH) / 2);
          sh = visH * (26 / Math.max(1, vh));
        } else {
          const visW = nh * vpRatio;
          sx = Math.max(0, (nw - visW) / 2);
          sw = visW;
        }
        const c = document.createElement('canvas');
        c.width = 64;
        c.height = 16;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, sx, sy, sw, Math.max(1, sh), 0, 0, 64, 16);
        const data = g.getImageData(0, 0, 64, 16).data;
        let sum = 0;
        const n = 64 * 16;
        for (let i = 0; i < data.length; i += 4) {
          sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        }
        const avgLuma = sum / n;
        wallpaperLumaCache.set(cacheKey, avgLuma);
        menubar.classList.toggle('is-light-bar', avgLuma >= 152);
      } catch {
        menubar.classList.remove('is-light-bar');
      }
    };
    img.src = url;
  }

  function applyWallpaperVisual() {
    wallpaperEl.dataset.wallpaper = wallpaper;
    if (LEGACY_WALLPAPERS.has(wallpaper)) {
      wallpaperEl.style.backgroundImage = '';
    } else {
      const item = wallpaperList.find((w) => w.id === wallpaper);
      const file = item ? item.file : `${wallpaper.replace(/[^a-z0-9_-]/gi, '')}.webp`;
      wallpaperEl.style.backgroundImage = file ? `url('./wallpapers/${file}')` : '';
    }
    updateMenuBarToneFromWallpaper();
  }

  function renderWallpaperGallery() {
    const gridEl = settingsWin.body.querySelector('#mac-wall-grid');
    const countEl = settingsWin.body.querySelector('#mac-wall-count');
    settingsWin.body.querySelectorAll('[data-wall-cat]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.wallCat === wallpaperCategory);
    });
    if (!gridEl) return;
    const filtered = wallpaperCategory === 'Tất cả'
      ? wallpaperList
      : wallpaperList.filter((w) => w.category === wallpaperCategory);
    if (countEl) {
      countEl.textContent = wallpaperList.length > 0
        ? `${filtered.length} hình nền`
        : 'Đang tải...';
    }
    const isDark = root.classList.contains('is-dark-mode');
    gridEl.textContent = '';
    const frag = document.createDocumentFragment();
    for (const item of filtered) {
      const card = document.createElement('button');
      card.type = 'button';
      const isActive = item.id === wallpaper || (LEGACY_WALLPAPERS.has(wallpaper) && item.id === `${wallpaper}-${isDark ? 'dark' : 'light'}`);
      card.className = `mac-wall-card${isActive ? ' is-active' : ''}`;
      card.dataset.wallId = item.id;
      card.title = item.name;
      const thumbBox = document.createElement('div');
      thumbBox.className = 'mac-wall-thumb';
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.src = `./wallpapers/${item.thumb}`;
      img.alt = item.name;
      thumbBox.appendChild(img);
      const cap = document.createElement('span');
      cap.className = 'mac-wall-card-name';
      cap.textContent = String(item.name || '')
        .replace(/^macOS\s+(?:26|15|14|13)\s+/i, '')
        .replace(/^macOS\s+12\s+/i, 'Monterey ')
        .replace(/^macOS\s+11\s+0\s+(?:Big Sur\s+)?/i, 'Big Sur ')
        .replace(/^macOS\s+10\s+(\d+)/i, 'OS X 10.$1') || item.name;
      card.append(thumbBox, cap);
      card.addEventListener('click', () => setWallpaper(item.id));
      frag.appendChild(card);
    }
    gridEl.appendChild(frag);
  }

  function setWallpaper(name) {
    const hasCustom = wallpaperList.some((w) => w.id === name);
    if (LEGACY_WALLPAPERS.has(name) || hasCustom || /^[a-z0-9-]+$/.test(String(name || ''))) {
      wallpaper = name;
    } else {
      wallpaper = 'tahoe';
    }
    localStorage.setItem(MAC_WALLPAPER_KEY, wallpaper);
    applyWallpaperVisual();
    syncState();
  }

  applyWallpaperVisual();
  fetch('./wallpapers/manifest.json')
    .then((r) => (r.ok ? r.json() : []))
    .then((list) => {
      if (!Array.isArray(list)) return;
      wallpaperList = list;
      applyWallpaperVisual();
      renderWallpaperGallery();
    })
    .catch(() => {});

  function applyClearIconsMode() {
    document.getElementById('app-shell')?.classList.toggle('mac-clear-icons', clearIcons);
    settingsWin.body.querySelectorAll('[data-icon-style]').forEach((chip) => {
      const wantClear = chip.dataset.iconStyle === 'clear';
      chip.classList.toggle('is-active', wantClear === clearIcons);
    });
  }

  function tileActiveWindow(mode) {
    let targetEl = null;
    if (focusedAppPkg && appWindows.has(focusedAppPkg)) {
      targetEl = appWindows.get(focusedAppPkg).el;
    } else {
      const openApp = Array.from(appWindows.values()).find((w) => !w.el.classList.contains('is-minimized'));
      if (openApp) targetEl = openApp.el;
    }
    if (!targetEl) {
      const openUtil = [finderWin.el, terminalWin.el, clipboardWin.el, settingsWin.el].find((w) => w.classList.contains('is-open'));
      if (openUtil) targetEl = openUtil;
    }
    if (!targetEl) {
      ctx.toast?.('Hãy mở 1 cửa sổ ứng dụng trước khi chia màn hình.', 'warn');
      return;
    }

    const pkg = targetEl.dataset?.appPackage;
    const appWin = pkg ? appWindows.get(pkg) : null;
    if (mode === 'full') {
      targetEl.classList.remove('is-minimized');
      if (appWin?.setMaximized) {
        appWin.setMaximized(true);
      } else {
        targetEl.classList.add('is-maximized');
      }
      return;
    }

    if (appWin?.setMaximized && targetEl.classList.contains('is-maximized')) {
      appWin.setMaximized(false);
    } else {
      targetEl.classList.remove('is-maximized');
    }
    targetEl.classList.remove('is-minimized');
    const pad = 10;
    const top = 32;
    const availH = Math.max(280, window.innerHeight - 104);
    const availW = Math.max(360, window.innerWidth - pad * 2);

    if (mode === 'left') {
      targetEl.style.left = `${pad}px`;
      targetEl.style.top = `${top}px`;
      targetEl.style.width = `${Math.floor(availW / 2) - 4}px`;
      targetEl.style.height = `${availH}px`;
    } else if (mode === 'right') {
      const half = Math.floor(availW / 2) - 4;
      targetEl.style.left = `${pad + half + 8}px`;
      targetEl.style.top = `${top}px`;
      targetEl.style.width = `${half}px`;
      targetEl.style.height = `${availH}px`;
    } else {
      const cw = Math.min(820, Math.round(availW * 0.72));
      const ch = Math.min(560, Math.round(availH * 0.85));
      targetEl.style.left = `${Math.round((window.innerWidth - cw) / 2)}px`;
      targetEl.style.top = `${top + Math.round((availH - ch) / 2)}px`;
      targetEl.style.width = `${cw}px`;
      targetEl.style.height = `${ch}px`;
    }
    appWin?.resizeToCurrentBox?.(240);
  }

  function isAppWindowFocused() {
    if (!focusedAppPkg || !appWindows.has(focusedAppPkg)) return false;
    const w = appWindows.get(focusedAppPkg);
    return Boolean(w && !w.el.classList.contains('is-minimized') && w.el.classList.contains('is-focused'));
  }

  function hasAnyOpenWindow() {
    const hasApp = Array.from(appWindows.values()).some((w) => !w.el.classList.contains('is-minimized'));
    if (hasApp) return true;
    return [finderWin.el, terminalWin.el, clipboardWin.el, settingsWin.el].some((el) => el.classList.contains('is-open'));
  }

  function populateDropdownElement(dd, items) {
    dd.textContent = '';
    for (const item of items) {
      if (item.sep) {
        const sep = document.createElement('div');
        sep.className = 'mac-dd-sep';
        dd.appendChild(sep);
        continue;
      }
      const isDisabled = typeof item.disabled === 'function' ? Boolean(item.disabled()) : Boolean(item.disabled);
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `mac-dd-item${item.danger ? ' is-danger' : ''}${isDisabled ? ' is-disabled' : ''}`;
      row.disabled = isDisabled;
      const lbl = document.createElement('span');
      lbl.textContent = typeof item.label === 'function' ? item.label() : item.label;
      row.appendChild(lbl);
      if (item.kbd) {
        const kbd = document.createElement('span');
        kbd.className = 'mac-dd-kbd';
        kbd.textContent = item.kbd;
        row.appendChild(kbd);
      }
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        if (row.disabled) return;
        closePopovers();
        item.action();
      });
      dd.appendChild(row);
    }
  }

  function wireMenuButton(btn, dd, name, itemsProvider = null) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = openDropdown !== name;
      closePopovers();
      if (willOpen) {
        if (itemsProvider) populateDropdownElement(dd, typeof itemsProvider === 'function' ? itemsProvider() : itemsProvider);
        openDropdown = name;
        dd.classList.add('is-open');
        btn.classList.add('is-open');
      }
    });
  }

  const appleBtn = menubar.querySelector('[data-mac-menu="apple"]');
  const appleDd = menubar.querySelector('[data-mac-dd="apple"]');
  if (appleBtn && appleDd) {
    const appleItems = () => [
      { label: 'Giới thiệu MacBook Mode', kbd: '', action: () => openWindow('settings') },
      { label: 'Cài đặt hệ thống...', kbd: '', action: () => openWindow('settings') },
      { sep: true },
      { label: 'Launchpad (Tất cả App)', kbd: '', action: () => toggleLaunchpad(true) },
      { label: 'Spotlight Search', kbd: '⌥Space', action: () => toggleSpotlight(true) },
      { sep: true },
      { label: 'Đóng tất cả cửa sổ app', kbd: '', disabled: () => appWindows.size === 0, action: () => { Array.from(appWindows.values()).forEach((w) => w.destroy()); } },
      { label: 'Mở Bảng Lệnh đầy đủ', kbd: '', action: () => ctx.onToggleDrawer?.() },
      { sep: true },
      { label: 'Chuyển sang Samsung DeX', kbd: '', action: () => ctx.onSwitchToDex?.() },
      { label: 'Chuyển về Điện thoại (Thoát MacBook)', kbd: '', danger: true, action: () => ctx.onExitMacMode?.() },
    ];
    populateDropdownElement(appleDd, appleItems());
    wireMenuButton(appleBtn, appleDd, 'apple', appleItems);
  }

  function getMenuMenusForApp(appName) {
    const low = String(appName || 'Finder').toLowerCase();
    const sharedEdit = [
      { label: 'Mở Clipboard 2 chiều', kbd: '', action: () => openWindow('clipboard') },
      { label: 'Dán văn bản sang cửa sổ đang mở', kbd: '⌃V', action: () => openWindow('clipboard') },
      { sep: true },
      { label: 'Bật / Tắt Nền tối (Dark Mode)', kbd: '', action: () => ctx.onToggleDarkMode?.() },
    ];
    const sharedWindow = [
      { label: 'Chia cửa sổ Nửa Trái', kbd: '⌃⌥←', disabled: () => !hasAnyOpenWindow(), action: () => tileActiveWindow('left') },
      { label: 'Chia cửa sổ Nửa Phải', kbd: '⌃⌥→', disabled: () => !hasAnyOpenWindow(), action: () => tileActiveWindow('right') },
      { label: 'Phóng to cửa sổ', kbd: '⌃⌥↑', disabled: () => !hasAnyOpenWindow(), action: () => tileActiveWindow('full') },
      { label: 'Thu gọn giữa màn hình', kbd: '⌃⌥↓', disabled: () => !hasAnyOpenWindow(), action: () => tileActiveWindow('center') },
      { sep: true },
      { label: 'Đóng cửa sổ đang chọn', kbd: '⌃W', disabled: () => !hasAnyOpenWindow(), action: () => closeFocusedOrTopWindow() },
      { label: 'Quay lại trong app (Back)', kbd: 'Chuột phải', disabled: () => !isAppWindowFocused(), action: () => focusedAppPkg && appWindows.get(focusedAppPkg)?.sendJson({ type: 'key', keycode: 'BACK' }) },
      { label: 'Đổi cửa sổ Dọc / Ngang', kbd: '', disabled: () => !isAppWindowFocused(), action: () => focusedAppPkg && appWindows.get(focusedAppPkg)?.toggleOrientation?.() },
      { sep: true },
      { label: () => `${(isAppWindowFocused() && appWindows.get(focusedAppPkg)?.density === 'compact') ? '✓ ' : ''}Thu phóng app: Gọn như PC`, kbd: '', disabled: () => !isAppWindowFocused(), action: () => focusedAppPkg && appWindows.get(focusedAppPkg)?.setDensity?.('compact') },
      { label: () => `${(isAppWindowFocused() && appWindows.get(focusedAppPkg)?.density === 'balanced') ? '✓ ' : ''}Thu phóng app: Vừa`, kbd: '', disabled: () => !isAppWindowFocused(), action: () => focusedAppPkg && appWindows.get(focusedAppPkg)?.setDensity?.('balanced') },
      { label: () => `${(isAppWindowFocused() && appWindows.get(focusedAppPkg)?.density === 'large') ? '✓ ' : ''}Thu phóng app: Lớn`, kbd: '', disabled: () => !isAppWindowFocused(), action: () => focusedAppPkg && appWindows.get(focusedAppPkg)?.setDensity?.('large') },
      { sep: true },
      { label: 'Toàn màn hình trình duyệt', kbd: '⌥F', action: () => ctx.onToggleFullscreen?.() },
    ];

    if (low.includes('chrome')) {
      return [
        { key: 'file', label: 'File', items: [
          { label: 'Thẻ mới', kbd: '⌃T', action: () => ctx.onSendClipboard?.('https://google.com', false) },
          { label: 'Gửi file sang ĐT...', kbd: '', action: () => ctx.onUploadClick?.() },
          { label: 'Chụp ảnh màn hình', kbd: '', action: () => ctx.onScreenshot?.() },
        ]},
        { key: 'edit', label: 'Edit', items: sharedEdit },
        { key: 'view', label: 'View', items: [
          { label: 'Xoay Dọc / Ngang cửa sổ', kbd: '', disabled: () => !isAppWindowFocused(), action: () => focusedAppPkg && appWindows.get(focusedAppPkg)?.toggleOrientation?.() },
          { label: 'Tải lại danh sách app', kbd: '', action: () => ctx.onReloadApps?.() },
        ]},
        { key: 'history', label: 'History', items: [
          { label: 'Quay lại trang trước (Back)', kbd: '', disabled: () => !isAppWindowFocused(), action: () => focusedAppPkg && appWindows.get(focusedAppPkg)?.sendJson({ type: 'key', keycode: 'BACK' }) },
          { label: 'Mở Terminal ADB', kbd: '', action: () => openWindow('terminal') },
        ]},
        { key: 'tab', label: 'Tab', items: [
          { label: 'Chia đôi với app khác', kbd: '⌃⌥←', disabled: () => !hasAnyOpenWindow(), action: () => tileActiveWindow('left') },
          { label: 'Đóng cửa sổ Chrome', kbd: '⌃W', disabled: () => !hasAnyOpenWindow(), action: () => closeFocusedOrTopWindow() },
        ]},
        { key: 'window', label: 'Window', items: sharedWindow },
      ];
    }

    if (low.includes('zalo') || low.includes('messenger') || low.includes('telegram')) {
      return [
        { key: 'file', label: 'File', items: [
          { label: 'Gửi ảnh / tệp sang ĐT...', kbd: '', action: () => ctx.onUploadClick?.() },
          { label: 'Chụp ảnh màn hình', kbd: '', action: () => ctx.onScreenshot?.() },
        ]},
        { key: 'edit', label: 'Edit', items: sharedEdit },
        { key: 'chat', label: 'Hội thoại', items: [
          { label: 'Quay lại danh sách chat (Back)', kbd: '', disabled: () => !isAppWindowFocused(), action: () => focusedAppPkg && appWindows.get(focusedAppPkg)?.sendJson({ type: 'key', keycode: 'BACK' }) },
          { label: 'Mở Clipboard dán Tiếng Việt', kbd: '', action: () => openWindow('clipboard') },
        ]},
        { key: 'window', label: 'Window', items: sharedWindow },
      ];
    }

    const baseMenus = [
      { key: 'file', label: 'File', items: [
        { label: 'Mở Finder (Duyệt tệp)', kbd: '', action: () => openWindow('finder') },
        { label: 'Gửi file sang điện thoại...', kbd: '', action: () => ctx.onUploadClick?.() },
        { label: 'Chụp ảnh màn hình Desktop', kbd: '', action: () => ctx.onScreenshot?.() },
        { sep: true },
        { label: 'Tải lại danh sách ứng dụng', kbd: '', action: () => ctx.onReloadApps?.() },
      ]},
      { key: 'edit', label: 'Edit', items: sharedEdit },
      { key: 'view', label: 'View', items: [
        { label: 'Hiển thị Downloads trong Finder', kbd: '', action: () => { finderDir = '/sdcard/Download'; openWindow('finder'); } },
        { label: 'Tự động ẩn Dock', kbd: '', action: () => toggleDockAutoHide() },
        { label: 'Mở Cài đặt hình nền', kbd: '', action: () => openWindow('settings') },
      ]},
    ];
    if (low === 'finder') {
      baseMenus.push({ key: 'go', label: 'Go', items: [
        { label: 'Thư mục Tải về (Download)', kbd: '', action: () => { finderDir = '/sdcard/Download'; openWindow('finder'); } },
        { label: 'Ảnh & Video (DCIM)', kbd: '', action: () => { finderDir = '/sdcard/DCIM'; openWindow('finder'); } },
        { label: 'Launchpad (Tất cả App)', kbd: '', action: () => toggleLaunchpad(true) },
        { label: 'Terminal ADB', kbd: '', action: () => openWindow('terminal') },
      ]});
    }
    baseMenus.push({ key: 'window', label: 'Window', items: sharedWindow });
    return baseMenus;
  }

  function renderMenuBarForApp(appName) {
    activeAppName = appName || 'Finder';
    const titleEl = menubar.querySelector('#mac-active-app');
    if (titleEl) titleEl.textContent = activeAppName;
    const host = menubar.querySelector('#mac-menu-dynamic');
    if (!host) return;
    host.textContent = '';

    for (const m of getMenuMenusForApp(activeAppName)) {
      const wrap = document.createElement('div');
      wrap.className = 'mac-menu-item-wrap';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mac-menu-btn';
      btn.dataset.macMenu = m.key;
      btn.textContent = m.label;
      const dd = document.createElement('div');
      dd.className = 'mac-dropdown';
      dd.dataset.macDd = m.key;
      populateDropdownElement(dd, m.items);
      wireMenuButton(btn, dd, m.key, m.items);
      wrap.append(btn, dd);
      host.appendChild(wrap);
    }
  }

  renderMenuBarForApp('Finder');

  menubar.querySelector('#mac-btn-spotlight').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleSpotlight();
  });
  menubar.querySelector('#mac-btn-cc').addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = !ccOpen;
    closePopovers();
    ccOpen = willOpen;
    ccEl.classList.toggle('is-open', ccOpen);
    menubar.querySelector('#mac-btn-cc').classList.toggle('is-active', ccOpen);
    if (ccOpen) syncState();
  });

  widgetsEl.querySelector('#mac-w-launchpad').addEventListener('click', () => toggleLaunchpad(true));
  widgetsEl.querySelector('#mac-w-spotlight').addEventListener('click', () => toggleSpotlight(true));

  window.addEventListener('pointerdown', (e) => {
    if (!active) return;
    if (!e.target.closest('.mac-menu-item-wrap') && !e.target.closest('.mac-cc') && !e.target.closest('#mac-btn-cc') && !e.target.closest('.mac-dock-ctx')) {
      closePopovers();
    }
  });

  function updateRangeVisual(slider) {
    if (!slider) return;
    slider.style.background = '';
    const val = Math.round(Number(slider.value) || 0);
    if (slider.id === 'mac-cc-bright') {
      const lbl = ccEl.querySelector('#mac-cc-bright-val');
      if (lbl) lbl.textContent = `${val}%`;
    } else if (slider.id === 'mac-cc-vol') {
      const lbl = ccEl.querySelector('#mac-cc-vol-val');
      if (lbl) lbl.textContent = `${val}%`;
    }
  }

  // Control Center Wiring
  ccEl.querySelector('#mac-cc-conn-tile')?.addEventListener('click', () => { closePopovers(); openWindow('settings'); });
  ccEl.querySelector('#mac-cc-audio')?.addEventListener('click', () => { ctx.onCycleAudio?.(); syncState(); });
  ccEl.querySelector('#mac-cc-oled')?.addEventListener('click', () => { ctx.onToggleOled?.(); syncState(); });
  ccEl.querySelector('#mac-cc-dark')?.addEventListener('click', () => { ctx.onToggleDarkMode?.(); syncState(); });

  const brightSlider = ccEl.querySelector('#mac-cc-bright');
  if (brightSlider) {
    brightSlider.addEventListener('input', () => {
      simBrightness = Number(brightSlider.value);
      updateRangeVisual(brightSlider);
    });
    brightSlider.addEventListener('change', () => {
      const scaled = Math.max(10, Math.round((simBrightness / 100) * 255));
      ctx.runShell?.(`settings put system screen_brightness ${scaled}`).catch(() => {});
    });
  }

  const volSlider = ccEl.querySelector('#mac-cc-vol');
  if (volSlider) {
    volSlider.addEventListener('input', () => {
      simVolume = Number(volSlider.value);
      updateRangeVisual(volSlider);
    });
    volSlider.addEventListener('change', () => {
      const steps = Math.max(0, Math.min(15, Math.round((simVolume / 100) * 15)));
      ctx.runShell?.(`cmd media_session volume --stream 3 --set ${steps}`).catch(() => {});
    });
  }

  ccEl.querySelector('#mac-cc-settings')?.addEventListener('click', () => { closePopovers(); openWindow('settings'); });
  ccEl.querySelector('#mac-cc-fullscreen')?.addEventListener('click', () => { closePopovers(); ctx.onToggleFullscreen?.(); });
  ccEl.querySelector('#mac-cc-phone')?.addEventListener('click', () => { closePopovers(); ctx.onExitMacMode?.(); });
  ccEl.querySelector('#mac-cc-dex')?.addEventListener('click', () => { closePopovers(); ctx.onSwitchToDex?.(); });

  // Settings Window Wiring
  const SETTINGS_TAB_TITLES = {
    wallpaper: 'Hình nền',
    display: 'Màn hình & Độ nét',
    dock: 'Dock & Cửa sổ',
    system: 'Hệ thống',
  };
  function switchSettingsTab(tabKey) {
    const key = SETTINGS_TAB_TITLES[tabKey] ? tabKey : 'wallpaper';
    settingsWin.body.querySelectorAll('[data-settings-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.settingsTab === key));
    settingsWin.body.querySelectorAll('[data-settings-panel]').forEach((p) => p.classList.toggle('is-active', p.dataset.settingsPanel === key));
    const paneTitle = settingsWin.body.querySelector('#mac-settings-pane-title');
    if (paneTitle) paneTitle.textContent = SETTINGS_TAB_TITLES[key];
  }
  settingsWin.body.querySelectorAll('[data-settings-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchSettingsTab(btn.dataset.settingsTab));
  });
  settingsWin.body.querySelectorAll('[data-wall-cat]').forEach((chip) => {
    chip.addEventListener('click', () => {
      wallpaperCategory = chip.dataset.wallCat || 'Tất cả';
      renderWallpaperGallery();
    });
  });
  settingsWin.body.querySelectorAll('[data-icon-style]').forEach((chip) => {
    chip.addEventListener('click', () => {
      clearIcons = chip.dataset.iconStyle === 'clear';
      localStorage.setItem(MAC_CLEAR_ICONS_KEY, String(clearIcons));
      applyClearIconsMode();
      renderDock();
      if (launchpadOpen) renderLaunchpadGrid();
      ctx.toast?.(clearIcons ? 'Đã bật Icon mất nền' : 'Đã bật Squircle đồng nhất (mặc định)', 'ok');
    });
  });
  settingsWin.body.querySelectorAll('[data-sharpness]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const nextKey = chip.dataset.sharpness;
      if (!SHARPNESS_PRESETS[nextKey]) return;
      appSharpness = nextKey;
      localStorage.setItem(MAC_SHARPNESS_KEY, appSharpness);
      syncState();
      ctx.toast?.(`Đã chuyển độ nét MacBook: ${SHARPNESS_PRESETS[appSharpness].label}`, 'ok');
      Array.from(appWindows.values()).forEach((w) => w.refreshQuality?.());
    });
  });
  settingsWin.body.querySelectorAll('[data-density]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const nextKey = chip.dataset.density;
      if (!DENSITY_PRESETS[nextKey]) return;
      appDensity = nextKey;
      localStorage.setItem(MAC_DENSITY_KEY, appDensity);
      for (const pkg of Object.keys(appPrefs)) {
        if (appPrefs[pkg]?.density) saveAppPref(pkg, { density: null });
      }
      syncState();
      ctx.toast?.(`Đã chuyển mật độ hiển thị: ${DENSITY_PRESETS[appDensity].label}`, 'ok');
      Array.from(appWindows.values()).forEach((w) => w.refreshQuality?.({ forceDensity: appDensity }));
    });
  });
  settingsWin.body.querySelector('#mac-set-reset-app-prefs')?.addEventListener('click', () => {
    clearAppPrefs();
    ctx.toast?.('Đã xóa kích thước & DPI nhớ riêng cho từng app.', 'ok');
  });
  settingsWin.body.querySelector('#mac-set-autohide')?.addEventListener('click', () => toggleDockAutoHide());
  settingsWin.body.querySelector('#mac-set-openfull')?.addEventListener('click', () => {
    openAppsFullScreen = !openAppsFullScreen;
    localStorage.setItem(MAC_OPEN_FULL_KEY, String(openAppsFullScreen));
    syncState();
    ctx.toast?.(openAppsFullScreen ? 'Đã bật: Mở app mới mặc định Toàn màn hình' : 'Đã tắt: Mở app dạng cửa sổ nổi', 'ok');
  });
  settingsWin.body.querySelector('#mac-set-tile-left')?.addEventListener('click', () => tileActiveWindow('left'));
  settingsWin.body.querySelector('#mac-set-tile-right')?.addEventListener('click', () => tileActiveWindow('right'));
  settingsWin.body.querySelector('#mac-set-tile-full')?.addEventListener('click', () => tileActiveWindow('full'));
  settingsWin.body.querySelector('#mac-set-drawer')?.addEventListener('click', () => ctx.onToggleDrawer?.());
  settingsWin.body.querySelector('#mac-set-dex')?.addEventListener('click', () => ctx.onSwitchToDex?.());
  settingsWin.body.querySelector('#mac-set-exit')?.addEventListener('click', () => ctx.onExitMacMode?.());

  let topRevealHideTimer = null;
  function showTopBarsTemporarily() {
    if (!root.classList.contains('is-true-fullscreen')) return;
    if (topRevealHideTimer) {
      clearTimeout(topRevealHideTimer);
      topRevealHideTimer = null;
    }
    root.classList.add('is-top-revealed');
  }
  topHoverZone.addEventListener('pointerenter', showTopBarsTemporarily);
  window.addEventListener('pointermove', (e) => {
    if (!active || !root.classList.contains('is-true-fullscreen')) return;
    if (e.clientY <= 10) {
      showTopBarsTemporarily();
    } else if (root.classList.contains('is-top-revealed')) {
      if (e.clientY <= 72 || openDropdown || ccOpen) {
        if (topRevealHideTimer) {
          clearTimeout(topRevealHideTimer);
          topRevealHideTimer = null;
        }
      } else if (!topRevealHideTimer) {
        topRevealHideTimer = setTimeout(() => {
          topRevealHideTimer = null;
          if (!openDropdown && !ccOpen) root.classList.remove('is-top-revealed');
        }, 180);
      }
    }
  }, true);

  function applyDockAutoHide() {
    const hasFullscreenApp = Array.from(appWindows.values()).some(
      (w) => w.el.classList.contains('is-maximized') && !w.el.classList.contains('is-minimized')
    );
    const hidden = dockAutoHide || hasFullscreenApp;
    root.classList.toggle('is-true-fullscreen', hasFullscreenApp);
    if (!hasFullscreenApp) {
      if (topRevealHideTimer) {
        clearTimeout(topRevealHideTimer);
        topRevealHideTimer = null;
      }
      root.classList.remove('is-top-revealed');
    }
    dockWrap.classList.toggle('is-autohide', hidden);
    dockHoverZone.style.display = hidden ? 'block' : 'none';
    const sw = settingsWin.body.querySelector('#mac-set-autohide');
    if (sw) {
      sw.classList.toggle('is-on', dockAutoHide);
      sw.setAttribute('aria-checked', String(dockAutoHide));
    }
  }

  function toggleDockAutoHide() {
    dockAutoHide = !dockAutoHide;
    localStorage.setItem(MAC_AUTOHIDE_KEY, String(dockAutoHide));
    applyDockAutoHide();
    ctx.toast?.(dockAutoHide ? 'Đã bật Tự ẩn Dock (rê chuột xuống mép dưới để hiện)' : 'Đã cố định Dock ở đáy màn hình', 'ok');
  }

  let lastLoggedAppsSig = '';
  function getCuratedApps() {
    const rawInput = ctx.getApps?.() || [];
    const pretty = rawInput.map(prettifyApp);
    const byPkg = new Map();
    const dropped = [];
    for (const a of pretty) {
      if (!isLaunchableUserApp(a)) {
        dropped.push({ package: a.package, label: a.label, reason: 'empty_package' });
        continue;
      }
      if (byPkg.has(a.package)) {
        dropped.push({ package: a.package, label: a.label, reason: 'duplicate_package' });
        continue;
      }
      byPkg.set(a.package, a);
    }
    const out = Array.from(byPkg.values()).sort((a, b) => a.label.localeCompare(b.label, 'vi', { sensitivity: 'base' }));
    const sig = `${rawInput.length}:${out.length}:${dropped.length}`;
    if (rawInput.length > 0 && sig !== lastLoggedAppsSig) {
      lastLoggedAppsSig = sig;
      console.log(`[LinhBridge Launchpad] list_apps=${rawInput.length}, shown=${out.length}, dropped=${dropped.length}`, dropped);
    }
    return out;
  }

  function getCuratedDockApps(apps, pinnedSet) {
    const chosen = [];
    const seen = new Set();
    for (const a of apps) {
      if (pinnedSet.has(a.package) && !seen.has(a.package)) {
        seen.add(a.package);
        chosen.push(a);
      }
    }
    for (const pkg of DOCK_PRIORITY_PACKAGES) {
      if (chosen.length >= 8) break;
      const found = apps.find((a) => a.package === pkg);
      if (found && !seen.has(found.package)) {
        seen.add(found.package);
        chosen.push(found);
      }
    }
    for (const a of apps) {
      if (chosen.length >= 8) break;
      if (!seen.has(a.package)) {
        seen.add(a.package);
        chosen.push(a);
      }
    }
    // Append open apps only at the tail if not already in fixed Dock slots
    for (const [pkg, w] of appWindows.entries()) {
      if (!seen.has(pkg)) {
        seen.add(pkg);
        chosen.push({ package: pkg, label: w.label });
      }
    }
    return chosen;
  }

  function makeDockButton({ label, iconEl, isRunning, onClick, onContextMenu }) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `mac-dock-item${isRunning ? ' is-running' : ''}`;
    btn.setAttribute('aria-label', label);

    const tip = document.createElement('span');
    tip.className = 'mac-dock-tooltip';
    tip.textContent = label;

    const iconWrap = document.createElement('div');
    iconWrap.className = `mac-dock-icon${iconEl?.classList?.contains('is-device-icon') ? ' is-device-icon' : ''}`;
    iconWrap.appendChild(iconEl);

    const dot = document.createElement('span');
    dot.className = 'mac-dock-dot';

    btn.append(tip, iconWrap, dot);
    btn.addEventListener('click', onClick);
    if (onContextMenu) {
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu(e, btn);
      });
    }
    return btn;
  }

  function openDockContextMenu(anchorEl, items) {
    closePopovers();
    dockCtx.textContent = '';
    for (const item of items) {
      if (item.sep) {
        const sep = document.createElement('div');
        sep.className = 'mac-dd-sep';
        dockCtx.appendChild(sep);
        continue;
      }
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `mac-dd-item${item.danger ? ' is-danger' : ''}`;
      row.textContent = item.label;
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        dockCtx.classList.remove('is-open');
        item.action();
      });
      dockCtx.appendChild(row);
    }
    const r = anchorEl.getBoundingClientRect();
    dockCtx.classList.add('is-open');
    const menuW = 196;
    const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, Math.round(r.left + r.width / 2 - menuW / 2)));
    const bottom = Math.max(80, Math.round(window.innerHeight - r.top + 10));
    dockCtx.style.top = 'auto';
    dockCtx.style.left = `${left}px`;
    dockCtx.style.bottom = `${bottom}px`;
  }

  function openContextMenuAt(clientX, clientY, items) {
    closePopovers();
    dockCtx.textContent = '';
    for (const item of items) {
      if (item.sep) {
        const sep = document.createElement('div');
        sep.className = 'mac-dd-sep';
        dockCtx.appendChild(sep);
        continue;
      }
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `mac-dd-item${item.danger ? ' is-danger' : ''}`;
      row.textContent = item.label;
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        dockCtx.classList.remove('is-open');
        item.action();
      });
      dockCtx.appendChild(row);
    }
    dockCtx.classList.add('is-open');
    const menuW = 175;
    const menuH = Math.max(40, dockCtx.offsetHeight || 44);
    const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, Math.round(clientX)));
    const top = Math.max(30, Math.min(window.innerHeight - menuH - 12, Math.round(clientY)));
    dockCtx.style.bottom = 'auto';
    dockCtx.style.left = `${left}px`;
    dockCtx.style.top = `${top}px`;
  }

  function closeFocusedOrTopWindow() {
    if (focusedAppPkg && appWindows.has(focusedAppPkg)) {
      appWindows.get(focusedAppPkg).destroy();
      return true;
    }
    const openUtils = [finderWin.el, terminalWin.el, clipboardWin.el, settingsWin.el]
      .filter((el) => el.classList.contains('is-open'))
      .sort((a, b) => (Number(b.style.zIndex) || 60) - (Number(a.style.zIndex) || 60));
    if (openUtils[0]) {
      openUtils[0].classList.remove('is-open', 'is-maximized');
      renderDock();
      return true;
    }
    return false;
  }

  function renderDock() {
    dockEl.textContent = '';

    for (const item of SYSTEM_DOCK_ITEMS) {
      const iconEl = buildFallbackSvg(item.kind, '', item.label, 46, clearIcons);
      const isOpen =
        item.id === 'finder' ||
        (item.id === 'terminal' && terminalWin.el.classList.contains('is-open')) ||
        (item.id === 'clipboard' && clipboardWin.el.classList.contains('is-open')) ||
        (item.id === 'settings' && settingsWin.el.classList.contains('is-open')) ||
        (item.id === 'launchpad' && launchpadOpen);

      dockEl.appendChild(
        makeDockButton({
          label: item.label,
          iconEl,
          isRunning: isOpen,
          onClick: item.onClick,
          onContextMenu: (e, btn) => {
            openDockContextMenu(btn, [
              { label: `Mở ${item.label}`, action: () => item.onClick() },
            ]);
          },
        })
      );
    }

    const apps = getCuratedApps();
    const pinnedSet = ctx.getPinnedApps?.() || new Set();
    const dockApps = getCuratedDockApps(apps, pinnedSet);

    if (dockApps.length > 0) {
      const sep = document.createElement('div');
      sep.className = 'mac-dock-sep';
      dockEl.appendChild(sep);

      for (const app of dockApps) {
        const isOpen = appWindows.has(app.package);
        const isPinned = pinnedSet.has(app.package);
        const deviceUrl = ctx.getDeviceIconUrl?.(app.package) || '';
        const iconEl = renderAppIconBadge(app.package, app.label, 52, iconBase(), clearIcons, deviceUrl);
        const dockBtn = makeDockButton({
          label: app.label,
          iconEl,
          isRunning: isOpen,
          onClick: () => {
            if (!appWindows.has(app.package)) {
              dockBtn.classList.add('is-bouncing');
              setTimeout(() => dockBtn.classList.remove('is-bouncing'), 650);
            }
            openAndroidAppWindow(app);
          },
          onContextMenu: (e, btn) => {
            const items = isOpen
              ? [
                  { label: `Hiển thị ${app.label}`, action: () => focusAppWindow(app.package) },
                  { label: 'Thu nhỏ cửa sổ', action: () => {
                    const w = appWindows.get(app.package);
                    if (w) { w.el.classList.add('is-minimized'); w.el.classList.remove('is-focused'); renderDock(); }
                  }},
                  { label: isPinned ? 'Bỏ ghim khỏi Dock' : 'Ghim vào Dock', action: () => { ctx.onTogglePinApp?.(app.package); renderDock(); } },
                  { sep: true },
                  { label: `Đóng ${app.label}`, danger: true, action: () => appWindows.get(app.package)?.destroy() },
                ]
              : [
                  { label: `Mở ${app.label}`, action: () => openAndroidAppWindow(app) },
                  { label: isPinned ? 'Bỏ ghim khỏi Dock' : 'Ghim vào Dock', action: () => { ctx.onTogglePinApp?.(app.package); renderDock(); } },
                ];
            openDockContextMenu(btn, items);
          },
        });
        dockEl.appendChild(dockBtn);
      }
    }

    const sepEnd = document.createElement('div');
    sepEnd.className = 'mac-dock-sep';
    dockEl.appendChild(sepEnd);

    const downloadsIcon = buildFallbackSvg('downloads', '', 'Tải về', 46, clearIcons);
    dockEl.appendChild(
      makeDockButton({
        label: 'Tải về (Downloads)',
        iconEl: downloadsIcon,
        isRunning: false,
        onClick: () => {
          finderDir = '/sdcard/Download';
          openWindow('finder');
        },
      })
    );

    const trashIcon = buildFallbackSvg('trash', '', 'Thùng rác', 46, clearIcons);
    dockEl.appendChild(
      makeDockButton({
        label: 'Thùng rác',
        iconEl: trashIcon,
        isRunning: false,
        onClick: () => ctx.toast?.('Thùng rác đang trống.', 'ok'),
      })
    );
  }

  // Spotlight Search
  const spotlightInput = spotlightBackdrop.querySelector('#mac-spotlight-input');
  const spotlightResults = spotlightBackdrop.querySelector('#mac-spotlight-results');

  function toggleSpotlight(force) {
    closePopovers();
    const next = typeof force === 'boolean' ? force : !spotlightOpen;
    spotlightOpen = next;
    spotlightBackdrop.classList.toggle('is-open', next);
    menubar.querySelector('#mac-btn-spotlight')?.classList.toggle('is-active', next);
    if (next) {
      if (launchpadOpen) toggleLaunchpad(false);
      spotlightInput.value = '';
      renderSpotlightResults();
      setTimeout(() => spotlightInput.focus(), 20);
    }
  }

  function buildSpotlightActions() {
    return [
      { kind: 'Action', title: 'Finder — Duyệt & tải tệp điện thoại', sub: 'Mở cửa sổ Finder', icon: 'finder', run: () => openWindow('finder') },
      { kind: 'Action', title: 'Terminal — Chạy lệnh ADB / LinhBridge', sub: 'Mở cửa sổ Terminal', icon: 'terminal', run: () => openWindow('terminal') },
      { kind: 'Action', title: 'Clipboard — Gửi & dán Tiếng Việt', sub: 'Mở cửa sổ Clipboard', icon: 'clipboard', run: () => openWindow('clipboard') },
      { kind: 'Action', title: 'Launchpad — Tất cả ứng dụng Android', sub: 'Mở lưới ứng dụng toàn màn hình', icon: 'launchpad', run: () => toggleLaunchpad(true) },
      { kind: 'Action', title: 'Chia cửa sổ Nửa Trái (Left Half)', sub: 'Ctrl+Alt+←', icon: 'finder', run: () => tileActiveWindow('left') },
      { kind: 'Action', title: 'Chia cửa sổ Nửa Phải (Right Half)', sub: 'Ctrl+Alt+→', icon: 'finder', run: () => tileActiveWindow('right') },
      { kind: 'Action', title: 'Phóng to cửa sổ (Maximize)', sub: 'Ctrl+Alt+↑', icon: 'finder', run: () => tileActiveWindow('full') },
      { kind: 'Action', title: 'Tắt / Bật màn hình OLED trên điện thoại', sub: 'Tiết kiệm pin khi dùng chế độ MacBook', icon: 'screenshot', run: () => { ctx.onToggleOled?.(); syncState(); } },
      { kind: 'Action', title: 'Chuyển sang Samsung DeX', sub: 'Mở màn hình rời 16:9 kiểu DeX', icon: 'fullscreen', run: () => ctx.onSwitchToDex?.() },
      { kind: 'Action', title: 'Thoát chế độ MacBook', sub: 'Quay về giao diện điện thoại thông thường', icon: 'exit', run: () => ctx.onExitMacMode?.() },
    ];
  }

  function renderSpotlightResults() {
    const q = spotlightInput.value.trim().toLowerCase();
    const apps = getCuratedApps().map((a) => ({
      kind: 'App',
      title: a.label,
      sub: a.package,
      app: a,
      run: () => openAndroidAppWindow(a),
    }));
    const actions = buildSpotlightActions();
    const combined = [...apps, ...actions];
    spotlightMatches = q
      ? combined.filter((item) => item.title.toLowerCase().includes(q) || item.sub.toLowerCase().includes(q)).slice(0, 12)
      : combined.slice(0, 10);

    if (q && spotlightMatches.length === 0) {
      spotlightMatches = [{
        kind: 'Shell',
        title: `Chạy lệnh: ${spotlightInput.value.trim()}`,
        sub: 'Thực thi qua LinhBridge Console / ADB',
        icon: 'terminal',
        run: () => {
          openWindow('terminal');
          runTerminalCommand(spotlightInput.value.trim());
        },
      }];
    }

    spotlightSelIdx = Math.max(0, Math.min(spotlightSelIdx, spotlightMatches.length - 1));
    spotlightResults.textContent = '';

    spotlightMatches.forEach((item, idx) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `mac-spotlight-row${idx === spotlightSelIdx ? ' is-selected' : ''}`;

      const iconBox = document.createElement('div');
      iconBox.className = 'mac-spotlight-row-icon';
      if (item.app) {
        iconBox.appendChild(renderAppIconBadge(item.app.package, item.app.label, 30, iconBase(), clearIcons, ctx.getDeviceIconUrl?.(item.app.package) || ''));
      } else {
        iconBox.appendChild(buildFallbackSvg(item.icon, '', item.title, 30, clearIcons));
      }

      const main = document.createElement('div');
      main.className = 'mac-spotlight-row-main';
      const titleEl = document.createElement('span');
      titleEl.className = 'mac-spotlight-row-title';
      titleEl.textContent = item.title;
      const subEl = document.createElement('span');
      subEl.className = 'mac-spotlight-row-sub';
      subEl.textContent = item.sub;
      main.append(titleEl, subEl);

      const badge = document.createElement('span');
      badge.className = 'mac-spotlight-badge';
      badge.textContent = item.kind;

      row.append(iconBox, main, badge);
      row.addEventListener('click', () => {
        toggleSpotlight(false);
        item.run();
      });
      spotlightResults.appendChild(row);
    });
  }

  spotlightInput.addEventListener('input', () => { spotlightSelIdx = 0; renderSpotlightResults(); });
  spotlightInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (spotlightMatches.length) { spotlightSelIdx = (spotlightSelIdx + 1) % spotlightMatches.length; renderSpotlightResults(); }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (spotlightMatches.length) { spotlightSelIdx = (spotlightSelIdx - 1 + spotlightMatches.length) % spotlightMatches.length; renderSpotlightResults(); }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = spotlightMatches[spotlightSelIdx];
      if (chosen) { toggleSpotlight(false); chosen.run(); }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      toggleSpotlight(false);
    }
  });
  spotlightBackdrop.addEventListener('click', (e) => { if (e.target === spotlightBackdrop) toggleSpotlight(false); });

  // Tahoe Floating Apps Drawer
  const appsWindowEl = launchpadEl.querySelector('.mac-apps-window');
  const lpSearch = launchpadEl.querySelector('#mac-launchpad-search');
  const lpGrid = launchpadEl.querySelector('#mac-launchpad-grid');
  const appsCatsEl = launchpadEl.querySelector('#mac-apps-cats');
  const appsCatLens = appsCatsEl?.querySelector('.mac-apps-cat-lens');
  function syncAppsCatLens(immediate = false) {
    if (!appsCatsEl || !appsCatLens) return;
    const activeBtn = appsCatsEl.querySelector('[data-app-cat].is-active');
    if (!activeBtn) return;
    const cRect = appsCatsEl.getBoundingClientRect();
    const bRect = activeBtn.getBoundingClientRect();
    if (!cRect.width || !bRect.width) return;
    if (immediate) appsCatLens.style.transition = 'none';
    appsCatLens.style.width = `${Math.round(bRect.width)}px`;
    appsCatLens.style.height = `${Math.round(bRect.height)}px`;
    appsCatLens.style.transform = `translate3d(${Math.round(bRect.left - cRect.left)}px, ${Math.round(bRect.top - cRect.top)}px, 0)`;
    if (immediate) {
      void appsCatLens.offsetWidth;
      appsCatLens.style.transition = '';
    }
  }
  window.addEventListener('resize', () => { if (launchpadOpen) syncAppsCatLens(true); });
  appsWindowEl?.addEventListener('click', (e) => e.stopPropagation());
  launchpadEl.querySelector('#mac-lp-close').addEventListener('click', () => toggleLaunchpad(false));
  launchpadEl.querySelector('#mac-lp-reload').addEventListener('click', () => ctx.onReloadApps?.());
  lpSearch.addEventListener('input', () => renderLaunchpadGrid());
  launchpadEl.querySelectorAll('[data-app-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appsCategory = btn.dataset.appCat || 'all';
      launchpadEl.querySelectorAll('[data-app-cat]').forEach((b) => b.classList.toggle('is-active', b === btn));
      syncAppsCatLens(false);
      renderLaunchpadGrid();
    });
  });
  launchpadEl.addEventListener('click', (e) => { if (e.target === launchpadEl) toggleLaunchpad(false); });

  function toggleLaunchpad(force) {
    closePopovers();
    const next = typeof force === 'boolean' ? force : !launchpadOpen;
    launchpadOpen = next;
    launchpadEl.classList.toggle('is-open', next);
    if (next) {
      if (spotlightOpen) toggleSpotlight(false);
      lpSearch.value = '';
      if ((ctx.getApps?.() || []).length === 0) ctx.onReloadApps?.();
      renderLaunchpadGrid();
      requestAnimationFrame(() => syncAppsCatLens(true));
      setTimeout(() => lpSearch.focus(), 20);
    }
    renderDock();
  }

  function renderLaunchpadGrid() {
    const q = lpSearch.value.trim().toLowerCase();
    const apps = getCuratedApps().filter((a) => {
      const catOk = appsCategory === 'all' || classifyAppCategory(a) === appsCategory;
      const textOk = !q || a.label.toLowerCase().includes(q) || a.package.toLowerCase().includes(q);
      return catOk && textOk;
    });
    const pinnedSet = ctx.getPinnedApps?.() || new Set();
    lpGrid.textContent = '';

    if (apps.length === 0) {
      const empty = document.createElement('div');
      empty.style.gridColumn = '1 / -1';
      empty.style.textAlign = 'center';
      empty.style.color = '#e2e8f0';
      empty.style.padding = '32px';
      empty.textContent = 'Chưa có ứng dụng khớp từ khóa. Bấm "Tải lại" để đồng bộ từ điện thoại.';
      lpGrid.appendChild(empty);
      return;
    }

    for (const app of apps) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'mac-lp-tile';

      const isPinned = pinnedSet.has(app.package);
      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = `mac-lp-pin${isPinned ? ' is-pinned' : ''}`;
      pinBtn.title = isPinned ? 'Bỏ ghim khỏi Dock' : 'Ghim vào Dock';
      pinBtn.textContent = isPinned ? '★' : '☆';
      pinBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        ctx.onTogglePinApp?.(app.package);
        renderLaunchpadGrid();
        renderDock();
      });

      const deviceUrl = ctx.getDeviceIconUrl?.(app.package) || '';
      const iconWrap = document.createElement('div');
      iconWrap.className = `mac-lp-icon${deviceUrl ? ' is-device-icon' : ''}`;
      iconWrap.appendChild(renderAppIconBadge(app.package, app.label, 60, iconBase(), clearIcons, deviceUrl));

      const lbl = document.createElement('span');
      lbl.className = 'mac-lp-label';
      lbl.textContent = app.label;

      tile.append(pinBtn, iconWrap, lbl);
      tile.addEventListener('click', () => {
        toggleLaunchpad(false);
        openAndroidAppWindow(app);
      });
      lpGrid.appendChild(tile);
    }
  }

  // Finder Window Wiring
  const finderList = finderWin.body.querySelector('#mac-finder-list');
  const finderPathLabel = finderWin.body.querySelector('#mac-finder-path');
  const finderTitleLabel = finderWin.body.querySelector('#mac-finder-title');
  const finderBackBtn = finderWin.body.querySelector('#mac-finder-back');
  const finderFwdBtn = finderWin.body.querySelector('#mac-finder-fwd');
  const DIR_PATHS = { camera: '/sdcard/DCIM/Camera', screenshots: '/sdcard/DCIM/Screenshots', downloads: '/sdcard/Download' };
  const DIR_TITLES = { camera: 'Ảnh chụp', screenshots: 'Ảnh màn hình', downloads: 'Download' };
  const finderHist = ['camera'];
  let finderHistIdx = 0;

  function updateFinderNavButtons() {
    if (finderBackBtn) finderBackBtn.disabled = finderHistIdx <= 0;
    if (finderFwdBtn) finderFwdBtn.disabled = finderHistIdx >= finderHist.length - 1;
  }

  finderWin.body.querySelectorAll('[data-mac-dir]').forEach((btn) => btn.addEventListener('click', () => loadFinderFiles(btn.dataset.macDir)));
  finderBackBtn?.addEventListener('click', () => {
    if (finderHistIdx <= 0) return;
    finderHistIdx -= 1;
    loadFinderFiles(finderHist[finderHistIdx], { push: false });
  });
  finderFwdBtn?.addEventListener('click', () => {
    if (finderHistIdx >= finderHist.length - 1) return;
    finderHistIdx += 1;
    loadFinderFiles(finderHist[finderHistIdx], { push: false });
  });
  finderWin.body.querySelector('#mac-finder-reload').addEventListener('click', () => loadFinderFiles(finderDir, { push: false }));
  finderWin.body.querySelector('#mac-finder-upload').addEventListener('click', () => ctx.onUploadClick?.());

  async function loadFinderFiles(dir = 'camera', { push = true } = {}) {
    const normDir = dir === '/sdcard/Download' ? 'downloads' : (dir === '/sdcard/DCIM' ? 'camera' : dir);
    finderDir = normDir;
    if (push && finderHist[finderHistIdx] !== normDir) {
      finderHist.splice(finderHistIdx + 1);
      finderHist.push(normDir);
      finderHistIdx = finderHist.length - 1;
    }
    updateFinderNavButtons();
    finderWin.body.querySelectorAll('[data-mac-dir]').forEach((b) => b.classList.toggle('is-active', b.dataset.macDir === normDir));
    if (finderTitleLabel) finderTitleLabel.textContent = DIR_TITLES[normDir] || 'Ảnh chụp';
    finderPathLabel.textContent = DIR_PATHS[normDir] || DIR_PATHS.camera;
    finderList.textContent = '';
    const loading = document.createElement('div');
    loading.style.cssText = 'padding:14px;color:var(--mac-win-text-muted);font-size:12.5px;';
    loading.textContent = 'Đang tải danh sách tệp...';
    finderList.appendChild(loading);

    try {
      const files = await ctx.onListFiles?.(normDir);
      finderList.textContent = '';
      if (!files || files.length === 0) {
        const empty = document.createElement('div');
        empty.style.cssText = 'padding:14px;color:var(--mac-win-text-muted);font-size:12.5px;';
        empty.textContent = 'Thư mục trống.';
        finderList.appendChild(empty);
        return;
      }
      for (const f of files) {
        const row = document.createElement('div');
        row.className = 'mac-finder-row';
        const nameCell = document.createElement('div');
        nameCell.className = 'mac-finder-row-name';
        const ico = document.createElement('span');
        ico.className = 'mac-finder-file-ico';
        const iconKind = /\.(mp4|mov|mkv|webm|avi|3gp|m4v)$/i.test(f.name)
          ? 'video'
          : (/\.(png|jpg|jpeg|webp|gif|heic)$/i.test(f.name)
            ? 'photo'
            : (/\.pdf$/i.test(f.name)
              ? 'file-pdf'
              : (/\.(pptx?|key)$/i.test(f.name)
                ? 'file-ppt'
                : (/\.(md|markdown)$/i.test(f.name) ? 'file-md' : 'file-doc'))));
        ico.innerHTML = sfIcon(iconKind, 13);
        const nameEl = document.createElement('span');
        nameEl.className = 'mac-finder-name';
        nameEl.textContent = f.name;
        nameCell.append(ico, nameEl);

        const dateEl = document.createElement('span');
        dateEl.className = 'mac-finder-date';
        dateEl.textContent = formatFinderDate(f.mtime);

        const sizeEl = document.createElement('span');
        sizeEl.className = 'mac-finder-size';
        sizeEl.textContent = formatBytes(f.size);

        row.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          ctx.onDownloadFile?.(f, row);
        });
        row.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openContextMenuAt(e.clientX, e.clientY, [
            { label: 'Tải về', action: () => ctx.onDownloadFile?.(f, row) },
          ]);
        });
        row.append(nameCell, dateEl, sizeEl);
        finderList.appendChild(row);
      }
    } catch (err) {
      finderList.textContent = '';
      const errEl = document.createElement('div');
      errEl.style.cssText = 'padding:14px;color:#dc2626;font-size:12.5px;';
      errEl.textContent = `Lỗi: ${err.message}`;
      finderList.appendChild(errEl);
    }
  }

  // Terminal Window Wiring
  const termOut = terminalWin.body.querySelector('#mac-term-out');
  const termForm = terminalWin.body.querySelector('#mac-term-form');
  const termInput = terminalWin.body.querySelector('#mac-term-input');

  function appendTermLine(cls, text) {
    const line = document.createElement('div');
    line.className = `mac-term-line ${cls}`;
    line.textContent = text;
    termOut.appendChild(line);
    termOut.scrollTop = termOut.scrollHeight;
  }

  async function runTerminalCommand(cmd) {
    if (!cmd) return;
    if (termHistory[termHistory.length - 1] !== cmd) termHistory.push(cmd);
    if (termHistory.length > 60) termHistory.shift();
    termHistIdx = termHistory.length;
    appendTermLine('is-cmd', `$ ${cmd}`);
    try {
      const outText = await ctx.onRunCommand?.(cmd);
      if (outText) appendTermLine('is-ok', String(outText));
    } catch (err) {
      appendTermLine('is-err', err.message);
    }
  }

  termInput?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp') {
      if (!termHistory.length) return;
      e.preventDefault();
      termHistIdx = Math.max(0, termHistIdx - 1);
      termInput.value = termHistory[termHistIdx] || '';
    } else if (e.key === 'ArrowDown') {
      if (!termHistory.length) return;
      e.preventDefault();
      termHistIdx = Math.min(termHistory.length, termHistIdx + 1);
      termInput.value = termHistIdx < termHistory.length ? termHistory[termHistIdx] : '';
    }
  });

  termForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const cmd = termInput.value.trim();
    if (!cmd) return;
    termInput.value = '';
    await runTerminalCommand(cmd);
  });

  // Clipboard Window Wiring
  const clipSendEl = clipboardWin.body.querySelector('#mac-clip-send');
  const clipHistEl = clipboardWin.body.querySelector('#mac-clip-hist');
  clipboardWin.body.querySelector('#mac-clip-paste').addEventListener('click', () => ctx.onSendClipboard?.(clipSendEl.value, true));
  clipboardWin.body.querySelector('#mac-clip-copy').addEventListener('click', () => ctx.onSendClipboard?.(clipSendEl.value, false));

  function renderClipboardHistory() {
    const items = ctx.getClipboardHistory?.() || [];
    clipHistEl.textContent = '';
    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.style.cssText = 'font-size:11.5px;color:#94a3b8;';
      empty.textContent = 'Chưa có lịch sử Clipboard trong phiên này.';
      clipHistEl.appendChild(empty);
      return;
    }
    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mac-clip-item';
      btn.textContent = `${item.src || 'S26'}: ${item.text}`;
      btn.addEventListener('click', () => {
        clipSendEl.value = item.text;
        ctx.onCopyLocal?.(item.text);
      });
      clipHistEl.appendChild(btn);
    }
  }

  async function pollDeviceStatus() {
    if (!active) return;
    const st = ctx.getState?.() || {};
    if (st.demoMode) {
      batteryLevel = 92;
      batteryCharging = true;
      updateClockAndBattery();
      return;
    }
    if (!st.connected) return;
    try {
      const bat = await ctx.runShell?.("dumpsys battery | grep -E 'level:|status:' | head -n 4");
      const lvl = (bat?.stdout || '').match(/level:\s*(\d+)/i);
      const sts = (bat?.stdout || '').match(/status:\s*(\d+)/i);
      if (lvl) batteryLevel = Number(lvl[1]);
      if (sts) batteryCharging = Number(sts[1]) === 2;
      updateClockAndBattery();
    } catch {}
  }

  async function pollDeviceLockState() {
    if (!active || lockCheckInFlight) return;
    const st = ctx.getState?.() || {};
    if (st.demoMode || !st.connected) {
      if (deviceLocked) {
        deviceLocked = false;
        applyLockOverlayToWindows(false);
      }
      return;
    }
    lockCheckInFlight = true;
    try {
      const res = await ctx.runShell?.(
        "dumpsys window | grep -E 'isStatusBarKeyguard|mDreamingLockscreen|mShowingLockscreen|showing=' | head -n 10; dumpsys power | grep -E 'mWakefulness=' | head -n 2"
      );
      const out = String(res?.stdout || '');
      if (!out) return;
      const locked = /isStatusBarKeyguard=true|mShowingLockscreen=true|mDreamingLockscreen=true|showing=true|mWakefulness=(Asleep|Dozing)/i.test(out);
      const wasLocked = deviceLocked;
      deviceLocked = locked;
      applyLockOverlayToWindows(locked);
      if (wasLocked && !locked) {
        ctx.onPhoneUnlocked?.();
        syncState();
        for (const w of appWindows.values()) {
          w.resumeAfterUnlock?.();
        }
      }
    } catch {} finally {
      lockCheckInFlight = false;
    }
  }

  function updateClockAndBattery() {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    const dayStr = now.toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit' });
    menubar.querySelector('#mac-clock').textContent = `${dayStr} ${timeStr}`;

    widgetsEl.querySelector('#mac-w-day').textContent = now.toLocaleDateString('vi-VN', { weekday: 'long' }).toUpperCase();
    widgetsEl.querySelector('#mac-w-time').textContent = timeStr;
    widgetsEl.querySelector('#mac-w-date').textContent = now.toLocaleDateString('vi-VN', { day: 'numeric', month: 'long', year: 'numeric' });

    const batText = batteryLevel !== null ? `${batteryLevel}%${batteryCharging ? '⚡' : ''}` : '--%';
    menubar.querySelector('#mac-battery-text').textContent = batText;
    const svgFill = menubar.querySelector('#mac-bat-svg-fill');
    if (svgFill && batteryLevel !== null) {
      svgFill.setAttribute('width', String(Math.max(2, Math.round((batteryLevel / 100) * 14.5))));
    }
    widgetsEl.querySelector('#mac-w-bat').textContent = batText;
    widgetsEl.querySelector('#mac-w-bat-fill').style.width = `${batteryLevel !== null ? batteryLevel : 60}%`;
  }

  function syncState() {
    const st = ctx.getState?.() || {};
    const modeLabel = st.demoMode ? 'Demo' : (st.mode === 'webusb' ? 'USB-C' : (st.mode === 'bridge' ? 'Wi-Fi' : 'Sẵn sàng'));
    widgetsEl.querySelector('#mac-w-conn').textContent = modeLabel;

    const connTray = menubar.querySelector('#mac-conn-tray');
    if (connTray) {
      connTray.innerHTML = sfIcon(st.mode === 'bridge' ? 'wifi' : 'usb', 14);
      connTray.title = `Kết nối: ${modeLabel}`;
      connTray.classList.remove('is-active');
    }

    const ccConnTile = ccEl.querySelector('#mac-cc-conn-tile');
    const ccConnIcon = ccEl.querySelector('#mac-cc-conn-icon');
    const ccSub = ccEl.querySelector('#mac-cc-conn-sub');
    if (ccConnIcon) ccConnIcon.innerHTML = sfIcon(st.mode === 'bridge' ? 'wifi' : 'usb', 15);
    if (ccSub) ccSub.textContent = st.demoMode ? 'Mô phỏng' : (st.connected ? modeLabel : 'Chờ kết nối');
    ccConnTile?.classList.toggle('is-active', Boolean(st.connected || st.demoMode));

    const audioLabels = { pc: 'Loa PC', phone: 'Loa ĐT', both: 'Cả 2 loa' };
    const ccAudioSub = ccEl.querySelector('#mac-cc-audio-sub');
    if (ccAudioSub) ccAudioSub.textContent = audioLabels[st.options?.audioMode || 'pc'] || 'Loa PC';
    ccEl.querySelector('#mac-cc-audio')?.classList.toggle('is-active', st.options?.audioMode !== 'phone');

    const oledOff = st.displayPowerOn === false;
    ccEl.querySelector('#mac-cc-oled')?.classList.toggle('is-active', oledOff);
    const ccOledSub = ccEl.querySelector('#mac-cc-oled-sub');
    if (ccOledSub) ccOledSub.textContent = oledOff ? 'Đã tắt OLED' : 'Màn ĐT Bật';

    const darkOn = Boolean(st.darkModeOn);
    root.classList.toggle('is-dark-mode', darkOn);
    updateMenuBarToneFromWallpaper();
    ccEl.querySelector('#mac-cc-dark')?.classList.toggle('is-active', darkOn);
    const ccDarkSub = ccEl.querySelector('#mac-cc-dark-sub');
    if (ccDarkSub) ccDarkSub.textContent = darkOn ? 'Đang bật' : 'Đang tắt';

    const bRange = ccEl.querySelector('#mac-cc-bright');
    if (bRange) {
      bRange.value = String(simBrightness);
      updateRangeVisual(bRange);
    }
    const vRange = ccEl.querySelector('#mac-cc-vol');
    if (vRange) {
      vRange.value = String(simVolume);
      updateRangeVisual(vRange);
    }

    renderWallpaperGallery();
    settingsWin.body.querySelectorAll('[data-sharpness]').forEach((chip) => {
      chip.classList.toggle('is-active', chip.dataset.sharpness === appSharpness);
    });
    settingsWin.body.querySelectorAll('[data-density]').forEach((chip) => {
      chip.classList.toggle('is-active', chip.dataset.density === appDensity);
    });

    const openFullBtn = settingsWin.body.querySelector('#mac-set-openfull');
    if (openFullBtn) {
      openFullBtn.classList.toggle('is-on', openAppsFullScreen);
      openFullBtn.setAttribute('aria-checked', String(openAppsFullScreen));
    }

    applyClearIconsMode();
    updateAppWindowCount();
    applyDockAutoHide();
    renderDock();
  }

  return {
    onEnter() {
      if (active) {
        syncState();
        return;
      }
      active = true;
      ensureDesktopDisplayPolicies();
      renderMenuBarForApp(activeAppName);
      updateClockAndBattery();
      syncState();
      if (!clockTimer) {
        clockTimer = setInterval(() => {
          updateClockAndBattery();
          pollDeviceStatus();
        }, 15000);
      }
      if (!lockTimer) {
        lockTimer = setInterval(() => {
          pollDeviceLockState();
        }, 2000);
      }
      pollDeviceStatus();
      pollDeviceLockState();
      if ((ctx.getApps?.() || []).length === 0) ctx.onReloadApps?.();
    },

    onExit() {
      active = false;
      desktopPoliciesApplied = false;
      deviceLocked = false;
      lockCheckInFlight = false;
      focusedAppPkg = null;
      activeAppName = 'Finder';
      root.classList.remove('is-dark-mode');
      document.getElementById('app-shell')?.classList.remove('mac-clear-icons');
      Array.from(appWindows.values()).forEach((w) => {
        w.destroy().catch(() => {});
      });
      appWindows.clear();
      closePopovers();
      toggleSpotlight(false);
      toggleLaunchpad(false);
      finderWin.el.classList.remove('is-open', 'is-maximized');
      terminalWin.el.classList.remove('is-open', 'is-maximized');
      clipboardWin.el.classList.remove('is-open', 'is-maximized');
      settingsWin.el.classList.remove('is-open', 'is-maximized');
      if (clockTimer) {
        clearInterval(clockTimer);
        clockTimer = null;
      }
      if (lockTimer) {
        clearInterval(lockTimer);
        lockTimer = null;
      }
    },

    syncState,

    updateTelemetry() {},

    syncApps() {
      renderDock();
      if (launchpadOpen) renderLaunchpadGrid();
      if (spotlightOpen) renderSpotlightResults();
    },

    getFocusedAppClient() {
      if (!active || !focusedAppPkg) return null;
      const w = appWindows.get(focusedAppPkg);
      if (!w || w.el.classList.contains('is-minimized') || !w.connected) return null;
      return w.client;
    },

    getFocusedAppPackage() {
      if (!active || !focusedAppPkg) return '';
      const w = appWindows.get(focusedAppPkg);
      if (!w || w.el.classList.contains('is-minimized') || !w.connected) return '';
      return w.package || '';
    },

    isOverlayFocused() {
      if (!active) return false;
      const el = document.activeElement;
      if (!el) return false;
      return Boolean(root.contains(el) && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA'));
    },

    handleGlobalKeyDown(e) {
      if (!active) return false;
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'Space') {
        e.preventDefault();
        toggleSpotlight();
        return true;
      }
      if (e.ctrlKey && e.altKey && !e.metaKey) {
        if (e.code === 'ArrowLeft') { e.preventDefault(); tileActiveWindow('left'); return true; }
        if (e.code === 'ArrowRight') { e.preventDefault(); tileActiveWindow('right'); return true; }
        if (e.code === 'ArrowUp') { e.preventDefault(); tileActiveWindow('full'); return true; }
        if (e.code === 'ArrowDown') { e.preventDefault(); tileActiveWindow('center'); return true; }
      }
      if ((e.ctrlKey || e.metaKey || e.altKey) && e.code === 'KeyW') {
        if (closeFocusedOrTopWindow()) {
          e.preventDefault();
          return true;
        }
      }
      if (e.key === 'Escape') {
        if (spotlightOpen) { e.preventDefault(); toggleSpotlight(false); return true; }
        if (launchpadOpen) { e.preventDefault(); toggleLaunchpad(false); return true; }
        if (openDropdown || ccOpen || dockCtx.classList.contains('is-open')) { e.preventDefault(); closePopovers(); return true; }
      }
      return false;
    },

    onClipboardUpdated() {
      if (clipboardWin.el.classList.contains('is-open')) renderClipboardHistory();
    },
  };
}
