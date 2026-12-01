import * as THREE from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from './trees.js';

const GRASS = ['#a7c957', '#9fc24f', '#b0cf62'].map((c) => new THREE.Color(c));
const WORN = ['#bdb96a', '#c4b974'].map((c) => new THREE.Color(c));
const DIRT = ['#c9a26b', '#bf9660', '#d1ad78'].map((c) => new THREE.Color(c));
const TUFT_COLORS = ['#7fa843', '#8db650', '#6f9a3a'].map((c) => new THREE.Color(c));
const PEBBLE_COLORS = ['#a08d78', '#8f7f6d', '#b4a48f'].map((c) => new THREE.Color(c));
const DIRT_LEVEL = 0.35;
const WORN_LEVEL = 0.2;
const TILE = 1;
// 16 texels across each 1-unit tile keeps the triangle edges crisp at the closest zoom (a 10 MB texture).
const TEXELS_PER_TILE = 16;
const TUFTS = 1400;
const PEBBLES = 350;
// Driver's-seat detail: dense grass and small stones, only drawn when the camera is down at ground level.
const BLADES = 40000;
const DETAIL_PEBBLES = 2500;
const BLADE_COLORS = ['#8fbf4a', '#9ccc55', '#7fae3f', '#a8d062'].map((c) => new THREE.Color(c));
// Fine grit on the ground surface: one tile of noise per GRAIN_TILE world units.
const GRAIN_TILE = 2;
// Blades shrink away between these distances from the camera, so the grass edge never pops; tufts carry on beyond.
const GRASS_FADE_START = 28;
const GRASS_FADE_END = 40;
// Detail is split into square chunks; off-screen chunks are skipped by frustum culling, far ones by distance.
// A chunk is dropped only once every blade in it has faded out: fade end plus half the chunk's diagonal.
const DETAIL_CHUNK = 10;
const DETAIL_DRAW_DISTANCE = GRASS_FADE_END + DETAIL_CHUNK * 0.75;
// Only the driver's camera renders this layer, so the mirrors and the overhead view never pay for it.
export const GROUND_DETAIL_LAYER = 3;

// Two octaves of simplex noise: broad dirt patches with ragged edges.
export function createSoil(seed) {
  const noise = new SimplexNoise({ random: seededRandom(seed) });
  return (x, z) => {
    const n = 0.7 * noise.noise(x / 18, z / 18) + 0.3 * noise.noise(x / 6, z / 6);
    if (n > DIRT_LEVEL) return 'dirt';
    return n > WORN_LEVEL ? 'worn' : 'grass';
  };
}

const pick = (rand, list) => list[Math.floor(rand() * list.length)];

