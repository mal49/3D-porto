import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const BARK = new THREE.Color('#6b4226');
export const PINKS = ['#f7a8c4', '#f48fb1', '#fbc4d8', '#ec7ca5'].map((c) => new THREE.Color(c));
const UP = new THREE.Vector3(0, 1, 0);
// Two looks over one skeleton: blocky for the overhead view, detailed for the driver's seat. Cameras pick one by layer.
export const TREE_OVERHEAD_LAYER = 4;
export const TREE_DETAIL_LAYER = 5;
const BLOB_VARIANTS = 3;
const FLECKS_PER_BLOSSOM = 2;

export function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Rejection sampling: keeps trees apart and out of every clearing (the car's spawn, the billboard).
export function scatterPoints(rand, count, halfSize, minGap, clearings) {
  const points = [];
  for (let tries = 0; points.length < count && tries < count * 50; tries++) {
    const x = (rand() * 2 - 1) * halfSize;
    const z = (rand() * 2 - 1) * halfSize;
    if (clearings.some((c) => Math.hypot(c.x - x, c.z - z) < c.radius)) continue;
    if (points.some((p) => Math.hypot(p.x - x, p.z - z) < minGap)) continue;
    points.push({ x, z });
  }
  return points;
}

function addSegment(list, a, b, thickness) {
  const dir = b.clone().sub(a);
  const length = dir.length();
  const rotation = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
  const center = a.clone().add(b).multiplyScalar(0.5);
  list.push({ matrix: new THREE.Matrix4().compose(center, rotation, new THREE.Vector3(thickness, length, thickness)), color: BARK });
}

function addCluster(list, rand, center, radius, count, minSize, maxSize) {
  for (let i = 0; i < count; i++) {
    const offset = new THREE.Vector3(rand() * 2 - 1, (rand() * 2 - 1) * 0.6, rand() * 2 - 1).multiplyScalar(radius);
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler((rand() - 0.5) * 0.4, rand() * Math.PI, (rand() - 0.5) * 0.4));
    const size = minSize + rand() * (maxSize - minSize);
    list.push({
      matrix: new THREE.Matrix4().compose(center.clone().add(offset), rotation, new THREE.Vector3(size, size, size)),
      color: PINKS[Math.floor(rand() * PINKS.length)],
    });
  }
}

function buildTree(rand, wood, blossoms, petals) {
  const leanX = (rand() - 0.5) * 0.8;
  const leanZ = (rand() - 0.5) * 0.8;
  const base = new THREE.Vector3();
  const bend = new THREE.Vector3(leanX, 1.5, leanZ);
  const top = bend.clone().add(new THREE.Vector3(-leanX * 0.8 + (rand() - 0.5) * 0.4, 1.2, -leanZ * 0.8));
  addSegment(wood, base, bend, 0.42);
  addSegment(wood, bend, top, 0.32);
  addCluster(blossoms, rand, top.clone().add(new THREE.Vector3(0, 0.7, 0)), 1.2, 12, 0.55, 1.0);

  const branches = 2 + Math.floor(rand() * 2);
  for (let i = 0; i < branches; i++) {
    const angle = rand() * Math.PI * 2;
    const start = bend.clone().lerp(top, 0.3 + rand() * 0.5);
    const end = start.clone().add(new THREE.Vector3(Math.cos(angle) * 1.4, 0.5 + rand() * 0.6, Math.sin(angle) * 1.4));
    addSegment(wood, start, end, 0.16);
    addCluster(blossoms, rand, end, 0.35, 3 + Math.floor(rand() * 3), 0.22, 0.45);
  }

  for (let i = 0; i < 8; i++) {
    const angle = rand() * Math.PI * 2;
    const distance = 0.6 + rand() * 1.8;
    const position = new THREE.Vector3(Math.cos(angle) * distance, 0.02, Math.sin(angle) * distance);
    const rotation = new THREE.Quaternion().setFromAxisAngle(UP, rand() * Math.PI);
    petals.push({ matrix: new THREE.Matrix4().compose(position, rotation, new THREE.Vector3(0.18, 0.03, 0.18)), color: PINKS[i % PINKS.length] });
  }
}

function instanced(parts, castShadow, geometry = new THREE.BoxGeometry(1, 1, 1)) {
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ flatShading: true }), parts.length);
  parts.forEach(({ matrix, color }, i) => {
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, color);
  });
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

const onLayer = (layer) => (mesh) => {
  mesh.layers.set(layer);
  return mesh;
};

