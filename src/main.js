import * as THREE from 'three';
import { buildCityScene } from './sceneBuilder.js';
import { buildLivingCity } from './livingCity.js';
import { buildAtmosphere } from './atmosphere.js';
import { CameraController } from './controls.js';
import {
  UI_STRINGS,
  detectInitialLang,
  translateLabelEn,
  translateStreetEn,
  transliterateRu,
} from './i18n.js';

const SHADOW_EXTENT = 5400;

const QUALITY_TIERS = [
  { id: 'low', dprCap: 1.0, shadows: false, treeDensity: 0.25, edges: false },
  { id: 'medium', dprCap: 1.25, shadows: true, treeDensity: 0.6, edges: false },
  { id: 'high', dprCap: 1.75, shadows: true, treeDensity: 1.0, edges: true },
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

let currentLang = detectInitialLang();
const tr = () => UI_STRINGS[currentLang] || UI_STRINGS.ru;

// DOM references
const canvas = document.getElementById('scene-canvas');
const hudTitleEl = document.getElementById('hud-title');
const labelsLayer = document.getElementById('labels-layer');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingText = document.getElementById('loading-text');
const sceneStatsEl = document.getElementById('scene-stats');
const modeBadgeEl = document.getElementById('mode-badge');
const fpsValueEl = document.getElementById('fps-value');
const altLabelEl = document.getElementById('alt-label');
const altValueEl = document.getElementById('alt-value');
const timeSectionLabelEl = document.getElementById('time-section-label');
const timePillsGroupEl = document.getElementById('time-pills-group');
const seasonPillsGroupEl = document.getElementById('season-pills-group');
const qualitySectionLabelEl = document.getElementById('quality-section-label');
const qualityPillsGroupEl = document.getElementById('quality-pills-group');
const labelShadowsEl = document.getElementById('label-shadows');
const labelEdgesEl = document.getElementById('label-edges');
const labelLabelsEl = document.getElementById('label-labels');
const controlsHelpEl = document.getElementById('controls-help');
const btnToggleMode = document.getElementById('btn-toggle-mode');
const btnAutoTour = document.getElementById('btn-auto-tour');
const presetButtons = document.querySelectorAll('[data-preset]');
const qualityButtons = document.querySelectorAll('[data-quality]');
const timeButtons = document.querySelectorAll('[data-time]');
const seasonButtons = document.querySelectorAll('[data-season]');
const langButtons = document.querySelectorAll('[data-lang]');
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
const minimapLabelEl = document.getElementById('minimap-label');
const minimapCanvas = document.getElementById('minimap-canvas');
const btnOpenHud = document.getElementById('btn-open-hud');
const mobileMenuLabelEl = document.getElementById('mobile-menu-label');
const mobileMapLabelEl = document.getElementById('mobile-map-label');
const btnMobileLang = document.getElementById('btn-mobile-lang');
const btnMobileHelp = document.getElementById('btn-mobile-help');
const btnHudHelp = document.getElementById('btn-hud-help');
const helpModalEl = document.getElementById('help-modal');
const helpModalTitleEl = document.getElementById('help-modal-title');
const helpModalBodyEl = document.getElementById('help-modal-body');
const btnHelpCloseX = document.getElementById('btn-help-close-x');
const btnHelpGotIt = document.getElementById('btn-help-got-it');
const btnHelpToggleFly = document.getElementById('btn-help-toggle-fly');
const touchFlyControlsEl = document.getElementById('touch-fly-controls');
const touchJoystickEl = document.getElementById('touch-joystick');
const touchJoystickKnobEl = document.getElementById('touch-joystick-knob');
const btnTouchExitFly = document.getElementById('btn-touch-exit-fly');
const btnTouchUp = document.getElementById('btn-touch-up');
const btnTouchDown = document.getElementById('btn-touch-down');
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
  0.75,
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
let activeInspectedRec = null;
let activeInspectedRefPos = null;
let sceneCounts = null;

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
    const t = tr();
    const tierLabel = t.qualityTiers[tier.id] || tier.id;
    qualityStatusEl.textContent =
      qualityMode === 'auto' ? `${t.qualityAutoPrefix} ${tierLabel}` : tierLabel;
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
    const textRu = l.text;
    const textEn = translateLabelEn(l.text);
    el.textContent = currentLang === 'en' ? textEn : textRu;
    labelsLayer.appendChild(el);
    labelNodes.push({
      el,
      textRu,
      textEn,
      pos: new THREE.Vector3(l.x, l.y, l.z),
      kind: l.kind,
      maxDist: l.maxDist || (l.kind === 'street' ? 1900 : l.kind === 'water' ? 6500 : 8500),
    });
  }
}

