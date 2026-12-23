import { Adb, AdbDaemonTransport } from '@yume-chan/adb';
import { AdbDaemonWebUsbDeviceManager } from '@yume-chan/adb-daemon-webusb';
import AdbWebCredentialStore from '@yume-chan/adb-credential-web';
import { ReadableStream } from '@yume-chan/stream-extra';

const SCRCPY_VERSION = '5.0.1';
const REMOTE_SERVER_PATH = '/data/local/tmp/scrcpy-server';
const REMOTE_APPMETA_PATH = '/data/local/tmp/appmeta.dex';

/**
 * Browser-native Uint8Array accumulator for parsing exact scrcpy v5.0.1 binary packets.
 */
class ByteQueue {
  constructor() {
    this.chunks = [];
    this.length = 0;
  }

  push(chunk) {
    if (!chunk || chunk.byteLength === 0) return;
    this.chunks.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
    this.length += chunk.byteLength;
  }

  consume(n) {
    if (this.length < n) return null;
    if (this.chunks.length === 1) {
      const first = this.chunks[0];
      if (first.byteLength === n) {
        this.chunks.length = 0;
        this.length = 0;
        return first;
      }
      const out = first.subarray(0, n);
      this.chunks[0] = first.subarray(n);
      this.length -= n;
      return out;
    }
    const out = new Uint8Array(n);
    let offset = 0;
    while (offset < n) {
      const head = this.chunks[0];
      const need = n - offset;
      if (head.byteLength <= need) {
        out.set(head, offset);
        offset += head.byteLength;
        this.chunks.shift();
      } else {
        out.set(head.subarray(0, need), offset);
        this.chunks[0] = head.subarray(need);
        offset += need;
      }
    }
    this.length -= n;
    return out;
  }
}

function readU32(bytes, offset = 0) {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0, false);
}

function readI32(bytes, offset = 0) {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getInt32(0, false);
}

function readU64(bytes, offset = 0) {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 8).getBigUint64(0, false);
}

function codecIdToName(id) {
  switch (id) {
    case 0x68323634: return 'h264';
    case 0x68323635: return 'h265';
    case 0x00617631: return 'av1';
    case 0x6f707573: return 'opus';
    default: return `0x${id.toString(16)}`;
  }
}

class BrowserVideoParser {
  constructor(cb) {
    this.cb = cb;
    this.q = new ByteQueue();
    this.state = 'DEVICE_META';
    this.pending = null;
  }

  feed(chunk) {
    this.q.push(chunk);
    while (true) {
      if (this.state === 'DEVICE_META') {
        const b = this.q.consume(64);
        if (!b) return;
        const nul = b.indexOf(0);
        const name = new TextDecoder().decode(nul === -1 ? b : b.subarray(0, nul));
        this.cb.onDeviceMeta?.(name);
        this.state = 'CODEC';
        continue;
      }
      if (this.state === 'CODEC') {
        const b = this.q.consume(4);
        if (!b) return;
        const id = readU32(b, 0);
        if (id === 0 || id === 1) {
          this.cb.onError?.('Luồng video trên điện thoại bị tắt hoặc lỗi encoder.');
          return;
        }
        this.cb.onCodec?.(codecIdToName(id));
        this.state = 'HDR';
        continue;
      }
      if (this.state === 'HDR') {
        const hdr = this.q.consume(12);
        if (!hdr) return;
        const b0 = hdr[0];
        if ((b0 & 0x80) !== 0) {
          const width = readI32(hdr, 4);
          const height = readI32(hdr, 8);
          this.cb.onSessionMeta?.({ width, height });
          continue;
        }
        const isConfig = (b0 & 0x40) !== 0;
        const isKeyFrame = (b0 & 0x20) !== 0;
        const pts = Number(readU64(hdr, 0) & 0x1fffffffffffffffn);
        const size = readU32(hdr, 8);
        this.pending = { isConfig, isKeyFrame, pts, size };
        this.state = 'DATA';
        continue;
      }
      if (this.state === 'DATA') {
        const { isConfig, isKeyFrame, pts, size } = this.pending;
        const payload = this.q.consume(size);
        if (!payload) return;
        this.pending = null;
        this.state = 'HDR';
        this.cb.onPacket?.({ isConfig, isKeyFrame, pts, payload });
      }
    }
  }
}

class BrowserAudioParser {
  constructor(cb) {
    this.cb = cb;
    this.q = new ByteQueue();
    this.state = 'CODEC';
    this.pending = null;
  }

  feed(chunk) {
    this.q.push(chunk);
    while (true) {
      if (this.state === 'CODEC') {
        const b = this.q.consume(4);
        if (!b) return;
        const id = readU32(b, 0);
        if (id === 0 || id === 1) {
          this.state = 'DISABLED';
          this.cb.onDisabled?.();
          return;
        }
        this.cb.onCodec?.(codecIdToName(id));
        this.state = 'HDR';
        continue;
      }
      if (this.state === 'DISABLED') return;
      if (this.state === 'HDR') {
        const hdr = this.q.consume(12);
        if (!hdr) return;
        const isConfig = (hdr[0] & 0x40) !== 0;
        const pts = Number(readU64(hdr, 0) & 0x1fffffffffffffffn);
        const size = readU32(hdr, 8);
        this.pending = { isConfig, pts, size };
        this.state = 'DATA';
        continue;
      }
      if (this.state === 'DATA') {
        const { isConfig, pts, size } = this.pending;
        const payload = this.q.consume(size);
        if (!payload) return;
        this.pending = null;
        this.state = 'HDR';
        this.cb.onPacket?.({ isConfig, pts, payload });
      }
    }
  }
}

class BrowserDeviceMsgParser {
  constructor(cb) {
    this.cb = cb;
    this.q = new ByteQueue();
    this.state = 'TYPE';
    this.len = 0;
  }

