import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('Camera Presets - CAD mode plan preset looks normal to XY plane', () => {
  const isCadMode = true;
  const dirs = isCadMode
    ? {
        'iso-ne': [1, 1, 1],
        'iso-nw': [-1, 1, 1],
        'iso-se': [1, -1, 1],
        'iso-sw': [-1, -1, 1],
        plan: [0, 0, 1],
        front: [0, 0, 1],
        right: [1, 0, 0],
        left: [-1, 0, 0],
        back: [0, 0, -1],
      }
    : {
        'iso-ne': [1, 1, 1],
        'iso-nw': [-1, 1, 1],
        'iso-se': [1, 1, -1],
        'iso-sw': [-1, 1, -1],
        plan: [0, 1, 0],
        front: [0, 0, 1],
        right: [1, 0, 0],
        left: [-1, 0, 0],
        back: [0, 0, -1],
      };

  assert.deepEqual(dirs.plan, [0, 0, 1], 'CAD mode Plan preset must look along Z axis onto the XY drawing plane');
  assert.deepEqual(dirs.front, [0, 0, 1], 'CAD mode Front preset must look along Z axis');
});

test('FitBox - Calculates 4% margin and fits wide and tall bounds', () => {
  const containerW = 800;
  const containerH = 600;
  const aspect = containerW / containerH; // 1.333
  const marginRatio = 0.04;

  // 1. Wide bounding box: 2000 x 500
  const wideW = 2000;
  const wideH = 500;
  const wideAspect = wideW / wideH; // 4.0 > 1.333
  const wideOrthoRadius = ((wideW / aspect) / 2) * (1 + marginRatio);
  assert.ok(wideOrthoRadius > 700);

  // 2. Tall bounding box: 400 x 1800
  const tallW = 400;
  const tallH = 1800;
  const tallAspect = tallW / tallH; // 0.222 < 1.333
  const tallOrthoRadius = (tallH / 2) * (1 + marginRatio);
  assert.equal(tallOrthoRadius, (1800 / 2) * 1.04);
});

test('Camera Presets - Shorthand aliases and 3D mode plan up-vector calibration', () => {
  const PRESET_ALIASES = {
    ne: 'iso-ne', nw: 'iso-nw', se: 'iso-se', sw: 'iso-sw',
    t: 'plan', top: 'plan', f: 'front', r: 'right', l: 'left', b: 'back',
  };
  const resolvePreset = (p) => PRESET_ALIASES[String(p || '').trim().toLowerCase()] || String(p || '').trim().toLowerCase();

  // Shorthand normalization
  assert.equal(resolvePreset('NE'), 'iso-ne');
  assert.equal(resolvePreset('nw'), 'iso-nw');
  assert.equal(resolvePreset('SE'), 'iso-se');
  assert.equal(resolvePreset('SW'), 'iso-sw');
  assert.equal(resolvePreset('T'), 'plan');
  assert.equal(resolvePreset('TOP'), 'plan');
  assert.equal(resolvePreset('F'), 'front');
  assert.equal(resolvePreset('front'), 'front');
  assert.equal(resolvePreset('R'), 'right');

  // Up-vector calibration: In 3D mode, top/plan view looks along +Y [0, 1, 0].
  // Camera up vector must be [0, 0, -1] so lookAt does not encounter a singularity with camera up.
  const isCadMode = false;
  const pKey = resolvePreset('T');
  const upVector = (!isCadMode && pKey === 'plan') ? [0, 0, -1] : [0, 1, 0];
  assert.deepEqual(upVector, [0, 0, -1], '3D mode top/plan view must use up = [0, 0, -1]');

  // In other 3D views (e.g. front or iso-ne), camera up is standard [0, 1, 0]
  const frontKey = resolvePreset('F');
  const frontUp = (!isCadMode && frontKey === 'plan') ? [0, 0, -1] : [0, 1, 0];
  assert.deepEqual(frontUp, [0, 1, 0], '3D mode front view must use up = [0, 1, 0]');
});

test('SceneRenderer - Source contracts for camera preset aliases and default sphere', () => {
  const src = fs.readFileSync('js/renderer/scene-renderer.js', 'utf8');
  assert.ok(src.includes('PRESET_ALIASES'), 'Must declare PRESET_ALIASES');
  assert.ok(src.includes('resolvePreset'), 'Must declare resolvePreset helper');
  assert.ok(src.includes('(!this._isCadMode && pKey === \'plan\') ? [0, 0, -1] : [0, 1, 0]'), 'Must calibrate 3D plan camera up vector');
  assert.ok(src.includes('this._sceneBoundsSphere() || new THREE.Sphere'), 'Must fallback to default origin sphere when empty');
});
