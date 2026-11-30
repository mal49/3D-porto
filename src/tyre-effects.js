import * as THREE from 'three';
import { rearWheelPositions } from './car.js';

const MARK_POOL = 1200;
const MARK_LIFETIME = 12;
const MARK_WIDTH = 0.32;
const MARK_SPACING = 0.35;
const MARK_Y = 0.03;
const MARK_COLOR = new THREE.Color('#5f5a55');
const NO_MARK = new THREE.Color('#ffffff');

const SMOKE_POOL = 300;
const SMOKE_LIFETIME = 1.3;
const SMOKE_RATE = 28;
const SMOKE_SIZE = 1.1;
const SMOKE_RISE = 0.9;
const SMOKE_SPREAD = 0.7;
// Slip at which smoke reaches full thickness.
const SMOKE_FULL_SLIP = 6;

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
const quaternion = new THREE.Quaternion();
const scale = new THREE.Vector3();
const color = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

// Rubber darkens whatever ground is under it (multiply blend), and fades back to white, i.e. no effect.
export function createSkidMarks() {
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      blending: THREE.MultiplyBlending,
      premultipliedAlpha: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    MARK_POOL,
  );
  mesh.frustumCulled = false;
  for (let i = 0; i < MARK_POOL; i++) {
    mesh.setMatrixAt(i, HIDDEN);
    mesh.setColorAt(i, NO_MARK);
  }
  const ages = new Float32Array(MARK_POOL).fill(Infinity);
  let next = 0;
  let lastPoints = null;
  let live = 0;

  const lay = (from, to) => {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    position.set((from.x + to.x) / 2, MARK_Y, (from.z + to.z) / 2);
    quaternion.setFromAxisAngle(UP, Math.atan2(dx, dz));
    // shortcut: the pool recycles the oldest segment when full, raise MARK_POOL if long drifts erase their own start.
    mesh.setMatrixAt(next, matrix.compose(position, quaternion, scale.set(MARK_WIDTH, 1, Math.hypot(dx, dz))));
    if (ages[next] === Infinity) live++;
    ages[next] = 0;
    next = (next + 1) % MARK_POOL;
  };

  mesh.userData.update = (state, dt) => {
    const hadMarks = live > 0;
    for (let i = 0; hadMarks && i < MARK_POOL; i++) {
      if (ages[i] === Infinity) continue;
      ages[i] += dt;
      if (ages[i] >= MARK_LIFETIME) {
        ages[i] = Infinity;
        live--;
        mesh.setMatrixAt(i, HIDDEN);
      }
      mesh.setColorAt(i, color.lerpColors(MARK_COLOR, NO_MARK, Math.min(ages[i], MARK_LIFETIME) / MARK_LIFETIME));
    }

    const wheels = rearWheelPositions(state);
    if (!state.skidding) lastPoints = null;
    else if (!lastPoints) lastPoints = wheels;
    else if (Math.hypot(wheels[0].x - lastPoints[0].x, wheels[0].z - lastPoints[0].z) >= MARK_SPACING) {
      wheels.forEach((wheel, i) => lay(lastPoints[i], wheel));
      lastPoints = wheels;
    }
    // Nothing to fade or add: skip re-uploading 1200 instances to the GPU.
    if (!hadMarks && live === 0) return;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  };
  mesh.userData.liveCount = () => live;
  return mesh;
}

// Low-poly puffs that swell, drift up, and shrink away.
export function createTyreSmoke() {
  const mesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.5, 0),
    new THREE.MeshStandardMaterial({ color: '#ece8e0', flatShading: true }),
    SMOKE_POOL,
  );
  mesh.frustumCulled = false;
  const puffs = Array.from({ length: SMOKE_POOL }, (_, i) => {
    mesh.setMatrixAt(i, HIDDEN);
    return { age: Infinity, position: new THREE.Vector3(), velocity: new THREE.Vector3(), spin: new THREE.Euler() };
  });
  let next = 0;
  let pending = 0;
  let live = 0;

  const emit = (wheel) => {
    const puff = puffs[next];
    next = (next + 1) % SMOKE_POOL;
    if (puff.age === Infinity) live++;
    puff.age = 0;
    puff.position.set(wheel.x, 0.3, wheel.z);
    puff.velocity.set((Math.random() - 0.5) * SMOKE_SPREAD, SMOKE_RISE * (0.6 + Math.random() * 0.8), (Math.random() - 0.5) * SMOKE_SPREAD);
    puff.spin.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
  };

  mesh.userData.update = (state, dt) => {
    if (state.skidding) {
      pending += SMOKE_RATE * dt * THREE.MathUtils.clamp(Math.abs(state.slip) / SMOKE_FULL_SLIP, 0.35, 1);
      const wheels = rearWheelPositions(state);
      for (; pending >= 1; pending--) wheels.forEach(emit);
    } else {
      pending = 0;
    }
    if (live === 0) return;

    puffs.forEach((puff, i) => {
      if (puff.age === Infinity) return;
      puff.age += dt;
      if (puff.age >= SMOKE_LIFETIME) {
        puff.age = Infinity;
        live--;
        mesh.setMatrixAt(i, HIDDEN);
        return;
      }
      puff.position.addScaledVector(puff.velocity, dt);
      const size = SMOKE_SIZE * Math.sin((Math.PI * puff.age) / SMOKE_LIFETIME);
      mesh.setMatrixAt(i, matrix.compose(puff.position, quaternion.setFromEuler(puff.spin), scale.setScalar(size)));
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  mesh.userData.liveCount = () => live;
  return mesh;
}
