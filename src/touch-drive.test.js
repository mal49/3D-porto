import test from 'node:test';
import assert from 'node:assert/strict';
import { createCarState, stepCar, MAX_SPEED } from './car.js';
import { driveToward, stickAsGamepad } from './touch-drive.js';

const dt = 1 / 60;
const angleBetween = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const travelHeading = (s) => Math.atan2(
  Math.sin(s.heading) * s.speed + Math.cos(s.heading) * s.slip,
  Math.cos(s.heading) * s.speed - Math.sin(s.heading) * s.slip,
);

function hold(state, target, push, seconds) {
  for (let t = 0; t < seconds; t += dt) stepCar(state, driveToward(state, target, push), dt, 1000);
  return state;
}

test('from a standstill the car ends up driving whichever way the stick points', () => {
  for (let k = 0; k < 8; k++) {
    const target = (k / 8) * Math.PI * 2;
    const s = hold(createCarState(), target, 0.8, 5);
    assert.ok(s.speed > 5, `moving forward toward ${k * 45}° (speed ${s.speed.toFixed(1)})`);
    assert.ok(angleBetween(travelHeading(s), target) < 0.15, `travels toward ${k * 45}°, got ${(travelHeading(s) * 180 / Math.PI).toFixed(0)}°`);
  }
});

test('pulling back at full speed turns the car around instead of stopping it', () => {
  const s = hold(createCarState(), 0, 0.8, 3);
  hold(s, Math.PI, 0.8, 5);
  assert.ok(s.speed > 5 && angleBetween(travelHeading(s), Math.PI) < 0.15);
});

test('a target straight behind a stopped car backs up first, then drives off forwards', () => {
  const s = createCarState();
  const first = driveToward(s, Math.PI, 1);
  assert.equal(first.backward, 1, 'reverses from rest');
  assert.equal(first.boost, 0, 'no boost while reversing');
  hold(s, Math.PI, 1, 6);
  assert.ok(s.speed > 5 && angleBetween(s.heading, Math.PI) < 0.15);
});

test('a light push drives slower than a full one, and a full push boosts', () => {
  const light = hold(createCarState(), 0, 0.4, 4);
  const full = hold(createCarState(), 0, 1, 4);
  assert.ok(light.speed < MAX_SPEED * 0.5, `light push speed ${light.speed}`);
  assert.ok(full.speed > MAX_SPEED, `full push boosts past ${MAX_SPEED}: ${full.speed}`);
});

test('driver-view stick: up drives, down reverses straight, sideways steers', () => {
  assert.deepEqual(stickAsGamepad(0, -0.5), { forward: 0.5, backward: 0, left: 0, right: 0, boost: 0 });
  assert.deepEqual(stickAsGamepad(0, 1), { forward: 0, backward: 1, left: 0, right: 0, boost: 0 });
  assert.equal(stickAsGamepad(0, -1).boost, 1);
  const s = createCarState();
  for (let t = 0; t < 2; t += dt) stepCar(s, stickAsGamepad(0.6, -0.8), dt, 1000);
  assert.ok(s.speed > 5 && s.heading < -0.5, `drives forward and turns right (heading ${s.heading.toFixed(2)})`);
});
