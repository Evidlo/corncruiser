// Fallback for riders whose networks refuse a direct WebRTC connection: the same messages,
// sent through public MQTT brokers over WebSockets. Several brokers are used at once, so any
// one of them (or any one blocked port) may fail; duplicates are dropped by sequence number.
// Everything sent here can be read by anyone, like the open multiplayer world itself.

export const BROKERS = ['wss://mqtt.eclipseprojects.io/mqtt', 'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt'];
const KEEPALIVE = 30;          // seconds
const enc = new TextEncoder(), dec = new TextDecoder();

// ---- just enough MQTT 3.1.1: connect, subscribe, publish at QoS 0, ping ----
const str = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
function packet(type, body) {
  const len = [];
  let n = body.length;
  do { const d = n % 128; n = n >> 7; len.push(n ? d | 128 : d); } while (n);
  return Uint8Array.from([type, ...len, ...body]);
}

class Broker {
  constructor(url, topic, onText) {
    Object.assign(this, { url, topic, onText, up: false, wait: 2000, buf: new Uint8Array(0) });
    this.open();
  }
  open() {
    if (this.closed) return;
    this.up = false;
    this.buf = new Uint8Array(0);
    let ws;
    try { ws = new WebSocket(this.url, 'mqtt'); } catch (e) { return; }
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(packet(0x10, [...str('MQTT'), 4, 2, 0, KEEPALIVE,
      ...str(`cc-${Math.random().toString(36).slice(2, 14)}`)]));
    ws.onmessage = (e) => this.read(new Uint8Array(e.data));
    ws.onclose = () => {
      clearInterval(this.pinger);
      this.up = false;
      setTimeout(() => this.open(), this.wait);
      this.wait = Math.min(this.wait * 2, 60000);
    };
    ws.onerror = () => {};
  }
  // packets may be split or joined across WebSocket frames
  read(chunk) {
    const all = new Uint8Array(this.buf.length + chunk.length);
    all.set(this.buf); all.set(chunk, this.buf.length);
    let at = 0;
    for (;;) {
      let len = 0, shift = 0, p = at + 1, more = true;
      while (more && p < all.length && shift < 28) { len |= (all[p] & 127) << shift; more = (all[p++] & 128) !== 0; shift += 7; }
      if (more || p + len > all.length) break;
      this.handle(all[at], all.subarray(p, p + len));
      at = p + len;
    }
    this.buf = all.slice(at);
    if (this.buf.length > 65536) this.ws.close();
  }
  handle(head, body) {
    const type = head >> 4;
    if (type === 2 && body[1] === 0) {
      this.up = true; this.wait = 2000;
      this.ws.send(packet(0x82, [0, 1, ...str(this.topic), 0]));
      clearInterval(this.pinger);
      this.pinger = setInterval(() => this.put(packet(0xc0, [])), KEEPALIVE * 700);
    } else if (type === 3) {
      const n = (body[0] << 8) | body[1], skip = head & 6 ? 2 : 0;
      this.onText(dec.decode(body.subarray(2 + n + skip)));
    }
  }
  put(bytes) { if (this.up && this.ws.readyState === 1) this.ws.send(bytes); }
  publish(text) { this.put(packet(0x30, [...str(this.topic), ...enc.encode(text)])); }
  close() { this.closed = true; this.ws?.close(); }
}

// ---- offline: the same messages through the local server (serve.py) or between tabs ----

/** Publishes to serve.py's /mp/<topic> and listens there with server-sent events. */
export class LocalBroker {
  constructor(base, topic, onText) {
    this.url = `${base}${encodeURIComponent(topic)}`;
    this.up = false;
    this.es = new EventSource(this.url);
    this.es.onopen = () => { this.up = true; };
    this.es.onerror = () => { this.up = false; };
    this.es.onmessage = (e) => onText(e.data);
  }
  publish(text) {
    if (this.up) fetch(this.url, { method: 'POST', body: text }).catch(() => {});
  }
  close() { this.up = false; this.es.close(); }
}

