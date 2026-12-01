import * as THREE from 'three';

export const MAX_SPEED = 14;
export const BOOST_SPEED = 20;
const MAX_REVERSE = -6;
const ACCEL = 18;
const BRAKE = 30;
const FRICTION = 8;
const TURN_RATE = 2.4;
// Steering winds toward the input instead of snapping: 0 to full lock in 1/STEER_RATE seconds.
const STEER_RATE = 5;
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

  const steerTarget = input.left - input.right;
  state.steer += THREE.MathUtils.clamp(steerTarget - state.steer, -STEER_RATE * dt, STEER_RATE * dt);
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

// Cockpit, seen only from the driver's seat. Driver sits on the +X side (left, looking down +Z).
// Mostly self-lit: the scene's green ground bounce would otherwise tint every downward face (roof lining, pillars) olive.
const cabinMaterial = (color) => material(new THREE.Color(color).multiplyScalar(0.35), { emissive: color, emissiveIntensity: 0.7 });
const DASH = cabinMaterial('#2a2c38');
const DASH_FACE = cabinMaterial('#3a3d4c');
const CABIN_TRIM = cabinMaterial('#e4ddd0');
const HEADLINER = cabinMaterial('#d8d2c4');
const ACCENT = cabinMaterial('#ec7ca5');
const GAUGE_FACE = cabinMaterial('#fbf3e4');
const NEEDLE = cabinMaterial('#d62828');
const DRIVER_X = 0.4;
const WHEEL_CENTER = [DRIVER_X, 1.27, 0.12];
// Steering wheel turns this far (radians) at full lock, and eases there instead of snapping.
const WHEEL_TURN = 1.4;
const WHEEL_EASE = 12;
// Speedometer needle: resting at the lower left, sweeping clockwise to the lower right at boost speed.
const NEEDLE_REST = -2.3;
const NEEDLE_SWEEP = 4.6;

// Mirrors: each renders the scene from a camera looking backward into a small texture shown on its glass.
// The glass lives on its own layer, which mirror cameras never render, so a mirror can never see itself.
export const MIRROR_GLASS_LAYER = 2;
function createMirror(width, height, [x, y, z], yaw, fov) {
  const target = new THREE.WebGLRenderTarget(width, height);
  // Mirrored left to right, like real glass.
  target.texture.repeat.x = -1;
  target.texture.offset.x = 1;
  const camera = new THREE.PerspectiveCamera(fov, width / height, 0.05, 120);
  camera.position.set(x, y, z);
  camera.rotation.set(-0.04, yaw, 0, 'YXZ');
  return { camera, target };
}

function mirrorGlass({ target }, width, height, [x, y, z]) {
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height).rotateY(Math.PI),
    new THREE.MeshBasicMaterial({ map: target.texture, toneMapped: false }),
  );
  glass.position.set(x, y, z);
  glass.layers.set(MIRROR_GLASS_LAYER);
  return glass;
}

// A box stretched between two points, for pillars and struts.
function beam(from, to, thickness, mat) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const m = mesh(new THREE.BoxGeometry(thickness, a.distanceTo(b), thickness), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
  return m;
}

// Parking guides are real ground points behind the bumper, projected through the reverse camera,
// so in the picture they lie on the ground and converge into the distance like a real backup display.
const GUIDE_BANDS = [['#e04848', 0.8, 1.4], ['#f2c14e', 1.4, 2.4], ['#3fbf5f', 2.4, 4.0]];
const GUIDE_HALF_WIDTH = 0.95;
const GUIDE_TICK = 0.25;
const REAR_BUMPER_Z = -2.21;
const SCREEN_SIZE = [0.32, 0.18];
// Each band's rails are drawn in this many pieces, so they can curve with the steering.
const GUIDE_STEPS = 4;

// Where a point on the rear bumper (sideways x) will be after reversing `distance` with the current steering,
// in the car's own frame. In this driving model the heading turns by steer * TURN_RATE / MAX_SPEED per unit
// travelled, whatever the speed, so the path is an exact arc.
export function reversePath(x, distance, steer) {
  const curvature = (steer * TURN_RATE) / MAX_SPEED;
  const heading = -curvature * distance;
  const [carX, carZ] = Math.abs(curvature) < 1e-6
    ? [0, -distance]
    : [(1 - Math.cos(curvature * distance)) / curvature, -Math.sin(curvature * distance) / curvature];
  return [
    carX + x * Math.cos(heading) + REAR_BUMPER_Z * Math.sin(heading),
    carZ - x * Math.sin(heading) + REAR_BUMPER_Z * Math.cos(heading),
  ];
}

