import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SCAN_INTERVENTION_PRESETS,
  applySectorClarification,
  computeFloorPlanMetrics,
  getInterventionPreset,
  normalizeFloorPlan,
  renderFloorPlanSvgString,
  rescaleMaterialsToFloorPlan,
  updateFloorPlanWallLength,
} from './floorPlan.ts';

test('SCAN_INTERVENTION_PRESETS exposes all 5 guided interventions with 4 steps reaching 100%', () => {
  assert.equal(SCAN_INTERVENTION_PRESETS.length, 5);
  const tint = getInterventionPreset('tinteggiatura');
  assert.equal(tint.steps.length, 4);
  assert.equal(tint.steps[0].coveragePct, 25);
  assert.equal(tint.steps[3].coveragePct, 100);
  assert.ok(tint.steps[0].instruction.includes('Parete Principale'));
});

test('computeFloorPlanMetrics calculates accurate area, perimeter, and net wall surface subtracting openings', () => {
  const plan = computeFloorPlanMetrics({
    roomName: 'Camera Matrimoniale',
    ceilingHeightMeters: 2.7,
    areaMq: 0,
    perimeterMl: 0,
    wallSurfaceMq: 0,
    walls: [
      { id: 'A', label: 'Parete A', lengthMeters: 4.0, heightMeters: 2.7, openings: [] },
      {
        id: 'B',
        label: 'Parete B',
        lengthMeters: 3.5,
        heightMeters: 2.7,
        openings: [{ type: 'window', positionPct: 50, widthMeters: 1.2 }],
      },
      {
        id: 'C',
        label: 'Parete C',
        lengthMeters: 4.0,
        heightMeters: 2.7,
        openings: [{ type: 'door', positionPct: 30, widthMeters: 0.85 }],
      },
      { id: 'D', label: 'Parete D', lengthMeters: 3.5, heightMeters: 2.7, openings: [] },
    ],
  });

  assert.equal(plan.areaMq, 14);
  assert.equal(plan.perimeterMl, 15);
  // Gross: 15 * 2.7 = 40.5; Window: 1.2 * 1.3 = 1.56; Door: 0.85 * 2.1 = 1.785 -> 37.155 -> 37.16
  assert.equal(plan.wallSurfaceMq, 37.16);
});

test('normalizeFloorPlan sanitizes valid AI output and rejects empty payloads', () => {
  assert.equal(normalizeFloorPlan(null), undefined);
  assert.equal(normalizeFloorPlan({ walls: [] }), undefined);

  const normalized = normalizeFloorPlan({
    roomName: 'Bagno Principale',
    ceilingHeightMeters: 2.6,
    walls: [
      { id: 'A', lengthMeters: 2.5, openings: [{ type: 'window', widthMeters: 0.8, positionPct: 50 }] },
      { id: 'B', lengthMeters: 3.0, openings: [] },
      { id: 'C', lengthMeters: 2.5, openings: [{ type: 'door', widthMeters: 0.8, positionPct: 40 }] },
      { id: 'D', lengthMeters: 3.0, openings: [] },
    ],
  });

  assert.ok(normalized);
  assert.equal(normalized.areaMq, 7.5);
  assert.equal(normalized.perimeterMl, 11);
  assert.equal(normalized.walls[0].openings[0].type, 'window');
});

test('updateFloorPlanWallLength updates opposite wall and recomputes totals', () => {
  const base = normalizeFloorPlan({
    roomName: 'Soggiorno',
    ceilingHeightMeters: 2.7,
    walls: [
      { id: 'A', lengthMeters: 4.0, openings: [] },
      { id: 'B', lengthMeters: 3.0, openings: [] },
      { id: 'C', lengthMeters: 4.0, openings: [] },
      { id: 'D', lengthMeters: 3.0, openings: [] },
    ],
  })!;

  const resized = updateFloorPlanWallLength(base, 'A', 5.0, true);
  assert.equal(resized.walls.find((w) => w.id === 'A')?.lengthMeters, 5);
  assert.equal(resized.walls.find((w) => w.id === 'C')?.lengthMeters, 5);
  assert.equal(resized.areaMq, 15);
  assert.equal(resized.perimeterMl, 16);
});

test('rescaleMaterialsToFloorPlan scales surface units proportionally without altering discrete items', () => {
  const scaled = rescaleMaterialsToFloorPlan(
    [
      { id: '1', nome: 'Idropittura', quantita: 10, unita: 'mq', prezzoUnitario: 8 },
      { id: '2', nome: 'Rullo', quantita: 2, unita: 'pz', prezzoUnitario: 12 },
    ],
    10,
    15,
  );
  assert.equal(scaled[0].quantita, 15);
  assert.equal(scaled[1].quantita, 2);
});