function updateLabels() {
  if (!labelsVisible || labelNodes.length === 0) return;

  const w = window.innerWidth;
  const h = window.innerHeight;
  const groundHere = cityHandles ? cityHandles.sampler.getLandElevation(camera.position.x, camera.position.z) : 0;
  const agl = Math.max(0, camera.position.y - groundHere);
  // When walking/viewing right down at street level (< 12m AGL), hide distant horizon labels behind buildings
  const streetLevelHorizonCap = agl < 12 ? 90 + agl * 65 : Infinity;

  for (let i = 0; i < labelNodes.length; i++) {
    const item = labelNodes[i];
    const effectiveMaxDist = Math.min(item.maxDist, streetLevelHorizonCap);
    const dist = camera.position.distanceTo(item.pos);
    if (dist > effectiveMaxDist) {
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

// Building Search Index & Click-to-Inspect (bilingual RU + EN!)
function formatBuildingTitle(rec, lang) {
  const t = UI_STRINGS[lang] || UI_STRINGS.ru;
  const name = lang === 'en' ? rec.nameEn : rec.nameRu;
  const addr = lang === 'en' ? rec.addrEn : rec.addrRu;
  const typeLabel = t.buildingTypes[rec.rawType] || rec.rawType || t.infoDefaultTitle;
  return name ? (addr ? `${name} (${addr})` : name) : addr || typeLabel;
}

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

    const nameRu = b.name || '';
    const nameEn = nameRu ? translateLabelEn(nameRu) : '';
    const streetRu = b.street || '';
    const streetEn = streetRu ? translateStreetEn(streetRu) : '';
    const hn = b.housenumber || '';
    const hnEn = hn ? transliterateRu(hn) : '';

    const addrRu = [streetRu, hn].filter(Boolean).join(', ');
    const addrEn = [hnEn, streetEn].filter(Boolean).join(' ');

    const rec = {
      nameRu,
      nameEn,
      addrRu,
      addrEn,
      rawType: b.type || 'yes',
      height: Math.round(b.height || 3.2),
      floors: Math.max(1, Math.round((b.height || 3.2) / 3)),
      cx,
      cz,
      minX,
      maxX,
      minZ,
      maxZ,
      searchKey: `${nameRu} ${nameEn} ${streetRu} ${streetEn} ${hn} ${hnEn}`.toLowerCase(),
    };

    buildingLookup.push(rec);
    if (nameRu || (streetRu && hn)) {
      searchIndex.push(rec);
    }
  }

  // Add Mom & Archie at пр. Героев, 29 and MiG on GOI Optical Track to search!
  searchIndex.unshift(
    {
      nameRu: 'Мама и Арчи ❤️',
      nameEn: 'Mom & Archie ❤️',
      addrRu: 'проспект Героев, 29',
      addrEn: '29 Geroev Ave',
      rawType: 'apartments',
      height: 2,
      floors: 1,
      cx: -445.1,
      cz: -1115.1,
      presetKey: 'mom_archie',
      searchKey: 'мама и арчи mom archie проспект героев 29 geroev 29',
    },
    {
      nameRu: 'МиГ на оптической трассе ГОИ',
      nameEn: 'MiG Jet on GOI Optical Track',
      addrRu: 'Устинский мыс, НИИ ОЭП',
      addrEn: 'Ustinsky Cape, NII OEP',
      rawType: 'industrial',
      height: 8,
      floors: 2,
      cx: -4948.0,
      cz: -1510.0,
      presetKey: 'mig_goi',
      searchKey: 'миг самолет истребитель оптическая трасса нии оэп гои мыс mig jet aircraft optical track',
    },
  );
}

function showBuildingInfo(rec, refPos = camera.position) {
  if (!infoCardEl || !rec) return;
  activeInspectedRec = rec;
  activeInspectedRefPos = refPos.clone ? refPos.clone() : camera.position.clone();
  const t = tr();
  const name = currentLang === 'en' ? rec.nameEn : rec.nameRu;
  const addr = currentLang === 'en' ? rec.addrEn : rec.addrRu;
  const typeLabel = t.buildingTypes[rec.rawType] || rec.rawType || t.infoDefaultTitle;

  infoTitleEl.textContent = name || addr || typeLabel;
  const dist = Math.round(Math.hypot(activeInspectedRefPos.x - rec.cx, activeInspectedRefPos.z - rec.cz));
  const lines = [];
  if (addr && name) lines.push(`${t.infoAddress}: ${addr}`);
  lines.push(`${t.infoType}: ${typeLabel}`);
  lines.push(t.infoHeight(rec.height, rec.floors));
  lines.push(t.infoDistance(dist));
  infoMetaEl.innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
  infoCardEl.classList.remove('hidden');
  if (isMobileViewport()) {
    setMinimapVisible(false);
  }
}

function flyToBuilding(rec) {
  if (!cityHandles) return;
  if (rec.presetKey) {
    controller.stopTour();
    controller.focusPreset(rec.presetKey, 1.45);
    if (isMobileViewport()) setHudCollapsed(true);
    return;
  }
  const y = cityHandles.sampler.getLandElevation(rec.cx, rec.cz);
  const offset = Math.max(65, rec.height * 2.4 + 35);
  // Approach DK Stroitel from the Western fountain square; approach Galaktika from the SE rotunda plaza
  const isDk = /строитель/i.test(rec.nameRu || '');
  const dxSign = isDk ? -0.92 : 0.72;
  const dzSign = isDk ? 0.22 : 0.72;
  const targetPos = new THREE.Vector3(
    rec.cx + offset * dxSign,
    y + Math.max(32, rec.height * 1.55),
    rec.cz + offset * dzSign,
  );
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
    activeInspectedRec = null;
    infoCardEl.classList.add('hidden');
  });
}

