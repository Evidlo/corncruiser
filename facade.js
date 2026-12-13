// Procedural building walls, drawn per pixel. Everything is in metres.
//   fuv  = (distance along the wall, height above the building's base)
//   fac  = [seed 0..999, family (-1 = undecorated), wall height, wall length]
//   fac2 = photo measurements [window width, window height, rhythm, flags]; x < 0 if none
//          or, for a designed building (custom.js), [-2 - row in uSpec, entrance position, 0, 0]
//   fac3 = [floor height, material, 1 on the street-facing wall]
import * as THREE from './lib/three.module.min.js';
import { snowOnTop } from './season.js?v=1';

export const FAMILY = { block: 0, house: 1, glass: 2, campus: 3, shop: 4, mixed: 5,
  church: 6, industrial: 7, garage: 8 };
export const MATERIAL = { brick: 0, siding: 1, stone: 2, stucco: 3 };

const VERT_HEAD = `
  attribute vec4 fac; attribute vec4 fac2; attribute vec3 fac3; attribute vec2 fuv;
  flat varying vec4 vFac; flat varying vec4 vFac2; flat varying vec3 vFac3;
  flat varying vec3 vWallN; varying vec2 vFacUv; varying vec3 vWallP;
  // the same all over a wall: random numbers from its seed, and its design's first columns
  flat varying vec4 vRnd; flat varying vec3 vRnd2;
  flat varying vec4 vS0; flat varying vec3 vS1; flat varying vec3 vS2; flat varying vec4 vS3; flat varying vec3 vS4;
  uniform highp sampler2D uSpec;
  float fh1(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
`;
const VERT_MAIN = `
  vFac = fac; vFac2 = fac2; vFac3 = fac3; vFacUv = fuv;
  vWallN = normal; vWallP = (modelMatrix * vec4(position, 1.0)).xyz;
  vRnd = vec4(fh1(fac.x + 1.0), fh1(fac.x + 2.0), fh1(fac.x + 3.0), fh1(fac.x + 4.0));
  vRnd2 = vec3(fh1(fac.x + 5.0), fh1(fac.x + 6.0), fh1(fac.x + 7.0));
  vS0 = vS3 = vec4(0.0); vS1 = vS2 = vS4 = vec3(0.0);
  if (fac2.x < -1.5) {
    int specRow = int(-fac2.x - 1.5);
    vS0 = texelFetch(uSpec, ivec2(0, specRow), 0); vS1 = texelFetch(uSpec, ivec2(1, specRow), 0).rgb;
    vS2 = texelFetch(uSpec, ivec2(2, specRow), 0).rgb; vS3 = texelFetch(uSpec, ivec2(3, specRow), 0);
    vS4 = texelFetch(uSpec, ivec2(4, specRow), 0).rgb;
  }
`;

const FRAG_HEAD = `
#define FAR_M 28.0
  uniform float uNight; uniform vec3 uSunDir; uniform highp sampler2D uSpec;
  flat varying vec4 vFac; flat varying vec4 vFac2; flat varying vec3 vFac3;
  flat varying vec3 vWallN; varying vec2 vFacUv; varying vec3 vWallP;
  flat varying vec4 vRnd; flat varying vec3 vRnd2;
  flat varying vec4 vS0; flat varying vec3 vS1; flat varying vec3 vS2; flat varying vec4 vS3; flat varying vec3 vS4;
  // sin-free hash
  float fh2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(fh2(i), fh2(i + vec2(1, 0)), f.x), mix(fh2(i + vec2(0, 1)), fh2(i + vec2(1, 1)), f.x), f.y);
  }
  // antialiased coverage of a half-plane d < 0 with pixel footprint w
  float cov(float d, float w) { return clamp(0.5 - d / w, 0.0, 1.0); }
  float band(float x, float a, float b, float w) { return cov(a - x, w) * cov(x - b, w); }
  // rectangle of half-size hs at the origin, optionally with a round top
  float rect(vec2 q, vec2 hs, float arch, vec2 w) {
    float r = cov(abs(q.x) - hs.x, w.x) * cov(abs(q.y) - hs.y, w.y);
    float c = length(vec2(q.x, q.y - hs.y + hs.x)) - hs.x;
    return q.y > hs.y - hs.x ? mix(r, r * cov(c, max(w.x, w.y)), arch) : r;
  }
`;

