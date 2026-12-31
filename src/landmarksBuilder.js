import * as THREE from 'three';

function hashSeed(a, b = 0) {
  const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function signedAreaXZ(pts) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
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

function boxFitsStrictlyInRing(cx, cz, pad, ring) {
  return (
    pointInRing(cx, cz, ring) &&
    pointInRing(cx - pad, cz - pad, ring) &&
    pointInRing(cx + pad, cz - pad, ring) &&
    pointInRing(cx + pad, cz + pad, ring) &&
    pointInRing(cx - pad, cz + pad, ring)
  );
}

function centroidAndRadius(pts) {
  let cx = 0;
  let cz = 0;
  for (const p of pts) {
    cx += p[0];
    cz += p[1];
  }
  cx /= pts.length;
  cz /= pts.length;
  let maxR = 0;
  for (const p of pts) {
    const d = Math.hypot(p[0] - cx, p[1] - cz);
    if (d > maxR) maxR = d;
  }
  return { cx, cz, radius: maxR };
}

function createOnionDome(radius, height, goldMat) {
  const group = new THREE.Group();
  const pts = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(radius * 0.85, height * 0.12),
    new THREE.Vector2(radius * 1.06, height * 0.35),
    new THREE.Vector2(radius * 0.92, height * 0.57),
    new THREE.Vector2(radius * 0.44, height * 0.78),
    new THREE.Vector2(radius * 0.12, height * 0.94),
    new THREE.Vector2(0.01, height),
  ];
  const dome = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), goldMat);
  dome.castShadow = true;
  group.add(dome);

  const crossH = Math.max(1.8, radius * 0.95);
  const vBar = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, crossH, 6), goldMat);
  vBar.position.y = height + crossH * 0.48;
  group.add(vBar);

  const hBar = new THREE.Mesh(new THREE.BoxGeometry(crossH * 0.55, 0.14, 0.14), goldMat);
  hBar.position.y = height + crossH * 0.62;
  group.add(hBar);

  const topBar = new THREE.Mesh(new THREE.BoxGeometry(crossH * 0.28, 0.11, 0.11), goldMat);
  topBar.position.y = height + crossH * 0.82;
  group.add(topBar);

  return group;
}

function createCustomBuildingMesh(
  points,
  baseY,
  foundationY,
  height,
  wallMat,
  roofMat,
  { tileW = 12, tileH = 12, pitched = false, roofHeight = 3.5 } = {},
) {
  const outer = signedAreaXZ(points) >= 0 ? points : [...points].reverse();
  const topY = baseY + height;
  const { cx, cz } = centroidAndRadius(outer);

  const wallPos = [];
  const wallNorm = [];
  const wallUv = [];
  let uDist = 0;

  for (let i = 0; i < outer.length; i++) {
    const a = outer[i];
    const c = outer[(i + 1) % outer.length];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.15) continue;

    const nx = dz / len;
    const nz = -dx / len;
    const u0 = uDist / tileW;
    const u1 = (uDist + len) / tileW;
    const v0 = (foundationY - baseY) / tileH;
    const v1 = height / tileH;
    uDist += len;

    wallPos.push(
      a[0], foundationY, a[1], c[0], topY, c[1], c[0], foundationY, c[1],
      a[0], foundationY, a[1], a[0], topY, a[1], c[0], topY, c[1],
    );
    for (let k = 0; k < 6; k++) wallNorm.push(nx, 0, nz);
    // Exterior viewer sees c on the left and a on the right -> map u0 to c and u1 to a so text reads left-to-right!
    wallUv.push(u1, v0, u0, v1, u0, v0, u1, v0, u1, v1, u0, v1);
  }

  const group = new THREE.Group();
  const wGeom = new THREE.BufferGeometry();
  wGeom.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
  wGeom.setAttribute('normal', new THREE.Float32BufferAttribute(wallNorm, 3));
  wGeom.setAttribute('uv', new THREE.Float32BufferAttribute(wallUv, 2));
  const wMesh = new THREE.Mesh(wGeom, wallMat);
  wMesh.castShadow = true;
  wMesh.receiveShadow = true;
  group.add(wMesh);

  const roofPos = [];
  const roofNorm = [];
  const roofUv = [];

  if (pitched) {
    const apex = [cx, topY + roofHeight, cz];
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
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
      if (ny < 0) {
        roofPos.push(...pA, ...apex, ...pB);
        for (let k = 0; k < 3; k++) roofNorm.push(-nx, -ny, -nz);
      } else {
        roofPos.push(...pA, ...pB, ...apex);
        for (let k = 0; k < 3; k++) roofNorm.push(nx, ny, nz);
      }
      roofUv.push(0, 0, 1, 0, 0.5, 1);
    }
  } else {
    const contourVec = outer.map((p) => new THREE.Vector2(p[0], -p[1]));
    const faces = THREE.ShapeUtils.triangulateShape(contourVec, []);
    for (const [ia, ib, ic] of faces) {
      const pa = outer[ia];
      const pb = outer[ib];
      const pc = outer[ic];
      const crossY = (pb[1] - pa[1]) * (pc[0] - pa[0]) - (pb[0] - pa[0]) * (pc[1] - pa[1]);
      const vA = [pa[0], topY, pa[1]];
      const vB = [pb[0], topY, pb[1]];
      const vC = [pc[0], topY, pc[1]];
      if (crossY >= 0) roofPos.push(...vA, ...vB, ...vC);
      else roofPos.push(...vA, ...vC, ...vB);
      for (let k = 0; k < 3; k++) roofNorm.push(0, 1, 0);
      roofUv.push(pa[0] / 10, pa[1] / 10, pb[0] / 10, pb[1] / 10, pc[0] / 10, pc[1] / 10);
    }
  }

  if (roofPos.length > 0) {
    const rGeom = new THREE.BufferGeometry();
    rGeom.setAttribute('position', new THREE.Float32BufferAttribute(roofPos, 3));
    rGeom.setAttribute('normal', new THREE.Float32BufferAttribute(roofNorm, 3));
    rGeom.setAttribute('uv', new THREE.Float32BufferAttribute(roofUv, 2));
    const rMesh = new THREE.Mesh(rGeom, roofMat);
    rMesh.castShadow = true;
    rMesh.receiveShadow = true;
    group.add(rMesh);
  }

  return group;
}

/**
 * Photo-accurate 144-85 series Sosnovy Bor facade texture (matching Photos 1, 2, 3 of пр. Героев 29!):
 * - Pale sand-beige silicate brick (#c5bbb0)
 * - Flush horizontal glazed loggia strips with white window frames & pale concrete sills
 * - Subtle vertical red-terracotta brick accent bands (#9c452e) like in Photo 2 & 3!
 */
function createGeroevSilicateBrickMaterial() {
  const size = 512;
  const day = document.createElement('canvas');
  day.width = size;
  day.height = size;
  const dCtx = day.getContext('2d');

  const night = document.createElement('canvas');
  night.width = size;
  night.height = size;
  const nCtx = night.getContext('2d');

  // Pale sand-beige silicate brick base (exact tone from Photos 1, 2, 3)
  dCtx.fillStyle = '#c4bab0';
  dCtx.fillRect(0, 0, size, size);
  nCtx.fillStyle = '#000000';
  nCtx.fillRect(0, 0, size, size);

  // Fine silicate brick masonry courses
  for (let y = 0; y < size; y += 6) {
    const shade = (hashSeed(y, 4) - 0.5) * 12;
    dCtx.fillStyle = `rgb(${194 + shade}, ${184 + shade}, ${173 + shade})`;
    dCtx.fillRect(0, y, size, 4.5);
    dCtx.fillStyle = 'rgba(95, 88, 80, 0.14)';
    dCtx.fillRect(0, y + 4.5, size, 1.5);
  }

  // Narrow vertical red-terracotta brick accent stripe (visible on courtyard & Космонавтов facades!)
  dCtx.fillStyle = '#9e4730';
  dCtx.fillRect(14, 0, 26, size);
  for (let y = 0; y < size; y += 6) {
    dCtx.fillStyle = 'rgba(70, 25, 15, 0.18)';
    dCtx.fillRect(14, y + 4.5, 26, 1.5);
  }

  const floors = 4;
  const ch = size / floors;

  for (let r = 0; r < floors; r++) {
    // 1. Standard 2-pane apartment window bay (left-center)
    const lit1 = hashSeed(r * 17 + 3, 11) > 0.48;
    const w1x = 58;
    const w1y = r * ch + 26;
    const w1w = 88;
    const w1h = ch - 52;
    dCtx.fillStyle = '#536270';
    dCtx.fillRect(w1x, w1y, w1w, w1h);
    dCtx.strokeStyle = '#ecebe6';
    dCtx.lineWidth = 4;
    dCtx.strokeRect(w1x, w1y, w1w, w1h);
    dCtx.fillStyle = '#ecebe6';
    dCtx.fillRect(w1x + w1w * 0.58, w1y, 4, w1h);
    if (lit1) {
      nCtx.fillStyle = '#ffe09e';
      nCtx.fillRect(w1x + 4, w1y + 4, w1w - 8, w1h - 8);
    }

    // 2. Second standard window bay (middle)
    const lit2 = hashSeed(r * 23 + 7, 19) > 0.5;
    const w2x = 172;
    const w2y = r * ch + 26;
    const w2w = 88;
    const w2h = ch - 52;
    dCtx.fillStyle = '#4c5b69';
    dCtx.fillRect(w2x, w2y, w2w, w2h);
    dCtx.strokeStyle = '#ecebe6';
    dCtx.lineWidth = 4;
    dCtx.strokeRect(w2x, w2y, w2w, w2h);
    dCtx.fillStyle = '#ecebe6';
    dCtx.fillRect(w2x + w2w * 0.42, w2y, 4, w2h);
    if (lit2) {
      nCtx.fillStyle = '#ffd178';
      nCtx.fillRect(w2x + 4, w2y + 4, w2w - 8, w2h - 8);
    }

    // 3. Flush wide horizontal glazed loggia bay (right half — exact look from Photos 1 & 3!)
    const lx = 286;
    const ly = r * ch + 14;
    const lw = 210;
    const lh = ch - 22;

    // Concrete lower loggia panel (flush with wall, light gray-beige concrete)
    dCtx.fillStyle = '#a8a39b';
    dCtx.fillRect(lx, ly + lh * 0.55, lw, lh * 0.45);
    dCtx.fillStyle = 'rgba(0,0,0,0.12)';
    dCtx.fillRect(lx, ly + lh * 0.55, lw, 4);

    // Upper glazed loggia ribbon (varied white PVC frames / dark open bays like real Russian apartments!)
    const isGlazed = hashSeed(r * 31 + 2, 7) > 0.2;
    if (isGlazed) {
      dCtx.fillStyle = '#5b7287';
      dCtx.fillRect(lx, ly, lw, lh * 0.55);
      dCtx.strokeStyle = '#f0efe9';
      dCtx.lineWidth = 4;
      dCtx.strokeRect(lx + 2, ly + 2, lw - 4, lh * 0.52);
      for (let m = 1; m <= 3; m++) {
        dCtx.beginPath();
        dCtx.moveTo(lx + (lw * m) / 4, ly);
        dCtx.lineTo(lx + (lw * m) / 4, ly + lh * 0.55);
        dCtx.stroke();
      }
      if (hashSeed(r * 13, 29) > 0.48) {
        nCtx.fillStyle = '#ffd988';
        nCtx.fillRect(lx + 5, ly + 5, lw - 10, lh * 0.46);
      }
    } else {
      // Deep shadowed unglazed loggia recess
      dCtx.fillStyle = '#2d3136';
      dCtx.fillRect(lx, ly, lw, lh * 0.55);
    }
  }

  const map = new THREE.CanvasTexture(day);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(night);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map,
    emissive: new THREE.Color(0xffcf77),
    emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.87,
    metalness: 0.02,
  });
}

/**
 * Photo-accurate 3D architectural details for пр. Героев, 29, 29А, and 31 (from Photos 1, 2, 3!):
 * - Signature PROJECTING RED-TERRACOTTA BRICK STAIRWELL TOWERS rising +2.8m above the roofline!
 *   Each tower has two solid red-brick side pillars framing deep shadowed open concrete balconies on every floor,
 *   plus a gray concrete entrance vestibule & canopy at ground level.
 * - Clean rooftop parapet rim (no random protruding balcony boxes, zero floating courtyard cubes!).
 */
function addGeroevStairwellTowers(group, points, baseY, height, materials) {
  const outer = signedAreaXZ(points) >= 0 ? points : [...points].reverse();
  const topY = baseY + height;
  const floors = Math.max(1, Math.round(height / 3.0));
  const { redBrickMat, paleBrickMat, concreteMat, darkRecessMat, lampGlowMat } = materials;

  for (let i = 0; i < outer.length; i++) {
    const a = outer[i];
    const c = outer[(i + 1) % outer.length];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const segLen = Math.hypot(dx, dz);
    if (segLen < 5) continue;

    const nx = dz / segLen;
    const nz = -dx / segLen;
    const angle = -Math.atan2(dz, dx);
    const mx = (a[0] + c[0]) * 0.5;
    const mz = (a[1] + c[1]) * 0.5;

    // Subtle roofline silicate-brick parapet coping
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.2, 0.75, 0.45), paleBrickMat);
    parapet.position.set(mx - nx * 0.12, topY + 0.35, mz - nz * 0.12);
    parapet.rotation.y = angle;
    group.add(parapet);

    // On long walls (>= 26 m), place signature projecting RED-BRICK STAIRWELL TOWERS (exact feature of Photos 1 & 2!)
    if (segLen >= 26 && height >= 20) {
      const numTowers = segLen >= 68 ? 2 : 1;
      for (let tIdx = 0; tIdx < numTowers; tIdx++) {
        const frac = numTowers === 2 ? (tIdx === 0 ? 0.3 : 0.7) : 0.5;
        const tx = a[0] + dx * frac;
        const tz = a[1] + dz * frac;

        const towerH = height + 2.8; // rises noticeably above the main roof just like Photos 1 & 2!
        const towerW = 6.2;
        const towerProj = 2.4;

        const stGroup = new THREE.Group();
        stGroup.position.set(tx + nx * (towerProj * 0.5 - 0.15), baseY, tz + nz * (towerProj * 0.5 - 0.15));
        stGroup.rotation.y = angle;

        // Deep dark shadowed interior stairwell recess (set slightly inward from outward -Z face)
        const recess = new THREE.Mesh(
          new THREE.BoxGeometry(towerW - 1.6, towerH - 1.2, towerProj - 0.55),
          darkRecessMat,
        );
        recess.position.set(0, (towerH - 1.2) * 0.5, 0.28);
        stGroup.add(recess);

        // Two iconic vertical RED-TERRACOTTA BRICK flanking pillars (Photo 1 & 2!)
        for (const side of [-1, 1]) {
          const pillar = new THREE.Mesh(
            new THREE.BoxGeometry(1.15, towerH, towerProj),
            redBrickMat,
          );
          pillar.position.set(side * (towerW * 0.5 - 0.58), towerH * 0.5, 0);
          pillar.castShadow = true;
          pillar.receiveShadow = true;
          stGroup.add(pillar);
        }

        // Top red/pale brick crown beam above top open stairwell loggia
        const crown = new THREE.Mesh(
          new THREE.BoxGeometry(towerW, 2.2, towerProj),
          paleBrickMat,
        );
        crown.position.set(0, towerH - 1.1, 0);
        crown.castShadow = true;
        stGroup.add(crown);

        // Horizontal pale-brick/concrete stairwell balcony railings on the outward (-Z) face on every floor (2..9)
        for (let fl = 1; fl <= floors; fl++) {
          const by = fl * 3.0;
          const rail = new THREE.Mesh(
            new THREE.BoxGeometry(towerW - 2.1, 1.15, 0.35),
            paleBrickMat,
          );
          rail.position.set(0, by + 0.58, -(towerProj * 0.5 - 0.18));
          rail.castShadow = true;
          stGroup.add(rail);
        }

        // Ground-floor concrete entrance vestibule + flat porch canopy on outward (-Z) face (Photo 1!)
        const porch = new THREE.Mesh(
          new THREE.BoxGeometry(towerW - 1.6, 3.1, towerProj + 0.25),
          concreteMat,
        );
        porch.position.set(0, 1.55, -0.12);
        stGroup.add(porch);

        const canopy = new THREE.Mesh(
          new THREE.BoxGeometry(towerW - 1.2, 0.42, towerProj + 0.85),
          concreteMat,
        );
        canopy.position.set(0, 3.22, -0.35);
        canopy.castShadow = true;
        stGroup.add(canopy);

        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 6), lampGlowMat);
        lamp.position.set(0, 2.85, -(towerProj * 0.5 + 0.35));
        stGroup.add(lamp);

        group.add(stGroup);
      }
    }
  }

  // Strictly inside-roof elevator penthouses (verified all 4 corners strictly inside roof polygon!)
  if (height >= 20) {
    let placed = 0;
    for (let i = 0; i < outer.length && placed < 3; i++) {
      const a = outer[i];
      const c = outer[(i + 1) % outer.length];
      const dx = c[0] - a[0];
      const dz = c[1] - a[1];
      const segLen = Math.hypot(dx, dz);
      if (segLen < 24) continue;
      const inX = -dz / segLen;
      const inZ = dx / segLen;
      const candX = (a[0] + c[0]) * 0.5 + inX * 5.2;
      const candZ = (a[1] + c[1]) * 0.5 + inZ * 5.2;
      if (boxFitsStrictlyInRing(candX, candZ, 2.8, outer)) {
        const ph = new THREE.Mesh(new THREE.BoxGeometry(4.8, 2.1, 3.4), paleBrickMat);
        ph.position.set(candX, topY + 1.05, candZ);
        ph.rotation.y = -Math.atan2(dz, dx);
        ph.castShadow = true;
        group.add(ph);
        placed += 1;
      }
    }
  }
}

/**
 * Mottled natural cobblestone / boulder stone masonry texture (exact match to Photo 5 — Ворота Андерсенграда!).
 */
function createCobblestoneTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Light mortar grout base
  ctx.fillStyle = '#9e978b';
  ctx.fillRect(0, 0, size, size);

  const stonePalette = [
    '#bfb8aa', '#cbc4b6', '#a8a092', '#d4ccbe', '#948d81', '#b6aa98', '#c5bca9',
  ];

  // Organic irregular boulder/rubble courses
  for (let row = 0; row < 12; row++) {
    const y = (row / 12) * size;
    const h = size / 12 - 2.5;
    let x = (row % 2) * -14;
    while (x < size) {
      const w = 18 + hashSeed(x + row * 17, row * 31) * 24;
      const col = stonePalette[Math.floor(hashSeed(x * 3.1, row * 7.7) * stonePalette.length)];
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.roundRect(x + 1.5, y + 1.5, w - 3, h, 4);
      ctx.fill();
      x += w;
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Warm pinkish-tan granite/brick block retaining wall texture (for Kupina Cathedral terrace in Photo 4!).
 */
function createGraniteBlockTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#6c5a52';
  ctx.fillRect(0, 0, size, size);

  const cols = ['#8c746a', '#9c8378', '#7d685f', '#a68d80', '#846f66'];
  const rows = 8;
  const rh = size / rows;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * 22;
    for (let x = -32; x < size + 32; x += 48) {
      ctx.fillStyle = cols[Math.floor(hashSeed(x + off, r * 13) * cols.length)];
      ctx.fillRect(x + off + 1.5, r * rh + 1.5, 45, rh - 3);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createModernCommercialMaterial(accentHex = '#c9a679', bodyHex = '#3b434d') {
  const size = 512;
  const day = document.createElement('canvas');
  day.width = size;
  day.height = size;
  const dCtx = day.getContext('2d');

  const night = document.createElement('canvas');
  night.width = size;
  night.height = size;
  const nCtx = night.getContext('2d');

  dCtx.fillStyle = bodyHex;
  dCtx.fillRect(0, 0, size, size);
  nCtx.fillStyle = '#000000';
  nCtx.fillRect(0, 0, size, size);

  const floors = 3;
  const ch = size / floors;
  for (let r = 0; r < floors; r++) {
    dCtx.fillStyle = r === 0 ? accentHex : '#4c5765';
    dCtx.fillRect(0, r * ch, size, 26);

    const gy = r * ch + 30;
    const gh = ch - 36;
    const grad = dCtx.createLinearGradient(0, gy, 0, gy + gh);
    grad.addColorStop(0, '#4f7391');
    grad.addColorStop(0.5, '#729bb8');
    grad.addColorStop(1, '#395268');
    dCtx.fillStyle = grad;
    dCtx.fillRect(10, gy, size - 20, gh);

    dCtx.fillStyle = '#2d343d';
    for (let x = 10; x <= size - 10; x += 62) {
      dCtx.fillRect(x, gy, 5, gh);
    }

    nCtx.fillStyle = r === 2 ? '#ffe5b0' : '#ffd58a';
    nCtx.fillRect(16, gy + 4, size - 32, gh - 8);
    nCtx.fillStyle = '#000000';
    for (let x = 10; x <= size - 10; x += 62) {
      nCtx.fillRect(x, gy, 5, gh);
    }
  }

  const map = new THREE.CanvasTexture(day);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(night);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map,
    emissive: new THREE.Color(0xffd68c),
    emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.35,
    metalness: 0.25,
  });
}

function createCivicModernistMaterial(stoneHex = '#ebe7de') {
  const size = 512;
  const day = document.createElement('canvas');
  day.width = size;
  day.height = size;
  const dCtx = day.getContext('2d');

  const night = document.createElement('canvas');
  night.width = size;
  night.height = size;
  const nCtx = night.getContext('2d');

  dCtx.fillStyle = stoneHex;
  dCtx.fillRect(0, 0, size, size);
  nCtx.fillStyle = '#000000';
  nCtx.fillRect(0, 0, size, size);

  const floors = 3;
  const ch = size / floors;
  for (let r = 0; r < floors; r++) {
    const wy = r * ch + 28;
    const wh = ch - 52;
    dCtx.fillStyle = '#4c6277';
    dCtx.fillRect(0, wy, size, wh);
    dCtx.fillStyle = stoneHex;
    for (let x = 0; x < size; x += 48) {
      dCtx.fillRect(x, r * ch, 14, ch);
    }

    if (r >= 1) {
      nCtx.fillStyle = '#ffe1a1';
      nCtx.fillRect(0, wy + 4, size, wh - 8);
      nCtx.fillStyle = '#000000';
      for (let x = 0; x < size; x += 48) {
        nCtx.fillRect(x, r * ch, 16, ch);
      }
    }
  }

  const map = new THREE.CanvasTexture(day);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const emissiveMap = new THREE.CanvasTexture(night);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return new THREE.MeshStandardMaterial({
    map,
    emissive: new THREE.Color(0xffd68a),
    emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.72,
    metalness: 0.06,
  });
}

function createRedTileRoofMaterial() {
  const roofCanvas = document.createElement('canvas');
  roofCanvas.width = 128;
  roofCanvas.height = 128;
  const rCtx = roofCanvas.getContext('2d');
  rCtx.fillStyle = '#c84b36';
  rCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    rCtx.fillStyle = y % 16 === 0 ? '#b23d29' : '#d65942';
    rCtx.fillRect(0, y, 128, 5.5);
  }
  for (let x = 0; x < 128; x += 12) {
    rCtx.fillStyle = 'rgba(80, 20, 10, 0.14)';
    rCtx.fillRect(x, 0, 2, 128);
  }
  const roofMap = new THREE.CanvasTexture(roofCanvas);
  roofMap.wrapS = roofMap.wrapT = THREE.RepeatWrapping;
  roofMap.repeat.set(3, 2);
  roofMap.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: roofMap, roughness: 0.74 });
}

/**
 * Photo-accurate 2025 RZD Kalishche railway station facade (from user's photo!):
 * - Pale cool-gray plaster (#c9cdd1) with darker gray plinth (#989ea5)
 * - Signature bright RZD-red horizontal stripe (#cf3030) separating plinth and upper wall
 * - Classical pilasters with capitals framing tall semicircular arched white-framed windows
 * - Dark-gray RZD station plaque ("КАЛИЩЕ") with red underline bar
 */
function createKalishcheStationMaterial() {
  const w = 512;
  const h = 256;
  const day = document.createElement('canvas');
  day.width = w;
  day.height = h;
  const ctx = day.getContext('2d');

  const night = document.createElement('canvas');
  night.width = w;
  night.height = h;
  const nCtx = night.getContext('2d');
  nCtx.fillStyle = '#000000';
  nCtx.fillRect(0, 0, w, h);

  // Pale cool-gray plaster upper wall
  ctx.fillStyle = '#cbd0d5';
  ctx.fillRect(0, 0, w, h);

  // Stepped classical upper frieze & cornice
  ctx.fillStyle = '#dde1e5';
  ctx.fillRect(0, 0, w, 28);
  ctx.fillStyle = '#aeb4bb';
  ctx.fillRect(0, 28, w, 6);
  ctx.fillRect(0, 44, w, 4);

  // Darker gray lower plinth
  ctx.fillStyle = '#969ca3';
  ctx.fillRect(0, h - 58, w, 58);

  // Crisp bright RZD red stripe right above the plinth (signature detail in user's photo!)
  ctx.fillStyle = '#cf2e2e';
  ctx.fillRect(0, h - 64, w, 7);

  // Classical pilasters & tall semicircular arched white-framed windows (4 bays per tile)
  const bays = 4;
  const step = w / bays;
  for (let i = 0; i < bays; i++) {
    const px = i * step;
    // Pilaster column + stepped capital
    ctx.fillStyle = '#d8dce0';
    ctx.fillRect(px + 2, 48, 16, h - 112);
    ctx.fillStyle = '#e4e7ea';
    ctx.fillRect(px, 48, 22, 14);

    // Tall semicircular arched window
    const cx = px + step * 0.54;
    const wy = 98;
    const rw = 26;
    const wh = 104;

    // Arched plaster reveal
    ctx.fillStyle = '#a4aab1';
    ctx.beginPath();
    ctx.arc(cx, wy, rw + 4, Math.PI, 0);
    ctx.lineTo(cx + rw + 4, wy + wh);
    ctx.lineTo(cx - rw - 4, wy + wh);
    ctx.closePath();
    ctx.fill();

    // Dark tinted glass inside arch
    ctx.fillStyle = '#3d4c59';
    ctx.beginPath();
    ctx.arc(cx, wy, rw, Math.PI, 0);
    ctx.lineTo(cx + rw, wy + wh);
    ctx.lineTo(cx - rw, wy + wh);
    ctx.closePath();
    ctx.fill();

    // Crisp white PVC window frames & horizontal transom
    ctx.strokeStyle = '#f2f4f6';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, wy, rw - 1, Math.PI, 0);
    ctx.lineTo(cx + rw - 1, wy + wh - 1);
    ctx.lineTo(cx - rw + 1, wy + wh - 1);
    ctx.closePath();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx - rw, wy + 8);
    ctx.lineTo(cx + rw, wy + 8);
    ctx.moveTo(cx, wy + 8);
    ctx.lineTo(cx, wy + wh);
    ctx.stroke();

    // Warm night window glow
    nCtx.fillStyle = '#ffd988';
    nCtx.beginPath();
    nCtx.arc(cx, wy, rw - 3, Math.PI, 0);
    nCtx.lineTo(cx + rw - 3, wy + wh - 3);
    nCtx.lineTo(cx - rw + 3, wy + wh - 3);
    nCtx.closePath();
    nCtx.fill();
  }

  // Dark-gray RZD station name sign ("КАЛИЩЕ") with red underline bar
  ctx.fillStyle = '#2d3238';
  ctx.fillRect(28, 66, 94, 28);
  ctx.fillStyle = '#cf2e2e';
  ctx.fillRect(28, 90, 94, 4);
  ctx.fillStyle = '#f1f5f9';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('КАЛИЩЕ', 75, 83);

  const map = new THREE.CanvasTexture(day);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const emissiveMap = new THREE.CanvasTexture(night);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return new THREE.MeshStandardMaterial({
    map,
    emissive: new THREE.Color(0xffd57e),
    emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.84,
  });
}

