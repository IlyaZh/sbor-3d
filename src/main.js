import * as THREE from 'three';
import { buildCityScene } from './sceneBuilder.js';
import { buildLivingCity } from './livingCity.js';
import { buildAtmosphere } from './atmosphere.js';
import { CameraController } from './controls.js';

const SHADOW_EXTENT = 5400;

const QUALITY_TIERS = [
  { id: 'low', label: 'Низкое', dprCap: 1.0, shadows: false, treeDensity: 0.25, edges: false },
  { id: 'medium', label: 'Среднее', dprCap: 1.25, shadows: true, treeDensity: 0.6, edges: false },
  { id: 'high', label: 'Высокое', dprCap: 1.75, shadows: true, treeDensity: 1.0, edges: true },
];

const TIME_PRESETS = {
  day: {
    sky: 0xd8e6f3,
    fogDensity: 0.00011,
    hemiSky: 0xf0f7ff,
    hemiGround: 0xc7c2b6,
    hemiIntensity: 0.92,
    sunColor: 0xfff6e8,
    sunIntensity: 1.32,
    sunPos: [2000, 2800, 1600],
    fillColor: 0xcde2f7,
    fillIntensity: 0.32,
    waterColor: 0x4f91cf,
    skirtColor: 0xe2e0da,
    exposure: 1.04,
  },
  sunset: {
    sky: 0xe6b08c,
    fogDensity: 0.00013,
    hemiSky: 0xffd2b0,
    hemiGround: 0x6b5c62,
    hemiIntensity: 0.86,
    sunColor: 0xff8c42,
    sunIntensity: 1.65,
    sunPos: [-3400, 680, -1400],
    fillColor: 0x8ea7cc,
    fillIntensity: 0.38,
    waterColor: 0x5c7aa6,
    skirtColor: 0xcab9ab,
    exposure: 1.06,
  },
  night: {
    sky: 0x0e192b,
    fogDensity: 0.00014,
    hemiSky: 0x263c5e,
    hemiGround: 0x111722,
    hemiIntensity: 0.54,
    sunColor: 0x8eb4e6,
    sunIntensity: 0.44,
    sunPos: [-1600, 2200, 1400],
    fillColor: 0x223859,
    fillIntensity: 0.26,
    waterColor: 0x162d4d,
    skirtColor: 0x121926,
    exposure: 1.12,
  },
};

const BUILDING_TYPE_RU = {
  apartments: 'Многоквартирный дом',
  house: 'Частный дом',
  detached: 'Коттедж',
  retail: 'Торговое здание',
  commercial: 'Коммерческое здание',
  office: 'Офисное здание',
  public: 'Общественное здание',
  school: 'Школа',
  kindergarten: 'Детский сад',
  church: 'Храм',
  cathedral: 'Собор',
  industrial: 'Промышленный корпус',
  warehouse: 'Склад',
  garages: 'Гаражи',
  garage: 'Гараж',
  train_station: 'Ж/д вокзал',
  yes: 'Здание',
};

// DOM references
const canvas = document.getElementById('scene-canvas');
const labelsLayer = document.getElementById('labels-layer');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingText = document.getElementById('loading-text');
const sceneStatsEl = document.getElementById('scene-stats');
const modeBadgeEl = document.getElementById('mode-badge');
const fpsValueEl = document.getElementById('fps-value');
const altValueEl = document.getElementById('alt-value');
const controlsHelpEl = document.getElementById('controls-help');
const btnToggleMode = document.getElementById('btn-toggle-mode');
const btnAutoTour = document.getElementById('btn-auto-tour');
const presetButtons = document.querySelectorAll('[data-preset]');
const qualityButtons = document.querySelectorAll('[data-quality]');
const timeButtons = document.querySelectorAll('[data-time]');
const seasonButtons = document.querySelectorAll('[data-season]');
const qualityStatusEl = document.getElementById('quality-status');
const toggleEdgesEl = document.getElementById('toggle-edges');
const toggleShadowsEl = document.getElementById('toggle-shadows');
const toggleLabelsEl = document.getElementById('toggle-labels');
const flyPromptEl = document.getElementById('fly-prompt');
const crosshairEl = document.getElementById('crosshair');
const searchInputEl = document.getElementById('search-input');
const searchResultsEl = document.getElementById('search-results');
const infoCardEl = document.getElementById('building-info-card');
const infoTitleEl = document.getElementById('info-title');
const infoMetaEl = document.getElementById('info-meta');
const infoCloseBtn = document.getElementById('info-close');
const minimapWrapEl = document.getElementById('minimap-wrap');
const minimapCanvas = document.getElementById('minimap-canvas');
const btnOpenHud = document.getElementById('btn-open-hud');
const btnCloseHud = document.getElementById('btn-close-hud');
const btnMobileTour = document.getElementById('btn-mobile-tour');
const btnToggleMinimap = document.getElementById('btn-toggle-minimap');
const hudBackdropEl = document.getElementById('hud-backdrop');

