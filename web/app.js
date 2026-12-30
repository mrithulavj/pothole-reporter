import { detect, load } from './detect.js';
import { readExif } from './exif.js';
import { WIDTHS, DEPTHS, ROADS, classOf, severity, repair, routeFromOsm, parseLatLng, reportText } from './rules.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const framed = self !== top; // an embedded preview: GPS, sharing, downloads and lookups are blocked there
const cv = $('cv'), g = cv.getContext('2d');
const S = { img: null, holes: [], cur: 0, loc: null, road: null, when: '', mode: null, pts: [], saved: false, run: 0 };
const LINKS = {
  android: 'https://play.google.com/store/apps/details?id=com.nammasaalai',
  ios: 'https://apps.apple.com/in/app/namma-saalai/id6449730083',
};

/* ---------- photo ---------- */
for (const id of ['f-cam', 'f-lib']) $(id).addEventListener('change', async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (file) await open(file, id === 'f-cam');
});

async function open(file, live) {
  const run = ++S.run;
  $('stage').hidden = false;
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch { return say('This photo format could not be opened. Choose a JPEG or PNG.'); }
  const meta = readExif(await file.arrayBuffer());
  if (run !== S.run) return;
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  Object.assign(S, { img: c, holes: [], cur: 0, loc: null, road: null, mode: null, pts: [], saved: false });
  S.when = meta.taken ? meta.taken.replace(/^(\d+):(\d+):(\d+) (\d+:\d+).*/, '$3-$2-$1 $4') : live ? stamp() : '';
  for (const id of ['loc', 'road-name', 'landmark']) $(id).value = '';
  $('road-say').textContent = 'Looking up the road sends these coordinates to OpenStreetMap.';
  $('intro').hidden = $('guide').hidden = true;
  cv.width = c.width; cv.height = c.height;
  if (meta.loc) setLoc(meta.loc, 'Location read from the photo.');
  else {
    $('loc-say').textContent = framed ? 'This photo has no location. Paste coordinates from a map app.' : live ? 'This photo has no location. Use your location while you are beside the pothole.'
      : 'This photo has no location: phones often remove it when sharing. Use your location if you are still there, or paste coordinates from a map app.';
  }
  render();
  say('Checking the photo…');
  try {
    const found = await detect(c, (got, total) => run === S.run && say(`Loading the detector: ${(got / 1e6).toFixed(1)}${total >= got ? ` of ${(total / 1e6).toFixed(1)}` : ''} MB`));
    if (run !== S.run) return;
    // keep anything the person marked while the detector was still loading
    S.holes = [...found.map(b => ({ ...b })), ...S.holes]; S.cur = 0;
    // start on the largest one
    S.holes.forEach((h, i) => { const m = S.holes[S.cur]; if (h.w * h.h > m.w * m.h) S.cur = i; });
    say(found.length ? `${found.length} possible ${found.length > 1 ? 'potholes' : 'pothole'} found. Tap one to select it.`
      : 'No pothole found. If you can see one, use “Mark a missed pothole” and drag a box around it.');
  } catch (err) { console.error(err); say('The detector could not run here. You can still mark the pothole yourself.'); }
  render();
}
const say = t => { $('status').textContent = t; };
const pad = n => String(n).padStart(2, '0');
function stamp() { const d = new Date(); return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; }