// Where a ground point in the car's frame lands on the screen, in the screen's own units.
function groundOnScreen(camera) {
  camera.updateMatrix();
  const toCamera = camera.matrix.clone().invert();
  return ([x, z]) => {
    const p = new THREE.Vector3(x, 0, z).applyMatrix4(toCamera).applyMatrix4(camera.projectionMatrix);
    return new THREE.Vector2((p.x * SCREEN_SIZE[0]) / 2, (p.y * SCREEN_SIZE[1]) / 2);
  };
}

// Cuts the segment a→b to the screen rectangle (Liang–Barsky); null when it lies wholly off screen.
// On full lock the rear corners swing wide, so the nearest rail starts just past the picture's edge.
function clipToScreen(a, b) {
  const [halfW, halfH] = [SCREEN_SIZE[0] / 2, SCREEN_SIZE[1] / 2];
  const d = new THREE.Vector2().subVectors(b, a);
  let enter = 0;
  let leave = 1;
  for (const [p, q] of [[-d.x, a.x + halfW], [d.x, halfW - a.x], [-d.y, a.y + halfH], [d.y, halfH - a.y]]) {
    if (p === 0) {
      if (q < 0) return null;
    } else if (p < 0) {
      enter = Math.max(enter, q / p);
    } else {
      leave = Math.min(leave, q / p);
    }
  }
  if (enter > leave) return null;
  return [a.clone().addScaledVector(d, enter), a.clone().addScaledVector(d, leave)];
}

// A unit-length line piece, stretched and turned to run from `a` to `b` on the screen, cut at the screen's edge.
const UNIT_LINE = new THREE.BoxGeometry(0.004, 1, 0.001);
function placeLine(mesh, a, b) {
  const clipped = clipToScreen(a, b);
  mesh.visible = clipped !== null;
  if (!clipped) return null;
  const [from, to] = clipped;
  mesh.position.set((from.x + to.x) / 2, (from.y + to.y) / 2, -0.002);
  mesh.rotation.z = Math.atan2(-(to.x - from.x), to.y - from.y);
  mesh.scale.y = from.distanceTo(to);
  return clipped;
}

// Seven-segment clock for the dash screen while the reverse camera is off. Segment spots are [x, y, direction]
// as the driver reads them; the screen faces back toward the driver, so its +x is the driver's left and x is flipped.
const SEGMENT_LAYOUT = { a: [0, 1, 'h'], b: [1, 0.5, 'v'], c: [1, -0.5, 'v'], d: [0, -1, 'h'], e: [-1, -0.5, 'v'], f: [-1, 0.5, 'v'], g: [0, 0, 'h'] };
const DIGIT_SEGMENTS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
// Digit centres from the driver's left to right: H H : M M.
const DIGIT_X = [-0.095, -0.045, 0.045, 0.095];

function dashClock() {
  const clock = new THREE.Group();
  clock.scale.setScalar(1.3);
  const lit = new THREE.MeshBasicMaterial({ color: '#fbf3e4', toneMapped: false });
  const accent = new THREE.MeshBasicMaterial({ color: '#ec7ca5', toneMapped: false });
  const digits = DIGIT_X.map((cx) => Object.fromEntries(Object.entries(SEGMENT_LAYOUT).map(([name, [sx, sy, direction]]) => {
    const horizontal = direction === 'h';
    const segment = new THREE.Mesh(new THREE.BoxGeometry(horizontal ? 0.026 : 0.005, horizontal ? 0.005 : 0.028, 0.002), lit);
    segment.position.set(-(cx + sx * 0.015), sy * 0.032, -0.004);
    clock.add(segment);
    return [name, segment];
  })));
  const colon = new THREE.Group();
  for (const y of [0.014, -0.014]) {
    const dot = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.006, 0.002), accent);
    dot.position.set(0, y, -0.004);
    colon.add(dot);
  }
  clock.add(colon);

  const show = (date) => {
    const text = `${date.getHours()}`.padStart(2, '0') + `${date.getMinutes()}`.padStart(2, '0');
    digits.forEach((segments, i) => {
      for (const [name, segment] of Object.entries(segments)) segment.visible = DIGIT_SEGMENTS[+text[i]].includes(name);
    });
    // The colon blinks once a second, like a car clock.
    colon.visible = date.getSeconds() % 2 === 0;
  };
  return { clock, show, digits, colon };
}

