import * as THREE from 'three';

export const MAX_SPEED = 14;
export const BOOST_SPEED = 20;
const MAX_REVERSE = -6;
const ACCEL = 18;
const BRAKE = 30;
const FRICTION = 8;
const TURN_RATE = 2.4;
const WHEEL_RADIUS = 0.45;
const MAX_STEER_ANGLE = 0.5;
// The 2 x 4.4 body is approximated by two circles along its length.
const COLLIDER_OFFSET = 1.2;
const COLLIDER_RADIUS = 1.0;
const BOUNCE = 0.3;

export function createCarState() {
  return { x: 0, z: 0, heading: 0, speed: 0, steer: 0 };
}

// Arcade model: car faces +Z at heading 0; steering scales with speed so it can't spin in place.
export function stepCar(state, input, dt, halfSize, obstacles = []) {
  const throttle = input.forward - input.backward;
  const previousSpeed = state.speed;
  if (throttle > 0) state.speed += (state.speed < 0 ? BRAKE : ACCEL) * dt;
  else if (throttle < 0) state.speed -= (state.speed > 0 ? BRAKE : ACCEL) * dt;
  else state.speed = Math.sign(state.speed) * Math.max(0, Math.abs(state.speed) - FRICTION * dt);
  // Releasing boost above the normal cap coasts down at friction rate instead of snapping.
  const topSpeed = Math.max(input.boost ? BOOST_SPEED : MAX_SPEED, previousSpeed - FRICTION * dt);
  state.speed = THREE.MathUtils.clamp(state.speed, MAX_REVERSE, topSpeed);

  state.steer = input.left - input.right;
  state.heading += state.steer * TURN_RATE * dt * THREE.MathUtils.clamp(state.speed / MAX_SPEED, -1, 1);
  state.x += Math.sin(state.heading) * state.speed * dt;
  state.z += Math.cos(state.heading) * state.speed * dt;

  let hit = false;
  for (const offset of [COLLIDER_OFFSET, -COLLIDER_OFFSET]) {
    for (const o of obstacles) {
      const dx = state.x + Math.sin(state.heading) * offset - o.x;
      const dz = state.z + Math.cos(state.heading) * offset - o.z;
      const distance = Math.hypot(dx, dz);
      const minDistance = COLLIDER_RADIUS + o.radius;
      if (distance >= minDistance || distance === 0) continue;
      const push = (minDistance - distance) / distance;
      state.x += dx * push;
      state.z += dz * push;
      hit = true;
    }
  }
  if (hit) state.speed *= -BOUNCE;

  const clampedX = THREE.MathUtils.clamp(state.x, -halfSize, halfSize);
  const clampedZ = THREE.MathUtils.clamp(state.z, -halfSize, halfSize);
  if (clampedX !== state.x || clampedZ !== state.z) state.speed = 0;
  state.x = clampedX;
  state.z = clampedZ;
  return state;
}

const material = (color, extra) => new THREE.MeshStandardMaterial({ color, flatShading: true, ...extra });
const PAINT = material('#e9e9f1');
const TRIM = material('#2a2c38');
const GLASS = material('#2b2f45', { roughness: 0.3 });
const TAIL = material('#d62828', { emissive: '#7a0000' });
const HEAD = material('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.9 });
const PLATE = material('#9a9caa');
const TIRE = material('#24262f');
const HUB = material('#5c6070');

function mesh(geometry, mat) {
  const m = new THREE.Mesh(geometry, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function box(w, h, d, mat, [x, y, z]) {
  const m = mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

// Side-profile polygon given as [z, y] points, extruded across the car's width.
function profile(points, width, mat) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  geometry.rotateY(-Math.PI / 2);
  geometry.translate(width / 2, 0, 0);
  return mesh(geometry, mat);
}

export function createCarMesh() {
  const car = new THREE.Group();

  car.add(profile(
    [[-2.15, 0.5], [2.1, 0.5], [2.2, 0.65], [2.2, 1.0], [2.05, 1.12], [0.9, 1.22], [-2.1, 1.22], [-2.2, 1.12], [-2.2, 0.6]],
    2.0, PAINT,
  ));
  car.add(profile([[0.9, 1.2], [0.15, 1.95], [-1.75, 1.95], [-2.05, 1.2]], 1.7, PAINT));
  // Windshield + rear glass: narrower than the cabin so white A/C pillars frame it.
  car.add(profile([[0.91, 1.22], [0.25, 1.88], [-1.8, 1.88], [-2.06, 1.25]], 1.56, GLASS));
  // Side glass: inset from the slopes, slightly wider than the cabin.
  car.add(profile([[0.68, 1.3], [0.17, 1.82], [-1.68, 1.82], [-1.88, 1.3]], 1.72, GLASS));
  for (const z of [-0.5, -1.45]) car.add(box(1.74, 0.55, 0.1, PAINT, [0, 1.56, z]));

  car.add(box(2.02, 0.3, 4.42, TRIM, [0, 0.5, 0]));
  for (const z of [1.35, -1.35]) car.add(box(2.03, 0.45, 1.15, TRIM, [0, 0.75, z]));
  car.add(box(0.7, 0.12, 0.04, TRIM, [0, 0.9, 2.21]));
  car.add(box(0.12, 0.12, 0.32, TRIM, [0, 2.0, -1.5]));
  for (const z of [2.225, -2.225]) car.add(box(0.5, 0.14, 0.02, PLATE, [0, 0.55, z]));

  for (const side of [-1, 1]) {
    car.add(box(0.45, 0.1, 0.04, HEAD, [side * 0.65, 0.92, 2.21]));
    car.add(box(0.45, 0.14, 0.04, TAIL, [side * 0.7, 1.0, -2.21]));
    car.add(box(0.04, 0.14, 0.25, TAIL, [side * 1.005, 1.0, -2.05]));
    car.add(box(0.22, 0.14, 0.18, TRIM, [side * 1.0, 1.32, 0.7]));
    for (const z of [0, -1.0]) car.add(box(0.02, 0.05, 0.2, TRIM, [side * 1.005, 1.05, z]));
  }

  const tireGeometry = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.36, 8);
  const hubGeometry = new THREE.CylinderGeometry(0.27, 0.27, 0.02, 8);
  const checkerGeometry = new THREE.BoxGeometry(0.13, 0.03, 0.13);
  const wheels = [];
  const frontPivots = [];
  for (const [x, z] of [[-0.92, 1.35], [0.92, 1.35], [-0.92, -1.35], [0.92, -1.35]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, WHEEL_RADIUS, z);
    const wheel = mesh(tireGeometry, TIRE);
    wheel.rotation.z = Math.PI / 2;
    // After the z-rotation, local +Y points to world -X, so the outer face sign flips per side.
    const outer = x < 0 ? 0.19 : -0.19;
    const hub = mesh(hubGeometry, HUB);
    hub.position.y = outer;
    wheel.add(hub);
    for (const [cx, cz] of [[0.065, 0.065], [-0.065, -0.065]]) {
      const checker = mesh(checkerGeometry, TIRE);
      checker.position.set(cx, outer, cz);
      wheel.add(checker);
    }
    pivot.add(wheel);
    car.add(pivot);
    wheels.push(wheel);
    if (z > 0) frontPivots.push(pivot);
  }

  car.userData.sync = (state, dt) => {
    car.position.set(state.x, 0, state.z);
    car.rotation.y = state.heading;
    for (const wheel of wheels) wheel.rotation.x += (state.speed * dt) / WHEEL_RADIUS;
    for (const pivot of frontPivots) pivot.rotation.y = state.steer * MAX_STEER_ANGLE;
  };

  return car;
}
