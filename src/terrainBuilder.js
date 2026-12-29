import * as THREE from 'three';

const TERRAIN_VERTICAL_SCALE = 0.85;
export const SEA_LEVEL_Y = 0.35;

function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const zi = ring[i][1];
    const xj = ring[j][0];
    const zj = ring[j][1];
    const intersect =
      (zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Fast bilinear DEM elevation sampler with gentle smoothing and sea-basin carving.
 */
export class ElevationSampler {
  constructor(elevationData, seaPolygons = []) {
    this.hasDEM = Boolean(elevationData && elevationData.values && elevationData.values.length > 0);
    if (!this.hasDEM) return;

    this.cols = elevationData.cols;
    this.rows = elevationData.rows;
    this.minX = elevationData.minX;
    this.maxX = elevationData.maxX;
    this.minZ = elevationData.minZ;
    this.maxZ = elevationData.maxZ;

    const raw = elevationData.values;
    const total = this.cols * this.rows;
    const smoothed = new Float32Array(total);

    // One gentle 3x3 smoothing pass so buildings/roads rest smoothly on rolling dunes
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const idx = r * this.cols + c;
        let sum = raw[idx] * 4;
        let weight = 4;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < this.rows && nc >= 0 && nc < this.cols) {
              sum += raw[nr * this.cols + nc];
              weight += 1;
            }
          }
        }
        smoothed[idx] = (sum / weight) * TERRAIN_VERTICAL_SCALE;
      }
    }

    // Gently depress points clearly inside the Gulf of Finland sea polygon below sea level
    if (seaPolygons.length > 0) {
      for (let r = 0; r < this.rows; r++) {
        const z = this.minZ + (this.maxZ - this.minZ) * (r / (this.rows - 1));
        for (let c = 0; c < this.cols; c++) {
          const x = this.minX + (this.maxX - this.minX) * (c / (this.cols - 1));
          for (let s = 0; s < seaPolygons.length; s++) {
            if (pointInRing(x, z, seaPolygons[s].points)) {
              smoothed[r * this.cols + c] = -1.2;
              break;
            }
          }
        }
      }
    }

    this.grid = smoothed;
  }

  getElevation(x, z) {
    if (!this.hasDEM) return 0;

    const u = THREE.MathUtils.clamp((x - this.minX) / (this.maxX - this.minX), 0, 1);
    const v = THREE.MathUtils.clamp((z - this.minZ) / (this.maxZ - this.minZ), 0, 1);

    const fx = u * (this.cols - 1);
    const fz = v * (this.rows - 1);
    const c0 = Math.floor(fx);
    const r0 = Math.floor(fz);
    const c1 = Math.min(c0 + 1, this.cols - 1);
    const r1 = Math.min(r0 + 1, this.rows - 1);
    const tx = fx - c0;
    const tz = fz - r0;

    const h00 = this.grid[r0 * this.cols + c0];
    const h10 = this.grid[r0 * this.cols + c1];
    const h01 = this.grid[r1 * this.cols + c0];
    const h11 = this.grid[r1 * this.cols + c1];

    const h0 = h00 + (h10 - h00) * tx;
    const h1 = h01 + (h11 - h01) * tx;
    return h0 + (h1 - h0) * tz;
  }

  /** Land elevation clamped at or above waterline for buildings, trees, and roads. */
  getLandElevation(x, z) {
    return Math.max(SEA_LEVEL_Y + 0.05, this.getElevation(x, z));
  }
}

/**
 * Paint forests, parks, sandy beaches, coastal shoreline, parkings, and footpaths
 * onto a crisp 2048x2048 draped CanvasTexture (zero z-fighting on sloped DEM terrain!).
 */