function createArchSlab(radius, baseHeight, thickness, mat) {
  const shape = new THREE.Shape();
  shape.moveTo(-radius, 0);
  shape.lineTo(-radius, baseHeight);
  shape.absarc(0, baseHeight, radius, Math.PI, 0, true);
  shape.lineTo(radius, 0);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 22,
  });
  geom.translate(0, 0, -thickness * 0.5);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createArchTrimBand(outerR, innerR, thickness, mat) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, Math.PI, 0, true);
  shape.lineTo(innerR, 0);
  shape.absarc(0, 0, innerR, 0, Math.PI, false);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 22,
  });
  geom.translate(0, 0, -thickness * 0.5);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  return mesh;
}

/**
 * Create clean reflective mullioned window texture (bright sky-gray glass + crisp white window frames,
 * warm golden glow at night — avoids ugly pitch-black holes!).
 */
function createCathedralWindowMaterial() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#4f687a');
  grad.addColorStop(0.55, '#7c99ad');
  grad.addColorStop(1, '#3b5161');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  // Crisp light mullions (vertical & horizontal)
  ctx.strokeStyle = '#d9dfe4';
  ctx.lineWidth = 4;
  for (let x = 32; x < 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  for (let y = 32; y < 128; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map,
    emissive: new THREE.Color(0xffd47a),
    emissiveIntensity: 0.0,
    roughness: 0.22,
    metalness: 0.35,
  });
}

/**
 * Painted Byzantine mosaic icon texture (Christ / Mother of God in warm gold, crimson & cobalt) for Kupina portal.
 */
function createCathedralIconMaterial() {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 256;
  const ctx = c.getContext('2d');

  // Dark stone outer frame
  ctx.fillStyle = '#3a3c40';
  ctx.fillRect(0, 0, 160, 256);

  // Warm golden-ochre arched icon background
  ctx.fillStyle = '#d6b478';
  ctx.beginPath();
  ctx.moveTo(14, 242);
  ctx.lineTo(14, 72);
  ctx.arc(80, 72, 66, Math.PI, 0, false);
  ctx.lineTo(146, 242);
  ctx.closePath();
  ctx.fill();

  // Golden halo
  ctx.fillStyle = '#f2cc68';
  ctx.beginPath();
  ctx.arc(80, 78, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#9c6922';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Stylized Byzantine robes (crimson chiton + deep cobalt himation)
  ctx.fillStyle = '#8f2c2a';
  ctx.beginPath();
  ctx.moveTo(46, 232);
  ctx.lineTo(54, 112);
  ctx.lineTo(106, 112);
  ctx.lineTo(114, 232);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#2d4d73';
  ctx.beginPath();
  ctx.moveTo(54, 118);
  ctx.lineTo(108, 128);
  ctx.lineTo(96, 215);
  ctx.lineTo(48, 195);
  ctx.closePath();
  ctx.fill();

  // Head + white Gospel book accent
  ctx.fillStyle = '#c89e78';
  ctx.beginPath();
  ctx.arc(80, 80, 13, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f5f2e8';
  ctx.fillRect(88, 138, 18, 26);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.55 });
}

/**
 * Clean, photo-accurate CAD-sculpted Cathedral "Неопалимая Купина" (matching both user photos!):
 * - Wide, smooth white pyramidal cross silhouette (base ~30m, sloping smoothly at ~58 deg)
 * - Sleek dark blue-charcoal standing-seam metal roofs (#2c3840) — NO chunky brown blobs!
 * - Crisp thin arch roof caps around cascading white semicircular kokoshniki
 * - Bright reflective white-mullioned semicircular windows & painted Byzantine mosaic icon
 * - Slender white drum with arched slit windows + gleaming sunlit gold onion dome & cross
 * - Granite-block retaining wall terrace + black wrought-iron fence + neat row of green pyramidal thujas!
 */
function buildKupinaCathedral(b, sampler, goldMat, emissiveMaterials) {
  const group = new THREE.Group();
  const { cx, cz } = centroidAndRadius(b.points);
  const baseY = sampler.getLandElevation(cx, cz);

  const cathedral = new THREE.Group();
  cathedral.position.set(cx, baseY, cz);

  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f1, roughness: 0.74 });
  const slateRoofMat = new THREE.MeshStandardMaterial({ color: 0x2c3840, roughness: 0.44, metalness: 0.36 });
  const ironFenceMat = new THREE.MeshStandardMaterial({ color: 0x20252b, roughness: 0.5, metalness: 0.55 });
  const thujaMat = new THREE.MeshLambertMaterial({ color: 0x3b6941 });
  const graniteBlockTex = createGraniteBlockTexture();
  graniteBlockTex.repeat.set(9, 1.2);
  const retainingWallMat = new THREE.MeshStandardMaterial({ map: graniteBlockTex, roughness: 0.88 });

  const winMat = createCathedralWindowMaterial();
  const iconMat = createCathedralIconMaterial();
  const brightGoldMat = new THREE.MeshStandardMaterial({
    color: 0xf4c545,
    roughness: 0.18,
    metalness: 0.72,
  });
  emissiveMaterials.push({ mat: winMat, sunset: 0.65, night: 1.7 });

  // 0. Granite-block retaining wall terrace + black iron fence + neat row of green thujas (exact photo detail!)
  const terraceW = 40;
  const terraceH = 2.2;
  const terrace = new THREE.Mesh(new THREE.BoxGeometry(terraceW, terraceH + 2.0, terraceW), retainingWallMat);
  terrace.position.y = terraceH * 0.5 - 1.0;
  terrace.receiveShadow = true;
  cathedral.add(terrace);

  const plazaTop = new THREE.Mesh(
    new THREE.BoxGeometry(terraceW - 0.5, 0.2, terraceW - 0.5),
    new THREE.MeshStandardMaterial({ color: 0xc2beb6, roughness: 0.9 }),
  );
  plazaTop.position.y = terraceH + 0.05;
  plazaTop.receiveShadow = true;
  cathedral.add(plazaTop);

  const halfF = terraceW * 0.5 - 0.45;
  const fenceY = terraceH + 1.0;
  for (let side = 0; side < 4; side++) {
    const fGroup = new THREE.Group();
    fGroup.rotation.y = (side * Math.PI) / 2;
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(terraceW - 1, 0.1, 0.1), ironFenceMat);
    topRail.position.set(0, fenceY + 0.65, halfF);
    fGroup.add(topRail);
    const botRail = new THREE.Mesh(new THREE.BoxGeometry(terraceW - 1, 0.1, 0.1), ironFenceMat);
    botRail.position.set(0, fenceY - 0.55, halfF);
    fGroup.add(botRail);
    for (let px = -halfF; px <= halfF; px += 4.2) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.65, 0.18), ironFenceMat);
      post.position.set(px, fenceY, halfF);
      fGroup.add(post);
      // Small green pyramidal thujas lined along the fence (as seen in user's photo!)
      if (Math.abs(px) > 3.5 && Math.abs(px) < halfF - 1.5) {
        const thuja = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.3, 6), thujaMat);
        thuja.position.set(px + 2.1, terraceH + 1.15, halfF - 1.0);
        fGroup.add(thuja);
      }
    }
    cathedral.add(fGroup);
  }

  // Main cathedral body on top of the terrace
  const body = new THREE.Group();
  body.position.y = terraceH;

  // 1. ONE seamless 4-sided white truncated pyramid (exact 45-deg corners, ZERO intersecting side walls!)
  // Base square: +-14.5m -> top square at y=13.8m: +-7.2m (58 deg iconic Kupina slope!)
  const pyramidNave = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2 * Math.SQRT2, 14.5 * Math.SQRT2, 13.8, 4),
    whiteMat,
  );
  pyramidNave.position.y = 6.9;
  pyramidNave.rotation.y = Math.PI / 4;
  pyramidNave.castShadow = true;
  pyramidNave.receiveShadow = true;
  body.add(pyramidNave);

  // Subtle sleek dark-slate corner roof ribs running cleanly down each of the 4 diagonal pyramid hips
  const hipLen = Math.hypot((14.5 - 7.2) * Math.SQRT2, 13.8);
  const hipTilt = Math.atan2(13.8, (14.5 - 7.2) * Math.SQRT2);
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(hipLen, 0.35, 1.8), slateRoofMat);
    const midR = ((14.5 + 7.2) * 0.5) * Math.SQRT2;
    rib.position.set(Math.cos(ang) * midR, 6.95, Math.sin(ang) * midR);
    rib.rotation.y = -ang;
    rib.rotation.z = -hipTilt;
    body.add(rib);

    // Neat small shoulder roof cap on each diagonal corner at y=14.0
    const capR = 7.1 * Math.SQRT2;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.65, 3.2), slateRoofMat);
    cap.position.set(Math.cos(ang) * capR, 14.05, Math.sin(ang) * capR);
    cap.rotation.y = -ang;
    body.add(cap);
  }

  // Sleek dark-slate sloped upper tent roof capping the core smoothly beneath the drum
  const upperTent = new THREE.Mesh(new THREE.ConeGeometry(10.6, 7.6, 8), slateRoofMat);
  upperTent.position.y = 17.2;
  upperTent.rotation.y = Math.PI / 8;
  upperTent.castShadow = true;
  body.add(upperTent);

  // 2. Four clean cardinal facade ensembles tucked strictly inside each pyramid face (no side bleed!)
  // Curved dark-slate apron shoulder sweeping cleanly over the lower wall
  const shoulderShape = new THREE.Shape();
  shoulderShape.moveTo(-9.6, 4.2);
  shoulderShape.quadraticCurveTo(-7.2, 9.2, -4.2, 10.2);
  shoulderShape.lineTo(-4.2, 8.2);
  shoulderShape.quadraticCurveTo(-6.4, 7.4, -8.2, 4.2);
  shoulderShape.closePath();
  const shoulderGeomL = new THREE.ExtrudeGeometry(shoulderShape, { depth: 1.6, bevelEnabled: false });
  shoulderGeomL.translate(0, 0, -0.8);

  // Clean vertical white lower facade panel (narrower than the pyramid face so corners stay pure white!)
  const lowerFaceShape = new THREE.Shape();
  lowerFaceShape.moveTo(-9.8, 0);
  lowerFaceShape.lineTo(9.8, 0);
  lowerFaceShape.lineTo(7.0, 9.6);
  lowerFaceShape.lineTo(-7.0, 9.6);
  lowerFaceShape.closePath();
  const lowerFaceGeom = new THREE.ExtrudeGeometry(lowerFaceShape, { depth: 1.4, bevelEnabled: false });
  lowerFaceGeom.translate(0, 0, -0.7);

  for (let i = 0; i < 4; i++) {
    const facade = new THREE.Group();
    facade.rotation.y = (i * Math.PI) / 2;

    // A) Clean white vertical lower facade plane stepping neatly forward of the sloped base (z = 13.6)
    const lowerFace = new THREE.Mesh(lowerFaceGeom, whiteMat);
    lowerFace.position.set(0, 0, 12.6);
    lowerFace.castShadow = true;
    lowerFace.receiveShadow = true;
    facade.add(lowerFace);

    // Curved dark-slate apron shoulders sweeping left & right from the middle arch
    for (const side of [-1, 1]) {
      const sh = new THREE.Mesh(shoulderGeomL, slateRoofMat);
      sh.position.set(0, 0, 12.6);
      if (side > 0) sh.scale.x = -1;
      facade.add(sh);
    }

    // B) Lower Central Semicircular Dark-Slate Portal Hood + Mullioned Fanlight + Painted Icon!
    const portalArch = createArchTrimBand(4.1, 2.8, 1.35, slateRoofMat);
    portalArch.position.set(0, 4.0, 13.55);
    facade.add(portalArch);

    const fanlight = new THREE.Mesh(new THREE.CircleGeometry(2.78, 22, 0, Math.PI), winMat);
    fanlight.position.set(0, 4.0, 13.66);
    facade.add(fanlight);

    const fanRim = createArchTrimBand(2.88, 2.68, 0.14, whiteMat);
    fanRim.position.set(0, 4.0, 13.74);
    facade.add(fanRim);

    const iconPanel = new THREE.Mesh(new THREE.BoxGeometry(2.45, 4.2, 0.35), iconMat);
    iconPanel.position.set(0, 3.0, 13.85);
    facade.add(iconPanel);

    // Symmetrical small framed windows flanking the portal
    for (const sx of [-5.3, 5.3]) {
      const lowerWin = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.85, 0.25), winMat);
      lowerWin.position.set(sx, 2.1, 13.38);
      facade.add(lowerWin);
      const upperWin = new THREE.Mesh(new THREE.CircleGeometry(0.68, 14, 0, Math.PI), winMat);
      upperWin.position.set(sx, 4.85, 13.4);
      facade.add(upperWin);
    }

    // C) Middle Clean White Semicircular Kokoshnik Arch (thin crisp 0.28m dark-slate cap)
    const midArch = createArchSlab(4.3, 4.2, 1.8, whiteMat);
    midArch.position.set(0, 5.2, 11.4);
    facade.add(midArch);

    const midCap = createArchTrimBand(4.56, 4.26, 2.0, slateRoofMat);
    midCap.position.set(0, 9.4, 11.4);
    facade.add(midCap);

    const midWin = new THREE.Mesh(new THREE.CircleGeometry(1.15, 16, 0, Math.PI), winMat);
    midWin.position.set(0, 10.1, 12.34);
    facade.add(midWin);

    // D) Upper Grand White Semicircular Kokoshnik Arch (compact depth so perpendicular caps never poke out!)
    const topArch = createArchSlab(4.85, 4.2, 1.5, whiteMat);
    topArch.position.set(0, 10.4, 7.6);
    facade.add(topArch);

    const topCap = createArchTrimBand(5.16, 4.84, 1.7, slateRoofMat);
    topCap.position.set(0, 14.6, 7.6);
    facade.add(topCap);

    const goldArc = createArchTrimBand(4.45, 4.28, 0.08, brightGoldMat);
    goldArc.position.set(0, 14.6, 8.38);
    facade.add(goldArc);

    const topWin = new THREE.Mesh(new THREE.CircleGeometry(3.25, 22, 0, Math.PI), winMat);
    topWin.position.set(0, 13.8, 8.4);
    facade.add(topWin);

    body.add(facade);
  }

  // 3. Crown ring of 8 delicate white semicircular kokoshniki with thin dark-slate caps
  for (let k = 0; k < 8; k++) {
    const ang = (k * Math.PI) / 4;
    const miniArch = createArchSlab(1.55, 1.2, 1.0, whiteMat);
    miniArch.position.set(Math.sin(ang) * 3.4, 18.8, Math.cos(ang) * 3.4);
    miniArch.rotation.y = ang;
    body.add(miniArch);

    const miniCap = createArchTrimBand(1.75, 1.54, 1.15, slateRoofMat);
    miniCap.position.set(Math.sin(ang) * 3.4, 20.0, Math.cos(ang) * 3.4);
    miniCap.rotation.y = ang;
    body.add(miniCap);
  }

  // 4. Slender white cylindrical drum with 8 framed arched narrow windows + subtle stone cornice
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(2.95, 3.1, 5.6, 24), whiteMat);
  drum.position.y = 23.2;
  drum.castShadow = true;
  body.add(drum);

  const drumCornice = new THREE.Mesh(new THREE.CylinderGeometry(3.28, 3.05, 0.55, 24), whiteMat);
  drumCornice.position.y = 26.05;
  body.add(drumCornice);

  for (let w = 0; w < 8; w++) {
    const ang = (w * Math.PI) / 4;
    const slit = new THREE.Mesh(new THREE.BoxGeometry(0.48, 2.8, 0.2), winMat);
    slit.position.set(Math.sin(ang) * 3.02, 23.2, Math.cos(ang) * 3.02);
    slit.rotation.y = ang;
    body.add(slit);
  }

  // 5. Brilliant sunlit golden onion dome + tall Orthodox cross!
  const cupola = createOnionDome(3.85, 7.0, brightGoldMat);
  cupola.position.y = 26.2;
  body.add(cupola);

  cathedral.add(body);
  group.add(cathedral);
  return group;
}

function buildTraditionalChurch(b, sampler, goldMat) {
  const group = new THREE.Group();
  const { cx, cz, radius } = centroidAndRadius(b.points);
  const baseY = sampler.getLandElevation(cx, cz);
  const foundationY = baseY - 3.5;

  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf7f5ef, roughness: 0.76 });
  const greenRoofMat = new THREE.MeshStandardMaterial({ color: 0x3a6b58, roughness: 0.6, metalness: 0.15 });

  const wallH = Math.max(9.5, Math.min(b.height || 10, 16));
  group.add(
    createCustomBuildingMesh(b.points, baseY, foundationY, wallH, whiteMat, greenRoofMat, {
      pitched: true,
      roofHeight: Math.min(5.0, radius * 0.42),
    }),
  );

  const drumR = Math.max(1.8, Math.min(radius * 0.28, 3.4));
  const drumH = drumR * 1.7;
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(drumR, drumR * 1.06, drumH, 8), whiteMat);
  drum.position.set(cx, baseY + wallH + drumH * 0.5 + 1.2, cz);
  drum.castShadow = true;
  group.add(drum);

  const cupola = createOnionDome(drumR * 1.15, drumR * 2.1, goldMat);
  cupola.position.set(cx, baseY + wallH + drumH + 1.0, cz);
  group.add(cupola);

  return group;
}

function createMedievalTower({
  x,
  y,
  z,
  radius,
  shaftH,
  roofH,
  shaftMat,
  roofMat,
  corbelMat,
  darkMat,
  goldMat,
  hasClock = false,
  clockMat = null,
}) {
  const tower = new THREE.Group();
  tower.position.set(x, y, z);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.94, radius, shaftH, 18), shaftMat);
  shaft.position.y = shaftH * 0.5;
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  tower.add(shaft);

  if (corbelMat) {
    const corbel1 = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 1.04, radius * 0.98, 0.55, 18),
      corbelMat,
    );
    corbel1.position.y = shaftH - 1.2;
    tower.add(corbel1);
  }

  for (let i = 0; i < 6; i++) {
    const ang = (i * Math.PI) / 3;
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.35, 0.3), darkMat);
    win.position.set(Math.sin(ang) * (radius * 0.95), shaftH - 1.8, Math.cos(ang) * (radius * 0.95));
    win.rotation.y = ang;
    tower.add(win);
  }

  const roof = new THREE.Mesh(new THREE.ConeGeometry(radius * 1.24, roofH, 18), roofMat);
  roof.position.y = shaftH + roofH * 0.5 - 0.12;
  roof.castShadow = true;
  tower.add(roof);

  const topY = shaftH + roofH - 0.12;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 8), goldMat);
  ball.position.y = topY + 0.22;
  tower.add(ball);

  const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.07, 2.9, 6), darkMat);
  needle.position.y = topY + 1.65;
  tower.add(needle);

  const vane = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.45, 0.06), darkMat);
  vane.position.set(0.7, topY + 2.6, 0);
  tower.add(vane);

  if (hasClock && clockMat) {
    for (let f = 0; f < 4; f++) {
      const ang = (f * Math.PI) / 2;
      const frame = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.25, 14), darkMat);
      frame.rotation.x = Math.PI / 2;
      frame.rotation.z = ang;
      frame.position.set(Math.sin(ang) * (radius * 0.97), shaftH - 2.3, Math.cos(ang) * (radius * 0.97));
      tower.add(frame);

      const face = new THREE.Mesh(new THREE.CircleGeometry(0.92, 14), clockMat);
      face.position.set(Math.sin(ang) * (radius * 1.02), shaftH - 2.3, Math.cos(ang) * (radius * 1.02));
      face.rotation.y = ang;
      tower.add(face);
    }
  }

  return tower;
}

/**
 * Photo-accurate "Андерсенград" polished from Photo 5 (Ворота Андерсенграда со стороны ул. Солнечной)
 * + Wikimedia photos (andersen_1.jpg & andersen_2.jpg):
 * - Authentic mottled cobblestone/boulder-stone masonry on all towers, gate walls & fountain walls!
 * - Front "Ворота Андерсенграда": twin stout cobblestone round towers with bright red tiled conical roofs
 *   connected by a red-brick gatehouse bridge with loophole slits & arched entrance!
 * - Rectangular granite-rimmed shallow reflective fountain basin with stone waterfall cascade & warm brick plaza!
 * - Stepped inner fortress behind the pool: red-brick gallery with tiled roof, central cream-gabled Gothic hall,
 *   slim red-brick & stone towers with red/slate spires, and tall clock tower!
 */
function buildAndersengradComplex(buildingsList, sampler, redTileMat, emissiveMaterials) {
  const group = new THREE.Group();
  group.name = 'Andersengrad';

  let sumX = 0;
  let sumZ = 0;
  for (const b of buildingsList) {
    const c = centroidAndRadius(b.points);
    sumX += c.cx;
    sumZ += c.cz;
  }
  const cx = sumX / buildingsList.length;
  const cz = sumZ / buildingsList.length;
  const baseY = sampler.getLandElevation(cx, cz);

  const fortress = new THREE.Group();
  fortress.position.set(cx, baseY, cz);

  const cobbleTex = createCobblestoneTexture();
  cobbleTex.repeat.set(3, 2.5);
  const cobbleWallTex = createCobblestoneTexture();
  cobbleWallTex.repeat.set(6, 1);

  const cobblestoneMat = new THREE.MeshStandardMaterial({ map: cobbleTex, roughness: 0.9 });
  const cobbleLowWallMat = new THREE.MeshStandardMaterial({ map: cobbleWallTex, roughness: 0.92 });
  const redBrickMat = new THREE.MeshStandardMaterial({ color: 0xb6543f, roughness: 0.88 });
  const creamPlasterMat = new THREE.MeshStandardMaterial({ color: 0xe6decf, roughness: 0.85 });
  const corbelBrickMat = new THREE.MeshStandardMaterial({ color: 0xdad2c4, roughness: 0.86 });
  const slateShingleMat = new THREE.MeshStandardMaterial({ color: 0x515753, roughness: 0.84 });
  const darkGraniteMat = new THREE.MeshStandardMaterial({ color: 0x3b4045, roughness: 0.45, metalness: 0.2 });
  const darkIronMat = new THREE.MeshStandardMaterial({ color: 0x252a2f, roughness: 0.55, metalness: 0.45 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xdba94a, roughness: 0.28, metalness: 0.72 });
  const warmPavingMat = new THREE.MeshStandardMaterial({ color: 0xc9a992, roughness: 0.9 });
  const poolWaterMat = new THREE.MeshStandardMaterial({
    color: 0x79968c,
    roughness: 0.16,
    metalness: 0.25,
  });

  const clockMat = new THREE.MeshStandardMaterial({
    color: 0xfffdf5,
    emissive: new THREE.Color(0xffe096),
    emissiveIntensity: 0.15,
    roughness: 0.5,
  });
  const warmWinMat = new THREE.MeshStandardMaterial({
    color: 0x3a342f,
    emissive: new THREE.Color(0xffc96b),
    emissiveIntensity: 0.0,
    roughness: 0.4,
  });
  emissiveMaterials.push(
    { mat: clockMat, sunset: 0.6, night: 1.6 },
    { mat: warmWinMat, sunset: 0.6, night: 1.5 },
  );

  // 1. Warm cobblestone entrance plaza + stepped upper boulder terrace (Photo 5!)
  const plaza = new THREE.Mesh(new THREE.BoxGeometry(56, 0.8, 52), warmPavingMat);
  plaza.position.set(0, -0.1, 2);
  plaza.receiveShadow = true;
  fortress.add(plaza);

  const upperTerrace = new THREE.Mesh(new THREE.BoxGeometry(46, 2.2, 34), cobbleLowWallMat);
  upperTerrace.position.set(3, 1.1, -6);
  upperTerrace.receiveShadow = true;
  fortress.add(upperTerrace);

  // 2. Iconic Foreground Fountain Basin Pool with dark granite rim & cobblestone walls (Photo 5!)
  const poolW = 20;
  const poolD = 12;
  const poolX = -10;
  const poolZ = 17;

  const poolRim = new THREE.Mesh(new THREE.BoxGeometry(poolW + 1.4, 0.9, poolD + 1.4), darkGraniteMat);
  poolRim.position.set(poolX, 0.45, poolZ);
  poolRim.receiveShadow = true;
  fortress.add(poolRim);

  const poolWater = new THREE.Mesh(new THREE.BoxGeometry(poolW, 0.96, poolD), poolWaterMat);
  poolWater.position.set(poolX, 0.46, poolZ);
  fortress.add(poolWater);

  // Cobblestone perimeter low parapet wall along the right of the pool up to the Gate!
  const frontWall = new THREE.Mesh(new THREE.BoxGeometry(16, 1.8, 1.2), cobbleLowWallMat);
  frontWall.position.set(14, 1.1, 18.5);
  frontWall.castShadow = true;
  fortress.add(frontWall);

  // Mini stone waterfall cascade pouring into the pool from the upper terrace (Photo 5!)
  const cascade = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.6, 2.0), cobbleLowWallMat);
  cascade.position.set(poolX, 1.2, poolZ - poolD * 0.5 - 0.6);
  fortress.add(cascade);

  // 3. "Ворота Андерсенграда" — Twin stout cobblestone round gate towers + red-brick gatehouse bridge (Photo 5!)
  const gateGroup = new THREE.Group();
  gateGroup.position.set(6, 0.3, 16.5);

  // Left larger cobblestone gate tower sitting right at the corner of the pool!
  gateGroup.add(
    createMedievalTower({
      x: -4.2,
      y: 0,
      z: 0,
      radius: 3.1,
      shaftH: 7.4,
      roofH: 5.2,
      shaftMat: cobblestoneMat,
      roofMat: redTileMat,
      corbelMat: null,
      darkMat: darkIronMat,
      goldMat,
    }),
  );

  // Right slightly smaller cobblestone gate tower
  gateGroup.add(
    createMedievalTower({
      x: 4.0,
      y: 0,
      z: -0.6,
      radius: 2.5,
      shaftH: 6.4,
      roofH: 4.5,
      shaftMat: cobblestoneMat,
      roofMat: redTileMat,
      corbelMat: null,
      darkMat: darkIronMat,
      goldMat,
    }),
  );

  // Red-brick connecting gatehouse wall with 3 loophole slits, arched wooden portal & red-tile pitched roof!
  const gateBridge = new THREE.Mesh(new THREE.BoxGeometry(6.2, 5.2, 2.8), redBrickMat);
  gateBridge.position.set(-0.1, 2.6, -0.3);
  gateBridge.castShadow = true;
  gateGroup.add(gateBridge);

  const gateRoof = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 2.2, 6.6, 3), redTileMat);
  gateRoof.rotation.z = Math.PI / 2;
  gateRoof.position.set(-0.1, 5.9, -0.3);
  gateRoof.castShadow = true;
  gateGroup.add(gateRoof);

  const gateDoor = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3.0, 3.0), darkIronMat);
  gateDoor.position.set(-0.1, 1.5, -0.3);
  gateGroup.add(gateDoor);

  fortress.add(gateGroup);

  // 4. Inner Fortress Gallery Wall with bright-red tiled roof & arched stone niches (andersen_1.jpg)
  const buildGalleryWall = (wx, wz, len, rotY) => {
    const g = new THREE.Group();
    g.position.set(wx, 2.2, wz);
    g.rotation.y = rotY;

    const wall = new THREE.Mesh(new THREE.BoxGeometry(len, 4.0, 2.6), redBrickMat);
    wall.position.y = 2.0;
    wall.castShadow = true;
    g.add(wall);

    const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 2.3, len + 0.6, 3), redTileMat);
    roof.rotation.z = Math.PI / 2;
    roof.scale.set(1, 1, 1.2);
    roof.position.y = 4.7;
    roof.castShadow = true;
    g.add(roof);

    const numArches = Math.max(2, Math.floor(len / 5.5));
    for (let a = 0; a < numArches; a++) {
      const ax = -len * 0.5 + (a + 0.5) * (len / numArches);
      const archFrame = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.8, 0.45), cobblestoneMat);
      archFrame.position.set(ax, 1.4, 1.35);
      g.add(archFrame);
      const niche = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.2, 0.52), creamPlasterMat);
      niche.position.set(ax, 1.25, 1.38);
      g.add(niche);
    }
    return g;
  };

  fortress.add(buildGalleryWall(22, -6, 28, Math.PI / 2));
  fortress.add(buildGalleryWall(3, -20, 32, Math.PI));

  // 5. Central Steep-Gabled Medieval Gothic Hall (cream plaster gable + lancet windows + red-brick body)
  const hall = new THREE.Group();
  hall.position.set(4, 2.2, -5);

  const hallBody = new THREE.Mesh(new THREE.BoxGeometry(11.5, 7.6, 15.0), redBrickMat);
  hallBody.position.y = 3.8;
  hallBody.castShadow = true;
  hall.add(hallBody);

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-5.8, 0);
  gableShape.lineTo(5.8, 0);
  gableShape.lineTo(5.8, 7.6);
  gableShape.lineTo(0, 14.6);
  gableShape.lineTo(-5.8, 7.6);
  gableShape.closePath();

  const gableGeom = new THREE.ExtrudeGeometry(gableShape, { depth: 0.65, bevelEnabled: false });
  gableGeom.translate(0, 0, -0.32);

  for (const gz of [7.55, -7.55]) {
    const gFace = new THREE.Mesh(gableGeom, creamPlasterMat);
    gFace.position.z = gz;
    gFace.castShadow = true;
    hall.add(gFace);

    const zSign = gz > 0 ? 1 : -1;
    for (const wx of [-2.0, 0, 2.0]) {
      const hWin = wx === 0 ? 2.6 : 1.9;
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.8, hWin, 0.35), warmWinMat);
      win.position.set(wx, 9.6, gz + zSign * 0.32);
      hall.add(win);
    }
    const mainWin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 3.0, 0.35), warmWinMat);
    mainWin.position.set(0, 4.3, gz + zSign * 0.32);
    hall.add(mainWin);
  }

  const roofSlopeLen = Math.hypot(6.2, 7.4);
  const roofTilt = Math.atan2(7.4, 6.2);
  for (const side of [-1, 1]) {
    const plane = new THREE.Mesh(new THREE.BoxGeometry(roofSlopeLen, 0.42, 16.0), redTileMat);
    plane.position.set(side * 3.1, 11.2, 0);
    plane.rotation.z = -side * roofTilt;
    plane.castShadow = true;
    hall.add(plane);
  }
  fortress.add(hall);

  // 6. Upper Fortress Towers (alternating cobblestone + red brick, red tile + dark slate cones!)
  fortress.add(
    createMedievalTower({
      x: 21.5,
      y: 2.2,
      z: 7.5,
      radius: 2.4,
      shaftH: 9.8,
      roofH: 6.0,
      shaftMat: redBrickMat,
      roofMat: slateShingleMat,
      corbelMat: corbelBrickMat,
      darkMat: darkIronMat,
      goldMat,
    }),
  );

  fortress.add(
    createMedievalTower({
      x: -14.5,
      y: 2.2,
      z: -3.5,
      radius: 3.4,
      shaftH: 10.6,
      roofH: 6.4,
      shaftMat: cobblestoneMat,
      roofMat: redTileMat,
      corbelMat: null,
      darkMat: darkIronMat,
      goldMat,
    }),
  );

  // Tall Ратушная башня (Clock Tower)
  fortress.add(
    createMedievalTower({
      x: -8.5,
      y: 2.2,
      z: -18.5,
      radius: 3.0,
      shaftH: 13.8,
      roofH: 8.2,
      shaftMat: redBrickMat,
      roofMat: slateShingleMat,
      corbelMat: corbelBrickMat,
      darkMat: darkIronMat,
      goldMat,
      hasClock: true,
      clockMat,
    }),
  );

  fortress.add(
    createMedievalTower({
      x: 20.5,
      y: 2.2,
      z: -19.5,
      radius: 2.7,
      shaftH: 9.4,
      roofH: 5.8,
      shaftMat: cobblestoneMat,
      roofMat: redTileMat,
      corbelMat: null,
      darkMat: darkIronMat,
      goldMat,
    }),
  );

  group.add(fortress);
  return group;
}

