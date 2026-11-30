import test from 'node:test';
import assert from 'node:assert/strict';
import { scatterPoints, seededRandom } from './trees.js';

test('scattered trees stay apart, in bounds, and out of clearings', () => {
  const clearings = [{ x: 0, z: 0, radius: 8 }, { x: -38, z: -38, radius: 11 }];
  const points = scatterPoints(seededRandom(7), 40, 46, 5, clearings);
  assert.ok(points.length > 20);
  for (const [i, p] of points.entries()) {
    assert.ok(Math.abs(p.x) <= 46 && Math.abs(p.z) <= 46);
    for (const c of clearings) assert.ok(Math.hypot(p.x - c.x, p.z - c.z) >= c.radius);
    for (const q of points.slice(i + 1)) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 5);
  }
});

test('same seed gives the same layout', () => {
  assert.deepEqual(scatterPoints(seededRandom(3), 10, 46, 5, []), scatterPoints(seededRandom(3), 10, 46, 5, []));
});
