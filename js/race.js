// Online delivery rounds. There is no server: every client broadcasts its own status and
// works out the rest from what it hears. A round starts once more than half of the lobby is
// ready; the lobby member with the lowest id picks the orders and announces them.
//
// Status `st`: out (not playing deliveries), lobby, race, done (finished; back in the lobby).
// Messages: {k:'s', ...status}, {k:'go', rid, stops}, {k:'d', rid, i} (order i delivered).

const STALE = 15e3;           // a client silent this long no longer counts
const LONGEST = 12 * 60e3;    // nor does one still racing after this long, if its round is unknown
const GRACE = 5e3;            // others wait this long past a round's end for its final word
const num = (v, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(+v) ? +v : 0));
const text = (v, n) => String(v ?? '').slice(0, n);

export class Race {
  /**
   * game: { send(msg, peerId?), nameOf(peerId), makeStops(), checkStops(stops) -> stops|null,
   *   roundTime(stops) -> seconds, onGo(stops), onExpire(), onChange(), onNews(text) }
   *
   * A round lasts at most roundTime(stops) from its start, worked out alike by every client
   * from the orders. Whoever is still out then is cut off, so an idle rider can't hold it up.
   */
  constructor(game, orders) {
    Object.assign(this, { game, orders, id: 'me', name: 'Me', st: 'out', ready: false, rid: '',
      tips: 0, n: 0, scores: [], wins: 0, startedAt: 0, heldSince: 0, ends: 0 });
    this.others = new Map();  // peer id -> last status heard
    this.rounds = new Map();  // round id -> { board, firsts, live, told }
  }
  get waiting() { return this.st === 'lobby' || this.st === 'done'; }
  get average() { return this.scores.length ? this.scores.reduce((a, b) => a + b, 0) / this.scores.length : 0; }

  alive(o) { return Date.now() - o.seen < STALE; }
  racing() {
    const until = (o) => {
      const ends = this.rounds.get(o.rid)?.ends;
      return ends ? ends + GRACE : o.raceSince + LONGEST;
    };
    return [...this.others.values()].filter((o) => o.st === 'race' && this.alive(o) && Date.now() < until(o));
  }
  lobby() { return [...this.others.values()].filter((o) => (o.st === 'lobby' || o.st === 'done') && this.alive(o)); }
  /** {size, ready, busy}: lobby size and how many are ready, including this client. */
  count() {
    const l = this.lobby();
    return { size: l.length + (this.waiting ? 1 : 0), busy: this.racing().length > 0,
      ready: l.filter((o) => o.ready).length + (this.waiting && this.ready ? 1 : 0) };
  }

  status() {
    return { k: 's', st: this.st, ready: this.ready, rid: this.rid, tips: this.tips, n: this.n,
      avg: +this.average.toFixed(2), played: this.scores.length, wins: this.wins };
  }
  tell(id) {
    if (this.st === 'race' || this.st === 'done') this.enter(this.rid, this.id, { name: this.name, ...this.status() });
    this.game.send(this.status(), id);
    this.game.onChange();
  }

  join() { this.st = 'lobby'; this.ready = false; this.tell(); }
  leave() {
    if (this.st === 'out') return;
    const entry = this.rounds.get(this.rid)?.board.get(this.id);
    if (entry && this.st === 'race') entry.gone = true;
    this.st = 'out'; this.ready = false;
    this.tell();
    this.settle(this.rid);
  }
  toggleReady() {
    if (!this.waiting || this.count().busy) return;
    this.ready = !this.ready;
    this.tell();
    this.tick();
  }
  /** Order i has been delivered, or missed (late), leaving `tips` in total. */
  progress(i, tips, late) {
    this.n = i + 1; this.tips = tips;
    if (!late) {
      this.game.send({ k: 'd', rid: this.rid, i });
      this.first(this.rid, i, this.name);
    }
    if (this.n >= this.orders) {
      this.st = 'done';
      this.scores.push(tips);
    }
    this.tell();
    this.settle(this.rid);
  }

  /** Note when round rid ends, counted from now. */
  timeRound(rid, stops) {
    const r = this.round(rid);
    r.ends ||= Date.now() + this.game.roundTime(stops) * 1000;
    return r.ends;
  }
  begin(rid, stops) {
    const ends = this.timeRound(rid, stops);
    Object.assign(this, { st: 'race', rid, ready: false, tips: 0, n: 0, startedAt: Date.now(), heldSince: 0, ends });
    this.game.onGo(stops);
    this.tell();
  }
  /** Call a couple of times a second. */
  tick() {
    if (this.st === 'race' && Date.now() > this.ends) this.game.onExpire();
    for (const rid of this.rounds.keys()) this.settle(rid);
    const c = this.count();
    if (!this.waiting || c.busy || c.ready * 2 <= c.size) { this.heldSince = 0; return; }
    this.heldSince ||= Date.now();
    // the lowest id starts the round; the next ones step in if it fails to
    const rank = this.lobby().filter((o) => o.id < this.id).length;
    if (Date.now() - this.heldSince < rank * 2500) return;
    const stops = this.game.makeStops();
    const rid = `${Date.now().toString(36)}-${this.id.slice(0, 6)}`;
    this.game.send({ k: 'go', rid, stops });
    this.begin(rid, stops);
  }

