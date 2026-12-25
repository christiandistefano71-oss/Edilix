import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCAN_360_SECTORS,
  SCAN_360_SECTOR_COUNT,
  SCAN_360_SPEED_WARNING_TEXT,
  evaluateRotationSpeed,
  getCompassLabelForAngle,
  getRemainingWallsCount,
  getScan360CoveragePct,
  getScan360GuidanceText,
  getSectorIndexForAngle,
  normalizeDegrees,
  shortestAngleDelta,
} from './scan360';

test('SCAN_360_SECTORS defines 8 exact 45° compass sectors from 0° Nord to 315° Nord-Ovest', () => {
  assert.equal(SCAN_360_SECTORS.length, SCAN_360_SECTOR_COUNT);
  assert.equal(SCAN_360_SECTORS[0].compassLabel, '0° Nord');
  assert.equal(SCAN_360_SECTORS[1].compassLabel, '45° Nord-Est');
  assert.equal(SCAN_360_SECTORS[2].compassLabel, '90° Est');
  assert.equal(SCAN_360_SECTORS[7].compassLabel, '315° Nord-Ovest');
});

test('shortestAngleDelta handles 359° -> 0° wrap-around cleanly', () => {
  assert.equal(normalizeDegrees(-45), 315);
  assert.equal(shortestAngleDelta(350, 10), 20);
  assert.equal(shortestAngleDelta(10, 350), -20);
  assert.equal(shortestAngleDelta(90, 135), 45);
});

test('getSectorIndexForAngle and getCompassLabelForAngle snap angles to nearest 45° sector', () => {
  assert.equal(getSectorIndexForAngle(0), 0);
  assert.equal(getSectorIndexForAngle(355), 0);
  assert.equal(getSectorIndexForAngle(46), 1);
  assert.equal(getSectorIndexForAngle(180), 4);
  assert.equal(getCompassLabelForAngle(272), '270° Ovest');
});

test('evaluateRotationSpeed detects overly fast rotation and ignores jitter', () => {
  const slow = evaluateRotationSpeed(10, 25, 1000);
  assert.equal(slow.isTooFast, false);
  assert.equal(slow.angularVelocityDegPerSec, 15);

  const fast = evaluateRotationSpeed(350, 25, 400);
  assert.equal(fast.isTooFast, true);
  assert.ok(fast.angularVelocityDegPerSec > 55);

  const jitter = evaluateRotationSpeed(100, 100.8, 100);
  assert.equal(jitter.isTooFast, false);
  assert.equal(jitter.angularVelocityDegPerSec, 0);
});

test('guidance text and remaining walls countdown track 360° completion', () => {
  assert.equal(getRemainingWallsCount(0), 4);
  assert.equal(getRemainingWallsCount(4), 2);
  assert.equal(getRemainingWallsCount(7), 1);
  assert.equal(getRemainingWallsCount(8), 0);
  assert.equal(getScan360CoveragePct(4), 50);
  assert.equal(getScan360CoveragePct(8), 100);
  assert.equal(getScan360GuidanceText(4, false), 'Gira lentamente in senso orario... Mancano 2 pareti');
  assert.equal(getScan360GuidanceText(7, false), 'Gira lentamente in senso orario... Manca 1 parete');
  assert.equal(getScan360GuidanceText(2, true), SCAN_360_SPEED_WARNING_TEXT);
});