const isTouchDevice =
  window.matchMedia('(pointer: coarse)').matches ||
  'ontouchstart' in window ||
  navigator.maxTouchPoints > 0;
const isMobileViewport = () => window.innerWidth <= 768;

if (isTouchDevice) {
  document.body.classList.add('is-touch');
}

function setHudCollapsed(collapsed) {
  document.body.classList.toggle('hud-collapsed', collapsed);
  if (hudBackdropEl) {
    hudBackdropEl.classList.toggle('hidden', collapsed || !isMobileViewport());
  }
}

function setMinimapVisible(visible) {
  if (minimapWrapEl) {
    minimapWrapEl.classList.toggle('hidden', !visible);
  }
  if (btnToggleMinimap) {
    btnToggleMinimap.classList.toggle('active', visible);
  }
  if (visible && isMobileViewport() && infoCardEl) {
    infoCardEl.classList.add('hidden');
  }
}

// On mobile start with collapsed HUD and hidden minimap so the 3D city fills the screen
setHudCollapsed(isMobileViewport());
setMinimapVisible(!isMobileViewport());

if (btnOpenHud) {
  btnOpenHud.addEventListener('click', (e) => {
    e.stopPropagation();
    setHudCollapsed(false);
  });
}

if (btnCloseHud) {
  btnCloseHud.addEventListener('click', (e) => {
    e.stopPropagation();
    setHudCollapsed(true);
  });
}

if (hudBackdropEl) {
  hudBackdropEl.addEventListener('click', (e) => {
    e.stopPropagation();
    setHudCollapsed(true);
  });
}

if (btnToggleMinimap) {
  btnToggleMinimap.addEventListener('click', (e) => {
    e.stopPropagation();
    const currentlyHidden = minimapWrapEl && minimapWrapEl.classList.contains('hidden');
    setMinimapVisible(Boolean(currentlyHidden));
  });
}

// Renderer
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;

// Scene & fog
const scene = new THREE.Scene();
scene.background = new THREE.Color(TIME_PRESETS.day.sky);
scene.fog = new THREE.FogExp2(TIME_PRESETS.day.sky, TIME_PRESETS.day.fogDensity);

// Camera
const camera = new THREE.PerspectiveCamera(
  58,
  window.innerWidth / window.innerHeight,
  2.5,
  20000,
);

// Lights
const hemiLight = new THREE.HemisphereLight(0xf0f7ff, 0xc7c2b6, 0.92);
hemiLight.position.set(0, 800, 0);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xfff6e8, 1.32);
dirLight.position.set(2000, 2800, 1600);
dirLight.target.position.set(-1200, 0, 1500);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(2048, 2048);
dirLight.shadow.camera.near = 200;
dirLight.shadow.camera.far = 13500;
dirLight.shadow.camera.left = -SHADOW_EXTENT;
dirLight.shadow.camera.right = SHADOW_EXTENT;
dirLight.shadow.camera.top = SHADOW_EXTENT;
dirLight.shadow.camera.bottom = -SHADOW_EXTENT;
dirLight.shadow.bias = -0.0004;
dirLight.shadow.normalBias = 0.8;
scene.add(dirLight);
scene.add(dirLight.target);

const fillLight = new THREE.DirectionalLight(0xcde2f7, 0.32);
fillLight.position.set(-1600, 600, -700);
scene.add(fillLight);