// The faceted look is painted once into a texture on a single quad: 20k flat-colored triangles cost
// far more to draw every frame than one textured quad with the same pattern.
function groundMesh(size, soil, rand) {
  const tiles = size / TILE;
  const tileColors = [];
  for (let j = 0; j < tiles; j++) {
    for (let i = 0; i < tiles; i++) {
      // Each tile splits along its diagonal into two triangles, colored by the soil under each centroid.
      tileColors.push([1 / 3, 2 / 3].map((f) => {
        const kind = soil(-size / 2 + (i + f) * TILE, -size / 2 + (j + f) * TILE);
        return pick(rand, kind === 'dirt' ? DIRT : kind === 'worn' ? WORN : GRASS).getRGB(new THREE.Color(), THREE.SRGBColorSpace);
      }));
    }
  }

  const texels = tiles * TEXELS_PER_TILE;
  const data = new Uint8Array(texels * texels * 4);
  for (let row = 0; row < texels; row++) {
    // DataTexture row 0 is v = 0, which the flattened plane puts at +z.
    const tz = (texels - 1 - row + 0.5) / TEXELS_PER_TILE;
    const j = Math.floor(tz);
    for (let col = 0; col < texels; col++) {
      const tx = (col + 0.5) / TEXELS_PER_TILE;
      const i = Math.floor(tx);
      const color = tileColors[j * tiles + i][tx - i + (tz - j) < 1 ? 0 : 1];
      const k = (row * texels + col) * 4;
      data[k] = color.r * 255;
      data[k + 1] = color.g * 255;
      data[k + 2] = color.b * 255;
      data[k + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, texels, texels);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  const material = new THREE.MeshStandardMaterial({ map: texture, bumpMap: grainTexture(size), bumpScale: 1.5 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), material);
  mesh.receiveShadow = true;
  return mesh;
}

// Tileable white noise used as a bump map: gritty up close, averaged away by mipmaps from overhead.
function grainTexture(size) {
  const N = 128;
  const rand = seededRandom(5);
  const data = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    data.fill(110 + rand() * 90, i * 4, i * 4 + 3);
    data[i * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, N, N);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(size / GRAIN_TILE, size / GRAIN_TILE);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// One tapered blade, 1 unit tall before scaling: a narrow quad to mid-height and a tip leaning slightly forward.
function bladeGeometry() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.025, 0, 0, 0.025, 0, 0, -0.015, 0.5, 0.02, 0.015, 0.5, 0.02, 0, 1, 0.08,
  ], 3));
  // Lit as if facing up, like the ground they grow from: true blade normals flicker dark as blades turn.
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 5 }, () => [0, 1, 0]).flat(), 3));
  // Darker at the root, light at the tip.
  geometry.setAttribute('color', new THREE.Float32BufferAttribute([0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 0.85, 0.85, 0.85, 0.85, 0.85, 0.85, 1, 1, 1], 3));
  // Both windings, so the blade shows from either side with the same upward lighting (DoubleSide would flip the normal).
  geometry.setIndex([0, 1, 3, 0, 3, 2, 2, 3, 4, 3, 1, 0, 2, 3, 0, 4, 3, 2]);
  return geometry;
}

function windyGrassMaterial(windTime) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.windTime = windTime;
    shader.vertexShader = `uniform float windTime;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      // Sway grows with height; the phase drifts across the field so neighbouring blades move slightly out of step.
      vec3 bladeRoot = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      float windPhase = windTime * 1.8 + bladeRoot.x * 0.35 + bladeRoot.z * 0.27;
      float bend = position.y * position.y;
      transformed *= 1.0 - smoothstep(${GRASS_FADE_START.toFixed(1)}, ${GRASS_FADE_END.toFixed(1)}, distance(bladeRoot.xz, cameraPosition.xz));
      transformed.x += sin(windPhase) * 0.18 * bend;
      transformed.z += sin(windPhase * 0.7 + 1.3) * 0.1 * bend;`);
  };
  return material;
}

function tuftGeometry() {
  const blades = [[0, 0.5, 0], [0.12, 0.38, 0.25], [-0.12, 0.42, -0.3]].map(([x, h, tilt]) =>
    new THREE.ConeGeometry(0.07, h, 3, 1, true).translate(0, h / 2, 0).rotateZ(tilt).translate(x, 0, 0));
  return mergeGeometries(blades);
}

// Rejection-samples `count` spots on the wanted soil and returns an instanced mesh of them.
function scatter(geometry, material, count, size, soil, wanted, rand, colors, place) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const matrix = new THREE.Matrix4();
  const spots = [];
  for (let tries = 0; spots.length < count && tries < count * 30; tries++) {
    const x = (rand() - 0.5) * size;
    const z = (rand() - 0.5) * size;
    if (soil(x, z) === wanted) spots.push({ x, z });
  }
  spots.forEach(({ x, z }, i) => {
    mesh.setMatrixAt(i, place(matrix, x, z));
    mesh.setColorAt(i, pick(rand, colors));
  });
  mesh.count = spots.length;
  mesh.receiveShadow = true;
  mesh.userData.spots = spots;
  return mesh;
}

