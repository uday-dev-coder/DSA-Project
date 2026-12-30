// Pure JS QR Code generator (Byte mode, Error Correction L, Versions 1..6) for offline campus deep-links.

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(dataBytes, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Uint8Array(dataBytes.length + ecLen);
  res.set(dataBytes);
  for (let i = 0; i < dataBytes.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return Array.from(res.slice(dataBytes.length));
}

// Level L specs for Versions 1..6: [size, dataCodewords, ecPerBlock, alignmentCenters]
const QR_SPECS = [
  null,
  [21, 19, 7, []],
  [25, 34, 10, [6, 18]],
  [29, 55, 15, [6, 22]],
  [33, 80, 20, [6, 26]],
  [37, 108, 26, [6, 30]],
  [41, 136, 18, [6, 34]] // V6-L uses 2 blocks (see block split below)
];

function computeFormatBits(maskPattern) {
  // ECC level L = 01
  const data = (1 << 3) | maskPattern;
  let d = data << 10;
  const poly = 0x537;
  for (let bit = 14; bit >= 10; bit--) {
    if ((d >> bit) & 1) d ^= poly << (bit - 10);
  }
  return ((data << 10) | d) ^ 0x5412;
}

function placeFinder(mat, fixed, r0, c0) {
  const size = mat.length;
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = r0 + dr;
      const c = c0 + dc;
      if (r < 0 || c < 0 || r >= size || c >= size) continue;
      const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const isCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      mat[r][c] = inBox && (isBorder || isCenter) ? 1 : 0;
      fixed[r][c] = 1;
    }
  }
}

function placeAlignment(mat, fixed, rc, cc) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const r = rc + dr;
      const c = cc + dc;
      const val = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0) ? 1 : 0;
      mat[r][c] = val;
      fixed[r][c] = 1;
    }
  }
}

function encodeQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  let version = 1;
  while (version <= 6) {
    const [, dataCw] = QR_SPECS[version];
    if (2 + bytes.length <= dataCw) break;
    version++;
  }
  if (version > 6) {
    throw new Error('QR payload too long');
  }

  const [size, dataCw, ecPerBlock, alignCenters] = QR_SPECS[version];
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  const totalDataBits = dataCw * 8;
  for (let i = 0; i < 4 && bits.length < totalDataBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  let padToggle = true;
  while (bits.length < totalDataBits) {
    pushBits(padToggle ? 0xec : 0x11, 8);
    padToggle = !padToggle;
  }

  const dataBytes = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    dataBytes.push(v);
  }

  let codewords;
  if (version <= 5) {
    const ec = rsEncode(dataBytes, ecPerBlock);
    codewords = [...dataBytes, ...ec];
  } else {
    // Version 6-L has 2 blocks of 68 data + 18 EC bytes
    const b1 = dataBytes.slice(0, 68);
    const b2 = dataBytes.slice(68, 136);
    const e1 = rsEncode(b1, ecPerBlock);
    const e2 = rsEncode(b2, ecPerBlock);
    codewords = [];
    for (let i = 0; i < 68; i++) codewords.push(b1[i], b2[i]);
    for (let i = 0; i < ecPerBlock; i++) codewords.push(e1[i], e2[i]);
  }

  const mat = Array.from({ length: size }, () => new Uint8Array(size));
  const fixed = Array.from({ length: size }, () => new Uint8Array(size));

  placeFinder(mat, fixed, 0, 0);
  placeFinder(mat, fixed, 0, size - 7);
  placeFinder(mat, fixed, size - 7, 0);

  if (alignCenters.length >= 2) {
    for (const r of alignCenters) {
      for (const c of alignCenters) {
        if (fixed[r][c]) continue;
        placeAlignment(mat, fixed, r, c);
      }
    }
  }

  for (let i = 8; i < size - 8; i++) {
    const bit = i % 2 === 0 ? 1 : 0;
    if (!fixed[6][i]) {
      mat[6][i] = bit;
      fixed[6][i] = 1;
    }
    if (!fixed[i][6]) {
      mat[i][6] = bit;
      fixed[i][6] = 1;
    }
  }

  // Dark module & reserve format info strips
  mat[size - 8][8] = 1;
  fixed[size - 8][8] = 1;
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      fixed[8][i] = 1;
      fixed[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) {
    fixed[8][size - 1 - i] = 1;
    if (i < 7) fixed[size - 1 - i][8] = 1;
  }

  // Place data bits in zig-zag with mask 0 ((r + c) % 2 === 0)
  const cwBits = [];
  for (const cw of codewords) {
    for (let b = 7; b >= 0; b--) cwBits.push((cw >> b) & 1);
  }
  let bitIdx = 0;
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const r = up ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (fixed[r][c]) continue;
        const bit = bitIdx < cwBits.length ? cwBits[bitIdx++] : 0;
        mat[r][c] = ((r + c) % 2 === 0 ? bit ^ 1 : bit);
      }
    }
    up = !up;
  }

  // Write format info (mask 0, ECC L) — MSB (bit 14) -> LSB (bit 0)
  const fmt = computeFormatBits(0);
  for (let i = 0; i < 15; i++) {
    const bit = (fmt >> (14 - i)) & 1;
    // Copy 1 (around top-left finder)
    if (i < 6) mat[8][i] = bit;
    else if (i === 6) mat[8][7] = bit;
    else if (i === 7) mat[8][8] = bit;
    else if (i === 8) mat[7][8] = bit;
    else mat[14 - i][8] = bit;

    // Copy 2 (bottom-left vertical + top-right horizontal)
    if (i < 7) mat[size - 1 - i][8] = bit;
    else mat[8][size - 15 + i] = bit;
  }

  return mat;
}

export function buildQrSvgDataUri(text) {
  const mat = encodeQrMatrix(text);
  const n = mat.length;
  const pad = 3;
  const total = n + pad * 2;
  let paths = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (mat[r][c]) {
        paths += `M${c + pad},${r + pad}h1v1h-1z`;
      }
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#fff"/><path d="${paths}" fill="#0f172a"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function buildCampusShareUrl({ locationId, startLocationId, buildingId, floorId, roomId } = {}) {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://presidency-maps.vercel.app';
  const url = new URL(origin);
  if (startLocationId) url.searchParams.set('start', startLocationId);
  if (locationId) url.searchParams.set('loc', locationId);
  if (buildingId) url.searchParams.set('building', buildingId);
  if (floorId) url.searchParams.set('floor', floorId);
  if (roomId) url.searchParams.set('room', roomId);
  return url.toString();
}

export function parseCampusQrPayload(rawValue) {
  const clean = String(rawValue || '').trim();
  if (!clean) return null;

  try {
    const parsedUrl = clean.startsWith('http') ? new URL(clean) : new URL(clean.startsWith('/') ? clean : `/?${clean}`, 'https://presidency-maps.local');
    const startId = parsedUrl.searchParams.get('start');
    if (startId) return { type: 'start', locationId: startId.trim() };
    const bId = parsedUrl.searchParams.get('building');
    if (bId) {
      return {
        type: 'building',
        buildingId: bId.trim(),
        floorId: parsedUrl.searchParams.get('floor')?.trim() || null,
        roomId: parsedUrl.searchParams.get('room')?.trim() || null
      };
    }
    const locId = parsedUrl.searchParams.get('loc');
    if (locId) return { type: 'location', locationId: locId.trim() };
  } catch {
    // Fallback to raw location ID string
  }

  return { type: 'start', locationId: clean };
}
