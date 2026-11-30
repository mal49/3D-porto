import * as THREE from 'three';
import { PINKS } from './trees.js';

const POOL_SIZE = 400;
const GRAVITY = 3;
const MAX_FALL_SPEED = 1.2;
const AIR_DRAG = 1.5;
const SWAY = 0.8;
const GROUND_Y = 0.03;
const LINGER = 2.5;
const SHRINK = 1;
const CANOPY_LOW = 2.8;
const CANOPY_HEIGHT = 1.6;
const CANOPY_RADIUS = 1.4;

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const quaternion = new THREE.Quaternion();
const scale = new THREE.Vector3();
const matrix = new THREE.Matrix4();

function stepLeaf(leaf, dt) {
  leaf.age += dt;
  if (leaf.landedFor === null) {
    leaf.velocity.y = Math.max(leaf.velocity.y - GRAVITY * dt, -MAX_FALL_SPEED);
    const drag = Math.exp(-AIR_DRAG * dt);
    leaf.velocity.x *= drag;
    leaf.velocity.z *= drag;
    leaf.position.addScaledVector(leaf.velocity, dt);
    leaf.position.x += Math.sin(leaf.age * 3 + leaf.phase) * SWAY * dt;
    leaf.position.z += Math.cos(leaf.age * 2 + leaf.phase) * SWAY * dt;
    leaf.rotation.x += leaf.spin.x * dt;
    leaf.rotation.y += leaf.spin.y * dt;
    leaf.rotation.z += leaf.spin.z * dt;
    if (leaf.position.y <= GROUND_Y) {
      leaf.position.y = GROUND_Y;
      leaf.rotation.x = 0;
      leaf.rotation.z = 0;
      leaf.landedFor = 0;
    }
    return 1;
  }
  leaf.landedFor += dt;
  return THREE.MathUtils.clamp((LINGER + SHRINK - leaf.landedFor) / SHRINK, 0, 1);
}

// Petals shaken loose from a canopy flutter down, rest on the grass, then shrink away.
export function createLeaves() {
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.22, 0.03, 0.16),
    new THREE.MeshStandardMaterial({ flatShading: true }),
    POOL_SIZE,
  );
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  const leaves = Array.from({ length: POOL_SIZE }, (_, i) => {
    mesh.setMatrixAt(i, HIDDEN);
    mesh.setColorAt(i, PINKS[i % PINKS.length]);
    return { alive: false, position: new THREE.Vector3(), velocity: new THREE.Vector3(), rotation: new THREE.Euler(), spin: new THREE.Vector3(), phase: 0, age: 0, landedFor: null };
  });
  let next = 0;

  // shortcut: the pool recycles the oldest leaves when full, raise POOL_SIZE if bursts visibly cut off.
  mesh.userData.burst = (x, z, count) => {
    for (let i = 0; i < Math.min(count, POOL_SIZE); i++) {
      const leaf = leaves[next];
      next = (next + 1) % POOL_SIZE;
      const angle = Math.random() * Math.PI * 2;
      const radius = Math.sqrt(Math.random()) * CANOPY_RADIUS;
      leaf.position.set(x + Math.cos(angle) * radius, CANOPY_LOW + Math.random() * CANOPY_HEIGHT, z + Math.sin(angle) * radius);
      const outward = 0.5 + Math.random();
      leaf.velocity.set(Math.cos(angle) * outward, Math.random() * 0.8, Math.sin(angle) * outward);
      leaf.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      leaf.spin.set((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 8);
      leaf.phase = Math.random() * Math.PI * 2;
      leaf.age = 0;
      leaf.landedFor = null;
      leaf.alive = true;
    }
    anyAlive ||= count > 0;
  };

  let anyAlive = false;
  mesh.userData.update = (dt) => {
    if (!anyAlive) return;
    anyAlive = false;
    leaves.forEach((leaf, i) => {
      if (!leaf.alive) return;
      anyAlive = true;
      const size = stepLeaf(leaf, dt);
      if (size === 0) {
        leaf.alive = false;
        mesh.setMatrixAt(i, HIDDEN);
        return;
      }
      mesh.setMatrixAt(i, matrix.compose(leaf.position, quaternion.setFromEuler(leaf.rotation), scale.setScalar(size)));
    });
    mesh.instanceMatrix.needsUpdate = true;
  };

  mesh.userData.leaves = leaves;
  return mesh;
}
