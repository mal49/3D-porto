import * as THREE from 'three';
import { createCarMesh, createCarState, stepCar, MIRROR_GLASS_LAYER } from './car.js';
import { createTrees, TREE_OVERHEAD_LAYER, TREE_DETAIL_LAYER } from './trees.js';
import { createLeaves } from './leaves.js';
import { createBillboard, drawAdFace } from './billboard.js';
import nekolabzLogo from '../assets/intro-ad/nekolabz-logo.png';
import { createGround, GROUND_DETAIL_LAYER } from './ground.js';
import { createSkidMarks, createTyreSmoke } from './tyre-effects.js';
import { createResolutionGovernor } from './resolution.js';
import { driveToward, stickAsGamepad } from './touch-drive.js';
import { startTransition, advanceTransition, curvePoint } from './view-transition.js';
import { createIntro, INTRO_SECONDS, NARRATION, SIRENS_ON, narrationAt } from './intro.js';
import { createPoliceCar } from './police.js';
import { createExplosion } from './explosion.js';
import { createIntroLook } from './intro-look.js';
import { playIntroSound } from './intro-sound.js';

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
// Driver view: shadows cover this patch of ground around the car, as [sideways, ahead] corners; fog hides beyond it.
const DRIVER_SHADOW_AREA = [[-8, -6], [8, -6], [35, 50], [-35, 50]];
// One fog, always on (so no shader swap mid-flight): out of sight overhead, closing in to 30-80 in the driver's seat.
const FOG = new THREE.Fog('#f2e8cf', 400, 500);
const FOG_OVERHEAD = [400, 500];
const FOG_DRIVER = [30, 80];
// Camera flight between views: swings down behind the car, then drops through the roof into the seat.
const TRANSITION_SECONDS = 0.8;
// Field of view at the flight's overhead end, from far enough back to frame like the orthographic view.
// Narrow, so the perspective there is nearly flat and the hand-over to the isometric camera does not visibly snap.
const FLIGHT_OVERHEAD_FOV = 12;
// Near clip eases with the flight: far out, a larger near plane keeps ground details from depth-fighting.
const FLIGHT_NEAR = [2, 0.05];
const DRIVER_FOV = 72;
const CHASE_BEHIND = 9;
const CHASE_ABOVE = 4.5;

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
// Driver's seat: left side of the cabin at seated head height, looking down the bonnet (+Z) with a slight downward tilt.
// The body shell's faces point outward, so from inside they are culled and the cockpit model shows instead.
const driverCamera = new THREE.PerspectiveCamera(DRIVER_FOV, 1, 0.05, 200);
driverCamera.position.set(0.4, 1.62, -0.35);
driverCamera.rotation.set(-0.08, Math.PI, 0, 'YXZ');
let view = 'overhead';
// 0 overhead ... 1 driver's seat; eases during a flight and drives fog, cockpit, grass, mirrors and shadow area.
let driverness = 0;
let transition = null;
const flightCamera = new THREE.PerspectiveCamera(FLIGHT_OVERHEAD_FOV, 1, 0.05, 2000);
// Intro shots set their own field of view; this one is only the default.
const introCamera = new THREE.PerspectiveCamera(40, 1, 0.05, 300);
function resize() {
  const aspect = window.innerWidth / window.innerHeight;
  // Portrait phones: grow the view vertically so at least MIN_VIEW_WIDTH stays visible sideways.
  const height = Math.max(VIEW_SIZE, MIN_VIEW_WIDTH / aspect);
  camera.left = (-height * aspect) / 2;
  camera.right = (height * aspect) / 2;
  camera.top = height / 2;
  camera.bottom = -height / 2;
  camera.updateProjectionMatrix();
  driverCamera.aspect = aspect;
  driverCamera.updateProjectionMatrix();
  introCamera.aspect = aspect;
  // Portrait screens widen the intro's shots so they keep a square shot's sideways framing.
  introCamera.zoom = Math.min(1, aspect);
  introCamera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
resize();
window.addEventListener('resize', resize);

scene.add(new THREE.HemisphereLight('#ffffff', '#6a994e', 1.2));
const sun = new THREE.DirectionalLight('#ffffff', 2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
// Without it the car's flat bonnet shades itself in moiré stripes, most visible from the driver's seat.
sun.shadow.normalBias = 0.04;
Object.assign(sun.shadow.camera, { near: 1, far: 200 });
scene.add(sun, sun.target);

const ground = createGround({ size: WORLD_SIZE });
scene.add(ground);

// Far corner from the isometric camera, turned to face it head-on.
const BILLBOARD = { x: -38, z: -38, facing: Math.PI / 4 };
const BILLBOARD_TEXT = { title: 'YOUR NAME', subtitle: 'Creative Developer', tagline: 'Drive around to explore my work  →' };
// The advert the billboard shows in the intro; `crop` is the logo's ink inside its image, [x, y, width, height].
const BILLBOARD_AD = { crop: [150, 190, 900, 235], headline: 'Websites & systems, built for you', action: 'DM me  ·  nekolabz.my' };
const billboard = createBillboard({ ...BILLBOARD, text: BILLBOARD_TEXT });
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
car.add(driverCamera);
scene.add(car);

const viewButton = document.getElementById('view-toggle');
scene.fog = FOG;
function applyDriverness(amount) {
  driverness = amount;
  // The cockpit and grass stay on for the whole flight, so they are already there when the camera drops into the seat.
  car.userData.setCockpit(amount > 0);
  ground.userData.detail.visible = amount > 0;
  FOG.near = THREE.MathUtils.lerp(FOG_OVERHEAD[0], FOG_DRIVER[0], amount);
  FOG.far = THREE.MathUtils.lerp(FOG_OVERHEAD[1], FOG_DRIVER[1], amount);
}
// Controls switch at once; the camera flies there unless `animate` is off (used for shader pre-compiling).
function setView(next, { animate = true } = {}) {
  view = next;
  viewButton.setAttribute('aria-pressed', String(view === 'driver'));
  if (animate) {
    transition = startTransition(transition, view === 'driver');
  } else {
    transition = null;
    applyDriverness(view === 'driver' ? 1 : 0);
  }
}
const toggleView = () => intro || setView(view === 'driver' ? 'overhead' : 'driver');
window.addEventListener('keydown', (event) => {
  if (event.code === 'KeyC' && !event.repeat) toggleView();
});
viewButton.addEventListener('click', toggleView);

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
  // During the intro the script drives.
  if (!action || (value && intro)) return;
  input[action] = value;
  event.preventDefault();
}
window.addEventListener('keydown', (e) => setKey(e, 1));
window.addEventListener('keyup', (e) => setKey(e, 0));
window.addEventListener('blur', () => Object.keys(input).forEach((k) => (input[k] = 0)));

// DRIFT button: its own pointer, so it can be held while the other thumb steers.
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
const zoomBy = (factor) => intro || (targetZoom = THREE.MathUtils.clamp(targetZoom * factor, MIN_ZOOM, MAX_ZOOM));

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

// Controls card: collapsible, and the choice is remembered in this browser only.
const CONTROLS_COLLAPSED_KEY = 'controls-collapsed';
const controlsCard = document.getElementById('controls');
const controlsToggle = document.getElementById('controls-toggle');
function setControlsCollapsed(collapsed) {
  controlsCard.toggleAttribute('data-collapsed', collapsed);
  controlsToggle.setAttribute('aria-expanded', String(!collapsed));
  try {
    localStorage.setItem(CONTROLS_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // Storage can be blocked (private mode); the card still works, it just is not remembered.
  }
}
let storedCollapsed = null;
try {
  storedCollapsed = localStorage.getItem(CONTROLS_COLLAPSED_KEY);
} catch {
  // Blocked storage: fall back to showing the card.
}
setControlsCollapsed(storedCollapsed === '1');
controlsToggle.addEventListener('click', () => setControlsCollapsed(!controlsCard.hasAttribute('data-collapsed')));
// On touch the card folds away after the first drag, once the player has the idea.
let controlsFoldedByDrag = false;

// Touch joystick: appears under the thumb, and the car heads whichever way the thumb points on screen.
const STICK_RADIUS = 60;
const STICK_DEAD_ZONE = 0.15;
const STICK_KEYS = ['forward', 'backward', 'left', 'right', 'boost'];
const stickElement = document.getElementById('stick');
const stickKnob = stickElement.querySelector('.knob');
const stick = { pointerId: null, originX: 0, originY: 0, dx: 0, dy: 0 };
function releaseStick() {
  if (stick.pointerId === null) return;
  stick.pointerId = null;
  stickElement.classList.remove('active', 'boost');
  for (const key of STICK_KEYS) input[key] = 0;
}
renderer.domElement.addEventListener('pointerdown', (event) => {
  // The pinch listener above has already counted this finger: a second one on the field means zoom, not drive.
  if (pinchPointers.size > 1) return releaseStick();
  if (event.pointerType !== 'touch' || stick.pointerId !== null) return;
  Object.assign(stick, { pointerId: event.pointerId, originX: event.clientX, originY: event.clientY, dx: 0, dy: 0 });
  stickElement.style.left = `${event.clientX}px`;
  stickElement.style.top = `${event.clientY}px`;
  stickKnob.style.transform = '';
  stickElement.classList.add('active');
  if (!controlsFoldedByDrag) {
    controlsFoldedByDrag = true;
    setControlsCollapsed(true);
  }
});
renderer.domElement.addEventListener('pointermove', (event) => {
  if (event.pointerId !== stick.pointerId) return;
  const dx = event.clientX - stick.originX;
  const dy = event.clientY - stick.originY;
  const clamp = Math.min(1, STICK_RADIUS / (Math.hypot(dx, dy) || 1));
  stick.dx = dx * clamp;
  stick.dy = dy * clamp;
  stickKnob.style.transform = `translate(${stick.dx}px, ${stick.dy}px)`;
});
for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
  renderer.domElement.addEventListener(type, (event) => {
    if (event.pointerId === stick.pointerId) releaseStick();
  });
}

const cameraTarget = new THREE.Vector3();

// Fit the sun's shadow box to the ground the camera sees, so shadows reach every edge at any zoom or aspect.
const VIEW_CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const viewDirection = new THREE.Vector3();
const groundCorner = new THREE.Vector3();
const shadowBounds = new THREE.Box3();

// The ground point under a screen position (normalized device coordinates), for the orthographic camera.
function groundPointAt(x, y, target) {
  camera.getWorldDirection(viewDirection);
  target.set(x, y, -1).unproject(camera);
  return target.addScaledVector(viewDirection, -target.y / viewDirection.y);
}

function fitShadowToView() {
  camera.updateMatrixWorld();
  sun.updateMatrixWorld();
  sun.target.updateMatrixWorld();
  sun.shadow.updateMatrices(sun);
  shadowBounds.makeEmpty();
  if (driverness > 0.6) {
    const sin = Math.sin(carState.heading);
    const cos = Math.cos(carState.heading);
    for (const [side, ahead] of DRIVER_SHADOW_AREA) {
      groundCorner.set(car.position.x + sin * ahead + cos * side, 0, car.position.z + cos * ahead - sin * side);
      shadowBounds.expandByPoint(groundCorner.applyMatrix4(sun.shadow.camera.matrixWorldInverse));
    }
  } else {
    for (const [x, y] of VIEW_CORNERS) {
      shadowBounds.expandByPoint(groundPointAt(x, y, groundCorner).applyMatrix4(sun.shadow.camera.matrixWorldInverse));
    }
  }
  Object.assign(sun.shadow.camera, {
    left: shadowBounds.min.x - SHADOW_MARGIN,
    right: shadowBounds.max.x + SHADOW_MARGIN,
    bottom: shadowBounds.min.y - SHADOW_MARGIN,
    top: shadowBounds.max.y + SHADOW_MARGIN,
  });
  sun.shadow.camera.updateProjectionMatrix();
}
const stickScreen = new THREE.Vector3();
const stickGround = new THREE.Vector3();
function applyStick() {
  const push = Math.min(Math.hypot(stick.dx, stick.dy) / STICK_RADIUS, 1);
  if (push < STICK_DEAD_ZONE) {
    for (const key of STICK_KEYS) input[key] = 0;
    return;
  }
  if (view === 'driver') {
    Object.assign(input, stickAsGamepad(stick.dx / STICK_RADIUS, stick.dy / STICK_RADIUS));
    stickElement.classList.toggle('boost', input.boost === 1);
    return;
  }
  // Step from the car's spot on screen in the thumb's direction, and see where that lands on the ground.
  stickScreen.copy(car.position).project(camera);
  groundPointAt(stickScreen.x + stick.dx / window.innerWidth, stickScreen.y - stick.dy / window.innerHeight, stickGround);
  const heading = Math.atan2(stickGround.x - car.position.x, stickGround.z - car.position.z);
  Object.assign(input, driveToward(carState, heading, push));
  stickElement.classList.toggle('boost', input.boost === 1);
}

// Reveal the world once shaders are compiled and a first frame is on screen, so it opens without a stutter.
const loader = document.getElementById('loader');
let loaded = false;
// Compile the driver's seat too (fog, cockpit, grass), so the first switch to it does not stutter.
// Only the visible scene is compiled, and that happens synchronously inside the call, so the view flips back at once.
function compileDriverView() {
  setView('driver', { animate: false });
  const compiled = renderer.compileAsync(scene, driverCamera);
  setView('overhead', { animate: false });
  return compiled;
}
Promise.all([renderer.compileAsync(scene, camera), compileDriverView()])
  // A failed pre-compile is not fatal: the first render compiles the same shaders, just less smoothly.
  .catch(() => {})
  .then(() => requestAnimationFrame(() => {
    loaded = true;
    loader.classList.add('done');
    loader.addEventListener('transitionend', () => loader.remove(), { once: true });
    if (new URLSearchParams(location.search).has('intro')) startIntro();
  }));

// Intro: a scripted 30 s of camera cuts over the live scene, played at ?intro and rendered to video by scripts/record-intro.mjs.
// Opened without a click, browsers keep its music muted.
const introOverlay = document.getElementById('intro');
const introCaption = document.getElementById('intro-caption');
// The intro ends like an old film: "fin", the end.
document.getElementById('intro-title-name').textContent = 'Fin';
let intro = null;
let introStartedAt = 0;
let introTime = 0;
let introFocus = null;
let introLine = -1;
// Slow motion: the current shot's speed for the car, petals and smoke.
let simScale = 1;
let introLook = null;
// Built on first play: the police cars and the crash, which leave the world when the intro ends.
let introProps = null;
let music = null;
function sizeIntroLook() {
  introLook?.setSize(window.innerWidth, window.innerHeight, renderer.getPixelRatio());
}
window.addEventListener('resize', sizeIntroLook);
function startIntro() {
  intro = createIntro({ trees: trees.userData.colliders, obstacles, halfSize: WORLD_SIZE / 2 - 2, billboard: BILLBOARD, leaves });
  introLook ??= createIntroLook(renderer, scene, introCamera);
  sizeIntroLook();
  if (!introProps) {
    introProps = { police: [createPoliceCar(), createPoliceCar()], explosion: createExplosion(), ad: null };
    const logo = new Image();
    logo.src = nekolabzLogo;
    // Until the logo loads the billboard keeps its usual face.
    logo.decode().then(() => (introProps.ad = drawAdFace({ image: logo, ...BILLBOARD_AD })), () => {});
  }
  scene.add(...introProps.police, introProps.explosion);
  try {
    music = playIntroSound();
  } catch (error) {
    // No Web Audio: the picture still plays, silently.
    console.warn('Intro sound could not start:', error);
  }
  // Wall clock, not summed frame times: frames are clamped and pause in hidden tabs, while the music keeps going.
  introStartedAt = performance.now();
  introOverlay.hidden = false;
  document.body.classList.add('intro-playing');
  document.getElementById('intro-skip').focus();
}
// Animations restart only after a reflow between removing and re-adding the class.
function replay(element, className) {
  element.classList.remove(className);
  void element.offsetWidth;
  element.classList.add(className);
}
// Runs the intro for this frame, between the car's physics step and its mesh sync, so a cut moves the car before it is drawn.
function introFrame(simDt) {
  const t = (performance.now() - introStartedAt) / 1000;
  if (t >= INTRO_SECONDS) return endIntro();
  intro.stepCops(simDt);
  const { shot, input: scripted, entered, focus, timeScale, explode } = intro.frame(t, carState, introCamera);
  Object.assign(input, scripted);
  introTime = t;
  introFocus = focus;
  simScale = timeScale;
  const { police, explosion } = introProps;
  intro.cops.forEach((cop, i) => {
    police[i].visible = cop.visible;
    if (cop.visible && !cop.crashed) police[i].userData.sync(cop.state, simDt);
    police[i].userData.setLights(t >= SIRENS_ON && !cop.crashed, t);
  });
  if (explode) {
    explosion.userData.trigger(explode.x, explode.z, police[0], explode.away);
    leaves.userData.burst(explode.x, explode.z, 160);
    replay(introOverlay, 'flash');
  }
  explosion.userData.update(simDt);
  if (entered) {
    applyDriverness(shot.driverness);
    if (shot.flash) replay(introOverlay, 'flash');
    billboard.userData.setFace(shot.ad ? introProps.ad : null);
    introOverlay.classList.toggle('title', Boolean(shot.title));
  }
  // Subtitles follow the voice-over, each held for as long as its line is spoken.
  const line = narrationAt(t);
  if (line !== introLine && line !== -1) {
    const { text, from, to } = NARRATION[line];
    introCaption.textContent = text;
    introCaption.style.animationDuration = `${to - from + 0.6}s`;
    replay(introCaption, 'show');
  }
  introLine = line;
  return shot;
}
// Shared by the natural end and Skip: hands a clean, parked car and the overhead view to the player.
function endIntro() {
  if (!intro) return null;
  intro = null;
  simScale = 1;
  introLine = -1;
  introProps.explosion.userData.reset();
  billboard.userData.setFace(null);
  scene.remove(...introProps.police, introProps.explosion);
  music?.stop(1.2);
  music = null;
  Object.assign(carState, createCarState());
  Object.keys(input).forEach((k) => (input[k] = 0));
  setView('overhead', { animate: false });
  cameraTarget.set(0, 0, 0);
  targetZoom = 1;
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  introOverlay.classList.add('closing');
  introOverlay.addEventListener('transitionend', () => (introOverlay.hidden = true), { once: true });
  document.body.classList.remove('intro-playing');
  return null;
}
document.getElementById('intro-skip').addEventListener('click', endIntro);
window.addEventListener('keydown', (event) => {
  if (event.code === 'Escape') endIntro();
});

// Mirrors render after the main view (a frame behind, which is invisible) and reuse its shadow map.
// Only the driver sees mirror glass; from overhead the mirrors keep their plain dark backs.
driverCamera.layers.enable(MIRROR_GLASS_LAYER);
driverCamera.layers.enable(GROUND_DETAIL_LAYER);
function renderMirrors() {
  renderer.shadowMap.autoUpdate = false;
  // The reverse camera only draws while its screen is showing it.
  const feeds = carState.reversing ? [...car.userData.mirrors, car.userData.reverseCamera] : car.userData.mirrors;
  for (const { camera: mirrorCamera, target } of feeds) {
    renderer.setRenderTarget(target);
    renderer.render(scene, mirrorCamera);
  }
  renderer.setRenderTarget(null);
  renderer.shadowMap.autoUpdate = true;
}

flightCamera.layers.enable(MIRROR_GLASS_LAYER);
flightCamera.layers.enable(GROUND_DETAIL_LAYER);
for (const layer of [MIRROR_GLASS_LAYER, GROUND_DETAIL_LAYER, TREE_DETAIL_LAYER]) introCamera.layers.enable(layer);
// Blocky trees from overhead and in the small mirrors, detailed ones from the driver's seat. The blocky ones cast
// every tree shadow: once the shadow camera has an extra layer, three.js uses its layers for the shadow pass.
camera.layers.enable(TREE_OVERHEAD_LAYER);
sun.shadow.camera.layers.enable(TREE_OVERHEAD_LAYER);
for (const { camera: mirrorCamera } of car.userData.mirrors) mirrorCamera.layers.enable(TREE_OVERHEAD_LAYER);
driverCamera.layers.enable(TREE_DETAIL_LAYER);
// Low and close to the ground, the reverse camera gets the detailed grass and trees.
car.userData.reverseCamera.camera.layers.enable(TREE_DETAIL_LAYER);
car.userData.reverseCamera.camera.layers.enable(GROUND_DETAIL_LAYER);
const ISO_DIRECTION = ISO_OFFSET.clone().normalize();
const overheadSpot = new THREE.Vector3();
const seatSpot = new THREE.Vector3();
const seatTurn = new THREE.Quaternion();
const chaseSpot = new THREE.Vector3();
const seatAim = new THREE.Vector3();
const flightAim = new THREE.Vector3();
// Advances any camera flight and returns the camera to draw this frame.
function viewCamera(dt) {
  if (!transition) return view === 'driver' ? driverCamera : camera;
  const { driverness: amount, done } = advanceTransition(transition, dt, TRANSITION_SECONDS);
  applyDriverness(amount);
  if (done) transition = null;

  // Overhead end: a perspective camera far enough along the isometric line to frame what the orthographic one shows.
  const viewHeight = (camera.top - camera.bottom) / camera.zoom;
  overheadSpot.copy(cameraTarget).addScaledVector(ISO_DIRECTION, viewHeight / 2 / Math.tan(THREE.MathUtils.degToRad(FLIGHT_OVERHEAD_FOV / 2)));
  car.updateMatrixWorld();
  driverCamera.getWorldPosition(seatSpot);
  driverCamera.getWorldQuaternion(seatTurn);
  // Bend the path behind the car, so the camera arrives from the back like a chase camera rather than through the windscreen.
  chaseSpot.set(
    car.position.x - Math.sin(carState.heading) * CHASE_BEHIND,
    CHASE_ABOVE,
    car.position.z - Math.cos(carState.heading) * CHASE_BEHIND,
  );
  curvePoint(overheadSpot, chaseSpot, seatSpot, amount, flightCamera.position);
  // Aim (never roll) at a point sliding from the car, where the overhead camera looks, to straight ahead of the seat.
  seatAim.set(0, 0, -10).applyQuaternion(seatTurn).add(seatSpot);
  flightCamera.lookAt(flightAim.lerpVectors(cameraTarget, seatAim, amount));
  flightCamera.fov = THREE.MathUtils.lerp(FLIGHT_OVERHEAD_FOV, DRIVER_FOV, amount);
  flightCamera.near = THREE.MathUtils.lerp(FLIGHT_NEAR[0], FLIGHT_NEAR[1], amount);
  // Swap tree looks halfway, while the camera is moving fastest.
  flightCamera.layers.enable(amount < 0.5 ? TREE_OVERHEAD_LAYER : TREE_DETAIL_LAYER);
  flightCamera.layers.disable(amount < 0.5 ? TREE_DETAIL_LAYER : TREE_OVERHEAD_LAYER);
  flightCamera.aspect = window.innerWidth / window.innerHeight;
  flightCamera.updateProjectionMatrix();
  return done ? (view === 'driver' ? driverCamera : camera) : flightCamera;
}

const timer = new THREE.Timer();

renderer.setAnimationLoop((time) => {
  timer.update(time);
  const frameSeconds = timer.getDelta();
  const dt = Math.min(frameSeconds, 0.05);
  // Startup frames stall on shader compiles; judging the GPU on them would drop resolution on fast machines.
  const pixelRatio = loaded ? adaptResolution(frameSeconds) : null;
  if (pixelRatio !== null) {
    renderer.setPixelRatio(pixelRatio);
    sizeIntroLook();
  }

  if (stick.pointerId !== null && !intro) applyStick();
  if (driverness > 0) {
    ground.userData.windTime.value = time / 1000;
    ground.userData.updateDetail(car.position);
  }
  const simDt = dt * simScale;
  stepCar(carState, input, simDt, WORLD_SIZE / 2 - 2, obstacles);
  const shot = intro && introFrame(simDt);
  car.userData.sync(carState, simDt);
  const { hit } = carState;
  if (hit && hit.speed > MIN_IMPACT_SPEED && trees.userData.colliders.includes(hit.obstacle)) leaves.userData.burst(hit.obstacle.x, hit.obstacle.z, Math.round(hit.speed * LEAVES_PER_SPEED));
  leaves.userData.update(simDt);
  skidMarks.userData.update(carState, simDt);
  tyreSmoke.userData.update(carState, simDt);

  // In the intro the sun and its shadows follow whatever the shot is about.
  if (shot) cameraTarget.set(introFocus?.x ?? car.position.x, 0, introFocus?.z ?? car.position.z);
  else cameraTarget.lerp(car.position, 1 - Math.exp(-CAMERA_FOLLOW * dt));
  camera.position.copy(cameraTarget).add(ISO_OFFSET);
  camera.lookAt(cameraTarget);
  if (Math.abs(camera.zoom - targetZoom) > 1e-3) {
    camera.zoom = THREE.MathUtils.lerp(camera.zoom, targetZoom, 1 - Math.exp(-ZOOM_EASE * dt));
    camera.updateProjectionMatrix();
  }

  sun.position.copy(cameraTarget).add(SUN_OFFSET);
  sun.target.position.copy(cameraTarget);
  const renderCamera = shot ? (shot.seat ? driverCamera : shot.overhead ? camera : introCamera) : viewCamera(dt);
  fitShadowToView();

  if (shot) introLook.render(renderCamera, introFocus, shot.aperture, introTime);
  else renderer.render(scene, renderCamera);
  if (driverness > 0) renderMirrors();
});