function buildStationsAndPlatforms(stationBuildings, platforms, sampler, stationMat) {
  const group = new THREE.Group();
  group.name = 'StationsAndPlatforms';

  const roofMat = new THREE.MeshStandardMaterial({ color: 0x454f59, roughness: 0.72 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xc9c6be, roughness: 0.88 });
  const yellowTrimMat = new THREE.MeshLambertMaterial({ color: 0xe6be4a });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x4e6478, roughness: 0.55, metalness: 0.25 });

  const chimneyMat = new THREE.MeshStandardMaterial({ color: 0xd0ccc4, roughness: 0.9 });
  const rzdRedMat = new THREE.MeshStandardMaterial({ color: 0xcf2e2e, roughness: 0.65 });

  for (const b of stationBuildings) {
    const { cx, cz } = centroidAndRadius(b.points);
    const baseY = sampler.getLandElevation(cx, cz);
    // Authentic 1-story elongated historic Kalishche station (~5.4m walls + low 2.2m dark hipped roof + brick chimneys!)
    const h = 5.4;
    group.add(
      createCustomBuildingMesh(b.points, baseY, baseY - 3.0, h, stationMat, roofMat, {
        tileW: 13.5,
        tileH: 5.4,
        pitched: true,
        roofHeight: 2.2,
      }),
    );

    // Historic plastered brick chimneys rising from the station roof (seen in user's 2025 photo!)
    for (const off of [-6, 4]) {
      const chim = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.4, 0.9), chimneyMat);
      chim.position.set(cx + off * 0.4, baseY + h + 2.1, cz + off * 0.85);
      chim.castShadow = true;
      group.add(chim);
    }

    // Adjacent RZD passenger platform slab with red/yellow safety strip & modern canopy
    const pfX = cx + 22;
    const pfZ = cz + 6;
    const pfY = sampler.getLandElevation(pfX, pfZ);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(5.5, 1.4, 95), concreteMat);
    slab.position.set(pfX, pfY + 0.7, pfZ);
    slab.rotation.y = -0.35;
    slab.castShadow = true;
    slab.receiveShadow = true;
    group.add(slab);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.35, 36), canopyMat);
    canopy.position.set(pfX, pfY + 4.4, pfZ);
    canopy.rotation.y = -0.35;
    canopy.castShadow = true;
    group.add(canopy);

    const rzdTrim = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.16, 36.2), rzdRedMat);
    rzdTrim.position.set(pfX, pfY + 4.25, pfZ);
    rzdTrim.rotation.y = -0.35;
    group.add(rzdTrim);
  }

  for (const pf of platforms || []) {
    if (!pf.points || pf.points.length < 2) continue;
    if (pf.is_poly && pf.points.length >= 3) {
      const { cx, cz } = centroidAndRadius(pf.points);
      const baseY = sampler.getLandElevation(cx, cz);
      group.add(
        createCustomBuildingMesh(pf.points, baseY, baseY - 1.5, 1.45, concreteMat, concreteMat, {
          pitched: false,
        }),
      );
    } else {
      const pts = pf.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (segLen < 1.0) continue;
        const mx = (a[0] + b[0]) * 0.5;
        const mz = (a[1] + b[1]) * 0.5;
        const my = sampler.getLandElevation(mx, mz);
        const angle = -Math.atan2(b[1] - a[1], b[0] - a[0]);

        const slab = new THREE.Mesh(new THREE.BoxGeometry(segLen, 1.4, 4.4), concreteMat);
        slab.position.set(mx, my + 0.7, mz);
        slab.rotation.y = angle;
        slab.castShadow = true;
        slab.receiveShadow = true;
        group.add(slab);

        const stripe = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.08, 0.35), yellowTrimMat);
        stripe.position.set(mx, my + 1.42, mz);
        stripe.rotation.y = angle;
        group.add(stripe);
      }
    }
  }

  return group;
}

/**
 * Red-brick Soviet postmodern facade texture for Мэрия (narrow vertical recessed window bays + upper slits).
 */
function createMeriaBrickMaterial() {
  const size = 512;
  const day = document.createElement('canvas');
  day.width = size;
  day.height = size;
  const dCtx = day.getContext('2d');

  const night = document.createElement('canvas');
  night.width = size;
  night.height = size;
  const nCtx = night.getContext('2d');

  // Rich warm terracotta red brick (#b0492e from Photo 2)
  dCtx.fillStyle = '#b0492e';
  dCtx.fillRect(0, 0, size, size);
  nCtx.fillStyle = '#000000';
  nCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 6) {
    const sh = (hashSeed(y, 9) - 0.5) * 14;
    dCtx.fillStyle = `rgb(${176 + sh}, ${73 + sh * 0.5}, ${46 + sh * 0.4})`;
    dCtx.fillRect(0, y, size, 4.5);
    dCtx.fillStyle = 'rgba(75, 25, 14, 0.16)';
    dCtx.fillRect(0, y + 4.5, size, 1.5);
  }

  // Row of small upper attic square slits (exact detail on Meria side wings!)
  for (let x = 20; x < size; x += 34) {
    dCtx.fillStyle = '#53271c';
    dCtx.fillRect(x, 42, 16, 20);
  }

  // Signature dense rhythmic narrow vertical window slots on 2nd-3rd floor band
  for (let x = 16; x < size; x += 32) {
    dCtx.fillStyle = '#6c2c1d';
    dCtx.fillRect(x - 2, 118, 18, 175);
    dCtx.fillStyle = '#475c6e';
    dCtx.fillRect(x, 124, 14, 164);
    dCtx.fillStyle = '#d6d4ce';
    dCtx.fillRect(x, 198, 14, 5);
    if (hashSeed(x, 17) > 0.42) {
      nCtx.fillStyle = '#ffda88';
      nCtx.fillRect(x + 2, 126, 10, 158);
    }
  }

  // Ground-floor light framed wide windows
  for (let x = 28; x < size; x += 112) {
    dCtx.fillStyle = '#ebe8e0';
    dCtx.fillRect(x - 4, 370, 72, 92);
    dCtx.fillStyle = '#4a5f70';
    dCtx.fillRect(x, 374, 64, 84);
    dCtx.fillStyle = '#ebe8e0';
    dCtx.fillRect(x + 30, 374, 4, 84);
    nCtx.fillStyle = '#ffe2a0';
    nCtx.fillRect(x + 3, 377, 58, 78);
  }

  const map = new THREE.CanvasTexture(day);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(night);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return new THREE.MeshStandardMaterial({
    map,
    emissive: new THREE.Color(0xffd57e),
    emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.86,
  });
}

/**
 * Coat of arms (герб Соснового Бора) circular plaque texture for the Мэрия pediment.
 */
function createSosnovyBorEmblemTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  // Circular white stone medallion frame
  ctx.fillStyle = '#ece9e1';
  ctx.beginPath();
  ctx.arc(128, 128, 122, 0, Math.PI * 2);
  ctx.fill();

  // Shield clipped circle: green upper-right (pine forest) + blue lower-left (Gulf of Finland) + silver diagonal wave
  ctx.save();
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = '#2d7a47';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#2366a8';
  ctx.beginPath();
  ctx.moveTo(0, 60);
  ctx.lineTo(200, 256);
  ctx.lineTo(0, 256);
  ctx.closePath();
  ctx.fill();

  // Silver diagonal stripe
  ctx.strokeStyle = '#edf2f7';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(30, 35);
  ctx.lineTo(225, 225);
  ctx.stroke();

  // Golden stylized fortress/tree emblem hint
  ctx.fillStyle = '#e8b948';
  ctx.fillRect(142, 68, 34, 46);
  ctx.restore();

  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Festive geometric stair balustrade banner texture for Мэрия front stairs (Photo 2).
 */
function createMeriaStairBannerTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f3f4f6';
  ctx.fillRect(0, 0, 512, 128);
  const cols = ['#2563eb', '#dc2626', '#60a5fa', '#f87171', '#1e40af'];
  for (let i = 0; i < 42; i++) {
    ctx.fillStyle = cols[i % cols.length];
    const x = (i * 19) % 512;
    const y = ((i * 37) % 100) + 10;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 22, y - 16);
    ctx.lineTo(x + 36, y + 6);
    ctx.lineTo(x + 14, y + 22);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Photo-accurate СКК «Энергетик» wing facade texture (Photo 1):
 * - Gray concrete lower plinth
 * - Deep red-brick piers alternating with tall vertical dark-glass windows
 * - Iconic royal-blue upper fascia banner ("ЛЕНИНГРАДСКАЯ АТОМНАЯ СТАНЦИЯ" / "РАБОТА И ПРИЗВАНИЕ")
 */
function createEnergetikWingMaterial(bannerText, isLeft) {
  const w = 1024;
  const h = 256;
  const day = document.createElement('canvas');
  day.width = w;
  day.height = h;
  const ctx = day.getContext('2d');

  const night = document.createElement('canvas');
  night.width = w;
  night.height = h;
  const nCtx = night.getContext('2d');
  nCtx.fillStyle = '#000000';
  nCtx.fillRect(0, 0, w, h);

  // Rich red brick background
  ctx.fillStyle = '#9c3e29';
  ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 6) {
    ctx.fillStyle = 'rgba(65, 22, 12, 0.16)';
    ctx.fillRect(0, y + 4.5, w, 1.5);
  }

  // Light gray concrete lower plinth
  ctx.fillStyle = '#b9b6ae';
  ctx.fillRect(0, h - 54, w, 54);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(0, h - 54, w, 4);

  // Royal-blue upper fascia banner (signature detail from Photo 1!)
  ctx.fillStyle = '#323a8f';
  ctx.fillRect(14, 14, w - 28, 56);
  // Subtle warm sunset accent box on one end of the banner
  if (isLeft) {
    const grad = ctx.createLinearGradient(w - 170, 14, w - 170, 70);
    grad.addColorStop(0, '#4f629c');
    grad.addColorStop(1, '#c97e68');
    ctx.fillStyle = grad;
    ctx.fillRect(w - 175, 16, 158, 52);
  } else {
    ctx.fillStyle = '#1f265c';
    ctx.fillRect(16, 16, 175, 52);
  }
  ctx.fillStyle = '#eef2ff';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(bannerText, isLeft ? w * 0.44 : w * 0.56, 43);

  // Rhythmic tall vertical dark-glass windows separated by red-brick piers (10 bays!)
  const bays = 10;
  const step = (w - 60) / bays;
  for (let i = 0; i < bays; i++) {
    const wx = 34 + i * step;
    const wy = 84;
    const ww = step * 0.56;
    const wh = 108;
    ctx.fillStyle = '#3c4c5c';
    ctx.fillRect(wx, wy, ww, wh);
    ctx.strokeStyle = '#d5d8dc';
    ctx.lineWidth = 3;
    ctx.strokeRect(wx, wy, ww, wh);
    ctx.fillStyle = '#d5d8dc';
    ctx.fillRect(wx, wy + wh * 0.65, ww, 3);
    ctx.fillRect(wx + ww * 0.48, wy, 2.5, wh);

    // Light-gray concrete pier base below each red-brick pilaster
    nCtx.fillStyle = '#ffe0a0';
    nCtx.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
  }

  const map = new THREE.CanvasTexture(day);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const emissiveMap = new THREE.CanvasTexture(night);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return new THREE.MeshStandardMaterial({
    map,
    emissive: new THREE.Color(0xffd68a),
    emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.82,
  });
}

/**
 * Glowing LED video screen texture on СКК «Энергетик» (right of central 3-arch portico in Photo 1!).
 */
function createLedScreenMaterial() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 256, 192);
  grad.addColorStop(0, '#f59e0b');
  grad.addColorStop(0.5, '#dc2626');
  grad.addColorStop(1, '#1d4ed8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 192);
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('СКК ЭНЕРГЕТИК', 128, 86);
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('СОСНОВЫЙ БОР', 128, 122);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.65,
    roughness: 0.25,
  });
}

/**
 * Photo-accurate 3D model of СКК «Энергетик» (Photo 1, Ленинградская ул., 11):
 * - Wide symmetrical red-brick wings with gray concrete plinths, tall vertical windows & royal-blue LAES banners
 * - Central light-gray/silver-white 3-arch entrance portico with gentle triangular gable peak & 3 entrance canopies
 * - Wide granite front stairs & glowing LED screen on the right of the portico
 */
function buildSkkEnergetik(b, sampler, emissiveMaterials) {
  const group = new THREE.Group();
  const { cx, cz } = centroidAndRadius(b.points);
  const baseY = sampler.getLandElevation(cx, cz);

  const skk = new THREE.Group();
  skk.position.set(cx, baseY, cz);
  // Front facade faces ENE (+0.917, -0.399) straight toward Ленинградская ул. & Мэрия
  skk.rotation.y = Math.atan2(0.917, -0.399);

  const redBrickMat = new THREE.MeshStandardMaterial({ color: 0x9c3e29, roughness: 0.88 });
  const lightPanelMat = new THREE.MeshStandardMaterial({ color: 0xd5d8dc, roughness: 0.58, metalness: 0.12 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xb6b4ad, roughness: 0.9 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x6f747a, roughness: 0.88 });
  const darkGlassMat = new THREE.MeshStandardMaterial({
    color: 0x2a3947,
    emissive: new THREE.Color(0xffd482),
    emissiveIntensity: 0.0,
    roughness: 0.25,
    metalness: 0.35,
  });

  const leftWingFrontMat = createEnergetikWingMaterial('ЛЕНИНГРАДСКАЯ АТОМНАЯ СТАНЦИЯ', true);
  const rightWingFrontMat = createEnergetikWingMaterial('РАБОТА И ПРИЗВАНИЕ', false);
  const ledMat = createLedScreenMaterial();

  emissiveMaterials.push(
    { mat: leftWingFrontMat, sunset: 0.55, night: 1.35 },
    { mat: rightWingFrontMat, sunset: 0.55, night: 1.35 },
    { mat: darkGlassMat, sunset: 0.65, night: 1.5 },
    { mat: ledMat, sunset: 0.95, night: 1.6 },
  );

  // 1. Foundation slab
  const foundation = new THREE.Mesh(new THREE.BoxGeometry(108, 3.0, 44), concreteMat);
  foundation.position.set(0, -1.4, -2);
  skk.add(foundation);

  // 2. Left & Right Red-Brick Sports Wings (each 36m wide x 10.5m tall x 36m deep)
  const wingW = 36;
  const wingH = 10.5;
  const wingD = 36;
  for (const side of [-1, 1]) {
    const frontMat = side < 0 ? leftWingFrontMat : rightWingFrontMat;
    const mats = [redBrickMat, redBrickMat, roofMat, roofMat, frontMat, redBrickMat];
    const wing = new THREE.Mesh(new THREE.BoxGeometry(wingW, wingH, wingD), mats);
    wing.position.set(side * 34, wingH * 0.5, 0);
    wing.castShadow = true;
    wing.receiveShadow = true;
    skk.add(wing);
  }

  // 3. Recessed central red-brick core connecting the two wings (34m wide x 11.2m tall)
  const centerCore = new THREE.Mesh(new THREE.BoxGeometry(34, 11.2, 30), redBrickMat);
  centerCore.position.set(0, 5.6, -2);
  centerCore.castShadow = true;
  centerCore.receiveShadow = true;
  skk.add(centerCore);

  // Lower glazed lobbies flanking the central 3-arch portico (light-gray frieze + vertical windows)
  for (const side of [-1, 1]) {
    const lobby = new THREE.Mesh(new THREE.BoxGeometry(9.5, 6.2, 7.5), redBrickMat);
    lobby.position.set(side * 12.2, 3.1, 14.5);
    skk.add(lobby);

    const fascia = new THREE.Mesh(new THREE.BoxGeometry(9.7, 1.5, 7.7), lightPanelMat);
    fascia.position.set(side * 12.2, 5.6, 14.5);
    skk.add(fascia);

    const winRow = new THREE.Mesh(new THREE.BoxGeometry(8.2, 3.6, 0.3), darkGlassMat);
    winRow.position.set(side * 12.2, 2.5, 18.25);
    skk.add(winRow);
  }

  // 4. Iconic Central 3-Arch Entrance Portico (light-gray paneled gable + 3 semicircular arches + brick piers!)
  const portico = new THREE.Group();
  portico.position.set(0, 0, 17.5);

  // 4 red-brick supporting piers forming 3 deep entry bays
  for (const px of [-7.5, -2.5, 2.5, 7.5]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(1.5, 10.6, 4.2), redBrickMat);
    pier.position.set(px, 5.3, 0);
    pier.castShadow = true;
    portico.add(pier);
  }

  // Recessed dark glass entry wall behind the piers
  const entryBack = new THREE.Mesh(new THREE.BoxGeometry(15.2, 10.2, 1.2), darkGlassMat);
  entryBack.position.set(0, 5.1, -1.8);
  portico.add(entryBack);

  // 3 light-gray horizontal entrance canopies above the doors (Photo 1!)
  for (const cxBay of [-5.0, 0, 5.0]) {
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.35, 2.6), lightPanelMat);
    canopy.position.set(cxBay, 5.4, 1.1);
    canopy.castShadow = true;
    portico.add(canopy);
  }

  // Signature light-gray paneled upper gable attic with 3 semicircular arch cutouts (Photo 1!)
  const atticShape = new THREE.Shape();
  atticShape.moveTo(-8.4, 8.2);
  atticShape.lineTo(-8.4, 13.0);
  atticShape.lineTo(-3.6, 13.0);
  atticShape.lineTo(0, 14.4); // gentle central triangular peak!
  atticShape.lineTo(3.6, 13.0);
  atticShape.lineTo(8.4, 13.0);
  atticShape.lineTo(8.4, 8.2);
  // Carve the 3 semicircular arches along the bottom edge (right -> center -> left)
  atticShape.lineTo(7.1, 8.2);
  atticShape.absarc(5.0, 8.2, 2.1, 0, Math.PI, false);
  atticShape.lineTo(2.1, 8.2);
  atticShape.absarc(0.0, 8.2, 2.1, 0, Math.PI, false);
  atticShape.lineTo(-2.9, 8.2);
  atticShape.absarc(-5.0, 8.2, 2.1, 0, Math.PI, false);
  atticShape.closePath();

  const atticGeom = new THREE.ExtrudeGeometry(atticShape, {
    depth: 4.5,
    bevelEnabled: false,
    curveSegments: 16,
  });
  atticGeom.translate(0, 0, -2.25);
  const atticMesh = new THREE.Mesh(atticGeom, lightPanelMat);
  atticMesh.castShadow = true;
  atticMesh.receiveShadow = true;
  portico.add(atticMesh);

  // Wide gray granite front staircase steps
  for (let s = 0; s < 4; s++) {
    const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(18.5 + s * 0.8, 0.35, 1.4), concreteMat);
    stepMesh.position.set(0, 0.9 - s * 0.28, 2.8 + s * 0.9);
    stepMesh.receiveShadow = true;
    portico.add(stepMesh);
  }

  skk.add(portico);

  // 5. Glowing LED Video Screen mounted to the right of the portico (Photo 1!)
  const ledFrame = new THREE.Mesh(
    new THREE.BoxGeometry(7.2, 5.4, 0.65),
    new THREE.MeshStandardMaterial({ color: 0x22272e, roughness: 0.5 }),
  );
  ledFrame.position.set(12.2, 9.6, 18.2);
  skk.add(ledFrame);

  const ledFace = new THREE.Mesh(new THREE.PlaneGeometry(6.7, 4.9), ledMat);
  ledFace.position.set(12.2, 9.6, 18.56);
  skk.add(ledFace);

  group.add(skk);
  return group;
}

/**
 * Photo-accurate 3D model of Мэрия (Photo 2, Ленинградская ул., 46):
 * Built DIRECTLY from its exact 37-vertex OSM diamond/rhombus polygon (x_loc -41..+41, z_loc -75..+33)!
 * - Real diamond/rhombus red-brick main building extruded from OSM b.points
 * - Two tall flanking central red-brick towers + TWIN GLASS GABLED ROOF LANTERN SKYLIGHTS on the front shoulders
 * - Monumental light-limestone central portico on 2 white columns with triangular pediment,
 *   Coat of Arms (герб Соснового Бора), Russian tricolor flag, panoramic glass hall,
 *   and sweeping symmetrical double ceremonial staircases aligned exactly to OSM front vertices (z_loc +23..+33)!
 */