/** Tabs of one browser on one origin, with no server at all. */
export class ChannelBroker {
  constructor(topic, onText) {
    this.up = 'BroadcastChannel' in window;
    if (!this.up) return;
    this.ch = new BroadcastChannel(topic);
    this.ch.onmessage = (e) => onText(String(e.data));
  }
  publish(text) { if (this.up) this.ch.postMessage(text); }
  close() { this.up = false; this.ch?.close(); }
}

/** serve.py's message endpoint, if this page came from it (resolves to a URL or ''). */
export async function findLocalServer() {
  const base = new URL('mp/', location.href).href;
  try {
    const res = await fetch(`${base}ping`, { cache: 'no-store', signal: AbortSignal.timeout(1500) });
    return res.ok && (await res.text()).trim() === 'chambana-mp' ? base : '';
  } catch (e) {
    return '';
  }
}

const PRESENCE = 5000, GONE = 16000;

/**
 * Peers reachable only through the brokers.
 * opts: { id, world, isDirect(peerId), onJoin(id), onLeave(id), on: { action: (data, id) => void },
 *   makeBrokers?(topic, onText) -> brokers (default: the public MQTT brokers) }
 */
export class Relay {
  constructor(opts) {
    Object.assign(this, opts);
    this.seq = Date.now();    // keeps rising across reloads
    this.peers = new Map();   // id -> { at, seq }
    const topic = `chambana-cruiser/v1/${opts.world}`;
    const onText = (t) => this.receive(t);
    this.brokers = opts.makeBrokers ? opts.makeBrokers(topic, onText)
      : (opts.urls || BROKERS).map((u) => new Broker(u, topic, onText));
    this.timers = [setInterval(() => this.beat(), PRESENCE), setTimeout(() => this.beat(), 1500)];
  }
  /** Leave for good: the brokers are closed and nothing more is sent or heard. */
  close() {
    this.timers.forEach(clearTimeout);
    this.brokers.forEach((b) => b.close());
    this.brokers = [];
    this.peers.clear();
  }
  get up() { return this.brokers.some((b) => b.up); }
  /** Riders heard here but not connected directly. */
  get needed() { return [...this.peers.keys()].some((id) => !this.isDirect(id)); }
  post(m) {
    const text = JSON.stringify({ i: this.id, s: ++this.seq, ...m });
    for (const b of this.brokers) b.publish(text);
  }
  beat() {
    this.post({ a: '' });
    for (const [id, p] of this.peers) if (Date.now() - p.at > GONE) this.remove(id);
  }
  remove(id) {
    const p = this.peers.get(id);
    this.peers.delete(id);
    if (p && p.joined && !this.isDirect(id)) this.onLeave(id);
  }
  /** Send to riders who can't be reached directly; optionally to one of them. */
  send(action, data, to) {
    if (to ? this.isDirect(to) || !this.peers.has(to) : !this.needed) return;
    this.post({ a: action, d: data, ...(to ? { t: to } : {}) });
  }
  receive(text) {
    if (!this.brokers.length) return;
    let m;
    try { m = JSON.parse(text); } catch (e) { return; }
    if (!m || typeof m.i !== 'string' || m.i.length > 40 || m.i === this.id || !Number.isFinite(m.s)) return;
    if (m.t && m.t !== this.id) return;
    let p = this.peers.get(m.i);
    if (p && m.s <= p.seq) return;
    if (!p) {
      if (this.peers.size >= 60) return;
      this.peers.set(m.i, (p = { joined: false }));
      // answer at once, so both sides know of each other
      this.post({ a: '' });
      // a direct connection gets a few seconds' head start
      p.due = Date.now() + 4000;
    }
    p.at = Date.now(); p.seq = m.s;
    if (this.isDirect(m.i)) { p.joined = false; return; }
    if (!p.joined && Date.now() >= p.due) { p.joined = true; this.onJoin(m.i); }
    if (p.joined && Object.hasOwn(this.on, m.a)) this.on[m.a](m.d, m.i);
  }
}
