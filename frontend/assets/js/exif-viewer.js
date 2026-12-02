// Photo metadata (EXIF) viewer and remover. Runs entirely in the browser:
// the file is read with FileReader and never uploaded. There is no fetch,
// beacon or storage call in this file.
// Formats read: JPEG (APP1 Exif and XMP, APP13 IPTC, APP2 ICC, COM),
// PNG (eXIf, tEXt, iTXt, zTXt) and WebP (EXIF, XMP chunks). Tag numbers and
// types follow the CIPA DC-008 Exif 2.32 specification and TIFF 6.0.
// Removal redraws the pixels and checks the new file for supported metadata.
// The browser may add image settings such as a color profile or resolution.
(function (root) {
  'use strict';

  const TAGS = {
    ifd0: {
      0x010E: 'Image description', 0x010F: 'Camera make', 0x0110: 'Camera model', 0x0112: 'Orientation',
      0x011A: 'X resolution', 0x011B: 'Y resolution', 0x0128: 'Resolution unit', 0x0131: 'Software',
      0x0132: 'Date modified', 0x013B: 'Artist', 0x013C: 'Host computer', 0x8298: 'Copyright',
      0x0213: 'YCbCr positioning', 0x8769: 'Exif IFD pointer', 0x8825: 'GPS IFD pointer',
      0x0100: 'Image width', 0x0101: 'Image height', 0x9C9B: 'Title (Windows)', 0x9C9C: 'Comment (Windows)',
      0x9C9D: 'Author (Windows)', 0x9C9E: 'Keywords (Windows)', 0x9C9F: 'Subject (Windows)',
    },
    exif: {
      0x829A: 'Exposure time', 0x829D: 'F-number', 0x8822: 'Exposure program', 0x8827: 'ISO',
      0x9000: 'Exif version', 0x9003: 'Date taken', 0x9004: 'Date digitized', 0x9010: 'Time zone offset',
      0x9011: 'Time zone offset (taken)', 0x9012: 'Time zone offset (digitized)', 0x9201: 'Shutter speed value',
      0x9202: 'Aperture value', 0x9204: 'Exposure bias', 0x9207: 'Metering mode', 0x9209: 'Flash',
      0x920A: 'Focal length', 0x9286: 'User comment', 0x9290: 'Subsecond time', 0x9291: 'Subsecond time (taken)',
      0xA001: 'Color space', 0xA002: 'Pixel width', 0xA003: 'Pixel height', 0xA402: 'Exposure mode',
      0xA403: 'White balance', 0xA404: 'Digital zoom', 0xA405: 'Focal length (35 mm equivalent)',
      0xA406: 'Scene capture type', 0xA420: 'Image unique ID', 0xA430: 'Camera owner name',
      0xA431: 'Camera body serial number', 0xA432: 'Lens specification', 0xA433: 'Lens make',
      0xA434: 'Lens model', 0xA435: 'Lens serial number', 0x927C: 'Maker note', 0xA005: 'Interoperability pointer',
    },
    gps: {
      0x0000: 'GPS version', 0x0001: 'Latitude reference', 0x0002: 'Latitude', 0x0003: 'Longitude reference',
      0x0004: 'Longitude', 0x0005: 'Altitude reference', 0x0006: 'Altitude', 0x0007: 'GPS time (UTC)',
      0x000C: 'Speed unit', 0x000D: 'Speed', 0x0010: 'Direction reference', 0x0011: 'Direction the camera faced',
      0x0012: 'Map datum', 0x001B: 'Positioning method', 0x001D: 'GPS date', 0x001F: 'Horizontal accuracy (m)',
    },
    ifd1: { 0x0201: 'Thumbnail offset', 0x0202: 'Thumbnail length', 0x0103: 'Thumbnail compression' },
  };

  const SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
  const ORIENT = { 1: 'Normal', 2: 'Mirrored', 3: 'Rotated 180°', 4: 'Mirrored vertically', 5: 'Mirrored, rotated 90° anticlockwise', 6: 'Rotated 90° clockwise', 7: 'Mirrored, rotated 90° clockwise', 8: 'Rotated 90° anticlockwise' };

  const ascii = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i++) { if (bytes[i] === 0) break; s += String.fromCharCode(bytes[i]); }
    try { return decodeURIComponent(escape(s)).trim(); } catch (e) { return s.trim(); }
  };
  const utf16le = (bytes) => {
    let s = '';
    for (let i = 0; i + 1 < bytes.length; i += 2) { const c = bytes[i] | (bytes[i + 1] << 8); if (!c) break; s += String.fromCharCode(c); }
    return s.trim();
  };

  // Parse a TIFF structure (the body of an Exif block). Returns tag records.
  const parseTiff = (u8) => {
    const out = { tags: [], thumbnail: null };
    if (u8.length < 8) return out;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const bo = String.fromCharCode(u8[0], u8[1]);
    if (bo !== 'II' && bo !== 'MM') return out;
    const le = bo === 'II';
    const u16 = (o) => dv.getUint16(o, le);
    const u32 = (o) => dv.getUint32(o, le);
    if (u16(2) !== 42) return out;
    const seen = new Set();

    const readValue = (type, count, at) => {
      const size = SIZES[type];
      if (!size || count > 100000) return null;
      if (at < 0 || at + size * count > u8.length) return null;
      const list = [];
      if (type === 2) return ascii(u8.subarray(at, at + count));
      if (type === 1 || type === 7 || type === 6) return u8.slice(at, at + count);
      for (let i = 0; i < count && i < 64; i++) {
        const o = at + i * size;
        if (type === 3) list.push(u16(o));
        else if (type === 8) list.push(dv.getInt16(o, le));
        else if (type === 4) list.push(u32(o));
        else if (type === 9) list.push(dv.getInt32(o, le));
        else if (type === 5) list.push([u32(o), u32(o + 4)]);
        else if (type === 10) list.push([dv.getInt32(o, le), dv.getInt32(o + 4, le)]);
        else if (type === 11) list.push(dv.getFloat32(o, le));
        else if (type === 12) list.push(dv.getFloat64(o, le));
      }
      return list;
    };

    const readIfd = (offset, group) => {
      if (!offset || offset + 2 > u8.length || seen.has(offset)) return 0;
      seen.add(offset);
      const n = u16(offset);
      if (n > 1000 || offset + 2 + n * 12 + 4 > u8.length) return 0;
      for (let i = 0; i < n; i++) {
        const e = offset + 2 + i * 12;
        const tag = u16(e);
        const type = u16(e + 2);
        const count = u32(e + 4);
        const size = (SIZES[type] || 0) * count;
        const at = size <= 4 ? e + 8 : u32(e + 8);
        const value = readValue(type, count, at);
        if (group !== 'ifd1' && (tag === 0x8769 || tag === 0x8825 || tag === 0xA005)) {
          const ptr = Array.isArray(value) ? value[0] : null;
          if (tag === 0x8769) readIfd(ptr, 'exif');
          else if (tag === 0x8825) readIfd(ptr, 'gps');
          continue;
        }
        out.tags.push({ group, tag, type, count, value });
      }
      return u32(offset + 2 + n * 12);
    };

    const next = readIfd(u32(4), 'ifd0');
    if (next) readIfd(next, 'ifd1');
    const t1 = out.tags.filter((t) => t.group === 'ifd1');
    const off = t1.find((t) => t.tag === 0x0201);
    const len = t1.find((t) => t.tag === 0x0202);
    if (off && len && Array.isArray(off.value) && Array.isArray(len.value)) {
      const s = off.value[0];
      const l = len.value[0];
      if (s > 0 && l > 0 && s + l <= u8.length && u8[s] === 0xFF && u8[s + 1] === 0xD8) out.thumbnail = u8.slice(s, s + l);
    }
    return out;
  };

  const startsWith = (u8, at, text) => {
    if (at + text.length > u8.length) return false;
    for (let i = 0; i < text.length; i++) if (u8[at + i] !== text.charCodeAt(i)) return false;
    return true;
  };

  const parse = (buffer) => {
    const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const res = { format: 'unknown', tiff: null, xmp: [], iptc: false, icc: false, comments: [], text: [] };
    const addTiff = (slice) => {
      const t = parseTiff(slice);
      if (!res.tiff) res.tiff = t; else { res.tiff.tags.push(...t.tags); res.tiff.thumbnail = res.tiff.thumbnail || t.thumbnail; }
    };

    if (u8[0] === 0xFF && u8[1] === 0xD8) {
      res.format = 'JPEG';
      let p = 2;
      while (p + 4 <= u8.length) {
        if (u8[p] !== 0xFF) break;
        const marker = u8[p + 1];
        if (marker === 0xFF) { p += 1; continue; }
        if (marker === 0xD9 || marker === 0xDA) break;
        if ((marker >= 0xD0 && marker <= 0xD7) || marker === 0x01) { p += 2; continue; }
        const len = (u8[p + 2] << 8) | u8[p + 3];
        if (len < 2 || p + 2 + len > u8.length) break;
        const d = p + 4;
        const end = p + 2 + len;
        if (marker === 0xE1 && startsWith(u8, d, 'Exif\0\0')) addTiff(u8.subarray(d + 6, end));
        else if (marker === 0xE1 && startsWith(u8, d, 'http://ns.adobe.com/xap/1.0/\0')) res.xmp.push(ascii(u8.subarray(d + 29, end)) || '[XMP packet]');
        else if (marker === 0xE1 && startsWith(u8, d, 'http://ns.adobe.com/xmp/extension/\0')) res.xmp.push('[extended XMP packet]');
        else if (marker === 0xED && startsWith(u8, d, 'Photoshop 3.0')) res.iptc = true;
        else if (marker === 0xE2 && startsWith(u8, d, 'ICC_PROFILE')) res.icc = true;
        else if (marker === 0xFE) res.comments.push(ascii(u8.subarray(d, end)));
        p = end;
      }
    } else if (startsWith(u8, 0, '\x89PNG\r\n\x1a\n')) {
      res.format = 'PNG';
      let p = 8;
      const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      while (p + 12 <= u8.length) {
        const len = dv.getUint32(p);
        const type = String.fromCharCode(u8[p + 4], u8[p + 5], u8[p + 6], u8[p + 7]);
        const d = p + 8;
        if (d + len > u8.length) break;
        const data = u8.subarray(d, d + len);
        if (type === 'eXIf') addTiff(data);
        else if (type === 'iCCP') res.icc = true;
        else if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') {
          const nul = data.indexOf(0);
          const key = ascii(data.subarray(0, nul === -1 ? data.length : nul));
          let val = '';
          if (type === 'tEXt' && nul !== -1) val = ascii(data.subarray(nul + 1));
          else if (type === 'iTXt' && nul !== -1 && data[nul + 1] === 0) {
            let q = nul + 3;
            const a = data.indexOf(0, q); q = a === -1 ? data.length : a + 1;
            const b = data.indexOf(0, q); q = b === -1 ? data.length : b + 1;
            val = ascii(data.subarray(q));
          } else val = '[compressed text]';
          if (/^XML:com\.adobe\.xmp$/i.test(key)) res.xmp.push(val || '[XMP packet]');
          else res.text.push({ key, value: val });
        }
        if (type === 'IEND') break;
        p = d + len + 4;
      }
    } else if (startsWith(u8, 0, 'RIFF') && startsWith(u8, 8, 'WEBP')) {
      res.format = 'WebP';
      let p = 12;
      const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      while (p + 8 <= u8.length) {
        const type = String.fromCharCode(u8[p], u8[p + 1], u8[p + 2], u8[p + 3]);
        const len = dv.getUint32(p + 4, true);
        const d = p + 8;
        if (d + len > u8.length) break;
        if (type === 'EXIF') addTiff(startsWith(u8, d, 'Exif\0\0') ? u8.subarray(d + 6, d + len) : u8.subarray(d, d + len));
        else if (type === 'XMP ') res.xmp.push(ascii(u8.subarray(d, d + len)) || '[XMP packet]');
        else if (type === 'ICCP') res.icc = true;
        p = d + len + (len % 2);
      }
    } else if (startsWith(u8, 4, 'ftyp') && !startsWith(u8, 8, 'avif') && !startsWith(u8, 8, 'avis')) {
      const heifBrands = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'];
      const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      const boxEnd = Math.min(dv.getUint32(0), u8.length);
      const hasHeifBrand = (at) => heifBrands.some((brand) => startsWith(u8, at, brand));
      if (boxEnd >= 16 && hasHeifBrand(8)) res.format = 'HEIC/HEIF';
      for (let at = 16; res.format === 'unknown' && at + 4 <= boxEnd; at += 4) {
        if (hasHeifBrand(at)) res.format = 'HEIC/HEIF';
      }
    }
    return res;
  };

  // ----- Interpretation -----
  const rat = (r) => (Array.isArray(r) && r[1] ? r[0] / r[1] : null);
  const dms = (v) => (Array.isArray(v) && v.length >= 3 ? rat(v[0]) + rat(v[1]) / 60 + rat(v[2]) / 3600 : null);

  const nameOf = (t) => (TAGS[t.group] && TAGS[t.group][t.tag]) || ('Tag 0x' + t.tag.toString(16).toUpperCase().padStart(4, '0'));

  const display = (t) => {
    const v = t.value;
    if (v == null) return '';
    if (t.tag >= 0x9C9B && t.tag <= 0x9C9F && t.group === 'ifd0' && v instanceof Uint8Array) return utf16le(v);
    if (typeof v === 'string') return v;
    if (v instanceof Uint8Array) {
      if (t.tag === 0x927C) return v.length + ' bytes of manufacturer data (not decoded)';
      if (t.tag === 0x9286) { const s = ascii(v.subarray(8)); return s || '(empty)'; }
      if (v.length <= 8 && Array.prototype.every.call(v, (b) => b >= 32 && b < 127)) return String.fromCharCode.apply(null, v);
      if (t.group === 'gps' && t.tag === 0) return Array.prototype.join.call(v, '.');
      return v.length + ' bytes';
    }
    if (t.group === 'ifd0' && t.tag === 0x0112) return ORIENT[v[0]] || String(v[0]);
    if (t.group === 'exif' && t.tag === 0x829A) { const r = v[0]; return r && r[0] && r[1] ? (r[0] < r[1] ? '1/' + Math.round(r[1] / r[0]) : (r[0] / r[1]).toString()) + ' s' : ''; }
    if (t.group === 'exif' && (t.tag === 0x829D || t.tag === 0x920A)) {
      const value = rat(v[0]);
      if (value == null) return '';
      return t.tag === 0x829D ? 'f/' + (+value.toFixed(1)) : (+value.toFixed(1)) + ' mm';
    }
    if (t.group === 'exif' && t.tag === 0xA405) return v[0] + ' mm';
    if (t.group === 'exif' && t.tag === 0x9209) return (v[0] & 1) ? 'Fired' : 'Did not fire';
    if (t.group === 'gps' && (t.tag === 2 || t.tag === 4)) { const d = dms(v); return d == null ? '' : d.toFixed(6) + '°'; }
    if (t.group === 'gps' && t.tag === 6) { const a = rat(v[0]); return a == null ? '' : a.toFixed(1) + ' m'; }
    if (t.group === 'gps' && t.tag === 7) return v.map((x) => String(Math.floor(rat(x))).padStart(2, '0')).join(':');
    if (t.group === 'gps' && (t.tag === 0x11 || t.tag === 0x1F || t.tag === 0x0D)) { const a = rat(v[0]); return a == null ? '' : String(+a.toFixed(1)); }
    return v.map((x) => (Array.isArray(x) ? (x[1] ? +(x[0] / x[1]).toFixed(4) : x[0] + '/' + x[1]) : x)).join(', ');
  };

  const summarize = (res) => {
    const tags = res.tiff ? res.tiff.tags.filter((t) => t.group !== 'ifd1') : [];
    const get = (group, tag) => tags.find((t) => t.group === group && t.tag === tag);
    let gps = null;
    const lat = get('gps', 2), latRef = get('gps', 1), lon = get('gps', 4), lonRef = get('gps', 3);
    if (lat && lon) {
      let la = dms(lat.value), lo = dms(lon.value);
      if (la != null && lo != null && Number.isFinite(la) && Number.isFinite(lo) && !(la === 0 && lo === 0)) {
        if (latRef && /S/i.test(display(latRef))) la = -la;
        if (lonRef && /W/i.test(display(lonRef))) lo = -lo;
        gps = { lat: +la.toFixed(6), lon: +lo.toFixed(6) };
      }
    }
    const risks = [];
    const val = (g, t) => { const x = get(g, t); return x ? display(x) : ''; };
    if (gps) risks.push({ level: 'bad', key: 'gps', text: 'GPS location: ' + gps.lat + ', ' + gps.lon + '. Anyone with the original file can see where it was taken, often to within a few metres.' });
    const taken = val('exif', 0x9003) || val('ifd0', 0x0132);
    if (taken) risks.push({ level: 'warn', key: 'date', text: 'Date and time: ' + taken + (val('exif', 0x9011) ? ' (UTC offset ' + val('exif', 0x9011) + ')' : '') + '.' });
    const device = [val('ifd0', 0x010F), val('ifd0', 0x0110)].filter(Boolean).join(' ');
    if (device) risks.push({ level: 'info', key: 'device', text: 'Device: ' + device + (val('exif', 0xA434) ? ', lens ' + val('exif', 0xA434) : '') + '.' });
    const serials = [['Camera serial number', val('exif', 0xA431)], ['Lens serial number', val('exif', 0xA435)], ['Unique image ID', val('exif', 0xA420)]].filter((x) => x[1]);
    if (serials.length) risks.push({ level: 'bad', key: 'serial', text: serials.map((x) => x[0] + ': ' + x[1]).join('; ') + '. A serial number links every photo from the same camera, across sites.' });
    const names = [['Owner', val('exif', 0xA430)], ['Artist', val('ifd0', 0x013B)], ['Author', val('ifd0', 0x9C9D)], ['Copyright', val('ifd0', 0x8298)]].filter((x) => x[1]);
    if (names.length) risks.push({ level: 'bad', key: 'name', text: names.map((x) => x[0] + ': ' + x[1]).join('; ') + '.' });
    const sw = val('ifd0', 0x0131);
    if (sw) risks.push({ level: 'info', key: 'software', text: 'Software: ' + sw + '.' });
    if (res.tiff && res.tiff.thumbnail) risks.push({ level: 'warn', key: 'thumb', text: 'An embedded preview thumbnail is stored inside the file. Some editors crop or blur the main picture without updating it, so check that it shows nothing you removed.' });
    if (res.xmp.length) risks.push({ level: 'warn', key: 'xmp', text: 'XMP metadata is present. It can hold an editing history, creator name, keywords and location fields.' });
    if (res.iptc) risks.push({ level: 'warn', key: 'iptc', text: 'IPTC metadata is present. It is used for captions, bylines, contact details and locations.' });
    if (res.icc) risks.push({ level: 'info', key: 'icc', text: 'An ICC color profile is present. It is used to display colors.' });
    if (res.text.length) risks.push({ level: 'info', key: 'text', text: res.text.length + ' PNG text field(s): ' + res.text.map((x) => x.key).join(', ') + '.' });
    if (res.comments.length) risks.push({ level: 'info', key: 'comment', text: 'File comment: ' + res.comments.join(' | ').slice(0, 200) + '.' });
    const exifCount = res.tiff ? Math.max(1, tags.length + Number(Boolean(res.tiff.thumbnail))) : 0;
    const count = exifCount + res.xmp.length + Number(res.iptc) + res.text.length + res.comments.length;
    return { tags, gps, risks, count };
  };

  const api = { parse, parseTiff, summarize, display, nameOf };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.MyReconExif = api;

  // ---------- Page wiring ----------
  const doc = root.document;
  if (!doc) return;
  const form = doc.getElementById('exif-form');
  if (!form) return;
  const fileInput = doc.getElementById('exif-file');
  const drop = doc.getElementById('exif-drop');
  const out = doc.getElementById('exif-result');
  const MAX = 40 * 1024 * 1024;
  const urls = [];
  let selection = 0;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const groupName = { ifd0: 'Image', exif: 'Camera and exposure', gps: 'GPS' };
  const revokeAll = () => { while (urls.length) URL.revokeObjectURL(urls.pop()); };
  const objUrl = (blob) => { const u = URL.createObjectURL(blob); urls.push(u); return u; };

  const readFile = (file) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(file);
  });

  const loadImage = (url) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('decode'));
    img.src = url;
  });

  const toBlob = (canvas, type, q) => new Promise((resolve) => {
    try { canvas.toBlob((b) => resolve(b), type, q); } catch (e) { resolve(null); }
  });

  // Draw the decoded pixels on a canvas and export a fresh file.
  const strip = async (file, format) => {
    const img = await loadImage(objUrl(file));
    let w = img.naturalWidth, h = img.naturalHeight, scaled = false;
    const attempt = async (limit) => {
      let cw = w, ch = h;
      if (limit && cw * ch > limit) { const k = Math.sqrt(limit / (cw * ch)); cw = Math.floor(cw * k); ch = Math.floor(ch * k); scaled = true; }
      const c = doc.createElement('canvas');
      c.width = cw; c.height = ch;
      const ctx = c.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, cw, ch);
      const type = format === 'PNG' ? 'image/png' : format === 'WebP' ? 'image/webp' : 'image/jpeg';
      let blob = await toBlob(c, type, 0.92);
      if (blob && type === 'image/webp' && blob.type !== 'image/webp') blob = await toBlob(c, 'image/png');
      c.width = 0; c.height = 0;
      return blob ? { blob, w: cw, h: ch } : null;
    };
    let r = await attempt(0);
    if (!r) r = await attempt(16777216);
    if (r) r.scaled = scaled;
    return r;
  };

  const renderTags = (tags) => {
    const groups = ['ifd0', 'exif', 'gps'];
    return groups.map((g) => {
      const rows = tags.filter((t) => t.group === g);
      if (!rows.length) return '';
      return '<div class="discovery-table-wrap" tabindex="0" role="region" aria-label="' + groupName[g] + ' tags"><table><caption>' + groupName[g] + ' (' + rows.length + ')</caption><tbody>'
        + rows.map((t) => '<tr><th scope="row">' + esc(nameOf(t)) + '</th><td>' + esc(display(t)) + '</td></tr>').join('') + '</tbody></table></div>';
    }).join('');
  };

  const handle = async (file) => {
    const current = ++selection;
    revokeAll();
    if (!file) { out.textContent = ''; return; }
    if (file.size > MAX) { out.innerHTML = '<p class="hdr-error">That file is ' + (file.size / 1048576).toFixed(1) + ' MB. The limit is 40 MB, so the browser tab does not run out of memory.</p>'; return; }
    out.innerHTML = '<p>Reading ' + esc(file.name) + ' in your browser...</p>';
    let buf;
    try { buf = await readFile(file); } catch (e) {
      if (current === selection) out.innerHTML = '<p class="hdr-error">The browser could not read that file.</p>';
      return;
    }
    if (current !== selection) return;
    let res, sum;
    try { res = parse(buf); sum = summarize(res); } catch (e) { out.innerHTML = '<p class="hdr-error">The metadata in this file is damaged and could not be read.</p>'; return; }
    if (res.format === 'unknown') { out.innerHTML = '<p class="hdr-error">That does not look like a JPEG, PNG or WebP image.</p>'; return; }
    const lvl = { bad: 'Exposes', warn: 'Check', info: 'Note' };
    let html = '<section class="hdr-report exif-report" aria-label="Photo metadata">'
      + '<h3>' + esc(file.name) + ' <small>(' + esc(res.format) + ', ' + (file.size / 1024).toFixed(0) + ' KB)</small></h3>';
    if (res.format === 'HEIC/HEIF') {
      html += '<p>This viewer cannot read or remove metadata from HEIC or HEIF. Export the photo as a JPEG, then open that copy here before sharing it.</p>';
    } else if (!sum.count) {
      html += '<p class="hdr-flag hdr-ok"><strong>Check complete:</strong> no supported photo metadata was found.'
        + (res.icc ? ' The file contains a color profile.' : '') + '</p>';
    } else {
      html += '<p>' + sum.count + ' photo metadata ' + (sum.count === 1 ? 'entry' : 'entries') + ' found.</p>'
        + (sum.risks.length ? '<ul class="hdr-flags">' + sum.risks.map((r) => '<li class="hdr-flag hdr-' + r.level + '"><strong>' + lvl[r.level] + ':</strong> ' + esc(r.text) + '</li>').join('') + '</ul>' : '');
      if (sum.gps) {
        const q = sum.gps.lat + ',' + sum.gps.lon;
        html += '<p>Open the position on a map: <a href="https://www.openstreetmap.org/?mlat=' + sum.gps.lat + '&amp;mlon=' + sum.gps.lon + '#map=17/' + sum.gps.lat + '/' + sum.gps.lon + '" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> or <a href="https://www.google.com/maps/search/?api=1&amp;query=' + encodeURIComponent(q) + '" target="_blank" rel="noopener noreferrer">Google Maps</a>. Following the link sends the coordinates to that map site; nothing is sent until you click.</p>';
      }
      if (res.tiff && res.tiff.thumbnail) {
        html += '<figure class="exif-thumb"><img alt="Embedded preview thumbnail stored inside the file" src="' + objUrl(new Blob([res.tiff.thumbnail], { type: 'image/jpeg' })) + '"><figcaption>Embedded thumbnail (' + res.tiff.thumbnail.length + ' bytes)</figcaption></figure>';
      }
      html += renderTags(sum.tags);
      if (res.xmp.length) html += '<details class="hdr-all"><summary>XMP packet (' + res.xmp.length + ')</summary><pre class="exif-xmp">' + esc(res.xmp.join('\n\n').slice(0, 20000)) + '</pre></details>';
      if (res.text.length) html += '<div class="discovery-table-wrap" tabindex="0" role="region" aria-label="PNG text"><table><caption>PNG text fields</caption><tbody>' + res.text.map((x) => '<tr><th scope="row">' + esc(x.key) + '</th><td>' + esc(x.value.slice(0, 2000)) + '</td></tr>').join('') + '</tbody></table></div>';
    }
    if (res.format !== 'HEIC/HEIF') {
      html += '<p><button type="button" class="btn btn-primary" id="exif-strip">Remove photo metadata</button></p><div id="exif-strip-result" aria-live="polite"></div>';
    }
    html += '</section>';
    out.innerHTML = html;
    const btn = doc.getElementById('exif-strip');
    if (btn) btn.addEventListener('click', async () => {
      const box = doc.getElementById('exif-strip-result');
      btn.disabled = true;
      box.innerHTML = '<p>Creating and checking a new copy...</p>';
      let r = null;
      try { r = await strip(file, res.format); } catch (e) { r = null; }
      if (current !== selection) return;
      if (!r) {
        btn.disabled = false;
        box.innerHTML = '<p class="hdr-error">Your browser could not create a new copy. Try a smaller image or a different browser.</p>';
        return;
      }
      let remaining = null;
      let hasColorProfile = false;
      try {
        const exported = parse(await r.blob.arrayBuffer());
        if (['JPEG', 'PNG', 'WebP'].includes(exported.format)) {
          remaining = summarize(exported).count;
          hasColorProfile = exported.icc;
        }
      } catch (e) {
        // Show the export separately from its verification status.
      }
      if (current !== selection) return;
      btn.disabled = false;
      const verified = remaining === 0;
      const ext = r.blob.type === 'image/png' ? 'png' : r.blob.type === 'image/webp' ? 'webp' : 'jpg';
      const base = file.name.replace(/\.[^.]+$/, '') || 'photo';
      const name = base + (verified ? '-metadata-checked.' : '-exported.') + ext;
      const status = verified ? 'No supported photo metadata was found in the new copy.'
        : remaining === null ? 'The copy was created, but its metadata could not be checked.'
          : 'The new copy still contains supported photo metadata. Check it before sharing.';
      box.innerHTML = '<p class="hdr-flag ' + (verified ? 'hdr-ok' : 'hdr-warn') + '">' + status
        + (hasColorProfile ? ' The copy contains a color profile.' : '') + '</p>'
        + '<p>' + r.w + ' × ' + r.h + ' pixels, ' + (r.blob.size / 1024).toFixed(0) + ' KB.'
        + (r.scaled ? ' The browser resized the image to create the copy.' : '')
        + '</p><p><a class="btn btn-primary" download="' + esc(name) + '" href="' + objUrl(r.blob) + '">Download ' + esc(name) + '</a></p>';
    });
  };

  fileInput.addEventListener('change', () => handle(fileInput.files && fileInput.files[0]));
  form.addEventListener('submit', (e) => { e.preventDefault(); handle(fileInput.files && fileInput.files[0]); });
  if (drop) {
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('is-over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('is-over'); }));
    drop.addEventListener('drop', (e) => { const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) handle(f); });
  }
})(typeof window !== 'undefined' ? window : globalThis);
