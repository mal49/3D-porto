import * as THREE from 'three';
import { ease } from './view-transition.js';
import { createCarState, stepCar, MAX_SPEED } from './car.js';
import { driveToward } from './touch-drive.js';

// A 60 second camera-cut intro over the live scene, rendered to video by scripts/record-intro.mjs.
// A drone flyover, a fast run of two-second cuts, police lights at 22.4 s, the chase, a crash and explosion at 41.6 s,
// a drone pull-up and the title. Shots start on the music's 2 s bars, so every cut lands on a downbeat. Each shot
// places the cars, scripts their input and moves the camera.
export const INTRO_SECONDS = 60;
export const SIRENS_ON = 22.4;
export const EXPLOSION_AT = 41.6;
// Every cut in the chase, for the sound of air rushing past the lens.
export const CHASE_CUTS = [24, 26, 28, 30, 32, 34, 36, 38, 40];
const CRASH_SHOT = 40;
const CHASE_SPEED = 17;
const BILLBOARD_PANEL_Y = 7.5;
const PETAL_EVERY = 0.3;
const IDLE = { forward: 0, backward: 0, left: 0, right: 0, boost: 0, handbrake: 0 };
const drive = (keys) => ({ ...IDLE, ...keys });
const cruise = (state, speed) => drive({ forward: state.speed < speed ? 1 : 0, boost: speed > MAX_SPEED ? 1 : 0 });

// Voice-over lines: when each starts, and its span in assets/intro-voice/<voice>.mp3 (one take, split on its pauses).
export const NARRATION = [
  { at: 0.4, voice: 'narration', from: 0, to: 3.11, text: 'Every spring, the cherry blossoms come back.' },
  { at: 3.9, voice: 'narration', from: 4.35, to: 7.35, text: 'And every spring… I drive straight through them.' },
  { at: 8.3, voice: 'narration', from: 8.51, to: 13.32, text: 'Meet the car. No airbags. No insurance. No fucking chill.' },
  { at: 13.2, voice: 'ai-credit', from: 0, to: 8.31, text: 'Every line of code… written by hand. The AI’s hand. I just typed “make it cooler”… and took all the credit.' },
  // Right as the police lights burst on.
  { at: 22.2, voice: 'narration', from: 21.51, to: 24.83, text: 'Of course… the cops showed up. They always do.' },
  { at: 32.2, voice: 'narration', from: 25.78, to: 27.62, text: 'Officer… I can explain.' },
  { at: 36.3, voice: 'floor-it', from: 0, to: 2.56, text: 'On second thought… floor it.' },
  { at: 42.2, voice: 'narration', from: 31.07, to: 32.59, text: 'Well… shit.' },
  { at: 43.8, voice: 'narration', from: 33.47, to: 37.96, text: 'Relax. The cop’s fine. The tree, however… is fucked.' },
  // "Anyway…" lands in the half second the music drops out at 48.25 s, as the billboard turns into the advert.
  { at: 48.35, voice: 'ad', from: 0, to: 7.62, text: 'Anyway… I also build websites and systems for people. DM me, or go to nekolabz.my' },
  { at: 56.4, voice: 'narration', from: 42.12, to: 43.44, text: 'Welcome to my world.' },
  { at: 58.3, voice: 'narration', from: 44.42, to: 45.6, text: 'Mind the trees.' },
];
export const narrationAt = (t) => NARRATION.findLastIndex((line) => t >= line.at && t < line.at + line.to - line.from);

function place(state, [x, z], heading, speed = 0) {
  Object.assign(state, { x, z, heading, speed, slip: 0, steer: 0, hit: null, reversing: false, braking: false, skidding: false });
}

// A point in a frame on the ground (a car, a lane, the crash course): `ahead` along its heading, `side` across it.
const inFrame = ({ x, z, heading }, ahead, side, y, target) =>
  target.set(
    x + Math.sin(heading) * ahead + Math.cos(heading) * side,
    y,
    z + Math.cos(heading) * ahead - Math.sin(heading) * side,
  );