function renderSearchDropdown() {
  if (!searchInputEl || !searchResultsEl) return;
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
    searchResultsEl.innerHTML = `<div class="search-empty">${tr().searchEmpty}</div>`;
    searchResultsEl.classList.remove('hidden');
    return;
  }

  searchResultsEl.innerHTML = '';
  for (const m of matches) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'search-item';
    const label = formatBuildingTitle(m, currentLang);
    btn.textContent = label;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      searchInputEl.value = formatBuildingTitle(m, currentLang);
      searchResultsEl.classList.add('hidden');
      flyToBuilding(m);
    });
    searchResultsEl.appendChild(btn);
  }
  searchResultsEl.classList.remove('hidden');
}

if (searchInputEl && searchResultsEl) {
  searchInputEl.addEventListener('input', renderSearchDropdown);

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

// UI mode, tour & language helpers
function updateTourButtonsUI(active) {
  const t = tr();
  const label = active ? t.stopTour : t.autoTour;
  if (btnAutoTour) {
    btnAutoTour.classList.toggle('active', active);
    btnAutoTour.textContent = label;
  }
  if (btnMobileTour) {
    btnMobileTour.classList.toggle('active', active);
    btnMobileTour.textContent = label;
  }
}

function updateModeUI(mode, isLocked) {
  const t = tr();
  document.body.classList.toggle('mode-orbit', mode === 'orbit');
  const showTouchPad = (isTouchDevice || isMobileViewport()) && mode === 'fly';
  if (touchFlyControlsEl) {
    touchFlyControlsEl.classList.toggle('hidden', !showTouchPad);
  }
  if (showTouchPad && isMobileViewport()) {
    setMinimapVisible(false);
  }
  if (btnHelpToggleFly) {
    btnHelpToggleFly.textContent = mode === 'fly' ? t.helpBackOrbitBtn : t.helpStartFlyBtn;
  }

  if (mode === 'fly') {
    modeBadgeEl.textContent = t.modeFly;
    modeBadgeEl.classList.remove('orbit');
    btnToggleMode.textContent = t.switchToOrbit;
    controlsHelpEl.innerHTML = isTouchDevice ? t.helpFlyTouch : t.helpFly;
    flyPromptEl.classList.toggle('hidden', isLocked || isTouchDevice);
    crosshairEl.classList.toggle('hidden', !isLocked || isTouchDevice);
  } else {
    modeBadgeEl.textContent = t.modeOrbit;
    modeBadgeEl.classList.add('orbit');
    btnToggleMode.textContent = t.switchToFly;
    controlsHelpEl.innerHTML = isTouchDevice ? t.helpOrbitTouch : t.helpOrbitDesktop;
    flyPromptEl.classList.add('hidden');
    crosshairEl.classList.add('hidden');
  }
}

const controller = new CameraController(camera, canvas, {
  initialMode: isTouchDevice || isMobileViewport() ? 'orbit' : 'fly',
  onModeChange: (mode, isLocked) => updateModeUI(mode, isLocked),
  onPointerLockChange: (isLocked) => updateModeUI(controller.mode, isLocked),
  onPresetFocus: (name, duration, isTour) => {
    if (name === 'kalishche' && livingCity) {
      livingCity.cueTrainAtKalishche(isTour ? duration + 1.2 : duration + 0.7);
    }
  },
  onTourChange: (active) => updateTourButtonsUI(active),
});

function applyLanguage(lang) {
  if (lang !== 'ru' && lang !== 'en') return;
  currentLang = lang;
  try {
    window.localStorage.setItem('sbor_lang', lang);
  } catch {
    // ignore storage errors
  }

  const t = tr();
  document.documentElement.lang = lang;
  document.title = t.pageTitle;

  if (hudTitleEl) hudTitleEl.textContent = t.cityTitle;
  if (sceneStatsEl) {
    sceneStatsEl.textContent = sceneCounts
      ? t.statsFormat(sceneCounts.b, sceneCounts.r, sceneCounts.t)
      : t.subtitleDefault;
  }
  if (loadingOverlay && !loadingOverlay.classList.contains('hidden') && loadingText) {
    loadingText.textContent = cityDataRaw ? t.loadingBuild : t.loadingInitial;
  }
  if (flyPromptEl) flyPromptEl.innerHTML = t.flyPrompt;

  if (mobileMenuLabelEl) mobileMenuLabelEl.textContent = t.menuBtn;
  if (btnOpenHud) btnOpenHud.setAttribute('aria-label', t.openMenuAria);
  if (mobileMapLabelEl) mobileMapLabelEl.textContent = t.mapBtn;
  if (btnToggleMinimap) btnToggleMinimap.setAttribute('aria-label', t.toggleMapAria);
  if (btnCloseHud) {
    btnCloseHud.title = t.collapseMenuTitle;
    btnCloseHud.setAttribute('aria-label', t.collapseMenuTitle);
  }
  if (infoCloseBtn) infoCloseBtn.setAttribute('aria-label', t.closeAria);
  if (minimapWrapEl) minimapWrapEl.title = t.minimapTitle;
  if (minimapLabelEl) minimapLabelEl.textContent = t.minimapLabel;

  if (searchInputEl) searchInputEl.placeholder = t.searchPlaceholder;
  if (altLabelEl) altLabelEl.textContent = t.altitudeLabel;
  if (altValueEl) altValueEl.textContent = `${Math.round(camera.position.y)} ${t.unitMeter}`;
  if (timeSectionLabelEl) timeSectionLabelEl.textContent = t.timeAndSeason;
  if (timePillsGroupEl) timePillsGroupEl.setAttribute('aria-label', t.timeGroupAria);
  if (seasonPillsGroupEl) seasonPillsGroupEl.setAttribute('aria-label', t.seasonGroupAria);
  if (qualitySectionLabelEl) qualitySectionLabelEl.textContent = t.qualityLabel;
  if (qualityPillsGroupEl) qualityPillsGroupEl.setAttribute('aria-label', t.qualityGroupAria);

  if (labelShadowsEl) labelShadowsEl.textContent = t.toggles.shadows;
  if (labelEdgesEl) labelEdgesEl.textContent = t.toggles.edges;
  if (labelLabelsEl) labelLabelsEl.textContent = t.toggles.labels;

  timeButtons.forEach((btn) => {
    const key = btn.dataset.time;
    if (t.time[key]) btn.textContent = t.time[key];
  });
  seasonButtons.forEach((btn) => {
    const key = btn.dataset.season;
    if (t.season[key]) btn.textContent = t.season[key];
  });
  qualityButtons.forEach((btn) => {
    const key = btn.dataset.quality;
    if (t.qualityPills[key]) btn.textContent = t.qualityPills[key];
  });
  presetButtons.forEach((btn) => {
    const key = btn.dataset.preset;
    if (t.presets[key]) btn.textContent = t.presets[key];
  });

  langButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lang === lang);
  });
  if (btnMobileLang) {
    // Show the target language to switch to with one tap on mobile
    btnMobileLang.textContent = lang === 'ru' ? 'EN' : 'RU';
  }
  if (btnMobileHelp) btnMobileHelp.setAttribute('aria-label', t.helpBtnAria);
  if (btnHudHelp) {
    btnHudHelp.title = t.helpBtnAria;
    btnHudHelp.setAttribute('aria-label', t.helpBtnAria);
  }
  if (helpModalTitleEl) helpModalTitleEl.textContent = t.helpModalTitle;
  if (helpModalBodyEl) {
    helpModalBodyEl.innerHTML =
      isTouchDevice || isMobileViewport() ? t.helpModalHtmlTouch : t.helpModalHtmlDesktop;
  }
  if (btnHelpCloseX) btnHelpCloseX.setAttribute('aria-label', t.closeAria);
  if (btnHelpGotIt) btnHelpGotIt.textContent = t.helpCloseBtn;
  if (btnTouchExitFly) btnTouchExitFly.textContent = t.touchExitFly;
  if (btnTouchUp) btnTouchUp.setAttribute('aria-label', t.touchUpAria);
  if (btnTouchDown) btnTouchDown.setAttribute('aria-label', t.touchDownAria);

  // Update 3D floating map labels
  for (let i = 0; i < labelNodes.length; i++) {
    const item = labelNodes[i];
    item.el.textContent = lang === 'en' ? item.textEn : item.textRu;
  }

  // Refresh dynamic UI sections
  applyQualityTier(currentTierIndex);
  updateModeUI(controller.mode, controller.flyControls.isLocked);
  updateTourButtonsUI(controller.tourActive);

  if (activeInspectedRec && infoCardEl && !infoCardEl.classList.contains('hidden')) {
    showBuildingInfo(activeInspectedRec, activeInspectedRefPos || camera.position);
  }
  if (searchResultsEl && !searchResultsEl.classList.contains('hidden')) {
    renderSearchDropdown();
  }
}

