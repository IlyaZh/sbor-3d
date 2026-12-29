import * as THREE from 'three';

function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const SKY_GRADIENTS = {
  day: {
    top: new THREE.Color(0x6ba3d6),
    horizon: new THREE.Color(0xdce9f5),
    sunColor: 0xfff6d6,
    sunPos: new THREE.Vector3(3600, 4400, 2600),
    sunVisible: true,
    moonVisible: false,
    starsOpacity: 0.0,
    cloudColor: 0xffffff,
    cloudOpacity: 0.78,
  },
  sunset: {
    top: new THREE.Color(0x3a4d7a),
    horizon: new THREE.Color(0xf2a574),
    sunColor: 0xffa64d,
    // Low golden sun setting directly over the Gulf of Finland (West-Northwest)!
    sunPos: new THREE.Vector3(-5600, 820, -2100),
    sunVisible: true,
    moonVisible: false,
    starsOpacity: 0.18,
    cloudColor: 0xffd2b3,
    cloudOpacity: 0.72,
  },
  night: {
    top: new THREE.Color(0x060d1c),
    horizon: new THREE.Color(0x162844),
    sunColor: 0xfff6d6,
    sunPos: new THREE.Vector3(-3200, 3200, 2200),
    sunVisible: false,
    moonVisible: true,
    starsOpacity: 0.92,
    cloudColor: 0x263854,
    cloudOpacity: 0.42,
  },
};

/**
 * Create a smooth radial glow sprite texture for the Sun & Moon disks.
 */
function createGlowTexture(innerHex, midHex) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0, innerHex);
  g.addColorStop(0.28, midHex);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Build Cinematic Sky Dome (gradient shader), Sun/Moon, Starfield, Drifting Clouds, and Winter/Snow system!
 */