function buildCityHallMeria(b, sampler, meriaBrickMat, emissiveMaterials) {
  const group = new THREE.Group();
  const { cx, cz } = centroidAndRadius(b.points);
  const baseY = sampler.getLandElevation(cx, cz);

  const redBrickSolidMat = new THREE.MeshStandardMaterial({ color: 0xb0482e, roughness: 0.87 });
  const limestoneMat = new THREE.MeshStandardMaterial({ color: 0xd8d3c8, roughness: 0.72 });
  const whiteColMat = new THREE.MeshStandardMaterial({ color: 0xf4f3ef, roughness: 0.62 });
  const graniteMat = new THREE.MeshStandardMaterial({ color: 0x7c7b78, roughness: 0.85 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x6f7379, roughness: 0.88 });
  const metalFrameMat = new THREE.MeshStandardMaterial({ color: 0x9aa4ae, roughness: 0.4, metalness: 0.55 });
  const glassHallMat = new THREE.MeshStandardMaterial({
    color: 0x5c809c,
    emissive: new THREE.Color(0xffda8c),
    emissiveIntensity: 0.0,
    roughness: 0.18,
    metalness: 0.38,
  });
  const stairBannerMat = new THREE.MeshStandardMaterial({
    map: createMeriaStairBannerTexture(),
    roughness: 0.75,
  });
  const emblemMat = new THREE.MeshStandardMaterial({
    map: createSosnovyBorEmblemTexture(),
    roughness: 0.45,
  });

  emissiveMaterials.push({ mat: glassHallMat, sunset: 0.7, night: 1.65 });

  // 1. EXACT REAL 37-VERTEX OSM RHOMBUS/DIAMOND BODY!
  // Clip off only the thin protruding front stair fingers (z_loc > 22.5) by using the real footprint at 11.6m
  const fx = -0.917;
  const fz = 0.399;
  const lxX = fz;
  const lxZ = -fx;
  const trimmedMainPts = b.points.map(([px, pz]) => {
    const dx = px - cx;
    const dz = pz - cz;
    const xl = dx * lxX + dz * lxZ;
    const zl = dx * fx + dz * fz;
    // Pull the narrow OSM stair tips (z_loc > 22.5) back cleanly to the main facade plane (z_loc = 22.2)
    // so our 3D portico & sweeping staircases sit cleanly without brick blocks covering the stairs!
    if (zl > 22.4) {
      const clampedZ = 22.2;
      return [cx + xl * lxX + clampedZ * fx, cz + xl * lxZ + clampedZ * fz];
    }
    return [px, pz];
  });

  group.add(
    createCustomBuildingMesh(trimmedMainPts, baseY, baseY - 3.5, 11.6, meriaBrickMat, roofMat, {
      tileW: 16,
      tileH: 11.6,
      pitched: false,
    }),
  );

  // 2. Front architectural ensemble aligned to exact OSM center & WSW front axis (-0.917, +0.399)
  const front = new THREE.Group();
  front.position.set(cx, baseY, cz);
  front.rotation.y = Math.atan2(fx, fz);

  // Two tall flanking red-brick central towers rising from the front shoulders of the rhombus (z_loc = 15..23)
  for (const side of [-1, 1]) {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(9.6, 15.8, 13.0), redBrickSolidMat);
    tower.position.set(side * 11.8, 7.9, 16.8);
    tower.castShadow = true;
    tower.receiveShadow = true;
    front.add(tower);

    // Vertical corner glass slit window
    const cornerWin = new THREE.Mesh(new THREE.BoxGeometry(1.4, 8.5, 1.4), glassHallMat);
    cornerWin.position.set(side * 16.2, 7.0, 22.8);
    front.add(cornerWin);

    // Iconic TWIN GLASS GABLED ROOF LANTERN SKYLIGHT on top of each tower (Photo 2!)
    const lantern = new THREE.Group();
    lantern.position.set(side * 8.4, 15.8, 18.6);

    const lBox = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.2, 4.2), glassHallMat);
    lBox.position.y = 1.1;
    lantern.add(lBox);

    const lRoof = new THREE.Mesh(new THREE.ConeGeometry(3.15, 2.8, 4), glassHallMat);
    lRoof.rotation.y = Math.PI / 4;
    lRoof.position.y = 3.6;
    lantern.add(lRoof);

    const lFrame = new THREE.Mesh(
      new THREE.BoxGeometry(4.35, 2.3, 4.35),
      new THREE.MeshBasicMaterial({ color: 0x9aa4ae, wireframe: true }),
    );
    lFrame.position.y = 1.15;
    lantern.add(lFrame);

    front.add(lantern);

    // Side ceremonial flagpoles
    const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 13, 6), metalFrameMat);
    sp.position.set(side * 33, 6.5, 17);
    front.add(sp);
  }

  // Recessed central panoramic glass hall wall behind the columns (z_loc = 22.4)
  const glassAtrium = new THREE.Mesh(new THREE.BoxGeometry(15.2, 13.5, 1.2), glassHallMat);
  glassAtrium.position.set(-0.3, 6.8, 22.4);
  front.add(glassAtrium);

  // Monumental Light-Limestone Portico on 2 towering white columns + pediment + Coat of Arms + Flag (z_loc = 29.8)
  const portico = new THREE.Group();
  portico.position.set(-0.3, 0, 29.8);

  for (const cxCol of [-6.4, 6.4]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.74, 11.2, 16), whiteColMat);
    col.position.set(cxCol, 6.6, 0);
    col.castShadow = true;
    portico.add(col);
  }

  const pedShape = new THREE.Shape();
  pedShape.moveTo(-7.5, 0);
  pedShape.lineTo(7.5, 0);
  pedShape.lineTo(7.5, 2.8);
  pedShape.lineTo(0, 5.4);
  pedShape.lineTo(-7.5, 2.8);
  pedShape.closePath();

  const pedGeom = new THREE.ExtrudeGeometry(pedShape, { depth: 3.2, bevelEnabled: false });
  pedGeom.translate(0, 0, -1.6);
  const pediment = new THREE.Mesh(pedGeom, limestoneMat);
  pediment.position.set(0, 11.6, -0.5);
  pediment.castShadow = true;
  pediment.receiveShadow = true;
  portico.add(pediment);

  // Round Coat of Arms (герб Соснового Бора)
  const emblem = new THREE.Mesh(new THREE.CircleGeometry(1.45, 20), emblemMat);
  emblem.position.set(0, 14.3, 1.15);
  portico.add(emblem);

  // Russian tricolor flagpole
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 5.2, 6), metalFrameMat);
  pole.position.set(0, 19.4, 0);
  portico.add(pole);

  const flagCols = [0xffffff, 0x1c57a8, 0xd4352c];
  for (let f = 0; f < 3; f++) {
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 0.52, 0.08),
      new THREE.MeshLambertMaterial({ color: flagCols[f] }),
    );
    stripe.position.set(1.3, 21.6 - f * 0.52, 0);
    portico.add(stripe);
  }

  // Central podium & sweeping symmetrical double ceremonial staircases matching OSM stair tips (z_loc 29..33.5)
  const podium = new THREE.Mesh(new THREE.BoxGeometry(14.4, 4.6, 6.8), stairBannerMat);
  podium.position.set(0, 2.3, -2.0);
  podium.castShadow = true;
  portico.add(podium);

  for (const side of [-1, 1]) {
    const rampShape = new THREE.Shape();
    rampShape.moveTo(0, 0);
    rampShape.lineTo(13.0, 0);
    rampShape.lineTo(0, 4.9);
    rampShape.closePath();

    const rampGeom = new THREE.ExtrudeGeometry(rampShape, { depth: 3.4, bevelEnabled: false });
    rampGeom.translate(0, 0, -1.7);
    const ramp = new THREE.Mesh(rampGeom, stairBannerMat);
    ramp.position.set(side * 7.2, 0.8, 0.0);
    if (side < 0) ramp.scale.x = -1;
    ramp.castShadow = true;
    portico.add(ramp);
  }

  for (let s = 0; s < 4; s++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(41 + s * 1.2, 0.35, 1.4), graniteMat);
    step.position.set(0, 1.0 - s * 0.28, 2.0 + s * 1.0);
    step.receiveShadow = true;
    portico.add(step);
  }

  front.add(portico);
  group.add(front);
  return group;
}

/**
 * Photo-accurate TRC "Galaktika" (ТРЦ «Галактика», ул. Солнечная 12 — built from Photo 1!):
 * - Sleek 3-story panoramic curved blue-sky reflective glass rotunda cylinder (R=20.8m) facing DK Stroitel & Solnechnaya St
 * - Overhanging circular silver ground-floor colonnade canopy (R=24.4m), beige stone plinth, warm shopfronts & "Шавуха 24" kiosk
 * - Mid-level curved signage ribbon: Rieker, БУКВОЕД, ROSTIC'S, Улыбка радуги
 * - Top silver frieze with green Перекрёсток logos + glowing golden crescent-orbit emblem & bold 3D letters "ГАЛАКТИКА"
 * - Rear silver-blue main mall hall + red-and-beige gridded brick pedestrian plaza!
 */
function createGalaktikaRotundaGlassTexture() {
  const w = 1024;
  const h = 512;
  const day = document.createElement('canvas');
  day.width = w;
  day.height = h;
  const ctx = day.getContext('2d');

  const night = document.createElement('canvas');
  night.width = w;
  night.height = h;
  const nCtx = night.getContext('2d');
  nCtx.fillStyle = '#060a10';
  nCtx.fillRect(0, 0, w, h);

  // 1. Top brushed-silver metallic frieze crown (y: 0..64)
  const friezeGrad = ctx.createLinearGradient(0, 0, 0, 64);
  friezeGrad.addColorStop(0, '#cfd7e0');
  friezeGrad.addColorStop(1, '#aeb8c4');
  ctx.fillStyle = friezeGrad;
  ctx.fillRect(0, 0, w, 64);
  ctx.fillStyle = '#6c7682';
  ctx.fillRect(0, 62, w, 3);

  // Green "Перекрёсток" supermarket logos on left & right of top frieze
  for (const px of [150, 874]) {
    ctx.fillStyle = '#1b8a3d';
    ctx.font = 'bold 21px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Перекрёсток 🍀', px, 40);
    nCtx.fillStyle = '#34d058';
    nCtx.font = 'bold 21px sans-serif';
    nCtx.textAlign = 'center';
    nCtx.fillText('Перекрёсток', px, 40);
  }

  // 2. Two upper panoramic curved sky-blue reflective glass curtain-wall tiers (y: 65..205 and y: 255..375)
  const glassGrad = ctx.createLinearGradient(0, 65, 0, 375);
  glassGrad.addColorStop(0, '#6c96c2');
  glassGrad.addColorStop(0.45, '#8cb2d6');
  glassGrad.addColorStop(0.55, '#789ec4');
  glassGrad.addColorStop(1, '#557291');
  ctx.fillStyle = glassGrad;
  ctx.fillRect(0, 65, w, 310);

  // Subtle sky/cloud reflection diagonal sheen + warm lit interior mall glow at night
  ctx.fillStyle = 'rgba(235, 246, 255, 0.2)';
  ctx.beginPath();
  ctx.moveTo(140, 65);
  ctx.lineTo(390, 65);
  ctx.lineTo(270, 375);
  ctx.lineTo(60, 375);
  ctx.closePath();
  ctx.fill();

  // Crisp silver aluminum curtain-wall mullion grid (24 columns x 4 rows)
  const cols = 24;
  const colW = w / cols;
  for (let c = 0; c < cols; c++) {
    const x = Math.round(c * colW);
    ctx.fillStyle = 'rgba(218, 226, 235, 0.72)';
    ctx.fillRect(x, 65, 3, 310);

    // Night interior warm golden shop windows
    if ((c * 7) % 5 !== 0) {
      nCtx.fillStyle = c % 2 === 0 ? '#ffd88a' : '#ffe9b5';
      nCtx.fillRect(x + 6, 76, colW - 10, 118);
    }
    if ((c * 3 + 1) % 4 !== 0) {
      nCtx.fillStyle = '#ffd078';
      nCtx.fillRect(x + 6, 264, colW - 10, 102);
    }
  }
  for (const hy of [132, 203, 256, 316, 373]) {
    ctx.fillStyle = '#b9c3ce';
    ctx.fillRect(0, hy, w, 4);
  }

  // 3. Signature middle signage band (y: 205..256) between 2nd & 3rd glass tiers (exact brands from Photo 1!)
  ctx.fillStyle = '#9aa5b2';
  ctx.fillRect(0, 205, w, 51);

  // Left: red RIEKER sign
  ctx.fillStyle = '#c82b24';
  ctx.fillRect(108, 213, 138, 34);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('RIEKER', 177, 237);
  nCtx.fillStyle = '#ff4b3e';
  nCtx.fillRect(112, 216, 130, 28);

  // Center-Left: black & white/red "БУКВОЕД" sign!
  ctx.fillStyle = '#1c2026';
  ctx.fillRect(284, 211, 205, 38);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('БУКВО', 420, 238);
  ctx.fillStyle = '#e0312b';
  ctx.textAlign = 'left';
  ctx.fillText('ед', 423, 238);
  nCtx.fillStyle = '#ffffff';
  nCtx.font = 'bold 24px sans-serif';
  nCtx.textAlign = 'center';
  nCtx.fillText('БУКВОЕД', 386, 238);

  // Center-Right: iconic red & white "ROSTIC'S" sign!
  ctx.fillStyle = '#eef2f6';
  ctx.fillRect(528, 211, 224, 38);
  ctx.fillStyle = '#d6232a';
  ctx.fillRect(536, 216, 28, 28);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('R', 550, 237);
  ctx.fillStyle = '#d6232a';
  ctx.font = '900 26px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText("ROSTIC'S", 574, 239);
  nCtx.fillStyle = '#ff3b3f';
  nCtx.font = '900 26px sans-serif';
  nCtx.fillText("ROSTIC'S", 574, 239);

  // Right: colorful "Улыбка радуги" sign
  ctx.fillStyle = '#d92b6b';
  ctx.fillRect(786, 213, 140, 34);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Улыбка радуги', 856, 235);
  nCtx.fillStyle = '#ff5c99';
  nCtx.fillRect(790, 216, 132, 28);

  // 4. Ground-floor dark-bronze shopfronts + warm beige stone plinth (y: 375..512)
  ctx.fillStyle = '#332b24';
  ctx.fillRect(0, 375, w, 102);
  for (let c = 0; c < cols; c++) {
    const x = Math.round(c * colW);
    ctx.fillStyle = '#6e5c49';
    ctx.fillRect(x, 375, 4, 102);
    nCtx.fillStyle = '#ffcf7d';
    nCtx.fillRect(x + 6, 388, colW - 12, 82);
  }
  // Orange "ОПТИКА" ground-floor sign on left
  ctx.fillStyle = '#ea580c';
  ctx.fillRect(140, 386, 98, 22);
  ctx.fillStyle = '#fff7ed';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ОПТИКА', 189, 401);

  // Beige brick/stone plinth at bottom
  ctx.fillStyle = '#d4c19c';
  ctx.fillRect(0, 477, w, 35);

  const map = new THREE.CanvasTexture(day);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const emissiveMap = new THREE.CanvasTexture(night);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return new THREE.MeshStandardMaterial({
    map,
    emissive: new THREE.Color(0xffe29a),
    emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.24,
    metalness: 0.35,
  });
}

function createGalaktikaCrownLogoTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 160);

  // Sweeping golden crescent-orbit ring + row of 7 golden stars above "ГАЛАКТИКА" (exact emblem from Photo 1!)
  ctx.strokeStyle = '#e5b82e';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.ellipse(256, 86, 232, 54, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#f8cf40';
  for (let s = -3; s <= 3; s++) {
    ctx.beginPath();
    ctx.arc(256 + s * 22, 24, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bold 3D golden "ГАЛАКТИКА" lettering
  ctx.font = '900 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#5c4208';
  ctx.strokeText('ГАЛАКТИКА', 256, 80);
  ctx.fillStyle = '#fbd244';
  ctx.fillText('ГАЛАКТИКА', 256, 80);

  ctx.font = 'bold 17px sans-serif';
  ctx.strokeStyle = '#3d2c05';
  ctx.lineWidth = 4;
  ctx.strokeText('торгово-развлекательный комплекс', 256, 122);
  ctx.fillStyle = '#f4c838';
  ctx.fillText('торгово-развлекательный комплекс', 256, 122);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function buildGalaktikaMall(b, sampler, galaxyRearMat, emissiveMaterials) {
  const group = new THREE.Group();
  group.name = 'GalaktikaMall';

  const { cx, cz } = centroidAndRadius(b.points);
  const baseY = sampler.getLandElevation(cx, cz);
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x67707b, roughness: 0.85 });
  const silverMetalMat = new THREE.MeshStandardMaterial({ color: 0xc2cad4, roughness: 0.42, metalness: 0.45 });
  const darkPillarMat = new THREE.MeshStandardMaterial({ color: 0x2c333d, roughness: 0.55, metalness: 0.35 });

  // 1. Rear main shopping mall hall on exact OSM footprint (13.6m tall)
  group.add(
    createCustomBuildingMesh(b.points, baseY, baseY - 3.5, 13.6, galaxyRearMat, roofMat, {
      tileW: 14,
      tileH: 13.6,
      pitched: false,
    }),
  );

  // 2. Signature 3-story Panoramic Curved Glass Rotunda Drum at (79.5, -671.0) facing DK Stroitel & Solnechnaya St!
  const rx = 79.5;
  const rz = -671.0;
  const ry = sampler.getLandElevation(rx, rz);
  const rotunda = new THREE.Group();
  rotunda.position.set(rx, ry, rz);
  rotunda.rotation.y = Math.atan2(0.84, 0.54); // faces SE across the brick plaza toward Solnechnaya St & DK Stroitel

  const R = 20.9;
  const H = 15.0;
  const rotundaGlassMat = createGalaktikaRotundaGlassTexture();
  emissiveMaterials.push({ mat: rotundaGlassMat, sunset: 0.75, night: 1.7 });

  // Solid roof & foundation core of the rotunda
  const coreDrum = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.15, R - 0.15, H + 3.0, 36), roofMat);
  coreDrum.position.y = H * 0.5 - 1.5;
  coreDrum.castShadow = true;
  coreDrum.receiveShadow = true;
  rotunda.add(coreDrum);

  // Panoramic curved glass curtain-wall shell wrapping the front 220° arc (-0.61π .. +0.61π -> reads left-to-right!)
  const glassArc = new THREE.Mesh(
    new THREE.CylinderGeometry(R, R, H, 40, 1, true, -Math.PI * 0.61, Math.PI * 1.22),
    rotundaGlassMat,
  );
  glassArc.position.y = H * 0.5;
  rotunda.add(glassArc);

  // Overhanging circular ground-floor silver canopy colonnade (R = 24.5m at y = 4.2m)
  const canopy = new THREE.Mesh(
    new THREE.CylinderGeometry(R + 0.3, R + 3.7, 0.55, 36, 1, false, -Math.PI * 0.58, Math.PI * 1.16),
    silverMetalMat,
  );
  canopy.position.y = 4.25;
  canopy.castShadow = true;
  rotunda.add(canopy);

  // Slender colonnade support pillars under the circular canopy rim
  for (let i = -5; i <= 5; i++) {
    const ang = (i / 5) * Math.PI * 0.54;
    const px = Math.sin(ang) * (R + 3.1);
    const pz = Math.cos(ang) * (R + 3.1);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 4.1, 8), darkPillarMat);
    col.position.set(px, 2.05, pz);
    rotunda.add(col);
  }

  // Little brown wooden streetfood pavilion ("Шавуха 24") on the right front edge of the canopy (seen in Photo 1!)
  const kioskMat = new THREE.MeshStandardMaterial({ color: 0x6b4e38, roughness: 0.82 });
  const kiosk = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.1, 3.6), kioskMat);
  kiosk.position.set(9.5, 1.55, R + 3.8);
  kiosk.rotation.y = -0.35;
  kiosk.castShadow = true;
  rotunda.add(kiosk);

  // Rooftop Golden Crescent-Orbit Emblem + Bold 3D "ГАЛАКТИКА" Sign crowning the rotunda!
  const crownTex = createGalaktikaCrownLogoTexture();
  const crownMat = new THREE.MeshStandardMaterial({
    map: crownTex,
    transparent: true,
    alphaTest: 0.12,
    emissive: new THREE.Color(0xffcf40),
    emissiveMap: crownTex,
    emissiveIntensity: 0.2,
    roughness: 0.3,
    side: THREE.DoubleSide,
  });
  emissiveMaterials.push({ mat: crownMat, sunset: 1.15, night: 2.3 });

  const crownSign = new THREE.Mesh(
    new THREE.CylinderGeometry(R + 0.35, R + 0.35, 4.2, 24, 1, true, -Math.PI * 0.26, Math.PI * 0.52),
    crownMat,
  );
  crownSign.position.y = H + 0.65;
  rotunda.add(crownSign);

  // Warm terracotta-and-beige gridded brick pedestrian plaza apron in front of Galaktika (Photo 1 foreground!)
  const plazaCanvas = document.createElement('canvas');
  plazaCanvas.width = 128;
  plazaCanvas.height = 128;
  const pCtx = plazaCanvas.getContext('2d');
  pCtx.fillStyle = '#c8b29b';
  pCtx.fillRect(0, 0, 128, 128);
  pCtx.strokeStyle = '#a86b56';
  pCtx.lineWidth = 10;
  pCtx.strokeRect(0, 0, 128, 128);
  const plazaTex = new THREE.CanvasTexture(plazaCanvas);
  plazaTex.wrapS = plazaTex.wrapT = THREE.RepeatWrapping;
  plazaTex.repeat.set(9, 6);
  plazaTex.colorSpace = THREE.SRGBColorSpace;
  const plazaMesh = new THREE.Mesh(
    new THREE.BoxGeometry(58, 0.08, 34),
    new THREE.MeshStandardMaterial({ map: plazaTex, roughness: 0.92 }),
  );
  plazaMesh.position.set(0, 0.04, R + 15.0);
  plazaMesh.receiveShadow = true;
  rotunda.add(plazaMesh);

  group.add(rotunda);
  return group;
}

/**
 * Photo-accurate Palace of Culture "Stroitel" (ДК «Строитель», ул. Солнечная 19 — Photo 2)
 * + Iconic Cascading Night-Illuminated Fountain in the pine park (Photo 3!):
 * - Warm travertine-limestone 2-story modernist facade with rhythmic vertical stone pilasters & tall blue-reflective windows
 * - Sculpted silver-aluminum modernist bas-relief entrance marquee (theatrical masks & flowing waves!), glass entrance,
 *   wide steps, black-granite ramp & flowerbed terrace, and 3 white flagpoles on the left
 * - Rooftop "ДВОРЕЦ КУЛЬТУРЫ «СТРОИТЕЛЬ»" sign that glows bright cyan-blue (#33d6ff) at night (Photo 3!)
 * - Taller light-gray stage fly-tower hall at the right/southern end (Photo 2!)
 * - Sinuous S-curved stepped cascading fountain at (159, -560.5) with glowing white LED step borders &
 *   4 tall foaming vertical water jets glowing vivid emerald-green & gold at night (Photo 3!)
 */
function createDkStroitelPilasterMaterial() {
  const w = 256;
  const h = 256;
  const day = document.createElement('canvas');
  day.width = w;
  day.height = h;
  const ctx = day.getContext('2d');

  const night = document.createElement('canvas');
  night.width = w;
  night.height = h;
  const nCtx = night.getContext('2d');
  nCtx.fillStyle = '#07090d';
  nCtx.fillRect(0, 0, w, h);

  // Warm Soviet travertine / limestone cladding
  ctx.fillStyle = '#d7d1c3';
  ctx.fillRect(0, 0, w, h);

  // Dark slate parapet coping at roofline
  ctx.fillStyle = '#363b42';
  ctx.fillRect(0, 0, w, 7);

  // 4 rhythmic vertical projecting stone pilasters per tile
  const bays = 4;
  const bayW = w / bays;
  for (let b = 0; b < bays; b++) {
    const bx = Math.round(b * bayW);
    // Projecting limestone pilaster + shadow edge
    ctx.fillStyle = '#e3ded1';
    ctx.fillRect(bx, 7, 13, h - 7);
    ctx.fillStyle = 'rgba(70, 65, 55, 0.22)';
    ctx.fillRect(bx + 13, 7, 3, h - 7);

    const wx = bx + 17;
    const ww = bayW - 21;

    // Tall 2nd-floor foyer window (reflecting blue sky by day, glowing warm amber at night in Photo 3!)
    const winGrad = ctx.createLinearGradient(0, 26, 0, 128);
    winGrad.addColorStop(0, '#5579a1');
    winGrad.addColorStop(1, '#7a9ec2');
    ctx.fillStyle = winGrad;
    ctx.fillRect(wx, 26, ww, 102);
    // White aluminum window mullions (3 panes)
    ctx.fillStyle = '#e8e6df';
    ctx.fillRect(wx, 26, ww, 3);
    ctx.fillRect(wx + Math.round(ww * 0.33), 26, 2, 102);
    ctx.fillRect(wx + Math.round(ww * 0.66), 26, 2, 102);

    // 1st-floor tall window with light curtains behind glass
    ctx.fillStyle = '#75827d';
    ctx.fillRect(wx, 152, ww, 84);
    ctx.fillStyle = '#e8e6df';
    ctx.fillRect(wx + Math.round(ww * 0.33), 152, 2, 84);
    ctx.fillRect(wx + Math.round(ww * 0.66), 152, 2, 84);

    // Warm golden interior evening illumination (matches Photo 3!)
    nCtx.fillStyle = '#ffd385';
    nCtx.fillRect(wx + 2, 30, ww - 4, 94);
    nCtx.fillStyle = '#ffbe66';
    nCtx.fillRect(wx + 2, 156, ww - 4, 76);
  }

  const map = new THREE.CanvasTexture(day);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const emissiveMap = new THREE.CanvasTexture(night);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return new THREE.MeshStandardMaterial({
    map,
    emissive: new THREE.Color(0xffcf78),
    emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.72,
  });
}

function createDkBasReliefMarqueeTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d');

  // Sculpted cast-aluminum Soviet modernist bas-relief frieze (waves, trumpets & theatrical masks!)
  const g = ctx.createLinearGradient(0, 0, 0, 96);
  g.addColorStop(0, '#c8ccd0');
  g.addColorStop(0.5, '#92979e');
  g.addColorStop(1, '#5d6269');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 96);

  // Flowing sculptural metallic relief swirls & masks
  for (let i = 0; i < 11; i++) {
    const cx = 28 + i * 45;
    const cy = 48 + Math.sin(i * 1.4) * 10;
    ctx.fillStyle = i % 2 === 0 ? '#e3e6ea' : '#737880';
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3c4046';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx - 4, cy - 3, 14, 0.2, Math.PI * 1.5);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.55 });
}

