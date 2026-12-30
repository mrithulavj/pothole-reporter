// Minimal EXIF reader: GPS position and capture time from a JPEG ArrayBuffer.
export function readExif(buf) {
  const v = new DataView(buf), out = {};
  try {
    if (v.getUint16(0) !== 0xffd8) return out;
    let p = 2;
    while (p + 4 < v.byteLength) {
      const mark = v.getUint16(p), len = v.getUint16(p + 2);
      if (mark === 0xffe1 && v.getUint32(p + 4) === 0x45786966) return tiff(v, p + 10, out);
      if (mark === 0xffda || (mark & 0xff00) !== 0xff00) break;
      p += 2 + len;
    }
  } catch { /* truncated or malformed EXIF: treat as none */ }
  return out;
}
function tiff(v, base, out) {
  const le = v.getUint16(base) === 0x4949;
  const u16 = o => v.getUint16(base + o, le), u32 = o => v.getUint32(base + o, le);
  const dir = o => { const m = {}; for (let i = 0, n = u16(o); i < n; i++) { const e = o + 2 + i * 12; m[u16(e)] = { n: u32(e + 4), at: e + 8 }; } return m; };
  const str = e => { const o = e.n > 4 ? u32(e.at) : e.at; let s = ''; for (let i = 0; i < e.n - 1; i++) s += String.fromCharCode(v.getUint8(base + o + i)); return s; };
  const deg = e => { const o = u32(e.at), r = i => u32(o + i * 8) / u32(o + i * 8 + 4); return r(0) + r(1) / 60 + r(2) / 3600; };
  const main = dir(u32(4));
  if (main[0x8769]) { const x = dir(u32(main[0x8769].at)); if (x[0x9003]) out.taken = str(x[0x9003]); }
  if (main[0x8825]) {
    const g = dir(u32(main[0x8825].at));
    if (g[2] && g[4]) {
      const lat = deg(g[2]) * (g[1] && str(g[1]) === 'S' ? -1 : 1), lng = deg(g[4]) * (g[3] && str(g[3]) === 'W' ? -1 : 1);
      if (Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng)) out.loc = { lat, lng };
    }
  }
  return out;
}