// Subsystems & state
let cityHandles = null;
let livingCity = null;
let atmosphere = null;
let cityDataRaw = null;
let searchIndex = [];
let buildingLookup = [];
let minimapBaseCanvas = null;

let currentTimeOfDay = 'day';
let currentSeason = 'summer';
let labelsVisible = true;
let labelNodes = [];

let qualityMode = 'auto';
let currentTierIndex = isMobileViewport() || isTouchDevice ? 1 : 2;
let userEdgesOverride = null;
let userShadowsOverride = null;
let autoLowSeconds = 0;
let autoHighSeconds = 0;
let autoCooldown = 3.0;

function applyTimeOfDay(tod) {
  const preset = TIME_PRESETS[tod];
  if (!preset) return;
  currentTimeOfDay = tod;

  scene.background.setHex(preset.sky);
  scene.fog.color.setHex(preset.sky);
  scene.fog.density = preset.fogDensity;

  hemiLight.color.setHex(preset.hemiSky);
  hemiLight.groundColor.setHex(preset.hemiGround);
  hemiLight.intensity = preset.hemiIntensity;

  dirLight.color.setHex(preset.sunColor);
  dirLight.intensity = preset.sunIntensity;
  dirLight.position.set(preset.sunPos[0], preset.sunPos[1], preset.sunPos[2]);

  fillLight.color.setHex(preset.fillColor);
  fillLight.intensity = preset.fillIntensity;
  renderer.toneMappingExposure = preset.exposure;

  document.body.classList.toggle('theme-night', tod === 'night');

  if (cityHandles) {
    if (cityHandles.water) {
      cityHandles.water.material.color.setHex(preset.waterColor);
    }
    if (cityHandles.terrain && cityHandles.terrain.skirtMat) {
      cityHandles.terrain.skirtMat.color.setHex(preset.skirtColor);
    }
    if (cityHandles.archetypeSuite) {
      cityHandles.archetypeSuite.setTimeOfDay(tod);
    }
    if (cityHandles.landmarks) {
      cityHandles.landmarks.setTimeOfDay(tod);
    }
    if (cityHandles.lighthouse) {
      cityHandles.lighthouse.setTimeOfDay(tod);
    }
    if (cityHandles.kotlovan) {
      cityHandles.kotlovan.setTimeOfDay(tod);
    }
  }

  if (livingCity) livingCity.setTimeOfDay(tod);
  if (atmosphere) atmosphere.applyTimeOfDay(tod);

  renderer.shadowMap.needsUpdate = true;

  timeButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.time === tod);
  });
}

function applySeason(season) {
  currentSeason = season;
  if (atmosphere) atmosphere.applySeason(season);
  seasonButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.season === season);
  });
}

function applyQualityTier(tierIndex) {
  currentTierIndex = THREE.MathUtils.clamp(tierIndex, 0, QUALITY_TIERS.length - 1);
  const tier = QUALITY_TIERS[currentTierIndex];

  const targetDpr = Math.min(window.devicePixelRatio || 1, tier.dprCap);
  if (Math.abs(renderer.getPixelRatio() - targetDpr) > 0.01) {
    renderer.setPixelRatio(targetDpr);
  }

  const shadowsOn = userShadowsOverride !== null ? userShadowsOverride : tier.shadows;
  const edgesOn = userEdgesOverride !== null ? userEdgesOverride : tier.edges;

  dirLight.castShadow = shadowsOn;
  renderer.shadowMap.enabled = shadowsOn;
  renderer.shadowMap.needsUpdate = true;

  if (cityHandles) {
    if (cityHandles.edgeLines) {
      cityHandles.edgeLines.visible = edgesOn;
    }
    if (cityHandles.pines) {
      cityHandles.pines.setDensity(tier.treeDensity);
      cityHandles.pines.crownMesh.castShadow = shadowsOn && currentTierIndex >= 1;
    }
  }

  if (toggleShadowsEl) toggleShadowsEl.checked = shadowsOn;
  if (toggleEdgesEl) toggleEdgesEl.checked = edgesOn;

  if (qualityStatusEl) {
    qualityStatusEl.textContent =
      qualityMode === 'auto' ? `Авто → ${tier.label}` : tier.label;
  }

  qualityButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.quality === qualityMode);
  });
}

