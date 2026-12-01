import test from 'node:test';
import assert from 'node:assert/strict';
import { createCarState, createCarMesh, stepCar, reversePath, MAX_SPEED, BOOST_SPEED } from './car.js';

const idle = { forward: 0, backward: 0, left: 0, right: 0 };
const run = (state, input, steps) => {
  for (let i = 0; i < steps; i++) stepCar(state, input, 1 / 60, 50);
  return state;
};

test('accelerates forward along +Z and caps at max speed', () => {
  const s = run(createCarState(), { ...idle, forward: 1 }, 60);
  assert.equal(s.speed, MAX_SPEED);
  assert.ok(s.z > 0 && Math.abs(s.x) < 1e-9);
});

test('boost raises top speed and eases back down when released', () => {
  const s = run(createCarState(), { ...idle, forward: 1, boost: 1 }, 90);
  assert.equal(s.speed, BOOST_SPEED);
  run(s, { ...idle, forward: 1 }, 1);
  assert.ok(s.speed > MAX_SPEED && s.speed < BOOST_SPEED, `snapped to ${s.speed}`);
  run(s, { ...idle, forward: 1 }, 120);
  assert.equal(s.speed, MAX_SPEED);
});

test('friction brings the car to rest without reversing', () => {
  const s = run(run(createCarState(), { ...idle, forward: 1 }, 60), idle, 600);
  assert.equal(s.speed, 0);
});

test('does not turn while stationary', () => {
  const s = run(createCarState(), { ...idle, left: 1 }, 60);
  assert.equal(s.heading, 0);
});

test('cannot drive through a tree trunk and bounces back', () => {
  const tree = { x: 0, z: 10, radius: 0.6 };
  const s = createCarState();
  const hits = [];
  for (let i = 0; i < 300; i++) {
    stepCar(s, { ...idle, forward: 1 }, 1 / 60, 50, [tree]);
    assert.ok(s.z + 1.2 + 1.0 + 0.6 <= tree.z + 1e-6, `front passed the trunk at z=${s.z}`);
    if (s.hit) hits.push(s.hit);
  }
  assert.equal(hits[0].obstacle, tree, 'reports the trunk it hit');
  assert.ok(hits[0].speed > 3, `reports impact speed, got ${hits[0].speed}`);
});

test('slides around a trunk hit off-center instead of sticking', () => {
  const s = createCarState();
  for (let i = 0; i < 300; i++) stepCar(s, { ...idle, forward: 1 }, 1 / 60, 50, [{ x: 0.8, z: 10, radius: 0.6 }]);
  assert.ok(s.x < 0, 'pushed sideways away from the trunk');
});

test('stops at the world edge', () => {
  const s = run(createCarState(), { ...idle, forward: 1 }, 2000);
  assert.equal(s.z, 50);
  assert.equal(s.speed, 0);
});

test('reverse lights follow reverse gear, not a bounce off a trunk', () => {
  const s = run(createCarState(), { ...idle, backward: 1 }, 30);
  assert.ok(s.speed < 0 && s.reversing, 'on while backing up');
  run(s, idle, 5);
  assert.ok(s.speed < 0 && s.reversing, 'stays on while coasting backward');
  run(s, idle, 120);
  assert.ok(s.speed === 0, 'came to rest');
  assert.equal(s.reversing, false, 'off once stopped');

  const bounced = createCarState();
  let lit = false;
  for (let i = 0; i < 300; i++) {
    stepCar(bounced, { ...idle, forward: 1 }, 1 / 60, 50, [{ x: 0, z: 10, radius: 0.6 }]);
    lit ||= bounced.reversing;
  }
  assert.equal(lit, false);
});

test('brake lights show only while the pedal opposes the motion', () => {
  const s = run(createCarState(), { ...idle, forward: 1 }, 60);
  assert.equal(s.braking, false, 'off while accelerating');
  run(s, { ...idle, backward: 1 }, 1);
  assert.ok(s.speed > 0 && s.braking, 'on while slowing a forward roll');
  run(s, idle, 1);
  assert.equal(s.braking, false, 'off when coasting');

  run(s, { ...idle, backward: 1 }, 120);
  assert.ok(s.speed < 0 && !s.braking, 'off once reversing');
  run(s, { ...idle, forward: 1 }, 1);
  assert.ok(s.braking, 'on while stopping a backward roll');
});