function createDkRoofSignTexture() {
  const day = document.createElement('canvas');
  day.width = 1024;
  day.height = 96;
  const ctx = day.getContext('2d');
  ctx.clearRect(0, 0, 1024, 96);

  ctx.font = '900 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(35, 55, 75, 0.65)';
  ctx.strokeText('ДВОРЕЦ КУЛЬТУРЫ «СТРОИТЕЛЬ»', 512, 54);
  ctx.fillStyle = '#eef6fc';
  ctx.fillText('ДВОРЕЦ КУЛЬТУРЫ «СТРОИТЕЛЬ»', 512, 54);

  const tex = new THREE.CanvasTexture(day);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function buildDkStroitelAndFountain(b, sampler, emissiveMaterials) {
  const group = new THREE.Group();
  group.name = 'DKStroitelAndFountain';

  const { cx, cz } = centroidAndRadius(b.points);
  const baseY = sampler.getLandElevation(cx, cz);

  const dkMat = createDkStroitelPilasterMaterial();
  emissiveMaterials.push({ mat: dkMat, sunset: 0.65, night: 1.55 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x5c636b, roughness: 0.88 });
  const stageWhiteMat = new THREE.MeshStandardMaterial({ color: 0xe2e0d8, roughness: 0.82 });
  const blackGraniteMat = new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.48, metalness: 0.2 });
  const concreteStepMat = new THREE.MeshStandardMaterial({ color: 0xc8c5bc, roughness: 0.88 });
  const marqueeMat = createDkBasReliefMarqueeTexture();

  // 1. Main 2-story modernist Palace of Culture on exact 18-vertex OSM footprint (11.2m tall)
  const mainH = 11.2;
  group.add(
    createCustomBuildingMesh(b.points, baseY, baseY - 3.5, mainH, dkMat, roofMat, {
      tileW: 16.0,
      tileH: mainH,
      pitched: false,
    }),
  );

  // 2. Taller light-gray windowless stage fly-tower hall on the southern end (right side of Photo 2!)
  const stageBox = new THREE.Mesh(new THREE.BoxGeometry(27.0, 14.4, 21.0), stageWhiteMat);
  stageBox.position.set(234.0, baseY + 7.2, -540.5);
  stageBox.rotation.y = -Math.atan2(0.2448, 0.9696);
  stageBox.castShadow = true;
  stageBox.receiveShadow = true;
  group.add(stageBox);

  // 3. Foyer entrance assembly along the 71m Western front facade facing the Fountain:
  // pNorth (viewer's LEFT) = [189.27, -615.1] -> pMid = [196.16, -587.8] -> pSouth (viewer's RIGHT) = [206.63, -546.33]
  const unitRx = 0.2448;
  const unitRz = 0.9696;
  const nx = -0.9696;
  const nz = 0.2448;
  const faceAngle = Math.atan2(nx, nz); // local +Z faces Fountain; local +X is viewer's RIGHT!

  const foyerX = 189.27 + unitRx * 14.1; // ~192.72
  const foyerZ = -615.1 + unitRz * 14.1; // ~-601.42
  const foyerY = sampler.getLandElevation(foyerX, foyerZ);

  const front = new THREE.Group();
  front.position.set(foyerX, foyerY, foyerZ);
  front.rotation.y = faceAngle;

  // Sculpted silver-aluminum modernist bas-relief entrance marquee (16.5m wide, projecting +3.4m!)
  const marquee = new THREE.Mesh(new THREE.BoxGeometry(16.6, 1.45, 3.5), marqueeMat);
  marquee.position.set(0, 4.45, 1.75);
  marquee.castShadow = true;
  front.add(marquee);

  // White foyer support columns + glazed entrance doors + poster boards under the marquee
  const whiteColMat = new THREE.MeshStandardMaterial({ color: 0xebe9e2, roughness: 0.7 });
  for (const px of [-6.8, 6.8]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.85, 4.2, 0.85), whiteColMat);
    col.position.set(px, 2.1, 2.6);
    front.add(col);
  }
  const glassDoors = new THREE.Mesh(
    new THREE.BoxGeometry(12.6, 3.8, 0.4),
    new THREE.MeshStandardMaterial({ color: 0x2b3846, roughness: 0.25, metalness: 0.4 }),
  );
  glassDoors.position.set(0, 2.0, 0.35);
  front.add(glassDoors);

  // Wide concrete entrance stairs + black-granite flowerbed terraces & left accessibility ramp (Photo 2!)
  const steps = new THREE.Mesh(new THREE.BoxGeometry(14.8, 0.7, 4.2), concreteStepMat);
  steps.position.set(0, 0.35, 2.4);
  steps.receiveShadow = true;
  const leftTerrace = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.9, 4.8), blackGraniteMat);
  leftTerrace.position.set(-12.5, 0.45, 2.5);
  const rightTerrace = new THREE.Mesh(new THREE.BoxGeometry(42.0, 0.85, 3.6), blackGraniteMat);
  rightTerrace.position.set(28.5, 0.42, 1.9);
  front.add(steps, leftTerrace, rightTerrace);

  // Three tall white flagpoles on the lawn to the left of DK Stroitel (seen at far left of Photo 2!)
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xe2e6ec, roughness: 0.4, metalness: 0.5 });
  const flagMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7, side: THREE.DoubleSide });
  for (let fi = 0; fi < 3; fi++) {
    const fx = -21.5 - fi * 3.2;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, 12.5, 6), poleMat);
    pole.position.set(fx, 6.25, 3.5);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.25), flagMat);
    flag.position.set(fx + 1.05, 11.6, 3.5);
    front.add(pole, flag);
  }

  // Rooftop "ДВОРЕЦ КУЛЬТУРЫ «СТРОИТЕЛЬ»" neon sign (white by day, vivid cyan-blue #29d8ff at night — Photo 3!)
  const signTex = createDkRoofSignTexture();
  const signMat = new THREE.MeshStandardMaterial({
    map: signTex,
    transparent: true,
    alphaTest: 0.12,
    emissive: new THREE.Color(0x1fd4ff),
    emissiveMap: signTex,
    emissiveIntensity: 0.15,
    roughness: 0.3,
    side: THREE.DoubleSide,
  });
  emissiveMaterials.push({ mat: signMat, sunset: 1.4, night: 2.9 });
  const roofSign = new THREE.Mesh(new THREE.PlaneGeometry(21.5, 2.1), signMat);
  roofSign.position.set(0, mainH + 1.05, 0.35);
  front.add(roofSign);

  group.add(front);

  // 4. RECONSTRUCTED ARCHITECTURAL FOUNTAIN in the pine grove opposite DK Stroitel (2023 M4 design + Photo 3!)
  // Built directly on the real L-shaped OSM fountain polygon with flush dark-granite coping,
  // shallow mirror-smooth stepped water sheets, continuous curved white LED tubes, historic Baltic granite boulders,
  // and multi-layered textured foaming spray plumes glowing emerald-green & gold at night!
  const ftnX = 158.4;
  const ftnZ = -560.5;
  const ftnY = sampler.getLandElevation(ftnX, ftnZ);

  const fountain = new THREE.Group();
  fountain.position.set(ftnX, ftnY, ftnZ);

  // Exact L-shaped OSM basin vertices converted to local (dx, dz) around (ftnX, ftnZ)
  const basinWorldPts = [
    [146.39, -570.74],
    [148.53, -546.79],
    [170.14, -550.63],
    [169.08, -560.69],
    [158.59, -560.69],
    [157.86, -573.79],
  ];
  const toShapeXY = (wx, wz) => [wx - ftnX, -(wz - ftnZ)];

  // Low paved granite promenade apron around the L-shaped fountain (cleanly masks terrain canvas water)
  const apronPts = [
    [144.4, -572.6],
    [146.6, -544.8],
    [172.1, -548.8],
    [171.0, -562.5],
    [160.3, -562.5],
    [159.6, -575.6],
  ];
  const apronShape = new THREE.Shape();
  apronPts.forEach(([wx, wz], idx) => {
    const [sx, sy] = toShapeXY(wx, wz);
    if (idx === 0) apronShape.moveTo(sx, sy);
    else apronShape.lineTo(sx, sy);
  });
  apronShape.closePath();
  const apronGeom = new THREE.ExtrudeGeometry(apronShape, { depth: 0.14, bevelEnabled: false });
  apronGeom.rotateX(-Math.PI / 2);
  const ftnPlazaMat = new THREE.MeshStandardMaterial({ color: 0x676d74, roughness: 0.86 });
  const apronMesh = new THREE.Mesh(apronGeom, ftnPlazaMat);
  apronMesh.position.y = 0.02;
  apronMesh.receiveShadow = true;
  fountain.add(apronMesh);

  // Flush dark Karelian-granite L-shaped coping rim (low 0.28m architectural curb, 0.55m thick)
  const rimOuterPts = [
    [145.82, -571.25],
    [148.02, -546.22],
    [170.72, -550.12],
    [169.62, -561.24],
    [159.14, -561.24],
    [158.42, -574.36],
  ];
  const rimShape = new THREE.Shape();
  rimOuterPts.forEach(([wx, wz], idx) => {
    const [sx, sy] = toShapeXY(wx, wz);
    if (idx === 0) rimShape.moveTo(sx, sy);
    else rimShape.lineTo(sx, sy);
  });
  rimShape.closePath();

  const basinHole = new THREE.Path();
  basinWorldPts.forEach(([wx, wz], idx) => {
    const [sx, sy] = toShapeXY(wx, wz);
    if (idx === 0) basinHole.moveTo(sx, sy);
    else basinHole.lineTo(sx, sy);
  });
  basinHole.closePath();
  rimShape.holes.push(basinHole);

  const rimGraniteMat = new THREE.MeshStandardMaterial({
    color: 0x24282e,
    roughness: 0.34,
    metalness: 0.18,
  });
  const rimGeom = new THREE.ExtrudeGeometry(rimShape, {
    depth: 0.28,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 1,
  });
  rimGeom.rotateX(-Math.PI / 2);
  const rimMesh = new THREE.Mesh(rimGeom, rimGraniteMat);
  rimMesh.position.y = 0.12;
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  fountain.add(rimMesh);

  // Dark slate basin floor + calm glossy turquoise-slate reflective water filling the L-shaped pool
  const basinInnerShape = new THREE.Shape();
  basinWorldPts.forEach(([wx, wz], idx) => {
    const [sx, sy] = toShapeXY(wx, wz);
    if (idx === 0) basinInnerShape.moveTo(sx, sy);
    else basinInnerShape.lineTo(sx, sy);
  });
  basinInnerShape.closePath();

  const waterBaseGeom = new THREE.ShapeGeometry(basinInnerShape);
  waterBaseGeom.rotateX(-Math.PI / 2);
  const poolDeepWaterMat = new THREE.MeshStandardMaterial({
    color: 0x1f4f58,
    emissive: new THREE.Color(0x10353d),
    emissiveIntensity: 0.12,
    roughness: 0.09,
    metalness: 0.52,
  });
  emissiveMaterials.push({ mat: poolDeepWaterMat, sunset: 0.45, night: 0.95 });
  const baseWaterMesh = new THREE.Mesh(waterBaseGeom, poolDeepWaterMat);
  baseWaterMesh.position.y = 0.24;
  baseWaterMesh.receiveShadow = true;
  fountain.add(baseWaterMesh);

  // 3 ultra-shallow, smooth curved stepped water sheets + continuous razor-thin white LED contour tubes!
  const terraceWaterMat = new THREE.MeshStandardMaterial({
    color: 0x4ea3ae,
    emissive: new THREE.Color(0x2d747e),
    emissiveIntensity: 0.1,
    roughness: 0.08,
    metalness: 0.44,
    transparent: true,
    opacity: 0.88,
  });
  emissiveMaterials.push({ mat: terraceWaterMat, sunset: 0.55, night: 1.2 });

  const whiteLedMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xeafbff),
    emissiveIntensity: 0.35,
    roughness: 0.15,
  });
  emissiveMaterials.push({ mat: whiteLedMat, sunset: 1.8, night: 3.8 });

  // Flowing S-curve step contours inside the western/northern basin (matching Photo 3 perspective!)
  const stepCurves = [
    {
      y: 0.275,
      westWall: [
        [146.55, -570.5],
        [148.45, -547.2],
      ],
      edge: [
        [150.6, -547.5],
        [151.9, -552.8],
        [153.8, -558.4],
        [153.2, -564.2],
        [155.8, -571.8],
      ],
    },
    {
      y: 0.305,
      westWall: [
        [155.8, -571.8],
        [150.6, -547.5],
      ],
      edge: [
        [153.4, -548.0],
        [154.5, -553.2],
        [156.2, -558.6],
        [155.7, -564.5],
        [157.4, -572.6],
      ],
    },
    {
      y: 0.335,
      westWall: null,
      edge: [
        [156.2, -548.5],
        [156.8, -553.5],
        [158.1, -558.8],
        [157.7, -565.0],
        [157.8, -573.1],
      ],
    },
  ];

  for (let ti = 0; ti < stepCurves.length; ti++) {
    const sc = stepCurves[ti];
    const curve3Pts = sc.edge.map(([wx, wz]) => new THREE.Vector3(wx - ftnX, sc.y + 0.008, wz - ftnZ));
    const catmull = new THREE.CatmullRomCurve3(curve3Pts);

    // Smooth continuous white LED strip along the submerged step edge (zero segmented boxes!)
    const ledTube = new THREE.Mesh(new THREE.TubeGeometry(catmull, 48, 0.032, 6, false), whiteLedMat);
    fountain.add(ledTube);

    // Smooth shallow water terrace sheet behind each curved LED step
    if (ti < 2) {
      const nextCurve = new THREE.CatmullRomCurve3(
        stepCurves[ti + 1].edge.map(([wx, wz]) => new THREE.Vector3(wx - ftnX, sc.y, wz - ftnZ)),
      );
      const ptsA = catmull.getPoints(32);
      const ptsB = nextCurve.getPoints(32).reverse();
      const sheetShape = new THREE.Shape();
      ptsA.forEach((p, idx) => {
        if (idx === 0) sheetShape.moveTo(p.x, -p.z);
        else sheetShape.lineTo(p.x, -p.z);
      });
      ptsB.forEach((p) => sheetShape.lineTo(p.x, -p.z));
      sheetShape.closePath();
      const sheetGeom = new THREE.ShapeGeometry(sheetShape);
      sheetGeom.rotateX(-Math.PI / 2);
      const sheetMesh = new THREE.Mesh(sheetGeom, terraceWaterMat);
      sheetMesh.position.y = sc.y;
      fountain.add(sheetMesh);
    }
  }

  // Subtle recessed warm underwater perimeter wall LEDs along the inner granite curb (seen in Photo 3!)
  const warmSpotMat = new THREE.MeshStandardMaterial({
    color: 0xfff3c4,
    emissive: new THREE.Color(0xffd26a),
    emissiveIntensity: 0.25,
  });
  emissiveMaterials.push({ mat: warmSpotMat, sunset: 1.7, night: 3.5 });
  for (let i = 0; i < 8; i++) {
    const t = (i + 0.5) / 8;
    const wx = 146.7 + (157.6 - 146.7) * t;
    const wz = -570.6 + (-573.4 - -570.6) * t;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.065, 6, 6), warmSpotMat);
    dot.position.set(wx - ftnX, 0.28, wz - ftnZ);
    fountain.add(dot);
  }

  // Preserved historic natural Baltic granite boulders in the right (southern) wing of the fountain!
  const wetBoulderMat = new THREE.MeshStandardMaterial({
    color: 0x4b4744,
    roughness: 0.42,
    metalness: 0.14,
  });
  const boulderSpecs = [
    [161.2, -554.4, 0.95, 1.25, 0.72, 1.05, 0.4],
    [163.0, -553.2, 1.15, 1.35, 0.78, 1.1, 1.2],
    [164.8, -554.8, 0.82, 1.15, 0.68, 0.95, 2.1],
    [159.6, -553.1, 0.68, 1.2, 0.62, 1.0, 0.8],
    [162.4, -555.6, 0.74, 1.1, 0.66, 1.15, 1.7],
    [166.1, -553.6, 0.62, 1.2, 0.6, 0.9, 2.6],
  ];
  for (const [bx, bz, r, sx, sy, sz, rot] of boulderSpecs) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), wetBoulderMat);
    rock.scale.set(sx, sy, sz);
    rock.rotation.set(rot * 0.2, rot, rot * 0.15);
    rock.position.set(bx - ftnX, 0.18 + r * sy * 0.35, bz - ftnZ);
    rock.castShadow = true;
    rock.receiveShadow = true;
    fountain.add(rock);
  }

  // Procedural soft-feathered foaming water plume & surface splash textures (zero solid geometric cones!)
  const plumeCanvas = document.createElement('canvas');
  plumeCanvas.width = 128;
  plumeCanvas.height = 256;
  const pCtx = plumeCanvas.getContext('2d');
  pCtx.clearRect(0, 0, 128, 256);

  // Soft aerated mist aura
  for (let i = 0; i < 46; i++) {
    const seed1 = hashSeed(i, 31);
    const seed2 = hashSeed(i, 67);
    const xBase = 64 + (seed1 - 0.5) * 18;
    const xTop = 64 + (seed1 - 0.5) * 68;
    const yTop = 14 + seed2 * 76;
    const alpha = 0.14 + hashSeed(i, 91) * 0.24;
    const grad = pCtx.createLinearGradient(xBase, 252, xTop, yTop);
    grad.addColorStop(0, `rgba(255,255,255,${(alpha * 1.45).toFixed(3)})`);
    grad.addColorStop(0.55, `rgba(240,252,255,${alpha.toFixed(3)})`);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    pCtx.strokeStyle = grad;
    pCtx.lineWidth = 1.6 + hashSeed(i, 13) * 3.2;
    pCtx.lineCap = 'round';
    pCtx.beginPath();
    pCtx.moveTo(xBase, 252);
    pCtx.quadraticCurveTo((xBase + xTop) * 0.5 + (seed2 - 0.5) * 10, (252 + yTop) * 0.45, xTop, yTop);
    pCtx.stroke();
  }
  // Falling outer droplet streaks
  for (let d = 0; d < 95; d++) {
    const dx = 64 + (hashSeed(d, 101) - 0.5) * 82;
    const dy = 24 + hashSeed(d, 137) * 218;
    const distNorm = Math.abs(dx - 64) / 46;
    if (dy < 55 && distNorm > 0.65) continue;
    const rDrop = 0.9 + hashSeed(d, 173) * 1.8;
    const aDrop = Math.max(0.05, (1 - distNorm * 0.75) * 0.45);
    pCtx.fillStyle = `rgba(255,255,255,${aDrop.toFixed(3)})`;
    pCtx.beginPath();
    pCtx.ellipse(dx, dy, rDrop, rDrop * 3.2, 0, 0, Math.PI * 2);
    pCtx.fill();
  }
  const plumeTex = new THREE.CanvasTexture(plumeCanvas);
  plumeTex.colorSpace = THREE.SRGBColorSpace;

  const splashCanvas = document.createElement('canvas');
  splashCanvas.width = 128;
  splashCanvas.height = 128;
  const sCtx = splashCanvas.getContext('2d');
  const sGrad = sCtx.createRadialGradient(64, 64, 4, 64, 64, 60);
  sGrad.addColorStop(0, 'rgba(255,255,255,0.85)');
  sGrad.addColorStop(0.45, 'rgba(230,252,255,0.38)');
  sGrad.addColorStop(0.8, 'rgba(210,248,255,0.14)');
  sGrad.addColorStop(1, 'rgba(255,255,255,0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 128, 128);
  const splashTex = new THREE.CanvasTexture(splashCanvas);
  splashTex.colorSpace = THREE.SRGBColorSpace;

  const jetDayColor = new THREE.Color(0xeaf9ff);
  const jetNightColor = new THREE.Color(0x22f564);
  const jetMat = new THREE.MeshStandardMaterial({
    map: plumeTex,
    alphaMap: plumeTex,
    color: jetDayColor.clone(),
    emissive: new THREE.Color(0x14ea56),
    emissiveMap: plumeTex,
    emissiveIntensity: 0.14,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    roughness: 0.25,
    side: THREE.DoubleSide,
  });
  const splashMat = new THREE.MeshStandardMaterial({
    map: splashTex,
    alphaMap: splashTex,
    color: jetDayColor.clone(),
    emissive: new THREE.Color(0x14ea56),
    emissiveIntensity: 0.18,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    roughness: 0.2,
  });

  const emeraldLight = new THREE.PointLight(0x22ff66, 0, 42, 1.7);
  emeraldLight.position.set(162.5 - ftnX, 3.2, -553.5 - ftnZ);
  fountain.add(emeraldLight);

  const jets = [];
  const jetSpecs = [
    { wx: 158.6, wz: -552.4, h: 4.5, w: 1.55, phase: 0.0 },
    { wx: 161.3, wz: -551.8, h: 5.1, w: 1.75, phase: 1.5 },
    { wx: 163.9, wz: -552.6, h: 4.3, w: 1.6, phase: 2.9 },
    { wx: 166.2, wz: -554.3, h: 4.8, w: 1.65, phase: 4.2 },
  ];
  for (const js of jetSpecs) {
    const jx = js.wx - ftnX;
    const jz = js.wz - ftnZ;
    const jetGroup = new THREE.Group();
    jetGroup.position.set(jx, 0.25, jz);

    // 3 crossed feathered spray planes (0, 60, 120 deg) -> lush volumetric water plume from every viewing angle!
    for (let k = 0; k < 3; k++) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(js.w, js.h), jetMat);
      plane.position.y = js.h * 0.48;
      plane.rotation.y = (k * Math.PI) / 3 + js.phase * 0.2;
      jetGroup.add(plane);
    }

    // Frothy aerated water splash ring & warm-gold submerged nozzle LED at the base
    const splash = new THREE.Mesh(new THREE.PlaneGeometry(js.w * 1.45, js.w * 1.45), splashMat);
    splash.rotation.x = -Math.PI / 2;
    splash.position.set(jx, 0.265, jz);

    const nozzleLed = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), warmSpotMat);
    nozzleLed.scale.set(1.3, 0.45, 1.3);
    nozzleLed.position.set(jx, 0.255, jz);

    fountain.add(jetGroup, splash, nozzleLed);
    jets.push({ mesh: jetGroup, splash, phase: js.phase });
  }

  // Tall ship-mast pines standing in the park island between the fountain and DK Stroitel (framing Photo 3!)
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x7c5438 });
  const crownMat = new THREE.MeshLambertMaterial({ color: 0x396342 });
  for (const [wx, wz, s] of [
    [168.5, -567.5, 1.15],
    [172.0, -563.5, 1.28],
    [173.5, -557.5, 1.1],
    [175.0, -551.0, 1.22],
    [165.0, -572.5, 1.06],
  ]) {
    const wy = sampler.getLandElevation(wx, wz);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24 * s, 0.38 * s, 8.2 * s, 6), trunkMat);
    trunk.position.set(wx, wy + 4.1 * s, wz);
    trunk.castShadow = true;
    const crown = new THREE.Mesh(new THREE.ConeGeometry(2.5 * s, 6.4 * s, 7), crownMat);
    crown.position.set(wx, wy + 9.9 * s, wz);
    crown.castShadow = true;
    group.add(trunk, crown);
  }

  group.add(fountain);

  return {
    group,
    label: {
      text: 'Фонтан у ДК «Строитель»',
      x: Math.round(ftnX),
      z: Math.round(ftnZ),
      kind: 'water',
      yOffset: 8.5,
      priority: 2,
    },
    setTimeOfDay(tod) {
      if (tod === 'night') {
        jetMat.color.copy(jetNightColor);
        jetMat.emissiveIntensity = 1.85;
        jetMat.opacity = 0.96;
        splashMat.color.copy(jetNightColor);
        splashMat.emissiveIntensity = 1.5;
        emeraldLight.intensity = 65;
      } else if (tod === 'sunset') {
        jetMat.color.copy(jetNightColor);
        jetMat.emissiveIntensity = 1.35;
        jetMat.opacity = 0.92;
        splashMat.color.copy(jetNightColor);
        splashMat.emissiveIntensity = 1.1;
        emeraldLight.intensity = 24;
      } else {
        jetMat.color.copy(jetDayColor);
        jetMat.emissiveIntensity = 0.14;
        jetMat.opacity = 0.88;
        splashMat.color.copy(jetDayColor);
        splashMat.emissiveIntensity = 0.16;
        emeraldLight.intensity = 0;
      }
    },
    update(elapsed) {
      for (let i = 0; i < jets.length; i++) {
        const j = jets[i];
        const pulse = 0.93 + Math.sin(elapsed * 4.4 + j.phase) * 0.07 + Math.cos(elapsed * 7.3 + j.phase) * 0.035;
        j.mesh.scale.set(1 + (1 - pulse) * 0.25, pulse, 1 + (1 - pulse) * 0.25);
        j.mesh.rotation.y = Math.sin(elapsed * 0.9 + j.phase) * 0.06;
        const ripple = 0.94 + Math.sin(elapsed * 5.2 + j.phase) * 0.08;
        j.splash.scale.set(ripple, ripple, 1);
      }
    },
  };
}

function buildCivicLandmarks(civicItems, sampler, civicMat, galaxyMat, glassOfficeMat, meriaBrickMat, emissiveMaterials) {
  const group = new THREE.Group();
  group.name = 'CivicLandmarks';

  const flatRoofMat = new THREE.MeshStandardMaterial({ color: 0x767d85, roughness: 0.85 });
  const glassPyrMat = new THREE.MeshStandardMaterial({
    color: 0x6ea0c2,
    emissive: new THREE.Color(0xffd68a),
    emissiveIntensity: 0.0,
    roughness: 0.2,
    metalness: 0.35,
  });
  emissiveMaterials.push({ mat: glassPyrMat, sunset: 0.55, night: 1.25 });

  const animatedCivic = [];
  const extraCivicLabels = [];

  for (const item of civicItems) {
    const b = item.building;
    const kind = item.kind;
    const { cx, cz, radius } = centroidAndRadius(b.points);
    const baseY = sampler.getLandElevation(cx, cz);
    const foundationY = baseY - 3.5;

    if (kind === 'city_hall') {
      group.add(buildCityHallMeria(b, sampler, meriaBrickMat, emissiveMaterials));
    } else if (kind === 'skk_energetik') {
      group.add(buildSkkEnergetik(b, sampler, emissiveMaterials));
    } else if (kind === 'pyramid') {
      const h = 6.5;
      group.add(
        createCustomBuildingMesh(b.points, baseY, foundationY, h, galaxyMat, flatRoofMat, {
          tileW: 12,
          tileH: 6.5,
          pitched: false,
        }),
      );
      const pyr = new THREE.Mesh(new THREE.ConeGeometry(Math.min(radius * 0.72, 14), 8.5, 4), glassPyrMat);
      pyr.position.set(cx, baseY + h + 4.2, cz);
      pyr.rotation.y = Math.PI / 4;
      pyr.castShadow = true;
      group.add(pyr);
    } else if (kind === 'dk_stroitel') {
      const dk = buildDkStroitelAndFountain(b, sampler, emissiveMaterials);
      group.add(dk.group);
      animatedCivic.push(dk);
      if (dk.label) extraCivicLabels.push(dk.label);
    } else if (kind === 'galaxy') {
      group.add(buildGalaktikaMall(b, sampler, galaxyMat, emissiveMaterials));
    } else {
      const h = Math.max(12, b.height || 15);
      group.add(
        createCustomBuildingMesh(b.points, baseY, foundationY, h, glassOfficeMat, flatRoofMat, {
          tileW: 12,
          tileH: 12,
          pitched: false,
        }),
      );
    }
  }

  return { group, animatedCivic, extraCivicLabels };
}

/**
 * Photo-accurate Home Neighborhood around пр. Героев, 29, 29А, 31, 74 (matching Photos 1, 2, 3!):
 * - Pale sand-beige silicate brick + flush glazed loggias + iconic projecting RED-BRICK STAIRWELL TOWERS!
 * - Red-brick 1-story annex (Героев 29А / Ozon) right beside the courtyard wing!
 * - Landscaped park boulders & benches along ул. Космонавтов side (Photo 2!) + street lamp posts!
 */
function buildGeroevHomeDistrict(
  heroBrickList,
  annex29AList,
  geroev74List,
  localRetailList,
  geroevNeighborList,
  sampler,
  silicateBrickMat,
  commercialMat,
  robinMat,
  emissiveMaterials,
) {
  const group = new THREE.Group();
  group.name = 'GeroevHomeDistrict';

  const flatRoofMat = new THREE.MeshStandardMaterial({ color: 0x8a8d91, roughness: 0.92 });
  const modernRoofMat = new THREE.MeshStandardMaterial({ color: 0x4b535e, roughness: 0.8 });
  const redBrickMat = new THREE.MeshStandardMaterial({ color: 0x9f452d, roughness: 0.88 });
  const paleBrickMat = new THREE.MeshStandardMaterial({ color: 0xc5bbb0, roughness: 0.88 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xb7b2a9, roughness: 0.9 });
  const darkRecessMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.95 });
  const lampGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff3cc,
    emissive: new THREE.Color(0xffcf6b),
    emissiveIntensity: 0.1,
  });
  emissiveMaterials.push({ mat: lampGlowMat, sunset: 1.4, night: 2.8 });

  const detailMats = { redBrickMat, paleBrickMat, concreteMat, darkRecessMat, lampGlowMat };

  // 1. Hero 9-story silicate brick houses: пр. Героев 29, 29А, 31 with iconic red-brick stairwell towers!
  for (const b of heroBrickList) {
    const { cx, cz } = centroidAndRadius(b.points);
    const baseY = sampler.getLandElevation(cx, cz);
    const h = b.height || 27.0;

    group.add(
      createCustomBuildingMesh(b.points, baseY, baseY - 3.5, h, silicateBrickMat, flatRoofMat, {
        tileW: 16,
        tileH: 12,
        pitched: false,
      }),
    );

    if (h >= 18) {
      addGeroevStairwellTowers(group, b.points, baseY, h, detailMats);
    }
  }

  // 2. Red-brick 1-story commercial annex (29А / Ozon seen in Photo 3!)
  for (const b of annex29AList) {
    const { cx, cz } = centroidAndRadius(b.points);
    const baseY = sampler.getLandElevation(cx, cz);
    const h = Math.max(4.5, Math.min(b.height || 5.2, 6.0));
    group.add(
      createCustomBuildingMesh(b.points, baseY, baseY - 3.0, h, redBrickMat, modernRoofMat, {
        pitched: false,
      }),
    );
  }

  // 3. пр. Героев, 74 — reconstructed 2024 modern panoramic glass commercial center right across the street!
  for (const b of geroev74List) {
    const { cx, cz } = centroidAndRadius(b.points);
    const baseY = sampler.getLandElevation(cx, cz);
    const h = b.housenumber === '74' ? 10.5 : Math.min(b.height || 6.0, 7.0);

    group.add(
      createCustomBuildingMesh(b.points, baseY, baseY - 3.5, h, commercialMat, modernRoofMat, {
        tileW: 14,
        tileH: 10.5,
        pitched: false,
      }),
    );

    if (h >= 9) {
      const hvac = new THREE.Mesh(new THREE.BoxGeometry(8.5, 1.9, 5.2), concreteMat);
      hvac.position.set(cx, baseY + h + 0.95, cz);
      hvac.castShadow = true;
      group.add(hvac);
    }
  }

  // 4. Nearby retail pavilions ("Робин Гуд", ТЦ "Крым", Героев 29Б)
  for (const b of localRetailList) {
    const { cx, cz } = centroidAndRadius(b.points);
    const baseY = sampler.getLandElevation(cx, cz);
    const h = Math.max(5.5, Math.min(b.height || 6.5, 10.0));
    group.add(
      createCustomBuildingMesh(b.points, baseY, baseY - 3.0, h, robinMat, modernRoofMat, {
        tileW: 12,
        tileH: h,
        pitched: false,
      }),
    );
  }

  // 5. Surrounding Geroev avenue residential silicate-brick buildings (Героев 27, 26, 28, etc.)
  for (const b of geroevNeighborList) {
    if (!b.points || b.points.length < 3 || (b.holes && b.holes.length > 0)) continue;
    const { cx, cz } = centroidAndRadius(b.points);
    const baseY = sampler.getLandElevation(cx, cz);
    const h = b.height || 15.0;
    group.add(
      createCustomBuildingMesh(b.points, baseY, baseY - 3.5, h, silicateBrickMat, flatRoofMat, {
        tileW: 16,
        tileH: 12,
        pitched: false,
      }),
    );
  }

  // 6. Street lamp posts & granite boulders in the square beside Космонавтов (Photo 2!)
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b424b, metalness: 0.5, roughness: 0.5 });
  const lampCoords = [
    [-415, -1120], [-365, -1135], [-460, -1105], [-330, -1085],
    [-425, -1035], [-375, -1025], [-485, -1130], [-440, -1155],
  ];
  for (const [lx, lz] of lampCoords) {
    const ly = sampler.getLandElevation(lx, lz);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 6.2, 6), poleMat);
    pole.position.set(lx, ly + 3.1, lz);
    group.add(pole);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.36, 8, 8), lampGlowMat);
    bulb.position.set(lx, ly + 6.3, lz);
    group.add(bulb);
  }

  // Granite park boulders (signature Baltic landscaping in front of Героев 29 / ул. Космонавтов in Photo 2!)
  const boulderMat = new THREE.MeshStandardMaterial({ color: 0x8f8a82, roughness: 0.92 });
  const boulderCoords = [[-300, -1090, 2.2], [-294, -1096, 1.5], [-312, -1112, 1.8]];
  for (const [bx, bz, br] of boulderCoords) {
    const by = sampler.getLandElevation(bx, bz);
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(br, 1), boulderMat);
    rock.scale.set(1.3, 0.65, 1.1);
    rock.position.set(bx, by + br * 0.35, bz);
    rock.castShadow = true;
    group.add(rock);
  }

  return group;
}