function setQualityMode(mode) {
  qualityMode = mode;
  userEdgesOverride = null;
  userShadowsOverride = null;
  autoLowSeconds = 0;
  autoHighSeconds = 0;

  if (mode === 'high') applyQualityTier(2);
  else if (mode === 'medium') applyQualityTier(1);
  else if (mode === 'low') applyQualityTier(0);
  else {
    autoCooldown = 2.0;
    applyQualityTier(currentTierIndex);
  }
}

qualityButtons.forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    setQualityMode(btn.dataset.quality);
  });
});

timeButtons.forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    applyTimeOfDay(btn.dataset.time);
  });
});

seasonButtons.forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    applySeason(btn.dataset.season);
  });
});

if (toggleEdgesEl) {
  toggleEdgesEl.addEventListener('change', (e) => {
    e.stopPropagation();
    userEdgesOverride = toggleEdgesEl.checked;
    applyQualityTier(currentTierIndex);
  });
}

if (toggleShadowsEl) {
  toggleShadowsEl.addEventListener('change', (e) => {
    e.stopPropagation();
    userShadowsOverride = toggleShadowsEl.checked;
    applyQualityTier(currentTierIndex);
  });
}

if (toggleLabelsEl) {
  toggleLabelsEl.addEventListener('change', (e) => {
    e.stopPropagation();
    labelsVisible = toggleLabelsEl.checked;
    if (labelsLayer) {
      labelsLayer.classList.toggle('hidden', !labelsVisible);
    }
  });
}

// 3D Landmark & Street Labels overlay
const _projVec = new THREE.Vector3();

function initLabels(labels) {
  if (!labelsLayer) return;
  labelsLayer.innerHTML = '';
  labelNodes = [];

  for (const l of labels) {
    const el = document.createElement('div');
    el.className = `map-label kind-${l.kind}`;
    el.textContent = l.text;
    labelsLayer.appendChild(el);
    labelNodes.push({
      el,
      pos: new THREE.Vector3(l.x, l.y, l.z),
      kind: l.kind,
      maxDist: l.kind === 'street' ? 1900 : l.kind === 'water' ? 6500 : 8500,
    });
  }
}