function createDrapedGroundTexture(data, bounds) {
  const size = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const { minX, maxX, minZ, maxZ } = bounds;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;

  const toCanvasX = (x) => ((x - minX) / spanX) * size;
  const toCanvasY = (z) => ((z - minZ) / spanZ) * size;

  // Base neutral architectural ground
  ctx.fillStyle = '#e8e6e1';
  ctx.fillRect(0, 0, size, size);

  const fillPolygons = (items, fillStyle, strokeStyle = null, lineWidth = 1) => {
    if (!items || items.length === 0) return;
    ctx.fillStyle = fillStyle;
    if (strokeStyle) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
    }

    for (const item of items) {
      const pts = item.points;
      if (!pts || pts.length < 3) continue;

      ctx.beginPath();
      ctx.moveTo(toCanvasX(pts[0][0]), toCanvasY(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(toCanvasX(pts[i][0]), toCanvasY(pts[i][1]));
      }
      ctx.closePath();

      if (item.holes) {
        for (const hole of item.holes) {
          if (!hole || hole.length < 3) continue;
          ctx.moveTo(toCanvasX(hole[0][0]), toCanvasY(hole[0][1]));
          for (let i = 1; i < hole.length; i++) {
            ctx.lineTo(toCanvasX(hole[i][0]), toCanvasY(hole[i][1]));
          }
          ctx.closePath();
        }
      }

      ctx.fill('evenodd');
      if (strokeStyle) ctx.stroke();
    }
  };

  // 1. Forests & woods
  const rawForests = data.forests || [];
  fillPolygons(
    rawForests.filter((f) => f.kind !== 'park'),
    '#79a172',
  );

  // 2. Urban parks (brighter sage green)
  fillPolygons(
    rawForests.filter((f) => f.kind === 'park'),
    '#92b885',
  );

  // 3. Sandy shoreline ribbon along coastlines
  if (data.coastlines && data.coastlines.length > 0) {
    ctx.strokeStyle = '#e4d7ba';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(4, (22 / spanX) * size);
    for (const chain of data.coastlines) {
      if (!chain || chain.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(toCanvasX(chain[0][0]), toCanvasY(chain[0][1]));
      for (let i = 1; i < chain.length; i++) {
        ctx.lineTo(toCanvasX(chain[i][0]), toCanvasY(chain[i][1]));
      }
      ctx.stroke();
    }
  }

  // 4. Real OSM beaches & dunes
  fillPolygons(data.beaches || [], '#e5d8bc');

  // 5. Parking lots
  fillPolygons(data.parkings || [], '#9da2a8', '#838990', 1.2);

  // 6. Footways & cycleways (crisp warm stone paths)
  if (data.footways && data.footways.length > 0) {
    ctx.strokeStyle = '#c9c3b6';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1.1, (2.2 / spanX) * size);
    ctx.beginPath();
    for (const pts of data.footways) {
      if (!pts || pts.length < 2) continue;
      ctx.moveTo(toCanvasX(pts[0][0]), toCanvasY(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(toCanvasX(pts[i][0]), toCanvasY(pts[i][1]));
      }
    }
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Build DEM-displaced terrain mesh with draped ground texture + distant horizon skirt.
 */
export function buildTerrain(data, sampler, bounds) {
  const group = new THREE.Group();
  group.name = 'DEMTerrain';

  const { minX, maxX, minZ, maxZ } = bounds;
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;

  // Main DEM terrain mesh
  const segX = 130;
  const segZ = 170;
  const geom = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geom.rotateX(-Math.PI / 2);

  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + centerX;
    const wz = pos.getZ(i) + centerZ;
    const wy = sampler.getElevation(wx, wz);
    pos.setY(i, wy);
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();

  const groundTexture = createDrapedGroundTexture(data, bounds);
  const terrainMat = new THREE.MeshStandardMaterial({
    map: groundTexture,
    roughness: 0.94,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: 3,
    polygonOffsetUnits: 3,
  });

  const terrainMesh = new THREE.Mesh(geom, terrainMat);
  terrainMesh.position.set(centerX, 0, centerZ);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Outer horizon skirt (blends cleanly into sky fog beyond BBOX)
  const skirtGeom = new THREE.PlaneGeometry(36000, 36000, 16, 16);
  skirtGeom.rotateX(-Math.PI / 2);
  const skirtMat = new THREE.MeshLambertMaterial({ color: 0xe2e0da });
  const skirtMesh = new THREE.Mesh(skirtGeom, skirtMat);
  skirtMesh.position.set(centerX, -1.8, centerZ);
  skirtMesh.receiveShadow = false;
  group.add(skirtMesh);

  return { group, terrainMesh, terrainMat, skirtMat };
}

/**
 * Create a seamless procedural wave normal/bump texture for gently animated Baltic water.
 */
function createWaterRippleTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const TAU = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const v = (y / size) * TAU;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * TAU;
      const wave =
        Math.sin(u * 3 + v * 2) * 0.35 +
        Math.sin(u * 5 - v * 4) * 0.25 +
        Math.cos(u * 2 + v * 7) * 0.2 +
        Math.sin(u * 9 + v * 6) * 0.12 +
        Math.cos(u * 6 - v * 9) * 0.08;
      const shade = Math.max(0, Math.min(255, Math.round(128 + wave * 95)));
      const idx = (y * size + x) * 4;
      data[idx] = shade;
      data[idx + 1] = shade;
      data[idx + 2] = shade;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.012, 0.012);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Build animated 3D water (Gulf of Finland at sea level + Kovashi River/ponds conforming to DEM).
 */
export function buildAnimatedWater(data, sampler) {
  const waterItems = data.water || [];
  if (waterItems.length === 0) return null;

  const group = new THREE.Group();
  group.name = 'AnimatedWater';

  const rippleTex = createWaterRippleTexture();
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x4f91cf,
    roughness: 0.18,
    metalness: 0.22,
    bumpMap: rippleTex,
    bumpScale: 0.45,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  const positions = [];
  const normals = [];
  const uvs = [];

  for (let idx = 0; idx < waterItems.length; idx++) {
    const item = waterItems[idx];
    const pts = item.points;
    if (!pts || pts.length < 3) continue;

    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], -pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      shape.lineTo(pts[i][0], -pts[i][1]);
    }
    shape.closePath();

    if (item.holes) {
      for (const hole of item.holes) {
        if (!hole || hole.length < 3) continue;
        const hp = new THREE.Path();
        hp.moveTo(hole[0][0], -hole[0][1]);
        for (let i = 1; i < hole.length; i++) {
          hp.lineTo(hole[i][0], -hole[i][1]);
        }
        hp.closePath();
        shape.holes.push(hp);
      }
    }

    try {
      const geom = new THREE.ShapeGeometry(shape);
      const nonIndexed = geom.index ? geom.toNonIndexed() : geom;
      const posAttr = nonIndexed.attributes.position;
      if (!posAttr || posAttr.count === 0) {
        geom.dispose();
        continue;
      }

      const isSea = Boolean(item.is_sea);
      const stagger = (idx % 4) * 0.008;

      // For inland rivers/ponds, conform smoothly to terrain elevation
      for (let i = 0; i < posAttr.count; i++) {
        const wx = posAttr.getX(i);
        const wz = -posAttr.getY(i);
        const wy = isSea
          ? SEA_LEVEL_Y
          : Math.max(SEA_LEVEL_Y + 0.05, sampler.getElevation(wx, wz) + 0.22 + stagger);
        positions.push(wx, wy, wz);
        normals.push(0, 1, 0);
        uvs.push(wx, wz);
      }

      if (nonIndexed !== geom) nonIndexed.dispose();
      geom.dispose();
    } catch {
      // Skip degenerate water polygon
    }
  }

  if (positions.length === 0) return null;

  const mergedGeom = new THREE.BufferGeometry();
  mergedGeom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  mergedGeom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  mergedGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));

  const mesh = new THREE.Mesh(mergedGeom, waterMat);
  mesh.receiveShadow = false;
  group.add(mesh);

  return {
    group,
    material: waterMat,
    update(elapsed) {
      rippleTex.offset.x = (elapsed * 0.018) % 1;
      rippleTex.offset.y = (elapsed * 0.011 + Math.sin(elapsed * 0.25) * 0.02) % 1;
    },
  };
}

