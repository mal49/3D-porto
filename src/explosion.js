import * as THREE from 'three';

// The intro's crash: a fireball, a shockwave ring, flung debris, rolling smoke, the wreck flipping onto its roof,
// then a fire that keeps burning on it. Low-poly like the tyre smoke: instanced blobs recoloured as they age.
const FIRE_POOL = 160;
const SMOKE_POOL = 140;
const DEBRIS = 26;
const GRAVITY = 18;
const WRECK_LAUNCH = 8.5;
const WRECK_ROOF_HEIGHT = 1.95;
const BURN_FIRE_RATE = 30;
const BURN_SMOKE_RATE = 9;
const FIRE_COLORS = ['#fff6c2', '#ffb627', '#ff5a1f', '#a3180c', '#2b1d1a'].map((c) => new THREE.Color(c));
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const matrix = new THREE.Matrix4();
const quaternion = new THREE.Quaternion();
const euler = new THREE.Euler();
const scale = new THREE.Vector3();
const color = new THREE.Color();

// Colour along a ramp of stops, `t` from 0 to 1.
function ramp(stops, t, target) {
  const x = Math.min(Math.max(t, 0), 0.999) * (stops.length - 1);
  return target.lerpColors(stops[Math.floor(x)], stops[Math.floor(x) + 1], x % 1);
}

function pool(size, geometry, material) {
  const mesh = new THREE.InstancedMesh(geometry, material, size);
  mesh.frustumCulled = false;
  for (let i = 0; i < size; i++) {
    mesh.setMatrixAt(i, HIDDEN);
    mesh.setColorAt(i, color.set('#000000'));
  }
  const particles = Array.from({ length: size }, () => ({
    alive: false, position: new THREE.Vector3(), velocity: new THREE.Vector3(), age: 0, life: 1, size: 1, spin: 0,
  }));
  let next = 0;
  // shortcut: recycles the oldest particle when the pool is full; raise the pool size if the fire visibly thins.
  const spawn = () => {
    const p = particles[next];
    next = (next + 1) % size;
    p.alive = true;
    p.age = 0;
    return p;
  };
  return { mesh, particles, spawn };
}

const randomIn = (min, max) => min + Math.random() * (max - min);