function updateLabels() {
  if (!labelsVisible || labelNodes.length === 0) return;

  const w = window.innerWidth;
  const h = window.innerHeight;

  for (let i = 0; i < labelNodes.length; i++) {
    const item = labelNodes[i];
    const dist = camera.position.distanceTo(item.pos);
    if (dist > item.maxDist) {
      item.el.style.display = 'none';
      continue;
    }

    _projVec.copy(item.pos).project(camera);
    if (_projVec.z > 1 || _projVec.z < -1) {
      item.el.style.display = 'none';
      continue;
    }

    const sx = (_projVec.x * 0.5 + 0.5) * w;
    const sy = (-_projVec.y * 0.5 + 0.5) * h;

    if (sx < -80 || sx > w + 80 || sy < -40 || sy > h + 40) {
      item.el.style.display = 'none';
      continue;
    }

    const fade = THREE.MathUtils.clamp(1 - (dist - item.maxDist * 0.65) / (item.maxDist * 0.35), 0.15, 1);
    item.el.style.display = 'block';
    item.el.style.opacity = fade.toFixed(2);
    item.el.style.transform = `translate(-50%, -50%) translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
  }
}

// Building Search Index & Click-to-Inspect
function buildSearchAndInspectIndex(data) {
  searchIndex = [];
  buildingLookup = [];

  for (const b of data.buildings || []) {
    if (!b.points || b.points.length < 3) continue;
    let cx = 0, cz = 0;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of b.points) {
      cx += p[0];
      cz += p[1];
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
    }
    cx /= b.points.length;
    cz /= b.points.length;

    const addr = [b.street, b.housenumber].filter(Boolean).join(', ');
    const title = b.name ? (addr ? `${b.name} (${addr})` : b.name) : addr || BUILDING_TYPE_RU[b.type] || 'Здание';

    const rec = {
      title,
      name: b.name || '',
      addr,
      type: BUILDING_TYPE_RU[b.type] || b.type || 'Здание',
      height: Math.round(b.height || 15),
      floors: Math.max(1, Math.round((b.height || 15) / 3)),
      cx,
      cz,
      minX,
      maxX,
      minZ,
      maxZ,
      searchKey: `${b.name || ''} ${b.street || ''} ${b.housenumber || ''}`.toLowerCase(),
    };

    buildingLookup.push(rec);
    if (b.name || (b.street && b.housenumber)) {
      searchIndex.push(rec);
    }
  }
}

function showBuildingInfo(rec, refPos = camera.position) {
  if (!infoCardEl || !rec) return;
  infoTitleEl.textContent = rec.name || rec.addr || rec.type;
  const dist = Math.round(Math.hypot(refPos.x - rec.cx, refPos.z - rec.cz));
  const lines = [];
  if (rec.addr && rec.name) lines.push(`Адрес: ${rec.addr}`);
  lines.push(`Тип: ${rec.type}`);
  lines.push(`Высота: ~${rec.height} м (~${rec.floors} эт.)`);
  lines.push(`До камеры: ${dist} м`);
  infoMetaEl.innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
  infoCardEl.classList.remove('hidden');
  if (isMobileViewport()) {
    setMinimapVisible(false);
  }
}

function flyToBuilding(rec) {
  if (!cityHandles) return;
  const y = cityHandles.sampler.getLandElevation(rec.cx, rec.cz);
  const offset = Math.max(65, rec.height * 2.4 + 35);
  const targetPos = new THREE.Vector3(rec.cx + offset * 0.72, y + Math.max(38, rec.height * 1.6), rec.cz + offset * 0.72);
  const targetLook = new THREE.Vector3(rec.cx, y + rec.height * 0.45, rec.cz);
  controller.stopTour();
  controller.flyTo(targetPos, targetLook, 1.45);
  showBuildingInfo(rec, targetPos);
  if (isMobileViewport()) {
    setHudCollapsed(true);
  }
}

if (infoCloseBtn) {
  infoCloseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    infoCardEl.classList.add('hidden');
  });
}

if (searchInputEl && searchResultsEl) {
  searchInputEl.addEventListener('input', () => {
    const q = searchInputEl.value.trim().toLowerCase();
    if (q.length < 2) {
      searchResultsEl.classList.add('hidden');
      searchResultsEl.innerHTML = '';
      return;
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    const matches = [];
    for (let i = 0; i < searchIndex.length && matches.length < 7; i++) {
      const item = searchIndex[i];
      if (tokens.every((tok) => item.searchKey.includes(tok))) {
        matches.push(item);
      }
    }

    if (matches.length === 0) {
      searchResultsEl.innerHTML = '<div class="search-empty">Ничего не найдено</div>';
      searchResultsEl.classList.remove('hidden');
      return;
    }

    searchResultsEl.innerHTML = '';
    for (const m of matches) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'search-item';
      btn.textContent = m.title;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        searchInputEl.value = m.title;
        searchResultsEl.classList.add('hidden');
        flyToBuilding(m);
      });
      searchResultsEl.appendChild(btn);
    }
    searchResultsEl.classList.remove('hidden');
  });

  searchInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const first = searchResultsEl.querySelector('.search-item');
      if (first) first.click();
    } else if (e.key === 'Escape') {
      searchResultsEl.classList.add('hidden');
      searchInputEl.blur();
    }
  });
}

// Click/tap any building on the canvas (in Orbit mode, short single-finger non-drag tap) to inspect!
const raycaster = new THREE.Raycaster();
const ndcPointer = new THREE.Vector2();
let pointerDownPos = null;
const activePointers = new Set();

canvas.addEventListener('pointerdown', (e) => {
  activePointers.add(e.pointerId);
  if (activePointers.size === 1 && e.isPrimary) {
    pointerDownPos = { x: e.clientX, y: e.clientY };
  } else {
    pointerDownPos = null;
  }
});

canvas.addEventListener('pointercancel', (e) => {
  activePointers.delete(e.pointerId);
  pointerDownPos = null;
});

canvas.addEventListener('pointerup', (e) => {
  activePointers.delete(e.pointerId);
  if (!pointerDownPos || !e.isPrimary || !cityHandles || controller.mode !== 'orbit') return;
  const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  pointerDownPos = null;
  if (moveDist > (isTouchDevice ? 12 : 6)) return;

  ndcPointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  ndcPointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(ndcPointer, camera);

  // Intersect ground/city geometry to find exact world (x, z)
  const hits = raycaster.intersectObjects(cityHandles.cityGroup.children, true);
  if (hits.length === 0) return;

  const pt = hits[0].point;
  let best = null;
  let bestDist = 36;
  for (let i = 0; i < buildingLookup.length; i++) {
    const b = buildingLookup[i];
    if (pt.x >= b.minX - 6 && pt.x <= b.maxX + 6 && pt.z >= b.minZ - 6 && pt.z <= b.maxZ + 6) {
      const d = Math.hypot(pt.x - b.cx, pt.z - b.cz);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
  }
  if (best) showBuildingInfo(best);
});

// Interactive Minimap Radar (bottom-right corner)
function initMinimap(data, bounds) {
  if (!minimapCanvas) return;
  const size = minimapCanvas.width;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const ctx = off.getContext('2d');

  const spanX = bounds.maxX - bounds.minX;
  const spanZ = bounds.maxZ - bounds.minZ;
  const toX = (x) => ((x - bounds.minX) / spanX) * size;
  const toY = (z) => ((z - bounds.minZ) / spanZ) * size;

  ctx.fillStyle = '#e5e2db';
  ctx.fillRect(0, 0, size, size);

  // Forests
  ctx.fillStyle = '#89ad82';
  for (const f of data.forests || []) {
    if (!f.points || f.points.length < 3) continue;
    ctx.beginPath();
    ctx.moveTo(toX(f.points[0][0]), toY(f.points[0][1]));
    for (let i = 1; i < f.points.length; i++) ctx.lineTo(toX(f.points[i][0]), toY(f.points[i][1]));
    ctx.closePath();
    ctx.fill();
  }

  // Water
  ctx.fillStyle = '#5390c8';
  for (const w of data.water || []) {
    if (!w.points || w.points.length < 3) continue;
    ctx.beginPath();
    ctx.moveTo(toX(w.points[0][0]), toY(w.points[0][1]));
    for (let i = 1; i < w.points.length; i++) ctx.lineTo(toX(w.points[i][0]), toY(w.points[i][1]));
    ctx.closePath();
    ctx.fill();
  }

  // Major roads
  ctx.strokeStyle = '#6b7280';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  for (const r of data.roads || []) {
    if (!r.points || r.points.length < 2 || r.type === 'service') continue;
    ctx.moveTo(toX(r.points[0][0]), toY(r.points[0][1]));
    for (let i = 1; i < r.points.length; i++) ctx.lineTo(toX(r.points[i][0]), toY(r.points[i][1]));
  }
  ctx.stroke();

  // Buildings
  ctx.fillStyle = '#475569';
  for (const b of data.buildings || []) {
    if (!b.points || b.points.length < 3) continue;
    const p = b.points[0];
    ctx.fillRect(toX(p[0]) - 0.6, toY(p[1]) - 0.6, 1.3, 1.3);
  }

  minimapBaseCanvas = off;

  // Click anywhere on the minimap to smoothly fly there!
  minimapCanvas.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!cityHandles) return;
    const rect = minimapCanvas.getBoundingClientRect();
    const u = (e.clientX - rect.left) / rect.width;
    const v = (e.clientY - rect.top) / rect.height;
    const wx = bounds.minX + u * spanX;
    const wz = bounds.minZ + v * spanZ;
    const wy = cityHandles.sampler.getLandElevation(wx, wz);
    controller.stopTour();
    controller.flyTo(
      new THREE.Vector3(wx + 120, Math.max(95, wy + 90), wz + 120),
      new THREE.Vector3(wx, wy + 10, wz),
      1.3,
    );
  });
}

const _camDir = new THREE.Vector3();
function updateMinimap() {
  if (!minimapCanvas || !minimapBaseCanvas || !cityHandles) return;
  if (minimapWrapEl && minimapWrapEl.classList.contains('hidden')) return;
  const ctx = minimapCanvas.getContext('2d');
  const size = minimapCanvas.width;
  const b = cityHandles.bounds;

  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(minimapBaseCanvas, 0, 0);

  const cx = THREE.MathUtils.clamp(((camera.position.x - b.minX) / (b.maxX - b.minX)) * size, 4, size - 4);
  const cy = THREE.MathUtils.clamp(((camera.position.z - b.minZ) / (b.maxZ - b.minZ)) * size, 4, size - 4);

  camera.getWorldDirection(_camDir);
  const ang = Math.atan2(_camDir.z, _camDir.x);

  // Camera FOV cone wedge
  ctx.fillStyle = 'rgba(239, 68, 68, 0.28)';
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, 24, ang - 0.5, ang + 0.5);
  ctx.closePath();
  ctx.fill();

  // Camera marker dot
  ctx.fillStyle = '#ef4444';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

// UI mode & tour helpers
function updateModeUI(mode, isLocked) {
  document.body.classList.toggle('mode-orbit', mode === 'orbit');

  if (mode === 'fly') {
    modeBadgeEl.textContent = 'Полёт';
    modeBadgeEl.classList.remove('orbit');
    btnToggleMode.textContent = 'Режим: Обзор (Tab)';
    controlsHelpEl.innerHTML = `
      <div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> — полёт, <kbd>Shift</kbd> — ×3</div>
      <div><kbd>Space</kbd>/<kbd>E</kbd> — вверх, <kbd>Ctrl</kbd>/<kbd>Q</kbd> — вниз</div>
      <div><kbd>Tab</kbd> — смена режима камеры</div>
    `;
    flyPromptEl.classList.toggle('hidden', isLocked);
    crosshairEl.classList.toggle('hidden', !isLocked);
  } else {
    modeBadgeEl.textContent = 'Обзор';
    modeBadgeEl.classList.add('orbit');
    btnToggleMode.textContent = 'Режим: Полёт (Tab)';
    controlsHelpEl.innerHTML = isTouchDevice
      ? `
      <div><strong>1 палец</strong> — вращение / тап по дому</div>
      <div><strong>2 пальца</strong> — зум и панорама</div>
    `
      : `
      <div><kbd>ЛКМ</kbd> — вращение / клик по дому</div>
      <div><kbd>ПКМ</kbd> — панорама, <kbd>Колесо</kbd> — зум</div>
    `;
    flyPromptEl.classList.add('hidden');
    crosshairEl.classList.add('hidden');
  }
}

const controller = new CameraController(camera, canvas, {
  initialMode: isTouchDevice || isMobileViewport() ? 'orbit' : 'fly',
  onModeChange: (mode, isLocked) => updateModeUI(mode, isLocked),
  onPointerLockChange: (isLocked) => updateModeUI(controller.mode, isLocked),
  onTourChange: (active) => {
    if (btnAutoTour) {
      btnAutoTour.classList.toggle('active', active);
      btnAutoTour.textContent = active ? 'Стоп тур' : 'Авто-тур';
    }
    if (btnMobileTour) {
      btnMobileTour.classList.toggle('active', active);
      btnMobileTour.textContent = active ? 'Стоп тур' : 'Авто-тур';
    }
  },
});

btnToggleMode.addEventListener('click', (e) => {
  e.stopPropagation();
  controller.toggleMode();
});

if (btnAutoTour) {
  btnAutoTour.addEventListener('click', (e) => {
    e.stopPropagation();
    controller.toggleTour();
    if (isMobileViewport() && controller.tourActive) {
      setHudCollapsed(true);
    }
  });
}

if (btnMobileTour) {
  btnMobileTour.addEventListener('click', (e) => {
    e.stopPropagation();
    controller.toggleTour();
  });
}

presetButtons.forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    controller.stopTour();
    controller.focusPreset(btn.dataset.preset);
    if (isMobileViewport()) {
      setHudCollapsed(true);
    }
  });
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (hudBackdropEl && !document.body.classList.contains('hud-collapsed')) {
    hudBackdropEl.classList.toggle('hidden', !isMobileViewport());
  }
});

async function initCity() {
  try {
    const resp = await fetch(`${import.meta.env.BASE_URL}data/sosnovy_bor.json`);
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}: не найден public/data/sosnovy_bor.json`);
    }
    loadingText.textContent = 'Построение Соснового Бора, транспорта и атмосферы...';
    const data = await resp.json();
    cityDataRaw = data;

    cityHandles = buildCityScene(scene, data);
    livingCity = buildLivingCity(scene, data, cityHandles.sampler);
    atmosphere = buildAtmosphere(scene, cityHandles);

    controller.setElevationProvider((x, z) => cityHandles.sampler.getLandElevation(x, z));

    initLabels(cityHandles.labels || []);
    buildSearchAndInspectIndex(data);
    initMinimap(data, cityHandles.bounds);

    applyQualityTier(currentTierIndex);
    applyTimeOfDay(currentTimeOfDay);
    applySeason(currentSeason);

    const bCount = (data.buildings || []).length;
    const rCount = (data.roads || []).length;
    const tCount = cityHandles.treeCount || 0;
    sceneStatsEl.textContent = `${bCount} зданий • ${rCount} дорог • ${tCount} сосен`;
    loadingOverlay.classList.add('hidden');
  } catch (err) {
    console.error('Ошибка загрузки данных города:', err);
    loadingText.textContent = `Ошибка: ${err.message}. Запустите python3 fetch_osm.py`;
  }
}

