/**
 * Client-side scrcpy v5.0.1 binary control encoder + WebCodecs H.264 & Opus ultra-low-latency decoder.
 * Supports BOTH:
 *   1. Local / Crostini Wi-Fi Bridge (WebSocket binary stream)
 *   2. Direct Browser WebUSB (100% browser-only, zero server install on GitHub Pages)
 */

export const MOTION_ACTION = {
  DOWN: 0,
  UP: 1,
  MOVE: 2,
  HOVER_MOVE: 7,
};

export const KEY_ACTION = {
  DOWN: 0,
  UP: 1,
};

export const POINTER_ID_MOUSE = -1n;
export const POINTER_ID_FINGER = -2n;
export const POINTER_ID_PINCH_2 = 1002n;

function floatToU16Fixed(v) {
  const c = Math.max(0, Math.min(1, v));
  let u = Math.round(c * 0x10000);
  if (u >= 0xffff) u = 0xffff;
  return u;
}

function floatToI16Fixed(v) {
  const c = Math.max(-1, Math.min(1, v));
  let i = Math.round(c * 0x8000);
  if (i >= 0x7fff) i = 0x7fff;
  if (i <= -0x8000) i = -0x8000;
  return i;
}

export function encodeTouchEvent({
  action,
  pointerId = POINTER_ID_FINGER,
  x,
  y,
  screenWidth,
  screenHeight,
  pressure = 1.0,
  actionButton = 0,
  buttons = 0,
}) {
  const buf = new ArrayBuffer(32);
  const v = new DataView(buf);
  v.setUint8(0, 2); // TYPE_INJECT_TOUCH_EVENT
  v.setUint8(1, action & 0xff);
  v.setBigInt64(2, BigInt(pointerId), false);
  v.setInt32(10, Math.round(x), false);
  v.setInt32(14, Math.round(y), false);
  v.setUint16(18, screenWidth & 0xffff, false);
  v.setUint16(20, screenHeight & 0xffff, false);
  v.setUint16(22, floatToU16Fixed(pressure), false);
  v.setInt32(24, actionButton | 0, false);
  v.setInt32(28, buttons | 0, false);
  return buf;
}

export function encodeScrollEvent({
  x,
  y,
  screenWidth,
  screenHeight,
  hScroll = 0,
  vScroll = 0,
  buttons = 0,
}) {
  const buf = new ArrayBuffer(21);
  const v = new DataView(buf);
  v.setUint8(0, 3); // TYPE_INJECT_SCROLL_EVENT
  v.setInt32(1, Math.round(x), false);
  v.setInt32(5, Math.round(y), false);
  v.setUint16(9, screenWidth & 0xffff, false);
  v.setUint16(11, screenHeight & 0xffff, false);
  v.setInt16(13, floatToI16Fixed(hScroll / 16), false);
  v.setInt16(15, floatToI16Fixed(vScroll / 16), false);
  v.setInt32(17, buttons | 0, false);
  return buf;
}

export function encodeKeycodeEvent(action, keycode, repeat = 0, metaState = 0) {
  const buf = new ArrayBuffer(14);
  const v = new DataView(buf);
  v.setUint8(0, 0); // TYPE_INJECT_KEYCODE
  v.setUint8(1, action & 0xff);
  v.setInt32(2, keycode | 0, false);
  v.setInt32(6, repeat | 0, false);
  v.setInt32(10, metaState | 0, false);
  return buf;
}

export function encodeInjectText(text) {
  const encoded = new TextEncoder().encode(String(text).slice(0, 300));
  const buf = new Uint8Array(5 + encoded.length);
  const v = new DataView(buf.buffer);
  v.setUint8(0, 1); // TYPE_INJECT_TEXT
  v.setUint32(1, encoded.length, false);
  buf.set(encoded, 5);
  return buf.buffer;
}

export function encodeResizeDisplay(width, height) {
  const w = Math.max(320, Math.min(4096, Math.round(Number(width || 0) / 8) * 8));
  const h = Math.max(240, Math.min(4096, Math.round(Number(height || 0) / 8) * 8));
  const buf = new ArrayBuffer(5);
  const v = new DataView(buf);
  v.setUint8(0, 21); // TYPE_RESIZE_DISPLAY
  v.setUint16(1, w, false);
  v.setUint16(3, h, false);
  return buf;
}