const groundAt = (frame, ahead, side = 0) => [
  frame.x + Math.sin(frame.heading) * ahead + Math.cos(frame.heading) * side,
  frame.z + Math.cos(frame.heading) * ahead - Math.sin(frame.heading) * side,
];

// Is the line from `from` to `to` metres along a frame (offset `side`) inside the world and clear of obstacles?
function clearAlong(frame, side, from, to, obstacles, edge, clearance, skip = null) {
  for (let d = from; d <= to; d++) {
    const [px, pz] = groundAt(frame, d, side);
    if (Math.abs(px) > edge || Math.abs(pz) > edge) return false;
    if (obstacles.some((o) => o !== skip && Math.hypot(o.x - px, o.z - pz) < o.radius + clearance)) return false;
  }
  return true;
}

// Longest straight runs that keep the car's body clear of every obstacle and of the world's edge.
export function findLanes(obstacles, halfSize, { step = 4, clearance = 1.8, maxLength = 70 } = {}) {
  const lanes = [];
  const edge = halfSize - 3;
  for (let x = -edge; x <= edge; x += step) {
    for (let z = -edge; z <= edge; z += step) {
      for (let k = 0; k < 16; k++) {
        const lane = { x, z, heading: (k * Math.PI) / 8, length: 0 };
        while (lane.length < maxLength && clearAlong(lane, 0, lane.length, lane.length, obstacles, edge, clearance)) lane.length++;
        lanes.push(lane);
      }
    }
  }
  return lanes.sort((a, b) => b.length - a.length);
}

// Long lanes that differ in direction or place, so consecutive driving shots don't show the same trees.
function pickLanes(lanes, count) {
  const picked = [];
  for (const lane of lanes) {
    const distinct = (p) => Math.abs(Math.cos(p.heading - lane.heading)) < 0.9 || Math.hypot(p.x - lane.x, p.z - lane.z) > 24;
    if (picked.every(distinct)) picked.push(lane);
    if (picked.length === count) break;
  }
  return picked;
}

// A tree the lead police car can drive straight into, with a parallel line beside it the others can take past it.
export function findCrashCourse(trees, obstacles, halfSize, { approach = 40, beyond = 24, offset = 4.5, clearance = 1.8, avoid = null } = {}) {
  const edge = halfSize - 3;
  for (const tree of trees) {
    if (tree === avoid) continue;
    for (let k = 0; k < 16; k++) {
      const course = { x: tree.x, z: tree.z, heading: (k * Math.PI) / 8 };
      if (!clearAlong(course, 0, -approach, -3, obstacles, edge, clearance, tree)) continue;
      const side = [offset, -offset].find((s) => clearAlong(course, s, -approach, beyond, obstacles, edge, clearance));
      if (side) return { ...course, tree, side };
    }
  }
  return null;
}

