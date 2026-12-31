import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  buildTerrain,
  buildAnimatedWater,
  buildCoastalDunes,
  buildKotlovan,
  isInsideKotlovan,
  ElevationSampler,
  SEA_LEVEL_Y,
} from './terrainBuilder.js';
import { buildDetailedLandmarks } from './landmarksBuilder.js';
import { createArchetypeMaterials, classifyBuildingArchetype } from './archetypeMaterials.js';

export const LIGHTHOUSE_POS = { x: -1903, z: -212 };

const ROAD_Y_OFFSET_BY_TYPE = {
  service: 0.24,
  residential: 0.28,
  unclassified: 0.28,
  tertiary: 0.32,
  secondary: 0.36,
  primary: 0.40,
  trunk: 0.44,
  motorway: 0.46,
};

const BRIDGE_LIFT_M = 4.2;

function hashSeed(a, b = 0) {
  const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function normalizeGeometry(geom, vertexColor = null) {
  const g = geom.index ? geom.toNonIndexed() : geom;
  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'color' && attrName !== 'uv') {
      g.deleteAttribute(attrName);
    }
  }
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (vertexColor) {
    const count = g.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = vertexColor.r;
      colors[i * 3 + 1] = vertexColor.g;
      colors[i * 3 + 2] = vertexColor.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  return g;
}

function signedAreaXZ(pts) {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area * 0.5;
}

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

function pointInPolygonWithHoles(x, z, poly) {
  if (!pointInRing(x, z, poly.points)) return false;
  if (poly.holes) {
    for (const hole of poly.holes) {
      if (pointInRing(x, z, hole)) return false;
    }
  }
  return true;
}

function computeBBox(points) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const x = points[i][0];
    const z = points[i][1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minZ, maxZ };
}

/**
 * Subdivide polyline so long segments conform cleanly to DEM hills & bridge arcs.
 */
function subdividePolyline(pts, maxStep = 24) {
  if (pts.length < 2) return pts;
  const out = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(dist / maxStep));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/**
 * Compute perpendicular left/right offset vertices along a polyline.
 */
function computePolylineNormals(pts) {
  const n = pts.length;
  const normals = new Array(n);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    let dx = 0;
    let dz = 0;
    if (i === 0) {
      dx = pts[1][0] - p[0];
      dz = pts[1][1] - p[1];
    } else if (i === n - 1) {
      dx = p[0] - pts[n - 2][0];
      dz = p[1] - pts[n - 2][1];
    } else {
      const dx1 = p[0] - pts[i - 1][0];
      const dz1 = p[1] - pts[i - 1][1];
      const len1 = Math.hypot(dx1, dz1) || 1;
      const dx2 = pts[i + 1][0] - p[0];
      const dz2 = pts[i + 1][1] - p[1];
      const len2 = Math.hypot(dx2, dz2) || 1;
      dx = dx1 / len1 + dx2 / len2;
      dz = dz1 / len1 + dz2 / len2;
      if (Math.hypot(dx, dz) < 1e-4) {
        dx = dx2;
        dz = dz2;
      }
    }
    const len = Math.hypot(dx, dz) || 1;
    normals[i] = [-dz / len, dx / len];
  }
  return normals;
}

function appendRibbonStrip(positions, normalsOut, pts, perpNormals, ys, offsetCenter, width) {
  const halfW = width * 0.5;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const n0 = perpNormals[i];
    const n1 = perpNormals[i + 1];
    const y0 = ys[i];
    const y1 = ys[i + 1];

    const l0x = p0[0] + n0[0] * (offsetCenter + halfW);
    const l0z = p0[1] + n0[1] * (offsetCenter + halfW);
    const r0x = p0[0] + n0[0] * (offsetCenter - halfW);
    const r0z = p0[1] + n0[1] * (offsetCenter - halfW);

    const l1x = p1[0] + n1[0] * (offsetCenter + halfW);
    const l1z = p1[1] + n1[1] * (offsetCenter + halfW);
    const r1x = p1[0] + n1[0] * (offsetCenter - halfW);
    const r1z = p1[1] + n1[1] * (offsetCenter - halfW);

    positions.push(
      l0x, y0, l0z,
      l1x, y1, l1z,
      r0x, y0, r0z,

      r0x, y0, r0z,
      l1x, y1, l1z,
      r1x, y1, r1z,
    );

    for (let v = 0; v < 6; v++) {
      normalsOut.push(0, 1, 0);
    }
  }
}

/**
 * Append a dashed road marking strip along a polyline.
 */
function appendDashedStrip(positions, normalsOut, pts, perpNormals, ys, offsetCenter, width, dashLen = 4.0, gapLen = 5.0) {
  const halfW = width * 0.5;
  const period = dashLen + gapLen;
  let accum = 0;

  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const segLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    if (segLen < 0.2) continue;

    const n0 = perpNormals[i];
    const n1 = perpNormals[i + 1];
    const y0 = ys[i];
    const y1 = ys[i + 1];

    let localDist = 0;
    while (localDist < segLen) {
      const phase = (accum + localDist) % period;
      if (phase < dashLen) {
        const remDash = Math.min(dashLen - phase, segLen - localDist);
        if (remDash > 0.35) {
          const tA = localDist / segLen;
          const tB = (localDist + remDash) / segLen;

          const ax = p0[0] + (p1[0] - p0[0]) * tA;
          const az = p0[1] + (p1[1] - p0[1]) * tA;
          const bx = p0[0] + (p1[0] - p0[0]) * tB;
          const bz = p0[1] + (p1[1] - p0[1]) * tB;

          const nax = n0[0] + (n1[0] - n0[0]) * tA;
          const naz = n0[1] + (n1[1] - n0[1]) * tA;
          const nbx = n0[0] + (n1[0] - n0[0]) * tB;
          const nbz = n0[1] + (n1[1] - n0[1]) * tB;

          const yA = y0 + (y1 - y0) * tA;
          const yB = y0 + (y1 - y0) * tB;

          positions.push(
            ax + nax * (offsetCenter + halfW), yA, az + naz * (offsetCenter + halfW),
            bx + nbx * (offsetCenter + halfW), yB, bz + nbz * (offsetCenter + halfW),
            ax + nax * (offsetCenter - halfW), yA, az + naz * (offsetCenter - halfW),

            ax + nax * (offsetCenter - halfW), yA, az + naz * (offsetCenter - halfW),
            bx + nbx * (offsetCenter + halfW), yB, bz + nbz * (offsetCenter + halfW),
            bx + nbx * (offsetCenter - halfW), yB, bz + nbz * (offsetCenter - halfW),
          );
          for (let v = 0; v < 6; v++) normalsOut.push(0, 1, 0);
        }
        localDist += remDash;
      } else {
        localDist += period - phase;
      }
    }

    accum += segLen;
  }
}

