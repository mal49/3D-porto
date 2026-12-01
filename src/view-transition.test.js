import test from 'node:test';
import assert from 'node:assert/strict';
import { startTransition, advanceTransition, curvePoint } from './view-transition.js';

const point = () => ({ x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); return this; } });

test('both flights get moving on the very first frame and settle gently at the end', () => {
  for (const toDriver of [true, false]) {
    const flight = startTransition(null, toDriver);
    const first = advanceTransition(flight, 1 / 60, 1.2);
    const moved = toDriver ? first.driverness : 1 - first.driverness;
    assert.ok(moved > 0.03, `${toDriver ? 'in' : 'out'}: moves ${moved.toFixed(3)} on frame one, no pause`);
    let previous = first;
    let state = first;
    while (!state.done) {
      previous = state;
      state = advanceTransition(flight, 1 / 60, 1.2);
    }
    assert.equal(state.driverness, toDriver ? 1 : 0);
    assert.ok(Math.abs(state.driverness - previous.driverness) < 0.001, 'last step is tiny: a soft landing');
  }
});

test('turning around mid-flight continues from the same spot', () => {
  const flight = startTransition(null, true);
  let before;
  for (let i = 0; i < 9; i++) before = advanceTransition(flight, 0.05, 1.2);
  const back = startTransition(flight, false);
  const after = advanceTransition(back, 0, 1.2);
  assert.ok(Math.abs(after.driverness - before.driverness) < 1e-9, `${before.driverness} -> ${after.driverness}`);
  let state = after;
  while (!state.done) state = advanceTransition(back, 0.05, 1.2);
  assert.equal(state.driverness, 0, 'ends back overhead');
});

test('the flight path starts and ends exactly on the two camera spots', () => {
  const a = { x: 10, y: 50, z: 10 };
  const c = { x: 0, y: 5, z: -9 };
  const b = { x: 0.4, y: 1.6, z: -0.3 };
  assert.deepEqual({ ...curvePoint(a, c, b, 0, point()), set: undefined }, { ...a, set: undefined });
  const end = curvePoint(a, c, b, 1, point());
  assert.ok(Math.abs(end.x - b.x) + Math.abs(end.y - b.y) + Math.abs(end.z - b.z) < 1e-12);
});
