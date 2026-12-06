import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CAMPUS_CENTER,
  CATEGORY_STYLE,
  VERIFICATION_BADGE,
  formatDistance,
  formatTimeAgo
} from '../src/utils/mapConfig.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('CAMPUS_CENTER points to verified Presidency University Bengaluru coordinates', () => {
  assert.ok(CAMPUS_CENTER[0] > 13.16 && CAMPUS_CENTER[0] < 13.18);
  assert.ok(CAMPUS_CENTER[1] > 77.53 && CAMPUS_CENTER[1] < 77.54);
});

test('formatDistance formats meters and kilometers accurately', () => {
  assert.equal(formatDistance(null), '—');
  assert.equal(formatDistance(350), '350 m');
  assert.equal(formatDistance(1250), '1.25 km');
});

test('formatTimeAgo handles recent timestamps', () => {
  assert.equal(formatTimeAgo(null), '—');
  assert.equal(formatTimeAgo(Date.now() - 2000), 'just now');
  assert.equal(formatTimeAgo(Date.now() - 25000), '25s ago');
});

test('Category styles and verification badges cover all required provenance states', () => {
  assert.ok(CATEGORY_STYLE.Academic);
  assert.ok(CATEGORY_STYLE.Entrance);
  assert.ok(VERIFICATION_BADGE.Verified);
  assert.ok(VERIFICATION_BADGE.Estimated);
  assert.ok(VERIFICATION_BADGE['Pending verification']);
});

test('Frontend components contain 3-state mobile sheet, bottom nav, GPS watchPosition, and provisional cabin controls', () => {
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.jsx'), 'utf-8');
  const facSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'faculty', 'FacultyDirectory.jsx'), 'utf-8');
  const geoSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'hooks', 'useGeolocation.js'), 'utf-8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', 'main.css'), 'utf-8');

  assert.ok(geoSrc.includes('navigator.geolocation.watchPosition'));
  assert.ok(appSrc.includes('Presidency Maps'));
  assert.ok(appSrc.includes('Start Navigation'));
  assert.ok(appSrc.includes('pm-mobile-bottom-nav'));
  assert.ok(appSrc.includes('pm-desktop-collapse-tab'));
  assert.ok(appSrc.includes('PROVISIONAL — NOT VERIFIED'));
  assert.ok(facSrc.includes('View on Map'));
  assert.ok(cssSrc.includes('@media (max-width: 900px)'));
  assert.ok(cssSrc.includes('@media (max-width: 1024px)'));
  assert.ok(cssSrc.includes('.pm-sidebar.sheet-half'));
  assert.ok(cssSrc.includes('.pm-sidebar.sheet-full'));
  assert.ok(cssSrc.includes('.pm-sheet-grabber'));
});
