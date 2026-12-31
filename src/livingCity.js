import * as THREE from 'three';
import { SEA_LEVEL_Y } from './terrainBuilder.js';

function hash(a, b = 0) {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Measure total length and build cumulative arc-length table for a polyline.
 */
function buildPolylinePath(pts) {
  const cum = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    cum.push(total);
  }
  return { pts, cum, total };
}

function samplePolyline(path, dist) {
  const { pts, cum, total } = path;
  const d = Math.max(0, Math.min(total, dist));
  let lo = 0;
  let hi = cum.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const segLen = Math.max(1e-4, cum[hi] - cum[lo]);
  const t = (d - cum[lo]) / segLen;
  const x = pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t;
  const z = pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t;
  const dx = pts[hi][0] - pts[lo][0];
  const dz = pts[hi][1] - pts[lo][1];
  const len = Math.hypot(dx, dz) || 1;
  return { x, z, dirX: dx / len, dirZ: dz / len };
}

/**
 * Stitch railway segments into long continuous tracks so the Lastochka commuter train glides across the whole map.
 */
function stitchLongestRailway(railways) {
  const segs = (railways || [])
    .filter((r) => r.points && r.points.length >= 2)
    .map((r) => r.points.map((p) => [p[0], p[1]]));

  if (segs.length === 0) return null;

  const distSq = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
  const chains = [];

  while (segs.length > 0) {
    let chain = segs.pop();
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (distSq(chain[chain.length - 1], s[0]) < 16) {
          chain = chain.concat(s.slice(1));
          segs.splice(i, 1);
          changed = true;
          break;
        }
        if (distSq(chain[chain.length - 1], s[s.length - 1]) < 16) {
          chain = chain.concat(s.slice(0, -1).reverse());
          segs.splice(i, 1);
          changed = true;
          break;
        }
        if (distSq(s[s.length - 1], chain[0]) < 16) {
          chain = s.slice(0, -1).concat(chain);
          segs.splice(i, 1);
          changed = true;
          break;
        }
        if (distSq(s[0], chain[0]) < 16) {
          chain = s.slice(1).reverse().concat(chain);
          segs.splice(i, 1);
          changed = true;
          break;
        }
      }
    }
    chains.push(buildPolylinePath(chain));
  }

  // Prefer the longest track that passes close to Kalishche station (1109, 1325)
  chains.sort((a, b) => b.total - a.total);
  for (const ch of chains) {
    if (ch.total < 600) break;
    if (ch.pts.some((p) => Math.hypot(p[0] - 1110, p[1] - 1325) < 120)) {
      return ch;
    }
  }
  return chains[0];
}

/**
 * Build animated Road Traffic (InstancedMesh cars with white headlights & red taillights at night!).
 */