// Main render loop
let lastTime = performance.now();
let elapsed = 0;
let fpsFrames = 0;
let fpsAccum = 0;
let smoothFps = 60;

function updateAdaptiveQuality(dt, currentFps) {
  if (qualityMode !== 'auto' || !cityHandles) return;
  if (autoCooldown > 0) {
    autoCooldown -= dt;
    return;
  }

  smoothFps = smoothFps * 0.8 + currentFps * 0.2;

  if (smoothFps < 38 && currentTierIndex > 0) {
    autoLowSeconds += dt;
    autoHighSeconds = 0;
    if (autoLowSeconds >= 1.8) {
      autoLowSeconds = 0;
      autoCooldown = 3.0;
      applyQualityTier(currentTierIndex - 1);
    }
  } else if (smoothFps > 54 && currentTierIndex < QUALITY_TIERS.length - 1) {
    autoHighSeconds += dt;
    autoLowSeconds = 0;
    if (autoHighSeconds >= 4.0) {
      autoHighSeconds = 0;
      autoCooldown = 4.0;
      applyQualityTier(currentTierIndex + 1);
    }
  } else {
    autoLowSeconds = Math.max(0, autoLowSeconds - dt * 0.5);
    autoHighSeconds = Math.max(0, autoHighSeconds - dt * 0.5);
  }
}

function animate(now) {
  requestAnimationFrame(animate);

  const delta = Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;
  elapsed += delta;

  controller.update(delta);

  if (cityHandles) {
    if (cityHandles.water) cityHandles.water.update(elapsed);
    if (cityHandles.lighthouse) cityHandles.lighthouse.update(elapsed);
    if (cityHandles.laes) cityHandles.laes.update(elapsed);
  }
  if (livingCity) livingCity.update(delta, elapsed);
  if (atmosphere) atmosphere.update(delta, elapsed, camera.position);

  renderer.render(scene, camera);
  updateLabels();
  updateMinimap();

  fpsFrames += 1;
  fpsAccum += delta;
  if (fpsAccum >= 0.25) {
    const fps = Math.round(fpsFrames / fpsAccum);
    fpsValueEl.textContent = String(fps);
    altValueEl.textContent = `${Math.round(camera.position.y)} м`;
    updateAdaptiveQuality(fpsAccum, fps);
    fpsFrames = 0;
    fpsAccum = 0;
  }
}

setQualityMode('auto');
applyTimeOfDay('day');
initCity();
requestAnimationFrame(animate);
