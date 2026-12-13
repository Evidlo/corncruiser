// Seasons: the look of trees, ground and roofs. The season follows the calendar unless it is
// set in the menu (or with ?season=winter); switching is immediate. Colours and one uniform
// per material do all the work, so a season costs nothing to draw.
import * as THREE from './lib/three.module.min.js';

export const SEASONS = ['spring', 'summer', 'fall', 'winter'];
const BY_MONTH = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'fall', 'fall',
  'winter', 'winter'];
const query = new URLSearchParams(location.search);
// today, or ?date=2026-10-31 for a look at another time of year
const asked = new Date(`${query.get('date')}T12:00`);
const today = Number.isNaN(asked.getTime()) ? new Date() : asked;

/** What riders wear on their heads this month, or null for the usual helmet. */
export const HAT = { 9: 'witch', 11: 'santa' }[today.getMonth()] || null;

/** The season to show for a menu setting ('auto' or a season). */
export function seasonFor(setting) {
  const q = query.get('season');
  if (SEASONS.includes(q)) return q;
  // pages that preview building designs are compared with photos taken in leaf
  if (query.get('specs')) return 'summer';
  return SEASONS.includes(setting) ? setting : BY_MONTH[today.getMonth()];
}

const SNOW_GLSL = 'vec3(0.80, 0.84, 0.90)';
const roofSnow = { value: 0 };

/** Snow on every upward face of a vertex-coloured material; call from onBeforeCompile. */
export function snowOnTop(sh) {
  sh.uniforms.uSnow = roofSnow;
  sh.vertexShader = `uniform float uSnow;\n${sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    vColor.rgb = mix(vColor.rgb, ${SNOW_GLSL}, uSnow * smoothstep(0.3, 0.6, normal.y));`)}`;
}

// ---- ground ----
// By layer level (AREA_STYLE and ROAD_STYLE in game.js; 0 is the terrain): snow cover in
// winter, where less than 1 is patchy, and the colour in fall
const LAYERS = {
  0: { snow: 1, fall: '#b5b184' }, 1: { snow: 0.95, fall: '#bfa868' }, 2: { snow: 1, fall: '#98aa62' },
  3: { snow: 0.95, fall: '#8a8448' }, 4: { snow: 1, fall: '#86a65a' }, 5: { snow: 0.45 }, 6: { snow: 0.3 },
  6.5: { snow: 0.3 }, 7: { snow: 0.5 }, 8: { snow: 0.4 }, 9: { snow: 0.3 }, 10: { snow: 0.16 }, 11: { snow: 0.5 },
  11.5: { snow: 0.6 }, 12: { snow: 0.1 },
};
const ground = [];

/** Register a ground layer's material; its shader reads the returned uniform as uSnow. */
export function groundSeason(mat, level) {
  const snow = { value: 0 };
  const { snow: cover = 0, fall } = LAYERS[level] || {};
  const layer = { mat, snow, cover, fall, usual: mat.color.clone() };
  ground.push(layer);
  dressGround(layer);
  return snow;
}
/** Fragment code laying snow over diffuseColor, thicker where the noise `dn` is high. */
export const GROUND_SNOW = `diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOW_GLSL} * (0.94 + 0.12 * dn),
        clamp(uSnow * (1.0 + 2.5 * (dn - 0.5)) + max(0.0, uSnow - 0.7) * 2.0, 0.0, 1.0) * step(0.001, uSnow));`;

// ---- trees ----
const GREENS = ['#4f7f3a', '#5d8f40', '#3f6f35', '#6b9a48', '#567d3b', '#7a9c4a'];
const LEAVES = {
  spring: GREENS, summer: GREENS,
  fall: ['#c9822b', '#b5482a', '#d6a531', '#8f3a2a', '#a8752f', '#7f8c3c', '#cf6a2a', '#94602f'],
  winter: ['#6a5a4c', '#75665a', '#5d5046', '#7d6f62'],
};
const trees = [];

// A leafless crown within the unit sphere: limbs spreading from the top of the trunk, each
// with a few twigs. Three-sided spikes without a base, 3 triangles each.
const bareCrown = (() => {
  const pos = [], nor = [], up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
  const spike = (from, dir, len, r) => {
    const g = new THREE.ConeGeometry(r, len, 3, 1, true).toNonIndexed();
    g.translate(0, len / 2, 0);
    g.applyQuaternion(q.setFromUnitVectors(up, dir));
    g.translate(from.x, from.y, from.z);
    for (const [out, name] of [[pos, 'position'], [nor, 'normal']]) {
      const a = g.attributes[name].array;
      // the cone's tip row also yields empty triangles
      for (let i = 0; i < a.length; i += 9) {
        const p = g.attributes.position.array;
        const same = (j, k) => Math.hypot(p[j] - p[k], p[j + 1] - p[k + 1], p[j + 2] - p[k + 2]) < 1e-6;
        if (!(same(i, i + 3) || same(i + 3, i + 6) || same(i, i + 6))) out.push(...a.slice(i, i + 9));
      }
    }
    g.dispose();
  };
  const fork = new THREE.Vector3(0, -0.15, 0);
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4, lift = i === 0 ? 3 : 0.55 + 0.5 * (i % 3);
    const dir = new THREE.Vector3(Math.cos(a), lift, Math.sin(a)).normalize();
    spike(fork, dir, 1.05, 0.05);
    for (const s of [-1, 1]) {
      const at = fork.clone().addScaledVector(dir, s > 0 ? 0.4 : 0.62);
      const side = new THREE.Vector3(-Math.sin(a) * s, 0.35, Math.cos(a) * s).addScaledVector(dir, 0.8).normalize();
      spike(at, side, s > 0 ? 0.55 : 0.4, 0.028);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
})();

/** Register a mesh of tree crowns. picks: per tree, two random numbers in 0..1. */
export function treeSeason(mesh, picks) {
  const tile = { mesh, picks, leafy: mesh.geometry };
  trees.push(tile);
  dressTrees(tile);
}

// ---- switching ----
let now = 'summer';
function dressGround({ mat, snow, cover, fall, usual }) {
  snow.value = now === 'winter' ? cover : 0;
  mat.color.copy(usual);
  if (now === 'fall' && fall) mat.color.set(fall);
}
const c = new THREE.Color();
function dressTrees({ mesh, picks, leafy }) {
  const leaves = LEAVES[now];
  mesh.geometry = now === 'winter' ? bareCrown : leafy;
  for (let i = 0; i < mesh.count; i++) {
    c.set(leaves[Math.floor(picks[2 * i] * leaves.length)]).offsetHSL(0, 0, (picks[2 * i + 1] - 0.5) * 0.06);
    mesh.setColorAt(i, c);
  }
  mesh.instanceColor.needsUpdate = true;
}

/** Change everything registered, now or later, to a season; hemi is the scene's sky light. */
export function showSeason(season, hemi) {
  now = season;
  roofSnow.value = now === 'winter' ? 0.95 : 0;
  hemi.groundColor.set(now === 'winter' ? '#a9b4c2' : '#7d8a5a');   // light thrown back by the ground
  ground.forEach(dressGround);
  trees.forEach(dressTrees);
}
