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

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: texture }));
  mesh.receiveShadow = true;
  return mesh;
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

  const ground = new THREE.Group();
  ground.add(groundMesh(size, soil, rand), tufts, pebbles);
  ground.userData = { soil, tufts, pebbles };
  return ground;
}