export function createShots({ trees, obstacles, halfSize, billboard, leaves }) {
  const [launchLane, trackLane, seatLane, skimLane, ...chaseLanes] = pickLanes(findLanes(obstacles, halfSize), 9);
  const tree = trees.reduce((a, b) => (Math.hypot(a.x, a.z) < Math.hypot(b.x, b.z) ? a : b));
  const crash = findCrashCourse(trees, obstacles, halfSize, { avoid: tree });
  const towardTree = Math.atan2(tree.x, tree.z);
  const look = new THREE.Vector3();
  const from = new THREE.Vector3();
  const billboardTop = new THREE.Vector3(billboard.x, BILLBOARD_PANEL_Y, billboard.z);
  // What the lens focuses on; `aperture` is blur per metre away from it, so the subject (about ±1 m) stays sharp.
  const focus = new THREE.Vector3();
  const onCar = (state) => focus.set(state.x, 0.9, state.z);
  let lastPetals = -1;
  const petals = (local) => {
    const burst = Math.floor(local / PETAL_EVERY);
    if (burst !== lastPetals) leaves.userData.burst(tree.x, tree.z, 8);
    lastPetals = burst;
  };
  const parkedAtHome = (state) => place(state, [0, 0], towardTree);
  // A car driving down a lane from `ahead` metres along it.
  const onLane = (lane, speed, ahead = 0) => (state) => place(state, groundAt(lane, ahead), lane.heading, speed);

  // Chase: the player ahead, two police cars behind, all flat out down a lane.
  const convoy = (lane) => (state, [lead, tail]) => {
    place(state, groundAt(lane, 26), lane.heading, CHASE_SPEED);
    place(lead.state, groundAt(lane, 15), lane.heading, CHASE_SPEED);
    place(tail.state, groundAt(lane, 5), lane.heading, CHASE_SPEED - 0.5);
    lead.visible = tail.visible = true;
  };
  const chase = (start, lane, frame, extra = {}) => ({
    start, driverness: 0.5, fov: 55, aperture: 0.002, subject: onCar, pursuit: true, shake: 0.05, ...extra,
    enter: convoy(lane),
    frame: (u, state, cam, local, cops) => {
      frame(u, state, cam, cops);
      return cruise(state, CHASE_SPEED);
    },
  });

  // The crash course, in metres along it from the tree; the player and the second car take the line beside it.
  const crashFrame = { x: crash.x, z: crash.z, heading: crash.heading };
  const crashLocal = EXPLOSION_AT - CRASH_SHOT;

  return [
    {
      // Drone flyover: high across the blossom field, banking and diving down onto the parked car.
      start: 0, driverness: 0.5, fov: 50, aperture: 0.0006, subject: onCar,
      enter: parkedAtHome,
      frame: (u, state, cam) => {
        const e = ease(u);
        inFrame(state, 42, 20, 28, cam.position).lerp(inFrame(state, 9, 4, 3, from), e);
        cam.lookAt(look.set(state.x, 0, state.z));
        cam.rotateZ(0.15 * (1 - e));
      },
    },
    {
      // Ground level in the grass, rising under a blossom tree as petals fall in slow motion.
      start: 4, driverness: 1, fov: 42, timeScale: 0.5, aperture: 0.003,
      subject: () => focus.set(tree.x, 3, tree.z),
      enter: parkedAtHome,
      frame: (u, state, cam, local) => {
        inFrame(state, 3 + 2 * u, 2.2, 0.25 + 0.8 * ease(u), cam.position);
        cam.lookAt(look.set(tree.x, 2.6 + 0.8 * u, tree.z));
        petals(local);
      },
    },
    {
      // A fast swing round the parked car.
      start: 6, driverness: 1, fov: 34, aperture: 0.004, subject: onCar,
      enter: parkedAtHome,
      frame: (u, state, cam) => {
        const angle = 2 + 1.5 * ease(u);
        inFrame(state, Math.cos(angle) * (6.5 - u), Math.sin(angle) * (6.5 - u), 0.7, cam.position);
        cam.lookAt(look.set(state.x, 0.8, state.z));
      },
    },
    {
      // The drop: launches toward a camera low beside the lane, which whips round as it passes.
      start: 8, driverness: 0.5, fov: 50, flash: true, aperture: 0.002, subject: onCar, shake: 0.03,
      enter: onLane(launchLane, 6),
      frame: (u, state, cam) => {
        inFrame(launchLane, 13, 2.6, 0.45, cam.position);
        cam.lookAt(look.set(state.x, 0.7, state.z));
        return drive({ forward: 1, boost: 1 });
      },
    },
    {
      // Tracking alongside at speed, the camera slipping back along the body.
      start: 10, driverness: 0.5, fov: 45, aperture: 0.003, subject: onCar, shake: 0.02,
      enter: onLane(trackLane, 15),
      frame: (u, state, cam) => {
        inFrame(state, 2.5 - 3 * u, -6, 0.9, cam.position);
        cam.lookAt(inFrame(state, 0.5, 0, 0.6, look));
        return cruise(state, 16);
      },
    },
    {
      // Drone straight overhead, turning as the car tears down the lane beneath it.
      start: 12, driverness: 0.5, fov: 50, aperture: 0.0008, subject: onCar,
      enter: onLane(launchLane, 16, 6),
      frame: (u, state, cam) => {
        inFrame(state, -3, 0, 15 - 3 * u, cam.position);
        cam.lookAt(inFrame(state, 3, 0, 0, look));
        cam.rotateZ(-0.5 + u * 0.8);
        return cruise(state, 18);
      },
    },
    {
      // Skimming the grass just ahead of the bumper as the car bears down on the lens.
      start: 14, driverness: 1, fov: 60, aperture: 0.004, subject: onCar, shake: 0.04,
      enter: onLane(skimLane, 15),
      frame: (u, state, cam) => {
        inFrame(state, 6 - 1.5 * u, 0.8, 0.35, cam.position);
        cam.lookAt(inFrame(state, 0, 0, 0.8, look));
        return cruise(state, 15);
      },
    },
    {
      // Handbrake donut in the open spawn clearing, orbited from above: smoke and skid marks.
      start: 16, driverness: 0.5, fov: 40, timeScale: 0.75, aperture: 0.0015, subject: onCar,
      enter: (state) => place(state, [-5.5, -5], 0, 12),
      frame: (u, state, cam) => {
        const angle = 0.6 + 1.6 * u;
        cam.position.set(Math.sin(angle) * 12, 3.4 - u, Math.cos(angle) * 12);
        cam.lookAt(look.set(state.x, 0.5, state.z));
        return drive({ forward: 1, left: 1, handbrake: 1 });
      },
    },
    {
      // Point of view from the driver's seat down a clear lane.
      start: 20, driverness: 1, seat: true, aperture: 0.0008,
      subject: (state) => inFrame(state, 14, 0, 1, focus),
      enter: onLane(seatLane, 13),
      frame: (u, state) => cruise(state, 16),
    },
    {
      // A police car waiting in the grass: its lights burst on, then it tears off past the lens.
      start: 22, driverness: 0.5, fov: 38, aperture: 0.003, shake: 0.01,
      subject: (state, u, [lead]) => onCar(lead.state),
      enter: (state, [lead, tail]) => {
        parkedAtHome(state);
        place(lead.state, groundAt(chaseLanes[0], 0), chaseLanes[0].heading);
        lead.visible = true;
        tail.visible = false;
      },
      frame: (u, state, cam, local, [lead]) => {
        inFrame(chaseLanes[0], 7.5, 2.6, 0.6, cam.position);
        cam.lookAt(inFrame(lead.state, 0, 0, 1.7, look));
        lead.input = local > 1.1 ? drive({ forward: 1, boost: 1 }) : IDLE;
      },
    },
    // The chase, cut every two seconds.
    chase(24, chaseLanes[1], (u, state, cam, [lead]) => {
      // Drone high and to the side, sliding along with the convoy.
      inFrame(lead.state, 4 * u, 9, 14, cam.position);
      cam.lookAt(inFrame(lead.state, 6, 0, 0, look));
    }, { fov: 50, shake: 0.02 }),
    chase(26, chaseLanes[2], (u, state, cam) => {
      // Camera rig out in front of the player, looking back over the bonnet at the pursuit.
      inFrame(state, 6, 1.6, 2.5, cam.position);
      cam.lookAt(inFrame(state, -14, 0, 0.6, look));
    }, { aperture: 0.0015, shake: 0.07 }),
    chase(28, chaseLanes[3], (u, state, cam, [lead]) => {
      // From the lead police car's roof, its light bar flashing in the foreground.
      inFrame(lead.state, -1.7, 0.15, 2.45, cam.position);
      cam.lookAt(inFrame(state, 0, 0, 1, look));
    }, { fov: 60, shake: 0.06 }),
    chase(30, chaseLanes[4], (u, state, cam, [lead]) => {
      // Low at the roadside as the convoy screams past.
      inFrame(chaseLanes[4], 52, 3, 0.5, cam.position);
      cam.lookAt(inFrame(lead.state, 0, 0, 0.8, look));
    }, { fov: 48, shake: 0.03, subject: (state, u, [lead]) => onCar(lead.state) }),
    {
      // The driver's seat again, with the police in the mirrors.
      ...chase(32, chaseLanes[1], () => {}),
      seat: true, driverness: 1, aperture: 0.0008, shake: 0,
      subject: (state) => inFrame(state, 14, 0, 1, focus),
    },
    chase(34, chaseLanes[2], (u, state, cam, [lead]) => {
      // Tracking alongside the lead police car, the player just ahead of it.
      inFrame(lead.state, 2 + u, -5.5, 1, cam.position);
      cam.lookAt(inFrame(lead.state, 5, 0, 0.9, look));
    }, { fov: 50, shake: 0.05, subject: (state, u, [lead]) => onCar(lead.state) }),
    chase(36, chaseLanes[3], (u, state, cam, [, tail]) => {
      // Down at tyre height behind the second police car, looking up the whole convoy.
      inFrame(tail.state, -9, 1.4, 0.55, cam.position);
      cam.lookAt(inFrame(state, 0, 0, 1, look));
    }, { fov: 45, shake: 0.08, subject: (state, u, [, tail]) => onCar(tail.state) }),
    chase(38, chaseLanes[4], (u, state, cam, [, tail]) => {
      // Diving down from high behind the convoy.
      const e = ease(u);
      inFrame(tail.state, -10 + 4 * e, 1.5, 18 - 14 * e, cam.position);
      cam.lookAt(inFrame(state, 0, 0, 0.8, look));
    }, { fov: 50, shake: 0.03 }),
    {
      // The lead police car misses the turn and hits a tree; everything after the blast runs in slow motion.
      start: CRASH_SHOT, driverness: 0.5, fov: 40, aperture: 0.0015,
      timeScale: (local) => (local < crashLocal ? 1 : 0.3),
      shake: (local) => (local < crashLocal ? 0.04 : 0.04 + 0.4 * Math.exp(-(local - crashLocal) * 2.2)),
      subject: (state, u, [lead], local) => (local < crashLocal ? onCar(lead.state) : focus.set(crash.x, 1.5, crash.z)),
      enter: (state, [lead, tail]) => {
        place(state, groundAt(crashFrame, -17.6, crash.side), crash.heading, 16);
        place(lead.state, groundAt(crashFrame, -28.4), crash.heading, 16);
        place(tail.state, groundAt(crashFrame, -31.6, crash.side), crash.heading, 15);
        lead.visible = tail.visible = true;
      },
      frame: (u, state, cam, local, [lead, tail]) => {
        const after = Math.max(local - crashLocal, 0);
        inFrame(crashFrame, 12 - after * 1.2, -crash.side * 0.6, 1.0, cam.position);
        cam.lookAt(inFrame(crashFrame, -6, crash.side * 0.5, 1.4, look));
        lead.input = cruise(lead.state, 16);
        tail.input = after > 0 ? drive({ handbrake: 1 }) : cruise(tail.state, 15);
        return after > 0 ? IDLE : cruise(state, 16);
      },
    },
    {
      // Slow-motion aftermath: the player drives out of the smoke toward the lens, the wreck burning behind.
      start: 44, driverness: 0.5, fov: 36, aperture: 0.0025, subject: onCar,
      timeScale: (local) => 0.35 + 0.65 * (local / 4) ** 2,
      enter: (state, [, tail]) => {
        place(state, groundAt(crashFrame, -10, crash.side), crash.heading, 9);
        place(tail.state, groundAt(crashFrame, -24, crash.side), crash.heading);
        tail.visible = true;
      },
      frame: (u, state, cam, local, [, tail]) => {
        inFrame(crashFrame, 14 + u, crash.side * 1.6, 0.6, cam.position);
        cam.lookAt(inFrame(state, 0, 0, 0.9, look));
        tail.input = IDLE;
        return cruise(state, 9);
      },
    },
    {
      // Crane up from behind the car to the billboard, showing the advert, then rise on as a drone over the
      // whole world with the billboard still in frame.
      start: 48, driverness: 0.5, fov: 40, aperture: 0.0008, ad: true,
      subject: (state, u) => onCar(state).lerp(billboardTop, ease(Math.min(u * 2, 1))),
      enter: (state) => {
        const ahead = 10;
        place(state, [billboard.x + Math.sin(billboard.facing) * ahead, billboard.z + Math.cos(billboard.facing) * ahead], billboard.facing + Math.PI, 4);
      },
      frame: (u, state, cam) => {
        const crane = ease(Math.min(u * 2, 1));
        const rise = ease(Math.max(u * 2 - 1, 0));
        inFrame(state, -4.5 - 5 * crane, 1.2 * (1 - crane), 0.5 + 4.5 * crane, cam.position)
          .lerp(inFrame(state, -16, 5, 30, from), rise);
        cam.lookAt(look.set(state.x, 0.8, state.z).lerp(billboardTop, crane));
      },
    },
    {
      // Title over the game's own overhead view, which the player then takes over.
      start: 56, driverness: 0, overhead: true, title: true, flash: true,
      enter: (state) => place(state, [0, 0], 0),
      frame: () => {},
    },
  ];
}

