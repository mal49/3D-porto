import * as THREE from 'three';
import { createCarMesh, createCarState, stepCar } from './car.js';
import { createTrees } from './trees.js';

const WORLD_SIZE = 100;
const VIEW_SIZE = 30;
const MIN_VIEW_WIDTH = 20;
const ISO_OFFSET = new THREE.Vector3(50, 50, 50);
const CAMERA_FOLLOW = 5;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 100 });
scene.add(sun, sun.target);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE),
  new THREE.MeshStandardMaterial({ color: '#a7c957' }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const grid = new THREE.GridHelper(WORLD_SIZE, WORLD_SIZE / 4, '#6a994e', '#6a994e');
grid.position.y = 0.01;
scene.add(grid);

const trees = createTrees({ count: 40, halfSize: WORLD_SIZE / 2 - 4 });
scene.add(trees);

const carState = createCarState();
const car = createCarMesh();
scene.add(car);

const KEY_TO_INPUT = {
  KeyW: 'forward', ArrowUp: 'forward',
  KeyS: 'backward', ArrowDown: 'backward',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'boost', ShiftRight: 'boost',
};
const input = { forward: 0, backward: 0, left: 0, right: 0, boost: 0 };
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

const cameraTarget = new THREE.Vector3();
const timer = new THREE.Timer();

renderer.setAnimationLoop((time) => {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.05);

  stepCar(carState, input, dt, WORLD_SIZE / 2 - 2, trees.userData.colliders);
  car.userData.sync(carState, dt);

  cameraTarget.lerp(car.position, 1 - Math.exp(-CAMERA_FOLLOW * dt));
  camera.position.copy(cameraTarget).add(ISO_OFFSET);
  camera.lookAt(cameraTarget);

  sun.position.copy(car.position).add(new THREE.Vector3(15, 30, 10));
  sun.target.position.copy(car.position);

  renderer.render(scene, camera);
});
