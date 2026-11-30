import test from 'node:test';
import assert from 'node:assert/strict';
import { createGround, createSoil } from './ground.js';

test('the plain is mostly grass with real dirt patches', () => {
  const soil = createSoil(11);
  const counts = { grass: 0, worn: 0, dirt: 0 };
  for (let x = -50; x < 50; x++) for (let z = -50; z < 50; z++) counts[soil(x + 0.5, z + 0.5)]++;
  const total = 100 * 100;
  assert.ok(counts.grass / total > 0.5, `grass ${counts.grass}`);
  assert.ok(counts.dirt / total > 0.1 && counts.dirt / total < 0.35, `dirt ${counts.dirt}`);
  assert.ok(counts.worn > 0);
});

test('grass tufts grow only on grass and pebbles lie only on dirt', () => {
  const { soil, tufts, pebbles } = createGround({ size: 100 }).userData;
  assert.ok(tufts.count > 1000 && pebbles.count > 200);
  assert.ok(tufts.userData.spots.every(({ x, z }) => soil(x, z) === 'grass'));
  assert.ok(pebbles.userData.spots.every(({ x, z }) => soil(x, z) === 'dirt'));
});

test('the ground is one textured quad whose texture follows the soil', () => {
  const ground = createGround({ size: 100 });
  const plane = ground.children.find((child) => child.material.map);
  assert.equal(plane.geometry.index.count / 3, 2, 'two triangles, not one per tile');

  const { soil } = ground.userData;
  const { data, width } = plane.material.map.image;
  const texelsPerUnit = width / 100;
  const isDirtColor = (k) => data[k] > data[k + 1];
  let checked = 0;
  // Sample at triangle centroids: that is where each triangle's soil is decided.
  for (let x = -49 + 1 / 3; x < 49; x += 7) {
    for (let z = -48 + 1 / 3; z < 49; z += 5) {
      const kind = soil(x, z);
      if (kind === 'worn') continue;
      const col = Math.floor((x + 50) * texelsPerUnit);
      const row = Math.floor((50 - z) * texelsPerUnit);
      assert.equal(isDirtColor((row * width + col) * 4), kind === 'dirt', `texel at ${x},${z} should be ${kind}`);
      checked++;
    }
  }
  assert.ok(checked > 50);
});
