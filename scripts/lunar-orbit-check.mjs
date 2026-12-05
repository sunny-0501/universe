// Deterministic regression for the shared Earth/Moon model used by the real page.
import assert from 'node:assert/strict';
import * as THREE from '../content/vendor/three.module.js';
import * as ASTRO from '../content/astronomy-primitives.mjs';
import { buildEarth } from '../content/cosmic-bodies.mjs';

let checks = 0;
const check = (condition, label) => { assert.ok(condition, label); checks++; console.log('PASS ' + label); };
for (const mobile of [false, true]) {
  const label = mobile ? 'mobile' : 'desktop';
  const geometries = new Set(), materials = new Set();
  const maps = Object.fromEntries(['earth', 'clouds', 'moon'].map(name => [name, new THREE.Texture()]));
  const root = new THREE.Group();
  const earth = buildEarth({ THREE, ASTRO, mobile, root, maps,
    ownGeometry: value => (geometries.add(value), value),
    ownMaterial: value => (materials.add(value), value)
  });
  try {
    const period = earth.moonOrbit?.period ?? 48;
    const sample = time => {
      earth.update(time, 1, 1); root.updateMatrixWorld(true);
      const position = earth.moon.getWorldPosition(new THREE.Vector3());
      const center = earth.globe.getWorldPosition(new THREE.Vector3());
      const face = new THREE.Vector3(1, 0, 0).applyQuaternion(earth.moon.getWorldQuaternion(earth.moon.quaternion.clone()));
      return { time, position, distance: position.distanceTo(center), facing: face.dot(center.clone().sub(position).normalize()), depthWrite: earth.moon.material.depthWrite };
    };
    const samples = [0, .25, .5, .75, 1].map(fraction => sample(period * fraction));
    console.log(label + ' orbit positions: ' + JSON.stringify(samples.map(value => ({ time: value.time, position: value.position.toArray() }))));
    check(Math.max(...samples.map(value => value.position.distanceTo(samples[0].position))) > 1.5, label + ' Moon position revolves around Earth rather than staying fixed');
    check(samples[0].position.distanceTo(samples.at(-1).position) < 1e-8, label + ' one complete revolution closes the orbit');
    check(samples.every(value => Math.abs(value.distance - samples[0].distance) < 1e-8 && value.distance > 1 + .205), label + ' orbit stays at a constant safe distance from Earth');
    check(samples.some(value => value.position.z > 1) && samples.some(value => value.position.z < -1), label + ' Moon passes both in front of and behind Earth');
    check(samples.every(value => value.facing > .99999), label + ' the same lunar face stays oriented toward Earth');
    check(earth.moon.parent !== earth.globe && samples.every(value => value.depthWrite), label + ' lunar revolution is independent of Earth spin and supports depth occlusion');
    const reference = sample(period * .27).position;
    sample(period * .81);
    check(sample(period * .27).position.distanceTo(reference) < 1e-10, label + ' orbit is deterministic under reverse time sampling');
    root.position.set(7, -2, 4); root.rotation.set(.4, -.7, .2);
    check(sample(period * .33).facing > .99999, label + ' tidal orientation survives user rotation of the whole view');
    earth.update(period * .3, 0, 1);
    check(!earth.moon.visible && !earth.moon.material.depthWrite, label + ' hidden Moon leaves no depth ghost');
  } finally {
    for (const value of geometries) value.dispose();
    for (const value of materials) value.dispose();
    for (const value of Object.values(maps)) value.dispose();
  }
}
console.log(`Lunar orbit regression passed: ${checks} checks.`);