/* ---------- drawing ---------- */
function paint(target = g, plain = false) {
  const c = target.canvas; target.drawImage(S.img, 0, 0, c.width, c.height);
  const k = c.width / S.img.width, u = plain ? c.width / 400 : cv.width / (cv.clientWidth || 400);
  S.holes.forEach((h, i) => {
    const on = i === S.cur;
    target.lineWidth = (on ? 7 : 5) * u; target.strokeStyle = '#000'; target.strokeRect(h.x * k, h.y * k, h.w * k, h.h * k);
    target.lineWidth = (on ? 4 : 2) * u; target.strokeStyle = on ? '#ffd400' : '#fff'; target.strokeRect(h.x * k, h.y * k, h.w * k, h.h * k);
    const s = 22 * u, x = h.x * k, y = Math.max(0, h.y * k - s);
    target.fillStyle = on ? '#ffd400' : '#fff'; target.fillRect(x, y, s, s);
    target.fillStyle = '#000'; target.font = `700 ${15 * u}px system-ui`; target.textAlign = 'center'; target.textBaseline = 'middle'; target.fillText(i + 1, x + s / 2, y + s / 2 + u);
  });
  if (plain) return;
  S.pts.forEach((p, i) => {
    if (i % 2) { target.lineWidth = 3 * u; target.strokeStyle = i < 2 ? '#5ad1ff' : '#ffd400'; target.beginPath(); target.moveTo(S.pts[i - 1].x, S.pts[i - 1].y); target.lineTo(p.x, p.y); target.stroke(); }
    target.fillStyle = i < 2 ? '#5ad1ff' : '#ffd400'; target.strokeStyle = '#000'; target.lineWidth = 2 * u; target.beginPath(); target.arc(p.x, p.y, 7 * u, 0, 7); target.fill(); target.stroke();
  });
  if (S.drag) { target.lineWidth = 3 * u; target.strokeStyle = '#ffd400'; target.strokeRect(...box(S.drag)); }
}
const box = d => [Math.min(d.a.x, d.b.x), Math.min(d.a.y, d.b.y), Math.abs(d.a.x - d.b.x), Math.abs(d.a.y - d.b.y)];
const at = e => { const r = cv.getBoundingClientRect(), f = (v, m) => Math.max(0, Math.min(m, v)); return { x: f((e.clientX - r.left) / r.width * cv.width, cv.width), y: f((e.clientY - r.top) / r.height * cv.height, cv.height) }; };

cv.addEventListener('pointerdown', e => { if (S.mode === 'add') { cv.setPointerCapture(e.pointerId); S.drag = { a: at(e), b: at(e) }; } });
cv.addEventListener('pointermove', e => { if (S.drag) { S.drag.b = at(e); paint(); } });
cv.addEventListener('pointercancel', () => { S.drag = null; if (S.img) paint(); });
cv.addEventListener('pointerup', () => {
  if (!S.drag) return;
  const [x, y, w, h] = box(S.drag); S.drag = null;
  if (Math.min(w, h) < cv.width * 0.015) { say('Drag from one corner of the pothole to the opposite corner.'); return paint(); }
  S.holes.push({ x, y, w, h, manual: true }); S.cur = S.holes.length - 1; mode(null); say('Pothole marked.'); render();
});
cv.addEventListener('click', e => {
  const p = at(e);
  if (S.mode === 'measure') return measure(p);
  if (S.mode) return;
  const hit = S.holes.map((h, i) => ({ h, i })).filter(({ h }) => p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h).sort((a, b) => a.h.w * a.h.h - b.h.w * b.h.h)[0];
  if (hit) { S.cur = hit.i; render(); }
});
cv.addEventListener('keydown', e => {
  const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (d && S.holes.length) { e.preventDefault(); S.cur = (S.cur + d + S.holes.length) % S.holes.length; render(); }
});

function mode(m) {
  S.mode = m; S.pts = [];
  cv.classList.toggle('busy', !!m); $('ruler').hidden = m !== 'measure';
  $('b-add').setAttribute('aria-pressed', m === 'add');
  if (m === 'measure') prompt4();
  if (S.img) paint();
}
$('b-add').onclick = () => { const on = S.mode !== 'add'; mode(on ? 'add' : null); say(on ? 'Drag a box around the pothole.' : ''); };
$('b-measure').onclick = () => mode('measure');
$('b-cancel').onclick = () => mode(null);
$('b-del').onclick = () => { S.holes.splice(S.cur, 1); S.cur = Math.max(0, S.cur - 1); mode(null); say('Removed.'); render(); };
$('ref').onchange = () => { $('ref-l').hidden = $('ref').value !== 'custom'; };
const prompt4 = () => { $('ruler-say').textContent = ['Tap one end of the object.', 'Tap its other end.', 'Now tap one edge of the pothole.', 'Tap the opposite edge, at its widest.'][S.pts.length]; };
function measure(p) {
  const ref = $('ref').value === 'custom' ? +$('ref-cm').value * 10 : +$('ref').value;
  if (!(ref > 0)) { $('ruler-say').textContent = 'Enter the object’s length first.'; return; }
  S.pts.push(p); paint();
  if (S.pts.length < 4) return prompt4();
  const [a, b, c, d] = S.pts, len = (p, q) => Math.hypot(p.x - q.x, p.y - q.y), r = len(a, b);
  if (r < 5) { S.pts = []; paint(); $('ruler-say').textContent = 'Those two points are too close. Tap one end of the object again.'; return; }
  const h = S.holes[S.cur]; h.mm = len(c, d) / r * ref; h.width = classOf(WIDTHS, h.mm);
  mode(null); say(`Measured about ${Math.round(h.mm / 10)} cm wide. This holds only if the object lay flat beside the pothole.`); render();
}

