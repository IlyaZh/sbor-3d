import * as THREE from 'three';
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export const CAMERA_PRESETS = {
  center: {
    pos: new THREE.Vector3(380, 100, -140),
    lookAt: new THREE.Vector3(-850, 15, -420),
  },
  geroev: {
    pos: new THREE.Vector3(-485, 62, -1235),
    lookAt: new THREE.Vector3(-395, 16, -1065),
  },
  mom_archie: {
    pos: new THREE.Vector3(-447.0, 17.25, -1119.6),
    lookAt: new THREE.Vector3(-445.1, 16.52, -1115.1),
  },
  andersengrad: {
    pos: new THREE.Vector3(166, 28, 58),
    lookAt: new THREE.Vector3(208, 10, 26),
  },
  kotlovan: {
    pos: new THREE.Vector3(92, 60, 44),
    lookAt: new THREE.Vector3(-25, 20, -38),
  },
  cathedral: {
    pos: new THREE.Vector3(-169, 20, -718),
    lookAt: new THREE.Vector3(-169, 19, -796),
  },
  meria: {
    pos: new THREE.Vector3(-498, 42, -196),
    lookAt: new THREE.Vector3(-415, 12, -230),
  },
  skk: {
    pos: new THREE.Vector3(-482, 26, -198),
    lookAt: new THREE.Vector3(-566, 10, -162),
  },
  civic: {
    pos: new THREE.Vector3(136, 23.5, -553),
    lookAt: new THREE.Vector3(192, 19.5, -578),
  },
  kalishche: {
    pos: new THREE.Vector3(1048, 34, 1392),
    lookAt: new THREE.Vector3(1130, 8, 1325),
  },
  bridge: {
    pos: new THREE.Vector3(-794, 19, 980),
    lookAt: new THREE.Vector3(-866, 6, 922),
  },
  lighthouse: {
    pos: new THREE.Vector3(-1520, 130, 30),
    lookAt: new THREE.Vector3(-1903, 22, -212),
  },
  goi: {
    pos: new THREE.Vector3(-2540, 86, -1160),
    lookAt: new THREE.Vector3(-2758, 52, -1385),
  },
  mig_goi: {
    pos: new THREE.Vector3(-4961.5, 14.8, -1514.2),
    lookAt: new THREE.Vector3(-4946.5, 14.9, -1509.8),
  },
  lenta: {
    pos: new THREE.Vector3(-1712, 26, -2082),
    lookAt: new THREE.Vector3(-1612, 10, -2128),
  },
  laes: {
    pos: new THREE.Vector3(-420, 340, 6220),
    lookAt: new THREE.Vector3(-1300, 85, 7180),
  },
};

// Keep macro Auto-Tour focused on the 10 primary curated landmarks
const TOUR_STOPS = [
  'geroev',
  'andersengrad',
  'kotlovan',
  'cathedral',
  'meria',
  'civic',
  'kalishche',
  'bridge',
  'goi',
  'laes',
];

export const DEFAULT_CAMERA_POS = CAMERA_PRESETS.center.pos;
export const DEFAULT_CAMERA_LOOK_AT = CAMERA_PRESETS.center.lookAt;

const BASE_FLY_SPEED = 135;
const BOOST_MULTIPLIER = 3.2;
const MIN_CLEARANCE = 1.55;
const MAX_ALTITUDE = 4000;

