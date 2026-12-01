import * as THREE from 'three';
import { createCarMesh } from './car.js';

const WHITE = new THREE.MeshStandardMaterial({ color: '#f2f2f4', flatShading: true });
const BAR_BASE = new THREE.MeshStandardMaterial({ color: '#2a2c38', flatShading: true });
// Flashes: red and blue alternate 2.5 times a second, each strobing inside its half.
const FLASH_RATE = 2.5;
const STROBE_RATE = 14;

let glowTexture = null;
// A soft round glow, drawn once and shared by every light.
function glow() {
  if (glowTexture) return glowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.3, 'rgba(255,255,255,0.45)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  glowTexture = new THREE.CanvasTexture(canvas);
  return glowTexture;
}

function box(w, h, d, mat, [x, y, z]) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

// The intro's pursuers: the player's car model in black and white, with a flashing light bar.
export function createPoliceCar() {
  const paint = new THREE.MeshStandardMaterial({ color: '#15171d', flatShading: true });
  const car = createCarMesh({ paint });
  car.userData.setCockpit(false);
  car.userData.paint = paint;
  for (const side of [-1, 1]) car.add(box(0.02, 0.42, 1.9, WHITE, [side * 1.012, 0.86, -0.25]));
  car.add(box(1.3, 0.08, 0.32, BAR_BASE, [0, 1.99, -0.7]));

  const lights = ['#ff2030', '#2050ff'].map((color, i) => {
    const material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0, flatShading: true });
    const lamp = box(0.58, 0.14, 0.28, material, [(i === 0 ? -1 : 1) * 0.32, 2.1, -0.7]);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow(), color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    halo.position.set((i === 0 ? -1 : 1) * 0.35, 2.15, -0.7);
    halo.scale.setScalar(2.4);
    car.add(lamp, halo);
    return { material, halo };
  });

  // `time` in seconds; off leaves the lamps dark.
  car.userData.setLights = (on, time = 0) => {
    const redTurn = Math.sin(time * Math.PI * 2 * FLASH_RATE) > 0;
    const strobe = Math.sin(time * Math.PI * 2 * STROBE_RATE) > -0.3 ? 1 : 0.25;
    lights.forEach(({ material, halo }, i) => {
      const lit = on && (i === 0) === redTurn ? strobe : 0;
      material.emissiveIntensity = lit * 3;
      halo.material.opacity = lit * 0.9;
    });
  };
  return car;
}
