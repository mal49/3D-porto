import test from 'node:test';
import assert from 'node:assert/strict';
import { createResolutionGovernor } from './resolution.js';

const feed = (governor, frameSeconds, seconds) => {
  const changes = [];
  for (let t = 0; t < seconds; t += frameSeconds) {
    const ratio = governor(frameSeconds);
    if (ratio !== null) changes.push(ratio);
  }
  return changes;
};

test('a fast GPU keeps full resolution', () => {
  assert.deepEqual(feed(createResolutionGovernor({ max: 1.5, min: 0.6 }), 1 / 60, 10), []);
});

test('a slow GPU steps resolution down once per second until the floor', () => {
  const changes = feed(createResolutionGovernor({ max: 1.5, min: 0.6 }), 1 / 20, 10);
  assert.ok(changes[0] < 1.5 && changes.every((r, i) => i === 0 || r < changes[i - 1]));
  assert.equal(changes.at(-1), 0.6);
});

test('tab switches and one-off hitches do not lower resolution', () => {
  const governor = createResolutionGovernor({ max: 1.5, min: 0.6 });
  assert.equal(governor(2), null, 'a two-second gap from a hidden tab is ignored');
  const changes = [];
  for (let i = 0; i < 600; i++) {
    const ratio = governor(i % 120 === 0 ? 0.2 : 1 / 60);
    if (ratio !== null) changes.push(ratio);
  }
  assert.deepEqual(changes, []);
});