/* ---------- assessment ---------- */
function options(id, table, onpick) {
  $(id).replaceChildren(...table.map(o => {
    const i = el('input', { type: 'radio', name: id, value: o.id, id: `${id}-${o.id === '?' ? 'x' : o.id}` }); i.onchange = () => onpick(o.id);
    const l = el('label', {}, i, ...(o.stone ? [stone(o.stone)] : [])); l.append(el('div', {}, o.label, el('span', { textContent: o.hint })));
    return l;
  }));
}
function stone(c) { const s = el('div', { className: 'stone' }); s.style.setProperty('--c', c); s.setAttribute('aria-hidden', 'true'); return s; }
const cur = () => S.holes[S.cur];
options('o-width', WIDTHS, v => { cur().width = v; delete cur().mm; render(); });
options('o-depth', DEPTHS, v => { cur().depth = v; render(); });
options('o-road', Object.entries(ROADS).map(([id, r]) => ({ id, label: r.label, hint: r.sub, stone: r.stone })), v => { S.road = v; render(); });
$('c-water').onchange = e => { cur().water = e.target.checked; render(); };
$('c-cracks').onchange = e => { cur().cracks = e.target.checked; render(); };
const check = (name, v) => document.querySelectorAll(`input[name=${name}]`).forEach(i => { i.checked = i.value === v; });

function render() {
  if (!S.img) return;
  paint();
  const h = cur(), any = !!h, rated = S.holes.filter(x => severity(x));
  $('s-assess').hidden = !any; $('b-measure').disabled = $('b-del').disabled = !any;
  if (any) {
    $('h-assess').textContent = S.holes.length > 1 ? `Size of pothole ${S.cur + 1}` : 'Size of the pothole';
    $('tabs').hidden = S.holes.length < 2;
    $('tabs').replaceChildren(...S.holes.map((x, i) => { const b = el('button', { textContent: `${i + 1}${severity(x) ? ' ✓' : ''}`, onclick: () => { S.cur = i; render(); } }); b.setAttribute('aria-pressed', i === S.cur); b.setAttribute('aria-label', `Pothole ${i + 1}${severity(x) ? ', assessed' : ''}`); return b; }));
    check('o-width', h.width); check('o-depth', h.depth); $('c-water').checked = !!h.water; $('c-cracks').checked = !!h.cracks;
    const r = repair(h, S.holes.length);
    $('result').replaceChildren(...(r ? [
      el('p', { className: `sev sev${r.severity.rank}`, textContent: `${r.severity.name} severity${r.severity.depthChecked ? '' : ' or worse'}` }),
      el('h3', { textContent: r.title }), el('ol', {}, ...r.steps.map(t => el('li', { textContent: t }))),
      ...(r.notes.length ? [el('ul', {}, ...r.notes.map(t => el('li', { textContent: t })))] : []),
      el('p', { className: 'small', textContent: 'Severity follows the IRC:82-2015 pothole sizes. The repair is common practice; the road engineer decides.' }),
    ] : [el('p', { className: 'small', textContent: 'Pick a width and a depth to get the severity and repair. A photo alone cannot show depth.' })]));
  }
  $('s-where').hidden = $('s-send').hidden = !rated.length;
  check('o-road', S.road);
  if (rated.length) send();
}