const FRAG_COLOR = `
  float winLit = 0.0; vec3 facGlow = vec3(0.0);
  vec2 facFw = fwidth(vFacUv);
  if (vFac.y > -0.5 && max(facFw.x, facFw.y) > 2.4) {
    // a pixel spans most of a window bay: the wall's average colour is all that shows
    float day = 1.0 - 0.94 * uNight, glassy = abs(vFac.y - 2.0) < 0.5 ? 1.0 : 0.0;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.08, 0.1), mix(0.2, 0.72, glassy));
    facGlow = (diffuseColor.rgb * 0.13 + vec3(0.12, 0.17, 0.22) * mix(0.25, 1.0, glassy)) * day;
    winLit = 0.08;
  } else if (vFac.y > -0.5) {
    float seed = vFac.x, H = vFac.z, L = vFac.w, fh = vFac3.x, front = vFac3.z;
    int fam = int(vFac.y + 0.5), mat = int(vFac3.y + 0.5);
    bool house = fam == 1, glassy = fam == 2, campus = fam == 3, church = fam == 6;
    bool industrial = fam == 7, garage = fam == 8;
    bool brick = mat == 0, siding = mat == 1, stone = mat == 2;
    vec2 P = vFacUv, fw = max(facFw, vec2(0.002));
    vec3 base = diffuseColor.rgb;
    float p1 = vRnd.x, p2 = vRnd.y, p3 = vRnd.z, p4 = vRnd.w, p5 = vRnd2.x, p6 = vRnd2.y, p7 = vRnd2.z;

    // split the wall into bays and floors
    float bt = house ? mix(3.0, 3.8, p1) : campus ? mix(3.0, 4.0, p1) : industrial ? 5.0 : mix(2.8, 3.8, p1);
    if (glassy) bt = 1.6;
    if (garage) bt = 100.0;
    float nb = max(1.0, floor(L / bt + 0.4)), bw = L / nb, nf = max(1.0, floor(H / fh + 0.5));
    float bi = clamp(floor(P.x / bw), 0.0, nb - 1.0), fi = floor(P.y / fh);
    bool above = P.y >= 0.0 && P.y < nf * fh, ground = fi < 0.5;

    float fy0 = fi * fh, cx = (bi + 0.5) * bw, gN = 1.0;
    // designed buildings: look up this storey
    bool spec = vFac2.x < -1.5, specDoor = false;
    int row = int(-vFac2.x - 1.5);
    vec4 s0, s1, s2, s3, s4, sA, sB, sC, sD;
    if (spec) {
      s0 = vS0; s1.rgb = vS1; s2.rgb = vS2; s3 = vS3; s4.rgb = vS4;
      int k = 0, n = int(s0.x + 0.5);
      sA = texelFetch(uSpec, ivec2(5, row), 0);
      for (int i = 1; i < 24; i++) {
        if (i >= n) break;
        vec4 a = texelFetch(uSpec, ivec2(5 + 4 * i, row), 0);
        if (P.y < a.x * H) break;
        sA = a; k = i;
      }
      sB = texelFetch(uSpec, ivec2(6 + 4 * k, row), 0); sC = texelFetch(uSpec, ivec2(7 + 4 * k, row), 0);
      sD = texelFetch(uSpec, ivec2(8 + 4 * k, row), 0);
      fi = float(k); fy0 = sA.x * H; fh = (sA.y - sA.x) * H; nf = s0.x; base = sB.rgb;
      mat = int(sA.w + 0.5); brick = mat == 0; siding = mat == 1; stone = mat == 2;
      nb = max(1.0, floor(L / s0.y + 0.5)); bw = L / nb; bi = clamp(floor(P.x / bw), 0.0, nb - 1.0);
      cx = (bi + 0.5) * bw; above = P.y >= 0.0 && P.y < H; ground = k == 0;
    }

    // window shape for this building
    float rhythm = floor(p4 * 2.0), arch = 0.0, shutter = 0.0, shopFl = 0.0;
    float ww = mix(0.36, 0.5, p2), wh = mix(0.48, 0.6, p3);
    if (vFac2.x > 0.0) {
      ww = vFac2.x; wh = vFac2.y; rhythm = vFac2.z;
      arch = mod(vFac2.w, 2.0); shutter = mod(floor(vFac2.w / 2.0), 2.0); shopFl = mod(floor(vFac2.w / 4.0), 2.0);
    }
    bool ribbon = rhythm > 3.5 && !house;
    bool paired = !ribbon && (rhythm > 0.5 || (campus && p5 > 0.5));
    if (house) { arch = 0.0; shutter = max(shutter, step(0.55, p3)); paired = p4 > 0.6; }
    if (church) { arch = 1.0; paired = false; }
    vec2 win = vec2(clamp(ww * bw, 1.0, 2.0), clamp(wh * fh, 1.3, 2.2));
    float sill = 0.85;
    if (house) { win = vec2(mix(0.9, 1.2, p2), mix(1.25, 1.5, p5)); sill = 2.2 - win.y; }
    if (church) { win = vec2(1.1, fh * 0.68); sill = fh * 0.18; }
    if (industrial) { win = vec2(bw - 1.0, 0.9); sill = fh - 1.6; }
    if (paired) win.x = min(clamp(win.x * 0.75, 0.75, 1.2), (bw - 0.9) * 0.5);
    if (ribbon) win.x = bw + 0.4;
    float arched = arch * (campus ? step(nf - 1.5, fi) : 1.0);
    float mull = ribbon ? 1.0 : step(0.45, p6);
    bool isWin = above && L > 2.0 && (ribbon || bw > win.x * (paired ? 2.0 : 1.0) + 0.5);
    // blank bays: stair cores and, on some buildings, solid ends
    if (!ribbon && nb > 6.0 && fh2(vec2(seed, bi)) < 0.05) isWin = false;
    if (house && nb > 1.0 && fh2(vec2(seed + bi, fi + front * 7.0)) < 0.15) isWin = false;

    // ground floor
    bool shop = !spec && ground && above && (fam == 4 || fam == 5 || shopFl > 0.5) && bw > 1.8;
    bool door = false;
    if (spec) {
      int st = int(sA.z + 0.5);
      gN = max(1.0, sB.w); ribbon = st == 3; arched = st == 2 ? 1.0 : 0.0; shop = st == 4; glassy = st == 5;
      paired = false; shutter = 0.0;
      win = vec2(sC.x * bw / gN - (gN > 1.5 ? 0.18 : 0.0), min(sC.y * fh, fh - 0.05));
      win.x = max(win.x, min(0.85, bw * 0.75 / gN - 0.18));
      sill = min(sC.z * fh, fh - win.y - 0.02);
      if (ribbon) { win.x = bw + 0.4; gN = 1.0; }
      isWin = above && st > 0 && win.x > 0.25 && bw > 0.7;
      specDoor = vFac2.y >= 0.0 && above && abs(P.x - vFac2.y) < s3.x * 0.5 + 0.45 && P.y < s3.y + 0.45;
      if (specDoor) {
        door = true; isWin = true; shop = false; ribbon = false; glassy = false; gN = 1.0;
        win = s3.xy; sill = 0.02; arched = s3.z; cx = vFac2.y; fy0 = 0.0;
      }
    } else if (shop) {
      win = vec2(bw - 0.5, 2.15); sill = 0.5; arched = 0.0; paired = false; isWin = true; mull = 0.0;
      if (front > 0.5 && mod(bi, 3.0) == floor(min(nb, 3.0) * 0.5)) { door = true; win = vec2(min(1.9, bw - 0.6), 2.6); sill = 0.05; }
    } else if (garage) {
      isWin = front > 0.5 && ground && above; door = isWin; paired = false; ribbon = false; arched = 0.0;
      win = vec2(min(L - 0.6, 4.8), min(2.15, H - 0.4)); sill = 0.0;
    } else if (front > 0.5 && ground && above && !glassy && bw > 1.5 && bi == floor(nb * 0.5)) {
      door = true; isWin = true; paired = false; arched = (campus || church) ? step(0.5, p7) : 0.0;
      win = house ? vec2(0.95, 2.1) : vec2(min(2.1, bw - 0.4), 2.6); sill = house ? 0.3 : 0.05;
    } else if (industrial && ground && above && mod(bi, 4.0) == 1.0) {
      door = true; isWin = true; win = vec2(bw - 1.6, min(3.4, fh - 0.9)); sill = 0.0;
    }
    if (glassy) { win = vec2(bw - 0.07, fh - 0.07); sill = 0.035; isWin = above; arched = 0.0; paired = false; mull = 0.0; shop = false; }
    float on = isWin ? 1.0 : 0.0;
    if (paired && !door) gN = 2.0;
#ifdef LITE
    // Phones get a compact version of what follows, at about a third of the work: one surround
    // per window, a plain sky reflection, and recesses and bricks only up close.
    {
      float away = distance(vWallP, cameraPosition), px = max(fw.x, fw.y);
      vec3 V = (vWallP - cameraPosition) / away;
      float facing = max(-dot(V, vWallN), 0.0);
      vec2 hs = win * 0.5, q = vec2(P.x - cx, P.y - fy0 - sill - hs.y);
      float pitch = win.x + 0.18, slot = (clamp(floor(q.x / pitch + gN * 0.5), 0.0, gN - 1.0) - (gN - 1.0) * 0.5) * pitch;
      q.x -= slot;
      float glass = cov(abs(q.x) - hs.x, fw.x) * cov(abs(q.y) - hs.y, fw.y) * on;
      if (arched > 0.5 && q.y > hs.y - hs.x) glass *= cov(length(vec2(q.x, q.y - hs.y + hs.x)) - hs.x, fw.x);
      float reveal = 0.0;
      if (away < FAR_M && glass > 0.0) {                            // the glass sits back in the wall
        float depth = (glassy ? 0.03 : house || garage ? 0.08 : campus || brick ? 0.2 : 0.14) * (1.0 - smoothstep(FAR_M * 0.55, FAR_M, away));
        q += clamp(vec2(V.x * vWallN.z - V.z * vWallN.x, V.y) / max(facing, 0.12), -4.0, 4.0) * depth;
        float behind = cov(abs(q.x) - hs.x, fw.x) * cov(abs(q.y) - hs.y, fw.y);
        if (arched > 0.5 && q.y > hs.y - hs.x) behind *= cov(length(vec2(q.x, q.y - hs.y + hs.x)) - hs.x, fw.x);
        reveal = glass * (1.0 - behind); glass *= behind;
      }
      vec3 trim = house || garage ? mix(vec3(0.78), base, 0.15) : brick ? vec3(0.64, 0.58, 0.48) : min(base * 1.22 + 0.03, vec3(0.85));
      if (spec) trim = s1.rgb;
      vec3 col = base;
      if (siding) {
        float k = 1.0 - smoothstep(0.03, 0.1, px), s = fract(P.y / 0.17);
        col *= mix(0.965, 1.0 + 0.05 * s - 0.28 * cov(s - 0.12, fw.y / 0.17 + 0.05), k);
      }
      if (brick && px < 0.045 && glass < 1.0) {
        float row = floor(P.y / 0.075), k = 1.0 - smoothstep(0.012, 0.045, px);
        vec2 bp = vec2(P.x / 0.22 + 0.5 * mod(row, 2.0), P.y / 0.075), bf = abs(fract(bp) - 0.5);
        float mortar = max(cov(0.45 - bf.x, fw.x / 0.22 + 0.02), cov(0.37 - bf.y, fw.y / 0.075 + 0.05));
        col *= 1.0 + k * 0.26 * (fh2(floor(bp) + seed) - 0.5);
        col = mix(col, vec3(0.42, 0.38, 0.33), 0.35 * mortar * k);
      }
      if (stone) {
        float row = floor(P.y / 0.55), k = 0.22 * (1.0 - smoothstep(0.05, 0.2, px));
        vec2 sf = abs(fract(vec2(P.x / 1.1 + 0.5 * mod(row, 2.0), P.y / 0.55)) - 0.5);
        col *= 1.0 - k * max(cov(0.488 - sf.x, fw.x / 1.1), cov(0.475 - sf.y, fw.y / 0.55));
      }
      if (!glassy) {
        float TH = house || garage ? 0.35 : min(0.7, fh * 0.2);
        vec3 foot = house || siding ? vec3(0.3, 0.29, 0.27) : campus || brick ? trim * 0.9 : col * 0.72;
        if (house || garage) { if (siding && L > 1.0) col = mix(col, trim, cov(min(P.x, L - P.x) - 0.13, fw.x)); }
        else if (spec) {
          float yt = sA.y * H, e = abs(fract(P.x / bw + 0.5) - 0.5) * bw;
          col = mix(col, trim, max(sD.z * band(P.y, yt - 0.28, yt + 0.02, fw.y), s0.w * cov(e - min(0.35, bw * 0.12), fw.x)));
        } else if (nf > 1.5 && (campus || p2 > 0.4)) col = mix(col, trim, band(P.y, fh - 0.12, fh + 0.14, fw.y));
        col = mix(col, foot, cov(P.y - TH, fw.y));
        // one surround stands in for lintel, sill and shutters
        if (on > 0.5 && !garage && !industrial && !ribbon) {
          float over = spec ? (sC.w > 1.5 || door ? 0.2 : 0.0) : 0.04, top = (spec ? step(0.5, sC.w) : step(0.25, p5)) * 0.26;
          float edge = cov(abs(q.x) - hs.x - max(over, 0.14 * step(hs.y, abs(q.y))), fw.x)
            * cov(q.y - hs.y - max(over, top), fw.y) * cov(-q.y - hs.y - max(over, spec && sC.w < 0.5 ? 0.0 : 0.14), fw.y);
          if (shop) edge = cov(abs(q.x) - hs.x - 0.12, fw.x) * cov(abs(q.y) - hs.y - 0.12, fw.y);
          vec3 paint = !shop ? trim * 0.95 : spec ? s2.rgb : vec3(0.06, 0.06, 0.065);
          if (shutter > 0.5 && house && !door && !paired) {
            col = mix(col, vec3(0.04, 0.035, 0.035), band(abs(q.x), hs.x + 0.1, hs.x + 0.1 + win.x * 0.38, fw.x) * cov(abs(q.y) - hs.y, fw.y));
          }
          col = mix(col, paint, edge);
        }
      }
      col *= mix(0.72, 1.0, smoothstep(-0.2, 1.1, P.y)) * mix(0.66, 1.0, smoothstep(0.0, house || garage ? 0.7 : 1.1, H - P.y));
      col *= 1.0 - 0.5 * reveal;
      float day = 1.0 - 0.94 * uNight;
      if (glass > 0.0) {
        float wid = fh2(vec2(seed + bi * 3.0 + (slot > 0.0 ? 1.0 : 0.0), fi + front * 31.0 + L));
        bool slab = door && (spec ? s3.w > 0.5 : house || garage || industrial);
        vec3 frameCol = spec ? s2.rgb : glassy ? vec3(0.16, 0.18, 0.2) : house || garage ? vec3(0.75) : p6 > 0.5 ? vec3(0.05, 0.045, 0.04) : vec3(0.5, 0.48, 0.43);
        vec2 cell = spec && !door && !glassy ? win / max(sD.xy, 1.0) : vec2(win.x / (mull > 0.5 && !door && !glassy ? max(1.0, floor(win.x / 0.7 + 0.5)) : 1.0), win.y / (door || glassy || shop ? 1.0 : 2.0));
        vec2 g = (0.5 - abs(fract((q + hs) / cell) - 0.5)) * cell, rim = hs - abs(q) - (glassy ? 0.02 : door ? 0.1 : 0.07);
        float frame = max(max(cov(g.x - 0.025, fw.x), cov(g.y - 0.025, fw.y)), max(cov(rim.x, fw.x), cov(rim.y, fw.y)));
        vec3 room = vec3(0.04, 0.05, 0.065);
        if (!shop && !glassy && wid < 0.55) room = mix(room, vec3(0.4, 0.38, 0.33), cov(hs.y - win.y * fract(wid * 17.0) * 0.8 - q.y, fw.y));
        if (slab) room = spec ? s4.rgb : garage || industrial ? vec3(0.62) : vec3(0.13, 0.07, 0.035);
        float c1 = 1.0 - facing, fres = (glassy ? 0.45 : 0.24) + 0.6 * c1 * c1 * c1;
        float ry = V.y + (wid - 0.5) * 0.07;                       // walls are upright: reflection keeps its slope
        vec3 refl = mix(vec3(0.16, 0.21, 0.22), mix(vec3(0.5, 0.64, 0.8), vec3(0.14, 0.29, 0.62), smoothstep(0.0, 0.7, ry)), smoothstep(0.12, 0.16, ry));
        float pane = glass * (1.0 - frame) * (slab ? 0.0 : 1.0);
        col = mix(col, mix(room * (slab ? 1.0 : 1.0 - fres), frameCol, frame), glass);
        if (glassy && mat == 5) {                                  // tinted glass
          vec3 gc = spec ? base : vColor.rgb, tint = gc / max(0.12, dot(gc, vec3(0.3, 0.6, 0.1)));
          refl *= mix(vec3(1.0), tint, 0.75); col = mix(col, gc * 0.3, pane * 0.6);
        }
        facGlow = refl * fres * pane * day;
        winLit = pane * step(0.48, fract(wid * 7.3));
      }
      float far = smoothstep(0.25, 0.6, max(fw.x / bw, fw.y / fh));
      float cover = glassy ? 0.9 : clamp(win.x * win.y * gN / (bw * fh), 0.0, 0.8) * on;
      diffuseColor.rgb = mix(col, mix(base, vec3(0.06, 0.08, 0.1), cover * 0.8), far);
      facGlow = mix(facGlow, vec3(0.25, 0.35, 0.45) * cover * 0.35 * day, far) + diffuseColor.rgb * 0.13 * day;
      winLit *= 1.0 - far * 0.5;
    }
#else

    // recess: the same point seen at the depth of the glass, and where the sun reaches it
    vec3 N = vWallN, T = vec3(N.z, 0.0, -N.x), V = normalize(vWallP - cameraPosition);
    float depth = glassy ? 0.03 : house || garage ? 0.08 : campus || brick ? 0.2 : 0.14;
    vec2 par = clamp(vec2(dot(V, T), V.y) / max(-dot(V, N), 0.12), -4.0, 4.0) * depth;
    float sunN = dot(uSunDir, N);
    vec2 sunPar = clamp(vec2(dot(uSunDir, T), uSunDir.y) / max(sunN, 0.08), -4.0, 4.0) * depth;
    vec2 hs = win * 0.5;
    vec2 q = vec2(P.x - cx, P.y - fy0 - sill - hs.y);
    vec2 off = vec2(0.0);
    float pitch = win.x + 0.18;
    off.x = (clamp(floor(q.x / pitch + gN * 0.5), 0.0, gN - 1.0) - (gN - 1.0) * 0.5) * pitch;
    q -= off;
    vec2 qg = q + par;
    float open = rect(q, hs, arched, fw) * on;
    float glass = open * rect(qg, hs, arched, fw);
    float reveal = open - glass;
    float sunlit = glass > 0.0 && sunN > 0.0 ? rect(qg + sunPar, hs, arched, fw + 0.03) : 1.0;
    vec2 fr = vec2(glassy ? 0.02 : door ? 0.1 : 0.07);
    float frame = 0.0;
    if (glass > 0.0) {
    frame = glass * (1.0 - rect(qg, hs - fr, arched, fw));
    if (spec && !door && !glassy) {
      vec2 cell = win / max(sD.xy, 1.0), g = abs(fract((qg + hs) / cell + 0.5) - 0.5) * cell;
      if (arched > 0.5 || sD.y > 1.5) frame = max(frame, glass * cov(g.y - 0.025, fw.y));
      frame = max(frame, glass * cov(g.x - 0.025, fw.x));
    } else if (!door && !glassy && !shop) {
      frame = max(frame, glass * band(qg.y, -0.03, 0.03, fw.y));
      if (mull > 0.5) {
        float cell = max(win.x / max(1.0, floor(win.x / 0.7 + 0.5)), 0.4);
        float mx = abs(fract((qg.x + hs.x) / cell + 0.5) - 0.5) * cell;
        frame = max(frame, glass * cov(mx - 0.025, fw.x));
      }
    }
    if (shop && !door) {
      frame = max(frame, glass * max(cov(abs(qg.x) - 0.03, fw.x), band(qg.y, hs.y - 0.5, hs.y - 0.44, fw.y)));
    }
    if (door && (shop || (!house && !garage && !industrial))) frame = max(frame, glass * cov(abs(qg.x) - 0.05, fw.x));
    }
    // beyond the resolution of the bays, everything settles to the wall's average
    float far = smoothstep(0.25, 0.6, max(fw.x / bw, fw.y / fh));

    // wall material; fine detail fades out before it can shimmer
    vec3 wall = base;
    float px = max(fw.x, fw.y);
    if (glass < 1.0 || far > 0.0) {   // the rest of the wall, unless this is all window
    wall *= 0.9 + 0.12 * vnoise(P * vec2(0.5, 0.25) + seed) + 0.08 * vnoise(P * 2.3 + seed);
    if (brick) {
      float row = floor(P.y / 0.075);
      vec2 bp = vec2(P.x / 0.22 + 0.5 * mod(row, 2.0), P.y / 0.075);
      float k = 1.0 - smoothstep(0.012, 0.045, px);
      vec2 bf = fract(bp);
      float mortar = 1.0 - band(bf.x, 0.05, 0.95, fw.x / 0.22 + 0.02) * band(bf.y, 0.13, 0.87, fw.y / 0.075 + 0.05);
      wall *= 1.0 + k * 0.26 * (fh2(floor(bp) + seed) - 0.5);
      wall = mix(wall, mix(wall, vec3(0.42, 0.38, 0.33), 0.35), mortar * k);
    } else if (siding) {
      float k = 1.0 - smoothstep(0.03, 0.1, px);
      float s = fract(P.y / 0.17);
      wall *= 1.0 + k * (0.05 * s - 0.28 * cov(s - 0.12, fw.y / 0.17 + 0.05));
    } else if (stone) {
      float row = floor(P.y / 0.55), k = 1.0 - smoothstep(0.05, 0.2, px);
      vec2 sp = vec2(P.x / 1.1 + 0.5 * mod(row, 2.0), P.y / 0.55), sf = fract(sp);
      float joint = 1.0 - band(sf.x, 0.012, 0.988, fw.x / 1.1) * band(sf.y, 0.025, 0.975, fw.y / 0.55);
      wall *= 1.0 + k * (0.1 * (fh2(floor(sp) + seed) - 0.5) - 0.22 * joint);
    }
    }

    // trim: stone on masonry, painted boards on houses
    vec3 trim = house || garage ? mix(vec3(0.78), base, 0.15) : brick ? vec3(0.64, 0.58, 0.48) : min(base * 1.22 + 0.03, vec3(0.85));
    if (spec) trim = s1.rgb;
    vec3 col = wall;
    float TH = house || garage ? 0.35 : min(0.7, fh * 0.2);
    if (!glassy && glass < 1.0) {
      float plinth = cov(P.y - TH, fw.y);
      col = mix(col, house || siding ? vec3(0.3, 0.29, 0.27) : campus || brick ? trim * 0.9 : wall * 0.72, plinth);
      if (house || garage) {
        float e = min(P.x, L - P.x);                               // corner boards
        if (siding) col = mix(col, trim, cov(e - 0.13, fw.x) * (1.0 - plinth) * step(1.0, L));
      } else if (spec) {
        float yt = sA.y * H;
        col = mix(col, trim, sD.z * band(P.y, yt - 0.28, yt + 0.02, fw.y));
        col *= 1.0 - 0.35 * sD.z * band(P.y, yt - 0.38, yt - 0.28, fw.y);
        float e = abs(fract(P.x / bw + 0.5) - 0.5) * bw, pw = min(0.35, bw * 0.12);
        col = mix(col, trim, s0.w * cov(e - pw, fw.x) * step(TH, P.y));
        col *= 1.0 - 0.3 * s0.w * band(e, pw, pw + 0.09, fw.x) * step(TH, P.y);
      } else if (nf > 1.5) {
        float yc = campus || p2 > 0.4 ? fh : -10.0;                // string course over the ground floor
        col = mix(col, trim, band(P.y, yc - 0.12, yc + 0.14, fw.y));
        col *= 1.0 - 0.35 * band(P.y, yc - 0.2, yc - 0.12, fw.y);
        if (p7 > 0.5 && !ribbon && bw > 2.6) {                     // pilasters between bays
          float e = abs(fract(P.x / bw + 0.5) - 0.5) * bw;
          float pil = cov(e - 0.24, fw.x) * step(TH, P.y);
          col *= 1.0 + 0.1 * pil - 0.25 * band(e, 0.24, 0.32, fw.x) * step(TH, P.y);
        }
      }
      // window surrounds
      if (!shop && !garage && on > 0.5 && abs(q.x) < hs.x * 1.8 + 0.5 && abs(q.y) < hs.y + 0.5) {
        float m = 1.0 - open;
        if (house) {
          col = mix(col, trim, rect(q, hs + 0.1, arched, fw) * m);
          if (shutter > 0.5 && !door && !paired) {
            float sh = band(abs(q.x), hs.x + 0.1, hs.x + 0.1 + win.x * 0.38, fw.x) * cov(abs(q.y) - hs.y - 0.03, fw.y);
            vec3 sc = p6 < 0.35 ? vec3(0.02, 0.05, 0.035) : p6 < 0.7 ? vec3(0.025, 0.03, 0.045) : vec3(0.12, 0.025, 0.02);
            sc *= 1.0 - 0.3 * step(0.5, fract(q.y / 0.09)) * (1.0 - smoothstep(0.02, 0.06, px));
            col = mix(col, sc, sh);
          }
        } else if (!industrial && !ribbon) {
          float lintel = spec ? step(0.5, sC.w) : step(0.25, p5);
          col = mix(col, trim * 0.95, rect(q, hs + (door ? 0.28 : spec && sC.w > 1.5 ? 0.18 : 0.0), arched, fw) * m);
          if (!door && arched < 0.5) col = mix(col, trim * 0.92, rect(q - vec2(0.0, hs.y + 0.13), vec2(hs.x + 0.15, 0.13), 0.0, fw) * lintel * m);
          if (arched > 0.5 && lintel > 0.5) col = mix(col, trim * 0.92, rect(q, hs + 0.2, 1.0, fw) * step(hs.y - hs.x, q.y) * m);
        }
        if (!door && !ribbon && (!spec || sC.w > 0.5)) {
          col = mix(col, trim, rect(q + vec2(0.0, hs.y + 0.07), vec2(hs.x + 0.14, 0.07), 0.0, fw) * m);
          col *= 1.0 - 0.4 * rect(q + vec2(0.0, hs.y + 0.19), vec2(hs.x + 0.12, 0.05), 0.0, fw + 0.03) * m;
        }
      }
      if (shop) {
        vec3 paint = p6 < 0.3 ? vec3(0.03, 0.06, 0.09) : p6 < 0.55 ? vec3(0.05, 0.09, 0.06) : p6 < 0.8 ? vec3(0.16, 0.03, 0.025) : vec3(0.04);
        float m = 1.0 - open;
        if (spec) paint = s2.rgb;
        col = mix(col, paint, rect(q, hs + 0.12, 0.0, fw) * m);
        if (!spec) col = mix(col, paint * 1.3, band(P.y, 2.75, min(3.35, fh - 0.15), fw.y));   // sign band
        if (!spec) col *= 1.0 - 0.4 * band(P.y, 2.65, 2.75, fw.y) * m;
      }
    }

    // contact darkening at the ground and under the eaves or cornice
    col *= mix(0.72, 1.0, smoothstep(-0.2, 1.1, P.y)) * mix(0.66, 1.0, smoothstep(0.0, house || garage ? 0.7 : 1.1, H - P.y));

    // the opening itself
    vec3 frameCol = house || garage ? vec3(0.75) : p6 > 0.5 ? vec3(0.05, 0.045, 0.04) : vec3(0.5, 0.48, 0.43);
    if (glassy) frameCol = vec3(0.16, 0.18, 0.2);
    if (spec) frameCol = s2.rgb;
    col = mix(col, wall * (qg.y < -hs.y ? 0.95 : 0.5), reveal);
    float wid = fh2(vec2(seed + bi * 3.0 + (off.x > 0.0 ? 1.0 : 0.0), fi + front * 31.0 + L));
    vec3 room = vec3(0.04, 0.05, 0.065);
    if (!shop && !glassy && wid < 0.55) {
      float drop = hs.y - win.y * fract(wid * 17.0) * 0.8;        // blinds pulled part-way down
      room = mix(room, vec3(0.4, 0.38, 0.33), cov(drop - qg.y, fw.y));
    }
    if (shop) room = mix(vec3(0.1, 0.075, 0.05), room, smoothstep(-hs.y, hs.y, qg.y));
    bool slab = door && (spec ? s3.w > 0.5 : house || garage || industrial);           // opaque door
    if (slab) {
      vec3 dc = garage || industrial ? vec3(0.62) : p5 < 0.3 ? vec3(0.22, 0.03, 0.025) : p5 < 0.6 ? vec3(0.03, 0.06, 0.1) : vec3(0.13, 0.07, 0.035);
      float ph = garage || industrial ? 0.53 : 0.7;
      float groove = cov(abs(fract((qg.y + hs.y) / ph + 0.5) - 0.5) * ph - 0.02, fw.y);
      if (spec) dc = s4.rgb;
      room = dc * (1.0 - 0.3 * groove);
    }
    float spandrel = glassy ? cov(P.y - fy0 - min(0.8, fh * 0.2), fw.y) : 0.0;
    float pane = glass * (1.0 - frame) * (slab ? 0.0 : 1.0);
    float day = 1.0 - 0.94 * uNight, fres = 0.0;
    if (glass > 0.0 || far > 0.0) {
    // reflections of sky and a jagged tree line, each pane tilted slightly differently
    float cosi = max(-dot(V, N), 0.0);
    fres = (glassy ? 0.45 : 0.24) + 0.6 * pow(1.0 - cosi, 3.0);
    vec3 R = reflect(V, N);
    float ry = R.y + (wid - 0.5) * 0.07 + 0.03 * (vnoise(P * 0.8) - 0.5);
    float trees = 0.06 + 0.16 * vnoise(R.xz * 7.0 + vWallP.xz * 0.03);
    vec3 refl = mix(vec3(0.5, 0.64, 0.8), vec3(0.14, 0.29, 0.62), smoothstep(0.0, 0.7, ry));
    refl = mix(vec3(0.16, 0.21, 0.22), refl, smoothstep(trees - 0.02, trees + 0.02, ry));
    vec3 inner = mix(room, vec3(0.08, 0.12, 0.16), spandrel);
    col = mix(col, inner * (slab ? 1.0 : 1.0 - fres), glass);
    col = mix(col, frameCol, frame);
    col *= 1.0 - 0.45 * glass * (1.0 - sunlit);
    if (glassy && mat == 5) {                                      // tinted glass
      vec3 gc = spec ? base : vColor.rgb, tint = gc / max(0.12, dot(gc, vec3(0.3, 0.6, 0.1)));
      refl *= mix(vec3(1.0), tint, 0.75); col = mix(col, gc * 0.3, pane * 0.6);
    }
    facGlow = refl * fres * pane * day * mix(0.75, 1.0, sunlit) * (1.0 - 0.4 * spandrel);
    }

    float cover = glassy ? 0.9 : clamp(win.x * win.y * gN / (bw * fh), 0.0, 0.8) * on;
    diffuseColor.rgb = mix(col, mix(wall, vec3(0.06, 0.08, 0.1), cover * 0.8), far);
    facGlow = mix(facGlow, vec3(0.25, 0.35, 0.45) * cover * fres * day, far);
    // bounce light, so walls facing away from the sun keep their colour
    facGlow += diffuseColor.rgb * 0.13 * day;
    winLit = pane * step(0.48, fract(wid * 7.3)) * (1.0 - spandrel) * (1.0 - far * 0.5);
#endif
  }
`;

