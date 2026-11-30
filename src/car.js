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
const WHEEL_X = 0.92;
const AXLE_Z = 1.35;
// The 2 x 4.4 body is approximated by two circles along its length.
const COLLIDER_OFFSET = 1.2;
const COLLIDER_RADIUS = 1.0;
const BOUNCE = 0.3;
const LAMP_EASE = 25;
const BRAKE_GLOW = 3;
// Tyre grip: how fast sideways sliding bleeds away, per second.
const GRIP = 20;
const HANDBRAKE_GRIP = 2.5;
const GRIP_RECOVERY = 1.2;
const HANDBRAKE = 9;
const HANDBRAKE_TURN = 1.35;
// Normal full-speed cornering slips about 1.4 sideways; marks and smoke start well above that.
const SKID_SLIP = 2.5;
const SKID_LOCKED_SPEED = 3;

export function createCarState() {
  return { x: 0, z: 0, heading: 0, speed: 0, slip: 0, grip: GRIP, steer: 0, hit: null, reversing: false, braking: false, skidding: false };
}

// Arcade model: car faces +Z at heading 0; steering scales with speed so it can't spin in place.
// Velocity is `speed` along the heading plus `slip` sideways. Tyre grip bleeds slip away; the handbrake
// drops grip and sharpens steering so the nose swings ahead of the momentum: a drift.
export function stepCar(state, input, dt, halfSize, obstacles = []) {
  const throttle = input.forward - input.backward;
  const previousSpeed = state.speed;
  state.braking = previousSpeed !== 0 && (throttle * previousSpeed < 0 || Boolean(input.handbrake));
  if (throttle > 0) state.speed += (state.speed < 0 ? BRAKE : ACCEL) * dt;
  else if (throttle < 0) state.speed -= (state.speed > 0 ? BRAKE : ACCEL) * dt;
  else state.speed = Math.sign(state.speed) * Math.max(0, Math.abs(state.speed) - FRICTION * dt);
  if (input.handbrake) state.speed = Math.sign(state.speed) * Math.max(0, Math.abs(state.speed) - HANDBRAKE * dt);
  // A partial forward push (touch joystick) lowers the cap; keyboard input is always a full push.
  const cap = (input.boost ? BOOST_SPEED : MAX_SPEED) * (throttle > 0 ? Math.min(throttle, 1) : 1);
  // Releasing boost above the normal cap coasts down at friction rate instead of snapping.
  const topSpeed = Math.max(cap, previousSpeed - FRICTION * dt);
  state.speed = THREE.MathUtils.clamp(state.speed, MAX_REVERSE, topSpeed);
  // In reverse gear when backing up, and while coasting backward afterwards; a bounce off a trunk doesn't count.
  state.reversing = state.speed < 0 && (throttle < 0 || (throttle === 0 && state.reversing));

  state.steer = input.left - input.right;
  const turn = state.steer * TURN_RATE * dt * THREE.MathUtils.clamp(state.speed / MAX_SPEED, -1, 1) * (input.handbrake ? HANDBRAKE_TURN : 1);
  state.heading += turn;
  // The body turns but momentum doesn't: re-express the velocity in the new heading's frame.
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  [state.speed, state.slip] = [state.speed * cos + state.slip * sin, state.slip * cos - state.speed * sin];
  // Grip eases back after the handbrake is released, so a drift straightens out instead of snapping.
  state.grip = input.handbrake ? HANDBRAKE_GRIP : THREE.MathUtils.lerp(state.grip, GRIP, 1 - Math.exp(-GRIP_RECOVERY * dt));
  state.slip *= Math.exp(-state.grip * dt);

  // Sliding sideways, or rear wheels locked by the handbrake while still rolling.
  state.skidding = Math.abs(state.slip) > SKID_SLIP || (Boolean(input.handbrake) && Math.abs(state.speed) > SKID_LOCKED_SPEED);

  state.x += (Math.sin(state.heading) * state.speed + Math.cos(state.heading) * state.slip) * dt;
  state.z += (Math.cos(state.heading) * state.speed - Math.sin(state.heading) * state.slip) * dt;

  let hitObstacle = null;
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
      hitObstacle = o;
    }
  }
  state.hit = hitObstacle && { obstacle: hitObstacle, speed: Math.hypot(state.speed, state.slip) };
  if (hitObstacle) {
    state.speed *= -BOUNCE;
    state.slip *= -BOUNCE;
  }

  const clampedX = THREE.MathUtils.clamp(state.x, -halfSize, halfSize);
  const clampedZ = THREE.MathUtils.clamp(state.z, -halfSize, halfSize);
  if (clampedX !== state.x || clampedZ !== state.z) {
    state.speed = 0;
    state.slip = 0;
  }
  state.x = clampedX;
  state.z = clampedZ;
  return state;
}

// World-space ground points under the two rear tyres.
export function rearWheelPositions(state) {
  const sin = Math.sin(state.heading);
  const cos = Math.cos(state.heading);
  return [-WHEEL_X, WHEEL_X].map((side) => ({
    x: state.x - sin * AXLE_Z + cos * side,
    z: state.z - cos * AXLE_Z - sin * side,
  }));
}

const material = (color, extra) => new THREE.MeshStandardMaterial({ color, flatShading: true, ...extra });
const PAINT = material('#e9e9f1');
const TRIM = material('#2a2c38');
const GLASS = material('#2b2f45', { roughness: 0.3 });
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
  const reverseLamp = material('#c9ccd8', { emissive: '#ffffff', emissiveIntensity: 0 });
  const tailLamp = material('#d62828', { emissive: '#7a0000' });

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
    car.add(box(0.33, 0.14, 0.04, tailLamp, [side * 0.76, 1.0, -2.21]));
    car.add(box(0.14, 0.14, 0.04, reverseLamp, [side * 0.51, 1.0, -2.21]));
    car.add(box(0.04, 0.14, 0.25, tailLamp, [side * 1.005, 1.0, -2.05]));
    car.add(box(0.22, 0.14, 0.18, TRIM, [side * 1.0, 1.32, 0.7]));
    for (const z of [0, -1.0]) car.add(box(0.02, 0.05, 0.2, TRIM, [side * 1.005, 1.05, z]));
  }

  const tireGeometry = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.36, 8);
  const hubGeometry = new THREE.CylinderGeometry(0.27, 0.27, 0.02, 8);
  const checkerGeometry = new THREE.BoxGeometry(0.13, 0.03, 0.13);
  const wheels = [];
  const frontPivots = [];
  for (const [x, z] of [[-WHEEL_X, AXLE_Z], [WHEEL_X, AXLE_Z], [-WHEEL_X, -AXLE_Z], [WHEEL_X, -AXLE_Z]]) {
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
    const ease = 1 - Math.exp(-LAMP_EASE * dt);
    reverseLamp.emissiveIntensity = THREE.MathUtils.lerp(reverseLamp.emissiveIntensity, state.reversing ? 1 : 0, ease);
    tailLamp.emissiveIntensity = THREE.MathUtils.lerp(tailLamp.emissiveIntensity, state.braking ? BRAKE_GLOW : 1, ease);
  };

  return car;
}