/**
 * Heartfelt custom 3D diorama figurine of Mom & Archie (Jack Russell Terrier)
 * right opposite the rightmost entrance of пр. Героев, 29 facing проезд Военных Строителей (behind Героев 74),
 * sculpted directly from the user's family photo!
 * Includes:
 * - Mom in her light-mint coat, burgundy turtleneck, blue jeans, chestnut bob haircut, red shoulder handbag,
 *   yellow-blue shopping bag, and orange-red retractable leash handle
 * - Archie (white & chestnut-brown Jack Russell Terrier) on the grass in front of the sidewalk, head turned to camera,
 *   wagging upright tail, taut red leash, and the two little stones by his front paws
 * - Sidewalk strip + background parked dark-graphite SUV (left of porch) & maroon-gray minivan (right of porch)!
 */
function buildMomAndArchieDiorama(sampler) {
  const group = new THREE.Group();
  group.name = 'MomAndArchie';

  // Exact geometry of the RIGHTMOST front stairwell entrance of пр. Героев, 29 when viewing from проезд Военных Строителей:
  // Entrance center E = (-435.17, -1098.15), outward normal N = (-0.407, -0.914), viewer's RIGHT along facade R = (-0.914, 0.407)
  const ex = -435.17;
  const ez = -1098.15;
  const nx = -0.407;
  const nz = -0.914;
  const rx = -0.914;
  const rz = 0.407;
  const faceAngle = Math.atan2(nx, nz); // local +Z faces photographer; local +X is viewer's RIGHT!

  // 1. Foreground & middle green autumn lawn strips + light-gray asphalt sidewalk ribbon (exact 3-band ground from photo!)
  const swX = ex + nx * 19.5 + rx * 2.2;
  const swZ = ez + nz * 19.5 + rz * 2.2;
  const swY = sampler.getLandElevation(swX, swZ);

  const grassMat = new THREE.MeshStandardMaterial({ color: 0x6f8554, roughness: 0.96 });
  const frontLawn = new THREE.Mesh(new THREE.BoxGeometry(24.0, 0.05, 5.2), grassMat);
  frontLawn.position.set(swX + nx * 3.5, swY + 0.015, swZ + nz * 3.5);
  frontLawn.rotation.y = faceAngle;
  frontLawn.receiveShadow = true;

  const midLawn = new THREE.Mesh(new THREE.BoxGeometry(24.0, 0.05, 4.6), grassMat);
  midLawn.position.set(swX - nx * 3.2, swY + 0.02, swZ - nz * 3.2);
  midLawn.rotation.y = faceAngle;
  midLawn.receiveShadow = true;

  const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0xc2c6cb, roughness: 0.9 });
  const sidewalk = new THREE.Mesh(new THREE.BoxGeometry(24.0, 0.08, 2.2), sidewalkMat);
  sidewalk.position.set(swX, swY + 0.04, swZ);
  sidewalk.rotation.y = faceAngle;
  sidewalk.receiveShadow = true;
  group.add(frontLawn, midLawn, sidewalk);

  // 2. Background parked cars matching the photo behind Mom:
  // Viewer's LEFT (by the concrete entrance porch): dark-graphite BMW X6 parked nose-in toward the entrance
  const bmwX = ex + nx * 5.6 - rx * 1.1;
  const bmwZ = ez + nz * 5.6 - rz * 1.1;
  const bmwY = sampler.getLandElevation(bmwX, bmwZ);
  const bmw = new THREE.Group();
  bmw.position.set(bmwX, bmwY, bmwZ);
  bmw.rotation.y = faceAngle;
  const darkCarMat = new THREE.MeshStandardMaterial({ color: 0x2c3338, roughness: 0.35, metalness: 0.45 });
  const glassCarMat = new THREE.MeshStandardMaterial({ color: 0x1b242e, roughness: 0.2, metalness: 0.5 });
  const tailLightMat = new THREE.MeshStandardMaterial({ color: 0xc82828, emissive: 0x661010, roughness: 0.3 });
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.6 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.85 });

  const bmwBody = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.82, 4.55), darkCarMat);
  bmwBody.position.y = 0.66;
  bmwBody.castShadow = true;
  const bmwCabin = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.56, 2.35), glassCarMat);
  bmwCabin.position.set(0, 1.28, -0.15);
  const bmwTailL = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.18, 0.08), tailLightMat);
  bmwTailL.position.set(-0.66, 0.84, 2.28);
  const bmwTailR = bmwTailL.clone();
  bmwTailR.position.x = 0.66;
  const bmwPlate = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.13, 0.08), plateMat);
  bmwPlate.position.set(0, 0.78, 2.29);
  bmw.add(bmwBody, bmwCabin, bmwTailL, bmwTailR, bmwPlate);
  for (const [wx, wz] of [[-0.92, -1.42], [0.92, -1.42], [-0.92, 1.42], [0.92, 1.42]]) {
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12), wheelMat);
    wh.rotation.z = Math.PI / 2;
    wh.position.set(wx, 0.34, wz);
    bmw.add(wh);
  }
  group.add(bmw);

  // Viewer's RIGHT: maroon-red & gray minivan parked sideways along the driveway (with cheerful cartoon window decal!)
  const vanX = ex + nx * 8.0 + rx * 5.6;
  const vanZ = ez + nz * 8.0 + rz * 5.6;
  const vanY = sampler.getLandElevation(vanX, vanZ);
  const van = new THREE.Group();
  van.position.set(vanX, vanY, vanZ);
  van.rotation.y = faceAngle;
  const vanRedMat = new THREE.MeshStandardMaterial({ color: 0xa62c34, roughness: 0.45, metalness: 0.25 });
  const vanGrayMat = new THREE.MeshStandardMaterial({ color: 0x82888e, roughness: 0.6 });
  const vanDecalMat = new THREE.MeshStandardMaterial({ color: 0xf4ce48, roughness: 0.5 });

  const vanLower = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.52, 1.82), vanGrayMat);
  vanLower.position.y = 0.54;
  vanLower.castShadow = true;
  const vanUpper = new THREE.Mesh(new THREE.BoxGeometry(4.35, 0.96, 1.78), vanRedMat);
  vanUpper.position.y = 1.26;
  vanUpper.castShadow = true;
  const vanWin = new THREE.Mesh(new THREE.BoxGeometry(3.55, 0.46, 1.81), glassCarMat);
  vanWin.position.set(0.15, 1.38, 0);
  const vanCartoon = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.34, 1.83), vanDecalMat);
  vanCartoon.position.set(-0.85, 1.34, 0);
  van.add(vanLower, vanUpper, vanWin, vanCartoon);
  for (const [wx, wz] of [[-1.35, -0.88], [1.35, -0.88], [-1.35, 0.88], [1.35, 0.88]]) {
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12), wheelMat);
    wh.rotation.x = Math.PI / 2;
    wh.position.set(wx, 0.32, wz);
    van.add(wh);
  }
  group.add(van);

  // 3. MOM figurine standing on the sidewalk!
  const momX = swX;
  const momZ = swZ;
  const momY = swY + 0.08;
  const mom = new THREE.Group();
  mom.position.set(momX, momY, momZ);
  mom.rotation.y = faceAngle;

  const mintCoatMat = new THREE.MeshStandardMaterial({ color: 0xbbe4e0, roughness: 0.72 });
  const burgundyMat = new THREE.MeshStandardMaterial({ color: 0x6e1d30, roughness: 0.78 });
  const jeansMat = new THREE.MeshStandardMaterial({ color: 0x38679a, roughness: 0.82 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x343238, roughness: 0.75 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf4cab0, roughness: 0.65 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x5c251e, roughness: 0.75 });
  const redBagMat = new THREE.MeshStandardMaterial({ color: 0xd92328, roughness: 0.48 });
  const yellowBagMat = new THREE.MeshStandardMaterial({ color: 0xf5d11e, roughness: 0.55 });
  const blueBagAccentMat = new THREE.MeshStandardMaterial({ color: 0x4b87d8, roughness: 0.55 });
  const leashMat = new THREE.MeshStandardMaterial({ color: 0xe94832, roughness: 0.5 });

  // Shoes & blue jeans legs
  for (const side of [-1, 1]) {
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.22), shoeMat);
    shoe.position.set(side * 0.095, 0.035, 0.04);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.074, 0.74, 10), jeansMat);
    leg.position.set(side * 0.095, 0.42, 0);
    leg.castShadow = true;
    mom.add(shoe, leg);
  }

  // Burgundy turtleneck sweater clearly visible down the center of the open mint coat!
  const sweater = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.185, 0.64, 12), burgundyMat);
  sweater.scale.set(1.05, 1, 0.88);
  sweater.position.set(0, 1.08, 0.02);
  sweater.castShadow = true;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.086, 0.095, 10), burgundyMat);
  collar.position.set(0, 1.425, 0.015);
  mom.add(sweater, collar);

  // Open light-mint knee-length coat (back & sides, leaving center burgundy front open!)
  const coatBack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.82, 0.18), mintCoatMat);
  coatBack.position.set(0, 1.0, -0.05);
  coatBack.castShadow = true;
  mom.add(coatBack);

  for (const side of [-1, 1]) {
    const frontPanel = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.81, 0.14), mintCoatMat);
    frontPanel.position.set(side * 0.165, 1.0, 0.06);
    frontPanel.rotation.y = -side * 0.15;
    frontPanel.castShadow = true;
    mom.add(frontPanel);

    const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.062, 0.34, 8), mintCoatMat);
    upperArm.position.set(side * 0.235, 1.22, 0.02);
    upperArm.rotation.z = -side * 0.16;
    upperArm.rotation.x = 0.25;
    upperArm.castShadow = true;

    const foreArm = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.052, 0.28, 8), mintCoatMat);
    foreArm.position.set(side * 0.19, 1.01, 0.14);
    foreArm.rotation.x = 0.85;
    foreArm.rotation.z = side * 0.28;

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), skinMat);
    hand.position.set(side * 0.11, 0.94, 0.25);
    mom.add(upperArm, foreArm, hand);
  }

  // Warm smiling face (+Z front) + chestnut-auburn bob hair framing back & sides (never covering the face!)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12), skinMat);
  head.scale.set(0.95, 1.05, 0.95);
  head.position.set(0, 1.56, 0.015);
  head.castShadow = true;
  mom.add(head);

  // Top hair cap + back/side bob panels + neat forehead bangs above the eyes
  const hairTop = new THREE.Mesh(
    new THREE.SphereGeometry(0.133, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.44),
    hairMat,
  );
  hairTop.position.set(0, 1.575, 0.005);
  const hairBackBlock = new THREE.Mesh(new THREE.BoxGeometry(0.255, 0.22, 0.14), hairMat);
  hairBackBlock.position.set(0, 1.54, -0.045);
  for (const side of [-1, 1]) {
    const sideBob = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.19, 0.15), hairMat);
    sideBob.position.set(side * 0.112, 1.535, 0.01);
    mom.add(sideBob);
  }
  const bangs = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.042, 0.045), hairMat);
  bangs.position.set(0, 1.64, 0.105);
  mom.add(hairTop, hairBackBlock, bangs);

  // Eyes & warm gentle smile on +Z face
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x2b1d19 });
  const smileMat = new THREE.MeshBasicMaterial({ color: 0xb55b52 });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 6), eyeMat);
    eye.position.set(side * 0.042, 1.575, 0.126);
    mom.add(eye);
  }
  const smile = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.015), smileMat);
  smile.position.set(0, 1.52, 0.124);
  mom.add(smile);

  // Signature bright red shoulder handbag on viewer's left (her right side)
  const redBag = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.23, 0.28), redBagMat);
  redBag.position.set(-0.24, 0.82, 0.08);
  redBag.rotation.z = 0.12;
  redBag.castShadow = true;
  const redStrap = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.42, 0.03), redBagMat);
  redStrap.position.set(-0.21, 1.12, 0.1);
  redStrap.rotation.z = -0.14;
  mom.add(redBag, redStrap);

  // Yellow & light-blue shopping tote held in front
  const yellowTote = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.28, 0.09), yellowBagMat);
  yellowTote.position.set(-0.04, 0.78, 0.22);
  yellowTote.castShadow = true;
  const blueToteBottom = new THREE.Mesh(new THREE.BoxGeometry(0.175, 0.09, 0.095), blueBagAccentMat);
  blueToteBottom.position.set(-0.04, 0.67, 0.22);
  mom.add(yellowTote, blueToteBottom);

  // Orange-red Flexi retractable leash handle in her left hand
  const flexi = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.11), leashMat);
  flexi.position.set(0.08, 0.94, 0.28);
  mom.add(flexi);

  group.add(mom);

  // 4. ARCHIE (Jack Russell Terrier) on the green grass right in front of the sidewalk!
  const archieX = ex + nx * 20.95 + rx * 2.05;
  const archieZ = ez + nz * 20.95 + rz * 2.05;
  const archieY = swY + 0.04;

  const archie = new THREE.Group();
  archie.position.set(archieX, archieY, archieZ);
  // Body stands sideways (facing left in photo = -R), while head turns right toward the camera (+N)!
  archie.rotation.y = faceAngle;

  const whiteFurMat = new THREE.MeshStandardMaterial({ color: 0xf7f7f4, roughness: 0.78 });
  const brownFurMat = new THREE.MeshStandardMaterial({ color: 0x6e3a1d, roughness: 0.78 });
  const noseMat = new THREE.MeshStandardMaterial({ color: 0x1c1a1a, roughness: 0.4 });

  // Sideways body (along local X: rump at -X, chest/shoulders at +X!)
  const dogBody = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.112, 0.42, 10), whiteFurMat);
  dogBody.rotation.z = Math.PI / 2;
  dogBody.position.set(0, 0.27, 0);
  dogBody.castShadow = true;
  archie.add(dogBody);

  // Two signature chestnut-brown patches on Archie's back & lower side (exact markings from photo!)
  const backSpot = new THREE.Mesh(new THREE.SphereGeometry(0.082, 8, 8), brownFurMat);
  backSpot.scale.set(1.25, 0.6, 0.95);
  backSpot.position.set(-0.06, 0.34, 0.01);
  const sideSpot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), brownFurMat);
  sideSpot.scale.set(0.95, 0.85, 0.6);
  sideSpot.position.set(0.06, 0.24, 0.075);
  const tailBaseSpot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), brownFurMat);
  tailBaseSpot.position.set(-0.2, 0.31, 0);
  archie.add(backSpot, sideSpot, tailBaseSpot);

  // Four sturdy little white Jack Russell legs
  for (const [lx, lz] of [[-0.15, -0.055], [-0.15, 0.055], [0.15, -0.055], [0.15, 0.055]]) {
    const dLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.026, 0.22, 8), whiteFurMat);
    dLeg.position.set(lx, 0.11, lz);
    dLeg.castShadow = true;
    archie.add(dLeg);
  }

  // Red collar around neck
  const dogCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.082, 0.04, 10), leashMat);
  dogCollar.position.set(0.18, 0.34, 0.02);
  dogCollar.rotation.z = -0.4;
  archie.add(dogCollar);

  // Archie's chestnut-brown head turned toward the camera (+Z in local group!) with white muzzle blaze & folded V-ears
  const dogHead = new THREE.Group();
  dogHead.position.set(0.22, 0.38, 0.04);
  dogHead.rotation.y = -0.22; // looking eagerly right at the camera!

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.092, 10, 10), brownFurMat);
  skull.scale.set(0.95, 0.92, 1.05);
  skull.castShadow = true;
  const muzzleBrown = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.068, 0.095), brownFurMat);
  muzzleBrown.position.set(0, -0.02, 0.08);
  const whiteBlaze = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.072, 0.102), whiteFurMat);
  whiteBlaze.position.set(0.008, -0.018, 0.082);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 6), noseMat);
  nose.position.set(0.005, -0.008, 0.136);
  dogHead.add(skull, muzzleBrown, whiteBlaze, nose);

  for (const side of [-1, 1]) {
    const dEye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 6), noseMat);
    dEye.position.set(side * 0.042, 0.018, 0.078);
    // Classic folded Jack Russell V-shaped floppy ears
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.085, 4), brownFurMat);
    ear.position.set(side * 0.082, 0.048, 0.02);
    ear.rotation.x = 2.45;
    ear.rotation.z = -side * 0.35;
    dogHead.add(dEye, ear);
  }
  archie.add(dogHead);

  // Perky upright white tail (animated gently wagging!)
  const tailPivot = new THREE.Group();
  tailPivot.position.set(-0.21, 0.33, 0);
  const tailLower = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.03, 0.14, 6), whiteFurMat);
  tailLower.position.set(-0.03, 0.06, 0);
  tailLower.rotation.z = 0.45;
  const tailTip = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.12, 6), whiteFurMat);
  tailTip.position.set(-0.04, 0.17, 0);
  tailTip.rotation.z = -0.15;
  tailPivot.add(tailLower, tailTip);
  archie.add(tailPivot);

  // The two little stones on the grass right beside Archie's front paws (exact detail from photo!)
  const whiteBrickStone = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.075, 0.095),
    new THREE.MeshStandardMaterial({ color: 0xe6e4de, roughness: 0.95 }),
  );
  whiteBrickStone.position.set(0.36, 0.038, 0.12);
  whiteBrickStone.rotation.y = 0.25;
  const grayPebble = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.068, 1),
    new THREE.MeshStandardMaterial({ color: 0x8b8882, roughness: 0.92 }),
  );
  grayPebble.scale.set(1.2, 0.75, 1.0);
  grayPebble.position.set(0.49, 0.04, 0.02);
  archie.add(whiteBrickStone, grayPebble);

  group.add(archie);

  // 5. Taut bright-red retractable leash connecting Mom's Flexi handle straight to Archie's collar!
  const handWorld = new THREE.Vector3(0.08, 0.94, 0.28).applyAxisAngle(new THREE.Vector3(0, 1, 0), faceAngle);
  handWorld.add(new THREE.Vector3(momX, momY, momZ));
  const collarWorld = new THREE.Vector3(0.18, 0.35, 0.02).applyAxisAngle(new THREE.Vector3(0, 1, 0), faceAngle);
  collarWorld.add(new THREE.Vector3(archieX, archieY, archieZ));

  const leashLen = handWorld.distanceTo(collarWorld);
  const leashMid = handWorld.clone().add(collarWorld).multiplyScalar(0.5);
  const leashCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, leashLen, 6), leashMat);
  leashCyl.position.copy(leashMid);
  leashCyl.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    collarWorld.clone().sub(handWorld).normalize(),
  );
  group.add(leashCyl);

  return {
    group,
    label: {
      text: 'Мама и Арчи ❤️',
      x: Math.round(momX * 10) / 10,
      z: Math.round(momZ * 10) / 10,
      kind: 'landmark',
      yOffset: 2.45,
      maxDist: 380,
      priority: 1,
    },
    update(elapsed) {
      // Happy Jack Russell tail wag!
      tailPivot.rotation.x = Math.sin(elapsed * 9.5) * 0.28;
      dogHead.rotation.z = Math.sin(elapsed * 2.4) * 0.04;
    },
  };
}
function createWoodDeckMaterial() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b4a591';
  ctx.fillRect(0, 0, 128, 512);
  for (let y = 0; y < 512; y += 12) {
    const sh = (hashSeed(y, 13) - 0.5) * 18;
    ctx.fillStyle = `rgb(${178 + sh}, ${163 + sh}, ${144 + sh})`;
    ctx.fillRect(0, y, 128, 10);
    ctx.fillStyle = 'rgba(55, 45, 35, 0.35)';
    ctx.fillRect(0, y + 10, 128, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 22);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
}

/**
 * Photo-accurate 75.1 m White Suspension Pedestrian Bridge over the Kovashi River to City Beach
 * (exact OSM endpoints: (-881.3, 958.9) -> (-834.3, 900.3)):
 * - Two white H-portal steel pylons on concrete riverbank abutments
 * - Sweeping parabolic dark-steel main suspension cables + rear anchor back-stays
 * - 22 pairs of slender vertical white suspender rods
 * - White tubular steel truss railings (top/bottom chords + diagonal X/N struts + vertical balusters)
 * - Gently arched wooden plank walkway deck + festive string lights glowing at Sunset & Night!
 */
function buildKovashiSuspensionBridge(sampler, emissiveMaterials) {
  const ax = -881.3;
  const az = 958.9;
  const bx = -834.3;
  const bz = 900.3;

  const mx = (ax + bx) * 0.5;
  const mz = (az + bz) * 0.5;
  const dx = bx - ax;
  const dz = bz - az;
  const span = Math.hypot(dx, dz); // ~75.1 m
  const halfSpan = span * 0.5;

  const yA = sampler.getLandElevation(ax, az);
  const yB = sampler.getLandElevation(bx, bz);
  const baseY = Math.max(yA, yB, 0.6);

  const bridge = new THREE.Group();
  bridge.name = 'KovashiSuspensionBridge';
  bridge.position.set(mx, baseY, mz);
  // Align local +X along A -> B
  bridge.rotation.y = -Math.atan2(dz, dx);

  const whiteSteelMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.42, metalness: 0.25 });
  const darkCableMat = new THREE.MeshStandardMaterial({ color: 0x262b31, roughness: 0.5, metalness: 0.6 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xbcb8b0, roughness: 0.9 });
  const woodDeckMat = createWoodDeckMaterial();
  const garlandMat = new THREE.MeshStandardMaterial({
    color: 0xfff4cc,
    emissive: new THREE.Color(0xffcf6b),
    emissiveIntensity: 0.15,
  });
  emissiveMaterials.push({ mat: garlandMat, sunset: 1.8, night: 3.6 });

  const deckW = 2.7;
  const halfW = deckW * 0.5;
  const pylonX = halfSpan - 2.5;
  const pylonH = 11.4;
  const deckBaseY = 2.1;
  const deckArch = 1.65;

  const getDeckY = (x) => {
    const u = Math.max(-1, Math.min(1, x / pylonX));
    return deckBaseY + Math.cos(u * Math.PI * 0.5) * deckArch;
  };

  const getCableY = (x) => {
    const u = Math.max(-1, Math.min(1, x / pylonX));
    // Parabolic sag from pylon top (pylonH - 0.5) down to mid-span (deckBaseY + deckArch + 1.5)
    const yMid = deckBaseY + deckArch + 1.55;
    const yTop = pylonH - 0.45;
    return yMid + (yTop - yMid) * u * u;
  };

  // 1. Two White H-Portal Pylons + Concrete Abutments + Anchor Blocks
  for (const side of [-1, 1]) {
    const px = side * pylonX;

    // Concrete riverbank abutment pier
    const abut = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.2, deckW + 1.6), concreteMat);
    abut.position.set(px, 0.2, 0);
    abut.castShadow = true;
    abut.receiveShadow = true;
    bridge.add(abut);

    // Two vertical white steel pylon columns
    for (const pz of [-halfW - 0.22, halfW + 0.22]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.45, pylonH, 0.45), whiteSteelMat);
      col.position.set(px, pylonH * 0.5, pz);
      col.castShadow = true;
      bridge.add(col);
    }

    // Top horizontal portal crossbar + subtle upper cap
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.58, deckW + 0.9), whiteSteelMat);
    topBar.position.set(px, pylonH - 0.35, 0);
    topBar.castShadow = true;
    bridge.add(topBar);

    const midBar = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, deckW + 0.8), whiteSteelMat);
    midBar.position.set(px, pylonH - 2.1, 0);
    bridge.add(midBar);

    // Concrete anchor block behind pylon for rear back-stay cables
    const anchorX = side * (pylonX + 9.5);
    const anchor = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.4, deckW + 1.4), concreteMat);
    anchor.position.set(anchorX, 0.0, 0);
    bridge.add(anchor);
  }

  // 2. Gently Arched Wooden Plank Deck + White Steel Side Stringer Beams
  const deckSegs = 28;
  const segLen = (pylonX * 2 + 5.0) / deckSegs;
  for (let i = 0; i < deckSegs; i++) {
    const x0 = -(pylonX + 2.5) + i * segLen;
    const x1 = x0 + segLen;
    const xm = (x0 + x1) * 0.5;
    const y0 = getDeckY(x0);
    const y1 = getDeckY(x1);
    const ym = (y0 + y1) * 0.5;
    const tilt = Math.atan2(y1 - y0, segLen);
    const trueLen = Math.hypot(segLen, y1 - y0) + 0.04;

    const plank = new THREE.Mesh(new THREE.BoxGeometry(trueLen, 0.22, deckW), woodDeckMat);
    plank.position.set(xm, ym, 0);
    plank.rotation.z = tilt;
    plank.castShadow = true;
    plank.receiveShadow = true;
    bridge.add(plank);

    // White tubular side edge beams & top handrails on both sides
    for (const sz of [-halfW, halfW]) {
      const botBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, trueLen, 6), whiteSteelMat);
      botBeam.rotation.z = Math.PI / 2 + tilt;
      botBeam.position.set(xm, ym + 0.05, sz);
      bridge.add(botBeam);

      const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, trueLen, 6), whiteSteelMat);
      topRail.rotation.z = Math.PI / 2 + tilt;
      topRail.position.set(xm, ym + 1.28, sz);
      bridge.add(topRail);

      // Diagonal white truss strut inside the railing bay (signature detail in user's photo!)
      const diagLen = Math.hypot(segLen, 1.22);
      const diagSign = i % 2 === 0 ? 1 : -1;
      const diagAngle = Math.atan2(1.22 * diagSign, segLen);
      const diag = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, diagLen, 5), whiteSteelMat);
      diag.rotation.z = Math.PI / 2 + diagAngle + tilt;
      diag.position.set(xm, ym + 0.66, sz);
      bridge.add(diag);

      // Vertical truss posts
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.28, 5), whiteSteelMat);
      post.position.set(x0, y0 + 0.64, sz);
      bridge.add(post);
    }
  }

  // 3. Sweeping Parabolic Dark-Steel Main Suspension Cables + Rear Back-Stays + Vertical White Suspender Rods
  for (const sz of [-halfW - 0.18, halfW + 0.18]) {
    const cablePts = [];
    // Rear anchor left -> left pylon top -> parabolic curve -> right pylon top -> rear anchor right
    cablePts.push(new THREE.Vector3(-(pylonX + 9.5), 0.7, sz));
    const samples = 26;
    for (let i = 0; i <= samples; i++) {
      const x = -pylonX + (i / samples) * (pylonX * 2);
      cablePts.push(new THREE.Vector3(x, getCableY(x), sz));
    }
    cablePts.push(new THREE.Vector3(pylonX + 9.5, 0.7, sz));

    const curve = new THREE.CatmullRomCurve3(cablePts);
    const cableGeom = new THREE.TubeGeometry(curve, 64, 0.075, 6, false);
    const cableMesh = new THREE.Mesh(cableGeom, darkCableMat);
    cableMesh.castShadow = true;
    bridge.add(cableMesh);

    // 22 vertical slender white suspender rods + festive string light bulbs along the main span!
    const numRods = 22;
    for (let r = 1; r < numRods; r++) {
      const x = -pylonX + (r / numRods) * (pylonX * 2);
      const yDeck = getDeckY(x) + 1.2;
      const yCab = getCableY(x);
      const rodH = Math.max(0.2, yCab - yDeck);

      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, rodH, 5), whiteSteelMat);
      rod.position.set(x, yDeck + rodH * 0.5, sz);
      bridge.add(rod);

      // Steel clamp at cable attachment
      const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.18), darkCableMat);
      clamp.position.set(x, yCab, sz);
      bridge.add(clamp);

      // Delicate warm festive garland bulb suspended along cable (glows at sunset & night!)
      if (r % 2 === 0) {
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 6), garlandMat);
        bulb.position.set(x, yCab + 0.16, sz);
        bridge.add(bulb);
      }
    }
  }

  return {
    group: bridge,
    label: { text: 'Подвесной мост (пляж)', x: Math.round(mx), z: Math.round(mz), kind: 'landmark', priority: 2 },
  };
}