export class CameraController {
  constructor(camera, domElement, callbacks = {}) {
    this.camera = camera;
    this.domElement = domElement;
    this.onModeChange = callbacks.onModeChange || (() => {});
    this.onPointerLockChange = callbacks.onPointerLockChange || (() => {});
    this.onTourChange = callbacks.onTourChange || (() => {});
    this.onPresetFocus = callbacks.onPresetFocus || (() => {});
    this.getGroundY = () => 0;
    const initialMode = callbacks.initialMode === 'orbit' ? 'orbit' : 'fly';

    this.mode = initialMode;
    this.keys = new Set();
    this.touchMove = { forward: 0, strafe: 0, vertical: 0, boost: false };
    this._touchLookPointerId = null;
    this._touchLookPrev = { x: 0, y: 0 };
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this.velocity = new THREE.Vector3();

    // Frame-synchronized, exponentially-smoothed multi-touch state for Orbit mode (eliminates 2-finger jitter!)
    this._orbitTouches = new Map();
    this._orbitTouchAnchorDirty = true;
    this._postMultiTouchCooldown = 0;
    this._prevTouchX = 0;
    this._prevTouchY = 0;
    this._filteredCx = 0;
    this._filteredCy = 0;
    this._filteredSpread = 0;
    this._prevCx = 0;
    this._prevCy = 0;
    this._prevSpread = 0;
    this._touchThetaDelta = 0;
    this._touchPhiDelta = 0;
    this._touchZoomLog = 0;
    this._touchPanOffset = new THREE.Vector3();
    this._spherical = new THREE.Spherical();
    this._sphOffset = new THREE.Vector3();

    // Smooth fly-to transition & nearest-neighbor Auto-Tour state
    this.flight = null;
    this.tourActive = false;
    this.tourVisited = new Set();
    this.currentTourStop = null;
    this.tourHoldTimer = 0;

    this.flyControls = new PointerLockControls(camera, domElement);
    this.flyControls.addEventListener('lock', () => {
      this.stopTour();
      this.flight = null;
      this.onPointerLockChange(true);
    });
    this.flyControls.addEventListener('unlock', () => this.onPointerLockChange(false));

    this.orbitControls = new OrbitControls(camera, domElement);
    this.orbitControls.enableDamping = true;
    this.orbitControls.dampingFactor = 0.07;
    this.orbitControls.maxPolarAngle = Math.PI / 2 - 0.015;
    this.orbitControls.minDistance = 2.6;
    this.orbitControls.maxDistance = 8800;
    this.orbitControls.screenSpacePanning = false;
    // Disable OrbitControls' raw per-pointer touch handler (which jitters when 2 fingers fire alternating events
    // and applies undamped zoom); we handle touch Orbit/Pan/Zoom once per frame with exponential smoothing instead!
    this.orbitControls.touches = {
      ONE: null,
      TWO: null,
    };
    this.orbitControls.enabled = false;
    this.orbitControls.addEventListener('start', () => {
      this.stopTour();
      this.flight = null;
    });

    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._moveDir = new THREE.Vector3();
    this._currentLookAt = DEFAULT_CAMERA_LOOK_AT.clone();
    this._tmpPos = new THREE.Vector3();
    this._tmpLook = new THREE.Vector3();

    this._bindEvents();
    this.focusViewImmediate(DEFAULT_CAMERA_POS, DEFAULT_CAMERA_LOOK_AT);
    this.setMode(initialMode);
  }

  setElevationProvider(fn) {
    this.getGroundY = fn || (() => 0);
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      // Ignore keyboard flight when typing in search input
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
        return;
      }

      if (e.code === 'Tab') {
        e.preventDefault();
        this.toggleMode();
        return;
      }