// Dashboard screen for the reverse camera: dark bezel, live feed only while reversing, parking guide lines on top.
function reverseScreen(reverseCamera) {
  const screen = new THREE.Group();
  screen.position.set(-0.12, 1.44, 0.48);
  // Tilted up toward the driver's eyes.
  screen.rotation.x = 0.25;
  screen.add(box(0.36, 0.22, 0.03, DASH, [0, 0, 0.016]));
  screen.add(box(0.05, 0.1, 0.06, DASH, [0, -0.13, 0.03]));

  const feed = mirrorGlass(reverseCamera, ...SCREEN_SIZE, [0, 0, 0]);
  const onScreen = groundOnScreen(reverseCamera.camera);
  // Each piece runs between two [sideways x, distance behind the bumper] spots on the reverse path.
  const pieces = [];
  for (const [color, near, far] of GUIDE_BANDS) {
    const line = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    for (const side of [-1, 1]) {
      const x = side * GUIDE_HALF_WIDTH;
      for (let step = 0; step < GUIDE_STEPS; step++) {
        const from = near + ((far - near) * step) / GUIDE_STEPS;
        const to = near + ((far - near) * (step + 1)) / GUIDE_STEPS;
        pieces.push({ mesh: new THREE.Mesh(UNIT_LINE, line), a: [x, from], b: [x, to] });
      }
      pieces.push({ mesh: new THREE.Mesh(UNIT_LINE, line), a: [x, far], b: [side * (GUIDE_HALF_WIDTH - GUIDE_TICK), far] });
    }
  }
  for (const { mesh } of pieces) feed.add(mesh);
  const nearest = GUIDE_BANDS[0][1];
  const farthest = GUIDE_BANDS.at(-1)[2];
  // Bend the guides along the path the rear corners will take with this much steering.
  const aimGuides = (steer) => {
    const toScreen = ([x, distance]) => onScreen(reversePath(x, distance, steer));
    const drawn = pieces.map(({ mesh, a, b }) => placeLine(mesh, toScreen(a), toScreen(b))).filter(Boolean);
    feed.userData.guides = {
      points: drawn.flat(),
      rails: Object.fromEntries([-1, 1].map((side) => [side, [nearest, farthest].map((d) => toScreen([side * GUIDE_HALF_WIDTH, d]))])),
      horizonY: onScreen([0, -1e4]).y,
    };
  };
  aimGuides(0);
  feed.traverse((part) => part.layers.set(MIRROR_GLASS_LAYER));
  feed.visible = false;
  screen.add(feed);
  const clock = dashClock();
  screen.add(clock.clock);
  return { screen, feed, clock, aimGuides };
}

