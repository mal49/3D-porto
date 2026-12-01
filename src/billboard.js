import * as THREE from 'three';
import { PINKS } from './trees.js';

const PANEL_WIDTH = 12;
const PANEL_HEIGHT = 5;
const POST_HEIGHT = 5;
const TEXTURE_WIDTH = 2048;
const INK = '#5a3e1b';
const PAPER = '#fbf3e4';
const ACCENT = '#ec7ca5';
const POST_X = 3.5;
const POST_Z = -0.3;
// Covers the 0.5 square post's corners plus a little margin.
const POST_RADIUS = 0.45;

const material = (color, extra) => new THREE.MeshStandardMaterial({ color, flatShading: true, ...extra });
const STEEL = material('#4a4e5c');
const FRAME = material('#2a2c38');
const LAMP = material('#ffffff', { emissive: '#fff4d6', emissiveIntensity: 0.8 });

function box(w, h, d, mat, [x, y, z], castShadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = castShadow;
  m.receiveShadow = true;
  return m;
}

function drawFace({ title, subtitle, tagline }) {
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_WIDTH;
  canvas.height = Math.round((TEXTURE_WIDTH * PANEL_HEIGHT) / PANEL_WIDTH);
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 14;
  ctx.strokeRect(40, 40, width - 80, height - 80);
  ctx.fillStyle = ACCENT;
  ctx.fillRect(120, 150, 28, height - 300);

  ctx.fillStyle = INK;
  ctx.textBaseline = 'alphabetic';
  ctx.font = '800 210px system-ui, sans-serif';
  ctx.fillText(title, 200, 380, 1250);
  ctx.fillStyle = '#8a6a45';
  ctx.font = '500 104px system-ui, sans-serif';
  ctx.fillText(subtitle, 206, 530, 1250);
  ctx.fillStyle = INK;
  ctx.font = '600 64px system-ui, sans-serif';
  ctx.fillText(tagline, 206, 700, 1250);

  // A blossom sprig on the right, in the same pinks as the trees.
  const blossom = (x, y, r, color) => {
    ctx.fillStyle = color;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#f2c14e';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
  };
  ctx.strokeStyle = '#6b4226';
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(1980, 120);
  ctx.quadraticCurveTo(1780, 300, 1720, 700);
  ctx.moveTo(1820, 330);
  ctx.quadraticCurveTo(1720, 330, 1640, 260);
  ctx.stroke();
  const colors = PINKS.map((c) => `#${c.getHexString()}`);
  [[1770, 220, 90], [1640, 260, 70], [1880, 400, 80], [1740, 470, 100], [1840, 620, 70], [1680, 640, 60]]
    .forEach(([x, y, r], i) => blossom(x, y, r, colors[i % colors.length]));

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// An advert face: a logo (cropped to `crop`, [x, y, w, h] of the image) over a two-line call to action.
// Everything sits in the top four fifths: from below, the catwalk in front hides the bottom of the panel.
export function drawAdFace({ image, crop, headline, action }) {
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_WIDTH;
  canvas.height = Math.round((TEXTURE_WIDTH * PANEL_HEIGHT) / PANEL_WIDTH);
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#0c1b3a';
  ctx.lineWidth = 14;
  ctx.strokeRect(40, 40, width - 80, height - 80);

  const [sx, sy, sw, sh] = crop;
  const logoWidth = 1250;
  const logoHeight = (logoWidth * sh) / sw;
  ctx.drawImage(image, sx, sy, sw, sh, (width - logoWidth) / 2, 85, logoWidth, logoHeight);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0c1b3a';
  ctx.font = '600 70px system-ui, sans-serif';
  ctx.fillText(headline, width / 2, 500, width - 200);
  ctx.fillStyle = '#1f6bff';
  ctx.font = '800 92px system-ui, sans-serif';
  ctx.fillText(action, width / 2, 625, width - 200);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// Faces +Z before `facing` is applied; the panel's bottom edge sits at POST_HEIGHT, high enough to drive under.
export function createBillboard({ text, x, z, facing }) {
  const billboard = new THREE.Group();
  billboard.position.set(x, 0, z);
  billboard.rotation.y = facing;
  const panelY = POST_HEIGHT + PANEL_HEIGHT / 2;

  for (const px of [-POST_X, POST_X]) billboard.add(box(0.5, POST_HEIGHT + 0.4, 0.5, STEEL, [px, (POST_HEIGHT + 0.4) / 2, POST_Z]));
  billboard.add(box(POST_X * 2 + 0.5, 0.25, 0.25, STEEL, [0, POST_HEIGHT * 0.55, POST_Z]));

  billboard.add(box(PANEL_WIDTH + 0.5, PANEL_HEIGHT + 0.5, 0.3, FRAME, [0, panelY, 0]));
  // The print glows as if floodlit, so it stays readable whichever way the sun hits it.
  const faceTexture = drawFace(text);
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(PANEL_WIDTH, PANEL_HEIGHT),
    new THREE.MeshStandardMaterial({ map: faceTexture, emissive: '#ffffff', emissiveMap: faceTexture, emissiveIntensity: 0.55, roughness: 0.9 }),
  );
  face.position.set(0, panelY, 0.16);
  face.receiveShadow = true;
  billboard.add(face);
  // Swaps the printed face, e.g. for the intro's advert; null puts the name back.
  billboard.userData.setFace = (texture) => {
    face.material.map = face.material.emissiveMap = texture ?? faceTexture;
    face.material.needsUpdate = true;
  };

  billboard.add(box(PANEL_WIDTH + 0.5, 0.12, 1.1, STEEL, [0, POST_HEIGHT - 0.3, 0.6]));
  for (let x = -6; x <= 6; x += 2) billboard.add(box(0.06, 0.7, 0.06, STEEL, [x, POST_HEIGHT + 0.05, 1.1]));
  billboard.add(box(PANEL_WIDTH + 0.5, 0.06, 0.06, STEEL, [0, POST_HEIGHT + 0.4, 1.1]));

  for (const lx of [-4, 0, 4]) {
    billboard.add(box(0.1, 0.1, 1.0, STEEL, [lx, panelY + PANEL_HEIGHT / 2 + 0.3, 0.45], false));
    billboard.add(box(0.5, 0.16, 0.3, LAMP, [lx, panelY + PANEL_HEIGHT / 2 + 0.22, 0.95], false));
  }

  // Only the posts block the car; the cross brace is above its roof.
  billboard.updateMatrixWorld();
  billboard.userData.colliders = [-POST_X, POST_X].map((px) => {
    const post = billboard.localToWorld(new THREE.Vector3(px, 0, POST_Z));
    return { x: post.x, z: post.z, radius: POST_RADIUS };
  });
  return billboard;
}