/**
 * Extracts exact WebCodecs AVC codec string (e.g. "avc1.64002a") from an Annex-B H.264 config packet (SPS NAL).
 */
function extractAvcCodecString(annexBBytes) {
  for (let i = 0; i < annexBBytes.length - 6; i++) {
    let startLen = 0;
    if (annexBBytes[i] === 0 && annexBBytes[i + 1] === 0 && annexBBytes[i + 2] === 1) {
      startLen = 3;
    } else if (
      annexBBytes[i] === 0 &&
      annexBBytes[i + 1] === 0 &&
      annexBBytes[i + 2] === 0 &&
      annexBBytes[i + 3] === 1
    ) {
      startLen = 4;
    }
    if (startLen > 0) {
      const nalIdx = i + startLen;
      const nalType = annexBBytes[nalIdx] & 0x1f;
      if (nalType === 7 && nalIdx + 3 < annexBBytes.length) {
        const profile = annexBBytes[nalIdx + 1].toString(16).padStart(2, '0');
        const compat = annexBBytes[nalIdx + 2].toString(16).padStart(2, '0');
        const level = annexBBytes[nalIdx + 3].toString(16).padStart(2, '0');
        return `avc1.${profile}${compat}${level}`;
      }
      i += startLen - 1;
    }
  }
  return 'avc1.64002a';
}

