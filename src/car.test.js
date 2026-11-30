import test from 'node:test';
import assert from 'node:assert/strict';
import { createCarState, stepCar, MAX_SPEED, BOOST_SPEED } from './car.js';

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
  for (let i = 0; i < 300; i++) {
    stepCar(s, { ...idle, forward: 1 }, 1 / 60, 50, [tree]);
    assert.ok(s.z + 1.2 + 1.0 + 0.6 <= tree.z + 1e-6, `front passed the trunk at z=${s.z}`);
  }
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
