import * as THREE from 'three';
import { createCarMesh, createCarState, stepCar } from './car.js';
import { createTrees } from './trees.js';
import { createLeaves } from './leaves.js';
import { createBillboard } from './billboard.js';
import { createGround } from './ground.js';
import { createSkidMarks, createTyreSmoke } from './tyre-effects.js';
import { createResolutionGovernor } from './resolution.js';

const WORLD_SIZE = 100;
const VIEW_SIZE = 30;
const MIN_VIEW_WIDTH = 20;
const ISO_OFFSET = new THREE.Vector3(50, 50, 50);
const CAMERA_FOLLOW = 5;
const MIN_IMPACT_SPEED = 3;
const LEAVES_PER_SPEED = 3;
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 2.5;
const ZOOM_EASE = 10;
const KEY_ZOOM_STEP = 1.25;
const WHEEL_ZOOM_RATE = 0.0015;
// Far enough that the tallest object (the billboard) never crosses the shadow camera's near plane.
const SUN_OFFSET = new THREE.Vector3(30, 60, 20);
// Trees and the billboard just outside the view still cast shadows into it.
const SHADOW_MARGIN = 8;

const renderer = new THREE.WebGLRenderer({ antialias: true });
// Above 1.5 the extra pixels cost far more GPU time than they add sharpness to flat-shaded shapes.
const MAX_PIXEL_RATIO = Math.min(window.devicePixelRatio, 1.5);
const MIN_PIXEL_RATIO = 0.6;
renderer.setPixelRatio(MAX_PIXEL_RATIO);
const adaptResolution = createResolutionGovernor({ max: MAX_PIXEL_RATIO, min: MIN_PIXEL_RATIO });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#f2e8cf');

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
function resize() {
  const aspect = window.innerWidth / window.innerHeight;
  // Portrait phones: grow the view vertically so at least MIN_VIEW_WIDTH stays visible sideways.
  const height = Math.max(VIEW_SIZE, MIN_VIEW_WIDTH / aspect);
  camera.left = (-height * aspect) / 2;
  camera.right = (height * aspect) / 2;
  camera.top = height / 2;
  camera.bottom = -height / 2;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
resize();
window.addEventListener('resize', resize);

scene.add(new THREE.HemisphereLight('#ffffff', '#6a994e', 1.2));
const sun = new THREE.DirectionalLight('#ffffff', 2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { near: 1, far: 200 });
scene.add(sun, sun.target);

scene.add(createGround({ size: WORLD_SIZE }));

// Far corner from the isometric camera, turned to face it head-on.
const BILLBOARD = { x: -38, z: -38, facing: Math.PI / 4 };
const billboard = createBillboard({
  ...BILLBOARD,
  text: { title: 'YOUR NAME', subtitle: 'Creative Developer', tagline: 'Drive around to explore my work  →' },
});
scene.add(billboard);

const trees = createTrees({ count: 40, halfSize: WORLD_SIZE / 2 - 4, clearings: [{ x: BILLBOARD.x, z: BILLBOARD.z, radius: 11 }] });
scene.add(trees);
const obstacles = [...trees.userData.colliders, ...billboard.userData.colliders];

const leaves = createLeaves();
scene.add(leaves);

const skidMarks = createSkidMarks();
const tyreSmoke = createTyreSmoke();
scene.add(skidMarks, tyreSmoke);

const carState = createCarState();
const car = createCarMesh();
scene.add(car);

const KEY_TO_INPUT = {
  KeyW: 'forward', ArrowUp: 'forward',
  KeyS: 'backward', ArrowDown: 'backward',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'boost', ShiftRight: 'boost',
  Space: 'handbrake',
};
const input = { forward: 0, backward: 0, left: 0, right: 0, boost: 0, handbrake: 0 };
function setKey(event, value) {
  const action = KEY_TO_INPUT[event.code];
  if (!action) return;
  input[action] = value;
  event.preventDefault();
}
window.addEventListener('keydown', (e) => setKey(e, 1));
window.addEventListener('keyup', (e) => setKey(e, 0));
window.addEventListener('blur', () => Object.keys(input).forEach((k) => (input[k] = 0)));

// Touch buttons: each finger is its own pointer, so steering and throttle can be held together.
for (const button of document.querySelectorAll('[data-input]')) {
  const press = (value) => (event) => {
    event.preventDefault();
    input[button.dataset.input] = value;
    button.classList.toggle('active', value === 1);
  };
  button.addEventListener('pointerdown', press(1));
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, press(0));
  button.addEventListener('contextmenu', (event) => event.preventDefault());
}