  receive(m, id) {
    if (!m || typeof m !== 'object') return;
    if (m.k === 's') {
      const old = this.others.get(id);
      const o = { id, seen: Date.now(), st: ['lobby', 'race', 'done'].includes(m.st) ? m.st : 'out', ready: !!m.ready,
        rid: text(m.rid, 40), tips: num(m.tips, 0, 999), n: num(m.n, 0, this.orders), avg: num(m.avg, 0, 999),
        played: num(m.played, 0, 9999), wins: num(m.wins, 0, 9999) };
      o.raceSince = old && old.st === 'race' && old.rid === o.rid ? old.raceSince : Date.now();
      this.others.set(id, o);
      if (o.rid && (o.st === 'race' || o.st === 'done')) this.enter(o.rid, id, { name: this.game.nameOf(id), ...o });
      // abandoned a round
      if (o.st === 'out' && old && old.st === 'race') this.abandon(old.rid, id);
      this.settle(o.rid || (old && old.rid));
      this.game.onChange();
    } else if (m.k === 'go') {
      const rid = text(m.rid, 40), stops = this.game.checkStops(m.stops);
      if (!rid || !stops) return;
      this.timeRound(rid, stops);
      // two clients may start a round at once: the lower round id wins
      const clash = this.st === 'race' && this.n === 0 && Date.now() - this.startedAt < 6000 && rid < this.rid;
      if (clash) this.rounds.delete(this.rid);
      if (this.waiting || clash) this.begin(rid, stops);
    } else if (m.k === 'd') {
      this.first(text(m.rid, 40), num(m.i, 0, this.orders - 1), this.game.nameOf(id));
    }
  }
  drop(id) {
    const o = this.others.get(id);
    this.others.delete(id);
    if (o && o.st === 'race') { this.abandon(o.rid, id); this.settle(o.rid); }
    this.game.onChange();
  }

  // ---- bookkeeping, the same for players and onlookers ----
  round(rid) {
    if (!this.rounds.has(rid)) {
      this.rounds.set(rid, { board: new Map(), firsts: new Set(), live: false, told: false, ends: 0 });
      if (this.rounds.size > 6) this.rounds.delete(this.rounds.keys().next().value);
    }
    return this.rounds.get(rid);
  }
  enter(rid, id, s) {
    if (!rid) return;
    const r = this.round(rid);
    r.live ||= s.st === 'race';
    r.board.set(id, { id, name: s.name, tips: s.tips, n: s.n, done: s.st === 'done', gone: false,
      avg: s.avg, played: s.played, wins: s.wins });
  }
  abandon(rid, id) {
    const e = this.rounds.get(rid)?.board.get(id);
    if (e && !e.done) e.gone = true;
  }
  first(rid, i, name) {
    const r = this.rounds.get(rid);
    if (!r || r.firsts.has(i)) return;
    r.firsts.add(i);
    if (r.board.size > 1) this.game.onNews(`${name} won delivery ${i + 1}`);
  }
  /** Announce a round's result once everybody in it has finished or gone. */
  settle(rid) {
    const r = this.rounds.get(rid);
    if (!r || !r.live || r.told) return;
    const all = [...r.board.values()];
    const waitingFor = all.filter((e) => !e.done && !e.gone && (e.id === this.id
      || this.racing().some((o) => o.id === e.id && o.rid === rid)));
    const done = all.filter((e) => e.done);
    if (waitingFor.length || !done.length) return;
    r.told = true;
    const top = Math.max(...done.map((e) => e.tips)), best = done.filter((e) => e.tips === top);
    const names = best.map((e) => e.name).join(' and ');
    if (all.length > 1) {
      if (best.some((e) => e.id === this.id)) { this.wins++; this.tell(); }
      this.game.onNews(`${names} ${best.length > 1 ? 'tied' : 'won'} the round with $${top}`);
    } else if (done[0].id !== this.id) {
      this.game.onNews(`${names} finished a delivery round with $${top}`);
    }
    this.game.onChange();
  }
  /** Scoreboard of this client's latest round, or of one in progress; best first. */
  standings() {
    const live = this.racing()[0], rid = this.st === 'race' || this.st === 'done' ? this.rid : live && live.rid;
    const r = this.rounds.get(rid);
    if (!r) return [];
    for (const e of r.board.values()) {
      const s = e.id === this.id ? { avg: this.average, played: this.scores.length, wins: this.wins } : this.others.get(e.id);
      if (s) Object.assign(e, { avg: s.avg, played: s.played, wins: s.wins });
    }
    return [...r.board.values()].sort((a, b) => b.tips - a.tips);
  }
}