export function buildAtmosphere(scene, cityHandles) {
  const skyGroup = new THREE.Group();
  skyGroup.name = 'CinematicAtmosphere';

  // 1. Gradient Sky Dome
  const skyUniforms = {
    topColor: { value: SKY_GRADIENTS.day.top.clone() },
    bottomColor: { value: SKY_GRADIENTS.day.horizon.clone() },
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPosition = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      varying vec3 vWorldPosition;
      void main() {
        float h = normalize(vWorldPosition).y;
        float t = pow(max(h, 0.0), 0.55);
        gl_FragColor = vec4(mix(bottomColor, topColor, t), 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(9500, 24, 16), skyMat);
  skyGroup.add(skyDome);

  // 2. Sun & Moon glowing disks
  const sunSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: createGlowTexture('rgba(255,252,230,1)', 'rgba(255,205,120,0.65)'),
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  sunSprite.scale.set(1600, 1600, 1);
  skyGroup.add(sunSprite);

  const moonSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: createGlowTexture('rgba(235,244,255,1)', 'rgba(170,205,245,0.45)'),
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  moonSprite.scale.set(780, 780, 1);
  moonSprite.position.set(-4200, 3400, 2800);
  moonSprite.visible = false;
  skyGroup.add(moonSprite);

  // 3. Starfield (~1,400 stars across the upper celestial sphere)
  const starCount = 1400;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = hash(i * 3.1) * Math.PI * 2;
    const phi = Math.acos(0.12 + hash(i * 5.7) * 0.88);
    const r = 8200;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeom = new THREE.BufferGeometry();
  starGeom.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0xf1f5ff,
    size: 26,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    fog: false,
  });
  const stars = new THREE.Points(starGeom, starMat);
  skyGroup.add(stars);

  // 4. Drifting Stylized Baltic Clouds (28 soft multi-puff clusters drifting slowly from the Gulf of Finland)
  const cloudGroup = new THREE.Group();
  const cloudMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const puffGeom = new THREE.DodecahedronGeometry(1, 1);
  const clouds = [];

  for (let i = 0; i < 26; i++) {
    const cluster = new THREE.Group();
    const puffs = 3 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const m = new THREE.Mesh(puffGeom, cloudMat);
      const sx = 65 + hash(i * 11 + p) * 85;
      const sy = 22 + hash(i * 13 + p) * 20;
      const sz = 55 + hash(i * 17 + p) * 65;
      m.scale.set(sx, sy, sz);
      m.position.set((p - 1.2) * 68, (hash(i + p * 7) - 0.5) * 18, (hash(i * 3 + p) - 0.5) * 50);
      cluster.add(m);
    }
    const cx = -4200 + hash(i * 23) * 8400;
    const cz = -3500 + hash(i * 29) * 11000;
    const cy = 620 + hash(i * 31) * 320;
    cluster.position.set(cx, cy, cz);
    cloudGroup.add(cluster);
    clouds.push({ mesh: cluster, speed: 6 + hash(i * 37) * 7 });
  }
  skyGroup.add(cloudGroup);

  // 5. Falling Snow Particle System (~3,200 gentle snowflakes orbiting the camera when Snow mode is active!)
  const snowCount = 3200;
  const snowSpan = 420;
  const snowHeight = 220;
  const snowPos = new Float32Array(snowCount * 3);
  const snowSeeds = new Float32Array(snowCount);
  for (let i = 0; i < snowCount; i++) {
    snowPos[i * 3] = (hash(i * 11.3) - 0.5) * snowSpan;
    snowPos[i * 3 + 1] = hash(i * 17.9) * snowHeight;
    snowPos[i * 3 + 2] = (hash(i * 23.1) - 0.5) * snowSpan;
    snowSeeds[i] = hash(i * 7.7) * Math.PI * 2;
  }
  const snowGeom = new THREE.BufferGeometry();
  snowGeom.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  const snowTex = createGlowTexture('rgba(255,255,255,0.95)', 'rgba(235,245,255,0.55)');
  const snowMat = new THREE.PointsMaterial({
    color: 0xffffff,
    map: snowTex,
    size: 2.8,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const snowPoints = new THREE.Points(snowGeom, snowMat);
  snowPoints.visible = false;
  snowPoints.frustumCulled = false;
  scene.add(snowPoints);

  scene.add(skyGroup);

  // Season state ('summer' | 'winter' | 'snow')
  let currentSeason = 'summer';
  let currentTod = 'day';

  // Store original terrain/water/pine colors so switching Summer <-> Winter is instant and lossless!
  const winterTint = new THREE.Color(0xf0f6fc);
  const summerTint = new THREE.Color(0xffffff);

  // Preserve original summer terrain texture so Summer <-> Winter swap is instant and truly snow-white!
  const summerTerrainMap =
    cityHandles && cityHandles.terrain && cityHandles.terrain.terrainMat
      ? cityHandles.terrain.terrainMat.map
      : null;

  function applySeason(season) {
    currentSeason = season;
    const isWinter = season === 'winter' || season === 'snow';
    snowPoints.visible = season === 'snow';

    if (cityHandles) {
      // Crisp snow-white winter ground (hides summer green lawns!) vs rich summer draped texture
      if (cityHandles.terrain && cityHandles.terrain.terrainMat) {
        const tm = cityHandles.terrain.terrainMat;
        tm.map = isWinter ? null : summerTerrainMap;
        tm.color.setHex(isWinter ? 0xeaf2f8 : 0xffffff);
        tm.emissive = new THREE.Color(isWinter ? 0x1d293a : 0x000000);
        tm.emissiveIntensity = isWinter ? (currentTod === 'night' ? 0.14 : 0.22) : 0;
        tm.needsUpdate = true;
      }
      if (cityHandles.terrain && cityHandles.terrain.skirtMat) {
        cityHandles.terrain.skirtMat.color.setHex(
          isWinter ? (currentTod === 'night' ? 0x1a2638 : 0xe4edf5) : currentTod === 'night' ? 0x121926 : 0xe2e0da,
        );
      }
      // Frosty snow-dusted roofs
      if (cityHandles.roofMat) {
        cityHandles.roofMat.color.copy(isWinter ? winterTint : summerTint);
        cityHandles.roofMat.emissive = new THREE.Color(isWinter ? 0x3b4858 : 0x000000);
        cityHandles.roofMat.emissiveIntensity = isWinter ? (currentTod === 'night' ? 0.15 : 0.45) : 0;
      }
      // Icy pale Baltic bay & Kovashi River in winter
      if (cityHandles.water) {
        if (isWinter) {
          cityHandles.water.material.color.setHex(currentTod === 'night' ? 0x1c314a : 0x8fb0cc);
          cityHandles.water.material.roughness = 0.42;
        } else {
          cityHandles.water.material.roughness = 0.18;
        }
      }
      // Snow-frosted pine crowns
      if (cityHandles.pines && cityHandles.pines.crownMesh) {
        cityHandles.pines.crownMesh.material.color.setHex(isWinter ? 0xd9e8e4 : 0xffffff);
      }
      // Snowy Baltic dunes
      if (cityHandles.coastalDunes) {
        cityHandles.coastalDunes.traverse((obj) => {
          if (obj.isMesh && obj.material && obj.material.map && obj.material.vertexColors) {
            obj.material.emissive = new THREE.Color(isWinter ? 0x364252 : 0x000000);
            obj.material.emissiveIntensity = isWinter ? (currentTod === 'night' ? 0.12 : 0.42) : 0;
          }
        });
      }
      // Snowy Kotlovan ("Belye Peski" tubing hill in winter!)
      if (cityHandles.kotlovan) {
        cityHandles.kotlovan.setWinter(isWinter, currentTod);
      }
    }
  }

  function applyTimeOfDay(tod) {
    currentTod = tod;
    const g = SKY_GRADIENTS[tod] || SKY_GRADIENTS.day;
    skyUniforms.topColor.value.copy(g.top);
    skyUniforms.bottomColor.value.copy(g.horizon);

    sunSprite.position.copy(g.sunPos);
    sunSprite.visible = g.sunVisible;
    moonSprite.visible = g.moonVisible;
    starMat.opacity = g.starsOpacity;
    cloudMat.color.setHex(g.cloudColor);
    cloudMat.opacity = g.cloudOpacity;

    if (currentSeason !== 'summer') {
      applySeason(currentSeason);
    }
  }

  return {
    applyTimeOfDay,
    applySeason,
    update(dt, elapsed, cameraPos) {
      // Keep sky dome & stars centered on camera so horizon is infinite
      skyDome.position.copy(cameraPos);
      stars.position.copy(cameraPos);

      // Drift Baltic clouds gently Eastward from the Gulf of Finland
      for (let i = 0; i < clouds.length; i++) {
        const c = clouds[i];
        c.mesh.position.x += c.speed * dt;
        if (c.mesh.position.x > 4600) c.mesh.position.x = -4600;
      }

      // Animate falling snowflakes around the camera
      if (snowPoints.visible) {
        snowPoints.position.set(cameraPos.x, Math.max(0, cameraPos.y - snowHeight * 0.45), cameraPos.z);
        const attr = snowGeom.attributes.position;
        for (let i = 0; i < snowCount; i++) {
          let y = attr.getY(i) - (9.5 + (i % 5) * 1.4) * dt;
          let x = attr.getX(i) + Math.sin(elapsed * 0.9 + snowSeeds[i]) * 2.2 * dt;
          if (y < 0) y += snowHeight;
          if (x > snowSpan * 0.5) x -= snowSpan;
          if (x < -snowSpan * 0.5) x += snowSpan;
          attr.setXY(i, x, y);
        }
        attr.needsUpdate = true;
      }
    },
  };
}