      if (this.mode === 'fly') {
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
          e.preventDefault();
        }
        if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyE', 'KeyQ', 'ArrowUp', 'ArrowDown'].includes(e.code)) {
          this.stopTour();
          this.flight = null;
        }
        this.keys.add(e.code);
      }
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._onBlur = () => {
      this.keys.clear();
      this.setTouchMove(0, 0, 0, false);
      this._touchLookPointerId = null;
      this._orbitTouches.clear();
      this._orbitTouchAnchorDirty = true;
    };

    this._onCanvasPointerDown = (e) => {
      if (e.pointerType === 'touch') {
        if (this.mode === 'orbit') {
          this._orbitTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
          this._syncOrbitTouchAnchors();
          this.stopTour();
          this.flight = null;
          return;
        }
        if (this.mode === 'fly' && this._touchLookPointerId === null) {
          this._touchLookPointerId = e.pointerId;
          this._touchLookPrev.x = e.clientX;
          this._touchLookPrev.y = e.clientY;
          this.stopTour();
          this.flight = null;
        }
        return;
      }
      if (this.mode === 'fly' && e.pointerType === 'mouse' && e.button === 0 && !this.flyControls.isLocked) {
        try {
          this.flyControls.lock();
        } catch {
          // Ignore browser pointer lock rejection
        }
      }
    };

    this._onCanvasPointerMove = (e) => {
      if (e.pointerType === 'touch' && this._orbitTouches.has(e.pointerId)) {
        // Record latest finger coords only; sampling happens once per frame in update() so 2 fingers never fight!
        const rec = this._orbitTouches.get(e.pointerId);
        rec.x = e.clientX;
        rec.y = e.clientY;
        return;
      }
      if (this.mode !== 'fly' || e.pointerId !== this._touchLookPointerId) return;
      const dx = e.clientX - this._touchLookPrev.x;
      const dy = e.clientY - this._touchLookPrev.y;
      this._touchLookPrev.x = e.clientX;
      this._touchLookPrev.y = e.clientY;

      this._euler.setFromQuaternion(this.camera.quaternion);
      this._euler.y -= dx * 0.0042;
      this._euler.x = THREE.MathUtils.clamp(
        this._euler.x - dy * 0.0036,
        -Math.PI / 2 + 0.05,
        Math.PI / 2 - 0.05,
      );
      this.camera.quaternion.setFromEuler(this._euler);
    };

    this._onCanvasPointerUp = (e) => {
      if (this._orbitTouches.has(e.pointerId)) {
        const wasMulti = this._orbitTouches.size >= 2;
        this._orbitTouches.delete(e.pointerId);
        this._syncOrbitTouchAnchors();
        if (wasMulti) {
          // Brief grace window when lifting 2 fingers so the trailing finger doesn't flick single-finger rotation
          this._postMultiTouchCooldown = 0.09;
        }
      }
      if (e.pointerId === this._touchLookPointerId) {
        this._touchLookPointerId = null;
      }
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    this.domElement.addEventListener('pointerdown', this._onCanvasPointerDown);
    window.addEventListener('pointermove', this._onCanvasPointerMove);
    window.addEventListener('pointerup', this._onCanvasPointerUp);
    window.addEventListener('pointercancel', this._onCanvasPointerUp);
  }

  setTouchMove(forward = 0, strafe = 0, vertical = this.touchMove.vertical, boost = false) {
    this.touchMove.forward = forward;
    this.touchMove.strafe = strafe;
    this.touchMove.vertical = vertical;
    this.touchMove.boost = boost;
    if (Math.abs(forward) > 0.05 || Math.abs(strafe) > 0.05 || Math.abs(vertical) > 0.05) {
      this.stopTour();
      this.flight = null;
    }
  }

  _syncOrbitTouchAnchors() {
    const count = this._orbitTouches.size;
    if (count === 1) {
      const p = this._orbitTouches.values().next().value;
      this._prevTouchX = p.x;
      this._prevTouchY = p.y;
      this._orbitTouchAnchorDirty = false;
    } else if (count >= 2) {
      const it = this._orbitTouches.values();
      const p1 = it.next().value;
      const p2 = it.next().value;
      this._filteredCx = this._prevCx = (p1.x + p2.x) * 0.5;
      this._filteredCy = this._prevCy = (p1.y + p2.y) * 0.5;
      this._filteredSpread = this._prevSpread = Math.max(24, Math.hypot(p1.x - p2.x, p1.y - p2.y));
      this._orbitTouchAnchorDirty = false;
    } else {
      this._orbitTouchAnchorDirty = true;
    }
  }

  _clearTouchInertia() {
    this._orbitTouches.clear();
    this._orbitTouchAnchorDirty = true;
    this._touchThetaDelta = 0;
    this._touchPhiDelta = 0;
    this._touchZoomLog = 0;
    this._touchPanOffset.set(0, 0, 0);
  }

  setMode(newMode) {
    if (newMode !== 'fly' && newMode !== 'orbit') return;
    this.mode = newMode;
    this.keys.clear();
    this.setTouchMove(0, 0, 0, false);
    this._touchLookPointerId = null;
    this._clearTouchInertia();
    this.velocity.set(0, 0, 0);

    if (newMode === 'orbit') {
      if (this.flyControls.isLocked) {
        this.flyControls.unlock();
      }

      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      const target = new THREE.Vector3();
      if (dir.y < -0.05) {
        const t = Math.min(Math.max(-this.camera.position.y / dir.y, 60), 1800);
        target.copy(this.camera.position).addScaledVector(dir, t);
        target.y = this.getGroundY(target.x, target.z);
      } else {
        target.copy(this.camera.position).addScaledVector(dir, 400);
        target.y = this.getGroundY(target.x, target.z);
      }

      this.orbitControls.target.copy(target);
      this._currentLookAt.copy(target);
      this.orbitControls.enabled = true;
      this.orbitControls.update();
    } else {
      this.orbitControls.enabled = false;
    }

    this.onModeChange(this.mode, this.flyControls.isLocked);
  }

  toggleMode() {
    this.setMode(this.mode === 'fly' ? 'orbit' : 'fly');
  }

  resetCamera() {
    this.focusPreset('center');
  }

  focusPreset(name, duration = 1.35) {
    const preset = CAMERA_PRESETS[name] || CAMERA_PRESETS.center;
    this.onPresetFocus(name, duration, this.tourActive);
    this.flyTo(preset.pos, preset.lookAt, duration);
  }

  flyTo(targetPos, targetLookAt, duration = 1.35) {
    if (this.flyControls.isLocked) {
      this.flyControls.unlock();
    }
    this._clearTouchInertia();
    this.velocity.set(0, 0, 0);

    // Derive current look-at point along gaze vector so interpolation never jerks
    const startLook = new THREE.Vector3();
    if (this.mode === 'orbit') {
      startLook.copy(this.orbitControls.target);
    } else {
      this.camera.getWorldDirection(startLook);
      const dist = Math.max(80, Math.min(this.camera.position.distanceTo(targetLookAt), 600));
      startLook.multiplyScalar(dist).add(this.camera.position);
    }

    const travelDist = this.camera.position.distanceTo(targetPos);
    const arcLift = Math.min(180, travelDist * 0.08);

    this.flight = {
      startPos: this.camera.position.clone(),
      endPos: targetPos.clone(),
      startLook,
      endLook: targetLookAt.clone(),
      arcLift,
      elapsed: 0,
      duration: Math.max(0.35, duration),
    };
  }

  focusViewImmediate(pos, lookAt) {
    this.flight = null;
    this._clearTouchInertia();
    this.velocity.set(0, 0, 0);
    this.camera.position.copy(pos);
    this.camera.lookAt(lookAt);
    this._currentLookAt.copy(lookAt);
    this.orbitControls.target.copy(lookAt);
    if (this.mode === 'orbit') {
      this.orbitControls.update();
    }
  }

  toggleTour() {
    if (this.tourActive) {
      this.stopTour();
    } else {
      this.startTour();
    }
  }

  _pickNearestUnvisitedStop() {
    if (this.tourVisited.size >= TOUR_STOPS.length) {
      this.tourVisited.clear();
      if (this.currentTourStop) {
        this.tourVisited.add(this.currentTourStop);
      }
    }

    let bestKey = null;
    let bestDist = Infinity;
    for (const key of TOUR_STOPS) {
      if (this.tourVisited.has(key)) continue;
      const d = this.camera.position.distanceTo(CAMERA_PRESETS[key].pos);
      if (d < bestDist) {
        bestDist = d;
        bestKey = key;
      }
    }
    return bestKey || TOUR_STOPS[0];
  }

  _advanceTour() {
    const nextKey = this._pickNearestUnvisitedStop();
    this.currentTourStop = nextKey;
    this.tourVisited.add(nextKey);
    const dist = this.camera.position.distanceTo(CAMERA_PRESETS[nextKey].pos);
    const duration = THREE.MathUtils.clamp(1.25 + dist / 1150, 1.35, 3.8);
    this.focusPreset(nextKey, duration);
  }

  startTour() {
    this.tourActive = true;
    this.tourVisited.clear();
    this.currentTourStop = null;
    this.tourHoldTimer = 0;

    // If camera is already right at one of the presets, mark it visited so we glide straight to its nearest neighbor
    for (const key of TOUR_STOPS) {
      if (this.camera.position.distanceTo(CAMERA_PRESETS[key].pos) < 40) {
        this.tourVisited.add(key);
        this.currentTourStop = key;
      }
    }

    this.onTourChange(true);
    this._advanceTour();
  }

  stopTour() {
    if (!this.tourActive) return;
    this.tourActive = false;
    this.onTourChange(false);
  }

  update(delta) {
    const dt = Math.min(delta, 0.1);

    // 1. Handle smooth cinematic fly-to animation
    if (this.flight) {
      this.flight.elapsed += dt;
      const rawT = Math.min(1, this.flight.elapsed / this.flight.duration);
      // Smooth quintic ease-in-out
      const t = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;

      this._tmpPos.lerpVectors(this.flight.startPos, this.flight.endPos, t);
      this._tmpPos.y += Math.sin(rawT * Math.PI) * this.flight.arcLift;
      const minY = this.getGroundY(this._tmpPos.x, this._tmpPos.z) + MIN_CLEARANCE;
      if (this._tmpPos.y < minY) this._tmpPos.y = minY;

      this._tmpLook.lerpVectors(this.flight.startLook, this.flight.endLook, t);

      this.camera.position.copy(this._tmpPos);
      this.camera.lookAt(this._tmpLook);
      this._currentLookAt.copy(this._tmpLook);
      this.orbitControls.target.copy(this._tmpLook);

      if (rawT >= 1) {
        this.flight = null;
        if (this.tourActive) {
          // Hold slightly longer at Kalishche so the whole 5-car Lastochka train glides past the platform!
          this.tourHoldTimer = this.currentTourStop === 'kalishche' ? 5.0 : 3.2;
        }
      }
      return;
    }

    // 2. Handle Auto-Tour gentle orbiting hold between stops
    if (this.tourActive) {
      this.tourHoldTimer -= dt;
      // Subtle cinematic horizontal drift while admiring the landmark
      const offset = this.camera.position.clone().sub(this._currentLookAt);
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.12);
      this.camera.position.copy(this._currentLookAt).add(offset);
      this.camera.lookAt(this._currentLookAt);

      if (this.tourHoldTimer <= 0) {
        this._advanceTour();
      }
      return;
    }

    const minY = this.getGroundY(this.camera.position.x, this.camera.position.z) + MIN_CLEARANCE;

    if (this.mode === 'orbit') {
      this._updateSmoothedTouchOrbit(dt);
      if (this._orbitTouches.size === 0) {
        this.orbitControls.update();
      }
      if (this.camera.position.y < minY) {
        this.camera.position.y = minY;
      }
      return;
    }

    const isBoost =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchMove.boost;
    const speed = BASE_FLY_SPEED * (isBoost ? BOOST_MULTIPLIER : 1.0);

    const keyForward =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const keyStrafe =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const keyVertical =
      (this.keys.has('Space') || this.keys.has('KeyE') ? 1 : 0) -
      (this.keys.has('ControlLeft') || this.keys.has('ControlRight') || this.keys.has('KeyQ') ? 1 : 0);

    const forwardInput = THREE.MathUtils.clamp(keyForward + this.touchMove.forward, -1, 1);
    const strafeInput = THREE.MathUtils.clamp(keyStrafe + this.touchMove.strafe, -1, 1);
    const verticalInput = THREE.MathUtils.clamp(keyVertical + this.touchMove.vertical, -1, 1);

    this.camera.getWorldDirection(this._forward);
    this._forward.y = 0;
    if (this._forward.lengthSq() > 1e-6) {
      this._forward.normalize();
    } else {
      this._forward.set(0, 0, -1);
    }

    this._right.crossVectors(this._forward, this.camera.up).normalize();

    this._moveDir.set(0, 0, 0);
    this._moveDir.addScaledVector(this._forward, forwardInput);
    this._moveDir.addScaledVector(this._right, strafeInput);
    if (this._moveDir.lengthSq() > 1) {
      this._moveDir.normalize();
    }

    const targetVx = this._moveDir.x * speed;
    const targetVz = this._moveDir.z * speed;
    const targetVy = verticalInput * speed * 0.7;

    const smoothing = 1 - Math.exp(-10 * dt);
    this.velocity.x += (targetVx - this.velocity.x) * smoothing;
    this.velocity.y += (targetVy - this.velocity.y) * smoothing;
    this.velocity.z += (targetVz - this.velocity.z) * smoothing;

    this.camera.position.addScaledVector(this.velocity, dt);
    this.camera.position.y = THREE.MathUtils.clamp(this.camera.position.y, minY, MAX_ALTITUDE);
  }

  /**
   * Frame-synchronized, two-stage smoothed multi-touch Orbit / Pan / Zoom:
   * 1. Reads all active fingers together once per frame (prevents alternating-pointer distance oscillation).
   * 2. Low-pass filters 2-finger midpoint & spread to strip capacitive digitizer noise.
   * 3. Applies exponential damping to rotation, ground-plane pan, AND logarithmic pinch-zoom.
   */
  _updateSmoothedTouchOrbit(dt) {
    if (this._postMultiTouchCooldown > 0) {
      this._postMultiTouchCooldown = Math.max(0, this._postMultiTouchCooldown - dt);
    }

    const count = this._orbitTouches.size;
    const viewH = Math.max(240, this.domElement.clientHeight || window.innerHeight || 600);
    const target = this.orbitControls.target;

    if (count === 1 && this._postMultiTouchCooldown <= 0) {
      const p = this._orbitTouches.values().next().value;
      if (this._orbitTouchAnchorDirty) {
        this._prevTouchX = p.x;
        this._prevTouchY = p.y;
        this._orbitTouchAnchorDirty = false;
      } else {
        const dx = p.x - this._prevTouchX;
        const dy = p.y - this._prevTouchY;
        this._prevTouchX = p.x;
        this._prevTouchY = p.y;
        this._touchThetaDelta -= (dx / viewH) * Math.PI * 1.8;
        this._touchPhiDelta -= (dy / viewH) * Math.PI * 1.5;
      }
    } else if (count >= 2) {
      const it = this._orbitTouches.values();
      const p1 = it.next().value;
      const p2 = it.next().value;
      const rawCx = (p1.x + p2.x) * 0.5;
      const rawCy = (p1.y + p2.y) * 0.5;
      const rawSpread = Math.max(24, Math.hypot(p1.x - p2.x, p1.y - p2.y));

      if (this._orbitTouchAnchorDirty) {
        this._filteredCx = this._prevCx = rawCx;
        this._filteredCy = this._prevCy = rawCy;
        this._filteredSpread = this._prevSpread = rawSpread;
        this._orbitTouchAnchorDirty = false;
      } else {
        // Stage 1: low-pass filter finger centroid & spread to suppress screen digitizer micro-jitter
        const inAlpha = 1 - Math.exp(-15 * dt);
        this._filteredCx += (rawCx - this._filteredCx) * inAlpha;
        this._filteredCy += (rawCy - this._filteredCy) * inAlpha;
        this._filteredSpread += (rawSpread - this._filteredSpread) * inAlpha;

        const panDx = this._filteredCx - this._prevCx;
        const panDy = this._filteredCy - this._prevCy;
        const oldSpread = this._prevSpread;
        const dSpread = this._filteredSpread - oldSpread;

        this._prevCx = this._filteredCx;
        this._prevCy = this._filteredCy;
        this._prevSpread = this._filteredSpread;

        // Ground-plane horizontal pan scaled to current view depth
        const dist = Math.max(20, this.camera.position.distanceTo(target));
        const fovRad = THREE.MathUtils.degToRad(this.camera.fov * 0.5);
        const worldPerPx = (2 * dist * Math.tan(fovRad)) / viewH;

        let fx = target.x - this.camera.position.x;
        let fz = target.z - this.camera.position.z;
        const fLen = Math.hypot(fx, fz);
        if (fLen > 1e-4) {
          fx /= fLen;
          fz /= fLen;
        } else {
          fx = 0;
          fz = -1;
        }
        const rx = -fz;
        const rz = fx;
        const sinPitch = THREE.MathUtils.clamp((this.camera.position.y - target.y) / dist, 0.42, 1.0);
        const depthScale = 1 / sinPitch;

        this._touchPanOffset.x += (-rx * panDx + fx * panDy * depthScale) * worldPerPx;
        this._touchPanOffset.z += (-rz * panDx + fz * panDy * depthScale) * worldPerPx;

        // Pinch zoom with deadband against parallel 2-finger pan tremor
        const panMag = Math.hypot(panDx, panDy);
        if (Math.abs(dSpread) > 0.85 || (panMag < 0.65 && Math.abs(dSpread) > 0.22)) {
          this._touchZoomLog += Math.log(oldSpread / this._filteredSpread) * 1.05;
        }
      }
    }

    // Stage 2: apply exponentially damped residuals (gives silky inertia & zero frame-to-frame spikes)
    const hasResidual =
      Math.abs(this._touchThetaDelta) > 1e-5 ||
      Math.abs(this._touchPhiDelta) > 1e-5 ||
      Math.abs(this._touchZoomLog) > 1e-5 ||
      this._touchPanOffset.lengthSq() > 1e-4;

    if (!hasResidual) return;

    const damp = 1 - Math.exp(-10.5 * dt);

    if (this._touchPanOffset.lengthSq() > 1e-5) {
      const stepX = this._touchPanOffset.x * damp;
      const stepZ = this._touchPanOffset.z * damp;
      target.x += stepX;
      target.z += stepZ;
      this.camera.position.x += stepX;
      this.camera.position.z += stepZ;
      this._touchPanOffset.multiplyScalar(1 - damp);

      // Gently keep the orbit target resting on the terrain surface as you glide over hills
      const groundTargetY = this.getGroundY(target.x, target.z);
      const dyTarget = (groundTargetY - target.y) * Math.min(1, dt * 6);
      target.y += dyTarget;
      this.camera.position.y += dyTarget;
    }

    this._sphOffset.copy(this.camera.position).sub(target);
    this._spherical.setFromVector3(this._sphOffset);

    this._spherical.theta += this._touchThetaDelta * damp;
    this._touchThetaDelta *= 1 - damp;

    this._spherical.phi = THREE.MathUtils.clamp(
      this._spherical.phi + this._touchPhiDelta * damp,
      0.08,
      this.orbitControls.maxPolarAngle,
    );
    this._touchPhiDelta *= 1 - damp;

    this._spherical.radius = THREE.MathUtils.clamp(
      this._spherical.radius * Math.exp(this._touchZoomLog * damp),
      this.orbitControls.minDistance,
      this.orbitControls.maxDistance,
    );
    this._touchZoomLog *= 1 - damp;

    this._spherical.makeSafe();
    this._sphOffset.setFromSpherical(this._spherical);
    this.camera.position.copy(target).add(this._sphOffset);
    this.camera.lookAt(target);
    this._currentLookAt.copy(target);
  }
}
