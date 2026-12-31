import * as THREE from 'three';

function hash(a, b = 0) {
  const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function makeCanvasPair(size = 512) {
  const day = document.createElement('canvas');
  day.width = size;
  day.height = size;
  const night = document.createElement('canvas');
  night.width = size;
  night.height = size;
  const dCtx = day.getContext('2d');
  const nCtx = night.getContext('2d');
  nCtx.fillStyle = '#000000';
  nCtx.fillRect(0, 0, size, size);
  return { day, night, dCtx, nCtx, size };
}

function buildMat(dayCanvas, nightCanvas, { roughness = 0.84, metalness = 0.04, nightScale = 1.35, sunsetScale = 0.5 } = {}) {
  const map = new THREE.CanvasTexture(dayCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(nightCanvas);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 4;

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map,
    emissive: new THREE.Color(0xffd280),
    emissiveMap,
    emissiveIntensity: 0.0,
    vertexColors: true,
    roughness,
    metalness,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  return { mat, nightScale, sunsetScale };
}

/**
 * 1. Soviet Panel Apartment Block (137 / 600 / 121 series — light concrete panels, seams, balconies).
 */
function createPanelArchetype() {
  const { day, night, dCtx, nCtx, size } = makeCanvasPair(512);
  dCtx.fillStyle = '#f4f2ec';
  dCtx.fillRect(0, 0, size, size);

  const floors = 4;
  const cols = 4;
  const cw = size / cols;
  const ch = size / floors;
  const warm = ['#ffcf75', '#ffe1a3', '#ffb95c', '#fff0c9'];

  // Concrete panel grid seams
  dCtx.strokeStyle = 'rgba(80, 86, 94, 0.14)';
  dCtx.lineWidth = 3;
  for (let r = 0; r <= floors; r++) {
    dCtx.beginPath();
    dCtx.moveTo(0, r * ch);
    dCtx.lineTo(size, r * ch);
    dCtx.stroke();
  }
  for (let c = 0; c <= cols; c++) {
    dCtx.beginPath();
    dCtx.moveTo(c * cw, 0);
    dCtx.lineTo(c * cw, size);
    dCtx.stroke();
  }

  for (let r = 0; r < floors; r++) {
    for (let c = 0; c < cols; c++) {
      const isBalcony = c === 1 || c === 3;
      const lit = hash(r * 17 + 2, c * 29 + 5) > 0.52;
      const glow = warm[Math.floor(hash(r * 7, c * 13) * warm.length)];

      if (isBalcony) {
        const bx = c * cw + 10;
        const by = r * ch + 14;
        const bw = cw - 20;
        const bh = ch - 20;

        // Glazed upper loggia
        dCtx.fillStyle = '#5a6b7d';
        dCtx.fillRect(bx, by, bw, bh * 0.54);
        dCtx.strokeStyle = '#e7e5df';
        dCtx.lineWidth = 2.5;
        dCtx.strokeRect(bx + 2, by + 2, bw - 4, bh * 0.50);
        dCtx.beginPath();
        dCtx.moveTo(bx + bw * 0.5, by);
        dCtx.lineTo(bx + bw * 0.5, by + bh * 0.52);
        dCtx.stroke();

        // Concrete balcony balustrade
        dCtx.fillStyle = '#e3e1da';
        dCtx.fillRect(bx - 2, by + bh * 0.52, bw + 4, bh * 0.48);
        dCtx.fillStyle = 'rgba(0,0,0,0.12)';
        dCtx.fillRect(bx - 2, by + bh * 0.52, bw + 4, 4);

        if (lit) {
          nCtx.fillStyle = glow;
          nCtx.fillRect(bx + 4, by + 4, bw - 8, bh * 0.46);
        }
      } else {
        const wx = c * cw + 24;
        const wy = r * ch + 22;
        const ww = cw - 48;
        const wh = ch - 46;

        dCtx.fillStyle = '#cfd4da';
        dCtx.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
        dCtx.fillStyle = '#627587';
        dCtx.fillRect(wx, wy, ww, wh);
        dCtx.fillStyle = '#eae8e2';
        dCtx.fillRect(wx + ww * 0.48, wy, 3, wh);
        dCtx.fillRect(wx, wy + wh * 0.34, ww, 2);

        if (lit) {
          nCtx.fillStyle = glow;
          nCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        }
      }
    }
  }

  return buildMat(day, night, { roughness: 0.86, metalness: 0.03 });
}

/**
 * 2. Brick Apartment House (warm Soviet ochre/red brick + concrete lintels + recessed loggias).
 */
function createBrickArchetype() {
  const { day, night, dCtx, nCtx, size } = makeCanvasPair(512);
  dCtx.fillStyle = '#d4a683';
  dCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 8) {
    const shade = (hash(y, 3) - 0.5) * 14;
    dCtx.fillStyle = `rgb(${212 + shade}, ${166 + shade * 0.8}, ${132 + shade * 0.6})`;
    dCtx.fillRect(0, y, size, 6);
    dCtx.fillStyle = 'rgba(110, 72, 50, 0.14)';
    dCtx.fillRect(0, y + 6, size, 2);
  }

  const floors = 4;
  const cols = 4;
  const cw = size / cols;
  const ch = size / floors;

  for (let r = 0; r < floors; r++) {
    dCtx.fillStyle = '#e4dfd6';
    dCtx.fillRect(0, r * ch, size, 5);

    for (let c = 0; c < cols; c++) {
      const lit = hash(r * 23 + 7, c * 19 + 3) > 0.5;
      if (c % 2 === 1) {
        const lx = c * cw + 10;
        const ly = r * ch + 13;
        const lw = cw - 20;
        const lh = ch - 19;
        dCtx.fillStyle = '#4a5562';
        dCtx.fillRect(lx, ly, lw, lh * 0.56);
        dCtx.strokeStyle = '#ece9e2';
        dCtx.lineWidth = 2.5;
        dCtx.strokeRect(lx + 2, ly + 2, lw - 4, lh * 0.52);
        dCtx.fillStyle = '#eae6de';
        dCtx.fillRect(lx - 2, ly + lh * 0.54, lw + 4, lh * 0.46);
        if (lit) {
          nCtx.fillStyle = '#ffd075';
          nCtx.fillRect(lx + 4, ly + 4, lw - 8, lh * 0.48);
        }
      } else {
        const wx = c * cw + 24;
        const wy = r * ch + 22;
        const ww = cw - 48;
        const wh = ch - 46;
        dCtx.fillStyle = '#eeeae2';
        dCtx.fillRect(wx - 4, wy - 5, ww + 8, 5);
        dCtx.fillRect(wx - 4, wy + wh, ww + 8, 4);
        dCtx.fillStyle = '#53687b';
        dCtx.fillRect(wx, wy, ww, wh);
        dCtx.fillStyle = '#e9e7e1';
        dCtx.fillRect(wx + ww * 0.48, wy, 3, wh);
        if (lit) {
          nCtx.fillStyle = '#ffe3a6';
          nCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        }
      }
    }
  }

  return buildMat(day, night, { roughness: 0.88, metalness: 0.02 });
}

/**
 * 3. Modern High-Rise Tower (10-18 stories — two-tone ventilated facade + panoramic glazed loggias).
 */
function createModernHighriseArchetype() {
  const { day, night, dCtx, nCtx, size } = makeCanvasPair(512);
  dCtx.fillStyle = '#eef0f2';
  dCtx.fillRect(0, 0, size, size);

  const floors = 4;
  const cols = 4;
  const cw = size / cols;
  const ch = size / floors;

  // Vertical dark-graphite & warm-accent architectural pilasters
  dCtx.fillStyle = '#485360';
  dCtx.fillRect(0, 0, 18, size);
  dCtx.fillRect(size * 0.5 - 9, 0, 18, size);

  for (let r = 0; r < floors; r++) {
    dCtx.fillStyle = '#d3d7dc';
    dCtx.fillRect(0, r * ch, size, 8);
    for (let c = 0; c < cols; c++) {
      const wx = c * cw + 14;
      const wy = r * ch + 14;
      const ww = cw - 28;
      const wh = ch - 24;

      const grad = dCtx.createLinearGradient(0, wy, 0, wy + wh);
      grad.addColorStop(0, '#506f8c');
      grad.addColorStop(1, '#799bb8');
      dCtx.fillStyle = grad;
      dCtx.fillRect(wx, wy, ww, wh * 0.72);

      // Sleek tinted glass balcony lower rail
      dCtx.fillStyle = '#c98863';
      dCtx.fillRect(wx, wy + wh * 0.72, ww, wh * 0.28);

      dCtx.strokeStyle = '#334155';
      dCtx.lineWidth = 2.5;
      dCtx.strokeRect(wx, wy, ww, wh);

      if (hash(r * 31 + 1, c * 17 + 9) > 0.45) {
        nCtx.fillStyle = hash(r, c) > 0.5 ? '#ffe5ad' : '#ffc96e';
        nCtx.fillRect(wx + 3, wy + 3, ww - 6, wh * 0.66);
      }
    }
  }

  return buildMat(day, night, { roughness: 0.58, metalness: 0.14 });
}

/**
 * 4. Private House / Cottage (cozy timber/plaster walls + framed residential windows).
 */
function createCottageArchetype() {
  const { day, night, dCtx, nCtx, size } = makeCanvasPair(256);
  dCtx.fillStyle = '#f2ece1';
  dCtx.fillRect(0, 0, size, size);

  // Subtle horizontal siding / timber planks
  for (let y = 0; y < size; y += 14) {
    dCtx.fillStyle = y % 28 === 0 ? 'rgba(130, 105, 80, 0.09)' : 'rgba(255, 255, 255, 0.08)';
    dCtx.fillRect(0, y, size, 12);
  }

  // Stone foundation plinth at bottom
  dCtx.fillStyle = '#8b8780';
  dCtx.fillRect(0, size - 24, size, 24);

  const cols = 3;
  const rows = 2;
  const cw = size / cols;
  const ch = (size - 24) / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = c * cw + 22;
      const wy = r * ch + 24;
      const ww = cw - 44;
      const wh = ch - 46;
      dCtx.fillStyle = '#ffffff';
      dCtx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      dCtx.fillStyle = '#5a7082';
      dCtx.fillRect(wx, wy, ww, wh);
      dCtx.fillStyle = '#ffffff';
      dCtx.fillRect(wx + ww * 0.47, wy, 3, wh);
      dCtx.fillRect(wx, wy + wh * 0.46, ww, 3);

      if (hash(r * 13 + 4, c * 21 + 2) > 0.45) {
        nCtx.fillStyle = '#ffd988';
        nCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      }
    }
  }

  return buildMat(day, night, { roughness: 0.9, metalness: 0.0 });
}

