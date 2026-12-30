import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { severity, repair, routeFromOsm, parseLatLng, reportText, classOf, WIDTHS } from '../web/rules.js';
import { readExif } from '../web/exif.js';
import { decode } from '../web/detect.js';

test('the worse of width and depth sets severity', () => {
  const n = (width, depth) => severity({ width, depth }).name;
  assert.equal(n('S', 'S'), 'Small'); assert.equal(n('S', 'L'), 'Large'); assert.equal(n('L', 'S'), 'Large'); assert.equal(n('M', 'S'), 'Medium');
  assert.equal(severity({ width: 'S' }), null);
});
test('unchecked depth never rates small and is flagged', () => {
  assert.equal(severity({ width: 'S', depth: '?' }).name, 'Medium');
  assert.match(repair({ width: 'S', depth: '?' }).notes.join(), /Depth not checked/);
});
test('width limits', () => { assert.deepEqual([200, 201, 500, 501].map(x => classOf(WIDTHS, x)), ['S', 'M', 'M', 'L']); });
test('repair notes', () => {
  const r = repair({ width: 'L', depth: 'L', water: true, cracks: true }, 5);
  assert.equal(r.title, 'Full-depth patch'); assert.equal(r.notes.length, 3);
});
test('road routing', () => {
  const w = (ref, city) => routeFromOsm({ category: 'highway', name: 'X', namedetails: { ref }, address: { city } });
  assert.equal(w('SH49A', 'Chennai').road, 'SH');
  assert.equal(w('MDR 123').road, 'SH');
  assert.equal(w('NH 32', 'Chennai').road, 'NH');
  assert.equal(w(undefined, 'Chennai').road, 'GCC');
  assert.equal(w(undefined, 'Madurai').road, 'LOCAL');
  assert.equal(routeFromOsm({ error: 'Unable to geocode' }), null);
});
test('coordinates', () => {
  assert.deepEqual(parseLatLng('12.9, 80.22'), { lat: 12.9, lng: 80.22 });
  for (const s of ['', '12.9', '95, 80', 'a, b']) assert.equal(parseLatLng(s), null);
});
test('report text', () => {
  const t = reportText({ holes: [{ width: 'M', depth: '?', water: true, mm: 412 }, {}], loc: { lat: 12.9, lng: 80.2279 }, roadName: 'SH49A' });
  assert.match(t, /medium severity\nRoad: SH49A\nLocation: 12\.900000, 80\.227900/); assert.match(t, /measured about 41 cm\), depth not checked, holding water/); assert.match(t, /cut and patch/);
});
test('EXIF', () => {
  const f = readFileSync(new URL('gps.jpg', import.meta.url)), e = readExif(f.buffer.slice(f.byteOffset, f.byteOffset + f.length));
  assert.ok(Math.abs(e.loc.lat - 12.901) < 1e-5 && Math.abs(e.loc.lng - 80.2279) < 1e-5); assert.equal(e.taken, '2026:12:30 09:15:00');
  assert.deepEqual(readExif(new ArrayBuffer(3)), {});
});
test('decode merges overlapping boxes and rescales', () => {
  const r = decode([100, 100, 40, 20, 1, .9, 102, 100, 40, 20, 1, .8, 300, 300, 20, 20, 1, .1], .5, .4);
  assert.equal(r.length, 1); assert.deepEqual([r[0].x, r[0].y, r[0].w, r[0].h], [160, 180, 80, 40]);
});
