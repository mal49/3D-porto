import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const MAX_BLUR = 0.009;

// After tone mapping: a gentle S-curve, teal shadows and warm highlights, a little desaturation,
// faint colour fringing toward the edges, a vignette and moving film grain.
const FilmGrade = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, aspect: { value: 16 / 9 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform float aspect;
    varying vec2 vUv;
    void main() {
      vec2 fromCentre = vUv - 0.5;
      vec2 fringe = fromCentre * dot(fromCentre, fromCentre) * 0.012;
      vec3 c = vec3(texture2D(tDiffuse, vUv + fringe).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - fringe).b);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.3);
      float light = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c += mix(vec3(-0.015, 0.01, 0.035), vec3(0.035, 0.012, -0.03), light);
      c = mix(vec3(light), c, 0.9);
      float edge = length(fromCentre * vec2(aspect, 1.0)) / length(vec2(aspect, 1.0) * 0.5);
      c *= 1.0 - 0.45 * smoothstep(0.45, 1.05, edge);
      float grain = fract(sin(dot(vUv * 1000.0 + fract(time * 7.13), vec2(12.9898, 78.233))) * 43758.5453);
      c += (grain - 0.5) * 0.035;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

// The intro's film look, only built when the intro plays: depth of field on each shot's subject, then the grade.
export function createIntroLook(renderer, scene, camera) {
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bokeh = new BokehPass(scene, camera, { focus: 10, aperture: 0.02, maxblur: MAX_BLUR });
  const grade = new ShaderPass(FilmGrade);
  composer.addPass(renderPass);
  composer.addPass(bokeh);
  composer.addPass(new OutputPass());
  composer.addPass(grade);
  const inViewSpace = new THREE.Vector3();

  return {
    setSize(width, height, pixelRatio) {
      composer.setPixelRatio(pixelRatio);
      composer.setSize(width, height);
      grade.uniforms.aspect.value = width / height;
    },
    // `focus` is a world point to keep sharp, or null for no depth of field (the orthographic overhead view).
    render(cam, focus, aperture, time) {
      renderPass.camera = cam;
      bokeh.camera = cam;
      bokeh.enabled = Boolean(focus && cam.isPerspectiveCamera);
      if (bokeh.enabled) {
        // The seat camera rides inside the car, so its parents must be current too.
        cam.updateWorldMatrix(true, false);
        // BokehPass focuses at a distance along the view direction, i.e. minus the point's view-space depth.
        inViewSpace.copy(focus).applyMatrix4(cam.matrixWorldInverse);
        bokeh.uniforms.focus.value = -inViewSpace.z;
        bokeh.uniforms.aperture.value = aperture;
      }
      grade.uniforms.time.value = time;
      composer.render();
    },
  };
}