function buildInterior(rearViewMirror, reverseCamera) {
  const interior = new THREE.Group();
  interior.name = 'interior';

  // Dashboard stays just under the windscreen line, with a gauge binnacle in front of the driver.
  interior.add(box(1.66, 0.2, 0.38, DASH, [0, 1.23, 0.59]));
  interior.add(box(1.66, 0.3, 0.1, DASH_FACE, [0, 1.0, 0.45]));
  interior.add(box(0.5, 0.16, 0.18, DASH, [DRIVER_X, 1.4, 0.5]));

  const gauge = new THREE.Group();
  gauge.position.set(DRIVER_X, 1.4, 0.4);
  gauge.add(mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.012, 16).rotateX(Math.PI / 2), GAUGE_FACE));
  const TICKS = 8;
  for (let i = 0; i <= TICKS; i++) {
    const angle = NEEDLE_REST + (NEEDLE_SWEEP * i) / TICKS;
    const tick = box(0.006, 0.02, 0.004, i === TICKS ? ACCENT : DASH, [-Math.sin(angle) * 0.07, Math.cos(angle) * 0.07, -0.008]);
    tick.rotation.z = angle;
    gauge.add(tick);
  }
  const needle = new THREE.Group();
  needle.position.z = -0.01;
  needle.rotation.z = NEEDLE_REST;
  needle.add(box(0.01, 0.075, 0.005, NEEDLE, [0, 0.03, 0]));
  gauge.add(needle);
  interior.add(gauge);

  // Steering wheel on a tilted column; the inner group spins with the steering.
  interior.add(beam([DRIVER_X, 1.12, 0.45], WHEEL_CENTER, 0.05, DASH));
  const column = new THREE.Group();
  column.position.set(...WHEEL_CENTER);
  // Face the driver's chest: the top of the rim leans toward the windscreen, as on a real column.
  column.rotation.x = 0.58;
  const wheel = new THREE.Group();
  wheel.add(mesh(new THREE.TorusGeometry(0.18, 0.022, 8, 28), DASH));
  for (const angle of [Math.PI / 2, Math.PI + 0.35, -0.35]) {
    wheel.add(beam([0, 0, 0], [Math.cos(angle) * 0.17, -Math.sin(angle) * 0.17, 0], 0.03, DASH));
  }
  wheel.add(mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 12).rotateX(Math.PI / 2), DASH_FACE));
  wheel.add(mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.01, 12).rotateX(Math.PI / 2).translate(0, 0, -0.022), ACCENT));
  column.add(wheel);
  interior.add(column);

  // Cabin frame from the inside: A-pillars, windscreen header, roof lining, door panels and sills, floor.
  for (const side of [-1, 1]) {
    interior.add(beam([side * 0.8, 1.22, 0.9], [side * 0.78, 1.95, 0.15], 0.09, CABIN_TRIM));
    interior.add(box(0.04, 0.32, 2.6, CABIN_TRIM, [side * 0.84, 1.08, -0.4]));
    interior.add(box(0.1, 0.04, 2.6, DASH, [side * 0.82, 1.24, -0.4]));
  }
  interior.add(box(1.6, 0.06, 0.08, CABIN_TRIM, [0, 1.92, 0.18]));
  interior.add(box(1.7, 0.03, 1.95, HEADLINER, [0, 1.93, -0.8]));
  interior.add(box(1.7, 0.04, 2.8, DASH, [0, 0.82, -0.4]));

  // Rear-view mirror hanging from the header.
  interior.add(box(0.02, 0.08, 0.02, DASH, [0, 1.87, 0.22]));
  interior.add(box(0.24, 0.065, 0.03, DASH, [0, 1.81, 0.22]));
  interior.add(mirrorGlass(rearViewMirror, 0.22, 0.055, [0, 1.81, 0.204]));
  const { screen, feed: reverseFeed, clock, aimGuides } = reverseScreen(reverseCamera);
  interior.add(screen);

  // Centre console and gear stick.
  interior.add(box(0.28, 0.2, 0.8, DASH_FACE, [0, 1.0, 0.0]));
  interior.add(beam([0, 1.1, 0.1], [0, 1.24, 0.06], 0.025, DASH));
  interior.add(mesh(new THREE.IcosahedronGeometry(0.04, 0), ACCENT).translateY(1.26).translateZ(0.06));

  // Glass casts sun shadows, so a shadowed cabin would be pitch dark; light it evenly instead.
  interior.traverse((part) => {
    part.castShadow = false;
    part.receiveShadow = false;
  });
  interior.visible = false;
  interior.userData = { wheel, needle, reverseFeed, clock };
  return { interior, wheel, needle, reverseFeed, clock, aimGuides };
}