/* ---------- location ---------- */
function setLoc(l, msg) { S.loc = l; $('loc').value = `${l.lat.toFixed(6)}, ${l.lng.toFixed(6)}`; $('loc-say').textContent = msg; }
$('b-gps').onclick = () => {
  if (!navigator.geolocation) { $('loc-say').textContent = 'This browser gives no location. Paste coordinates from a map app.'; return; }
  $('loc-say').textContent = 'Finding your location…';
  navigator.geolocation.getCurrentPosition(p => { setLoc({ lat: p.coords.latitude, lng: p.coords.longitude }, `Your location, accurate to about ${Math.round(p.coords.accuracy)} m.`); render(); },
    e => { $('loc-say').textContent = (e.code === 1 ? 'Location is not allowed here.' : 'Your location could not be found.') + ' Paste coordinates from a map app instead.'; },
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
};
$('loc').oninput = () => { S.loc = parseLatLng($('loc').value); $('loc-say').textContent = S.loc || !$('loc').value.trim() ? '' : 'Enter latitude, then longitude, for example 12.901000, 80.227900.'; render(); };
$('road-name').oninput = $('landmark').oninput = () => render();
$('b-road').onclick = async () => {
  const say = t => { $('road-say').textContent = t; }, l = S.loc, run = S.run;
  if (!l) return say('Add the location first.');
  say('Looking up the road…'); $('b-road').disabled = true;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&extratags=1&namedetails=1&lat=${l.lat}&lon=${l.lng}`, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(r.status);
    const hit = routeFromOsm(await r.json());
    if (run !== S.run) return;
    if (!hit) say('No mapped road found here. Choose who owns it below.');
    else {
      S.road = hit.road; $('road-name').value = [hit.ref, hit.name].filter(Boolean).join(', ');
      say(`OpenStreetMap suggests: ${ROADS[hit.road].label.toLowerCase()}. Change it below if that is wrong.`); render();
    }
  } catch { say('The road could not be looked up. Choose who owns it below.'); }
  finally { $('b-road').disabled = false; }
};

/* ---------- report ---------- */
const report = () => reportText({ holes: S.holes, loc: S.loc, road: S.road, roadName: $('road-name').value.trim(), landmark: $('landmark').value.trim(), when: S.when });
function send() {
  const R = ROADS[S.road], text = report();
  $('h-send').textContent = R ? `Report to ${R.to}` : 'Report it';
  $('promise').textContent = R ? R.promise || '' : 'Choose who owns the road to see where this goes.';
  $('text').textContent = text;
  $('b-save').textContent = S.saved ? 'Saved' : 'Save to my log'; $('b-save').disabled = S.saved;
  const link = (t, href, main) => el('a', { className: 'btn' + (main ? ' main' : ''), href, textContent: t, target: /^http/.test(href) ? '_blank' : '', rel: 'noopener' });
  const btn = (t, f, main) => el('button', { className: main ? 'main' : '', textContent: t, onclick: f });
  const copy = btn('Copy report', () => copyText(text)), share = navigator.share && !framed ? [btn('Share photo and report', () => sharePhoto(text))] : [];
  const steps = a => el('ol', {}, ...a.map(t => el('li', { textContent: t })));
  const apple = /iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 0;
  const A = {
    SH: () => [steps(['Copy the report.', 'Open Namma Saalai while you are at the pothole: it checks your location and asks for photos.', 'Take the photos there, paste the report if there is a box for details, and submit.', 'Note the complaint number so you can follow it up.']),
      btn('Copy report', () => copyText(text), true), link('Open Namma Saalai', apple ? LINKS.ios : LINKS.android, true), ...share],
    GCC: () => [link('Write on WhatsApp to 9445061913', `https://wa.me/919445061913?text=${encodeURIComponent(text)}`, true), link('Call 1913', 'tel:1913'), copy, ...share, el('p', { className: 'small', textContent: 'The message opens ready to send. Attach the photo, then press send yourself. The Namma Chennai app also takes complaints.' })],
    NH: () => [link('Call 1033', 'tel:1033', true), copy, ...share, el('p', { className: 'small', textContent: '1033 is NHAI’s 24-hour helpline. Its RajmargYatra app also takes complaints.' })],
    LOCAL: () => [link('Call 1100', 'tel:1100', true), copy, ...share, el('p', { className: 'small', textContent: '1100 is the Tamil Nadu Chief Minister’s helpline. You can also give the report to your municipality or panchayat office.' })],
  };
  $('acts').replaceChildren(...(R ? A[S.road]() : [copy, ...share]));
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); $('said').textContent = 'Report copied.'; }
  catch { getSelection().selectAllChildren($('text')); $('said').textContent = 'Copy was blocked. The report is selected: copy it from there.'; }
}
function picture(w) { const c = document.createElement('canvas'); c.width = Math.min(w, S.img.width); c.height = Math.round(S.img.height * c.width / S.img.width); paint(c.getContext('2d'), true); return c; }
async function sharePhoto(text) {
  const c = picture(1600), blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .88)), file = new File([blob], 'pothole.jpg', { type: 'image/jpeg' });
  try { await navigator.share(navigator.canShare?.({ files: [file] }) ? { files: [file], text } : { text }); $('said').textContent = 'Handed to the app you chose. Finish sending it there.'; }
  catch (e) { if (e.name !== 'AbortError') $('said').textContent = 'Sharing is blocked here. Copy the report instead.'; }
}

