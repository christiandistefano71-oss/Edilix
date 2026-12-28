import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countSpatialMemory,
  extractSobelEdgeCloud,
  formatSpatialMemoryPillText,
  formatSpatialMemorySummaryForAI,
  mergeDetectedSpatialAnchor,
  normalizeSpatialAnchorType,
  projectSpatialAnchorToScreen,
  screenPointToWorldAngles,
} from './spatialEngine.ts';
import type { SpatialAnchor } from '../types.ts';

test('extractSobelEdgeCloud detects crisp vertical wall/door edge line and micro-points', () => {
  const width = 40;
  const height = 40;
  const rgba = new Uint8ClampedArray(width * height * 4);

  // Draw a sharp vertical edge down the middle (dark left, bright right)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const val = x >= 20 ? 240 : 20;
      const idx = (y * width + x) * 4;
      rgba[idx] = val;
      rgba[idx + 1] = val;
      rgba[idx + 2] = val;
      rgba[idx + 3] = 255;
    }
  }

  const cloud = extractSobelEdgeCloud(rgba, width, height, 40, 120);
  assert.ok(cloud.points.length >= 10);
  assert.ok(cloud.segments.length >= 1);
  assert.equal(cloud.segments[0].orientation, 'v');
});

test('screenPointToWorldAngles and projectSpatialAnchorToScreen track 3D anchor smoothly with gyro rotation', () => {
  const world = screenPointToWorldAngles(50, 50, 90, 0, 60, 78);
  assert.equal(world.headingDeg, 90);
  assert.equal(world.pitchDeg, 0);

  const anchor: SpatialAnchor = {
    id: 'a1',
    type: 'scatoletta',
    label: 'Scatoletta 503',
    roomName: 'Soggiorno',
    headingDeg: world.headingDeg,
    pitchDeg: world.pitchDeg,
    firstSeenAt: 1,
    lastSeenAt: 1,
    hits: 1,
  };

  // Looking straight at it -> centered
  const centerProj = projectSpatialAnchorToScreen(anchor, 90, 0, 60, 78);
  assert.equal(centerProj.visible, true);
  assert.equal(centerProj.xPct, 50);
  assert.equal(centerProj.yPct, 50);

  // Rotating right by +15° -> badge shifts LEFT on screen!
  const turnedRight = projectSpatialAnchorToScreen(anchor, 105, 0, 60, 78);
  assert.equal(turnedRight.visible, true);
  assert.ok(turnedRight.xPct < 30);

  // Turning 120° away -> hidden off-screen
  const away = projectSpatialAnchorToScreen(anchor, 210, 0, 60, 78);
  assert.equal(away.visible, false);
});

test('mergeDetectedSpatialAnchor drops mirror reflections and deduplicates repeated passes', () => {
  let memory: SpatialAnchor[] = [];

  // Mirror reflection must be rejected
  memory = mergeDetectedSpatialAnchor(
    memory,
    { type: 'porta', label: 'Porta riflessa', xPct: 50, yPct: 50, isMirrorReflection: true },
    'Bagno',
    0,
    0,
    1000,
  );
  assert.equal(memory.length, 0);

  // First sighting of Scatoletta 503
  memory = mergeDetectedSpatialAnchor(
    memory,
    { type: 'scatoletta', label: 'Scatoletta 503', xPct: 50, yPct: 50 },
    'Soggiorno',
    40,
    0,
    1100,
  );
  assert.equal(memory.length, 1);

  // Second pass slightly shifted by 8° -> merged into same anchor (hits = 2), NOT duplicated
  memory = mergeDetectedSpatialAnchor(
    memory,
    { type: 'scatoletta', label: 'Presa 503', xPct: 50, yPct: 50 },
    'Soggiorno',
    48,
    2,
    1200,
  );
  assert.equal(memory.length, 1);
  assert.equal(memory[0].hits, 2);

  // Distinct water point far away -> added
  memory = mergeDetectedSpatialAnchor(
    memory,
    { type: 'punto_acqua', label: 'Attacco acqua', xPct: 50, yPct: 50 },
    'Cucina',
    180,
    -5,
    1300,
  );
  memory = mergeDetectedSpatialAnchor(
    memory,
    { type: 'porta', label: 'Porta 80cm', xPct: 50, yPct: 50 },
    'Soggiorno',
    120,
    0,
    1400,
  );

  const counts = countSpatialMemory(memory);
  assert.equal(counts.scatolette, 1);
  assert.equal(counts.puntiAcqua, 1);
  assert.equal(counts.porte, 1);

  const pill = formatSpatialMemoryPillText(memory);
  assert.ok(pill.includes('1 Scat.'));
  assert.ok(pill.includes('1 Acqua'));
  assert.ok(pill.includes('1 Porta'));
  assert.ok(!pill.includes('%'));

  const summary = formatSpatialMemorySummaryForAI(memory);
  assert.ok(summary.includes('Scatoletta 503'));
  assert.ok(summary.includes('visto 2x'));
});

test('normalizeSpatialAnchorType maps Italian descriptors cleanly', () => {
  assert.equal(normalizeSpatialAnchorType('Presa bipasso 503'), 'scatoletta');
  assert.equal(normalizeSpatialAnchorType('Scarico lavabo'), 'punto_acqua');
  assert.equal(normalizeSpatialAnchorType('Quadro elettrico 12 mod'), 'quadro_elettrico');
  assert.equal(normalizeSpatialAnchorType('Porta ingresso'), 'porta');
  assert.equal(normalizeSpatialAnchorType('Pilastro portante'), 'pilastro');
  assert.equal(normalizeSpatialAnchorType('Termosifone ghisa'), 'termosifone');
});