let targetZoom = 1;
const zoomBy = (factor) => (targetZoom = THREE.MathUtils.clamp(targetZoom * factor, MIN_ZOOM, MAX_ZOOM));

// Trackpad pinch arrives as ctrl+wheel, so preventing the default also stops the browser zooming the page.
window.addEventListener('wheel', (event) => {
  event.preventDefault();
  zoomBy(Math.exp(-event.deltaY * WHEEL_ZOOM_RATE));
}, { passive: false });

window.addEventListener('keydown', (event) => {
  if (event.code === 'Equal' || event.code === 'NumpadAdd') zoomBy(KEY_ZOOM_STEP);
  if (event.code === 'Minus' || event.code === 'NumpadSubtract') zoomBy(1 / KEY_ZOOM_STEP);
});

const pinchPointers = new Map();
let pinchDistance = 0;
const pointerGap = () => {
  const [a, b] = pinchPointers.values();
  return Math.hypot(a.x - b.x, a.y - b.y);
};
renderer.domElement.addEventListener('pointerdown', (event) => {
  pinchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pinchPointers.size === 2) pinchDistance = pointerGap();
});
renderer.domElement.addEventListener('pointermove', (event) => {
  if (!pinchPointers.has(event.pointerId)) return;
  pinchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pinchPointers.size !== 2) return;
  const distance = pointerGap();
  if (pinchDistance > 0) zoomBy(distance / pinchDistance);
  pinchDistance = distance;
});
for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
  renderer.domElement.addEventListener(type, (event) => {
    pinchPointers.delete(event.pointerId);
    pinchDistance = 0;
  });
}

const cameraTarget = new THREE.Vector3();

// Fit the sun's shadow box to the ground the camera sees, so shadows reach every edge at any zoom or aspect.
const VIEW_CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const viewDirection = new THREE.Vector3();
const groundCorner = new THREE.Vector3();
const shadowBounds = new THREE.Box3();
function fitShadowToView() {
  camera.updateMatrixWorld();
  sun.updateMatrixWorld();
  sun.target.updateMatrixWorld();
  sun.shadow.updateMatrices(sun);
  camera.getWorldDirection(viewDirection);
  shadowBounds.makeEmpty();
  for (const [x, y] of VIEW_CORNERS) {
    groundCorner.set(x, y, -1).unproject(camera);
    groundCorner.addScaledVector(viewDirection, -groundCorner.y / viewDirection.y);
    shadowBounds.expandByPoint(groundCorner.applyMatrix4(sun.shadow.camera.matrixWorldInverse));
  }
  Object.assign(sun.shadow.camera, {
    left: shadowBounds.min.x - SHADOW_MARGIN,
    right: shadowBounds.max.x + SHADOW_MARGIN,
    bottom: shadowBounds.min.y - SHADOW_MARGIN,
    top: shadowBounds.max.y + SHADOW_MARGIN,
  });
  sun.shadow.camera.updateProjectionMatrix();
}
const timer = new THREE.Timer();

renderer.setAnimationLoop((time) => {
  timer.update(time);
  const frameSeconds = timer.getDelta();
  const dt = Math.min(frameSeconds, 0.05);
  const pixelRatio = adaptResolution(frameSeconds);
  if (pixelRatio !== null) renderer.setPixelRatio(pixelRatio);

  stepCar(carState, input, dt, WORLD_SIZE / 2 - 2, obstacles);
  car.userData.sync(carState, dt);
  const { hit } = carState;
  if (hit && hit.speed > MIN_IMPACT_SPEED && trees.userData.colliders.includes(hit.obstacle)) leaves.userData.burst(hit.obstacle.x, hit.obstacle.z, Math.round(hit.speed * LEAVES_PER_SPEED));
  leaves.userData.update(dt);
  skidMarks.userData.update(carState, dt);
  tyreSmoke.userData.update(carState, dt);

  cameraTarget.lerp(car.position, 1 - Math.exp(-CAMERA_FOLLOW * dt));
  camera.position.copy(cameraTarget).add(ISO_OFFSET);
  camera.lookAt(cameraTarget);
  if (Math.abs(camera.zoom - targetZoom) > 1e-3) {
    camera.zoom = THREE.MathUtils.lerp(camera.zoom, targetZoom, 1 - Math.exp(-ZOOM_EASE * dt));
    camera.updateProjectionMatrix();
  }

  sun.position.copy(cameraTarget).add(SUN_OFFSET);
  sun.target.position.copy(cameraTarget);
  fitShadowToView();

  renderer.render(scene, camera);
});