function buildRoadTraffic(roads, sampler) {
  const majorTypes = new Set(['trunk', 'primary', 'secondary', 'tertiary']);
  const candidates = [];

  for (const r of roads || []) {
    if (!majorTypes.has(r.type) || !r.points || r.points.length < 2) continue;
    const path = buildPolylinePath(r.points);
    if (path.total >= 110) {
      candidates.push({ path, width: r.width || 8.0, isBridge: Boolean(r.bridge) });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => b.path.total - a.path.total);
  const selected = candidates.slice(0, 95);

  const cars = [];
  for (let i = 0; i < selected.length; i++) {
    const road = selected[i];
    const countOnRoad = Math.min(3, Math.max(1, Math.floor(road.path.total / 260)));
    for (let k = 0; k < countOnRoad; k++) {
      const dir = (i + k) % 2 === 0 ? 1 : -1;
      cars.push({
        road,
        dir,
        dist: hash(i * 17 + k, 3) * road.path.total,
        speed: 13 + hash(i * 7 + k, 11) * 9, // ~45-80 km/h
        colorPick: hash(i * 23 + k, 19),
      });
    }
  }

  const count = Math.min(cars.length, 150);
  if (count === 0) return null;

  const carPalette = [
    new THREE.Color(0xd9463e),
    new THREE.Color(0xe5e7eb),
    new THREE.Color(0x334155),
    new THREE.Color(0x2563eb),
    new THREE.Color(0x9ca3af),
    new THREE.Color(0xd97706),
    new THREE.Color(0x1f2937),
    new THREE.Color(0x3b7a57),
  ];

  // Car body + cabin + glowing headlights + red taillights (4 tiny InstancedMesh draw calls!)
  const bodyGeom = new THREE.BoxGeometry(1.9, 0.78, 4.2);
  bodyGeom.translate(0, 0.62, 0);
  const bodyMesh = new THREE.InstancedMesh(
    bodyGeom,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.25 }),
    count,
  );
  bodyMesh.castShadow = false;

  const cabinGeom = new THREE.BoxGeometry(1.62, 0.58, 2.1);
  cabinGeom.translate(0, 1.24, -0.15);
  const cabinMesh = new THREE.InstancedMesh(
    cabinGeom,
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.25, metalness: 0.4 }),
    count,
  );

  const headGeom = new THREE.BoxGeometry(1.45, 0.22, 0.14);
  headGeom.translate(0, 0.65, 2.14);
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff5cc });
  const headMesh = new THREE.InstancedMesh(headGeom, headMat, count);

  const tailGeom = new THREE.BoxGeometry(1.45, 0.2, 0.14);
  tailGeom.translate(0, 0.66, -2.14);
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
  const tailMesh = new THREE.InstancedMesh(tailGeom, tailMat, count);

  for (let i = 0; i < count; i++) {
    bodyMesh.setColorAt(i, carPalette[Math.floor(cars[i].colorPick * carPalette.length) % carPalette.length]);
  }
  if (bodyMesh.instanceColor) bodyMesh.instanceColor.needsUpdate = true;

  const group = new THREE.Group();
  group.name = 'RoadTraffic';
  group.add(bodyMesh, cabinMesh, headMesh, tailMesh);

  const dummy = new THREE.Object3D();

  return {
    group,
    setTimeOfDay(tod) {
      const lightsBright = tod === 'night' || tod === 'sunset';
      headMesh.visible = lightsBright;
      tailMesh.visible = lightsBright;
    },
    update(dt) {
      for (let i = 0; i < count; i++) {
        const c = cars[i];
        c.dist += c.dir * c.speed * dt;
        if (c.dist > c.road.path.total) c.dist -= c.road.path.total;
        if (c.dist < 0) c.dist += c.road.path.total;

        const s = samplePolyline(c.road.path, c.dist);
        const dirX = s.dirX * c.dir;
        const dirZ = s.dirZ * c.dir;
        // Right-hand driving lane offset
        const rightX = -dirZ;
        const rightZ = dirX;
        const laneOff = Math.min(c.road.width * 0.25, 2.2);

        const wx = s.x + rightX * laneOff;
        const wz = s.z + rightZ * laneOff;
        const wy = sampler.getLandElevation(wx, wz) + 0.45;

        dummy.position.set(wx, wy, wz);
        dummy.rotation.set(0, Math.atan2(dirX, dirZ), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();

        bodyMesh.setMatrixAt(i, dummy.matrix);
        cabinMesh.setMatrixAt(i, dummy.matrix);
        if (headMesh.visible) {
          headMesh.setMatrixAt(i, dummy.matrix);
          tailMesh.setMatrixAt(i, dummy.matrix);
        }
      }
      bodyMesh.instanceMatrix.needsUpdate = true;
      cabinMesh.instanceMatrix.needsUpdate = true;
      if (headMesh.visible) {
        headMesh.instanceMatrix.needsUpdate = true;
        tailMesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}

/**
 * Build a sleek 5-car RZD "Ласточка" commuter train gliding smoothly along the Baltic railway past ст. Калище!
 */
function buildLastochkaTrain(railways, sampler) {
  const track = stitchLongestRailway(railways);
  if (!track || track.total < 200) return null;

  const group = new THREE.Group();
  group.name = 'LastochkaTrain';

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xeef1f4, roughness: 0.38, metalness: 0.25 });
  const redStripeMat = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.45 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.65 });
  const winMat = new THREE.MeshStandardMaterial({
    color: 0x263442,
    emissive: new THREE.Color(0xffdb8a),
    emissiveIntensity: 0.0,
    roughness: 0.2,
    metalness: 0.4,
  });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff8db });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2d20 });

  const carLen = 21.0;
  const carGap = 22.0;
  const numCars = 5;
  const cars = [];

  for (let i = 0; i < numCars; i++) {
    const car = new THREE.Group();
    const isEnd = i === 0 || i === numCars - 1;

    const hull = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.2, carLen), bodyMat);
    hull.position.y = 2.2;
    hull.castShadow = true;
    car.add(hull);

    // Signature RZD red lower stripe
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.26, 0.72, carLen + 0.05), redStripeMat);
    stripe.position.y = 1.15;
    car.add(stripe);

    // Continuous dark passenger window ribbon
    const winBand = new THREE.Mesh(new THREE.BoxGeometry(3.26, 1.05, carLen - 1.6), winMat);
    winBand.position.y = 2.45;
    car.add(winBand);

    // Rounded roof fairing
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.45, carLen - 0.6), roofMat);
    roof.position.y = 3.95;
    car.add(roof);

    if (isEnd) {
      const zSign = i === 0 ? 1 : -1;
      const nose = new THREE.Mesh(new THREE.BoxGeometry(3.0, 2.7, 2.2), redStripeMat);
      nose.position.set(0, 1.95, zSign * (carLen * 0.5 + 0.8));
      car.add(nose);

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.15, 0.3), winMat);
      windshield.position.set(0, 2.65, zSign * (carLen * 0.5 + 1.85));
      car.add(windshield);

      const lamp = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 0.32, 0.18),
        i === 0 ? headMat : tailMat,
      );
      lamp.position.set(0, 1.25, zSign * (carLen * 0.5 + 1.95));
      car.add(lamp);
    }

    group.add(car);
    cars.push(car);
  }

  // Find exact arc-length position on track directly alongside Kalishche station platform (1131, 1335)
  let kalishcheDist = track.total * 0.5;
  let bestStationDist = Infinity;
  for (let i = 0; i < track.pts.length; i++) {
    const dToSt = Math.hypot(track.pts[i][0] - 1131, track.pts[i][1] - 1335);
    if (dToSt < bestStationDist) {
      bestStationDist = dToSt;
      kalishcheDist = track.cum[i];
    }
  }

  let dir = 1;
  const speed = 22.0; // ~80 km/h smooth commuter speed
  const minD = carGap * numCars + 15;
  const maxD = track.total - minD;
  let trainDist = THREE.MathUtils.clamp(kalishcheDist - 60, minD, maxD);

  function syncCars() {
    for (let i = 0; i < numCars; i++) {
      const d = trainDist - dir * i * carGap;
      const s = samplePolyline(track, d);
      const wy = sampler.getLandElevation(s.x, s.z) + 0.42;
      cars[i].position.set(s.x, wy, s.z);
      cars[i].rotation.y = Math.atan2(s.dirX * dir, s.dirZ * dir);
    }
  }
  syncCars();

  return {
    group,
    setTimeOfDay(tod) {
      winMat.emissiveIntensity = tod === 'night' ? 1.65 : tod === 'sunset' ? 0.75 : 0.0;
    },
    /** Position the Lastochka so its nose glides right past Kalishche platform after `leadSeconds`. */
    cueAtKalishche(leadSeconds = 2.5) {
      const offset = speed * leadSeconds;
      if (kalishcheDist - offset >= minD && kalishcheDist + 140 <= maxD) {
        dir = 1;
        trainDist = kalishcheDist - offset;
      } else {
        dir = -1;
        trainDist = THREE.MathUtils.clamp(kalishcheDist + offset, minD, maxD);
      }
      syncCars();
    },
    update(dt) {
      trainDist += dir * speed * dt;
      if (trainDist > maxD) {
        trainDist = maxD;
        dir = -1;
      } else if (trainDist < minD) {
        trainDist = minD;
        dir = 1;
      }
      syncCars();
    },
  };
}