const slipAngle = (s) => Math.abs(Math.atan2(s.slip, s.speed));

test('handbrake in a straight line brakes harder than coasting', () => {
  const coasting = run(run(createCarState(), { ...idle, forward: 1 }, 60), idle, 30);
  const braking = run(run(createCarState(), { ...idle, forward: 1 }, 60), { ...idle, handbrake: 1 }, 30);
  assert.ok(braking.speed < coasting.speed - 3, `handbrake ${braking.speed} vs coast ${coasting.speed}`);
  assert.ok(braking.braking, 'brake lights on');
  assert.ok(Math.abs(braking.slip) < 1e-9, 'no slide without steering');
});

test('handbrake while steering drifts, then grip returns after release', () => {
  const steering = { ...idle, forward: 1, left: 1 };
  const gripped = run(run(createCarState(), { ...idle, forward: 1 }, 60), steering, 30);
  const drifting = run(run(createCarState(), { ...idle, forward: 1 }, 60), { ...steering, handbrake: 1 }, 30);
  assert.ok(slipAngle(gripped) < 0.15, `normal cornering barely slides (${slipAngle(gripped)} rad)`);
  assert.ok(slipAngle(drifting) > 0.5, `handbrake turn slides sideways (${slipAngle(drifting)} rad)`);
  assert.ok(drifting.heading > gripped.heading, 'nose swings round faster than in a gripped turn');

  run(drifting, { ...idle, forward: 1 }, 90);
  assert.ok(Math.abs(drifting.slip) < 0.1, `slide straightens out after release (slip ${drifting.slip})`);
});


