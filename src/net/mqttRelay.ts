/**
 * Zero-Dependency Encrypted MQTT v3.1.1 over WSS Relay.
 * Connects to redundant public WSS MQTT brokers for instant (<200ms) lobby discovery
 * and seamless NAT/firewall fallback when direct WebRTC cannot punch through.
 */

export interface MqttBrokerSpec {
  url: string;
  username?: string;
  password?: string;
  subprotocol: string;
}

export const DEFAULT_MQTT_BROKERS: readonly MqttBrokerSpec[] = [
  {
    url: "wss://public.cloud.shiftr.io",
    username: "public",
    password: "public",
    subprotocol: "mqtt",
  },
  {
    url: "wss://test.mosquitto.org:8081/mqtt",
    subprotocol: "mqtt",
  },
  {
    url: "wss://broker.emqx.io:8084/mqtt",
    subprotocol: "mqtt",
  },
];

const REALTIME_BACKPRESSURE_BYTES = 24_000;
const KEEPALIVE_SECONDS = 25;
const PING_INTERVAL_MS = 12_000;

// ============================================================================
// Pure-JS SHA-256 (FIPS 180-4) — works identically in HTTPS, HTTP & sandboxes
// ============================================================================

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function sha256Bytes(input: string | Uint8Array): Uint8Array {
  const bytes = typeof input === "string" ? textEncoder.encode(input) : input;
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

export function sha256Hex(input: string): string {
  const bytes = sha256Bytes(input);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

// ============================================================================
// MQTT v3.1.1 Wire Packet Encoding / Decoding
// ============================================================================

function encodeRemainingLength(length: number): number[] {
  const out: number[] = [];
  let x = length;
  do {
    let encodedByte = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encodedByte |= 0x80;
    out.push(encodedByte);
  } while (x > 0);
  return out;
}

function encodeUtf8Field(str: string): Uint8Array {
  const utf8 = textEncoder.encode(str);
  const out = new Uint8Array(2 + utf8.length);
  out[0] = (utf8.length >> 8) & 0xff;
  out[1] = utf8.length & 0xff;
  out.set(utf8, 2);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0;
  for (let i = 0; i < parts.length; i++) total += parts[i].length;
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (let i = 0; i < parts.length; i++) {
    out.set(parts[i], offset);
    offset += parts[i].length;
  }
  return out;
}

function buildMqttConnectPacket(
  clientId: string,
  keepAliveSec: number,
  username?: string,
  password?: string
): Uint8Array<ArrayBuffer> {
  const protoName = encodeUtf8Field("MQTT");
  const protoLevel = new Uint8Array([0x04]); // MQTT 3.1.1
  let flags = 0x02; // Clean session
  if (username !== undefined) flags |= 0x80;
  if (password !== undefined) flags |= 0x40;
  const connectFlags = new Uint8Array([flags]);
  const keepAlive = new Uint8Array([(keepAliveSec >> 8) & 0xff, keepAliveSec & 0xff]);

  const payloadParts: Uint8Array[] = [encodeUtf8Field(clientId)];
  if (username !== undefined) payloadParts.push(encodeUtf8Field(username));
  if (password !== undefined) payloadParts.push(encodeUtf8Field(password));

  const body = concatBytes([protoName, protoLevel, connectFlags, keepAlive, ...payloadParts]);
  const remLen = new Uint8Array(encodeRemainingLength(body.length));
  return concatBytes([new Uint8Array([0x10]), remLen, body]);
}

function buildMqttSubscribePacket(packetId: number, topic: string): Uint8Array<ArrayBuffer> {
  const idBytes = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const topicBytes = encodeUtf8Field(topic);
  const qosByte = new Uint8Array([0x00]); // QoS 0
  const body = concatBytes([idBytes, topicBytes, qosByte]);
  const remLen = new Uint8Array(encodeRemainingLength(body.length));
  return concatBytes([new Uint8Array([0x82]), remLen, body]);
}

function buildMqttPublishPacket(topic: string, payload: Uint8Array): Uint8Array<ArrayBuffer> {
  const topicBytes = encodeUtf8Field(topic);
  const body = concatBytes([topicBytes, payload]);
  const remLen = new Uint8Array(encodeRemainingLength(body.length));
  return concatBytes([new Uint8Array([0x30]), remLen, body]);
}

const MQTT_PINGREQ = new Uint8Array([0xc0, 0x00]);
const MQTT_DISCONNECT = new Uint8Array([0xe0, 0x00]);

// ============================================================================
// MqttRoomRelay
// ============================================================================

export interface MqttRoomRelayOptions {
  roomSlug: string;
  password?: string;
  localPeerId: string;
  brokers?: readonly MqttBrokerSpec[];
  onMessage: (jsonText: string, senderPeerId: string, isRealtime: boolean) => void;
  shouldDropRealtimeFrom?: (senderPeerId: string) => boolean;
  onStatusChange?: (connected: boolean, brokerUrl: string | null, rttMs: number | null) => void;
}

interface BrokerConn {
  spec: MqttBrokerSpec;
  ws: WebSocket | null;
  connected: boolean;
  subscribed: boolean;
  rxBuffer: Uint8Array;
  rttMs: number | null;
  pingSentAt: number | null;
  reconnectAttempts: number;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  pingTimer: ReturnType<typeof setInterval> | null;
}

export class MqttRoomRelay {
  readonly topic: string;
  private readonly roomSlug: string;
  private readonly password: string;
  private readonly localPeerId: string;
  private readonly keyMaterial: string;
  private readonly onMessage: MqttRoomRelayOptions["onMessage"];
  private readonly shouldDropRealtimeFrom?: MqttRoomRelayOptions["shouldDropRealtimeFrom"];
  private readonly onStatusChange?: MqttRoomRelayOptions["onStatusChange"];

  private cryptoKeyPromise: Promise<CryptoKey | null>;
  private conns: BrokerConn[] = [];
  private closed = false;
  private nextPacketId = 1;

  constructor(opts: MqttRoomRelayOptions) {
    this.roomSlug = opts.roomSlug;
    this.password = opts.password ?? "";
    this.localPeerId = opts.localPeerId;
    this.onMessage = opts.onMessage;
    this.shouldDropRealtimeFrom = opts.shouldDropRealtimeFrom;
    this.onStatusChange = opts.onStatusChange;

    const topicHash = sha256Hex(`vibearena:mqtt:v1:${this.roomSlug}:${this.password}`).slice(0, 24);
    this.topic = `vibearena/v1/${topicHash}`;
    this.keyMaterial = `vibearena:aes:v1:${this.roomSlug}:${this.password || "public"}`;
    this.cryptoKeyPromise = this.initCryptoKey();

    const brokers = opts.brokers ?? DEFAULT_MQTT_BROKERS;
    for (let i = 0; i < brokers.length; i++) {
      this.conns.push({
        spec: brokers[i],
        ws: null,
        connected: false,
        subscribed: false,
        rxBuffer: new Uint8Array(0),
        rttMs: null,
        pingSentAt: null,
        reconnectAttempts: 0,
        reconnectTimer: null,
        pingTimer: null,
      });
    }
  }

  private async initCryptoKey(): Promise<CryptoKey | null> {
    try {
      if (typeof crypto === "undefined" || !crypto.subtle) return null;
      const rawKey = sha256Bytes(this.keyMaterial);
      const copy = new Uint8Array(rawKey.length);
      copy.set(rawKey);
      return await crypto.subtle.importKey(
        "raw",
        copy.buffer,
        { name: "AES-GCM" },
        false,
        ["encrypt", "decrypt"]
      );
    } catch {
      return null;
    }
  }

  start(): void {
    if (this.closed) return;
    for (let i = 0; i < this.conns.length; i++) {
      this.connectBroker(this.conns[i]);
    }
  }

  private connectBroker(conn: BrokerConn): void {
    if (this.closed) return;
    this.cleanupSocket(conn);

    try {
      const ws = new WebSocket(conn.spec.url, conn.spec.subprotocol);
      ws.binaryType = "arraybuffer";
      conn.ws = ws;

      ws.onopen = () => {
        if (this.closed || conn.ws !== ws) return;
        conn.rxBuffer = new Uint8Array(0);
        const clientId = `va_${this.localPeerId.slice(0, 10)}_${Math.floor(Math.random() * 9999)}`;
        const connectPkt = buildMqttConnectPacket(
          clientId,
          KEEPALIVE_SECONDS,
          conn.spec.username,
          conn.spec.password
        );
        try {
          ws.send(connectPkt);
        } catch {
          // Ignore send race
        }
      };

      ws.onmessage = (ev) => {
        if (this.closed || conn.ws !== ws) return;
        if (ev.data instanceof ArrayBuffer) {
          this.handleIncomingBytes(conn, new Uint8Array(ev.data));
        }
      };

      ws.onerror = () => {
        // onclose will handle reconnect
      };

      ws.onclose = () => {
        if (conn.ws !== ws) return;
        conn.ws = null;
        conn.connected = false;
        conn.subscribed = false;
        if (conn.pingTimer) {
          clearInterval(conn.pingTimer);
          conn.pingTimer = null;
        }
        this.emitStatus();
        if (!this.closed) {
          const delay = Math.min(15_000, 1200 * Math.pow(1.7, conn.reconnectAttempts));
          conn.reconnectAttempts++;
          conn.reconnectTimer = setTimeout(() => this.connectBroker(conn), delay);
        }
      };
    } catch {
      if (!this.closed) {
        const delay = Math.min(15_000, 2000 * Math.pow(1.7, conn.reconnectAttempts));
        conn.reconnectAttempts++;
        conn.reconnectTimer = setTimeout(() => this.connectBroker(conn), delay);
      }
    }
  }

  private handleIncomingBytes(conn: BrokerConn, chunk: Uint8Array): void {
    conn.rxBuffer =
      conn.rxBuffer.length === 0 ? chunk : concatBytes([conn.rxBuffer, chunk]);

    let offset = 0;
    const buf = conn.rxBuffer;

    while (offset + 2 <= buf.length) {
      const header = buf[offset];
      let multiplier = 1;
      let remLen = 0;
      let lenBytes = 0;
      let completeLen = false;

      for (let i = offset + 1; i < Math.min(buf.length, offset + 5); i++) {
        const b = buf[i];
        remLen += (b & 0x7f) * multiplier;
        multiplier *= 128;
        lenBytes++;
        if ((b & 0x80) === 0) {
          completeLen = true;
          break;
        }
      }

      if (!completeLen) break;
      const packetEnd = offset + 1 + lenBytes + remLen;
      if (packetEnd > buf.length) break;

      const bodyStart = offset + 1 + lenBytes;
      const packetType = header >> 4;
      this.handlePacket(conn, packetType, header, buf.subarray(bodyStart, packetEnd));
      offset = packetEnd;
    }

    conn.rxBuffer = offset < buf.length ? buf.slice(offset) : new Uint8Array(0);
  }

  private handlePacket(
    conn: BrokerConn,
    packetType: number,
    header: number,
    body: Uint8Array
  ): void {
    if (packetType === 2) {
      // CONNACK
      if (body.length >= 2 && body[1] === 0x00) {
        conn.connected = true;
        conn.reconnectAttempts = 0;
        const pid = this.nextPacketId++;
        if (this.nextPacketId > 0xffff) this.nextPacketId = 1;
        try {
          conn.ws?.send(buildMqttSubscribePacket(pid, this.topic));
        } catch {
          // Ignore
        }
        // Kick off immediate ping to measure broker RTT + keepalive interval
        this.sendPing(conn);
        if (conn.pingTimer) clearInterval(conn.pingTimer);
        conn.pingTimer = setInterval(() => this.sendPing(conn), PING_INTERVAL_MS);
        this.emitStatus();
      } else {
        try {
          conn.ws?.close();
        } catch {
          // Ignore
        }
      }
    } else if (packetType === 9) {
      // SUBACK
      conn.subscribed = true;
      this.emitStatus();
    } else if (packetType === 13) {
      // PINGRESP
      if (conn.pingSentAt !== null) {
        const rtt = performance.now() - conn.pingSentAt;
        conn.rttMs = conn.rttMs === null ? rtt : conn.rttMs * 0.6 + rtt * 0.4;
        conn.pingSentAt = null;
        this.emitStatus();
      }
    } else if (packetType === 3) {
      // PUBLISH
      if (body.length < 2) return;
      const topicLen = (body[0] << 8) | body[1];
      const qos = (header >> 1) & 0x03;
      const payloadStart = 2 + topicLen + (qos > 0 ? 2 : 0);
      if (payloadStart > body.length) return;
      const payloadStr = textDecoder.decode(body.subarray(payloadStart));
      void this.handleEnvelope(payloadStr);
    }
  }

  private sendPing(conn: BrokerConn): void {
    if (!conn.ws || conn.ws.readyState !== WebSocket.OPEN) return;
    conn.pingSentAt = performance.now();
    try {
      conn.ws.send(MQTT_PINGREQ);
    } catch {
      // Ignore
    }
  }

  private pickBestBroker(): BrokerConn | null {
    let best: BrokerConn | null = null;
    for (let i = 0; i < this.conns.length; i++) {
      const c = this.conns[i];
      if (!c.connected || !c.ws || c.ws.readyState !== WebSocket.OPEN) continue;
      if (!best) {
        best = c;
      } else {
        const bestScore = (best.subscribed ? 0 : 500) + (best.rttMs ?? 250);
        const curScore = (c.subscribed ? 0 : 500) + (c.rttMs ?? 250);
        if (curScore < bestScore) best = c;
      }
    }
    return best;
  }

  private emitStatus(): void {
    const best = this.pickBestBroker();
    this.onStatusChange?.(
      best !== null,
      best?.spec.url ?? null,
      best?.rttMs ?? null
    );
  }

  isConnected(): boolean {
    return this.pickBestBroker() !== null;
  }

  private async sealPayload(jsonText: string): Promise<string> {
    const key = await this.cryptoKeyPromise;
    if (key && typeof crypto !== "undefined" && crypto.subtle) {
      try {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const plain = textEncoder.encode(jsonText);
        const cipherBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
        const combined = new Uint8Array(12 + cipherBuf.byteLength);
        combined.set(iv, 0);
        combined.set(new Uint8Array(cipherBuf), 12);
        return `E1:${bytesToBase64(combined)}`;
      } catch {
        // Fall through to tagged fallback
      }
    }
    const tag = sha256Hex(`${this.keyMaterial}:${jsonText}`).slice(0, 8);
    return `P1:${tag}:${jsonText}`;
  }

  private async openPayload(sealed: string): Promise<string | null> {
    if (sealed.startsWith("E1:")) {
      const key = await this.cryptoKeyPromise;
      if (!key || typeof crypto === "undefined" || !crypto.subtle) return null;
      try {
        const combined = base64ToBytes(sealed.slice(3));
        if (combined.length < 13) return null;
        const iv = combined.subarray(0, 12);
        const cipher = combined.subarray(12);
        const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher);
        return textDecoder.decode(plainBuf);
      } catch {
        return null; // Wrong password or tampered
      }
    }
    if (sealed.startsWith("P1:")) {
      const rest = sealed.slice(3);
      const colonIdx = rest.indexOf(":");
      if (colonIdx !== 8) return null;
      const tag = rest.slice(0, 8);
      const jsonText = rest.slice(9);
      const expected = sha256Hex(`${this.keyMaterial}:${jsonText}`).slice(0, 8);
      if (tag !== expected) return null;
      return jsonText;
    }
    return null;
  }

  private async handleEnvelope(raw: string): Promise<void> {
    // Wire format: "<c|r>|<senderPeerId>|<sealed>"
    const sep1 = raw.indexOf("|");
    if (sep1 !== 1) return;
    const sep2 = raw.indexOf("|", 2);
    if (sep2 === -1) return;

    const kindChar = raw[0];
    const isRealtime = kindChar === "r";
    const senderPeerId = raw.slice(2, sep2);
    if (!senderPeerId || senderPeerId === this.localPeerId) return;

    if (isRealtime && this.shouldDropRealtimeFrom?.(senderPeerId)) {
      return;
    }

    const sealed = raw.slice(sep2 + 1);
    const jsonText = await this.openPayload(sealed);
    if (jsonText !== null && !this.closed) {
      this.onMessage(jsonText, senderPeerId, isRealtime);
    }
  }

  async publish(jsonText: string, isRealtime: boolean): Promise<boolean> {
    if (this.closed) return false;
    const best = this.pickBestBroker();
    if (!best || !best.ws || best.ws.readyState !== WebSocket.OPEN) return false;

    if (isRealtime && best.ws.bufferedAmount > REALTIME_BACKPRESSURE_BYTES) {
      return false;
    }

    const sealed = await this.sealPayload(jsonText);
    if (this.closed) return false;

    const wire = `${isRealtime ? "r" : "c"}|${this.localPeerId}|${sealed}`;
    const pkt = buildMqttPublishPacket(this.topic, textEncoder.encode(wire));

    // For control events, send on all connected brokers (up to 2) for instant discovery resilience
    if (!isRealtime) {
      let sentAny = false;
      let count = 0;
      for (let i = 0; i < this.conns.length && count < 2; i++) {
        const c = this.conns[i];
        if (c.connected && c.ws && c.ws.readyState === WebSocket.OPEN) {
          try {
            c.ws.send(pkt);
            sentAny = true;
            count++;
          } catch {
            // Ignore transient send failure
          }
        }
      }
      return sentAny;
    }

    // Realtime: send only on lowest-RTT healthy broker
    const target = this.pickBestBroker();
    if (!target || !target.ws || target.ws.readyState !== WebSocket.OPEN) return false;
    if (target.ws.bufferedAmount > REALTIME_BACKPRESSURE_BYTES) return false;
    try {
      target.ws.send(pkt);
      return true;
    } catch {
      return false;
    }
  }

  private cleanupSocket(conn: BrokerConn): void {
    if (conn.reconnectTimer) {
      clearTimeout(conn.reconnectTimer);
      conn.reconnectTimer = null;
    }
    if (conn.pingTimer) {
      clearInterval(conn.pingTimer);
      conn.pingTimer = null;
    }
    if (conn.ws) {
      try {
        if (conn.ws.readyState === WebSocket.OPEN) {
          conn.ws.send(MQTT_DISCONNECT);
        }
        conn.ws.onopen = null;
        conn.ws.onmessage = null;
        conn.ws.onerror = null;
        conn.ws.onclose = null;
        conn.ws.close();
      } catch {
        // Ignore
      }
      conn.ws = null;
    }
    conn.connected = false;
    conn.subscribed = false;
  }

  close(): void {
    this.closed = true;
    for (let i = 0; i < this.conns.length; i++) {
      this.cleanupSocket(this.conns[i]);
    }
    this.onStatusChange?.(false, null, null);
  }
}