/**
 * Photo-accurate Hypermarket "LENTA" (Гипер Лента, ул. Академика Александрова 2 / Ленинградская ул., near д. Ручьи):
 * Built directly from the user's photo facing Leningradskaya Street:
 * - Long pale-gray corrugated sandwich-panel facade with red top trim & vertical red seams
 * - Iconic red P-shaped entrance portal on the left ("24 часа • ДОБРО ПОЖАЛОВАТЬ В ГИПЕРМАРКЕТ")
 * - Roofline sunflower logo + bold yellow "ЛЕНТА" glowing sign above the portal
 * - 4 signature promotional facade billboards ("Скачайте приложение Лента", "FRESH", "Лента PRO", "Стабильно низкие цены")
 * - Dark-anthracite right corner volume, left red pylon sign, rooftop HVAC units, yellow bollards, streetlamps & parked cars!
 */
function createLentaMainFacadeTexture() {
  const w = 1024;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Pale-gray corrugated sandwich panels (upper 70%) + concrete plinth (lower 30%)
  ctx.fillStyle = '#c4c9d1';
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal corrugated panel ribs
  ctx.strokeStyle = 'rgba(130, 140, 152, 0.25)';
  ctx.lineWidth = 1;
  for (let y = 10; y < 174; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Concrete lower plinth on middle/right side
  ctx.fillStyle = '#9fa4aa';
  ctx.fillRect(0, 174, w, h - 174);
  ctx.fillStyle = '#858a90';
  ctx.fillRect(0, 172, w, 3);

  // Top signature red roofline stripe
  ctx.fillStyle = '#d63322';
  ctx.fillRect(0, 0, w, 10);

  // Thin vertical red structural seam strips across the facade (matching photo)
  ctx.fillStyle = '#c83425';
  for (let x = 342; x < 910; x += 144) {
    ctx.fillRect(x, 10, 4, 164);
  }

  // Dark gray service doors along concrete plinth
  ctx.fillStyle = '#2d3540';
  ctx.fillRect(598, 200, 26, 56);
  ctx.fillRect(796, 200, 26, 56);

  // 4 signature Lenta promotional billboards spaced cleanly right of the red entrance portal
  const banners = [
    { x: 364, bg1: '#234b9a', bg2: '#1a3875', title: 'Скачайте', sub: 'приложение', accent: 'Лента', fg: '#ffffff', badge: '#f4c82e' },
    { x: 508, bg1: '#dbe8ed', bg2: '#b8d1db', title: 'По-свежему', sub: 'вкусно!', accent: 'FRESH', fg: '#1e3a4c', badge: '#4c9c56' },
    { x: 652, bg1: '#243c8f', bg2: '#1a2c6b', title: 'Выгодно для', sub: 'бизнеса', accent: 'pro', fg: '#ffffff', badge: '#f5cc2c' },
    { x: 796, bg1: '#d9c530', bg2: '#c5b024', title: 'Стабильно', sub: 'низкие', accent: 'цены', fg: '#1b356e', badge: '#1f4999' },
  ];

  for (const b of banners) {
    // White metal frame + shadow
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(b.x + 3, 47, 94, 84);
    ctx.fillStyle = '#eef2f6';
    ctx.fillRect(b.x - 3, 41, 96, 86);

    const grad = ctx.createLinearGradient(b.x, 44, b.x + 90, 124);
    grad.addColorStop(0, b.bg1);
    grad.addColorStop(1, b.bg2);
    ctx.fillStyle = grad;
    ctx.fillRect(b.x, 44, 90, 80);

    // Accent visual block on right third of each billboard
    ctx.fillStyle = b.badge;
    ctx.fillRect(b.x + 56, 54, 28, 60);

    ctx.fillStyle = b.fg;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(b.title, b.x + 6, 66);
    ctx.font = '10px sans-serif';
    ctx.fillText(b.sub, b.x + 6, 82);
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(b.accent, b.x + 6, 104);
  }

  // Dark gray right-corner extension area
  ctx.fillStyle = '#262b33';
  ctx.fillRect(928, 0, w - 928, h);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createLentaSideFacadeTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c4c9d1';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#9fa4aa';
  ctx.fillRect(0, 88, 256, 40);
  ctx.fillStyle = '#d63322';
  ctx.fillRect(0, 0, 256, 6);
  ctx.fillStyle = '#c83425';
  ctx.fillRect(126, 6, 3, 82);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLentaPortalHeaderTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b4bac2';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 2;
  for (let y = 8; y < 128; y += 12) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 46px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('24', 24, 62);
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('часа', 26, 92);

  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ДОБРО ПОЖАЛОВАТЬ', 302, 54);
  ctx.font = 'bold 23px sans-serif';
  ctx.fillText('В ГИПЕРМАРКЕТ', 302, 88);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createLentaRoofLogoTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 160);

  // Iconic Lenta sunflower emblem on left
  const sx = 86;
  const sy = 70;
  ctx.strokeStyle = '#2d8a3e';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(sx, sy + 28);
  ctx.lineTo(sx - 4, 150);
  ctx.stroke();
  ctx.fillStyle = '#339e46';
  ctx.beginPath();
  ctx.ellipse(sx - 22, 128, 18, 8, -0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(sx + 16, 132, 16, 7, 0.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f8cb24';
  ctx.strokeStyle = '#1b3d82';
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    ctx.save();
    ctx.translate(sx + Math.cos(a) * 32, sy + Math.sin(a) * 32);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.ellipse(0, 0, 14, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = '#1a3f8a';
  ctx.beginPath();
  ctx.arc(sx, sy, 23, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = '900 94px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#1b3d82';
  ctx.strokeText('ЛЕНТА', 142, 92);
  ctx.fillStyle = '#f8cb24';
  ctx.fillText('ЛЕНТА', 142, 92);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function buildHyperLenta(b, sampler, emissiveMaterials) {
  const group = new THREE.Group();
  group.name = 'HyperLenta';

  const { cx, cz } = centroidAndRadius(b.points);
  const baseY = sampler.getLandElevation(cx, cz);

  // Align strictly with the real OSM footprint:
  // Left (NW) corner -> Right (SW) corner along the 85.2m Leningradskaya St front facade!
  const pLeft = [-1643.05, -2160.26];
  const pRight = [-1612.73, -2080.64];
  const rx = pRight[0] - pLeft[0];
  const rz = pRight[1] - pLeft[1];
  const W = Math.hypot(rx, rz); // ~85.2m facade width
  const D = 83.9; // depth
  const H = 9.2; // authentic 1-story hypermarket height

  const unitRx = rx / W;
  const unitRz = rz / W;
  const rotY = Math.atan2(-unitRz, unitRx);

  const lenta = new THREE.Group();
  lenta.position.set(cx, baseY, cz);
  lenta.rotation.y = rotY;

  const frontTex = createLentaMainFacadeTexture();
  const sideTex = createLentaSideFacadeTexture();
  const sideMat = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.78 });
  const frontMat = new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.74 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xb0b5bc, roughness: 0.92 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xd63322, roughness: 0.55 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x252a32, roughness: 0.62, metalness: 0.25 });
  const glassEntryMat = new THREE.MeshStandardMaterial({
    color: 0x223244,
    emissive: 0xffe4a8,
    emissiveIntensity: 0.15,
    roughness: 0.2,
    metalness: 0.4,
  });
  emissiveMaterials.push({ mat: glassEntryMat, sunset: 0.85, night: 1.8 });

  // 1. Main hypermarket hall + subterranean foundation apron (never floats on sloped DEM)
  const foundationMat = new THREE.MeshStandardMaterial({ color: 0x8f949a, roughness: 0.92 });
  const foundation = new THREE.Mesh(new THREE.BoxGeometry(W, 4.0, D), foundationMat);
  foundation.position.set(0, -2.0, 0);
  lenta.add(foundation);

  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), [
    sideMat,
    sideMat,
    roofMat,
    foundationMat,
    frontMat,
    sideMat,
  ]);
  body.position.set(0, H * 0.5, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  lenta.add(body);

  // 2. Dark-anthracite right corner technical volume (matches right side of user's photo!)
  const darkCorner = new THREE.Mesh(new THREE.BoxGeometry(10.5, H + 0.6, 16.0), darkMetalMat);
  darkCorner.position.set(W * 0.5 - 4.8, (H + 0.6) * 0.5, D * 0.5 - 7.1);
  darkCorner.castShadow = true;
  darkCorner.receiveShadow = true;
  lenta.add(darkCorner);

  // 3. Signature Red P-shaped Entrance Portal on the left of the facade
  const portalCenterX = -25.5;
  const portalW = 22.0;
  const portalH = 9.5;
  const portalZ = D * 0.5 + 1.1;

  const colL = new THREE.Mesh(new THREE.BoxGeometry(1.7, portalH, 2.4), redMat);
  colL.position.set(portalCenterX - portalW * 0.5 + 0.85, portalH * 0.5, portalZ);
  colL.castShadow = true;
  const colR = new THREE.Mesh(new THREE.BoxGeometry(1.7, portalH, 2.4), redMat);
  colR.position.set(portalCenterX + portalW * 0.5 - 0.85, portalH * 0.5, portalZ);
  colR.castShadow = true;
  const headerBeam = new THREE.Mesh(new THREE.BoxGeometry(portalW, 1.5, 2.4), redMat);
  headerBeam.position.set(portalCenterX, portalH - 0.75, portalZ);
  headerBeam.castShadow = true;
  lenta.add(colL, colR, headerBeam);

  // Glass entrance doors & vestibule + "24 часа ДОБРО ПОЖАЛОВАТЬ В ГИПЕРМАРКЕТ" upper panel
  const entryGlass = new THREE.Mesh(new THREE.BoxGeometry(portalW - 3.2, 4.1, 0.4), glassEntryMat);
  entryGlass.position.set(portalCenterX, 2.05, D * 0.5 + 0.4);
  lenta.add(entryGlass);

  const portalHeaderTex = createLentaPortalHeaderTexture();
  const portalHeaderMat = new THREE.MeshStandardMaterial({ map: portalHeaderTex, roughness: 0.65 });
  const portalHeader = new THREE.Mesh(new THREE.PlaneGeometry(portalW - 3.4, 3.8), portalHeaderMat);
  portalHeader.position.set(portalCenterX, 6.1, D * 0.5 + 0.65);
  lenta.add(portalHeader);

  // Dark canopy awning extending left of the entrance portal
  const leftAwning = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.4, 4.2), darkMetalMat);
  leftAwning.position.set(portalCenterX - portalW * 0.5 - 4.5, 3.8, D * 0.5 + 2.1);
  leftAwning.castShadow = true;
  lenta.add(leftAwning);

  // 4. Iconic Sunflower + Yellow "ЛЕНТА" Roof Sign above the red entrance portal (glows at night!)
  const logoTex = createLentaRoofLogoTexture();
  const logoMat = new THREE.MeshStandardMaterial({
    map: logoTex,
    transparent: true,
    alphaTest: 0.15,
    emissive: 0xffd24a,
    emissiveMap: logoTex,
    emissiveIntensity: 0.25,
    roughness: 0.35,
    side: THREE.DoubleSide,
  });
  emissiveMaterials.push({ mat: logoMat, sunset: 1.1, night: 2.2 });
  const roofLogo = new THREE.Mesh(new THREE.PlaneGeometry(18.5, 5.8), logoMat);
  roofLogo.position.set(portalCenterX, portalH + 2.55, portalZ + 0.6);
  lenta.add(roofLogo);

  // 5. Left red Lenta pylon sign (seen at far left of user's photo!)
  const pylon = new THREE.Mesh(new THREE.BoxGeometry(2.6, 8.2, 1.4), redMat);
  pylon.position.set(-W * 0.5 - 3.8, 4.1, D * 0.5 + 4.0);
  pylon.castShadow = true;
  lenta.add(pylon);

  // 6. Yellow concrete safety bollards in front of the entrance
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.5 });
  for (let bx = portalCenterX - 7.5; bx <= portalCenterX + 7.5; bx += 2.5) {
    const bollard = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), yellowMat);
    bollard.position.set(bx, 0.22, D * 0.5 + 3.0);
    lenta.add(bollard);
  }

  // 7. Rooftop HVAC ventilation units (visible above roofline in photo)
  const hvacMat = new THREE.MeshStandardMaterial({ color: 0x9aa2ab, roughness: 0.72, metalness: 0.2 });
  for (const [hx, hz, sx, sy, sz] of [
    [6, 12, 9.5, 2.2, 5.5],
    [18, 8, 7.0, 2.6, 4.8],
    [-8, -10, 11.0, 2.0, 6.0],
    [14, -18, 8.5, 1.9, 5.0],
  ]) {
    const unit = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), hvacMat);
    unit.position.set(hx, H + sy * 0.5, hz);
    unit.castShadow = true;
    lenta.add(unit);
  }

  // 8. Parking lot lamp poles & neatly parked cars right in front of the facade!
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x7a828c, roughness: 0.5, metalness: 0.4 });
  const lampGlowMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xffe8b5,
    emissiveIntensity: 0.3,
  });
  emissiveMaterials.push({ mat: lampGlowMat, sunset: 1.2, night: 2.8 });
  for (const lx of [-28, -4, 20, 36]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 10.5, 6), poleMat);
    pole.position.set(lx, 5.25, D * 0.5 + 14.5);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.2, 2.2), poleMat);
    arm.position.set(lx, 10.4, D * 0.5 + 13.6);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.18, 0.7), lampGlowMat);
    head.position.set(lx, 10.3, D * 0.5 + 12.8);
    lenta.add(pole, arm, head);
  }

  // Parked cars in 2 lively rows in front of Lenta (InstancedMesh -> 1 draw call!)
  const carColors = [0xdce2e8, 0x2a3441, 0xb8302a, 0x456085, 0x8f97a0, 0xf2f4f7, 0xd46a2c, 0x3b4856];
  const carPositions = [];
  for (let row = 0; row < 2; row++) {
    const pz = D * 0.5 + 11.0 + row * 9.5;
    for (let px = -34; px <= 34; px += 4.6) {
      if ((Math.abs(Math.round(px * 13 + row * 7)) % 5) === 0) continue;
      carPositions.push({ x: px, z: pz, c: carColors[Math.abs(Math.round(px * 3 + row * 5)) % carColors.length] });
    }
  }
  if (carPositions.length > 0) {
    const carGeom = new THREE.BoxGeometry(1.85, 1.35, 4.2);
    carGeom.translate(0, 0.68, 0);
    const carInst = new THREE.InstancedMesh(
      carGeom,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.25 }),
      carPositions.length,
    );
    carInst.castShadow = true;
    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    for (let i = 0; i < carPositions.length; i++) {
      const cp = carPositions[i];
      dummy.position.set(cp.x, 0.05, cp.z);
      dummy.rotation.set(0, (i % 3 === 0 ? Math.PI : 0) + ((i % 5) - 2) * 0.02, 0);
      dummy.scale.set(1, 0.92 + (i % 3) * 0.12, 0.94 + (i % 2) * 0.1);
      dummy.updateMatrix();
      carInst.setMatrixAt(i, dummy.matrix);
      carInst.setColorAt(i, tmpCol.setHex(cp.c));
    }
    carInst.instanceMatrix.needsUpdate = true;
    if (carInst.instanceColor) carInst.instanceColor.needsUpdate = true;
    lenta.add(carInst);
  }

  group.add(lenta);
  return group;
}

/**
 * Photo-accurate Soviet Space-Optics Test Complex BUS "Vertikal" (БУС «Вертикаль» / Башня ГОИ, НИИ ОЭП):
 * Built directly from the user's two photos:
 * - Wide weathered reinforced-concrete podium wings (exact 17-vertex OSM footprint, 2 rows of dark square windows)
 * - Side taller ribbed concrete annex wing (~26m, visible on the left of photo 2)
 * - Massive ~52m-diameter, ~72m-tall fluted gray concrete CYLINDER with 13 floor seams & vertical columns of small dark square windows
 * - Thin overhanging circular cornice + very shallow conical gray metal roof
 * - Iconic twin black steel lattice H-frame tower structures ("horns" — 2 pairs of braced vertical steel trusses rising ~19m above the roof!)
 */
function createGoiCylinderMaterial() {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Weathered Soviet monolithic concrete base
  ctx.fillStyle = '#9ea2a6';
  ctx.fillRect(0, 0, w, h);

  // Fine vertical concrete flutes / panel joints around the cylinder circumference
  for (let x = 0; x < w; x += 16) {
    ctx.fillStyle = x % 32 === 0 ? 'rgba(62, 66, 70, 0.22)' : 'rgba(225, 228, 232, 0.14)';
    ctx.fillRect(x, 0, 3, h);
    // Subtle vertical weathering variation per bay
    const shade = ((x * 37) % 19) - 9;
    ctx.fillStyle = shade > 0 ? `rgba(255,255,255,${shade * 0.005})` : `rgba(30,34,38,${-shade * 0.006})`;
    ctx.fillRect(x + 3, 0, 13, h);
  }

  // Horizontal floor-slab pour seams (13 tiers matching user's photo)
  const rows = 13;
  const rowH = h / rows;
  for (let r = 0; r < rows; r++) {
    const y = Math.round(r * rowH);
    ctx.fillStyle = 'rgba(55, 58, 62, 0.24)';
    ctx.fillRect(0, y, w, 2);
  }

  // Signature vertical columns of small dark square technical windows (10 columns around circumference)
  const cols = 10;
  const colStep = w / cols;
  ctx.fillStyle = '#242930';
  for (let col = 0; col < cols; col++) {
    const cx = Math.round((col + 0.5) * colStep);
    for (let r = 0; r < rows; r++) {
      // Skip an occasional bottom/top opening for natural industrial rhythm
      if (r === 12 && col % 2 === 0) continue;
      const wy = Math.round(r * rowH + rowH * 0.34);
      ctx.fillRect(cx - 5, wy, 10, 12);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 });
}

function createGoiPodiumMaterial() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#a4a8ac';
  ctx.fillRect(0, 0, 256, 128);

  // Concrete panel grid
  ctx.fillStyle = 'rgba(65, 68, 72, 0.22)';
  for (let x = 0; x < 256; x += 24) ctx.fillRect(x, 0, 2, 128);
  ctx.fillRect(0, 62, 256, 2);

  // 2 horizontal rows of dense dark square windows (seen clearly in photo 1!)
  ctx.fillStyle = '#232830';
  for (let x = 6; x < 248; x += 24) {
    ctx.fillRect(x, 20, 13, 18);
    ctx.fillRect(x, 76, 13, 18);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
}

function createGoiTrussHorn(steelMat, beaconMat) {
  // One pair of vertical black steel lattice towers braced together with horizontal truss crossbeams
  // (matches both photo 1 end-on silhouette & photo 2 broadside twin-post H-frame silhouette!)
  const frame = new THREE.Group();
  const postSpread = 6.2; // distance between the 2 vertical posts in one pair
  const hornH = 19.5;
  const postW = 1.9;
  const postD = 2.6;

  for (const pz of [-postSpread * 0.5, postSpread * 0.5]) {
    // Four corner vertical steel angle columns per lattice post
    for (const dx of [-postW * 0.45, postW * 0.45]) {
      for (const dz of [-postD * 0.45, postD * 0.45]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.32, hornH, 0.32), steelMat);
        leg.position.set(dx, hornH * 0.5, pz + dz);
        leg.castShadow = true;
        frame.add(leg);
      }
    }
    // Dense horizontal & diagonal lattice rungs inside each tower leg
    for (let y = 2.0; y <= hornH - 1.5; y += 2.6) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(postW, 0.24, postD), steelMat);
      rung.position.set(0, y, pz);
      frame.add(rung);
    }
    // Slightly thicker solid dark steel head block at the top half (distinctive silhouette in photo 1!)
    const upperCap = new THREE.Mesh(new THREE.BoxGeometry(postW * 0.86, 5.2, postD * 0.86), steelMat);
    upperCap.position.set(0, hornH - 6.0, pz);
    frame.add(upperCap);

    // Twin short top prongs + red aviation warning beacon
    for (const dz of [-0.65, 0.65]) {
      const prong = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.2, 0.42), steelMat);
      prong.position.set(0, hornH + 1.4, pz + dz);
      frame.add(prong);
    }
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 8), beaconMat);
    bulb.position.set(0, hornH + 3.2, pz);
    frame.add(bulb);
  }

  // Horizontal steel truss crossbeams linking the pair of vertical towers
  for (const by of [6.5, 12.2]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.35, postSpread), steelMat);
    beam.position.set(0, by, 0);
    beam.castShadow = true;
    frame.add(beam);
  }

  return frame;
}

function buildGoiVertikalTower(b, sampler, emissiveMaterials) {
  const group = new THREE.Group();
  group.name = 'GOIVertikalTower';

  const { cx, cz } = centroidAndRadius(b.points);
  const baseY = sampler.getLandElevation(cx, cz);

  const cylMat = createGoiCylinderMaterial();
  const podiumMat = createGoiPodiumMaterial();
  const concreteTrimMat = new THREE.MeshStandardMaterial({ color: 0xb6b9bc, roughness: 0.88 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x676d74, roughness: 0.82, metalness: 0.15 });
  const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x22272e, roughness: 0.55, metalness: 0.45 });

  // 1. Exact 17-vertex OSM podium & winged laboratory base around the cylinder (14.5m tall, 2 window rows)
  group.add(
    createCustomBuildingMesh(b.points, baseY, baseY - 4.0, 14.5, podiumMat, roofMat, {
      tileW: 18,
      tileH: 14.5,
      pitched: false,
    }),
  );

  // 2. Massive ~52m-diameter, ~72m-tall fluted concrete CYLINDER ("БУС Вертикаль") at center (-2758, -1385)
  const tx = -2758;
  const tz = -1385;
  const ty = sampler.getLandElevation(tx, tz);
  const tower = new THREE.Group();
  tower.position.set(tx, ty, tz);
  tower.rotation.y = 0.25;

  const cylR = 25.5;
  const cylH = 72.0;

  // Main giant concrete drum cylinder (32 smooth segments + textured flutes & 13 floors of small dark windows)
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(cylR, cylR, cylH, 32), cylMat);
  drum.position.y = cylH * 0.5;
  drum.castShadow = true;
  drum.receiveShadow = true;
  tower.add(drum);

  // Slightly wider low concrete base collar around the drum where it meets the podium
  const baseCollar = new THREE.Mesh(new THREE.CylinderGeometry(cylR + 0.9, cylR + 0.9, 15.0, 32), podiumMat);
  baseCollar.position.y = 7.5;
  baseCollar.castShadow = true;
  baseCollar.receiveShadow = true;
  tower.add(baseCollar);

  // Side taller rectangular ribbed concrete annex hall (~26m tall, visible on the left of photo 2)
  const sideAnnex = new THREE.Mesh(new THREE.BoxGeometry(28, 26, 22), podiumMat);
  sideAnnex.position.set(-cylR - 12, 13, -4);
  sideAnnex.castShadow = true;
  sideAnnex.receiveShadow = true;
  tower.add(sideAnnex);

  const annexPenthouse = new THREE.Mesh(new THREE.BoxGeometry(11, 3.2, 14), concreteTrimMat);
  annexPenthouse.position.set(-cylR - 19, 27.6, -4);
  tower.add(annexPenthouse);

  // Thin overhanging circular roof cornice + very shallow conical gray metal roof (exact photo silhouette!)
  const cornice = new THREE.Mesh(new THREE.CylinderGeometry(cylR + 1.5, cylR + 1.2, 0.9, 32), roofMat);
  cornice.position.y = cylH + 0.45;
  cornice.castShadow = true;
  tower.add(cornice);

  const shallowCone = new THREE.Mesh(new THREE.CylinderGeometry(10.5, cylR + 1.3, 2.8, 32), roofMat);
  shallowCone.position.y = cylH + 2.3;
  shallowCone.castShadow = true;
  tower.add(shallowCone);

  // Glowing red aviation warning beacons at the tips of the rooftop steel frames
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xff3b2f,
    emissive: 0xff2211,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  emissiveMaterials.push({ mat: beaconMat, sunset: 2.4, night: 4.0 });

  // Iconic twin rooftop black steel lattice H-frame towers ("horns", ±11.5m from center!)
  const hornLeft = createGoiTrussHorn(darkSteelMat, beaconMat);
  hornLeft.position.set(-11.5, cylH + 2.2, 0);
  const hornRight = createGoiTrussHorn(darkSteelMat, beaconMat);
  hornRight.position.set(11.5, cylH + 2.2, 0);
  tower.add(hornLeft, hornRight);

  group.add(tower);
  return group;
}

/**
 * Navigation beacon / range tower on the western tip of Ustinsky (GOI) Cape.
 */
