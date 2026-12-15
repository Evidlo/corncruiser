// The video board above the south seats of Memorial Stadium: a clip kept at an address outside
// this folder, fetched when a rider nears the field and played with its sound while they are on it.
// WebGL may only draw pixels the server hands over with Access-Control-Allow-Origin, and a browser
// only lets sound out after the rider's first key or tap, so until then the board is silent; a host
// that refuses the pixels leaves it dark with one console warning.
import * as THREE from './lib/three.module.min.js';
import { BOARD } from './landmarks.js?v=9';
import { gy } from './ground.js?v=1';

const HOST = 'https://files.widloski.com';
// names tried in order, since the clip's container may be any of these
const CLIPS = ['movie', 'movie.mp4', 'movie.webm'];
const APPROACH = 260, WAIT = 15, KEEP = 9;   // m before the download starts, s to wait, m above the grass still on the field
const LOUD = 45, GONE = 165;   // m: full voice under the stands, a murmur at the far end line

/** true once the element has a frame to draw, false on an error or after WAIT. */
function ready(v, url) {
  return new Promise((done) => {
    const stop = (ok) => {
      clearTimeout(timer);
      v.removeEventListener('loadeddata', win);
      v.removeEventListener('error', lose);
      done(ok);
    };
    const win = () => stop(true), lose = () => stop(false);
    const timer = setTimeout(() => stop(false), WAIT * 1000);
    v.addEventListener('loadeddata', win);
    v.addEventListener('error', lose);
    v.src = url;
  });
}

class Screen {
  constructor(scene) {
    Object.assign(this, { scene, video: null, mesh: null, busy: false, failed: false, on: false, tick: 0 });
    const [[x0, y0], [x1, y1]] = BOARD.face;
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
    // the wall stands on the ground along its own line, and looks north into the field
    const base = Math.max(gy(x0, -y0), gy(x1, -y1)), nx = -dy / len, ny = dx / len;
    this.cx = (x0 + x1) / 2 + nx * 0.12;
    this.cz = -((y0 + y1) / 2 + ny * 0.12);
    this.grass = gy(BOARD.at[0], -BOARD.at[1]) + BOARD.level;   // the height of the grass
    this.place = [this.cx, base + (BOARD.u[0] + BOARD.u[1]) / 2, this.cz];
    this.turn = Math.PI + Math.atan2(dy, dx);
    this.size = [len - 0.6, BOARD.u[1] - BOARD.u[0]];
    const [fx0, fx1, fy0, fy1] = BOARD.field;
    this.field = [fx0, fx1, -fy1, -fy0];   // the same rectangle in world x and z
  }
  /** true while (x, z) is over the field, widened by `m` metres on every side. */
  inField(x, z, m = 0) {
    const [x0, x1, z0, z1] = this.field;
    return x > x0 - m && x < x1 + m && z > z0 - m && z < z1 + m;
  }
  /** Ask the host for a clip until one arrives that the browser can show. */
  async load() {
    this.busy = true;
    for (const name of CLIPS) {
      const v = document.createElement('video');
      v.crossOrigin = 'anonymous';
      v.loop = v.playsInline = v.muted = true;
      v.preload = 'auto';
      if (await ready(v, `${HOST}/${name}`)) return this.attach(v);
      v.removeAttribute('src');
      v.load();
    }
    this.failed = true;
    console.warn(`stadium screen: nothing to play at ${HOST} (needs Access-Control-Allow-Origin)`);
  }
  /** Fill the flat wall, stretched. A clip is narrower than the wall, and a picture as large as
   *  the surface is worth more here than the clip's proportions. */
  attach(v) {
    const tex = new THREE.VideoTexture(v);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(...this.size),
      new THREE.MeshBasicMaterial({ map: tex }));
    this.mesh.position.set(...this.place);
    this.mesh.rotation.y = this.turn;
    this.mesh.visible = false;
    this.video = v;
    this.busy = false;
    this.scene.add(this.mesh);
    // a clip whose header gives no length never ends by itself, so rewind it here
    v.addEventListener('ended', () => {
      try { v.currentTime = 0; } catch (e) { v.load(); }
      v.play().catch(() => {});
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) v.pause(); });
  }
  /** One frame; (x, z, y) is where the rider is, and `audible` once the page may play sound. */
  update(dt, x, z, y, audible) {
    if (!this.video && !this.busy && !this.failed && this.inField(x, z, APPROACH)) this.load();
    if (!this.video) return;
    const want = this.inField(x, z) && y < this.grass + KEEP;
    if (want !== this.on) {
      this.on = want;
      this.mesh.visible = want;
      if (want) this.video.play().catch(() => {}); else this.video.pause();
    }
    this.tick -= dt;
    if (this.tick > 0 || !want) return;
    this.tick = 0.25;
    const v = this.video;
    if (v.paused) v.play().catch(() => {});
    // one loudspeaker on the wall: full volume under the stands, thinning across the field
    const gain = Math.max(0, Math.min(1, 1 - (Math.hypot(x - this.cx, z - this.cz) - LOUD) / (GONE - LOUD)));
    v.muted = !audible;
    if (Math.abs(v.volume - gain) > 0.02) v.volume = gain;
  }
}

/** The board in `scene`, or nothing where the page asks for none (?board=0). */
export function buildScreen(scene) {
  return new URLSearchParams(location.search).get('board') === '0' ? null : new Screen(scene);
}