/**
 * Build DEM-conforming roads, elevated bridges with parapets, and lane markings:
 * - lanes === 2: single solid white centerline
 * - lanes >= 3: double solid white centerline (+ dashed lane dividers if lanes >= 4)
 */
function buildRoadsAndMarkings(roads, sampler) {
  const roadPos = [];
  const roadNorm = [];
  const markPos = [];
  const markNorm = [];
  const curbPos = [];
  const curbNorm = [];

  for (const road of roads) {
    if (!road.points || road.points.length < 2) continue;

    const isBridge = Boolean(road.bridge);
    const pts = subdividePolyline(road.points, isBridge ? 10 : 24);
    const perpNormals = computePolylineNormals(pts);
    const width = road.width || 6.0;
    const lanes = road.lanes || 2;
    const baseOffset = ROAD_Y_OFFSET_BY_TYPE[road.type] ?? 0.30;

    // Sample DEM elevation (with smooth parabolic arch on bridges over Kovashi)
    const ys = new Array(pts.length);
    const markYs = new Array(pts.length);
    for (let i = 0; i < pts.length; i++) {
      const groundY = sampler.getLandElevation(pts[i][0], pts[i][1]);
      let lift = 0;
      if (isBridge) {
        const t = i / Math.max(1, pts.length - 1);
        lift = Math.sin(t * Math.PI) * BRIDGE_LIFT_M + 0.6;
      }
      ys[i] = groundY + baseOffset + lift;
      markYs[i] = ys[i] + 0.08;
    }

    appendRibbonStrip(roadPos, roadNorm, pts, perpNormals, ys, 0, width);

    // Bridge concrete edge curbs
    if (isBridge) {
      const curbYs = ys.map((y) => y + 0.25);
      appendRibbonStrip(curbPos, curbNorm, pts, perpNormals, curbYs, width * 0.5 + 0.25, 0.55);
      appendRibbonStrip(curbPos, curbNorm, pts, perpNormals, curbYs, -(width * 0.5 + 0.25), 0.55);
    }

    // Lane markings based on lane count
    if (lanes === 2 && width >= 5.0) {
      // Single solid white centerline for 2-lane roads
      appendRibbonStrip(markPos, markNorm, pts, perpNormals, markYs, 0, 0.22);
    } else if (lanes >= 3) {
      // Double solid white centerline for 3+ lanes
      appendRibbonStrip(markPos, markNorm, pts, perpNormals, markYs, 0.24, 0.20);
      appendRibbonStrip(markPos, markNorm, pts, perpNormals, markYs, -0.24, 0.20);

      // Dashed lane dividers for 4+ lane avenues
      if (lanes >= 4 && width >= 10.0) {
        const laneOffset = width * 0.26;
        appendDashedStrip(markPos, markNorm, pts, perpNormals, markYs, laneOffset, 0.16, 4.5, 5.5);
        appendDashedStrip(markPos, markNorm, pts, perpNormals, markYs, -laneOffset, 0.16, 4.5, 5.5);
      }
    }
  }

  const group = new THREE.Group();
  group.name = 'RoadsAndMarkings';

  if (roadPos.length > 0) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(roadNorm, 3));
    const mat = new THREE.MeshLambertMaterial({
      color: 0x62666b,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  if (markPos.length > 0) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(markPos, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(markNorm, 3));
    const mat = new THREE.MeshBasicMaterial({
      color: 0xf4f6f8,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const mesh = new THREE.Mesh(geom, mat);
    group.add(mesh);
  }

  if (curbPos.length > 0) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(curbPos, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(curbNorm, 3));
    const mat = new THREE.MeshLambertMaterial({ color: 0xd0cec8, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  return group;
}

/**
 * Build Baltic railway tracks (gravel ballast + twin steel rails, elevated on rail bridges).
 */
function buildRailways(railways, sampler) {
  if (!railways || railways.length === 0) return null;

  const ballastPos = [];
  const ballastNorm = [];
  const railPos = [];
  const railNorm = [];

  for (const rw of railways) {
    if (!rw.points || rw.points.length < 2) continue;
    const isBridge = Boolean(rw.bridge);
    const pts = subdividePolyline(rw.points, isBridge ? 10 : 24);
    const perp = computePolylineNormals(pts);

    const ballastYs = new Array(pts.length);
    const railYs = new Array(pts.length);
    for (let i = 0; i < pts.length; i++) {
      const groundY = sampler.getLandElevation(pts[i][0], pts[i][1]);
      const lift = isBridge ? Math.sin((i / Math.max(1, pts.length - 1)) * Math.PI) * 3.8 + 0.6 : 0;
      ballastYs[i] = groundY + 0.25 + lift;
      railYs[i] = ballastYs[i] + 0.14;
    }

    appendRibbonStrip(ballastPos, ballastNorm, pts, perp, ballastYs, 0, 4.4);
    appendRibbonStrip(railPos, railNorm, pts, perp, railYs, 0.76, 0.22);
    appendRibbonStrip(railPos, railNorm, pts, perp, railYs, -0.76, 0.22);
  }

  const group = new THREE.Group();
  group.name = 'Railways';

  if (ballastPos.length > 0) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(ballastPos, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(ballastNorm, 3));
    const mesh = new THREE.Mesh(
      geom,
      new THREE.MeshLambertMaterial({ color: 0x5d564f, side: THREE.DoubleSide }),
    );
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  if (railPos.length > 0) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(railPos, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(railNorm, 3));
    const mesh = new THREE.Mesh(
      geom,
      new THREE.MeshStandardMaterial({
        color: 0xa4adb8,
        roughness: 0.4,
        metalness: 0.6,
        side: THREE.DoubleSide,
      }),
    );
    group.add(mesh);
  }

  return group;
}

const COTTAGE_ROOF_COLORS = [0xa8553d, 0x4b5563, 0x466957, 0x7d5642, 0x8f4c3a];

function resolveArchetypeColors(b, archetype, index) {
  const wallColor = new THREE.Color(0xffffff);
  const roofColor = new THREE.Color(0xb8b5ae);

  if (b.colour) {
    try {
      wallColor.set(b.colour);
    } catch {
      // Keep neutral white so archetype texture shows cleanly
    }
  } else {
    const jitter = (hashSeed(index, b.height || 15) - 0.5) * 0.06;
    if (archetype === 'panel') {
      wallColor.setHSL(0.11 + jitter * 0.4, 0.08, 0.96 + jitter);
      roofColor.set(0x9a9d9f);
    } else if (archetype === 'brick') {
      wallColor.setHSL(0.06 + jitter * 0.3, 0.14, 0.95 + jitter);
      roofColor.set(0x918e89);
    } else if (archetype === 'modern') {
      wallColor.setHSL(0.56, 0.04, 0.98 + jitter * 0.5);
      roofColor.set(0x7c828a);
    } else if (archetype === 'cottage') {
      const tintPick = Math.floor(hashSeed(index * 2.1, 7) * 4);
      const tints = [0xffffff, 0xf7ecd8, 0xebd7c3, 0xe8ece6];
      wallColor.setHex(tints[tintPick]);
      roofColor.setHex(COTTAGE_ROOF_COLORS[Math.floor(hashSeed(index * 3.7, 13) * COTTAGE_ROOF_COLORS.length)]);
    } else if (archetype === 'retail') {
      wallColor.setHSL(0.55, 0.05, 0.97);
      roofColor.set(0x798088);
    } else if (archetype === 'industrial') {
      wallColor.setHSL(0.58, 0.04, 0.94 + jitter * 0.5);
      roofColor.set(0x888f96);
    } else if (archetype === 'garage') {
      wallColor.setHSL(0.1, 0.05, 0.95 + jitter);
      roofColor.set(0x8a8782);
    }
  }

  if (b.roof_colour) {
    try {
      roofColor.set(b.roof_colour);
    } catch {
      // Keep default roof color
    }
  }

  return { wallColor, roofColor };
}

function boxFitsInsidePolygon(cx, cz, halfW, halfD, outer, holes = []) {
  const padW = halfW + 1.2;
  const padD = halfD + 1.2;
  const testPts = [
    [cx, cz],
    [cx - padW, cz - padD],
    [cx + padW, cz - padD],
    [cx + padW, cz + padD],
    [cx - padW, cz + padD],
  ];
  for (const [tx, tz] of testPts) {
    if (!pointInRing(tx, tz, outer)) return false;
    for (const h of holes) {
      if (pointInRing(tx, tz, h)) return false;
    }
  }
  return true;
}

/**
 * Multi-archetype architectural city builder (Option 1):
 * - 7 distinct day/night textured archetypes (only 7 draw calls for 4,000+ buildings!)
 * - Automatic pitched/hipped roofs on private houses & cottages
 * - Cylindrical steel tanks for storage_tank buildings
 * - InstancedMesh rooftop elevator penthouses & vent shafts on apartment blocks
 */
function buildBuildingsGroup(buildings, sampler) {
  const archetypeSuite = createArchetypeMaterials();
  const buckets = {};
  for (const key of Object.keys(archetypeSuite.materials)) {
    buckets[key] = { pos: [], norm: [], uv: [], col: [] };
  }

  const roofPos = [];
  const roofNorm = [];
  const roofCol = [];
  const edgePos = [];

  const rooftopBoxes = [];
  const storageTanks = [];

  const pushTri = (posArr, normArr, colArr, a, b, c, n, col) => {
    posArr.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    normArr.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    colArr.push(col.r, col.g, col.b, col.r, col.g, col.b, col.r, col.g, col.b);
  };

  for (let idx = 0; idx < buildings.length; idx++) {
    const b = buildings[idx];
    if (!b.points || b.points.length < 3) continue;

    // Handle industrial storage tanks as true cylindrical tanks!
    if (b.type === 'storage_tank') {
      let cx = 0;
      let cz = 0;
      for (const p of b.points) {
        cx += p[0];
        cz += p[1];
      }
      cx /= b.points.length;
      cz /= b.points.length;
      let avgR = 0;
      for (const p of b.points) avgR += Math.hypot(p[0] - cx, p[1] - cz);
      avgR /= b.points.length;
      storageTanks.push({
        x: cx,
        z: cz,
        y: sampler.getLandElevation(cx, cz),
        radius: Math.max(2.5, Math.min(avgR, 24)),
        height: Math.max(6, Math.min(b.height || 12, 22)),
      });
      continue;
    }

    const archetype = classifyBuildingArchetype(b, idx);
    const bucket = buckets[archetype];
    const outer = signedAreaXZ(b.points) >= 0 ? b.points : [...b.points].reverse();
    const holes = (b.holes || [])
      .filter((h) => h && h.length >= 3)
      .map((h) => (signedAreaXZ(h) <= 0 ? h : [...h].reverse()));

    let cx = 0;
    let cz = 0;
    let minElev = Infinity;
    for (let i = 0; i < outer.length; i++) {
      cx += outer[i][0];
      cz += outer[i][1];
      const e = sampler.getLandElevation(outer[i][0], outer[i][1]);
      if (e < minElev) minElev = e;
    }
    cx /= outer.length;
    cz /= outer.length;

    const baseY = sampler.getLandElevation(cx, cz);
    const foundationY = Math.min(baseY, minElev) - 3.5;
    const height = Math.max(2.6, Number(b.height) || 3.2);
    const topY = baseY + height;
    const { wallColor, roofColor } = resolveArchetypeColors(b, archetype, idx);

    const tileW = archetype === 'cottage' ? 9.0 : archetype === 'garage' ? 9.0 : 12.0;
    const tileH = archetype === 'cottage' ? 6.5 : archetype === 'garage' ? 3.5 : 12.0;

    // Build side walls into the archetype's merged buffer
    const allRings = [outer, ...holes];
    for (const ring of allRings) {
      let uDist = 0;
      const n = ring.length;
      for (let i = 0; i < n; i++) {
        const a = ring[i];
        const c = ring[(i + 1) % n];
        const dx = c[0] - a[0];
        const dz = c[1] - a[1];
        const segLen = Math.hypot(dx, dz);
        if (segLen < 0.15) continue;

        const nx = dz / segLen;
        const nz = -dx / segLen;

        const u0 = uDist / tileW;
        const u1 = (uDist + segLen) / tileW;
        const v0 = (foundationY - baseY) / tileH;
        const v1 = height / tileH;
        uDist += segLen;

        bucket.pos.push(a[0], foundationY, a[1], c[0], topY, c[1], c[0], foundationY, c[1]);
        bucket.norm.push(nx, 0, nz, nx, 0, nz, nx, 0, nz);
        bucket.uv.push(u0, v0, u1, v1, u1, v0);
        bucket.col.push(
          wallColor.r, wallColor.g, wallColor.b,
          wallColor.r, wallColor.g, wallColor.b,
          wallColor.r, wallColor.g, wallColor.b,
        );

        bucket.pos.push(a[0], foundationY, a[1], a[0], topY, a[1], c[0], topY, c[1]);
        bucket.norm.push(nx, 0, nz, nx, 0, nz, nx, 0, nz);
        bucket.uv.push(u0, v0, u0, v1, u1, v1);
        bucket.col.push(
          wallColor.r, wallColor.g, wallColor.b,
          wallColor.r, wallColor.g, wallColor.b,
          wallColor.r, wallColor.g, wallColor.b,
        );

        edgePos.push(a[0], topY, a[1], c[0], topY, c[1]);
        edgePos.push(a[0], baseY, a[1], a[0], topY, a[1]);
      }
    }

    // Pitched/hipped roofs on private houses/cottages + OSM roof_shape tags
    const rShape = b.roof_shape || '';
    const isPitched =
      holes.length === 0 &&
      outer.length <= 12 &&
      (rShape === 'pyramidal' ||
        rShape === 'hipped' ||
        rShape === 'gabled' ||
        rShape === 'cone' ||
        rShape === 'quadruple_saltbox' ||
        (archetype === 'cottage' && rShape !== 'flat'));

    if (isPitched) {
      const roofH =
        b.roof_height ||
        (archetype === 'cottage'
          ? 2.2 + hashSeed(idx, 5) * 1.6
          : Math.min(5.2, height * 0.3 + 1.8));
      const apex = [cx, topY + roofH, cz];
      for (let i = 0; i < outer.length; i++) {
        const pA = [outer[i][0], topY, outer[i][1]];
        const pB = [outer[(i + 1) % outer.length][0], topY, outer[(i + 1) % outer.length][1]];
        const ux = pB[0] - pA[0];
        const uy = pB[1] - pA[1];
        const uz = pB[2] - pA[2];
        const vx = apex[0] - pA[0];
        const vy = apex[1] - pA[1];
        const vz = apex[2] - pA[2];
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len;
        ny /= len;
        nz /= len;
        if (ny < 0) {
          pushTri(roofPos, roofNorm, roofCol, pA, apex, pB, [-nx, -ny, -nz], roofColor);
        } else {
          pushTri(roofPos, roofNorm, roofCol, pA, pB, apex, [nx, ny, nz], roofColor);
        }
      }
    } else {
      // Triangulate flat roof
      try {
        const contourVec = outer.map((p) => new THREE.Vector2(p[0], -p[1]));
        const holeVecs = holes.map((h) => h.map((p) => new THREE.Vector2(p[0], -p[1])));
        const faces = THREE.ShapeUtils.triangulateShape(contourVec, holeVecs);
        const allPts = [outer, ...holes].flat();
        for (let f = 0; f < faces.length; f++) {
          const [ia, ib, ic] = faces[f];
          const pa = allPts[ia];
          const pb = allPts[ib];
          const pc = allPts[ic];
          if (!pa || !pb || !pc) continue;
          const crossY = (pb[1] - pa[1]) * (pc[0] - pa[0]) - (pb[0] - pa[0]) * (pc[1] - pa[1]);
          const vA = [pa[0], topY, pa[1]];
          const vB = [pb[0], topY, pb[1]];
          const vC = [pc[0], topY, pc[1]];
          if (crossY >= 0) pushTri(roofPos, roofNorm, roofCol, vA, vB, vC, [0, 1, 0], roofColor);
          else pushTri(roofPos, roofNorm, roofCol, vA, vC, vB, [0, 1, 0], roofColor);
        }
      } catch {
        // Skip degenerate roof
      }

      // Queue rooftop elevator penthouse ONLY if all 4 corners fit strictly inside the roof polygon (never over courtyards!)
      if (height >= 14 && (archetype === 'panel' || archetype === 'brick' || archetype === 'modern')) {
        if (boxFitsInsidePolygon(cx, cz, 2.4, 1.9, outer, holes)) {
          rooftopBoxes.push({ x: cx, y: topY, z: cz, sx: 4.8, sy: 2.2, sz: 3.8, rot: 0 });
        } else {
          // For L-shaped / U-shaped / bent buildings: step inward 5.5m from long walls and verify strict containment
          let placed = 0;
          for (let ei = 0; ei < outer.length && placed < 3; ei++) {
            const ea = outer[ei];
            const eb = outer[(ei + 1) % outer.length];
            const edx = eb[0] - ea[0];
            const edz = eb[1] - ea[1];
            const elen = Math.hypot(edx, edz);
            if (elen < 18) continue;
            const inX = -edz / elen;
            const inZ = edx / elen;
            const candX = (ea[0] + eb[0]) * 0.5 + inX * 5.5;
            const candZ = (ea[1] + eb[1]) * 0.5 + inZ * 5.5;
            if (boxFitsInsidePolygon(candX, candZ, 2.4, 1.9, outer, holes)) {
              rooftopBoxes.push({
                x: candX,
                y: topY,
                z: candZ,
                sx: 4.6,
                sy: 2.2,
                sz: 3.4,
                rot: -Math.atan2(edz, edx),
              });
              placed += 1;
            }
          }
        }
      }
    }
  }

  const group = new THREE.Group();
  group.name = 'Buildings';

  // Emit 1 merged mesh per architectural archetype (7 draw calls total!)
  for (const [key, bucket] of Object.entries(buckets)) {
    if (bucket.pos.length === 0) continue;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(bucket.pos, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(bucket.norm, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(bucket.uv, 2));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(bucket.col, 3));
    const mesh = new THREE.Mesh(geom, archetypeSuite.materials[key]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Merged roofs mesh (1 draw call)
  let roofMat = null;
  if (roofPos.length > 0) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(roofPos, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(roofNorm, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(roofCol, 3));
    roofMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const mesh = new THREE.Mesh(geom, roofMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Instanced rooftop elevator penthouses & vent shafts (1 draw call!)
  if (rooftopBoxes.length > 0) {
    const boxGeom = new THREE.BoxGeometry(1, 1, 1);
    boxGeom.translate(0, 0.5, 0);
    const boxMat = new THREE.MeshStandardMaterial({ color: 0xcfcac1, roughness: 0.88 });
    const inst = new THREE.InstancedMesh(boxGeom, boxMat, rooftopBoxes.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < rooftopBoxes.length; i++) {
      const rb = rooftopBoxes[i];
      dummy.position.set(rb.x, rb.y, rb.z);
      dummy.rotation.set(0, rb.rot, 0);
      dummy.scale.set(rb.sx, rb.sy, rb.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }

  // Cylindrical industrial storage tanks (24 tanks in Sosnovy Bor!)
  if (storageTanks.length > 0) {
    const tankGeom = new THREE.CylinderGeometry(1, 1, 1, 16);
    tankGeom.translate(0, 0.5, 0);
    const tankMat = new THREE.MeshStandardMaterial({ color: 0xdce0e5, roughness: 0.45, metalness: 0.35 });
    const inst = new THREE.InstancedMesh(tankGeom, tankMat, storageTanks.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < storageTanks.length; i++) {
      const tk = storageTanks[i];
      dummy.position.set(tk.x, tk.y, tk.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(tk.radius, tk.height, tk.radius);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }

  let edgeLines = null;
  if (edgePos.length > 0) {
    const edgeGeom = new THREE.BufferGeometry();
    edgeGeom.setAttribute('position', new THREE.Float32BufferAttribute(edgePos, 3));
    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x7c786f,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    edgeLines = new THREE.LineSegments(edgeGeom, edgeMat);
    edgeLines.renderOrder = 2;
    group.add(edgeLines);
  }

  return { group, archetypeSuite, roofMat, edgeLines };
}

/**
 * Build LAES-2 hyperbolic cooling towers (150-170m) with rising steam puffs + industrial chimneys.
 */
function buildCoolingTowersAndChimneys(towers, sampler) {
  if (!towers || towers.length === 0) return null;

  const group = new THREE.Group();
  group.name = 'LAESTowers';

  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0xd6d4ce,
    roughness: 0.88,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const redRingMat = new THREE.MeshStandardMaterial({ color: 0xc94a3a, roughness: 0.72 });
  const whiteRingMat = new THREE.MeshStandardMaterial({ color: 0xf5f3ee, roughness: 0.75 });
  const steamMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });

  const steamPuffs = [];

  for (const t of towers) {
    const baseY = sampler.getLandElevation(t.x, t.z) - 2.0;

    if (t.kind === 'cooling_tower') {
      const h = t.height || 150;
      const rBase = Math.min(t.radius || 60, 68);
      // Hyperbolic profile curve via LatheGeometry
      const profile = [];
      const steps = 16;
      for (let i = 0; i <= steps; i++) {
        const frac = i / steps;
        const y = frac * h;
        // Classic hyperboloid throat at ~76% height
        const d = (frac - 0.76) * 2.2;
        const r = rBase * (0.58 + 0.42 * Math.sqrt(1 + d * d) / Math.sqrt(1 + 1.67 * 1.67));
        profile.push(new THREE.Vector2(r, y));
      }

      const geom = new THREE.LatheGeometry(profile, 28);
      const mesh = new THREE.Mesh(geom, concreteMat);
      mesh.position.set(t.x, baseY, t.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);

      // Subtle animated steam puffs above cooling tower
      for (let p = 0; p < 3; p++) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(rBase * 0.42, 10, 8), steamMat);
        puff.position.set(t.x, baseY + h + p * 32, t.z);
        group.add(puff);
        steamPuffs.push({
          mesh: puff,
          originX: t.x,
          originY: baseY + h - 8,
          originZ: t.z,
          phase: p / 3,
          rBase,
        });
      }
    } else {
      // Industrial chimney with red-and-white aviation stripes near top
      const h = t.height || 95;
      const rBot = Math.min(Math.max(t.radius || 4.5, 3.0), 7.5);
      const rTop = rBot * 0.55;

      const bodyH = h * 0.72;
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(rTop + (rBot - rTop) * 0.28, rBot, bodyH, 12),
        concreteMat,
      );
      body.position.set(t.x, baseY + bodyH * 0.5, t.z);
      body.castShadow = true;
      group.add(body);

      const stripeH = (h - bodyH) / 4;
      for (let s = 0; s < 4; s++) {
        const y0 = bodyH + s * stripeH;
        const r0 = rBot - (rBot - rTop) * (y0 / h);
        const r1 = rBot - (rBot - rTop) * ((y0 + stripeH) / h);
        const band = new THREE.Mesh(
          new THREE.CylinderGeometry(r1, r0, stripeH, 12),
          s % 2 === 0 ? redRingMat : whiteRingMat,
        );
        band.position.set(t.x, baseY + y0 + stripeH * 0.5, t.z);
        band.castShadow = true;
        group.add(band);
      }
    }
  }

  return {
    group,
    update(elapsed) {
      for (let i = 0; i < steamPuffs.length; i++) {
        const sp = steamPuffs[i];
        const t = (elapsed * 0.09 + sp.phase) % 1;
        sp.mesh.position.set(
          sp.originX + t * 55,
          sp.originY + t * 95,
          sp.originZ - t * 28,
        );
        const scale = 0.75 + t * 1.45;
        sp.mesh.scale.set(scale * 1.25, scale * 0.72, scale * 1.15);
      }
    },
  };
}

/**
 * Build high-voltage power pylons (InstancedMesh) and sagging overhead wires (LineSegments).
 */
function buildPowerInfrastructure(powerLines, powerTowers, sampler) {
  if ((!powerLines || powerLines.length === 0) && (!powerTowers || powerTowers.length === 0)) {
    return null;
  }

  const group = new THREE.Group();
  group.name = 'PowerLines';

  // Lattice pylon stylized geometry (1 InstancedMesh draw call)
  if (powerTowers && powerTowers.length > 0) {
    const body = new THREE.ConeGeometry(2.8, 28, 4);
    body.translate(0, 14, 0);
    const arm1 = new THREE.BoxGeometry(11.5, 0.7, 0.7);
    arm1.translate(0, 22, 0);
    const arm2 = new THREE.BoxGeometry(8.5, 0.7, 0.7);
    arm2.translate(0, 26, 0);

    const pylonGeom = mergeGeometries(
      [normalizeGeometry(body), normalizeGeometry(arm1), normalizeGeometry(arm2)],
      false,
    );
    body.dispose();
    arm1.dispose();
    arm2.dispose();

    const pylonMat = new THREE.MeshLambertMaterial({ color: 0x7c848e });
    const pylonMesh = new THREE.InstancedMesh(pylonGeom, pylonMat, powerTowers.length);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < powerTowers.length; i++) {
      const [x, z] = powerTowers[i];
      const y = sampler.getLandElevation(x, z);
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, (i % 4) * (Math.PI * 0.25), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pylonMesh.setMatrixAt(i, dummy.matrix);
    }
    pylonMesh.instanceMatrix.needsUpdate = true;
    group.add(pylonMesh);
  }

  // Overhead power cables with subtle catenary sag
  if (powerLines && powerLines.length > 0) {
    const wirePos = [];
    for (const line of powerLines) {
      if (!line || line.length < 2) continue;
      for (let i = 0; i < line.length - 1; i++) {
        const a = line[i];
        const b = line[i + 1];
        const ya = sampler.getLandElevation(a[0], a[1]) + 23.5;
        const yb = sampler.getLandElevation(b[0], b[1]) + 23.5;
        const segs = 4;
        for (let s = 0; s < segs; s++) {
          const t0 = s / segs;
          const t1 = (s + 1) / segs;
          const sag0 = Math.sin(t0 * Math.PI) * 3.5;
          const sag1 = Math.sin(t1 * Math.PI) * 3.5;
          wirePos.push(
            a[0] + (b[0] - a[0]) * t0, ya + (yb - ya) * t0 - sag0, a[1] + (b[1] - a[1]) * t0,
            a[0] + (b[0] - a[0]) * t1, ya + (yb - ya) * t1 - sag1, a[1] + (b[1] - a[1]) * t1,
          );
        }
      }
    }
    if (wirePos.length > 0) {
      const wireGeom = new THREE.BufferGeometry();
      wireGeom.setAttribute('position', new THREE.Float32BufferAttribute(wirePos, 3));
      const wireMat = new THREE.LineBasicMaterial({
        color: 0x4b5563,
        transparent: true,
        opacity: 0.45,
      });
      group.add(new THREE.LineSegments(wireGeom, wireMat));
    }
  }

  return group;
}

/**
 * Spatial exclusion grid so pine trees never spawn inside buildings or roads.
 */
function buildExclusionGrid(buildings, roads) {
  const cellSize = 45;
  const buildingCells = new Map();
  const roadCells = new Map();

  const addToGrid = (grid, minX, maxX, minZ, maxZ, entry) => {
    const x0 = Math.floor(minX / cellSize);
    const x1 = Math.floor(maxX / cellSize);
    const z0 = Math.floor(minZ / cellSize);
    const z1 = Math.floor(maxZ / cellSize);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = `${cx},${cz}`;
        let list = grid.get(key);
        if (!list) {
          list = [];
          grid.set(key, list);
        }
        list.push(entry);
      }
    }
  };

  for (const b of buildings) {
    if (!b.points || b.points.length < 3) continue;
    const bb = computeBBox(b.points);
    const pad = 5;
    addToGrid(buildingCells, bb.minX - pad, bb.maxX + pad, bb.minZ - pad, bb.maxZ + pad, {
      minX: bb.minX - pad,
      maxX: bb.maxX + pad,
      minZ: bb.minZ - pad,
      maxZ: bb.maxZ + pad,
    });
  }

  for (const r of roads) {
    const pts = r.points;
    if (!pts || pts.length < 2) continue;
    const isGoiOpticalTrack = pts[0][0] < -4900 && pts[pts.length - 1][0] > -2450;
    const clearance = isGoiOpticalTrack ? 17.5 : (r.width || 6.0) * 0.5 + 4.5;
    const clearanceSq = clearance * clearance;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0];
      const az = pts[i][1];
      const bx = pts[i + 1][0];
      const bz = pts[i + 1][1];
      addToGrid(
        roadCells,
        Math.min(ax, bx) - clearance,
        Math.max(ax, bx) + clearance,
        Math.min(az, bz) - clearance,
        Math.max(az, bz) + clearance,
        { ax, az, bx, bz, clearanceSq },
      );
    }
  }

  return function isBlocked(x, z) {
    const key = `${Math.floor(x / cellSize)},${Math.floor(z / cellSize)}`;

    const bList = buildingCells.get(key);
    if (bList) {
      for (let i = 0; i < bList.length; i++) {
        const bb = bList[i];
        if (x >= bb.minX && x <= bb.maxX && z >= bb.minZ && z <= bb.maxZ) return true;
      }
    }

    const rList = roadCells.get(key);
    if (rList) {
      for (let i = 0; i < rList.length; i++) {
        const seg = rList[i];
        const dx = seg.bx - seg.ax;
        const dz = seg.bz - seg.az;
        const lenSq = dx * dx + dz * dz;
        const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - seg.ax) * dx + (z - seg.az) * dz) / lenSq)) : 0;
        const ddx = x - (seg.ax + t * dx);
        const ddz = z - (seg.az + t * dz);
        if (ddx * ddx + ddz * ddz <= seg.clearanceSq) return true;
      }
    }

    return false;
  };
}

