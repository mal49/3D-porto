import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrees, scatterPoints, seededRandom, TREE_OVERHEAD_LAYER, TREE_DETAIL_LAYER } from './trees.js';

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

test('every tree has a blocky look for overhead and a detailed look for the driver, over the same parts', () => {
  const trees = createTrees({ count: 10, halfSize: 46 });
  const [wood, blossoms, groundPetals, detail] = trees.children;
  assert.ok(wood.layers.isEnabled(TREE_OVERHEAD_LAYER) && !wood.layers.isEnabled(0), 'blocky trunks only on the overhead layer');
  assert.ok(blossoms.layers.isEnabled(TREE_OVERHEAD_LAYER) && wood.castShadow && blossoms.castShadow, 'blocky trees cast the shadows');
  assert.ok(groundPetals.layers.isEnabled(0), 'fallen petals show in both views');

  const [trunks, ...rest] = detail.children;
  const petals = rest.pop();
  assert.equal(trunks.count, wood.count, 'one detailed trunk per blocky one');
  assert.equal(rest.reduce((sum, clump) => sum + clump.count, 0), blossoms.count, 'one detailed clump per blocky one');
  assert.equal(petals.count, blossoms.count * 2);
  for (const mesh of detail.children) {
    assert.ok(mesh.layers.isEnabled(TREE_DETAIL_LAYER) && !mesh.layers.isEnabled(0) && !mesh.castShadow);
  }
});