export function createExplosion() {
  const group = new THREE.Group();
  const fire = pool(FIRE_POOL, new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ fog: false }));
  const smoke = pool(SMOKE_POOL, new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ flatShading: true }));
  const debris = pool(DEBRIS, new THREE.BoxGeometry(0.35, 0.14, 0.5), new THREE.MeshStandardMaterial({ color: '#1d1e24', flatShading: true }));
  for (const { mesh } of [fire, smoke, debris]) mesh.castShadow = mesh === debris.mesh;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#ffe1a8', transparent: true, opacity: 0, depthWrite: false }),
  );
  ring.position.y = 0.08;
  group.add(fire.mesh, smoke.mesh, debris.mesh, ring);

  const centre = new THREE.Vector3();
  let age = Infinity;
  let wreck = null;
  const wreckMotion = { velocity: new THREE.Vector3(), flip: 0, landed: false };
  let fireDebt = 0;
  let smokeDebt = 0;

  function emitFire(at, spread, speed, life, size) {
    const p = fire.spawn();
    p.position.copy(at).add(new THREE.Vector3(randomIn(-spread, spread), randomIn(0, spread), randomIn(-spread, spread)));
    p.velocity.set(randomIn(-1, 1), randomIn(0.2, 1), randomIn(-1, 1)).normalize().multiplyScalar(speed);
    p.life = life;
    p.size = size;
    p.spin = randomIn(-3, 3);
  }
  function emitSmoke(at, spread, rise, life, size) {
    const p = smoke.spawn();
    p.position.copy(at).add(new THREE.Vector3(randomIn(-spread, spread), randomIn(0, spread), randomIn(-spread, spread)));
    p.velocity.set(randomIn(-0.6, 0.6), rise, randomIn(-0.6, 0.6));
    p.life = life;
    p.size = size;
    p.spin = randomIn(-1, 1);
  }

  // `away` is the direction the wreck is thrown (the way it came from), as a heading.
  group.userData.trigger = (x, z, car, away) => {
    centre.set(x, 1, z);
    age = 0;
    for (let i = 0; i < 110; i++) emitFire(centre, 0.8, randomIn(4, 14), randomIn(0.45, 1.2), randomIn(0.3, 0.75));
    for (let i = 0; i < 50; i++) emitSmoke(centre, 1.8, randomIn(1, 3), randomIn(2.5, 4.5), randomIn(0.5, 1));
    for (let i = 0; i < DEBRIS; i++) {
      const p = debris.spawn();
      p.position.copy(centre);
      p.velocity.set(randomIn(-1, 1), 0, randomIn(-1, 1)).normalize().multiplyScalar(randomIn(4, 11)).setY(randomIn(5, 13));
      p.life = Infinity;
      p.spin = randomIn(-12, 12);
      p.size = randomIn(0.6, 1.4);
    }
    wreck = car;
    if (wreck) {
      wreck.userData.paint.color.set('#1a1414');
      wreckMotion.velocity.set(Math.sin(away) * 3, WRECK_LAUNCH, Math.cos(away) * 3);
      wreckMotion.flip = 0;
      wreckMotion.landed = false;
      wreck.userData.baseHeading = wreck.rotation.y;
    }
  };

  group.userData.reset = () => {
    age = Infinity;
    wreck = null;
    ring.material.opacity = 0;
    for (const { mesh, particles } of [fire, smoke, debris]) {
      particles.forEach((p, i) => {
        p.alive = false;
        mesh.setMatrixAt(i, HIDDEN);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  };

  group.userData.update = (dt) => {
    if (age === Infinity) return;
    age += dt;
    const ringT = Math.min(age / 0.6, 1);
    ring.position.x = centre.x;
    ring.position.z = centre.z;
    ring.scale.setScalar(1 + ringT * 20);
    ring.material.opacity = 0.85 * (1 - ringT) ** 2;

    // The wreck: thrown up and back, half a turn end over end onto its roof, then it burns.
    if (wreck) {
      const m = wreckMotion;
      if (!m.landed) {
        m.velocity.y -= GRAVITY * dt;
        wreck.position.addScaledVector(m.velocity, dt);
        m.flip = Math.min(m.flip + dt * Math.PI * 1.15, Math.PI);
        const lift = WRECK_ROOF_HEIGHT * (1 - Math.cos(m.flip)) / 2;
        if (wreck.position.y < lift && m.velocity.y < 0) {
          wreck.position.y = WRECK_ROOF_HEIGHT;
          m.flip = Math.PI;
          m.landed = true;
        }
        wreck.rotation.set(m.flip, wreck.userData.baseHeading, m.flip * 0.12, 'YXZ');
      }
      const burnAt = centre.set(wreck.position.x, m.landed ? 0.6 : wreck.position.y, wreck.position.z);
      fireDebt += dt * BURN_FIRE_RATE;
      smokeDebt += dt * BURN_SMOKE_RATE;
      for (; fireDebt >= 1; fireDebt--) emitFire(burnAt, 1.1, randomIn(0.5, 2), randomIn(0.4, 0.9), randomIn(0.25, 0.55));
      for (; smokeDebt >= 1; smokeDebt--) emitSmoke(burnAt, 0.8, randomIn(1.5, 2.8), randomIn(3, 4.5), randomIn(0.5, 0.9));
    }

    fire.particles.forEach((p, i) => {
      if (!p.alive) return;
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) {
        p.alive = false;
        fire.mesh.setMatrixAt(i, HIDDEN);
        return;
      }
      p.velocity.multiplyScalar(Math.exp(-3 * dt));
      p.velocity.y += 2.5 * dt;
      p.position.addScaledVector(p.velocity, dt);
      const size = p.size * (0.5 + 1.3 * Math.sin(t * Math.PI * 0.8));
      fire.mesh.setMatrixAt(i, matrix.compose(p.position, quaternion.setFromEuler(euler.set(p.spin * p.age, p.spin, 0)), scale.setScalar(size)));
      fire.mesh.setColorAt(i, ramp(FIRE_COLORS, t, color));
    });
    smoke.particles.forEach((p, i) => {
      if (!p.alive) return;
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) {
        p.alive = false;
        smoke.mesh.setMatrixAt(i, HIDDEN);
        return;
      }
      p.velocity.x *= Math.exp(-0.8 * dt);
      p.velocity.z *= Math.exp(-0.8 * dt);
      p.position.addScaledVector(p.velocity, dt);
      const size = p.size * (0.5 + 1.8 * t) * (t > 0.8 ? (1 - t) / 0.2 : 1);
      smoke.mesh.setMatrixAt(i, matrix.compose(p.position, quaternion.setFromEuler(euler.set(0, p.spin * p.age, 0)), scale.setScalar(size)));
      smoke.mesh.setColorAt(i, color.set('#3a3533').lerp(new THREE.Color('#8d8781'), t));
    });
    debris.particles.forEach((p, i) => {
      if (!p.alive) return;
      p.age += dt;
      if (p.position.y > 0.07 || p.velocity.y > 0) {
        p.velocity.y -= GRAVITY * dt;
        p.position.addScaledVector(p.velocity, dt);
        if (p.position.y < 0.07) {
          p.position.y = 0.07;
          p.velocity.multiplyScalar(0.35);
          p.velocity.y = Math.abs(p.velocity.y) > 1.5 ? -p.velocity.y : 0;
          p.spin *= 0.4;
        }
      }
      const turn = p.spin * Math.min(p.age, 3);
      debris.mesh.setMatrixAt(i, matrix.compose(p.position, quaternion.setFromEuler(euler.set(turn, turn * 0.7, turn * 0.3)), scale.setScalar(p.size)));
    });
    for (const { mesh } of [fire, smoke, debris]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };
  return group;
}