export function facadeMaterial(night, sunDir, specs, lite) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (lite) mat.defines = { LITE: 1 };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = night;
    sh.uniforms.uSpec = specs;
    sh.uniforms.uSunDir = { value: sunDir };
    sh.vertexShader = VERT_HEAD + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_MAIN);
    snowOnTop(sh);
    sh.fragmentShader = FRAG_HEAD + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += facGlow + vec3(1.0, 0.8, 0.5) * winLit * uNight * 0.9;`);
  };
  return mat;
}

const hsl = {};
// Photo- and tag-derived colours vary wildly in exposure: pull them into a believable range.
export function wallColour(col, jitter) {
  col.getHSL(hsl, THREE.SRGBColorSpace);
  const s = Math.min(hsl.s, 0.36), l = Math.min(0.84, Math.max(0.43, hsl.l)) + jitter * 0.08;
  return col.setHSL(hsl.h, s, l, THREE.SRGBColorSpace);
}

export function wallMaterial(col, fam) {
  col.getHSL(hsl, THREE.SRGBColorSpace);
  const red = (hsl.h < 0.09 || hsl.h > 0.95) && hsl.s > 0.2 && hsl.l < 0.66;
  if (fam === FAMILY.industrial) return MATERIAL.stucco;
  if (red) return MATERIAL.brick;
  if (fam === FAMILY.house || fam === FAMILY.garage) return MATERIAL.siding;
  return hsl.l > 0.55 && hsl.s > 0.1 ? MATERIAL.stone : MATERIAL.stucco;
}
