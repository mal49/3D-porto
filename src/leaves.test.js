import test from 'node:test';
import assert from 'node:assert/strict';
import { createLeaves } from './leaves.js';

test('burst leaves fall from the canopy, land, then disappear', () => {
  const mesh = createLeaves();
  const { leaves } = mesh.userData;
  mesh.userData.burst(5, -3, 20);
  const alive = () => leaves.filter((l) => l.alive);
  assert.equal(alive().length, 20);
  assert.ok(alive().every((l) => l.position.y > 2 && Math.hypot(l.position.x - 5, l.position.z + 3) < 1.5));

  for (let i = 0; i < 60 * 6; i++) mesh.userData.update(1 / 60);
  assert.ok(alive().every((l) => l.landedFor !== null && l.position.y === 0.03), 'all landed');

  for (let i = 0; i < 60 * 4; i++) mesh.userData.update(1 / 60);
  assert.equal(alive().length, 0);
});
