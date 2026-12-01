import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createExplosion } from './explosion.js';

function wreckAt(x, z) {
  const car = new THREE.Group();
  car.position.set(x, 0, z);
  car.userData.paint = new THREE.MeshStandardMaterial({ color: '#15171d' });
  return car;
}

test('the wrecked car is thrown, lands on its roof and is charred', () => {
  const explosion = createExplosion();
  const car = wreckAt(5, -3);
  explosion.userData.trigger(5, -3, car, 0);
  for (let i = 0; i < 180; i++) explosion.userData.update(1 / 60);
  assert.ok(Math.abs(car.rotation.x - Math.PI) < 1e-6, `flipped by ${car.rotation.x}`);
  assert.equal(car.position.y, 1.95);
  assert.ok(car.position.z > -3, 'thrown back the way it came');
  assert.equal(car.userData.paint.color.getHexString(), '1a1414');
});

test('debris comes back down to the ground and the shockwave fades', () => {
  const explosion = createExplosion();
  explosion.userData.trigger(0, 0, null, 0);
  for (let i = 0; i < 300; i++) explosion.userData.update(1 / 60);
  const [, , debris, ring] = explosion.children;
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  for (let i = 0; i < debris.count; i++) {
    debris.getMatrixAt(i, matrix);
    position.setFromMatrixPosition(matrix);
    assert.ok(position.y >= 0.07 && position.y < 0.2, `debris ${i} at height ${position.y}`);
  }
  assert.equal(ring.material.opacity, 0);
});

test('reset clears everything for the next run', () => {
  const explosion = createExplosion();
  explosion.userData.trigger(0, 0, null, 0);
  explosion.userData.update(0.5);
  explosion.userData.reset();
  const [fire] = explosion.children;
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < fire.count; i++) {
    fire.getMatrixAt(i, matrix);
    assert.equal(matrix.determinant(), 0, `fire ${i} still showing`);
  }
});
