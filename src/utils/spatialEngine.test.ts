import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AR_MIN_CONFIDENCE,
  countSpatialMemory,
  detectedItemToSpatialAnchorType,
  extractSobelEdgeCloud,
  formatScannedElementsPillText,
  formatScannedElementsSummaryForAI,
  formatSpatialMemoryPillText,
  formatSpatialMemorySummaryForAI,
  mapBoxToScreen,
  mapBoxToScreenFromDims,
  mergeDetectedSpatialAnchor,
  mergeScannedElements,
  normalizeSpatialAnchorType,
  projectSpatialAnchorToScreen,
  resolveArCategoryPalette,
  screenPointToWorldAngles,
} from './spatialEngine.ts';
import type { ScannedElementRecord, SpatialAnchor } from '../types.ts';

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

test('mapBoxToScreen computes exact object-cover offsets for landscape video on portrait iPhone', () => {
  // 1920x1080 landscape sensor inside 390x844 portrait iPhone Safari viewport
  const mapped = mapBoxToScreen(
    [250, 500, 750, 750],
    { videoWidth: 1920, videoHeight: 1080 },
    { clientWidth: 390, clientHeight: 844 },
    'cover',
  );
  // renderH = 844, renderW = 844 * (16/9) ≈ 1500.444, offsetX = (390 - 1500.444) / 2 ≈ -555.222
  const renderW = 844 * (1920 / 1080);
  const offsetX = (390 - renderW) / 2;
  assert.ok(Math.abs(mapped.x - (offsetX + 0.5 * renderW)) < 0.01);
  assert.ok(Math.abs(mapped.y - 0.25 * 844) < 0.01);
  assert.ok(Math.abs(mapped.width - 0.25 * renderW) < 0.01);
  assert.ok(Math.abs(mapped.height - 0.5 * 844) < 0.01);
  assert.ok(Math.abs(mapped.centerX - (mapped.x + mapped.width / 2)) < 0.01);
  assert.ok(Math.abs(mapped.centerY - (mapped.y + mapped.height / 2)) < 0.01);

  // Also test object-contain fallback (720x960 photo inside 390x844 viewport)
  const contained = mapBoxToScreenFromDims([0, 0, 1000, 1000], 720, 960, 390, 844, 'contain');
  assert.ok(Math.abs(contained.width - 390) < 0.01);
  assert.ok(Math.abs(contained.height - 520) < 0.01);
  assert.ok(Math.abs(contained.y - 162) < 0.01);
});

test('mergeScannedElements enforces anti-mirror, confidence >= 0.82, and room+label deduplication', () => {
  assert.equal(AR_MIN_CONFIDENCE, 0.82);
  let mem: Record<string, ScannedElementRecord> = {};

  // Reject entire batch when is_mirror_reflection is true
  mem = mergeScannedElements(
    mem,
    [
      {
        id: 'm1',
        label: 'Lavabo in ceramica',
        category: 'sanitario',
        box_2d: [200, 200, 600, 600],
        confidence: 0.96,
        technical_spec: 'Riflesso nello specchio',
      },
    ],
    'Bagno',
    true,
    1000,
  );
  assert.equal(Object.keys(mem).length, 0);

  // Accept >= 0.82, reject < 0.82
  mem = mergeScannedElements(
    mem,
    [
      {
        id: 'l1',
        label: 'Lavabo in ceramica con miscelatore',
        category: 'sanitario',
        box_2d: [420, 180, 740, 560],
        confidence: 0.96,
        technical_spec: 'Attacco standard 1 1/4, interasse 40cm',
      },
      {
        id: 'low1',
        label: 'Termosifone incerto',
        category: 'idraulico',
        box_2d: [300, 600, 700, 900],
        confidence: 0.65,
        technical_spec: 'Non sicuro',
      },
    ],
    'Bagno',
    false,
    1100,
  );
  assert.equal(Object.keys(mem).length, 1);

  // Second sighting in same room updates coordinates & hits without duplicating
  mem = mergeScannedElements(
    mem,
    [
      {
        id: 'l2',
        label: 'lavabo in ceramica con miscelatore',
        category: 'sanitario',
        box_2d: [410, 200, 730, 580],
        confidence: 0.98,
        technical_spec: 'Attacco standard 1 1/4, interasse 40cm',
      },
      {
        id: 'e1',
        label: 'Scatoletta 503',
        category: 'elettrico',
        box_2d: [480, 700, 560, 810],
        confidence: 0.92,
        technical_spec: '3 moduli vimar/bticino',
      },
      {
        id: 'c1',
        label: 'Macchia di umidità',
        category: 'struttura',
        box_2d: [120, 100, 300, 380],
        confidence: 0.89,
        technical_spec: 'Risalita parete perimetrale',
      },
    ],
    'Bagno',
    false,
    2500,
  );
  assert.equal(Object.keys(mem).length, 3);
  const lavabo = mem['bagno::lavabo in ceramica con miscelatore'];
  assert.equal(lavabo.hits, 2);
  assert.equal(lavabo.confidence, 0.98);
  assert.deepEqual(lavabo.box_2d, [410, 200, 730, 580]);

  const pill = formatScannedElementsPillText(mem);
  assert.ok(pill.includes('⚡ 1'));
  assert.ok(pill.includes('💧 1'));
  assert.ok(pill.includes('⚠️ 1'));
  assert.ok(!pill.includes('%'));

  const summary = formatScannedElementsSummaryForAI(mem);
  assert.ok(summary.includes('Lavabo in ceramica con miscelatore'));
  assert.ok(summary.includes('visto 2x'));
});

test('resolveArCategoryPalette and detectedItemToSpatialAnchorType keep sanitari and termosifoni strictly separated', () => {
  assert.equal(resolveArCategoryPalette('elettrico', 'Scatoletta 503').strokeHex, '#f59e0b');
  assert.equal(resolveArCategoryPalette('sanitario', 'Lavabo sospeso').strokeHex, '#38bdf8');
  assert.equal(resolveArCategoryPalette('idraulico', 'Termosifone alluminio').strokeHex, '#38bdf8');
  assert.equal(resolveArCategoryPalette('struttura', 'Crepa diagonale intonaco').strokeHex, '#ef4444');
  assert.equal(resolveArCategoryPalette('struttura', 'Porta 80cm').strokeHex, '#34d399');

  assert.equal(detectedItemToSpatialAnchorType('Lavabo in ceramica con miscelatore', 'sanitario'), 'punto_acqua');
  assert.equal(detectedItemToSpatialAnchorType('Termosifone ghisa 10 elementi', 'idraulico'), 'termosifone');
  assert.equal(detectedItemToSpatialAnchorType('Scaldasalviette cromato', 'idraulico'), 'termosifone');
  assert.equal(detectedItemToSpatialAnchorType('Scatoletta 503', 'elettrico'), 'scatoletta');
});