/**
 * 5. Retail / Commercial / Office (panoramic shopfronts, composite cladding, glowing evening vitrines).
 */
function createRetailArchetype() {
  const { day, night, dCtx, nCtx, size } = makeCanvasPair(512);
  dCtx.fillStyle = '#e4e7eb';
  dCtx.fillRect(0, 0, size, size);

  const floors = 3;
  const ch = size / floors;

  for (let r = 0; r < floors; r++) {
    // Architectural fascia band
    dCtx.fillStyle = r === 0 ? '#3e546b' : '#b8c0c9';
    dCtx.fillRect(0, r * ch, size, 24);

    const gy = r * ch + 30;
    const gh = ch - 38;
    const grad = dCtx.createLinearGradient(0, gy, 0, gy + gh);
    grad.addColorStop(0, '#557996');
    grad.addColorStop(1, '#7ea2bf');
    dCtx.fillStyle = grad;
    dCtx.fillRect(10, gy, size - 20, gh);

    dCtx.fillStyle = '#38424d';
    for (let x = 10; x <= size - 10; x += 62) {
      dCtx.fillRect(x, gy, 5, gh);
    }

    if (r >= 1 || hash(r, 11) > 0.25) {
      nCtx.fillStyle = r === 2 ? '#ffe9ba' : '#ffd485';
      nCtx.fillRect(16, gy + 4, size - 32, gh - 8);
      nCtx.fillStyle = '#000000';
      for (let x = 10; x <= size - 10; x += 62) {
        nCtx.fillRect(x, gy, 5, gh);
      }
    }
  }

  return buildMat(day, night, { roughness: 0.45, metalness: 0.2, nightScale: 1.5, sunsetScale: 0.65 });
}