/**
 * Build graceful white sailboats in Koporye Bay & circling seagulls over the bay & Kovashi River!
 */
function buildBayBoatsAndGulls() {
  const group = new THREE.Group();
  group.name = 'BayLife';

  // 1. White sailboats gliding on the Gulf of Finland near the Lighthouse & City Beach
  const hullMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0x1e5f99, roughness: 0.5 });
  const sailMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.75,
    side: THREE.DoubleSide,
  });
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.5 });

  const boatConfigs = [
    { cx: -2150, cz: -450, rx: 140, rz: 190, speed: 0.06, phase: 0.2, scale: 1.15 },
    { cx: -1750, cz: 420, rx: 120, rz: 160, speed: -0.05, phase: 1.7, scale: 1.0 },
    { cx: -1480, cz: 920, rx: 110, rz: 170, speed: 0.055, phase: 3.1, scale: 0.95 },
    { cx: -2350, cz: 150, rx: 180, rz: 240, speed: 0.045, phase: 4.5, scale: 1.25 },
    { cx: -1950, cz: -1050, rx: 150, rz: 150, speed: -0.05, phase: 2.3, scale: 1.05 },
  ];

  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0);
  sailShape.lineTo(0, 12.5);
  sailShape.lineTo(-5.8, 0.4);
  sailShape.closePath();
  const sailGeom = new THREE.ShapeGeometry(sailShape);

  const boats = [];
  for (const cfg of boatConfigs) {
    const b = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.3, 11.0), hullMat);
    hull.position.y = 0.4;
    hull.castShadow = true;
    b.add(hull);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.35, 11.1), stripeMat);
    trim.position.y = 0.75;
    b.add(trim);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 14.5, 6), mastMat);
    mast.position.set(0, 8.2, 0.6);
    b.add(mast);

    const mainSail = new THREE.Mesh(sailGeom, sailMat);
    mainSail.position.set(0, 2.2, 0.5);
    mainSail.rotation.y = Math.PI / 2;
    mainSail.castShadow = true;
    b.add(mainSail);

    b.scale.setScalar(cfg.scale);
    group.add(b);
    boats.push({ mesh: b, cfg });
  }

  // 2. Circling seagulls over Kovashi suspension bridge, beach dunes & Lighthouse!
  const gullCenters = [
    { x: -860, z: 930, alt: 24, r: 55 },   // Kovashi suspension bridge & beach!
    { x: -1020, z: 980, alt: 32, r: 75 },  // City Beach dunes
    { x: -1900, z: -210, alt: 46, r: 90 }, // Lighthouse pier
  ];
  const gullWingGeom = new THREE.BufferGeometry();
  gullWingGeom.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        0, 0, 0.4,  -1.4, 0.25, -0.25,  0, 0, -0.35,
        0, 0, 0.4,   0, 0, -0.35,       1.4, 0.25, -0.25,
      ],
      3,
    ),
  );
  gullWingGeom.computeVertexNormals();
  const gullMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, side: THREE.DoubleSide });

  const gulls = [];
  const totalGulls = 30;
  const gullMesh = new THREE.InstancedMesh(gullWingGeom, gullMat, totalGulls);
  for (let i = 0; i < totalGulls; i++) {
    const c = gullCenters[i % gullCenters.length];
    gulls.push({
      cx: c.x + (hash(i, 1) - 0.5) * 40,
      cz: c.z + (hash(i, 2) - 0.5) * 40,
      alt: c.alt + (hash(i, 3) - 0.5) * 16,
      r: c.r * (0.55 + hash(i, 4) * 0.75),
      speed: (0.28 + hash(i, 5) * 0.28) * (i % 2 === 0 ? 1 : -1),
      phase: hash(i, 6) * Math.PI * 2,
      flapSpeed: 5.5 + hash(i, 7) * 2.5,
    });
  }
  group.add(gullMesh);

  const dummy = new THREE.Object3D();

  return {
    group,
    update(elapsed) {
      // Animate sailboats gliding along smooth oval courses
      for (const { mesh, cfg } of boats) {
        const ang = elapsed * cfg.speed + cfg.phase;
        const x = cfg.cx + Math.cos(ang) * cfg.rx;
        const z = cfg.cz + Math.sin(ang) * cfg.rz;
        const dx = -Math.sin(ang) * cfg.rx * cfg.speed;
        const dz = Math.cos(ang) * cfg.rz * cfg.speed;
        mesh.position.set(x, SEA_LEVEL_Y + Math.sin(elapsed * 1.4 + cfg.phase) * 0.14, z);
        mesh.rotation.y = Math.atan2(dx, dz);
        mesh.rotation.z = Math.sin(elapsed * 1.1 + cfg.phase) * 0.05;
      }

      // Animate circling gulls
      for (let i = 0; i < totalGulls; i++) {
        const g = gulls[i];
        const ang = elapsed * g.speed + g.phase;
        const x = g.cx + Math.cos(ang) * g.r;
        const z = g.cz + Math.sin(ang) * g.r;
        const y = g.alt + Math.sin(elapsed * 1.2 + g.phase) * 2.5;
        const dx = -Math.sin(ang) * g.speed;
        const dz = Math.cos(ang) * g.speed;
        const flap = 0.65 + Math.sin(elapsed * g.flapSpeed + g.phase) * 0.45;
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, Math.atan2(dx, dz), Math.sin(ang) * 0.15);
        dummy.scale.set(1, flap, 1);
        dummy.updateMatrix();
        gullMesh.setMatrixAt(i, dummy.matrix);
      }
      gullMesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/**
 * Build animated 3D City Traffic Lights (светофоры) from real OpenStreetMap highway=traffic_signals nodes!
 * Places cantilever poles cleanly on road shoulders and cycles Red / Red+Yellow / Green / Blinking Green / Yellow.
 */
function buildTrafficSignals(signalCoords, roads, sampler) {
  if (!signalCoords || signalCoords.length === 0) return null;

  const roadClasses = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified']);
  const roadSegs = [];
  for (const r of roads || []) {
    if (!roadClasses.has(r.type) || !r.points || r.points.length < 2) continue;
    const w = r.width || 7.0;
    for (let i = 0; i < r.points.length - 1; i++) {
      const a = r.points[i];
      const b = r.points[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 4) continue;
      roadSegs.push({ ax: a[0], az: a[1], dx, dz, lenSq, len: Math.sqrt(lenSq), w });
    }
  }

  const placements = [];
  for (let idx = 0; idx < signalCoords.length; idx++) {
    const [sx, sz] = signalCoords[idx];
    let best = null;
    let bestDistSq = 36 * 36;

    for (let j = 0; j < roadSegs.length; j++) {
      const seg = roadSegs[j];
      // Quick bbox reject
      if (Math.abs(sx - seg.ax) > seg.len + 38 && Math.abs(sz - seg.az) > seg.len + 38) continue;
      const t = Math.max(0, Math.min(1, ((sx - seg.ax) * seg.dx + (sz - seg.az) * seg.dz) / seg.lenSq));
      const px = seg.ax + seg.dx * t;
      const pz = seg.az + seg.dz * t;
      const dSq = (sx - px) ** 2 + (sz - pz) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = { seg, px, pz };
      }
    }

    let poleX = sx;
    let poleZ = sz;
    let yaw = (idx % 4) * (Math.PI * 0.5);
    let phaseGroup = idx % 2;

    if (best) {
      const tx = best.seg.dx / best.seg.len;
      const tz = best.seg.dz / best.seg.len;
      // Right-hand shoulder normal (-tz, tx)
      const sideSign = idx % 2 === 0 ? 1 : -1;
      const nx = -tz * sideSign;
      const nz = tx * sideSign;
      const shoulderOffset = best.seg.w * 0.5 + 1.25;
      poleX = best.px + nx * shoulderOffset;
      poleZ = best.pz + nz * shoulderOffset;
      // Local +X points out over the road carriageway (-nx, -nz); local +Z faces oncoming lane!
      yaw = Math.atan2(-tz * sideSign, -tx * sideSign);
      // Orthogonal road angles naturally get opposite intersection phases!
      phaseGroup = Math.abs(tx) > Math.abs(tz) ? 0 : 1;
    }

    const poleY = sampler.getLandElevation(poleX, poleZ);
    // Cluster nearby signals at the same intersection onto synchronized cross-phases
    const clusterPhase = (Math.round(poleX / 90) * 7 + Math.round(poleZ / 90) * 13) & 3;
    placements.push({
      x: poleX,
      y: poleY,
      z: poleZ,
      yaw,
      timeOffset: phaseGroup * 8.0 + clusterPhase * 1.1,
    });
  }

  const count = placements.length;
  if (count === 0) return null;

  const group = new THREE.Group();
  group.name = 'TrafficSignals';

  const metalMat = new THREE.MeshStandardMaterial({ color: 0x383f47, roughness: 0.55, metalness: 0.5 });
  const housingMat = new THREE.MeshStandardMaterial({ color: 0x1b1f24, roughness: 0.7 });

  // 1. Vertical pole (5.6m tall, at local x=0, z=0) + horizontal cantilever mast arm (reaching +2.3m along +X)
  const poleGeom = new THREE.CylinderGeometry(0.085, 0.115, 5.6, 7);
  poleGeom.translate(0, 2.8, 0);
  const poleMesh = new THREE.InstancedMesh(poleGeom, metalMat, count);

  const armGeom = new THREE.BoxGeometry(2.45, 0.11, 0.11);
  armGeom.translate(1.18, 5.42, 0);
  const armMesh = new THREE.InstancedMesh(armGeom, metalMat, count);

  // 2. Overhead 3-aspect signal housing box (at x=2.05, y=5.12) + lower roadside repeater housing (at x=0.14, y=3.35)
  const headBoxGeom = new THREE.BoxGeometry(0.46, 1.18, 0.28);
  headBoxGeom.translate(2.05, 5.12, 0);
  const headBoxMesh = new THREE.InstancedMesh(headBoxGeom, housingMat, count);

  const lowBoxGeom = new THREE.BoxGeometry(0.32, 0.84, 0.22);
  lowBoxGeom.translate(0.14, 3.35, 0);
  const lowBoxMesh = new THREE.InstancedMesh(lowBoxGeom, housingMat, count);

  // 3. Glowing Red / Yellow / Green double-sided signal lamps (visible from both directions along the street!)
  const makeAspectMesh = (hexColor, yHigh) => {
    // Slightly thicker than housing Z (0.35 > 0.28) so glowing lenses shine cleanly on both front & back faces
    const lampGeom = new THREE.BoxGeometry(0.28, 0.28, 0.36);
    lampGeom.translate(2.05, yHigh, 0);
    const mat = new THREE.MeshBasicMaterial({ color: hexColor });
    return new THREE.InstancedMesh(lampGeom, mat, count);
  };

  const redMesh = makeAspectMesh(0xff2a1f, 5.48);
  const yellowMesh = makeAspectMesh(0xffbe14, 5.12);
  const greenMesh = makeAspectMesh(0x16f058, 4.76);

  const dummy = new THREE.Object3D();
  const offDummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const p = placements[i];
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleMesh.setMatrixAt(i, dummy.matrix);
    armMesh.setMatrixAt(i, dummy.matrix);
    headBoxMesh.setMatrixAt(i, dummy.matrix);
    lowBoxMesh.setMatrixAt(i, dummy.matrix);
  }
  poleMesh.instanceMatrix.needsUpdate = true;
  armMesh.instanceMatrix.needsUpdate = true;
  headBoxMesh.instanceMatrix.needsUpdate = true;
  lowBoxMesh.instanceMatrix.needsUpdate = true;

  group.add(poleMesh, armMesh, headBoxMesh, lowBoxMesh, redMesh, yellowMesh, greenMesh);

  let nightBoost = 1.0;

  return {
    group,
    setTimeOfDay(tod) {
      nightBoost = tod === 'night' ? 1.28 : tod === 'sunset' ? 1.15 : 1.0;
    },
    update(elapsed) {
      const cycle = 16.0;
      for (let i = 0; i < count; i++) {
        const p = placements[i];
        const t = (elapsed + p.timeOffset) % cycle;

        // Authentic Russian traffic signal cycle:
        // 0..6.8s: Green | 6.8..8.8s: Blinking Green | 8.8..10.3s: Yellow | 10.3..14.9s: Red | 14.9..16.0s: Red+Yellow
        let rOn = false;
        let yOn = false;
        let gOn = false;

        if (t < 6.8) {
          gOn = true;
        } else if (t < 8.8) {
          gOn = Math.floor((t - 6.8) * 4.0) % 2 === 0;
        } else if (t < 10.3) {
          yOn = true;
        } else if (t < 14.9) {
          rOn = true;
        } else {
          rOn = true;
          yOn = true;
        }

        const setLamp = (mesh, isOn) => {
          if (isOn) {
            dummy.position.set(p.x, p.y, p.z);
            dummy.rotation.set(0, p.yaw, 0);
            dummy.scale.set(nightBoost, nightBoost, nightBoost);
            dummy.updateMatrix();
            mesh.setMatrixAt(i, dummy.matrix);
          } else {
            offDummy.position.set(p.x, p.y - 10, p.z);
            offDummy.scale.set(0.0001, 0.0001, 0.0001);
            offDummy.updateMatrix();
            mesh.setMatrixAt(i, offDummy.matrix);
          }
        };

        setLamp(redMesh, rOn);
        setLamp(yellowMesh, yOn);
        setLamp(greenMesh, gOn);
      }
      redMesh.instanceMatrix.needsUpdate = true;
      yellowMesh.instanceMatrix.needsUpdate = true;
      greenMesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/**
 * Create the complete Living City system (Traffic + Traffic Signals + Lastochka train + Sailboats + Seagulls).
 */
export function buildLivingCity(scene, data, sampler) {
  const group = new THREE.Group();
  group.name = 'LivingCity';

  const traffic = buildRoadTraffic(data.roads, sampler);
  if (traffic) group.add(traffic.group);

  const signals = buildTrafficSignals(data.traffic_signals, data.roads, sampler);
  if (signals) group.add(signals.group);

  const train = buildLastochkaTrain(data.railways, sampler);
  if (train) group.add(train.group);

  const bayLife = buildBayBoatsAndGulls();
  if (bayLife) group.add(bayLife.group);

  scene.add(group);

  return {
    group,
    cueTrainAtKalishche(leadSeconds) {
      if (train && train.cueAtKalishche) train.cueAtKalishche(leadSeconds);
    },
    setTimeOfDay(tod) {
      if (traffic) traffic.setTimeOfDay(tod);
      if (signals) signals.setTimeOfDay(tod);
      if (train) train.setTimeOfDay(tod);
    },
    update(dt, elapsed) {
      if (traffic) traffic.update(dt);
      if (signals) signals.update(elapsed);
      if (train) train.update(dt);
      if (bayLife) bayLife.update(elapsed);
    },
  };
}