// Splits an instanced mesh into square chunks, keeping each instance's transform and colour.
function chunked(source, size) {
  const buckets = new Map();
  source.userData.spots.forEach(({ x, z }, index) => {
    const key = `${Math.floor((x + size / 2) / DETAIL_CHUNK)},${Math.floor((z + size / 2) / DETAIL_CHUNK)}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(index);
  });
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  const group = new THREE.Group();
  for (const [key, indices] of buckets) {
    const mesh = new THREE.InstancedMesh(source.geometry, source.material, indices.length);
    indices.forEach((from, to) => {
      source.getMatrixAt(from, matrix);
      mesh.setMatrixAt(to, matrix);
      source.getColorAt(from, color);
      mesh.setColorAt(to, color);
    });
    mesh.receiveShadow = true;
    mesh.layers.set(GROUND_DETAIL_LAYER);
    mesh.computeBoundingSphere();
    const [i, j] = key.split(',').map(Number);
    mesh.userData.center = new THREE.Vector3(-size / 2 + (i + 0.5) * DETAIL_CHUNK, 0, -size / 2 + (j + 0.5) * DETAIL_CHUNK);
    group.add(mesh);
  }
  group.userData.spots = source.userData.spots;
  return group;
}

export function createGround({ size, seed = 11 }) {
  const rand = seededRandom(seed);
  const soil = createSoil(seed);
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const position = new THREE.Vector3();
  const spin = (r) => quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r);

  const tufts = scatter(tuftGeometry(), new THREE.MeshStandardMaterial({ flatShading: true }), TUFTS, size, soil, 'grass', rand, TUFT_COLORS,
    (m, x, z) => m.compose(position.set(x, 0, z), spin(rand() * Math.PI * 2), scale.setScalar(0.7 + rand() * 0.6)));
  const pebbles = scatter(new THREE.IcosahedronGeometry(0.18, 0), new THREE.MeshStandardMaterial({ flatShading: true }), PEBBLES, size, soil, 'dirt', rand, PEBBLE_COLORS,
    (m, x, z) => m.compose(position.set(x, 0.03, z), spin(rand() * Math.PI * 2), scale.set(0.6 + rand() * 0.8, 0.35 + rand() * 0.3, 0.6 + rand() * 0.8)));

  // Its own random stream, so adding detail never moves the existing tufts and pebbles.
  const detailRand = seededRandom(seed + 1);
  const windTime = { value: 0 };
  const blades = chunked(scatter(bladeGeometry(), windyGrassMaterial(windTime), BLADES, size, soil, 'grass', detailRand, BLADE_COLORS,
    (m, x, z) => m.compose(
      position.set(x, 0, z),
      spin(detailRand() * Math.PI * 2),
      scale.set(0.8 + detailRand() * 0.7, 0.3 + detailRand() * 0.45, 1),
    )), size);
  const stones = chunked(scatter(new THREE.IcosahedronGeometry(0.07, 0), new THREE.MeshStandardMaterial({ flatShading: true }), DETAIL_PEBBLES, size, soil, 'dirt', detailRand, PEBBLE_COLORS,
    (m, x, z) => m.compose(position.set(x, 0.01, z), spin(detailRand() * Math.PI * 2), scale.set(0.5 + detailRand(), 0.3 + detailRand() * 0.4, 0.5 + detailRand()))), size);
  const detail = new THREE.Group();
  detail.add(blades, stones);
  detail.visible = false;

  const ground = new THREE.Group();
  ground.add(groundMesh(size, soil, rand), tufts, pebbles, detail);
  // Draw only the detail chunks near the viewer; frustum culling then drops the ones behind.
  const updateDetail = (viewer) => {
    for (const chunk of [...blades.children, ...stones.children]) {
      chunk.visible = chunk.userData.center.distanceTo(viewer) < DETAIL_DRAW_DISTANCE;
    }
  };
  ground.userData = { soil, tufts, pebbles, detail, blades, stones, windTime, updateDetail };
  return ground;
}