test('renderFloorPlanSvgString outputs clean CAD SVG with dimensions and openings for dark and print themes', () => {
  const plan = normalizeFloorPlan({
    roomName: 'Cucina <Test>',
    ceilingHeightMeters: 2.7,
    walls: [
      { id: 'A', lengthMeters: 4.2, openings: [{ type: 'window', widthMeters: 1.4, positionPct: 50 }] },
      { id: 'B', lengthMeters: 3.2, openings: [] },
      { id: 'C', lengthMeters: 4.2, openings: [{ type: 'door', widthMeters: 0.9, positionPct: 25 }] },
      { id: 'D', lengthMeters: 3.2, openings: [] },
    ],
  })!;

  const svgDark = renderFloorPlanSvgString(plan, 'dark');
  const svgPrint = renderFloorPlanSvgString(plan, 'print');
  assert.ok(svgDark.includes('<svg'));
  assert.ok(svgDark.includes('A · 4.20m'));
  assert.ok(svgDark.includes('13.44 m²'));
  assert.ok(svgDark.includes('Cucina &lt;Test&gt;'));
  assert.ok(svgPrint.includes('#ffffff'));
  assert.ok(svgDark.includes('Muro'));
  assert.ok(svgDark.includes('Porta (arco)'));
  assert.ok(svgDark.includes('<polygon'));
  assert.ok(!svgPrint.includes('ANTEPRIMA GRATUITA'));

  const svgWatermarked = renderFloorPlanSvgString(plan, 'print', { watermark: true });
  assert.ok(svgWatermarked.includes('ANTEPRIMA GRATUITA'));
  assert.ok(svgWatermarked.includes('SBLOCCA PDF HD CON EDILIX PRO'));
});

test('normalizeFloorPlan preserves ambiguitaSettore and applySectorClarification updates openings deterministically', () => {
  const plan = normalizeFloorPlan({
    roomName: 'Salone',
    ceilingHeightMeters: 2.7,
    walls: [
      { id: 'A', lengthMeters: 4.5, openings: [] },
      { id: 'B', lengthMeters: 3.5, openings: [{ type: 'window', widthMeters: 1.2, positionPct: 50 }] },
      { id: 'C', lengthMeters: 4.5, openings: [] },
      { id: 'D', lengthMeters: 3.5, openings: [] },
    ],
    ambiguitaSettore: {
      wallId: 'B',
      sectorLabel: 'Parete B (90° Est)',
      question: 'Settore poco nitido: è presente un’apertura?',
      options: ['Parete cieca', 'Finestra', 'Porta'],
    },
  })!;

  assert.ok(plan.ambiguitaSettore);
  assert.equal(plan.ambiguitaSettore?.wallId, 'B');
  assert.equal(plan.ambiguitaSettore?.resolved, false);

  const blindPlan = applySectorClarification(plan, 'B', 'Parete cieca');
  assert.equal(blindPlan.walls.find((w) => w.id === 'B')?.openings.length, 0);
  assert.equal(blindPlan.ambiguitaSettore?.resolved, true);

  const withDoor = applySectorClarification(blindPlan, 'C', 'Porta ingresso');
  assert.equal(withDoor.walls.find((w) => w.id === 'C')?.openings[0].type, 'door');

  const withWindow = applySectorClarification(withDoor, 'D', 'Finestra balcone');
  assert.equal(withWindow.walls.find((w) => w.id === 'D')?.openings[0].type, 'window');
});

test('normalizeFloorPlan preserves mepPoints and rooms and renders MEP markers in SVG', () => {
  const plan = normalizeFloorPlan({
    roomName: 'Appartamento Nord',
    ceilingHeightMeters: 2.7,
    rooms: [
      { name: 'Soggiorno', areaMq: 20, perimeterMl: 18 },
      { name: 'Cucina', areaMq: 12, perimeterMl: 14 },
    ],
    mepPoints: [
      { id: 'mep-1', type: 'punto_acqua', label: 'Carico/Scarico cucina', wallId: 'A', positionPct: 35 },
      { id: 'mep-2', type: 'pilastro', label: 'Pilastro 30x30', wallId: 'B', positionPct: 20 },
      { id: 'mep-3', type: 'termosifone', label: 'Termosifone ghisa', wallId: 'C', positionPct: 50 },
      { id: 'mep-4', type: 'scatoletta', label: 'Scatoletta 503', wallId: 'D', positionPct: 60 },
    ],
    walls: [
      { id: 'A', lengthMeters: 5.0, openings: [] },
      { id: 'B', lengthMeters: 4.0, openings: [] },
      { id: 'C', lengthMeters: 5.0, openings: [] },
      { id: 'D', lengthMeters: 4.0, openings: [] },
    ],
  })!;

  assert.equal(plan.rooms?.length, 2);
  assert.equal(plan.mepPoints?.length, 4);
  const svg = renderFloorPlanSvgString(plan, 'dark');
  assert.ok(svg.includes('H2O'));
  assert.ok(svg.includes('width="12" height="12"'));
  assert.ok(svg.includes('RAD'));
  assert.ok(svg.includes('>E<'));
});