// A lumpy blossom clump about the size of the unit cube it stands in for; welded first so jitter never opens cracks.
function blobGeometry(rand) {
  const geometry = new THREE.IcosahedronGeometry(0.62, 1);
  geometry.deleteAttribute('normal');
  geometry.deleteAttribute('uv');
  const blob = mergeVertices(geometry);
  const position = blob.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const bulge = 0.82 + rand() * 0.36;
    position.setXYZ(i, position.getX(i) * bulge, position.getY(i) * bulge, position.getZ(i) * bulge);
  }
  blob.computeVertexNormals();
  return blob;
}

// Driver's-seat trees: the same trunks and clumps, but tapered round bark, lumpy blossoms and loose petals around them.
// They take no part in shadows: the blocky trees, with the same outline, cast those in every view.
function detailedTrees(wood, blossoms, rand) {
  const shade = (color, low, high) => color.clone().multiplyScalar(low + rand() * (high - low));
  const bark = wood.map(({ matrix, color }) => ({ matrix, color: shade(color, 0.75, 1.05) }));
  const trunks = instanced(bark, false, new THREE.CylinderGeometry(0.36, 0.5, 1, 8));

  const variants = Array.from({ length: BLOB_VARIANTS }, () => []);
  const flecks = [];
  const center = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  blossoms.forEach(({ matrix, color }, i) => {
    variants[i % BLOB_VARIANTS].push({ matrix, color: shade(color, 0.85, 1.08) });
    matrix.decompose(center, rotation, scale);
    for (let k = 0; k < FLECKS_PER_BLOSSOM; k++) {
      const out = new THREE.Vector3(rand() - 0.5, rand() - 0.3, rand() - 0.5).normalize().multiplyScalar(scale.x * (0.55 + rand() * 0.25));
      const fleck = new THREE.Matrix4().compose(
        center.clone().add(out),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * 3, rand() * 3, rand() * 3)),
        new THREE.Vector3().setScalar(0.6 + rand() * 0.8),
      );
      flecks.push({ matrix: fleck, color: shade(color, 0.95, 1.15) });
    }
  });
  const clumps = variants.map((parts) => instanced(parts, false, blobGeometry(rand)));
  const petals = instanced(flecks, false, new THREE.OctahedronGeometry(0.07, 0));
  // Seen from the seat you look up at the clumps' undersides, which the green ground light turns muddy mauve;
  // a soft pink glow keeps them blossom-coloured, like light coming through the petals.
  for (const mesh of [...clumps, petals]) {
    mesh.material.emissive.set('#7a2a4a');
    mesh.material.emissiveIntensity = 0.45;
  }

  const group = new THREE.Group();
  group.add(...[trunks, ...clumps, petals].map(onLayer(TREE_DETAIL_LAYER)));
  return group;
}

// All trees share three instanced meshes (wood, blossoms, fallen petals) to keep draw calls flat.
export function createTrees({ count, halfSize, seed = 7, clearings = [] }) {
  const rand = seededRandom(seed);
  const wood = [];
  const blossoms = [];
  const petals = [];
  const points = scatterPoints(rand, count, halfSize, 5, [{ x: 0, z: 0, radius: 8 }, ...clearings]);
  for (const { x, z } of points) {
    const parts = [wood.length, blossoms.length, petals.length];
    buildTree(rand, wood, blossoms, petals);
    const placement = new THREE.Matrix4().compose(
      new THREE.Vector3(x, 0, z),
      new THREE.Quaternion().setFromAxisAngle(UP, rand() * Math.PI * 2),
      new THREE.Vector3(1, 1, 1),
    );
    [wood, blossoms, petals].forEach((list, k) => list.slice(parts[k]).forEach((p) => p.matrix.premultiply(placement)));
  }
  const group = new THREE.Group();
  const blocky = [instanced(wood, true), instanced(blossoms, true)].map(onLayer(TREE_OVERHEAD_LAYER));
  // A separate random stream for the detail, so the layout of every existing tree stays exactly as it was.
  const detail = detailedTrees(wood, blossoms, seededRandom(seed + 100));
  group.add(...blocky, instanced(petals, false), detail);
  group.userData.detail = detail;
  // Only trunks block the car; the canopy sits above its roof. Radius covers the trunk's lean.
  group.userData.colliders = points.map(({ x, z }) => ({ x, z, radius: 0.6 }));
  return group;
}
