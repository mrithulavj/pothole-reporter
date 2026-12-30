// Severity, repair advice and routing. Pure functions, no DOM: tested by tests/rules.test.mjs.

// Pothole classes published for IRC:82-2015, clause 7.5.3.4:
// small: 25 mm deep, 200 mm wide; medium: 25-50 mm, up to 500 mm; large: deeper / wider.
export const WIDTHS = [
  { id: 'S', label: 'Up to 20 cm', hint: 'a hand span', max: 200 },
  { id: 'M', label: '20 to 50 cm', hint: 'up to a forearm', max: 500 },
  { id: 'L', label: 'Over 50 cm', hint: 'wider than a scooter wheel', max: Infinity },
];
export const DEPTHS = [
  { id: 'S', label: 'Up to 2.5 cm', hint: 'one finger joint', max: 25 },
  { id: 'M', label: '2.5 to 5 cm', hint: 'two finger joints', max: 50 },
  { id: 'L', label: 'Over 5 cm', hint: 'deeper than that', max: Infinity },
  { id: '?', label: 'Can’t tell', hint: 'full of water or unsafe to check' },
];
export const classOf = (table, mm) => table.find(c => mm <= c.max).id;

const RANK = { S: 0, M: 1, L: 2 };
const NAME = ['Small', 'Medium', 'Large'];

/** The worse of width and depth decides. An unchecked depth never rates below Medium. */
export function severity({ width, depth }) {
  if (!width || !depth) return null;
  const unknown = depth === '?';
  const r = Math.max(RANK[width], unknown ? 1 : RANK[depth]);
  return { rank: r, name: NAME[r], depthChecked: !unknown };
}

const PLAN = [
  { title: 'Clean and fill', steps: [
    'Sweep out loose stones, dust and water.',
    'Fill with ready-mix cold patching material.',
    'Compact it level with the road.'] },
  { title: 'Cut and patch', steps: [
    'Cut the edges square, back to sound asphalt.',
    'Clean and dry the hole, then apply a tack coat.',
    'Fill with hot mix, or cold mix if hot mix is not available.',
    'Compact it and seal the edges.'] },
  { title: 'Full-depth patch', steps: [
    'Cut out the damaged area down to firm base.',
    'Replace and compact the base layer.',
    'Apply prime and tack coats.',
    'Lay hot mix in layers, compacting each one.',
    'Seal the edges.'] },
];

export function repair(p, countInPhoto = 1) {
  const s = severity(p);
  if (!s) return null;
  const notes = [];
  if (p.water) notes.push('Holds water: pump it dry first and correct the drainage, or the patch will fail. If it must be filled wet, treat that as temporary.');
  if (p.cracks) notes.push('Cracked surround: extend the cut past all the cracking before patching.');
  if (!s.depthChecked) notes.push('Depth not checked: measure it on site. Over 5 cm needs a full-depth patch.');
  if (countInPhoto >= 4) notes.push(`${countInPhoto} potholes in one view: inspect the whole stretch for resurfacing, not only single patches.`);
  return { ...PLAN[s.rank], severity: s, notes };
}

export const ROADS = {
  SH: { stone: '#0a7d3e', label: 'State or district highway', sub: 'SH, MDR, ODR', to: 'Namma Saalai', promise: 'The Highways Department says 24 hours on State Highways and 72 hours on district roads.' },
  GCC: { stone: '#1b1c1e', label: 'Chennai city street', sub: 'Corporation road', to: 'Greater Chennai Corporation' },
  NH: { stone: '#f6c500', label: 'National Highway', sub: 'NH', to: 'NHAI' },
  LOCAL: { stone: '#e8641b', label: 'Other town or village road', sub: 'Municipality or panchayat', to: 'your local body' },
};

/** Suggest a road type from an OpenStreetMap Nominatim reverse lookup. Always only a suggestion. */
export function routeFromOsm(r) {
  if (!r || r.error || r.category !== 'highway') return null;
  const ref = r.namedetails?.ref || r.extratags?.ref || '', name = r.name || r.address?.road || '';
  const road = /\bNH\s*-?\d/i.test(ref) ? 'NH' : /\b(SH|MDR|ODR)[\s-]*[A-Z]*\d/i.test(ref) ? 'SH'
    : r.address?.city === 'Chennai' ? 'GCC' : 'LOCAL';
  return { road, name, ref };
}

export function parseLatLng(s) {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(s);
  if (!m) return null;
  const lat = +m[1], lng = +m[2];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

const lab = (t, id) => t.find(x => x.id === id)?.label.toLowerCase();

export function reportText({ holes, loc, road, roadName, landmark, when }) {
  const done = holes.filter(h => severity(h));
  const worst = done.reduce((a, h) => Math.max(a, severity(h).rank), 0);
  const L = [`Pothole report: ${NAME[worst].toLowerCase()} severity${done.length > 1 ? `, ${done.length} potholes` : ''}`];
  if (roadName) L.push(`Road: ${roadName}`);
  if (landmark) L.push(`Landmark: ${landmark}`);
  if (loc) L.push(`Location: ${loc.lat.toFixed(6)}, ${loc.lng.toFixed(6)}`, `Map: https://maps.google.com/?q=${loc.lat.toFixed(6)},${loc.lng.toFixed(6)}`);
  if (when) L.push(`Seen: ${when}`);
  done.forEach((h, i) => {
    const r = repair(h, holes.length);
    L.push('', `${done.length > 1 ? `Pothole ${i + 1}: ` : ''}${r.severity.name}. Width ${lab(WIDTHS, h.width)}${h.mm ? ` (measured about ${Math.round(h.mm / 10)} cm)` : ''}, depth ${h.depth === '?' ? 'not checked' : lab(DEPTHS, h.depth)}${h.water ? ', holding water' : ''}${h.cracks ? ', cracked surround' : ''}.`,
      `Suggested repair: ${r.title.toLowerCase()}.`);
  });
  L.push('', 'Sizes are a road user’s estimate. Please confirm on site.');
  return L.join('\n');
}