function hash2D(x, z) {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Crisp tileable wind-rippled Baltic sand texture (eliminates blurry zoomed-in ground near the beach & bridge!).
 */
function createSandGrainTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;

  const TAU = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const v = (y / size) * TAU;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * TAU;
      // Subtle wind-blown sand ripples + fine sparkling quartz grain
      const ripple = Math.sin(u * 6 + Math.sin(v * 2) * 0.8) * 7 + Math.sin(u * 13 + v * 3) * 3;
      const grain = (hash2D(x * 0.73, y * 1.17) - 0.5) * 14;
      const val = ripple + grain;
      const idx = (y * size + x) * 4;
      d[idx] = Math.max(0, Math.min(255, Math.round(234 + val)));
      d[idx + 1] = Math.max(0, Math.min(255, Math.round(220 + val * 0.92)));
      d[idx + 2] = Math.max(0, Math.min(255, Math.round(190 + val * 0.82)));
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Build high-resolution sculpted 3D Baltic sand dunes + lush riverbank shrubs & coastal dune pines
 * on the City Beach peninsula next to the Kovashi River suspension bridge!
 */
export function buildCoastalDunes(data, sampler) {
  const group = new THREE.Group();
  group.name = 'CityBeachDunes';

  // Collect water polygons that overlap our beach/bridge zone to keep water channels 100% clear
  const minX = -1260;
  const maxX = -760;
  const minZ = 420;
  const maxZ = 1620;

  const waterPolys = (data.water || []).filter((w) => {
    if (!w.points || w.points.length < 3) return false;
    let wMinX = Infinity, wMaxX = -Infinity, wMinZ = Infinity, wMaxZ = -Infinity;
    for (const p of w.points) {
      if (p[0] < wMinX) wMinX = p[0];
      if (p[0] > wMaxX) wMaxX = p[0];
      if (p[1] < wMinZ) wMinZ = p[1];
      if (p[1] > wMaxZ) wMaxZ = p[1];
    }
    return wMaxX >= minX - 40 && wMinX <= maxX + 40 && wMaxZ >= minZ - 40 && wMinZ <= maxZ + 40;
  });

  const beachPolys = (data.beaches || []).filter((b) => {
    if (!b.points || b.points.length < 3) return false;
    return b.points.some((p) => p[0] >= minX - 50 && p[0] <= maxX + 50 && p[1] >= minZ - 50 && p[1] <= maxZ + 50);
  });

  const isWater = (x, z) => {
    for (let i = 0; i < waterPolys.length; i++) {
      if (pointInRing(x, z, waterPolys[i].points)) return true;
    }
    return false;
  };

  const isBeach = (x, z) => {
    for (let i = 0; i < beachPolys.length; i++) {
      if (pointInRing(x, z, beachPolys[i].points)) return true;
    }
    return false;
  };

  // Multi-frequency organic Baltic sand dune wave function (elongated ridges parallel to shoreline)
  const rawDuneRelief = (x, z) => {
    const r1 = Math.sin(x * 0.048 + Math.sin(z * 0.011) * 1.9);
    const r2 = Math.cos(x * 0.092 - z * 0.022 + 1.2) * 0.45;
    const r3 = Math.sin(x * 0.025 + z * 0.016) * 0.65;
    const ridge = Math.pow(Math.max(0, 0.52 + 0.36 * r1 + 0.22 * r2 + 0.2 * r3), 1.45);
    return ridge * 5.8; // up to ~6m natural coastal sand dunes!
  };

  // Build high-res sculpted dune grid strictly over the sandy beach peninsula (west of Kovashi River)
  const dMinX = -1240;
  const dMaxX = -860;
  const dMinZ = 440;
  const dMaxZ = 1580;
  const cols = 88;
  const rows = 148;

  // Precompute land mask & smooth inward distance (in grid cells) from water/edge
  const landMask = new Uint8Array((cols + 1) * (rows + 1));
  const beachMask = new Uint8Array((cols + 1) * (rows + 1));
  for (let r = 0; r <= rows; r++) {
    const wz = dMinZ + (r / rows) * (dMaxZ - dMinZ);
    for (let c = 0; c <= cols; c++) {
      const wx = dMinX + (c / cols) * (dMaxX - dMinX);
      const idx = r * (cols + 1) + c;
      if (!isWater(wx, wz)) {
        landMask[idx] = 1;
        if (isBeach(wx, wz)) beachMask[idx] = 1;
      }
    }
  }

  // Approximate distance to nearest water cell (fast 2-pass Chamfer distance)
  const distGrid = new Float32Array((cols + 1) * (rows + 1));
  for (let i = 0; i < distGrid.length; i++) {
    distGrid[i] = landMask[i] ? 99 : 0;
  }
  for (let r = 1; r < rows; r++) {
    for (let c = 1; c < cols; c++) {
      const idx = r * (cols + 1) + c;
      if (distGrid[idx] === 0) continue;
      distGrid[idx] = Math.min(
        distGrid[idx],
        distGrid[idx - 1] + 1,
        distGrid[idx - (cols + 1)] + 1,
        distGrid[idx - (cols + 1) - 1] + 1.4,
      );
    }
  }
  for (let r = rows - 1; r >= 1; r--) {
    for (let c = cols - 1; c >= 1; c--) {
      const idx = r * (cols + 1) + c;
      if (distGrid[idx] === 0) continue;
      distGrid[idx] = Math.min(
        distGrid[idx],
        distGrid[idx + 1] + 1,
        distGrid[idx + (cols + 1)] + 1,
        distGrid[idx + (cols + 1) + 1] + 1.4,
      );
    }
  }

  // Compute sculpted dune surface height at each grid node
  const width = dMaxX - dMinX;
  const depth = dMaxZ - dMinZ;
  const centerX = (dMinX + dMaxX) * 0.5;
  const centerZ = (dMinZ + dMaxZ) * 0.5;

  const geom = new THREE.PlaneGeometry(width, depth, cols, rows);
  geom.rotateX(-Math.PI / 2);

  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;
  const colors = new Float32Array(pos.count * 3);

  const sandBright = new THREE.Color(0xf7efdb);
  const sandWarm = new THREE.Color(0xe5d3b0);
  const duneGrass = new THREE.Color(0xa6b47e);
  const tmpCol = new THREE.Color();

  // Store dune height map for accurate tree/shrub placement on top of dunes
  const duneHeights = new Float32Array((cols + 1) * (rows + 1));

  // Bridge beach landing & walkway corridor from (-881, 959) west to beach (-1060, 959)
  const bridgeEndX = -881.3;
  const bridgeEndZ = 958.9;

  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const i = r * (cols + 1) + c;
      const wx = pos.getX(i) + centerX;
      const wz = pos.getZ(i) + centerZ;
      const baseElev = sampler.getElevation(wx, wz);

      // Edge fade near north/south/east/west patch boundary so dune mesh blends seamlessly into DEM terrain
      const edgeFade = Math.min(
        THREE.MathUtils.clamp((wx - dMinX) / 28, 0, 1),
        THREE.MathUtils.clamp((dMaxX - wx) / 36, 0, 1),
        THREE.MathUtils.clamp((wz - dMinZ) / 60, 0, 1),
        THREE.MathUtils.clamp((dMaxZ - wz) / 60, 0, 1),
      );

      // Keep bridge landing & beach entry footpath smoothly graded
      const distToLanding = Math.hypot(wx - bridgeEndX, wz - bridgeEndZ);
      const landingFlatten = THREE.MathUtils.smoothstep(distToLanding, 10, 32);

      // Distance from water edge (0 at shore -> 1 once ~25m inland)
      const waterDist = distGrid[i];
      const inlandFactor = THREE.MathUtils.smoothstep(waterDist, 0.5, 4.8);

      let wy;
      let duneAdd = 0;
      if (landMask[i] === 0) {
        // Submerge smoothly beneath water surface so shorelines stay razor-clean!
        wy = Math.min(baseElev, SEA_LEVEL_Y) - 1.4;
      } else {
        // Slightly raised crisp sandy shore + sculpted Baltic sand dunes inland!
        const shorePad = 0.28 * edgeFade;
        duneAdd = rawDuneRelief(wx, wz) * inlandFactor * edgeFade * landingFlatten;
        wy = Math.max(SEA_LEVEL_Y + 0.14, baseElev) + shorePad + duneAdd;
      }

      pos.setY(i, wy);
      duneHeights[i] = wy;

      // High-frequency UV tiling (~14m per sand tile -> crystal crisp close up!)
      uv.setXY(i, wx / 14.0, wz / 14.0);

      // Natural Baltic dune coloration: bright sunlit crests, warm sandy beach, olive grass in sheltered hollows
      const crestT = THREE.MathUtils.clamp(duneAdd / 4.8, 0, 1);
      if (beachMask[i]) {
        tmpCol.copy(sandWarm).lerp(sandBright, 0.35 + crestT * 0.55);
      } else {
        const grassMix = THREE.MathUtils.clamp((1 - crestT) * inlandFactor * 0.65, 0, 0.65);
        tmpCol.copy(sandWarm).lerp(sandBright, crestT * 0.65).lerp(duneGrass, grassMix);
      }
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  pos.needsUpdate = true;
  geom.computeVertexNormals();

  const sandMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: createSandGrainTexture(),
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const duneMesh = new THREE.Mesh(geom, sandMat);
  duneMesh.position.set(centerX, 0, centerZ);
  duneMesh.receiveShadow = true;
  group.add(duneMesh);

  // Helper to sample exact height on our sculpted dune mesh
  const sampleDuneY = (wx, wz) => {
    if (wx < dMinX || wx > dMaxX || wz < dMinZ || wz > dMaxZ) {
      return sampler.getLandElevation(wx, wz);
    }
    const c = Math.max(0, Math.min(cols, Math.round(((wx - dMinX) / width) * cols)));
    const r = Math.max(0, Math.min(rows, Math.round(((wz - dMinZ) / depth) * rows)));
    return Math.max(sampler.getLandElevation(wx, wz), duneHeights[r * (cols + 1) + c]);
  };

  // 2. Lush Coastal Shrubs / Wild Rose Bushes & Dune Grass Tufts around the suspension bridge & dunes!
  const shrubPositions = [];
  const pinePositions = [];

  // Scatter along both banks of the Kovashi River around the suspension bridge + across the dunes
  for (let gx = -1140; gx <= -765; gx += 9) {
    for (let gz = 560; gz <= 1360; gz += 9) {
      const r1 = hash2D(gx * 0.31, gz * 0.47);
      const r2 = hash2D(gz * 0.29, gx * 0.53);
      const wx = gx + (r1 - 0.5) * 8.0;
      const wz = gz + (r2 - 0.5) * 8.0;

      if (isWater(wx, wz)) continue;
      // Keep clear of the bridge deck corridor & beach entry boardwalk
      const distBridgeMid = Math.hypot(wx - (-857.8), wz - 929.6);
      if (distBridgeMid < 42 && Math.abs((wx - (-881.3)) * (-58.6) - (wz - 958.9) * 47.0) / 75.1 < 5.5) {
        continue;
      }
      if (Math.abs(wz - 958) < 5.5 && wx >= -1040 && wx <= -875) continue;

      const onOpenBeach = isBeach(wx, wz);
      const y = sampleDuneY(wx, wz);

      // Dense lush coastal shrubs/bushes along both riverbanks near the bridge + scattered dune tufts
      const nearBridge = distBridgeMid < 145;
      if (nearBridge && !onOpenBeach && hash2D(wx, wz) > 0.42) {
        shrubPositions.push({
          x: wx,
          y,
          z: wz,
          sx: 1.2 + r1 * 1.9,
          sy: 0.9 + r2 * 1.4,
          rot: r1 * Math.PI * 2,
          colPick: hash2D(wx * 1.3, wz * 0.7),
        });
      } else if (onOpenBeach && wx > -1045 && hash2D(wx * 0.7, wz * 1.1) > 0.80) {
        // Low dune marram grass / bush tufts on upper beach dunes
        shrubPositions.push({
          x: wx,
          y,
          z: wz,
          sx: 0.9 + r1 * 1.2,
          sy: 0.5 + r2 * 0.7,
          rot: r2 * Math.PI * 2,
          colPick: hash2D(wx * 1.7, wz * 0.9),
        });
      }

      // Coastal pines crowning the dunes & framing the riverbank (matching the pine backdrop in user's photo!)
      if (!onOpenBeach && hash2D(wx * 0.9 + 5, wz * 0.6 + 3) > 0.84) {
        pinePositions.push({
          x: wx,
          y,
          z: wz,
          s: 0.85 + r1 * 0.65,
          rot: r2 * Math.PI * 2,
          colPick: hash2D(wx * 0.4, wz * 1.2),
        });
      }
    }
  }

  // Instanced coastal shrubs & bushes (1 draw call!)
  if (shrubPositions.length > 0) {
    const shrubGeom = new THREE.DodecahedronGeometry(1.0, 1);
    shrubGeom.translate(0, 0.55, 0);
    const shrubMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const shrubInst = new THREE.InstancedMesh(shrubGeom, shrubMat, shrubPositions.length);
    shrubInst.castShadow = true;
    shrubInst.receiveShadow = true;

    const shrubCols = [
      new THREE.Color(0x477844),
      new THREE.Color(0x5a8c4e),
      new THREE.Color(0x3b663d),
      new THREE.Color(0x6c9655),
      new THREE.Color(0x507d4b),
    ];
    const dummy = new THREE.Object3D();
    for (let i = 0; i < shrubPositions.length; i++) {
      const sp = shrubPositions[i];
      dummy.position.set(sp.x, sp.y - 0.15, sp.z);
      dummy.rotation.set(0, sp.rot, 0);
      dummy.scale.set(sp.sx, sp.sy, sp.sx * 0.92);
      dummy.updateMatrix();
      shrubInst.setMatrixAt(i, dummy.matrix);
      shrubInst.setColorAt(i, shrubCols[Math.floor(sp.colPick * shrubCols.length) % shrubCols.length]);
    }
    shrubInst.instanceMatrix.needsUpdate = true;
    if (shrubInst.instanceColor) shrubInst.instanceColor.needsUpdate = true;
    group.add(shrubInst);
  }

  // Instanced coastal dune pines (2 draw calls!)
  if (pinePositions.length > 0) {
    const trunkGeom = new THREE.CylinderGeometry(0.24, 0.42, 4.4, 5);
    trunkGeom.translate(0, 2.2, 0);
    const trunkInst = new THREE.InstancedMesh(
      trunkGeom,
      new THREE.MeshLambertMaterial({ color: 0x7c5a42 }),
      pinePositions.length,
    );

    const crownGeom = new THREE.ConeGeometry(2.7, 7.6, 7);
    crownGeom.translate(0, 7.6, 0);
    const crownInst = new THREE.InstancedMesh(
      crownGeom,
      new THREE.MeshLambertMaterial({ color: 0xffffff }),
      pinePositions.length,
    );
    crownInst.castShadow = true;

    const pineCols = [
      new THREE.Color(0x366040),
      new THREE.Color(0x45734b),
      new THREE.Color(0x528054),
    ];
    const dummy = new THREE.Object3D();
    for (let i = 0; i < pinePositions.length; i++) {
      const pp = pinePositions[i];
      dummy.position.set(pp.x, pp.y - 0.2, pp.z);
      dummy.rotation.set(0, pp.rot, 0);
      dummy.scale.set(pp.s, pp.s * 1.1, pp.s);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      crownInst.setMatrixAt(i, dummy.matrix);
      crownInst.setColorAt(i, pineCols[Math.floor(pp.colPick * pineCols.length) % pineCols.length]);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    group.add(trunkInst, crownInst);
  }

  // 3. Wooden beach boardwalk path leading from the suspension bridge across the dunes to the Gulf of Finland!
  const boardMat = new THREE.MeshStandardMaterial({ color: 0xc2ae93, roughness: 0.9 });
  const pathSteps = 18;
  for (let s = 0; s < pathSteps; s++) {
    const x0 = -885 - s * 8.5;
    const x1 = x0 - 8.5;
    const xm = (x0 + x1) * 0.5;
    const z0 = 960;
    const y0 = sampleDuneY(x0, z0);
    const y1 = sampleDuneY(x1, z0);
    const ym = (y0 + y1) * 0.5;
    const tilt = Math.atan2(y1 - y0, -8.5);
    const plank = new THREE.Mesh(new THREE.BoxGeometry(8.7, 0.18, 2.2), boardMat);
    plank.position.set(xm, ym + 0.12, z0);
    plank.rotation.z = -tilt;
    plank.receiveShadow = true;
    group.add(plank);
  }

  return group;
}