test('cockpit: hidden until shown, wheel turns with the steering, speedometer follows speed', () => {
  const car = createCarMesh();
  const interior = car.userData.interior;
  assert.equal(interior.visible, false, 'hidden in the overhead view');
  car.userData.setCockpit(true);
  assert.equal(interior.visible, true);
  assert.equal(car.userData.mirrors.length, 3, 'rear-view and two side mirrors');
  const { reverseFeed } = interior.userData;
  car.userData.sync({ ...createCarState(), reversing: false }, 1 / 60);
  assert.equal(reverseFeed.visible, false, 'dash screen is dark when not reversing');
  car.userData.sync({ ...createCarState(), reversing: true }, 1 / 60);
  assert.equal(reverseFeed.visible, true, 'reverse camera shows while reversing');
  assert.ok(car.userData.reverseCamera.camera.parent === car, 'reverse camera rides on the car');
  const { clock } = interior.userData;
  assert.equal(clock.clock.visible, false, 'reverse feed replaces the clock while reversing');
  car.userData.sync({ ...createCarState(), reversing: false }, 1 / 60, new Date(2026, 0, 1, 9, 5, 2));
  assert.equal(clock.clock.visible, true, 'clock shows when the camera is off');
  const lit = (digit) => Object.entries(clock.digits[digit]).filter(([, s]) => s.visible).map(([n]) => n).sort().join('');
  assert.deepEqual([0, 1, 2, 3].map(lit), ['abcdef', 'abcdfg', 'abcdef', 'acdfg'], 'reads 09:05');
  assert.equal(clock.colon.visible, true, 'colon on for even seconds');
  car.userData.sync({ ...createCarState(), reversing: false }, 1 / 60, new Date(2026, 0, 1, 23, 47, 3));
  assert.deepEqual([0, 1, 2, 3].map(lit), ['abdeg', 'abcdg', 'bcfg', 'abc'], 'reads 23:47');
  assert.equal(clock.colon.visible, false, 'colon blinks off on odd seconds');
  const [hoursTens, , , minutesOnes] = clock.digits;
  assert.ok(hoursTens.a.position.x > minutesOnes.a.position.x, "first digit sits on the screen's +x side, the driver's left");
  assert.ok(hoursTens.b.position.x < hoursTens.f.position.x, "segment b (driver's right) is on the -x side of its digit");

  const { points, horizonY } = reverseFeed.userData.guides;
  assert.ok(points.length >= 12);
  for (const { x, y } of points) {
    assert.ok(Math.abs(x) <= 0.16 && Math.abs(y) <= 0.09, `guide point (${x.toFixed(3)}, ${y.toFixed(3)}) is on the screen`);
    assert.ok(y < horizonY, `guide point at y=${y.toFixed(3)} sits below the horizon (${horizonY.toFixed(3)}), on the ground`);
  }
  const railGap = (end) => Math.abs(reverseFeed.userData.guides.rails[1][end].x - reverseFeed.userData.guides.rails[-1][end].x);
  assert.ok(railGap(1) < railGap(0), 'rails converge into the distance');

  // Turning the wheel bends both rails the same way; the other way bends them back the other side.
  const farMiddle = () => (reverseFeed.userData.guides.rails[1][1].x + reverseFeed.userData.guides.rails[-1][1].x) / 2;
  const straight = farMiddle();
  car.userData.sync({ ...createCarState(), reversing: true, steer: 1 }, 1 / 60);
  const left = farMiddle();
  car.userData.sync({ ...createCarState(), reversing: true, steer: -1 }, 1 / 60);
  const right = farMiddle();
  assert.ok(Math.sign(left - straight) === -Math.sign(right - straight) && Math.abs(left - straight) > 0.01, 'opposite locks bend opposite ways');
  for (const { x, y } of reverseFeed.userData.guides.points) {
    assert.ok(Math.abs(x) <= 0.16 && Math.abs(y) <= 0.09 && y < horizonY, 'still on screen and on the ground at full lock');
  }
  const { wheel, needle: gaugeNeedle } = interior.userData;
  const idleNeedle = gaugeNeedle.rotation.z;

  const s = createCarState();
  s.steer = -1;
  s.speed = 10;
  for (let i = 0; i < 60; i++) car.userData.sync(s, 1 / 60);
  assert.ok(wheel.rotation.z > 1, `steering right spins the wheel clockwise (${wheel.rotation.z.toFixed(2)})`);
  assert.ok(gaugeNeedle.rotation.z > idleNeedle + 1, 'needle climbs with speed');
  s.steer = 1;
  for (let i = 0; i < 60; i++) car.userData.sync(s, 1 / 60);
  assert.ok(wheel.rotation.z < -1, 'steering left spins it back the other way');
});

test('steering winds in over a fifth of a second instead of snapping to full lock', () => {
  const s = run(createCarState(), { ...idle, forward: 1 }, 60);
  stepCar(s, { ...idle, forward: 1, left: 1 }, 1 / 60, 50);
  assert.ok(s.steer > 0 && s.steer < 0.1, `first frame is a light touch (${s.steer.toFixed(2)})`);
  run(s, { ...idle, forward: 1, left: 1 }, 12);
  assert.equal(s.steer, 1, 'full lock after 0.2s');
  run(s, { ...idle, forward: 1 }, 6);
  assert.ok(s.steer > 0.4 && s.steer < 0.7, `lets go gradually too (${s.steer.toFixed(2)})`);
});

test('the reverse guides predict where the car really goes when reversing on full lock', () => {
  const s = createCarState();
  s.steer = 1;
  let travelled = 0;
  while (travelled < 3) {
    const before = { x: s.x, z: s.z };
    stepCar(s, { ...idle, backward: 1, left: 1 }, 1 / 60, 1000);
    travelled += Math.hypot(s.x - before.x, s.z - before.z);
  }
  // Rear bumper centre in the world now, from the car's pose.
  const actual = [s.x - 2.21 * Math.sin(s.heading), s.z - 2.21 * Math.cos(s.heading)];
  const predicted = reversePath(0, travelled, 1);
  const miss = Math.hypot(actual[0] - predicted[0], actual[1] - predicted[1]);
  assert.ok(miss < 0.15, `guide prediction misses the real path by ${miss.toFixed(3)} after ${travelled.toFixed(2)} units`);
  assert.ok(Math.abs(predicted[0]) > 0.3, 'and the path really curves');
});
