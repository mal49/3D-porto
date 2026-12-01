import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createIntro, shotIndexAt, findLanes, findCrashCourse, narrationAt, INTRO_SECONDS, EXPLOSION_AT, NARRATION } from './intro.js';
import { createCarState, stepCar } from './car.js';
import { scatterPoints, seededRandom } from './trees.js';

const HALF_SIZE = 48;
const BILLBOARD = { x: -38, z: -38, facing: Math.PI / 4 };
// Same colliders main.js gets from createTrees and createBillboard (whose canvas text needs a DOM, so its posts are placed here).
const trees = scatterPoints(seededRandom(7), 40, 46, 5, [{ x: 0, z: 0, radius: 8 }, { x: BILLBOARD.x, z: BILLBOARD.z, radius: 11 }])
  .map(({ x, z }) => ({ x, z, radius: 0.6 }));
const posts = [-3.5, 3.5].map((px) => {
  const post = new THREE.Vector3(px, 0, -0.3).applyAxisAngle(new THREE.Vector3(0, 1, 0), BILLBOARD.facing);
  return { x: BILLBOARD.x + post.x, z: BILLBOARD.z + post.z, radius: 0.45 };
});
const obstacles = [...trees, ...posts];
const makeIntro = () => createIntro({ trees, obstacles, halfSize: HALF_SIZE, billboard: BILLBOARD, leaves: { userData: { burst() {} } } });
const inBounds = ({ x, z }) => Math.abs(x) < HALF_SIZE && Math.abs(z) < HALF_SIZE;

// Plays the intro the way main.js does: physics with the last frame's time scale, then the frame (which may cut).
function play(dt, onFrame) {
  const intro = makeIntro();
  const state = createCarState();
  const cam = new THREE.PerspectiveCamera();
  let scale = 1;
  let input = {};
  for (let t = 0; t < INTRO_SECONDS; t += dt) {
    stepCar(state, input, dt * scale, HALF_SIZE, obstacles);
    intro.stepCops(dt * scale);
    const result = intro.frame(t, state, cam);
    onFrame(t, result, state, intro, cam);
    ({ input, timeScale: scale } = result);
  }
}

test('shots cut on the bars and cover the whole intro', () => {
  const { shots } = makeIntro();
  assert.equal(shotIndexAt(shots, 0), 0);
  assert.equal(shotIndexAt(shots, 3.99), 0);
  assert.equal(shotIndexAt(shots, 4), 1);
  assert.equal(shotIndexAt(shots, 8), 3);
  assert.equal(shotIndexAt(shots, INTRO_SECONDS - 0.01), shots.length - 1);
  for (const shot of shots) assert.equal(shot.start % 2, 0);
});

test('lanes are long, and a crash course exists in this layout', () => {
  assert.ok(findLanes(obstacles, HALF_SIZE)[0].length >= 60);
  assert.ok(findCrashCourse(trees, obstacles, HALF_SIZE));
});

for (const dt of [1 / 60, 1 / 30, 0.05]) {
  test(`only the lead police car ever hits anything, and it hits its tree as it explodes (dt ${dt.toFixed(3)})`, () => {
    let explosion = null;
    play(dt, (t, { shot, explode }, state, { cops }, cam) => {
      const where = `${t.toFixed(2)}s in shot ${shot.start}`;
      assert.equal(state.hit, null, `player hit at ${where}`);
      assert.ok(inBounds(state), `player at the edge at ${where}`);
      assert.ok(Number.isFinite(cam.position.x), `camera at ${where}`);
      const [lead, tail] = cops;
      assert.equal(tail.state.hit, null, `second police car hit at ${where}`);
      for (const cop of cops) if (cop.visible) assert.ok(inBounds(cop.state), `police car at the edge at ${where}`);
      if (lead.state.hit) assert.ok(t > EXPLOSION_AT - 0.3, `lead police car hit early at ${where}`);
      if (explode) explosion = { ...explode, t, lead: { ...lead.state } };
    });
    assert.ok(explosion, 'the explosion went off');
    const tree = trees.find((o) => Math.hypot(o.x - explosion.x, o.z - explosion.z) < 2);
    assert.ok(tree, `the lead car was at a tree when it blew (at ${explosion.lead.x.toFixed(1)}, ${explosion.lead.z.toFixed(1)})`);
  });
}

test('the donut drifts, leaving smoke and marks', () => {
  let skidding = 0;
  play(1 / 60, (t, result, state) => {
    if (t >= 16 && t < 20) skidding += state.skidding ? 1 : 0;
  });
  assert.ok(skidding > 120, `skidding for ${skidding} frames`);
});

test('narration lines play in order, never overlap, and finish inside the intro', () => {
  for (const [i, line] of NARRATION.entries()) {
    const end = line.at + line.to - line.from;
    assert.ok(line.to > line.from && end < INTRO_SECONDS, line.text);
    if (i > 0) assert.ok(line.at >= NARRATION[i - 1].at + NARRATION[i - 1].to - NARRATION[i - 1].from, line.text);
    assert.equal(narrationAt(line.at + 0.01), i);
  }
  assert.equal(narrationAt(28), -1);
});