/**
 * 6. Industrial / Warehouse / Power-Plant Hall (ribbed concrete/metal cladding + clerestory ribbon windows).
 */
function createIndustrialArchetype() {
  const { day, night, dCtx, nCtx, size } = makeCanvasPair(256);
  dCtx.fillStyle = '#cfd4da';
  dCtx.fillRect(0, 0, size, size);

  // Ribbed industrial wall panels
  for (let x = 0; x < size; x += 16) {
    dCtx.fillStyle = x % 32 === 0 ? 'rgba(60, 70, 82, 0.12)' : 'rgba(255, 255, 255, 0.12)';
    dCtx.fillRect(x, 0, 8, size);
  }

  // Horizontal concrete beams
  dCtx.fillStyle = '#adb4bc';
  dCtx.fillRect(0, 0, size, 14);
  dCtx.fillRect(0, size * 0.5, size, 10);

  // High clerestory ribbon windows (ленточное остекление)
  for (const wy of [32, 152]) {
    dCtx.fillStyle = '#526575';
    dCtx.fillRect(8, wy, size - 16, 42);
    dCtx.fillStyle = '#9aa3ad';
    for (let x = 8; x < size - 8; x += 28) {
      dCtx.fillRect(x, wy, 3, 42);
    }
    if (wy === 32) {
      nCtx.fillStyle = '#cfe4ff';
      nCtx.fillRect(10, wy + 2, size - 20, 38);
      nCtx.fillStyle = '#000000';
      for (let x = 8; x < size - 8; x += 28) {
        nCtx.fillRect(x, wy, 3, 42);
      }
    }
  }

  return buildMat(day, night, { roughness: 0.78, metalness: 0.12, nightScale: 0.75, sunsetScale: 0.35 });
}

