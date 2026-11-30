import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PAPER_TARGET,
  calibrate,
  chroma,
  deltaE,
  hueDeg,
  linearToLab,
  robustMean,
  srgbToLinear,
} from '../lib/color.js';

const close = (actual, expected, tol) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${actual} is not within ${tol} of ${expected}`);

const labOfSrgb = (r, g, b) => linearToLab([r, g, b].map(srgbToLinear));

test('white maps to L*=100 with no colour', () => {
  const lab = labOfSrgb(255, 255, 255);
  close(lab[0], 100, 0.01);
  close(lab[1], 0, 0.01);
  close(lab[2], 0, 0.01);
});

test('sRGB red matches the reference Lab value', () => {
  const lab = labOfSrgb(255, 0, 0);
  close(lab[0], 53.24, 0.05);
  close(lab[1], 80.09, 0.05);
  close(lab[2], 67.2, 0.05);
});

test('mid grey 119 is close to L*=50', () => {
  close(labOfSrgb(119, 119, 119)[0], 50, 0.5);
});

test('hue and chroma follow a and b', () => {
  close(hueDeg([50, 10, 10]), 45, 1e-9);
  close(hueDeg([50, 10, -10]), 315, 1e-9);
  close(chroma([50, 3, 4]), 5, 1e-9);
});

test('calibration cancels a colour cast and an exposure change', () => {
  const skin = [0.45, 0.3, 0.22];
  const paper = [PAPER_TARGET, PAPER_TARGET, PAPER_TARGET];
  const neutral = linearToLab(calibrate(skin, paper));

  const cast = [1.18 * 0.85, 1.0 * 0.85, 0.62 * 0.85];
  const skinCast = skin.map((v, i) => v * cast[i]);
  const paperCast = paper.map((v, i) => v * cast[i]);

  assert.ok(deltaE(linearToLab(skinCast), linearToLab(skin)) > 10, 'the cast must be visible uncalibrated');
  close(deltaE(linearToLab(calibrate(skinCast, paperCast)), neutral), 0, 1e-9);
});

test('robust mean ignores highlights and shadows', () => {
  const pixels = [];
  for (let i = 0; i < 80; i++) pixels.push([0.4, 0.3, 0.2]);
  for (let i = 0; i < 10; i++) pixels.push([1, 1, 1]);
  for (let i = 0; i < 10; i++) pixels.push([0.01, 0.01, 0.01]);
  const m = robustMean(pixels);
  close(m[0], 0.4, 1e-9);
  close(m[1], 0.3, 1e-9);
  close(m[2], 0.2, 1e-9);
  assert.equal(robustMean([]), null);
});