/**
 * Scatter procedural pine trees on DEM terrain inside forests & parks using 2 InstancedMesh draw calls.
 */
function buildPineTrees(forests, buildings, roads, water, sampler) {
  const isBlocked = buildExclusionGrid(buildings, roads);
  const waterBoxes = water
    .filter((w) => w.points && w.points.length >= 3)
    .map((w) => ({ poly: w, bb: computeBBox(w.points) }));

  function isInWater(x, z) {
    for (let i = 0; i < waterBoxes.length; i++) {
      const wb = waterBoxes[i];
      if (x >= wb.bb.minX && x <= wb.bb.maxX && z >= wb.bb.minZ && z <= wb.bb.maxZ) {
        if (pointInPolygonWithHoles(x, z, wb.poly)) return true;
      }
    }
    return false;
  }

  const instances = [];
  const occupiedCells = new Set();
  const minCell = 15;
  const maxTrees = 9500;

  for (let pIdx = 0; pIdx < forests.length; pIdx++) {
    const poly = forests[pIdx];
    if (!poly.points || poly.points.length < 3) continue;

    const bb = computeBBox(poly.points);
    const step = poly.kind === 'park' ? 36 : 26;
    const startX = Math.floor(bb.minX / step) * step;
    const startZ = Math.floor(bb.minZ / step) * step;

    for (let gx = startX; gx <= bb.maxX; gx += step) {
      for (let gz = startZ; gz <= bb.maxZ; gz += step) {
        const r1 = hashSeed(gx * 0.13 + pIdx, gz * 0.17);
        const r2 = hashSeed(gz * 0.19, gx * 0.11 + pIdx * 3.1);
        const x = gx + (r1 - 0.5) * step * 0.82;
        const z = gz + (r2 - 0.5) * step * 0.82;

        const cellKey = `${Math.floor(x / minCell)},${Math.floor(z / minCell)}`;
        if (occupiedCells.has(cellKey)) continue;
        if (!pointInPolygonWithHoles(x, z, poly)) continue;
        if (isBlocked(x, z) || isInWater(x, z) || isInsideKotlovan(x, z, 6)) continue;

        occupiedCells.add(cellKey);
        const rScale = hashSeed(x * 0.37, z * 0.29);
        const rRot = hashSeed(z * 0.43, x * 0.23);
        const rCol = hashSeed(x * 0.51 + z * 0.19, pIdx);

        instances.push({
          x,
          z,
          scaleXZ: 0.78 + rScale * 0.62,
          scaleY: 0.8 + rScale * 0.75,
          rotY: rRot * Math.PI * 2,
          colorPick: rCol,
        });
      }
    }
  }

  if (instances.length === 0) return null;

  // Uniform deterministic shuffle so density slider thins evenly everywhere
  for (let i = instances.length - 1; i > 0; i--) {
    const j = Math.floor(hashSeed(i * 1.7, instances.length) * (i + 1));
    const tmp = instances[i];
    instances[i] = instances[j];
    instances[j] = tmp;
  }

  const count = Math.min(instances.length, maxTrees);

  const trunkGeom = new THREE.CylinderGeometry(0.28, 0.48, 3.6, 5);
  trunkGeom.translate(0, 1.8, 0);
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6f5845 });
  const trunkMesh = new THREE.InstancedMesh(trunkGeom, trunkMat, count);

  const lowerCone = new THREE.ConeGeometry(2.6, 6.2, 6);
  lowerCone.translate(0, 5.8, 0);
  const upperCone = new THREE.ConeGeometry(1.85, 5.2, 6);
  upperCone.translate(0, 9.2, 0);

  const crownGeom = mergeGeometries([normalizeGeometry(lowerCone), normalizeGeometry(upperCone)], false);
  lowerCone.dispose();
  upperCone.dispose();

  const crownMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const crownMesh = new THREE.InstancedMesh(crownGeom, crownMat, count);
  crownMesh.castShadow = true;

  const palette = [
    new THREE.Color(0x3b6445),
    new THREE.Color(0x47734d),
    new THREE.Color(0x548057),
    new THREE.Color(0x33583d),
    new THREE.Color(0x5f8a5e),
  ];

  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const t = instances[i];
    const y = sampler.getLandElevation(t.x, t.z);
    dummy.position.set(t.x, y, t.z);
    dummy.rotation.set(0, t.rotY, 0);
    dummy.scale.set(t.scaleXZ, t.scaleY, t.scaleXZ);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(i, dummy.matrix);
    crownMesh.setMatrixAt(i, dummy.matrix);
    crownMesh.setColorAt(i, palette[Math.floor(t.colorPick * palette.length) % palette.length]);
  }

  trunkMesh.instanceMatrix.needsUpdate = true;
  crownMesh.instanceMatrix.needsUpdate = true;
  if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;

  const group = new THREE.Group();
  group.name = 'PineForests';
  group.add(trunkMesh);
  group.add(crownMesh);

  return {
    group,
    trunkMesh,
    crownMesh,
    maxCount: count,
    setDensity(ratio) {
      const target = Math.max(0, Math.min(count, Math.round(count * ratio)));
      trunkMesh.count = target;
      crownMesh.count = target;
      group.visible = target > 0;
    },
  };
}