  feed(chunk) {
    this.q.push(chunk);
    while (true) {
      if (this.state === 'TYPE') {
        const b = this.q.consume(1);
        if (!b) return;
        if (b[0] === 0) this.state = 'CLIP_LEN';
        else if (b[0] === 1) this.state = 'ACK_SEQ';
        else if (b[0] === 2) this.state = 'UHID_HDR';
        else return;
        continue;
      }
      if (this.state === 'CLIP_LEN') {
        const b = this.q.consume(4);
        if (!b) return;
        this.len = readU32(b, 0);
        this.state = 'CLIP_DATA';
        continue;
      }
      if (this.state === 'CLIP_DATA') {
        const b = this.q.consume(this.len);
        if (!b) return;
        this.state = 'TYPE';
        this.cb.onClipboard?.(new TextDecoder().decode(b));
        continue;
      }
      if (this.state === 'ACK_SEQ') {
        const b = this.q.consume(8);
        if (!b) return;
        this.state = 'TYPE';
        continue;
      }
      if (this.state === 'UHID_HDR') {
        const b = this.q.consume(4);
        if (!b) return;
        const dv = new DataView(b.buffer, b.byteOffset, 4);
        this.len = dv.getUint16(2, false);
        this.state = 'UHID_DATA';
        continue;
      }
      if (this.state === 'UHID_DATA') {
        const b = this.q.consume(this.len);
        if (!b) return;
        this.state = 'TYPE';
      }
    }
  }
}

// Control message helpers for WebUSB direct path
function makeSetClipboard(text, paste = false, seq = 1n) {
  const encoded = new TextEncoder().encode(String(text || ''));
  const out = new Uint8Array(14 + encoded.length);
  const v = new DataView(out.buffer);
  v.setUint8(0, 9);
  v.setBigInt64(1, seq, false);
  v.setUint8(9, paste ? 1 : 0);
  v.setUint32(10, encoded.length, false);
  out.set(encoded, 14);
  return out;
}

function makeKeycode(action, keycode, metaState = 0) {
  const out = new Uint8Array(14);
  const v = new DataView(out.buffer);
  v.setUint8(0, 0);
  v.setUint8(1, action & 0xff);
  v.setInt32(2, keycode | 0, false);
  v.setInt32(6, 0, false);
  v.setInt32(10, metaState | 0, false);
  return out;
}

function makeStartApp(pkg) {
  const encoded = new TextEncoder().encode(String(pkg || '')).subarray(0, 255);
  const out = new Uint8Array(2 + encoded.length);
  out[0] = 16;
  out[1] = encoded.length;
  out.set(encoded, 2);
  return out;
}

function makeResizeDisplay(width, height) {
  const w = Math.max(320, Math.min(4096, Math.round(Number(width || 0) / 8) * 8));
  const h = Math.max(240, Math.min(4096, Math.round(Number(height || 0) / 8) * 8));
  const out = new Uint8Array(5);
  const v = new DataView(out.buffer);
  v.setUint8(0, 21);
  v.setUint16(1, w, false);
  v.setUint16(3, h, false);
  return out;
}

const KEY_MAP = {
  HOME: 3, BACK: 4, VOLUME_UP: 24, VOLUME_DOWN: 25, POWER: 26,
  TAB: 61, SPACE: 62, ENTER: 66, BACKSPACE: 67, DEL: 67, ESCAPE: 111,
  DELETE: 112, APP_SWITCH: 187, RECENTS: 187, SLEEP: 223, WAKEUP: 224,
  DPAD_UP: 19, DPAD_DOWN: 20, DPAD_LEFT: 21, DPAD_RIGHT: 22,
};

function resolveKey(k) {
  if (typeof k === 'number') return k;
  const s = String(k || '').trim().toUpperCase().replace(/^KEYCODE_/, '');
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  return KEY_MAP[s] ?? 0;
}

let cachedServerBinary = null;
let cachedAppMetaBinary = null;

async function fetchScrcpyServerBinary() {
  if (cachedServerBinary) return cachedServerBinary;
  const res = await fetch('./scrcpy-server');
  if (!res.ok) {
    throw new Error(`Không tải được ./scrcpy-server (HTTP ${res.status})`);
  }
  cachedServerBinary = new Uint8Array(await res.arrayBuffer());
  return cachedServerBinary;
}

async function fetchAppMetaDexBinary() {
  if (cachedAppMetaBinary) return cachedAppMetaBinary;
  const res = await fetch('./bin/appmeta.dex');
  if (!res.ok) {
    throw new Error(`Không tải được ./bin/appmeta.dex (HTTP ${res.status})`);
  }
  cachedAppMetaBinary = new Uint8Array(await res.arrayBuffer());
  return cachedAppMetaBinary;
}

export class WebUsbScrcpyDriver {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.credentialStore = new AdbWebCredentialStore('LinhBridge');
    this.usbDevice = null;
    this.adb = null;
    this.serverProcess = null;
    this.scidHex = null;
    this.videoSocket = null;
    this.audioSocket = null;
    this.controlSocket = null;
    this.controlWriter = null;
    this.controlQueue = Promise.resolve();