/**
 * 7. Garages / Boathouses / Sheds (repeating concrete/metal garage door bays).
 */
function createGarageArchetype() {
  const { day, night, dCtx, nCtx, size } = makeCanvasPair(256);
  dCtx.fillStyle = '#cbc7be';
  dCtx.fillRect(0, 0, size, size);

  const bays = 3;
  const bw = size / bays;
  const doorColors = ['#5b6c7a', '#6d625a', '#4f6459', '#6e7378'];

  for (let i = 0; i < bays; i++) {
    const dx = i * bw + 10;
    const dw = bw - 20;
    dCtx.fillStyle = doorColors[i % doorColors.length];
    dCtx.fillRect(dx, 56, dw, size - 56);
    dCtx.strokeStyle = '#3b4249';
    dCtx.lineWidth = 3;
    dCtx.strokeRect(dx, 56, dw, size - 56);
    // Double door center split
    dCtx.beginPath();
    dCtx.moveTo(dx + dw * 0.5, 56);
    dCtx.lineTo(dx + dw * 0.5, size);
    dCtx.stroke();
  }

  return buildMat(day, night, { roughness: 0.92, metalness: 0.06, nightScale: 0.0, sunsetScale: 0.0 });
}

/**
 * Create the complete suite of 7 architectural archetype materials + unified time-of-day updater.
 */
export function createArchetypeMaterials() {
  const entries = {
    panel: createPanelArchetype(),
    brick: createBrickArchetype(),
    modern: createModernHighriseArchetype(),
    cottage: createCottageArchetype(),
    retail: createRetailArchetype(),
    industrial: createIndustrialArchetype(),
    garage: createGarageArchetype(),
  };

  return {
    materials: {
      panel: entries.panel.mat,
      brick: entries.brick.mat,
      modern: entries.modern.mat,
      cottage: entries.cottage.mat,
      retail: entries.retail.mat,
      industrial: entries.industrial.mat,
      garage: entries.garage.mat,
    },
    setTimeOfDay(tod) {
      for (const entry of Object.values(entries)) {
        if (tod === 'night') entry.mat.emissiveIntensity = entry.nightScale;
        else if (tod === 'sunset') entry.mat.emissiveIntensity = entry.sunsetScale;
        else entry.mat.emissiveIntensity = 0.0;
      }
    },
  };
}

/**
 * Classify an OSM building record into one of the 7 architectural archetypes.
 */
export function classifyBuildingArchetype(b, index) {
  const type = (b.type || 'yes').toLowerCase();
  const h = b.height || 3.2;
  const mat = (b.material || '').toLowerCase();

  if (type === 'garage' || type === 'garages' || type === 'boathouse' || type === 'shed' || type === 'hut') {
    return 'garage';
  }
  if (type === 'industrial' || type === 'warehouse' || type === 'manufacture' || type === 'service' || type === 'transformer_tower') {
    return 'industrial';
  }
  if (type === 'retail' || type === 'commercial' || type === 'office' || type === 'public' || type === 'school' || type === 'kindergarten' || type === 'hospital' || type === 'civic') {
    return 'retail';
  }
  if (type === 'house' || type === 'detached' || type === 'cabin' || type === 'bungalow') {
    return 'cottage';
  }
  const stLow = (b.street || '').toLowerCase();
  if (stLow.includes('советская') && h <= 8.5) {
    return 'cottage';
  }
  if (type === 'yes' && h <= 8.5) {
    // Only treat wide 1-story (h <= 4.2m) untagged buildings as warehouses/retail; 2-story (6m) stay residential cottages
    if (h <= 4.2) {
      const pts = b.points || [];
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < pts.length; i++) {
        const px = pts[i][0], pz = pts[i][1];
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (pz < minZ) minZ = pz;
        if (pz > maxZ) maxZ = pz;
      }
      const maxSpan = Math.max(maxX - minX, maxZ - minZ);
      if (maxSpan > 22) {
        return b.name ? 'retail' : 'industrial';
      }
    }
    return 'cottage';
  }
  if (h >= 29) {
    return 'modern';
  }
  if (mat === 'brick') {
    return 'brick';
  }
  // Authentic Sosnovy Bor mix of ~40% warm brick & ~60% light concrete panel apartment blocks
  if (h >= 12) {
    return hash(index * 1.37, h) > 0.58 ? 'brick' : 'panel';
  }
  return 'panel';
}