/* ---------- log ---------- */
const KEY = 'pothole-log-v1';
const getLog = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
function putLog(l) { try { localStorage.setItem(KEY, JSON.stringify(l)); return true; } catch { return false; } }
$('b-save').onclick = () => {
  const c = picture(320), rated = S.holes.filter(severity), worst = Math.max(...rated.map(h => severity(h).rank));
  const row = { id: Date.now(), when: S.when || stamp(), sev: ['Small', 'Medium', 'Large'][worst], count: rated.length, repair: repair(rated.find(h => severity(h).rank === worst), S.holes.length).title, loc: S.loc, road: S.road && ROADS[S.road].label, name: $('road-name').value.trim(), landmark: $('landmark').value.trim(), text: report(), pic: c.toDataURL('image/jpeg', .7) };
  S.saved = putLog([row, ...getLog()]);
  $('said').textContent = S.saved ? 'Saved to your log.' : 'It could not be saved: this browser’s storage is full or blocked.';
  render(); logList();
};
function logList() {
  const l = getLog(); $('s-log').hidden = !l.length;
  $('log').replaceChildren(...l.map(r => el('li', {}, el('img', { src: r.pic, alt: '' }), el('div', {}, el('b', { textContent: `${r.sev}: ${r.repair.toLowerCase()}` }), [r.when, r.name || r.landmark, r.loc && `${r.loc.lat.toFixed(5)}, ${r.loc.lng.toFixed(5)}`].filter(Boolean).join(' · ')),
    (() => { const b = el('button', { textContent: 'Delete', onclick: () => { if (b.dataset.sure) { putLog(getLog().filter(x => x.id !== r.id)); logList(); } else { b.dataset.sure = 1; b.textContent = 'Sure?'; } } }); return b; })())));
}
$('b-csv').onclick = async () => {
  const q = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s) && isNaN(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const csv = ['when,severity,potholes,repair,lat,lng,road_type,road,landmark', ...getLog().map(r => [r.when, r.sev, r.count, r.repair, r.loc?.lat, r.loc?.lng, r.road, r.name, r.landmark].map(q).join(','))].join('\r\n');
  const a = el('a', { href: URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })), download: 'potholes.csv' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};

addEventListener('resize', () => S.img && paint());
for (const id of ['b-gps', 'b-road', 'b-csv', 'road-say']) $(id).hidden = framed;
logList();
load().catch(() => {}); // warm up; a failure is reported when a photo is opened
if ('serviceWorker' in navigator && !framed) navigator.serviceWorker.register('sw.js').catch(() => {});