// `paint` recolours the body, e.g. for the intro's police cars.
export function createCarMesh({ paint = PAINT } = {}) {
  const car = new THREE.Group();
  const rearViewMirror = createMirror(256, 64, [0, 1.81, 0.2], 0, 14);
  // Wide-angle reverse camera above the number plate, tilted down at the ground behind.
  const reverseCamera = createMirror(256, 144, [0, 1.0, -2.28], 0, 75);
  reverseCamera.camera.rotation.x = -0.35;
  const sideMirrors = [1, -1].map((side) => ({ side, ...createMirror(128, 96, [side * 1.02, 1.32, 0.6], -0.25 * side, 30) }));
  const reverseLamp = material('#c9ccd8', { emissive: '#ffffff', emissiveIntensity: 0 });
  const tailLamp = material('#d62828', { emissive: '#7a0000' });

  car.add(profile(
    [[-2.15, 0.5], [2.1, 0.5], [2.2, 0.65], [2.2, 1.0], [2.05, 1.12], [0.9, 1.22], [-2.1, 1.22], [-2.2, 1.12], [-2.2, 0.6]],
    2.0, paint,
  ));
  car.add(profile([[0.9, 1.2], [0.15, 1.95], [-1.75, 1.95], [-2.05, 1.2]], 1.7, paint));
  // Windshield + rear glass: narrower than the cabin so white A/C pillars frame it.
  car.add(profile([[0.91, 1.22], [0.25, 1.88], [-1.8, 1.88], [-2.06, 1.25]], 1.56, GLASS));
  // Side glass: inset from the slopes, slightly wider than the cabin.
  car.add(profile([[0.68, 1.3], [0.17, 1.82], [-1.68, 1.82], [-1.88, 1.3]], 1.72, GLASS));
  // Window pillars, modelled as bars across the cabin: fine from outside, but from the seat they wall off the rear view.
  const cabinBars = [-0.5, -1.45].map((z) => box(1.74, 0.55, 0.1, paint, [0, 1.56, z]));
  car.add(...cabinBars);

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
    car.add(mirrorGlass(sideMirrors.find((m) => m.side === side), 0.18, 0.11, [side * 1.0, 1.32, 0.605]));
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

  const { interior, wheel: steeringWheel, needle, reverseFeed, clock, aimGuides } = buildInterior(rearViewMirror, reverseCamera);
  let aimedSteer = 0;
  car.add(interior);
  car.userData.interior = interior;
  const mirrors = [rearViewMirror, ...sideMirrors];
  car.add(reverseCamera.camera);
  car.userData.reverseCamera = reverseCamera;
  for (const { camera } of mirrors) car.add(camera);
  car.userData.mirrors = mirrors;
  // Driver's seat on/off: shows the cockpit and clears the cabin bars out of the rear-view mirror.
  car.userData.setCockpit = (on) => {
    interior.visible = on;
    for (const bar of cabinBars) bar.visible = !on;
  };

  // `now` is only passed by tests; the game shows the real local time.
  car.userData.sync = (state, dt, now = new Date()) => {
    car.position.set(state.x, 0, state.z);
    car.rotation.y = state.heading;
    for (const wheel of wheels) wheel.rotation.x += (state.speed * dt) / WHEEL_RADIUS;
    for (const pivot of frontPivots) pivot.rotation.y = state.steer * MAX_STEER_ANGLE;
    const ease = 1 - Math.exp(-LAMP_EASE * dt);
    reverseLamp.emissiveIntensity = THREE.MathUtils.lerp(reverseLamp.emissiveIntensity, state.reversing ? 1 : 0, ease);
    tailLamp.emissiveIntensity = THREE.MathUtils.lerp(tailLamp.emissiveIntensity, state.braking ? BRAKE_GLOW : 1, ease);
    if (!interior.visible) return;
    reverseFeed.visible = state.reversing;
    // Re-aim the parking guides only when the steering has actually moved.
    if (state.reversing && Math.abs(state.steer - aimedSteer) > 0.005) {
      aimGuides(state.steer);
      aimedSteer = state.steer;
    }
    // The screen shows the clock whenever the reverse camera is off.
    clock.clock.visible = !state.reversing;
    if (clock.clock.visible) clock.show(now);
    // Seen from the seat, a positive spin is clockwise: steering right (steer < 0) turns the wheel clockwise.
    steeringWheel.rotation.z = THREE.MathUtils.lerp(steeringWheel.rotation.z, -state.steer * WHEEL_TURN, 1 - Math.exp(-WHEEL_EASE * dt));
    needle.rotation.z = NEEDLE_REST + NEEDLE_SWEEP * Math.min(Math.abs(state.speed) / BOOST_SPEED, 1);
  };

  return car;
}
