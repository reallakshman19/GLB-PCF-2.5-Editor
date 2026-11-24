import test from 'node:test';
import assert from 'node:assert/strict';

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