/**
 * Iconic Baltic architectural lighthouse on the Gulf of Finland pier tip.
 */
function buildCoastalLighthouse(x, z, sampler) {
  const group = new THREE.Group();
  group.name = 'CoastalLighthouse';
  const y = Math.max(SEA_LEVEL_Y, sampler.getElevation(x, z));
  group.position.set(x, y, z);

  const baseGeom = new THREE.CylinderGeometry(7.0, 8.0, 3.2, 16);
  baseGeom.translate(0, 1.4, 0);
  const baseMesh = new THREE.Mesh(
    baseGeom,
    new THREE.MeshStandardMaterial({ color: 0xcbc7be, roughness: 0.9 }),
  );
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  group.add(baseMesh);

  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf7f5f0, roughness: 0.72 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xc94a3a, roughness: 0.7 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.2 });

  const bands = [
    { y0: 3.0, y1: 8.4, rBottom: 4.1, rTop: 3.65, mat: whiteMat },
    { y0: 8.4, y1: 13.8, rBottom: 3.65, rTop: 3.2, mat: redMat },
    { y0: 13.8, y1: 19.2, rBottom: 3.2, rTop: 2.78, mat: whiteMat },
    { y0: 19.2, y1: 24.2, rBottom: 2.78, rTop: 2.4, mat: redMat },
    { y0: 24.2, y1: 27.8, rBottom: 2.4, rTop: 2.15, mat: whiteMat },
  ];

  for (const band of bands) {
    const h = band.y1 - band.y0;
    const g = new THREE.CylinderGeometry(band.rTop, band.rBottom, h, 16);
    g.translate(0, band.y0 + h * 0.5, 0);
    const m = new THREE.Mesh(g, band.mat);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  const deckGeom = new THREE.CylinderGeometry(3.2, 2.9, 0.7, 16);
  deckGeom.translate(0, 28.15, 0);
  group.add(new THREE.Mesh(deckGeom, darkMat));

  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0xfff5cc,
    emissive: 0xffc857,
    emissiveIntensity: 1.6,
    roughness: 0.2,
  });
  const lanternMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 3.2, 12), lanternMat);
  lanternMesh.position.y = 30.1;
  group.add(lanternMesh);

  const roofMesh = new THREE.Mesh(new THREE.ConeGeometry(2.35, 3.0, 12), redMat);
  roofMesh.position.y = 33.2;
  roofMesh.castShadow = true;
  group.add(roofMesh);

  const beamGroup = new THREE.Group();
  beamGroup.position.set(0, 30.1, 0);

  const beamGeom = new THREE.ConeGeometry(18, 175, 16, 1, true);
  beamGeom.translate(0, -87.5, 0);
  beamGeom.rotateZ(Math.PI / 2);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe49e,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const beam1 = new THREE.Mesh(beamGeom, beamMat);
  const beam2 = new THREE.Mesh(beamGeom, beamMat);
  beam2.rotation.y = Math.PI;
  beamGroup.add(beam1, beam2);
  group.add(beamGroup);

  const beaconLight = new THREE.PointLight(0xffd27d, 0, 260, 1.6);
  beaconLight.position.set(0, 30.5, 0);
  group.add(beaconLight);

  let beamBaseOpacity = 0.14;
  let lanternBaseEmissive = 1.6;

  return {
    group,
    setTimeOfDay(tod) {
      if (tod === 'night') {
        beamBaseOpacity = 0.38;
        lanternBaseEmissive = 3.2;
        beaconLight.intensity = 90;
      } else if (tod === 'sunset') {
        beamBaseOpacity = 0.25;
        lanternBaseEmissive = 2.4;
        beaconLight.intensity = 35;
      } else {
        beamBaseOpacity = 0.14;
        lanternBaseEmissive = 1.5;
        beaconLight.intensity = 0;
      }
      beamMat.opacity = beamBaseOpacity;
    },
    update(elapsed) {
      beamGroup.rotation.y = elapsed * 0.65;
      lanternMat.emissiveIntensity = lanternBaseEmissive + Math.sin(elapsed * 2.2) * 0.35;
    },
  };
}