function concatUint8(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function toWsBase(httpBase) {
  if (!httpBase) {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}`;
  }
  return httpBase.replace(/^http:\/\//i, 'ws://').replace(/^https:\/\//i, 'wss://').replace(/\/+$/, '');
}

function normalizeVideoCodec(codec) {
  return codec === 'h265' || codec === 'av1' ? codec : 'h264';
}

const AV1_CODEC_DEFAULT = 'av01.0.08M.08';

function isAv1ConfigRecord(bytes) {
  return Boolean(bytes && bytes.length >= 4 && bytes[0] === 0x81);
}

function extractAv1CodecString(bytes) {
  if (!isAv1ConfigRecord(bytes)) return AV1_CODEC_DEFAULT;
  const profile = (bytes[1] >> 5) & 0x07;
  const level = String(bytes[1] & 0x1f).padStart(2, '0');
  const tier = (bytes[2] & 0x80) !== 0 ? 'H' : 'M';
  const highBitDepth = (bytes[2] & 0x40) !== 0;
  const twelveBit = (bytes[2] & 0x20) !== 0;
  const bitDepth = highBitDepth ? (twelveBit ? '12' : '10') : '08';
  return `av01.${profile}.${level}${tier}.${bitDepth}`;
}

/**
 * WebCodecs Hardware VideoDecoder + AudioDecoder (Opus -> AudioWorklet) client.
 */
export class ScrcpyWebClient {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    // Do NOT use desynchronized: true — on ChromeOS it bypasses vsync and causes horizontal screen tearing on video
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.cb = callbacks;

    this.transportMode = null; // 'ws' | 'webusb'
    this.ws = null;
    this.webUsbDriver = null;
    this.serial = null;
    this.width = 0;
    this.height = 0;

    // Video decode state
    this.videoCodec = 'h264';
    this._av1CodecString = AV1_CODEC_DEFAULT;
    this._hevcFallbackTriggered = false;
    this._h264FallbackTriggered = false;
    this._av1FallbackTriggered = false;
    this._hasDecodedFrame = false;
    this.lastFrameTime = 0;
    this._preferredHevcCodec = 'hev1.1.6.L120.90';
    this._probePreferredHevcCodec();
    this.videoDecoder = null;
    this.lastConfigBytes = null;
    this.awaitingKeyFrame = true;
    this.frameQueue = [];
    this.maxFrameQueue = 2; // Tiny 2-frame jitter buffer absorbs Wi-Fi TCP bursts without adding latency
    this.lastResetVideoAt = 0;
    this.renderWindow = window;
    this._rafWin = null;
    this.rafId = null;
    this.decodeTimes = new Map();
    this.smoothedLatencyMs = 0;
    this.renderedFramesSec = 0;
    this.localFps = 0;
    this.fpsTimer = null;

    // Audio decode state
    this.audioEnabled = true;
    this.audioMuted = false;
    this.audioCtx = null;
    this.audioWorkletNode = null;
    this.audioDecoder = null;
    this.audioReady = false;
    this._audioInitPromise = null;
  }

  static isWebCodecsSupported() {
    return typeof window !== 'undefined' && typeof window.VideoDecoder === 'function';
  }

  static async _isAnyCodecSupported(candidates, hardwareAcceleration = 'prefer-hardware') {
    if (!ScrcpyWebClient.isWebCodecsSupported() || typeof VideoDecoder.isConfigSupported !== 'function') {
      return false;
    }
    for (const codec of candidates) {
      try {
        const res = await VideoDecoder.isConfigSupported({
          codec,
          optimizeForLatency: true,
          hardwareAcceleration,
        });
        if (res && res.supported) return true;
      } catch {}
    }
    return false;
  }

  static async isHevcSupported() {
    return ScrcpyWebClient._isAnyCodecSupported(
      ['hev1.1.6.L120.90', 'hvc1.1.6.L120.90'],
      'prefer-hardware'
    );
  }

  static async isH264Supported() {
    return ScrcpyWebClient._isAnyCodecSupported(
      ['avc1.64002a', 'avc1.42e01e'],
      'no-preference'
    );
  }

  static async isAv1Supported() {
    return ScrcpyWebClient._isAnyCodecSupported(
      ['av01.0.08M.08', 'av01.0.04M.08'],
      'no-preference'
    );
  }

  _startLoops() {
    this._startRenderLoop();
    if (this.fpsTimer) clearInterval(this.fpsTimer);
    this.fpsTimer = setInterval(() => {
      this.localFps = this.renderedFramesSec;
      this.renderedFramesSec = 0;
      this.cb.onLocalStats?.({
        localFps: this.localFps,
        decodeLatencyMs: Math.round(this.smoothedLatencyMs),
      });
    }, 1000);
  }

  /**
   * Mode 1: Connect via local/Crostini Bridge WebSocket (Wi-Fi or Bridge USB).
   */
  async _probePreferredHevcCodec() {
    if (typeof VideoDecoder === 'undefined' || !VideoDecoder.isConfigSupported) return;
    for (const candidate of ['hvc1.1.6.L120.90', 'hev1.1.6.L120.90']) {
      try {
        const res = await VideoDecoder.isConfigSupported({
          codec: candidate,
          optimizeForLatency: true,
          hardwareAcceleration: 'prefer-hardware',
        });
        if (res?.supported) {
          this._preferredHevcCodec = candidate;
          return;
        }
      } catch {}
    }
  }

  connect(serial, options = {}, forceRestart = false, bridgeBase = '') {
    this.disconnect();
    this.transportMode = 'ws';
    this.serial = serial;
    this.audioEnabled = options.audio !== false;
    this.videoCodec = normalizeVideoCodec(options.videoCodec);
    this._av1CodecString = AV1_CODEC_DEFAULT;
    this._hevcFallbackTriggered = false;
    this._h264FallbackTriggered = false;
    this._av1FallbackTriggered = false;
    this._hasDecodedFrame = false;
    this.lastFrameTime = 0;

    const params = new URLSearchParams({
      maxSize: String(options.maxSize !== undefined && options.maxSize !== null ? options.maxSize : 1080),
      bitRate: String(options.bitRate || 8_000_000),
      maxFps: String(options.maxFps || 60),
      audio: String(this.audioEnabled),
      audioDup: String(Boolean(options.audioDup)),
      stayAwake: String(Boolean(options.stayAwake)),
      turnScreenOff: String(Boolean(options.turnScreenOff)),
      videoCodec: this.videoCodec,
      newDisplay: options.newDisplay || '',
      vdSystemDecorations: options.vdSystemDecorations !== undefined ? String(Boolean(options.vdSystemDecorations)) : 'true',
      vdDestroyContent: String(Boolean(options.vdDestroyContent)),
      startApp: options.startApp || '',
      win: options.win || '',
      restart: String(Boolean(forceRestart)),
    });

    const url = `${toWsBase(bridgeBase)}/ws/device/${encodeURIComponent(serial)}?${params}`;
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    this._startLoops();

    ws.onopen = () => {
      this.cb.onStatus?.('connecting', 'Đang khởi động luồng video trên điện thoại...');
    };

    ws.onmessage = (event) => {
      if (typeof event.data === 'string') {
        try {
          this._handleJsonMessage(JSON.parse(event.data));
        } catch {}
        return;
      }
      this._handleBinaryMessage(event.data);
    };

    ws.onerror = () => {
      this.cb.onError?.('Lỗi kết nối WebSocket tới Bridge server.');
    };

    ws.onclose = () => {
      if (this.ws === ws) {
        this.ws = null;
        this.cb.onStatus?.('disconnected', 'Đã ngắt kết nối luồng.');
      }
    };
  }

  /**
   * Mode 2: Attach directly to a browser WebUSB scrcpy driver (zero server hop!).
   */
  attachWebUsb(driver, options = {}) {
    this.disconnect();
    this.transportMode = 'webusb';
    this.webUsbDriver = driver;
    this.audioEnabled = options.audio !== false;
    this.videoCodec = normalizeVideoCodec(options.videoCodec);
    this._av1CodecString = AV1_CODEC_DEFAULT;
    this._hevcFallbackTriggered = false;
    this._h264FallbackTriggered = false;
    this._av1FallbackTriggered = false;
    this._hasDecodedFrame = false;
    this.lastFrameTime = 0;
    this._startLoops();
  }

  applyMeta(meta) {
    if (meta.videoCodec) {
      this.videoCodec = meta.videoCodec;
    }
    if (meta.width > 0 && meta.height > 0) {
      this.width = meta.width;
      this.height = meta.height;
      if (this.canvas.width !== meta.width || this.canvas.height !== meta.height) {
        this.canvas.width = meta.width;
        this.canvas.height = meta.height;
      }
    }
    this.cb.onMeta?.(meta);
  }

  _handleJsonMessage(msg) {
    switch (msg.type) {
      case 'status':
        this.cb.onStatus?.(msg.status, msg.reason || '');
        break;
      case 'meta':
        this.applyMeta(msg);
        break;
      case 'stats':
        this.cb.onServerStats?.(msg);
        break;
      case 'clipboard':
        this.cb.onClipboard?.(msg.text || '');
        break;
      case 'display_power':
        this.cb.onDisplayPower?.(Boolean(msg.on));
        break;
      case 'audio_meta':
        this.cb.onAudioMeta?.(msg);
        break;
      case 'error':
        this.cb.onError?.(msg.message || 'Lỗi từ thiết bị.');
        break;
      default:
        break;
    }
  }

  _handleBinaryMessage(arrayBuffer) {
    if (arrayBuffer.byteLength < 10) return;
    const view = new DataView(arrayBuffer);
    const frameType = view.getUint8(0);
    const flags = view.getUint8(1);
    const pts = Number(view.getBigUint64(2, false));
    const payload = new Uint8Array(arrayBuffer, 10);

    if (frameType === 0x01) {
      this.handleVideoPacket(flags, pts, payload);
    } else if (frameType === 0x02) {
      this.handleAudioPacket(flags, pts, payload);
    }
  }

  _initVideoDecoder(codecString) {
    if (!ScrcpyWebClient.isWebCodecsSupported()) {
      this.cb.onError?.('Trình duyệt không hỗ trợ WebCodecs. Hãy mở bằng Chrome.');
      return;
    }

    if (this.videoDecoder) {
      try { this.videoDecoder.close(); } catch {}
      this.videoDecoder = null;
    }

    this._clearFrameQueue();
    this.awaitingKeyFrame = true;
    this.decodeTimes.clear();

    this.videoDecoder = new VideoDecoder({
      output: (frame) => {
        this._hasDecodedFrame = true;
        const sentAt = this.decodeTimes.get(frame.timestamp);
        if (sentAt !== undefined) {
          const dt = performance.now() - sentAt;
          this.decodeTimes.delete(frame.timestamp);
          this.smoothedLatencyMs = this.smoothedLatencyMs === 0 ? dt : this.smoothedLatencyMs * 0.8 + dt * 0.2;
        }
        this.frameQueue.push(frame);
        while (this.frameQueue.length > this.maxFrameQueue) {
          const stale = this.frameQueue.shift();
          try { stale.close(); } catch {}
        }
      },
      error: (err) => {
        console.warn('[VideoDecoder error]', err);
        this.awaitingKeyFrame = true;
        this.videoDecoder = null;
        if (this.videoCodec === 'h265') {
          if (!this._hevcFallbackTriggered && this.cb.onCodecFallback) {
            this._hevcFallbackTriggered = true;
            this.cb.onCodecFallback('h264', 'H.265 (HEVC) không tương thích trên máy này — đang tự động chuyển về H.264...');
            return;
          }
          this.cb.onError?.('H.265 (HEVC) không tương thích hoàn toàn trên máy này nên bị đơ hình — hãy đổi Chuẩn nén video về lại H.264 trong Cài đặt!');
          return;
        }
        if (this.videoCodec === 'h264' && !this._hasDecodedFrame && !this._h264FallbackTriggered && this.cb.onCodecFallback) {
          this._h264FallbackTriggered = true;
          this.cb.onCodecFallback('av1', 'Trình duyệt không hỗ trợ giải mã H.264 — đang tự động chuyển sang AV1...');
          return;
        }
        if (this.videoCodec === 'av1') {
          if (!this._hasDecodedFrame && !this._av1FallbackTriggered && this.cb.onCodecFallback) {
            ScrcpyWebClient.isH264Supported().then((ok) => {
              if (ok && !this._av1FallbackTriggered && !this.videoDecoder) {
                this._av1FallbackTriggered = true;
                this.cb.onCodecFallback('h264', 'AV1 không tương thích trên máy này — đang tự động chuyển về H.264...');
                return;
              }
              this._requestResetVideo();
              setTimeout(() => {
                if (!this.videoDecoder) this._initVideoDecoder(this._av1CodecString || AV1_CODEC_DEFAULT);
              }, 80);
            });
            return;
          }
          this._requestResetVideo();
          setTimeout(() => {
            if (!this.videoDecoder) this._initVideoDecoder(this._av1CodecString || AV1_CODEC_DEFAULT);
          }, 80);
          return;
        }
        this._requestResetVideo();
        if (this.lastConfigBytes) {
          const cs = extractAvcCodecString(this.lastConfigBytes);
          setTimeout(() => {
            if (!this.videoDecoder && this.lastConfigBytes) this._initVideoDecoder(cs);
          }, 80);
        }
      },
    });

    try {
      this.videoDecoder.configure({
        codec: codecString,
        optimizeForLatency: true,
        hardwareAcceleration: this.videoCodec === 'av1' ? 'no-preference' : 'prefer-hardware',
      });
    } catch (err) {
      console.warn('[VideoDecoder configure failed]', codecString, err);
      if (this.videoCodec === 'h265' && !this._hevcFallbackTriggered && this.cb.onCodecFallback) {
        this._hevcFallbackTriggered = true;
        this.cb.onCodecFallback('h264', 'GPU/Chrome không hỗ trợ H.265 — đang tự động chuyển về H.264...');
        return;
      }
      if (this.videoCodec === 'h264' && !this._h264FallbackTriggered && this.cb.onCodecFallback) {
        this._h264FallbackTriggered = true;
        this.cb.onCodecFallback('av1', 'Trình duyệt không hỗ trợ giải mã H.264 — đang tự động chuyển sang AV1...');
        return;
      }
      this.cb.onError?.(
        this.videoCodec === 'h265'
          ? 'Trình duyệt/GPU Chromebook này chưa hỗ trợ giải mã H.265 (HEVC). Hãy đổi Chuẩn nén video về lại H.264 trong Cài đặt.'
          : this.videoCodec === 'av1'
            ? 'Trình duyệt/điện thoại này chưa hỗ trợ giải mã AV1. Hãy đổi Chuẩn nén video về H.264 trong Cài đặt.'
            : `Không thể khởi tạo bộ giải mã video (${codecString}).`
      );
    }
  }

  _clearFrameQueue() {
    while (this.frameQueue.length > 0) {
      const f = this.frameQueue.shift();
      try { f.close(); } catch {}
    }
  }

  _requestResetVideo() {
    const now = performance.now();
    if (now - this.lastResetVideoAt < 1500) return;
    this.lastResetVideoAt = now;
    this.sendJson({ type: 'reset_video' });
  }

  handleVideoPacket(flags, pts, payload) {
    const isConfig = (flags & 1) !== 0;
    const isKeyFrame = (flags & 2) !== 0;

    if (isConfig) {
      if (this.videoCodec === 'av1') {
        const av1Codec = extractAv1CodecString(payload);
        this._av1CodecString = av1Codec;
        // scrcpy wraps AV1 config as a 4-byte ISOBMFF av1C box (0x81 ...), NOT an OBU — never prepend it to keyframes
        this.lastConfigBytes = isAv1ConfigRecord(payload)
          ? null
          : (payload.length > 0 ? new Uint8Array(payload) : null);
        this._initVideoDecoder(av1Codec);
        return;
      }
      this.lastConfigBytes = payload.length > 0 ? new Uint8Array(payload) : null;
      const codecString = this.videoCodec === 'h265'
        ? (this._preferredHevcCodec || 'hev1.1.6.L120.90')
        : extractAvcCodecString(this.lastConfigBytes || new Uint8Array(0));
      this._initVideoDecoder(codecString);
      return;
    }

    // AV1 streams may embed the Sequence Header OBU inside the first keyframe without a separate config packet
    if (this.videoCodec === 'av1' && !this.videoDecoder && isKeyFrame) {
      this._initVideoDecoder(this._av1CodecString || AV1_CODEC_DEFAULT);
    }

    if (!this.videoDecoder || this.videoDecoder.state !== 'configured') return;
    if (this.awaitingKeyFrame && !isKeyFrame) return;
    // Never drop a single P-frame mid-GOP without resetting to a keyframe (dropping a delta frame corrupts H.264!)
    if (!isKeyFrame && this.videoDecoder.decodeQueueSize > 12) {
      this.awaitingKeyFrame = true;
      this._requestResetVideo();
      return;
    }

    let chunkData = payload;
    if (isKeyFrame) {
      if (this.lastConfigBytes && this.lastConfigBytes.length > 0) {
        chunkData = concatUint8(this.lastConfigBytes, payload);
      }
      this.awaitingKeyFrame = false;
    }

    const ts = pts > 0 ? pts : Math.round(performance.now() * 1000);
    if (this.decodeTimes.size > 32) this.decodeTimes.clear();
    this.decodeTimes.set(ts, performance.now());

    try {
      this.videoDecoder.decode(
        new EncodedVideoChunk({
          type: isKeyFrame ? 'key' : 'delta',
          timestamp: ts,
          data: chunkData,
        })
      );
    } catch (err) {
      console.warn('[VideoDecoder decode failed]', err);
      this.awaitingKeyFrame = true;
    }
  }

  async ensureAudioContext(force = false) {
    if ((!this.audioEnabled && !force) || typeof AudioDecoder !== 'function') return false;
    if (!this.audioReady || !this.audioCtx || !this.audioWorkletNode) {
      if (!this._audioInitPromise) {
        this._audioInitPromise = (async () => {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return false;
          const ctx = this.audioCtx || new AC({ sampleRate: 48000, latencyHint: 'playback' });
          this.audioCtx = ctx;
          try {
            await ctx.audioWorklet.addModule('./js/audio-worklet.js');
            const node = new AudioWorkletNode(ctx, 'low-latency-pcm', {
              numberOfInputs: 0,
              numberOfOutputs: 1,
              outputChannelCount: [2],
            });
            // Transparent safety limiter prevents digital clipping crackles on loud/bass-boosted Opus music
            const limiter = ctx.createDynamicsCompressor();
            limiter.threshold.value = -1.5;
            limiter.knee.value = 3;
            limiter.ratio.value = 12;
            limiter.attack.value = 0.002;
            limiter.release.value = 0.08;
            node.connect(limiter);
            limiter.connect(ctx.destination);
            try {
              this.audioRecordDest = ctx.createMediaStreamDestination();
              limiter.connect(this.audioRecordDest);
            } catch {
              this.audioRecordDest = null;
            }
            node.port.postMessage({ type: 'mute', muted: this.audioMuted });
            this.audioWorkletNode = node;
            this.audioReady = true;
            return true;
          } catch (err) {
            console.warn('[AudioContext init failed]', err);
            try { await ctx.close(); } catch {}
            if (this.audioCtx === ctx) this.audioCtx = null;
            this.audioWorkletNode = null;
            this.audioReady = false;
            return false;
          } finally {
            this._audioInitPromise = null;
          }
        })();
      }
      await this._audioInitPromise;
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      try { await this.audioCtx.resume(); } catch {}
    }
    return this.audioReady;
  }

  getAudioStream() {
    if (!this.audioEnabled || this.audioMuted || !this.audioRecordDest) return null;
    return this.audioRecordDest.stream;
  }

  setAudioMuted(muted) {
    this.audioMuted = Boolean(muted);
    if (this.audioWorkletNode) {
      this.audioWorkletNode.port.postMessage({ type: 'mute', muted: this.audioMuted });
    }
    if (!this.audioMuted) {
      this.ensureAudioContext(true);
    }
  }

  _initAudioDecoder(opusHeadBytes) {
    if (!this.audioEnabled || typeof AudioDecoder !== 'function') return;
    if (opusHeadBytes && opusHeadBytes.length >= 19) {
      this.lastOpusConfig = new Uint8Array(opusHeadBytes);
    }
    if (this.audioDecoder) {
      try { this.audioDecoder.close(); } catch {}
      this.audioDecoder = null;
    }

    this.audioDecoder = new AudioDecoder({
      output: (audioData) => {
        if (!this.audioReady || this.audioMuted || !this.audioWorkletNode) {
          audioData.close();
          return;
        }
        try {
          const frames = audioData.numberOfFrames;
          const channels = audioData.numberOfChannels;
          const fmt = audioData.format || '';
          const left = new Float32Array(frames);
          const right = new Float32Array(frames);

          if (fmt.endsWith('-planar')) {
            audioData.copyTo(left, { planeIndex: 0, format: 'f32-planar' });
            if (channels > 1) audioData.copyTo(right, { planeIndex: 1, format: 'f32-planar' });
            else right.set(left);
          } else {
            const interleaved = new Float32Array(frames * channels);
            audioData.copyTo(interleaved, { planeIndex: 0, format: 'f32' });
            for (let i = 0; i < frames; i++) {
              left[i] = interleaved[i * channels];
              right[i] = channels > 1 ? interleaved[i * channels + 1] : left[i];
            }
          }
          this.audioWorkletNode.port.postMessage({ type: 'pcm', left, right }, [left.buffer, right.buffer]);
        } catch {} finally {
          audioData.close();
        }
      },
      error: (err) => {
        console.warn('[AudioDecoder error — auto recovering]', err);
        this.audioDecoder = null;
      },
    });

    const config = { codec: 'opus', sampleRate: 48000, numberOfChannels: 2 };
    const desc = opusHeadBytes && opusHeadBytes.length >= 19 ? opusHeadBytes : this.lastOpusConfig;
    if (desc && desc.length >= 19) {
      config.description = desc;
    }
    this.audioDecoder.configure(config);
  }

  handleAudioPacket(flags, pts, payload) {
    if (!this.audioEnabled || !payload || payload.byteLength === 0) return;
    const isConfig = (flags & 1) !== 0;

    if (isConfig) {
      this._initAudioDecoder(payload);
      return;
    }
    if (!this.audioDecoder || this.audioDecoder.state === 'closed') {
      this._initAudioDecoder(this.lastOpusConfig || null);
    }
    if (!this.audioDecoder || this.audioDecoder.state !== 'configured' || this.audioMuted) return;

    if (!this.audioReady || !this.audioCtx) {
      this.ensureAudioContext(true).catch(() => {});
    } else if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }

    try {
      this.audioDecoder.decode(
        new EncodedAudioChunk({ type: 'key', timestamp: pts, data: payload })
      );
    } catch {
      // Self-heal on malformed transition packet between apps/videos
      this._initAudioDecoder(this.lastOpusConfig || null);
    }
  }

  setRenderWindow(win = window) {
    const next = win && !win.closed && typeof win.requestAnimationFrame === 'function' ? win : window;
    if (this.renderWindow === next && this.rafId) return;
    this.renderWindow = next;
    if (this.rafId) {
      this._startRenderLoop();
    }
  }

  repaintFromCanvas(sourceCanvas) {
    if (!sourceCanvas || !this.canvas || !this.ctx) return;
    if (!sourceCanvas.width || !sourceCanvas.height) return;
    try {
      if (this.canvas.width !== sourceCanvas.width || this.canvas.height !== sourceCanvas.height) {
        this.canvas.width = sourceCanvas.width;
        this.canvas.height = sourceCanvas.height;
      }
      this.ctx.drawImage(sourceCanvas, 0, 0);
    } catch {}
  }

  _stopRenderLoop() {
    if (this.rafId) {
      try { (this._rafWin || window).cancelAnimationFrame(this.rafId); } catch {}
      this.rafId = null;
      this._rafWin = null;
    }
  }

  _startRenderLoop() {
    this._stopRenderLoop();
    const tick = () => {
      if (this.frameQueue.length > 0) {
        const frame = this.frameQueue.shift();
        if (this.canvas.width !== frame.displayWidth || this.canvas.height !== frame.displayHeight) {
          this.canvas.width = frame.displayWidth;
          this.canvas.height = frame.displayHeight;
          this.width = frame.displayWidth;
          this.height = frame.displayHeight;
          this.cb.onResize?.(this.width, this.height);
        }
        this.ctx.drawImage(frame, 0, 0);
        frame.close();
        this.renderedFramesSec += 1;
        this.lastFrameTime = performance.now();
      }
      const host = this.renderWindow && !this.renderWindow.closed ? this.renderWindow : window;
      this._rafWin = host;
      this.rafId = host.requestAnimationFrame(tick);
    };
    const host = this.renderWindow && !this.renderWindow.closed ? this.renderWindow : window;
    this._rafWin = host;
    this.rafId = host.requestAnimationFrame(tick);
  }

  sendBinary(arrayBuffer) {
    if (this.transportMode === 'webusb' && this.webUsbDriver) {
      return this.webUsbDriver.sendBinary(arrayBuffer);
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(arrayBuffer);
      return true;
    }
    return false;
  }

  sendJson(obj) {
    if (this.transportMode === 'webusb' && this.webUsbDriver) {
      return this.webUsbDriver.sendJson(obj);
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  disconnect() {
    this._stopRenderLoop();
    if (!this.renderWindow || this.renderWindow.closed) {
      this.renderWindow = window;
    }
    if (this.fpsTimer) {
      clearInterval(this.fpsTimer);
      this.fpsTimer = null;
    }
    this._clearFrameQueue();
    if (this.videoDecoder) {
      try { this.videoDecoder.close(); } catch {}
      this.videoDecoder = null;
    }
    if (this.audioDecoder) {
      try { this.audioDecoder.close(); } catch {}
      this.audioDecoder = null;
    }
    if (this.audioWorkletNode) {
      try { this.audioWorkletNode.port.postMessage({ type: 'clear' }); } catch {}
    }
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try { old.close(); } catch {}
    }
    this.webUsbDriver = null;
    this.transportMode = null;
    this.lastConfigBytes = null;
    this.awaitingKeyFrame = true;
    this.smoothedLatencyMs = 0;
    this.lastFrameTime = 0;
  }
}