    this.deviceName = '';
    this.serial = '';
    this.width = 0;
    this.height = 0;
    this.displayPowerOn = true;
    this.clipboardSeq = 1n;
    this.bytesSec = 0;
    this.statsTimer = null;
    this.stopped = false;
    this.appStreams = new Set();
  }

  static isSupported() {
    return Boolean(typeof navigator !== 'undefined' && navigator.usb && AdbDaemonWebUsbDeviceManager.BROWSER);
  }

  async connect(options = {}, reuseDevice = null) {
    if (!WebUsbScrcpyDriver.isSupported()) {
      throw new Error('Trình duyệt không hỗ trợ WebUSB. Hãy mở bằng Chrome / Edge trên máy tính hoặc Chromebook.');
    }

    const manager = AdbDaemonWebUsbDeviceManager.BROWSER;
    this.stopped = false;

    this.cb.onStatus?.('connecting', 'Chọn Samsung S26 trong hộp thoại USB của Chrome...');
    const device = reuseDevice || (await manager.requestDevice());
    if (!device) {
      throw new Error('Bạn đã hủy chọn thiết bị USB.');
    }
    this.usbDevice = device;
    this.serial = device.serial || 'webusb';

    this.cb.onStatus?.('connecting', 'Đang xác thực ADB — hãy bấm "Cho phép (Allow)" trên điện thoại nếu thấy hộp thoại!');

    let connection;
    try {
      connection = await device.connect();
    } catch (err) {
      if (err?.name === 'DeviceBusyError' || /busy|claim/i.test(String(err?.message))) {
        throw new Error(
          'Cổng USB đang bị chương trình khác chiếm (ví dụ adb trên Linux Crostini). Hãy rút cắm lại cáp hoặc tắt kết nối USB với Linux rồi thử lại.'
        );
      }
      throw err;
    }

    const transport = await AdbDaemonTransport.authenticate({
      serial: device.serial,
      connection,
      credentialStore: this.credentialStore,
    });
    this.adb = new Adb(transport);

    this.adb.disconnected.then(() => {
      if (!this.stopped) {
        this.cb.onStatus?.('disconnected', 'Thiết bị USB đã ngắt kết nối.');
        this.disconnect();
      }
    });

    await this.startStream(options);
    return { serial: this.serial, name: device.name || this.deviceName || 'Android USB' };
  }

  async startStream(options = {}) {
    if (!this.adb) throw new Error('Chưa kết nối ADB qua WebUSB.');
    await this.stopStreamOnly();
    this.stopped = false;

    const parsedMaxSize = Number(options.maxSize);
    const opts = {
      maxSize: options.maxSize !== undefined && options.maxSize !== null && !Number.isNaN(parsedMaxSize) ? parsedMaxSize : 1080,
      bitRate: Number(options.bitRate) || 8_000_000,
      maxFps: Number(options.maxFps) || 60,
      audio: options.audio !== false,
      audioDup: Boolean(options.audioDup),
      stayAwake: Boolean(options.stayAwake),
      turnScreenOff: Boolean(options.turnScreenOff),
      videoCodec: options.videoCodec || 'h264',
      newDisplay: typeof options.newDisplay === 'string' && /^\d{3,4}x\d{3,4}(\/\d{2,3})?$/.test(options.newDisplay.trim())
        ? options.newDisplay.trim()
        : '',
      vdSystemDecorations: options.vdSystemDecorations !== undefined ? Boolean(options.vdSystemDecorations) : true,
      vdDestroyContent: Boolean(options.vdDestroyContent),
    };

    // 1. Push scrcpy-server v5.0.1 if missing or size differs
    this.cb.onStatus?.('connecting', 'Đang nạp scrcpy-server v5.0.1 lên điện thoại qua USB...');
    const serverBytes = await fetchScrcpyServerBinary();
    const remoteSizeStr = await this.adb.subprocess.noneProtocol
      .spawnWaitText(`stat -c %s ${REMOTE_SERVER_PATH} 2>/dev/null || echo 0`)
      .catch(() => '0');

    if (parseInt(remoteSizeStr.trim(), 10) !== serverBytes.byteLength) {
      const sync = await this.adb.sync();
      try {
        const chunkSize = 64 * 1024;
        const stream = new ReadableStream({
          start(controller) {
            for (let off = 0; off < serverBytes.byteLength; off += chunkSize) {
              controller.enqueue(serverBytes.subarray(off, Math.min(off + chunkSize, serverBytes.byteLength)));
            }
            controller.close();
          },
        });
        await sync.write({ filename: REMOTE_SERVER_PATH, file: stream, permission: 0o644 });
      } finally {
        await sync.dispose();
      }
    }

    // 2. Launch scrcpy-server v5.0.1
    this.cb.onStatus?.('connecting', 'Đang khởi chạy bộ mã hóa H.264 phần cứng trên điện thoại...');
    const scidInt = (Math.floor(Math.random() * 0x7ffffffe) + 1) >>> 0;
    const scidHex = scidInt.toString(16).padStart(8, '0');
    this.scidHex = scidHex;
    const socketAddr = `localabstract:scrcpy_${scidHex}`;

    const cmd = [
      `CLASSPATH=${REMOTE_SERVER_PATH}`,
      'app_process / com.genymobile.scrcpy.Server',
      SCRCPY_VERSION,
      `scid=${scidHex}`,
      'log_level=info',
      'tunnel_forward=true',
      'video=true',
      `audio=${opts.audio ? 'true' : 'false'}`,
      ...(opts.audio ? ['audio_source=playback', ...(opts.audioDup ? ['audio_dup=true'] : [])] : []),
      'control=true',
      `video_codec=${opts.videoCodec}`,
      'audio_codec=opus',
      'audio_bit_rate=256000',
      `max_size=${opts.newDisplay ? 0 : opts.maxSize}`,
      `video_bit_rate=${opts.bitRate}`,
      `max_fps=${opts.maxFps}`,
      'video_codec_options=i-frame-interval=2',
      `stay_awake=${opts.stayAwake ? 'true' : 'false'}`,
      'keep_active=true',
      'power_on=true',
      'clipboard_autosync=true',
      'send_dummy_byte=true',
      'send_device_meta=true',
      'send_stream_meta=true',
      'send_frame_meta=true',
      'cleanup=true',
      ...(opts.newDisplay
        ? [
            `new_display=${opts.newDisplay}`,
            'flex_display=true',
            `vd_destroy_content=${opts.vdDestroyContent ? 'true' : 'false'}`,
            `vd_system_decorations=${opts.vdSystemDecorations ? 'true' : 'false'}`,
          ]
        : []),
    ].join(' ');

    this.serverProcess = await this.adb.subprocess.noneProtocol.spawn(cmd);
    // Drain stdout/stderr in background so process never blocks
    this._drainProcessOutput(this.serverProcess);

    // 3. Connect Video socket (retry until dummy byte received)
    const { socket: videoSock, reader: videoReader, remainder } = await this._connectVideoWithRetry(socketAddr);
    this.videoSocket = videoSock;

    // 4. Connect Audio socket (if enabled)
    if (opts.audio) {
      this.audioSocket = await this.adb.createSocket(socketAddr);
    }

    // 5. Connect Control socket
    this.controlSocket = await this.adb.createSocket(socketAddr);
    this.controlWriter = this.controlSocket.writable.getWriter();

    this.displayPowerOn = !opts.turnScreenOff;
    this.cb.onStatus?.('connected', 'Đã kết nối trực tiếp qua WebUSB!');

    // 6. Start reading video, audio, and device messages
    this._pumpVideo(videoReader, remainder);
    if (this.audioSocket) this._pumpAudio(this.audioSocket);
    this._pumpControl(this.controlSocket);

    if (opts.turnScreenOff) {
      setTimeout(() => {
        if (!this.stopped) this.sendJson({ type: 'display_power', on: false });
      }, 350);
    }

    this.statsTimer = setInterval(() => {
      const mbps = Number(((this.bytesSec * 8) / 1_000_000).toFixed(2));
      this.bytesSec = 0;
      this.cb.onServerStats?.({
        mbps,
        width: this.width,
        height: this.height,
        displayPowerOn: this.displayPowerOn,
      });
    }, 1000);
  }

  async _drainProcessOutput(proc) {
    try {
      const reader = proc.output.getReader();
      while (true) {
        const { done } = await reader.read();
        if (done) break;
      }
    } catch {}
  }

  async _connectVideoWithRetry(socketAddr, maxAttempts = 50) {
    let lastErr = null;
    for (let i = 0; i < maxAttempts; i++) {
      if (this.stopped) throw new Error('Đã hủy kết nối.');
      let sock = null;
      try {
        sock = await this.adb.createSocket(socketAddr);
        const reader = sock.readable.getReader();
        const { value, done } = await reader.read();
        if (!done && value && value.byteLength > 0) {
          const remainder = value.byteLength > 1 ? value.subarray(1) : null;
          return { socket: sock, reader, remainder };
        }
        try { reader.releaseLock(); } catch {}
        try { await sock.close(); } catch {}
      } catch (err) {
        lastErr = err;
        if (sock) try { await sock.close(); } catch {}
      }
      await new Promise((r) => setTimeout(r, 85));
    }
    throw lastErr || new Error('Không kết nối được tới scrcpy-server qua WebUSB.');
  }

  async _pumpVideo(reader, remainder) {
    const parser = new BrowserVideoParser({
      onDeviceMeta: (name) => {
        this.deviceName = name;
        this.cb.onMeta?.({
          deviceName: name,
          width: this.width,
          height: this.height,
          displayPowerOn: this.displayPowerOn,
        });
      },
      onSessionMeta: ({ width, height }) => {
        this.width = width;
        this.height = height;
        this.cb.onMeta?.({
          deviceName: this.deviceName,
          width,
          height,
          displayPowerOn: this.displayPowerOn,
        });
      },
      onPacket: ({ isConfig, isKeyFrame, pts, payload }) => {
        this.bytesSec += payload.byteLength;
        const flags = (isConfig ? 1 : 0) | (isKeyFrame ? 2 : 0);
        this.cb.onVideoPacket?.(flags, pts, payload);
      },
      onError: (msg) => this.cb.onError?.(msg),
    });

    if (remainder) parser.feed(remainder);

    try {
      while (!this.stopped) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) parser.feed(value);
      }
    } catch {}
    try { reader.releaseLock(); } catch {}
  }

  async _pumpAudio(socket) {
    const reader = socket.readable.getReader();
    const parser = new BrowserAudioParser({
      onDisabled: () => this.cb.onAudioMeta?.({ codec: null, disabled: true }),
      onPacket: ({ isConfig, pts, payload }) => {
        this.cb.onAudioPacket?.(isConfig ? 1 : 0, pts, payload);
      },
    });
    try {
      while (!this.stopped) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) parser.feed(value);
      }
    } catch {}
    try { reader.releaseLock(); } catch {}
  }

  async _pumpControl(socket) {
    const reader = socket.readable.getReader();
    const parser = new BrowserDeviceMsgParser({
      onClipboard: (text) => this.cb.onClipboard?.(text),
    });
    try {
      while (!this.stopped) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) parser.feed(value);
      }
    } catch {}
    try { reader.releaseLock(); } catch {}
  }

  sendBinary(buffer) {
    if (!this.controlWriter || this.stopped) return false;
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    this.controlQueue = this.controlQueue
      .then(() => this.controlWriter?.write(bytes))
      .catch(() => {});
    return true;
  }

  sendJson(msg) {
    switch (msg.type) {
      case 'key': {
        const kc = resolveKey(msg.keycode);
        if (!kc) return false;
        this.sendBinary(makeKeycode(0, kc, msg.metaState || 0));
        return this.sendBinary(makeKeycode(1, kc, msg.metaState || 0));
      }
      case 'clipboard': {
        const seq = this.clipboardSeq++;
        return this.sendBinary(makeSetClipboard(msg.text || '', Boolean(msg.paste), seq));
      }
      case 'display_power': {
        this.displayPowerOn = Boolean(msg.on);
        this.cb.onDisplayPower?.(this.displayPowerOn);
        if (!this.displayPowerOn) {
          const ok = this.sendBinary(new Uint8Array([10, 1]));
          setTimeout(() => {
            if (!this.stopped && !this.displayPowerOn) {
              this.sendBinary(new Uint8Array([10, 0]));
            }
          }, 80);
          return ok;
        }
        return this.sendBinary(new Uint8Array([10, 1]));
      }
      case 'rotate':
        return this.sendBinary(new Uint8Array([11]));
      case 'expand_notifications':
        return this.sendBinary(new Uint8Array([5]));
      case 'expand_settings':
        return this.sendBinary(new Uint8Array([6]));
      case 'collapse_panels':
        return this.sendBinary(new Uint8Array([7]));
      case 'back_or_screen_on':
        this.sendBinary(new Uint8Array([4, 0]));
        return this.sendBinary(new Uint8Array([4, 1]));
      case 'reset_video':
        return this.sendBinary(new Uint8Array([17]));
      case 'start_app':
        return this.sendBinary(makeStartApp(msg.package));
      case 'resize_display':
        return msg.width && msg.height ? this.sendBinary(makeResizeDisplay(msg.width, msg.height)) : false;
      default:
        return false;
    }
  }

  async runShell(command) {
    if (!this.adb) throw new Error('Chưa kết nối WebUSB.');
    const t0 = performance.now();
    const stdout = await this.adb.subprocess.noneProtocol.spawnWaitText(command);
    return { ok: true, stdout, stderr: '', durationMs: Math.round(performance.now() - t0) };
  }

  _parseScrcpyListApps(output) {
  const lines = String(output || '').split('\n');
  const seen = new Set();
  const apps = [];
  let pendingLabel = null;
  let pendingSystem = false;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\r$/, '');
    if (pendingLabel !== null) {
      const wrapMatch = line.match(/^\s{4,}([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)\s*$/);
      if (wrapMatch) {
        const pkg = wrapMatch[1];
        if (!seen.has(pkg)) {
          seen.add(pkg);
          apps.push({ package: pkg, label: pendingLabel, system: pendingSystem });
        }
        pendingLabel = null;
        continue;
      }
      pendingLabel = null;
    }

    const entryMatch = line.match(/^\s*([*-])\s+(.+)$/);
    if (!entryMatch) continue;
    const isSystem = entryMatch[1] === '*';
    const rest = entryMatch[2].trim();
    const singleMatch = rest.match(/^(.*?)\s+([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)$/);
    if (singleMatch && singleMatch[1].trim()) {
      const label = singleMatch[1].trim();
      const pkg = singleMatch[2].trim();
      if (!seen.has(pkg)) {
        seen.add(pkg);
        apps.push({ package: pkg, label, system: isSystem });
      }
    } else if (rest) {
      pendingLabel = rest;
      pendingSystem = isSystem;
    }
  }
  apps.sort((a, b) => a.label.localeCompare(b.label));
  return apps;
}

  async ensureServerBinaryPushed() {
    const serverBytes = await fetchScrcpyServerBinary();
    const remoteSizeStr = await this.adb.subprocess.noneProtocol
      .spawnWaitText(`stat -c %s ${REMOTE_SERVER_PATH} 2>/dev/null || echo 0`)
      .catch(() => '0');

    if (parseInt(remoteSizeStr.trim(), 10) !== serverBytes.byteLength) {
      const sync = await this.adb.sync();
      try {
        const chunkSize = 64 * 1024;
        const stream = new ReadableStream({
          start(controller) {
            for (let off = 0; off < serverBytes.byteLength; off += chunkSize) {
              controller.enqueue(serverBytes.subarray(off, Math.min(off + chunkSize, serverBytes.byteLength)));
            }
            controller.close();
          },
        });
        await sync.write({ filename: REMOTE_SERVER_PATH, file: stream, permission: 0o644 });
      } finally {
        await sync.dispose();
      }
    }
  }

  _parseAppMetaList(output) {
    const seen = new Set();
    const apps = [];
    for (const line of String(output || '').split('\n')) {
      if (!line.startsWith('APP\t')) continue;
      const parts = line.split('\t');
      const pkg = String(parts[1] || '').trim();
      const label = String(parts[2] || '').trim() || pkg;
      const system = String(parts[3] || '').trim() === '1';
      if (!pkg || !pkg.includes('.') || seen.has(pkg)) continue;
      seen.add(pkg);
      apps.push({ package: pkg, label, system });
    }
    return apps;
  }

  async listApps() {
    let baseApps = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await this.ensureServerBinaryPushed();
        const { stdout } = await this.runShell(
          `CLASSPATH=${REMOTE_SERVER_PATH} app_process / com.genymobile.scrcpy.Server ${SCRCPY_VERSION} list_apps=true cleanup=false`
        );
        const parsed = this._parseScrcpyListApps(stdout);
        if (parsed.length > 0) {
          baseApps = parsed;
          break;
        }
      } catch {}
    }

    try {
      await this.ensureAppMetaOnDevice();
      const { stdout } = await this.runShell(`CLASSPATH=${REMOTE_APPMETA_PATH} app_process / AppMeta --list`);
      const extraApps = this._parseAppMetaList(stdout);
      if (extraApps.length > 0) {
        const byPkg = new Map(baseApps.map((a) => [a.package, a]));
        for (const a of extraApps) {
          if (!byPkg.has(a.package)) {
            byPkg.set(a.package, a);
          }
        }
        const merged = Array.from(byPkg.values());
        merged.sort((a, b) => a.label.localeCompare(b.label, 'vi', { sensitivity: 'base' }));
        return merged;
      }
    } catch {}

    if (baseApps.length > 0) return baseApps;

    const cmd = 'OUT=$(cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER 2>/dev/null | grep "/" | sed "s/^[[:space:]]*//;s/\\/.*//" | sort -u); if [ -n "$OUT" ]; then echo "$OUT"; else pm list packages -3 | sed "s/^package://"; fi';
    const { stdout } = await this.runShell(cmd);
    const seen = new Set();
    const apps = [];
    for (const line of stdout.split('\n')) {
      const pkg = line.trim().replace(/^package:/, '');
      if (!pkg || !pkg.includes('.') || seen.has(pkg)) continue;
      seen.add(pkg);
      apps.push({ package: pkg, label: pkg });
    }
    apps.sort((a, b) => a.label.localeCompare(b.label));
    return apps;
  }

  async ensureAppMetaOnDevice() {
    if (!this.adb) throw new Error('Chưa kết nối WebUSB.');
    const dexBytes = await fetchAppMetaDexBinary();
    const remoteSizeStr = await this.adb.subprocess.noneProtocol
      .spawnWaitText(`stat -c %s ${REMOTE_APPMETA_PATH} 2>/dev/null || echo 0`)
      .catch(() => '0');

    if (parseInt(remoteSizeStr.trim(), 10) !== dexBytes.byteLength) {
      const sync = await this.adb.sync();
      try {
        const chunkSize = 64 * 1024;
        const stream = new ReadableStream({
          start(controller) {
            for (let off = 0; off < dexBytes.byteLength; off += chunkSize) {
              controller.enqueue(dexBytes.subarray(off, Math.min(off + chunkSize, dexBytes.byteLength)));
            }
            controller.close();
          },
        });
        await sync.write({ filename: REMOTE_APPMETA_PATH, file: stream, permission: 0o644 });
      } finally {
        await sync.dispose();
      }
    }
  }

  async extractAppIcons(packages = [], size = 128) {
    if (!this.adb) throw new Error('Chưa kết nối WebUSB.');
    const safePkgs = Array.from(new Set(packages))
      .filter((p) => typeof p === 'string' && /^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)+$/.test(p));
    const outMap = new Map();
    if (safePkgs.length === 0) return outMap;

    await this.ensureAppMetaOnDevice();
    const iconSize = Math.max(48, Math.min(256, Math.round(Number(size) || 128)));
    const outDir = '/data/local/tmp/lb_icons';

    const runBatch = async (batchPkgs) => {
      if (this.stopped || !this.adb || !batchPkgs || batchPkgs.length === 0) return;
      const cmd = `mkdir -p ${outDir} && CLASSPATH=${REMOTE_APPMETA_PATH} app_process / AppMeta ${outDir} ${iconSize} ${batchPkgs.join(' ')}`;
      let stdout = '';
      try {
        ({ stdout } = await this.runShell(cmd));
      } catch (err) {
        console.warn('[AppMeta shell chunk]', err?.message || err);
      }

      const okSet = new Set();
      const errSet = new Set();
      for (const line of String(stdout || '').split('\n')) {
        const trimmed = line.trim();
        const m = trimmed.match(/^OK\s+(\S+)\s+\d+/);
        if (m) {
          okSet.add(m[1]);
        } else {
          const errM = trimmed.match(/^ERR\s+(\S+)\b/);
          if (errM) {
            errSet.add(errM[1]);
            console.warn('[AppMeta]', trimmed);
          }
        }
      }

      if (okSet.size > 0) {
        let sync = null;
        try {
          sync = await this.adb.sync();
          for (const pkg of okSet) {
            if (this.stopped || !this.adb) break;
            let reader = null;
            try {
              const chunks = [];
              reader = sync.read(`${outDir}/${pkg}.png`).getReader();
              while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                if (value) chunks.push(value);
              }
              if (chunks.length > 0) {
                outMap.set(pkg, new Blob(chunks, { type: 'image/png' }));
              }
            } catch (err) {
              console.warn('[AppMeta sync.read]', pkg, err?.message || err);
            } finally {
              try { reader?.releaseLock(); } catch {}
            }
          }
        } catch (err) {
          console.warn('[AppMeta sync chunk]', err?.message || err);
        } finally {
          try { await sync?.dispose(); } catch {}
        }
      }

      if (batchPkgs.length > 1 && okSet.size + errSet.size < batchPkgs.length) {
        const remaining = batchPkgs.filter((p) => !okSet.has(p) && !errSet.has(p));
        if (remaining.length > 1) {
          const mid = Math.ceil(remaining.length / 2);
          await runBatch(remaining.slice(0, mid));
          await runBatch(remaining.slice(mid));
        }
      }
    };

    for (let i = 0; i < safePkgs.length; i += 20) {
      if (this.stopped || !this.adb) break;
      await runBatch(safePkgs.slice(i, i + 20));
    }
    return outMap;
  }

  async takeScreenshotBlob() {
    if (!this.adb) throw new Error('Chưa kết nối WebUSB.');
    const sock = await this.adb.createSocket('exec:screencap -p');
    const reader = sock.readable.getReader();
    const chunks = [];
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) chunks.push(value);
      }
    } finally {
      try { reader.releaseLock(); } catch {}
      try { await sock.close(); } catch {}
    }
    return new Blob(chunks, { type: 'image/png' });
  }

  async pushFile(name, bytes) {
    if (!this.adb) throw new Error('Chưa kết nối WebUSB.');
    const safeName = String(name || `file-${Date.now()}.bin`)
      .replace(/[\x00-\x1f/\\:*?"<>|$`();&']/g, '_')
      .trim() || `file-${Date.now()}.bin`;
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const isApk = safeName.toLowerCase().endsWith('.apk');
    const remotePath = isApk ? `/data/local/tmp/${safeName}` : `/sdcard/Download/${safeName}`;

    const sync = await this.adb.sync();
    try {
      const stream = new ReadableStream({
        start(controller) {
          const CHUNK = 65536;
          for (let off = 0; off < data.byteLength; off += CHUNK) {
            controller.enqueue(data.subarray(off, Math.min(off + CHUNK, data.byteLength)));
          }
          controller.close();
        },
      });
      await sync.write({ filename: remotePath, file: stream, permission: 0o644 });
    } finally {
      await sync.dispose();
    }

    const sq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
    if (isApk) {
      const res = await this.runShell(`pm install -r ${sq(remotePath)}; rm -f ${sq(remotePath)}`);
      if (!/Success/i.test(res.stdout || '')) {
        throw new Error(`Cài APK thất bại: ${(res.stdout || '').trim() || 'Lỗi không xác định'}`);
      }
      return { ok: true, name: safeName, remotePath, size: data.byteLength, installed: true };
    }

    // Trigger Android MediaStore scan so pasted/dropped photos appear immediately in Gallery / Zalo / Messenger
    this.runShell(`am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d ${sq(`file://${remotePath}`)}`).catch(() => {});
    return { ok: true, name: safeName, remotePath, size: data.byteLength, installed: false };
  }

  async listFiles(dirKey = 'camera') {
    if (!this.adb) throw new Error('Chưa kết nối WebUSB.');
    const dirs = {
      camera: '/sdcard/DCIM/Camera',
      screenshots: '/sdcard/DCIM/Screenshots',
      downloads: '/sdcard/Download',
    };
    const dir = dirs[String(dirKey).toLowerCase()] || dirs.camera;
    const cmd = `cd "${dir}" 2>/dev/null && ls -1t 2>/dev/null | head -n 45 | while IFS= read -r f; do [ -f "$f" ] && stat -c '%Y|%s|%n' "$f" 2>/dev/null; done`;
    const { stdout } = await this.runShell(cmd);
    const files = [];
    for (const line of (stdout || '').split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const b1 = trimmed.indexOf('|');
      const b2 = trimmed.indexOf('|', b1 + 1);
      if (b1 < 0 || b2 < 0) continue;
      const mtime = Number(trimmed.slice(0, b1)) || 0;
      const size = Number(trimmed.slice(b1 + 1, b2)) || 0;
      const name = trimmed.slice(b2 + 1);
      if (!name || name.startsWith('.')) continue;
      files.push({ name, path: `${dir}/${name}`, size, mtime });
    }
    return { ok: true, dir: dirKey, remoteDir: dir, files: files.slice(0, 40) };
  }

  async pullFileBlob(remotePath) {
    if (!this.adb) throw new Error('Chưa kết nối WebUSB.');
    if (!remotePath || !remotePath.startsWith('/sdcard/') || remotePath.includes('..')) {
      throw new Error('Đường dẫn file không hợp lệ.');
    }
    const sync = await this.adb.sync();
    const chunks = [];
    try {
      const reader = sync.read(remotePath).getReader();
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) chunks.push(value);
        }
      } finally {
        try { reader.releaseLock(); } catch {}
      }
    } finally {
      await sync.dispose();
    }
    return new Blob(chunks, { type: 'application/octet-stream' });
  }

  async enableTcpip(port = 5555) {
    if (!this.adb) throw new Error('Chưa kết nối WebUSB.');
    // Detect S26 Wi-Fi or Hotspot IPv4 BEFORE restarting adbd in tcpip mode
    let ip = '';
    try {
      const res = await this.runShell(
        'ip -4 addr show wlan0 2>/dev/null; ip -4 addr show swlan0 2>/dev/null; ip -4 route 2>/dev/null'
      );
      const out = res.stdout || '';
      const inetMatch = out.match(/inet\s+((?:192\.168|10\.|172\.(?:1[6-9]|2\d|3[01]))\.[0-9.]+)/);
      const srcMatch = out.match(/src\s+((?:192\.168|10\.|172\.(?:1[6-9]|2\d|3[01]))\.[0-9.]+)/);
      ip = (inetMatch && inetMatch[1]) || (srcMatch && srcMatch[1]) || '';
    } catch {}

    // Trigger ADB tcpip:<port> directly over WebUSB
    if (this.adb.tcpip?.setPort) {
      await this.adb.tcpip.setPort(port);
    } else {
      const sock = await this.adb.createSocket(`tcpip:${port}`);
      try {
        const reader = sock.readable.getReader();
        try {
          await reader.read();
        } finally {
          try { reader.releaseLock(); } catch {}
        }
      } catch {}
      try { await sock.close(); } catch {}
    }

    return {
      ok: true,
      ip,
      port,
      wifiAddress: ip ? `${ip}:${port}` : '',
    };
  }

  async createAppStream(options = {}, callbacks = {}) {
    if (!this.adb) throw new Error('Chưa kết nối ADB qua WebUSB.');
    const opts = {
      bitRate: Number(options.bitRate) || 4_000_000,
      maxFps: Number(options.maxFps) || 60,
      videoCodec: options.videoCodec || 'h264',
      newDisplay: typeof options.newDisplay === 'string' && /^\d{3,4}x\d{3,4}(\/\d{2,3})?$/.test(options.newDisplay.trim())
        ? options.newDisplay.trim()
        : '960x640/180',
      startApp: typeof options.startApp === 'string' ? options.startApp.trim() : '',
    };

    const serverBytes = await fetchScrcpyServerBinary();
    const remoteSizeStr = await this.adb.subprocess.noneProtocol
      .spawnWaitText(`stat -c %s ${REMOTE_SERVER_PATH} 2>/dev/null || echo 0`)
      .catch(() => '0');

    if (parseInt(remoteSizeStr.trim(), 10) !== serverBytes.byteLength) {
      const sync = await this.adb.sync();
      try {
        const chunkSize = 64 * 1024;
        const stream = new ReadableStream({
          start(controller) {
            for (let off = 0; off < serverBytes.byteLength; off += chunkSize) {
              controller.enqueue(serverBytes.subarray(off, Math.min(off + chunkSize, serverBytes.byteLength)));
            }
            controller.close();
          },
        });
        await sync.write({ filename: REMOTE_SERVER_PATH, file: stream, permission: 0o644 });
      } finally {
        await sync.dispose();
      }
    }

    const scidInt = (Math.floor(Math.random() * 0x7ffffffe) + 1) >>> 0;
    const scidHex = scidInt.toString(16).padStart(8, '0');
    const socketAddr = `localabstract:scrcpy_${scidHex}`;

    const cmd = [
      `CLASSPATH=${REMOTE_SERVER_PATH}`,
      'app_process / com.genymobile.scrcpy.Server',
      SCRCPY_VERSION,
      `scid=${scidHex}`,
      'log_level=info',
      'tunnel_forward=true',
      'video=true',
      'audio=false',
      'control=true',
      `video_codec=${opts.videoCodec}`,
      'max_size=0',
      `video_bit_rate=${opts.bitRate}`,
      `max_fps=${opts.maxFps}`,
      'video_codec_options=i-frame-interval=2',
      'stay_awake=false',
      'keep_active=true',
      'power_on=true',
      'clipboard_autosync=false',
      'send_dummy_byte=true',
      'send_device_meta=true',
      'send_stream_meta=true',
      'send_frame_meta=true',
      'cleanup=true',
      `new_display=${opts.newDisplay}`,
      'flex_display=true',
      'vd_destroy_content=true',
      'vd_system_decorations=false',
    ].join(' ');

    const proc = await this.adb.subprocess.noneProtocol.spawn(cmd);
    this._drainProcessOutput(proc);

    let localStopped = false;
    let videoSocket = null;
    let controlSocket = null;
    let controlWriter = null;
    let writeQueue = Promise.resolve();

    const handle = {
      sendBinary(buffer) {
        if (!controlWriter || localStopped) return false;
        const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
        writeQueue = writeQueue.then(() => controlWriter?.write(bytes)).catch(() => {});
        return true;
      },
      sendJson(msg) {
        if (msg.type === 'key') {
          const kc = resolveKey(msg.keycode);
          if (!kc) return false;
          handle.sendBinary(makeKeycode(0, kc, msg.metaState || 0));
          return handle.sendBinary(makeKeycode(1, kc, msg.metaState || 0));
        }
        if (msg.type === 'start_app' && msg.package) {
          return handle.sendBinary(makeStartApp(msg.package));
        }
        if (msg.type === 'clipboard') {
          return handle.sendBinary(makeSetClipboard(msg.text || '', Boolean(msg.paste), 1n));
        }
        if (msg.type === 'rotate') {
          return handle.sendBinary(new Uint8Array([11]));
        }
        if (msg.type === 'reset_video') {
          return handle.sendBinary(new Uint8Array([17]));
        }
        if (msg.type === 'resize_display' && msg.width && msg.height) {
          return handle.sendBinary(makeResizeDisplay(msg.width, msg.height));
        }
        return false;
      },
      stop: async () => {
        if (localStopped) return;
        localStopped = true;
        this.appStreams.delete(handle);
        try { controlWriter?.releaseLock(); } catch {}
        controlWriter = null;
        try { await videoSocket?.close(); } catch {}
        try { await controlSocket?.close(); } catch {}
        try { await proc?.kill(); } catch {}
      },
    };

    this.appStreams.add(handle);

    try {
      const conn = await this._connectVideoWithRetry(socketAddr, 50);
      videoSocket = conn.socket;
      controlSocket = await this.adb.createSocket(socketAddr);
      controlWriter = controlSocket.writable.getWriter();

      const parser = new BrowserVideoParser({
        onDeviceMeta: (name) => callbacks.onMeta?.({ deviceName: name }),
        onSessionMeta: ({ width, height }) => callbacks.onMeta?.({ width, height }),
        onPacket: ({ isConfig, isKeyFrame, pts, payload }) => {
          const flags = (isConfig ? 1 : 0) | (isKeyFrame ? 2 : 0);
          callbacks.onVideoPacket?.(flags, pts, payload);
        },
        onError: (msg) => callbacks.onError?.(msg),
      });

      if (conn.remainder) parser.feed(conn.remainder);
      (async () => {
        try {
          while (!localStopped && !this.stopped) {
            const { value, done } = await conn.reader.read();
            if (done) break;
            if (value) parser.feed(value);
          }
        } catch {}
        try { conn.reader.releaseLock(); } catch {}
      })();

      callbacks.onStatus?.('connected', opts.startApp || 'App Window');
      if (opts.startApp) {
        setTimeout(() => {
          if (!localStopped && !this.stopped) {
            handle.sendJson({ type: 'start_app', package: opts.startApp });
          }
        }, 180);
      }
      return handle;
    } catch (err) {
      await handle.stop();
      throw err;
    }
  }

  async stopStreamOnly() {
    if (this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    try { this.controlWriter?.releaseLock(); } catch {}
    this.controlWriter = null;
    try { await this.videoSocket?.close(); } catch {}
    try { await this.audioSocket?.close(); } catch {}
    try { await this.controlSocket?.close(); } catch {}
    this.videoSocket = null;
    this.audioSocket = null;
    this.controlSocket = null;
    try { await this.serverProcess?.kill(); } catch {}
    this.serverProcess = null;
    const prevScid = this.scidHex;
    this.scidHex = null;
    if (prevScid && this.adb) {
      try {
        await this.adb.subprocess.noneProtocol.spawnWaitText(
          `pkill -f 'com.genymobile.scrcpy.Serve[r].*scid=${prevScid}'; sleep 0.2; echo ok`
        );
      } catch {}
    }
  }

  async disconnect() {
    this.stopped = true;
    const streams = Array.from(this.appStreams);
    this.appStreams.clear();
    await Promise.all(streams.map((s) => s.stop().catch(() => {})));
    await this.stopStreamOnly();
    try { await this.adb?.close(); } catch {}
    this.adb = null;
    this.usbDevice = null;
  }
}