function buildUstinskyCapeBeacon(sampler, emissiveMaterials) {
  const bx = -5090;
  const bz = -1785;
  const by = sampler.getLandElevation(bx, bz);
  const group = new THREE.Group();
  group.position.set(bx, by, bz);

  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f5f6, roughness: 0.7 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xc93b2b, roughness: 0.65 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.4, 2.2, 8), whiteMat);
  base.position.y = 1.1;
  const mid = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.4, 10, 8), redMat);
  mid.position.y = 7.2;
  mid.castShadow = true;
  const top = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.5, 5, 8), whiteMat);
  top.position.y = 14.7;
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xffefc2,
    emissive: 0xffc857,
    emissiveIntensity: 1.0,
  });
  emissiveMaterials.push({ mat: lampMat, sunset: 2.2, night: 3.6 });
  const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 8), lampMat);
  lantern.position.y = 18.0;
  group.add(base, mid, top, lantern);
  return group;
}

/**
 * Weathered riveted silver-aluminum skin texture with olive anti-glare nose panel & faded white "41" stencil
 * for the Soviet MiG-17 / MiG-19 optical-tracking target fuselage on Ustinsky Cape (Photos 1 & 2!).
 */
function createWeatheredMigSkinMaterial() {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Weathered bare duralumin fuselage base
  ctx.fillStyle = '#a1a7ac';
  ctx.fillRect(0, 0, w, h);

  // Panel sheets, oxidation streaks & rivet seams
  for (let y = 0; y < h; y += 28) {
    const sh = (hashSeed(y, 41) - 0.5) * 22;
    ctx.fillStyle = `rgb(${158 + sh}, ${164 + sh}, ${168 + sh})`;
    ctx.fillRect(0, y, w, 27);
    ctx.fillStyle = 'rgba(42, 46, 50, 0.38)';
    ctx.fillRect(0, y, w, 1.5);
  }
  for (let x = 0; x < w; x += 48) {
    ctx.fillStyle = 'rgba(38, 42, 46, 0.32)';
    ctx.fillRect(x, 0, 1.5, h);
    // Dark rain/weathering stains along fuselage rings
    ctx.fillStyle = 'rgba(55, 52, 45, 0.14)';
    ctx.fillRect(x + 2, 0, 9, h);
  }

  // Faded olive-drab anti-glare dorsal nose strip (visible ahead of cockpit in Photo 2!)
  ctx.fillStyle = 'rgba(104, 108, 78, 0.55)';
  ctx.fillRect(190, 180, 130, 72);

  // Faded white tactical бортовой номер "41" on both forward nose cheeks (Photo 2!)
  ctx.save();
  ctx.fillStyle = 'rgba(244, 247, 250, 0.82)';
  ctx.strokeStyle = 'rgba(45, 52, 58, 0.55)';
  ctx.lineWidth = 2.5;
  ctx.font = '900 42px sans-serif';
  ctx.textAlign = 'center';
  for (const px of [128, 384]) {
    ctx.strokeText('41', px, 214);
    ctx.fillText('41', px, 214);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.62,
    metalness: 0.48,
  });
}

/**
 * Iconic Soviet MiG-17 / MiG-19 Jet Fighter Optical-Tracking Target on the Rotating Railway Carriage
 * at the western cape end of the 2.6 km GOI (НИИ ОЭП) Optical Rail Track on Ustinsky Cape!
 * Built directly from user's Photos 1 & 2:
 * - Precision wide-gauge rusty steel optical test rails + sleepers laid along the straight 2.6 km forest clearing
 * - Wide rusty I-beam rail bogie carriage + circular toothed slewing gear turntable + drive motor box
 * - Inclined A-frame rusty steel truss cradle + upper side maintenance catwalks, pipe handrails & angled ladders
 * - Weathered duralumin MiG fuselage: open round nose intake with central vertical splitter wall, "41" stencil,
 *   framed bubble cockpit canopy, wing-root stubs, and tall swept-back vertical tail fin!
 */
function buildGoiMigOpticalTarget(sampler) {
  const group = new THREE.Group();
  group.name = 'GOIMigOpticalTarget';

  // Exact OSM 2.6 km optical track endpoints: West (-4985.87, -1513.72) <-> East (-2399.1, -1260.72)
  const wEndX = -4985.87;
  const wEndZ = -1513.72;
  const eEndX = -2399.1;
  const eEndZ = -1260.72;
  const trackDx = eEndX - wEndX;
  const trackDz = eEndZ - wEndZ;
  const trackLen = Math.hypot(trackDx, trackDz);
  // Unit vector pointing WEST toward the cape tip (direction the MiG nose faces!)
  const westX = -trackDx / trackLen; // -0.99525
  const westZ = -trackDz / trackLen; // -0.09734
  const rotY = Math.atan2(westX, westZ); // local +Z points West (nose); local -Z points East toward БУС «Вертикаль»!

  const rustSteelMat = new THREE.MeshStandardMaterial({ color: 0x5c3828, roughness: 0.86, metalness: 0.35 });
  const darkIronMat = new THREE.MeshStandardMaterial({ color: 0x2f2b29, roughness: 0.75, metalness: 0.48 });
  const sleeperMat = new THREE.MeshStandardMaterial({ color: 0x6c6862, roughness: 0.94 });
  const woodPlankMat = new THREE.MeshStandardMaterial({ color: 0x635548, roughness: 0.92 });

  // 1. Wide-gauge rusty steel optical test rails (3.6m gauge) + concrete sleepers along the western 460m of the clearing
  const railSpanM = 460;
  const railStep = 20;
  const railSegCount = Math.floor(railSpanM / railStep);
  const halfGauge = 1.8;
  // Perpendicular vector across the track
  const perpX = westZ;
  const perpZ = -westX;

  for (let s = 0; s < railSegCount; s++) {
    const d0 = s * railStep;
    const d1 = d0 + railStep;
    const dm = (d0 + d1) * 0.5;
    const x0 = wEndX - westX * d0;
    const z0 = wEndZ - westZ * d0;
    const x1 = wEndX - westX * d1;
    const z1 = wEndZ - westZ * d1;
    const xm = (x0 + x1) * 0.5;
    const zm = (z0 + z1) * 0.5;
    const y0 = sampler.getLandElevation(x0, z0);
    const y1 = sampler.getLandElevation(x1, z1);
    const ym = (y0 + y1) * 0.5;
    const pitch = Math.atan2(y0 - y1, railStep);
    const segLen = Math.hypot(railStep, y1 - y0) + 0.08;

    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, segLen), rustSteelMat);
      rail.position.set(xm + perpX * side * halfGauge, ym + 0.24, zm + perpZ * side * halfGauge);
      rail.rotation.set(pitch, rotY, 0, 'YXZ');
      group.add(rail);
    }
  }

  // Sleepers around the MiG carriage zone (first 110m from western buffer stop, 1 InstancedMesh!)
  const sleeperCount = 56;
  const slGeom = new THREE.BoxGeometry(4.4, 0.14, 0.28);
  const slInst = new THREE.InstancedMesh(slGeom, sleeperMat, sleeperCount);
  const slDummy = new THREE.Object3D();
  for (let i = 0; i < sleeperCount; i++) {
    const distFromTip = 2.0 + i * 1.95;
    const sx = wEndX - westX * distFromTip;
    const sz = wEndZ - westZ * distFromTip;
    const sy = sampler.getLandElevation(sx, sz);
    slDummy.position.set(sx, sy + 0.11, sz);
    slDummy.rotation.set(0, rotY, 0);
    slDummy.updateMatrix();
    slInst.setMatrixAt(i, slDummy.matrix);
  }
  slInst.instanceMatrix.needsUpdate = true;
  group.add(slInst);

  // Rusty steel rail buffer stop at the western tip of the optical track
  const bufY = sampler.getLandElevation(wEndX - westX * 2.5, wEndZ - westZ * 2.5);
  const bufStop = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.85, 0.35), rustSteelMat);
  bufStop.position.set(wEndX - westX * 2.5, bufY + 0.55, wEndZ - westZ * 2.5);
  bufStop.rotation.y = rotY;
  group.add(bufStop);

  // 2. Mobile Optical Target Carriage positioned 38m from the western cape tip (-4948.05, -1510.02)
  const standDist = 38.0;
  const mx = wEndX - westX * standDist;
  const mz = wEndZ - westZ * standDist;
  const my = sampler.getLandElevation(mx, mz);

  const stand = new THREE.Group();
  stand.position.set(mx, my + 0.22, mz);
  stand.rotation.y = rotY;

  // Lower wide rusty I-beam railway platform carriage (4.9m wide x 5.8m long, Photo 1 & 2!)
  const bogieFrame = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.44, 5.8), rustSteelMat);
  bogieFrame.position.y = 0.52;
  bogieFrame.castShadow = true;
  bogieFrame.receiveShadow = true;
  stand.add(bogieFrame);

  // Flanged steel rail wheels under the 4 corners of the carriage
  for (const sx of [-halfGauge, halfGauge]) {
    for (const sz of [-2.1, 2.1]) {
      const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.18, 12), darkIronMat);
      wh.rotation.z = Math.PI / 2;
      wh.position.set(sx, 0.28, sz);
      stand.add(wh);
    }
  }

  // Circular toothed slewing gear turntable + conical central pivot & electric drive motor box (Photo 2!)
  const gearBase = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.65, 0.26, 20), darkIronMat);
  gearBase.position.y = 0.87;
  const gearTeeth = new THREE.Mesh(new THREE.CylinderGeometry(1.48, 1.48, 0.18, 28), rustSteelMat);
  gearTeeth.position.y = 1.08;
  const turntableBeam = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.28, 3.6), rustSteelMat);
  turntableBeam.position.y = 1.28;
  const centerCone = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.58, 1.15, 12), rustSteelMat);
  centerCone.position.set(0, 1.95, -0.1);
  const driveMotor = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.52, 1.15), darkIronMat);
  driveMotor.position.set(0.55, 1.68, 0.55);
  stand.add(gearBase, gearTeeth, turntableBeam, centerCone, driveMotor);

  // Inclined rusty steel A-frame box-girder struts supporting the upper aircraft cradle (Photos 1 & 2!)
  const catwalkY = 3.05;
  const addStrut = (p1, p2, thickness = 0.16, mat = rustSteelMat) => {
    const v1 = new THREE.Vector3(...p1);
    const v2 = new THREE.Vector3(...p2);
    const len = v1.distanceTo(v2);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(thickness, len, thickness), mat);
    strut.position.copy(v1).add(v2).multiplyScalar(0.5);
    strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v2.clone().sub(v1).normalize());
    strut.castShadow = true;
    stand.add(strut);
  };

  for (const side of [-1, 1]) {
    // Front & rear main inclined truss legs
    addStrut([side * 1.15, 1.35, 1.55], [side * 1.42, catwalkY, 2.35], 0.17);
    addStrut([side * 1.15, 1.35, -1.55], [side * 1.42, catwalkY, -2.35], 0.17);
    // Inner V-bracing struts
    addStrut([side * 0.45, 1.38, 0.0], [side * 1.35, catwalkY, 1.45], 0.13);
    addStrut([side * 0.45, 1.38, 0.0], [side * 1.35, catwalkY, -1.45], 0.13);
    // Longitudinal upper steel I-beam girders under the catwalks
    const topGirder = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 6.4), rustSteelMat);
    topGirder.position.set(side * 1.42, catwalkY - 0.08, -0.15);
    topGirder.castShadow = true;
    stand.add(topGirder);

    // Side maintenance catwalk plank decks alongside the fuselage
    const catwalk = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.09, 6.3), woodPlankMat);
    catwalk.position.set(side * 1.36, catwalkY + 0.06, -0.15);
    catwalk.castShadow = true;
    stand.add(catwalk);

    // Thin dark-iron pipe safety handrails along outer edge of both catwalks (Photos 1 & 2!)
    const railX = side * 1.78;
    for (const ry of [catwalkY + 0.54, catwalkY + 0.98]) {
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 6.3), darkIronMat);
      hBar.position.set(railX, ry, -0.15);
      stand.add(hBar);
    }
    for (let pz = -3.2; pz <= 2.95; pz += 1.02) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.96, 0.045), darkIronMat);
      post.position.set(railX, catwalkY + 0.52, pz);
      stand.add(post);
    }

    // Angled steel access ladders descending from both left & right catwalks (exact silhouette of Photos 1 & 2!)
    const ladTop = [side * 1.82, catwalkY + 0.1, 0.35];
    const ladBot = [side * 2.38, 0.65, 0.55];
    addStrut([ladTop[0], ladTop[1], ladTop[2] - 0.24], [ladBot[0], ladBot[1], ladBot[2] - 0.24], 0.055, darkIronMat);
    addStrut([ladTop[0], ladTop[1], ladTop[2] + 0.24], [ladBot[0], ladBot[1], ladBot[2] + 0.24], 0.055, darkIronMat);
    for (let r = 1; r <= 7; r++) {
      const f = r / 8;
      const rung = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.48), darkIronMat);
      rung.position.set(
        ladBot[0] + (ladTop[0] - ladBot[0]) * f,
        ladBot[1] + (ladTop[1] - ladBot[1]) * f,
        ladBot[2] + (ladTop[2] - ladBot[2]) * f,
      );
      stand.add(rung);
    }
  }

  // Crossbeams + curved steel fuselage U-cradle straps holding the MiG belly
  for (const cz of [-2.2, 0.0, 2.1]) {
    const cross = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.2, 0.2), rustSteelMat);
    cross.position.set(0, catwalkY - 0.06, cz);
    stand.add(cross);
  }

  // 3. Weathered Silver-Aluminum MiG-17 / MiG-19 Jet Fighter Fuselage (centered at y = 3.88m)
  const mig = new THREE.Group();
  mig.position.set(0, catwalkY + 0.84, -0.15);

  const migSkinMat = createWeatheredMigSkinMaterial();
  const intakeDarkMat = new THREE.MeshStandardMaterial({ color: 0x121518, roughness: 0.92 });
  const intakeInnerMat = new THREE.MeshStandardMaterial({ color: 0xbec4c8, roughness: 0.55, metalness: 0.3 });
  const canopyFrameMat = new THREE.MeshStandardMaterial({ color: 0x7c8379, roughness: 0.5, metalness: 0.4 });
  const canopyGlassMat = new THREE.MeshStandardMaterial({
    color: 0x586873,
    roughness: 0.22,
    metalness: 0.45,
    transparent: true,
    opacity: 0.78,
  });

  // Lathe profile rotated onto local Z axis: rear exhaust at z = -5.4, circular nose intake at z = +4.55!
  // LatheGeometry revolves around +Y, so rotating +90 deg around X maps Lathe +Y -> local +Z (nose)!
  const fuseProfile = [
    new THREE.Vector2(0.46, -5.35),
    new THREE.Vector2(0.56, -4.1),
    new THREE.Vector2(0.68, -2.2),
    new THREE.Vector2(0.75, -0.2),
    new THREE.Vector2(0.74, 1.65),
    new THREE.Vector2(0.70, 3.05),
    new THREE.Vector2(0.61, 4.15),
    new THREE.Vector2(0.52, 4.55), // rounded silver nose intake lip!
    new THREE.Vector2(0.44, 4.52), // intake lip inner turn
  ];
  const fuseGeom = new THREE.LatheGeometry(fuseProfile, 24);
  fuseGeom.rotateX(Math.PI / 2);
  const fuseMesh = new THREE.Mesh(fuseGeom, migSkinMat);
  fuseMesh.castShadow = true;
  fuseMesh.receiveShadow = true;
  mig.add(fuseMesh);

  // Deep dark circular nose air-intake cavity + signature central vertical bifurcated air-intake splitter wall (Photo 1!)
  const intakeCavity = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.43, 1.5, 20), intakeDarkMat);
  intakeCavity.rotation.x = Math.PI / 2;
  intakeCavity.position.z = 3.82;
  const splitterWall = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.82, 0.95), intakeInnerMat);
  splitterWall.position.set(0, 0, 4.02);
  const noseSensorBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.45), intakeDarkMat);
  noseSensorBox.position.set(0, 0.05, 4.22);
  mig.add(intakeCavity, splitterWall, noseSensorBox);

  // Lower nose cannon blister fairings on left & right cheeks (visible in Photo 2!)
  for (const side of [-1, 1]) {
    const blister = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.85, 8), migSkinMat);
    blister.rotation.x = Math.PI / 2;
    blister.position.set(side * 0.56, -0.16, 3.72);
    mig.add(blister);
  }

  // Steel holding straps clamping the forward fuselage onto the test frame (Photo 2!)
  for (const sz of [-1.8, 2.15]) {
    const strap = new THREE.Mesh(
      new THREE.TorusGeometry(0.76, 0.035, 6, 20, Math.PI * 1.35),
      darkIronMat,
    );
    strap.rotation.z = -Math.PI * 0.175;
    strap.position.z = sz;
    mig.add(strap);
  }

  // Iconic framed MiG bubble cockpit canopy + dorsal spine fairing (Photos 1 & 2!)
  const canopy = new THREE.Group();
  canopy.position.set(0, 0.66, 2.05);

  const glassBubble = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), canopyGlassMat);
  glassBubble.scale.set(0.88, 0.78, 2.25);
  canopy.add(glassBubble);

  // Heavy cast-metal windshield arch & sliding canopy frame ribs
  for (const fz of [-0.32, 0.18, 0.56]) {
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.032, 6, 14, Math.PI), canopyFrameMat);
    bow.position.set(0, -0.04, fz);
    canopy.add(bow);
  }
  const dorsalSpine = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 4.6, 10), migSkinMat);
  dorsalSpine.rotation.x = Math.PI / 2;
  dorsalSpine.position.set(0, 0.62, -0.85);
  mig.add(canopy, dorsalSpine);

  // Wing-root stubs where the swept wings were unbolted for railway-clearing clearance
  for (const side of [-1, 1]) {
    const rootStub = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.22, 2.45), migSkinMat);
    rootStub.position.set(side * 0.82, -0.08, 0.15);
    rootStub.castShadow = true;
    mig.add(rootStub);
  }

  // Tall signature swept-back MiG vertical tail fin & rudder (~55 deg sweep, towering in Photos 1 & 2!)
  const finShape = new THREE.Shape();
  finShape.moveTo(-2.55, 0.55); // dorsal fin fillet start
  finShape.lineTo(-3.35, 0.65); // main leading-edge root
  finShape.lineTo(-5.45, 2.78); // swept-back fin tip leading corner
  finShape.lineTo(-6.05, 2.72); // fin tip trailing corner
  finShape.lineTo(-5.32, 0.52); // rudder trailing root
  finShape.closePath();

  const finGeom = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 1,
  });
  finGeom.translate(0, 0, -0.06);
  // Rotate from XY plane into YZ plane (so X in shape -> local Z along fuselage!)
  finGeom.rotateY(-Math.PI / 2);
  const finMesh = new THREE.Mesh(finGeom, migSkinMat);
  finMesh.castShadow = true;
  finMesh.receiveShadow = true;
  mig.add(finMesh);

  // Short horizontal tailplane root stubs & dark jet exhaust nozzle ring
  for (const side of [-1, 1]) {
    const hStab = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.09, 0.85), migSkinMat);
    hStab.position.set(side * 0.65, 0.35, -4.75);
    hStab.rotation.y = -side * 0.42;
    mig.add(hStab);
  }
  const exhaustHole = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.41, 0.6, 16), intakeDarkMat);
  exhaustHole.rotation.x = Math.PI / 2;
  exhaustHole.position.z = -5.12;
  mig.add(exhaustHole);

  stand.add(mig);
  group.add(stand);

  return {
    group,
    label: {
      text: 'МиГ на оптической трассе',
      x: Math.round(mx * 10) / 10,
      z: Math.round(mz * 10) / 10,
      kind: 'landmark',
      yOffset: 7.4,
      priority: 2,
    },
  };
}

export function buildDetailedLandmarks(allBuildings, platforms, sampler) {
  const group = new THREE.Group();
  group.name = 'DetailedLandmarks';

  const genericBuildings = [];
  const andersenList = [];
  const kupinaList = [];
  const churchList = [];
  const stationList = [];
  const heroBrickList = [];
  const annex29AList = [];
  const geroev74List = [];
  const localRetailList = [];
  const geroevNeighborList = [];
  const civicItems = [];
  const lentaList = [];
  const goiTowerList = [];
  const extraLabels = [];
  const addedExtra = new Set();

  const pushExtraLabel = (text, b) => {
    if (addedExtra.has(text)) return;
    addedExtra.add(text);
    const { cx, cz } = centroidAndRadius(b.points);
    extraLabels.push({ text, x: Math.round(cx), z: Math.round(cz), kind: 'landmark', priority: 2 });
  };

  for (const b of allBuildings) {
    const lm = b.landmark;
    const nm = (b.name || '').toLowerCase();
    const st = (b.street || '').toLowerCase();
    const hn = (b.housenumber || '').toLowerCase();

    if (lm === 'andersengrad') {
      andersenList.push(b);
    } else if (lm === 'kupina_cathedral') {
      kupinaList.push(b);
    } else if (lm === 'church') {
      churchList.push(b);
    } else if (lm === 'station') {
      stationList.push(b);
    } else if (nm.includes('гипер лента') || (nm.includes('лента') && st.includes('александрова'))) {
      lentaList.push(b);
      pushExtraLabel('Гипер Лента', b);
    } else if (nm.includes('вертикал')) {
      goiTowerList.push(b);
      pushExtraLabel('Башня ГОИ «Вертикаль»', b);
    } else if (nm.includes('пирамида')) {
      civicItems.push({ kind: 'pyramid', building: b });
      pushExtraLabel('ТК «Пирамида»', b);
    } else if (nm.includes('дк строитель')) {
      civicItems.push({ kind: 'dk_stroitel', building: b });
      pushExtraLabel('ДК «Строитель»', b);
    } else if (nm === 'мэрия') {
      civicItems.push({ kind: 'city_hall', building: b });
      pushExtraLabel('Мэрия', b);
    } else if (nm.includes('галактика')) {
      civicItems.push({ kind: 'galaxy', building: b });
      pushExtraLabel('ТРЦ «Галактика»', b);
    } else if (nm.includes('энергетик')) {
      civicItems.push({ kind: 'skk_energetik', building: b });
      pushExtraLabel('СКК «Энергетик»', b);
    } else if (nm.includes('офис титан') || nm.includes('внипиэт')) {
      civicItems.push({ kind: 'office', building: b });
    } else if (st.includes('героев') && hn === '29а' && (b.height || 0) <= 8) {
      annex29AList.push(b);
    } else if (lm === 'geroev_29' || (st.includes('героев') && (hn === '31' || hn === '29' || hn === '29а'))) {
      heroBrickList.push(b);
      if (hn === '31') pushExtraLabel('пр. Героев, 31', b);
    } else if (lm === 'geroev_74') {
      geroev74List.push(b);
    } else if (
      nm.includes('робин гуд') ||
      nm.includes('крым') ||
      (st.includes('героев') && (hn === '29 б' || hn === '76 с2' || hn === '76а'))
    ) {
      localRetailList.push(b);
    } else if (
      b.district === 'geroev' &&
      (!b.holes || b.holes.length === 0) &&
      (b.height || 0) >= 12
    ) {
      geroevNeighborList.push(b);
    } else {
      genericBuildings.push(b);
    }
  }

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xe3b24c,
    roughness: 0.24,
    metalness: 0.78,
  });

  const silicateBrickMat = createGeroevSilicateBrickMaterial();
  const commercialMat = createModernCommercialMaterial('#c9a679', '#3b434d');
  const robinMat = createModernCommercialMaterial('#c75a45', '#4c5661');
  const galaxyMat = createModernCommercialMaterial('#3b78b8', '#333d4a');
  const glassOfficeMat = createModernCommercialMaterial('#6fa3c7', '#2f3a47');
  const civicMat = createCivicModernistMaterial('#ebe7de');
  const meriaBrickMat = createMeriaBrickMaterial();
  const redTileMat = createRedTileRoofMaterial();
  const stationMat = createKalishcheStationMaterial();

  const emissiveMaterials = [
    { mat: silicateBrickMat, sunset: 0.55, night: 1.45 },
    { mat: commercialMat, sunset: 0.7, night: 1.65 },
    { mat: robinMat, sunset: 0.65, night: 1.5 },
    { mat: galaxyMat, sunset: 0.75, night: 1.65 },
    { mat: glassOfficeMat, sunset: 0.6, night: 1.35 },
    { mat: civicMat, sunset: 0.5, night: 1.25 },
    { mat: meriaBrickMat, sunset: 0.55, night: 1.35 },
    { mat: stationMat, sunset: 0.6, night: 1.4 },
  ];

  for (const b of kupinaList) {
    group.add(buildKupinaCathedral(b, sampler, goldMat, emissiveMaterials));
  }
  for (const b of churchList) {
    group.add(buildTraditionalChurch(b, sampler, goldMat));
  }
  if (andersenList.length > 0) {
    group.add(buildAndersengradComplex(andersenList, sampler, redTileMat, emissiveMaterials));
  }
  if (stationList.length > 0 || (platforms && platforms.length > 0)) {
    group.add(buildStationsAndPlatforms(stationList, platforms, sampler, stationMat));
  }
  let civicHandles = null;
  if (civicItems.length > 0) {
    civicHandles = buildCivicLandmarks(
      civicItems,
      sampler,
      civicMat,
      galaxyMat,
      glassOfficeMat,
      meriaBrickMat,
      emissiveMaterials,
    );
    group.add(civicHandles.group);
    for (const lbl of civicHandles.extraCivicLabels) {
      extraLabels.push(lbl);
    }
  }
  if (
    heroBrickList.length > 0 ||
    annex29AList.length > 0 ||
    geroev74List.length > 0 ||
    localRetailList.length > 0 ||
    geroevNeighborList.length > 0
  ) {
    group.add(
      buildGeroevHomeDistrict(
        heroBrickList,
        annex29AList,
        geroev74List,
        localRetailList,
        geroevNeighborList,
        sampler,
        silicateBrickMat,
        commercialMat,
        robinMat,
        emissiveMaterials,
      ),
    );
  }

  for (const b of lentaList) {
    group.add(buildHyperLenta(b, sampler, emissiveMaterials));
  }
  for (const b of goiTowerList) {
    group.add(buildGoiVertikalTower(b, sampler, emissiveMaterials));
  }
  group.add(buildUstinskyCapeBeacon(sampler, emissiveMaterials));

  // Soviet MiG-17/19 Jet Target on the rotating rail carriage at the western tip of the 2.6 km GOI Optical Track!
  const goiMigTarget = buildGoiMigOpticalTarget(sampler);
  group.add(goiMigTarget.group);
  extraLabels.push(goiMigTarget.label);

  // 7. Iconic White Suspension Pedestrian Bridge over the Kovashi River to City Beach!
  const suspensionBridge = buildKovashiSuspensionBridge(sampler, emissiveMaterials);
  group.add(suspensionBridge.group);
  extraLabels.push(suspensionBridge.label);

  // 8. Mom & Archie (Jack Russell Terrier) opposite the rightmost entrance of пр. Героев, 29!
  const momAndArchie = buildMomAndArchieDiorama(sampler);
  group.add(momAndArchie.group);
  extraLabels.push(momAndArchie.label);

  return {
    group,
    genericBuildings,
    extraLabels,
    update(elapsed) {
      momAndArchie.update(elapsed);
      if (civicHandles) {
        for (const item of civicHandles.animatedCivic) {
          if (item.update) item.update(elapsed);
        }
      }
    },
    setTimeOfDay(tod) {
      for (const entry of emissiveMaterials) {
        if (tod === 'night') entry.mat.emissiveIntensity = entry.night;
        else if (tod === 'sunset') entry.mat.emissiveIntensity = entry.sunset;
        else entry.mat.emissiveIntensity = 0.0;
      }
      if (civicHandles) {
        for (const item of civicHandles.animatedCivic) {
          if (item.setTimeOfDay) item.setTimeOfDay(tod);
        }
      }
    },
  };
}