langButtons.forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    applyLanguage(btn.dataset.lang);
  });
});

if (btnMobileLang) {
  btnMobileLang.addEventListener('click', (e) => {
    e.stopPropagation();
    applyLanguage(currentLang === 'ru' ? 'en' : 'ru');
  });
}

btnToggleMode.addEventListener('click', (e) => {
  e.stopPropagation();
  controller.toggleMode();
  if (isMobileViewport() && controller.mode === 'fly') {
    setHudCollapsed(true);
  }
});

// Help Modal & On-screen Touch Flight Controls
function setHelpModalOpen(open) {
  if (!helpModalEl) return;
  if (open && helpModalBodyEl) {
    const t = tr();
    helpModalBodyEl.innerHTML =
      isTouchDevice || isMobileViewport() ? t.helpModalHtmlTouch : t.helpModalHtmlDesktop;
  }
  helpModalEl.classList.toggle('hidden', !open);
}

if (btnMobileHelp) {
  btnMobileHelp.addEventListener('click', (e) => {
    e.stopPropagation();
    setHelpModalOpen(true);
  });
}
if (btnHudHelp) {
  btnHudHelp.addEventListener('click', (e) => {
    e.stopPropagation();
    setHelpModalOpen(true);
  });
}
if (btnHelpCloseX) {
  btnHelpCloseX.addEventListener('click', (e) => {
    e.stopPropagation();
    setHelpModalOpen(false);
  });
}
if (btnHelpGotIt) {
  btnHelpGotIt.addEventListener('click', (e) => {
    e.stopPropagation();
    setHelpModalOpen(false);
  });
}
if (helpModalEl) {
  helpModalEl.addEventListener('click', (e) => {
    if (e.target === helpModalEl) setHelpModalOpen(false);
  });
}
if (btnHelpToggleFly) {
  btnHelpToggleFly.addEventListener('click', (e) => {
    e.stopPropagation();
    controller.toggleMode();
    setHelpModalOpen(false);
    if (isMobileViewport()) {
      setHudCollapsed(true);
    }
  });
}
if (btnTouchExitFly) {
  btnTouchExitFly.addEventListener('click', (e) => {
    e.stopPropagation();
    controller.setMode('orbit');
  });
}