/**
 * Build the complete Sosnovy Bor + LAES 3D city scene.
 */
export function buildCityScene(scene, data) {
  const cityGroup = new THREE.Group();
  cityGroup.name = 'SosnovyBorCity';

  const bounds = data.bounds || { minX: -3900, maxX: 3000, minZ: -3500, maxZ: 8200 };
  const seaPolygons = (data.water || []).filter((w) => w.is_sea);
  const sampler = new ElevationSampler(data.elevation, seaPolygons);

  // 1. DEM terrain + draped texture (forests, parks, beaches, parkings, footways)
  const terrain = buildTerrain(data, sampler, bounds);
  cityGroup.add(terrain.group);

  // 1b. High-res sculpted 3D Baltic sand dunes + riverbank shrubs/pines around City Beach & suspension bridge
  const coastalDunes = buildCoastalDunes(data, sampler);
  cityGroup.add(coastalDunes);

  // 1c. High-res sculpted 3D Park "Belye Peski" (Kotlovan) crater opposite Andersengrad
  const kotlovan = buildKotlovan(data, sampler, terrain.kotlovanCutRect);
  if (kotlovan) cityGroup.add(kotlovan.group);

  // 2. Animated water (Gulf of Finland + Kovashi River)
  const water = buildAnimatedWater(data, sampler);
  if (water) cityGroup.add(water.group);

  // 3. Roads, bridges & lane markings
  const roadsGroup = buildRoadsAndMarkings(data.roads || [], sampler);
  cityGroup.add(roadsGroup);

  // 4. Railways (Baltic line + ст. Калище)
  const railwaysGroup = buildRailways(data.railways || [], sampler);
  if (railwaysGroup) cityGroup.add(railwaysGroup);

  // 5. Detailed landmarks (Andersengrad, churches, Kalishche station & platforms, Heroev 29 & 74 district)
  const landmarks = buildDetailedLandmarks(data.buildings || [], data.platforms || [], sampler);
  cityGroup.add(landmarks.group);

  // 6. Remaining generic buildings with procedural facades/windows & roofs
  const buildings = buildBuildingsGroup(landmarks.genericBuildings, sampler);
  cityGroup.add(buildings.group);

  // 6. LAES cooling towers & chimneys
  const laes = buildCoolingTowersAndChimneys(data.towers || [], sampler);
  if (laes) cityGroup.add(laes.group);

  // 7. High-voltage power lines & pylons
  const powerGroup = buildPowerInfrastructure(data.power_lines || [], data.power_towers || [], sampler);
  if (powerGroup) cityGroup.add(powerGroup);

  // 8. Procedural pine forests (InstancedMesh)
  const pines = buildPineTrees(
    data.forests || [],
    data.buildings || [],
    data.roads || [],
    data.water || [],
    sampler,
  );
  if (pines) cityGroup.add(pines.group);

  // 9. Coastal Lighthouse on the pier
  const lighthouse = buildCoastalLighthouse(LIGHTHOUSE_POS.x, LIGHTHOUSE_POS.z, sampler);
  cityGroup.add(lighthouse.group);

  scene.add(cityGroup);

  // Prepare 3D labels (adding lighthouse + Kotlovan + extra civic landmarks & Geroev 31)
  const labels = [
    ...(data.labels || []),
    ...(landmarks.extraLabels || []),
    { text: 'Белые пески (Котлован)', x: -25, z: -38, kind: 'landmark', priority: 1 },
    { text: 'Маяк на пирсе', x: LIGHTHOUSE_POS.x, z: LIGHTHOUSE_POS.z, kind: 'landmark', priority: 1 },
  ].map((l) => ({
    ...l,
    y:
      (l.yOffset
        ? sampler.getLandElevation(l.x, l.z) + l.yOffset
        : Math.max(sampler.getBaseElevation(l.x, l.z), sampler.getLandElevation(l.x, l.z)) +
          (l.kind === 'landmark' ? 40 : l.kind === 'street' ? 18 : 28)),
  }));

  return {
    cityGroup,
    bounds,
    sampler,
    terrain,
    coastalDunes,
    kotlovan,
    water,
    archetypeSuite: buildings.archetypeSuite,
    roofMat: buildings.roofMat,
    landmarks,
    edgeLines: buildings.edgeLines,
    pines,
    laes,
    lighthouse,
    labels,
    treeCount: pines ? pines.maxCount : 0,
  };
}
