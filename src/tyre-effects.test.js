import test from 'node:test';
import assert from 'node:assert/strict';
import { createCarState, stepCar, rearWheelPositions } from './car.js';
import { createSkidMarks, createTyreSmoke } from './tyre-effects.js';

const idle = { forward: 0, backward: 0, left: 0, right: 0 };
const dt = 1 / 60;

function drive(steps, input, state, effects) {
  for (let i = 0; i < steps; i++) {
    stepCar(state, input, dt, 50);
    for (const effect of effects) effect.userData.update(state, dt);
  }
}

test('rear wheels sit behind the car and turn with it', () => {
  assert.deepEqual(rearWheelPositions(createCarState()).map(({ x, z }) => [x, z]), [[-0.92, -1.35], [0.92, -1.35]]);
  const [left] = rearWheelPositions({ x: 0, z: 0, heading: Math.PI / 2 });
  assert.ok(Math.abs(left.x + 1.35) < 1e-9 && Math.abs(left.z - 0.92) < 1e-9);
});

test('drifting lays skid marks and smoke; normal driving leaves none; both fade away', () => {
  const marks = createSkidMarks();
  const smoke = createTyreSmoke();
  const state = createCarState();

  drive(60, { ...idle, forward: 1 }, state, [marks, smoke]);
  drive(60, { ...idle, forward: 1, left: 1 }, state, [marks, smoke]);
  assert.equal(state.skidding, false);
  assert.equal(marks.userData.liveCount(), 0, 'no marks from gripped cornering');
  assert.equal(smoke.userData.liveCount(), 0, 'no smoke from gripped cornering');

  drive(30, { ...idle, forward: 1, left: 1, handbrake: 1 }, state, [marks, smoke]);
  assert.ok(state.skidding);
  assert.ok(marks.userData.liveCount() >= 10, `marks: ${marks.userData.liveCount()}`);
  assert.ok(smoke.userData.liveCount() >= 10, `puffs: ${smoke.userData.liveCount()}`);

  drive(60 * 13, idle, state, [marks, smoke]);
  assert.equal(marks.userData.liveCount(), 0, 'marks faded');
  assert.equal(smoke.userData.liveCount(), 0, 'smoke cleared');
});