// Virtual thumb-stick for smooth mobile free flight
if (touchJoystickEl && touchJoystickKnobEl) {
  let stickPointerId = null;
  const maxRadius = 36;

  const updateStick = (clientX, clientY) => {
    const rect = touchJoystickEl.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    touchJoystickKnobEl.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    const normStrafe = dx / maxRadius;
    const normForward = -dy / maxRadius;
    const boost = dist >= maxRadius * 0.88;
    controller.setTouchMove(normForward, normStrafe, controller.touchMove.vertical, boost);
  };

  const resetStick = () => {
    stickPointerId = null;
    touchJoystickKnobEl.style.transform = 'translate3d(0, 0, 0)';
    controller.setTouchMove(0, 0, controller.touchMove.vertical, false);
  };

  touchJoystickEl.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (stickPointerId !== null) return;
    stickPointerId = e.pointerId;
    touchJoystickEl.setPointerCapture(e.pointerId);
    updateStick(e.clientX, e.clientY);
  });

  touchJoystickEl.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickPointerId) return;
    updateStick(e.clientX, e.clientY);
  });

  touchJoystickEl.addEventListener('pointerup', (e) => {
    if (e.pointerId === stickPointerId) resetStick();
  });
  touchJoystickEl.addEventListener('pointercancel', (e) => {
    if (e.pointerId === stickPointerId) resetStick();
  });
}