export const shotIndexAt = (shots, t) => shots.findLastIndex((shot) => t >= shot.start);
const valueAt = (value, local, fallback) => (typeof value === 'function' ? value(local) : value ?? fallback);

export function createIntro(options) {
  const shots = createShots(options);
  const { obstacles, halfSize } = options;
  // The police: the lead car is wrecked by the explosion; once `crashed`, its mesh belongs to the explosion.
  const cops = [0, 1].map(() => ({ state: createCarState(), input: IDLE, visible: false, crashed: false }));
  let current = -1;
  let exploded = false;

  return {
    shots,
    cops,
    // Physics for the police cars, stepped alongside the player's car.
    stepCops(dt) {
      for (const cop of cops) if (cop.visible && !cop.crashed) stepCar(cop.state, cop.input, dt, halfSize, obstacles);
    },
    // This frame's shot and player input, where to focus, how fast time runs, whether the shot just cut in
    // (so cars moved), and the explosion, on the one frame it goes off. Camera shake is applied here.
    frame(t, state, cam) {
      const index = shotIndexAt(shots, t);
      const shot = shots[index];
      const entered = index !== current;
      if (entered) {
        current = index;
        shot.enter(state, cops);
        if (shot.fov) {
          cam.fov = shot.fov;
          cam.updateProjectionMatrix();
        }
      }
      const duration = (shots[index + 1]?.start ?? INTRO_SECONDS) - shot.start;
      const local = t - shot.start;
      const u = Math.min(local / duration, 1);
      if (shot.pursuit) {
        const [lead, tail] = cops;
        for (const [cop, chased, speed] of [[lead, state, CHASE_SPEED + 0.2], [tail, lead.state, CHASE_SPEED]]) {
          const steer = driveToward(cop.state, Math.atan2(chased.x - cop.state.x, chased.z - cop.state.z), 1);
          cop.input = { ...cruise(cop.state, speed), left: steer.left, right: steer.right };
        }
      }
      const input = shot.frame(u, state, cam, local, cops) ?? IDLE;

      let explode = null;
      if (!exploded && t >= EXPLOSION_AT) {
        exploded = true;
        const [lead] = cops;
        lead.crashed = true;
        const [x, z] = groundAt(lead.state, 1.6);
        explode = { x, z, away: lead.state.heading + Math.PI };
      }
      const shake = valueAt(shot.shake, local, 0);
      if (shake && !shot.seat && !shot.overhead) {
        // Layered sines: a handheld wobble that is the same on every run.
        cam.position.x += Math.sin(t * 37.1) * shake * 0.6 + Math.sin(t * 13.7) * shake;
        cam.position.y += Math.sin(t * 41.3) * shake * 0.5;
        cam.rotateZ(Math.sin(t * 23.9) * shake * 0.25);
      }
      return {
        shot, input, entered, explode,
        focus: shot.subject?.(state, u, cops, local) ?? null,
        timeScale: valueAt(shot.timeScale, local, 1),
      };
    },
  };
}