// Climb (▲) and Descend (▼) hold buttons for mobile free flight
function bindHoldVerticalBtn(btn, dirVal) {
  if (!btn) return;
  const start = (e) => {
    e.stopPropagation();
    e.preventDefault();
    btn.classList.add('pressed');
    controller.setTouchMove(
      controller.touchMove.forward,
      controller.touchMove.strafe,
      dirVal,
      controller.touchMove.boost,
    );
  };
  const end = (e) => {
    e.stopPropagation();
    btn.classList.remove('pressed');
    if (controller.touchMove.vertical === dirVal) {
      controller.setTouchMove(
        controller.touchMove.forward,
        controller.touchMove.strafe,
        0,
        controller.touchMove.boost,
      );
    }
  };
  btn.addEventListener('pointerdown', start);
  btn.addEventListener('pointerup', end);
  btn.addEventListener('pointercancel', end);
  btn.addEventListener('pointerleave', end);
}
bindHoldVerticalBtn(btnTouchUp, 1);
bindHoldVerticalBtn(btnTouchDown, -1);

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
      throw new Error(`HTTP ${resp.status}: public/data/sosnovy_bor.json`);
    }
    loadingText.textContent = tr().loadingBuild;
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
    sceneCounts = { b: bCount, r: rCount, t: tCount };
    sceneStatsEl.textContent = tr().statsFormat(bCount, rCount, tCount);
    loadingOverlay.classList.add('hidden');
  } catch (err) {
    console.error('City data load error:', err);
    loadingText.textContent = `${tr().loadingErrorPrefix}: ${err.message}. ${tr().loadingErrorHint}`;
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
    if (cityHandles.landmarks && cityHandles.landmarks.update) {
      cityHandles.landmarks.update(elapsed);
    }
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
    altValueEl.textContent = `${Math.round(camera.position.y)} ${tr().unitMeter}`;
    updateAdaptiveQuality(fpsAccum, fps);
    fpsFrames = 0;
    fpsAccum = 0;
  }
}

setQualityMode('auto');
applyTimeOfDay('day');
applyLanguage(currentLang);
initCity();
requestAnimationFrame(animate);
