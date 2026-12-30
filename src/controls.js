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
    pos: new THREE.Vector3(325, 76, -770),
    lookAt: new THREE.Vector3(135, 14, -610),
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
  lenta: {
    pos: new THREE.Vector3(-1712, 26, -2082),
    lookAt: new THREE.Vector3(-1612, 10, -2128),
  },
  laes: {
    pos: new THREE.Vector3(-420, 340, 6220),
    lookAt: new THREE.Vector3(-1300, 85, 7180),
  },
};

const TOUR_STOPS = Object.keys(CAMERA_PRESETS);

export const DEFAULT_CAMERA_POS = CAMERA_PRESETS.center.pos;
export const DEFAULT_CAMERA_LOOK_AT = CAMERA_PRESETS.center.lookAt;

const BASE_FLY_SPEED = 135;
const BOOST_MULTIPLIER = 3.2;
const MIN_CLEARANCE = 3.5;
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
    this.orbitControls.minDistance = 16;
    this.orbitControls.maxDistance = 8800;
    this.orbitControls.screenSpacePanning = false;
    this.orbitControls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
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
    };

    this._onCanvasPointerDown = (e) => {
      if (this.mode !== 'fly') return;
      if (e.pointerType === 'touch') {
        if (this._touchLookPointerId === null) {
          this._touchLookPointerId = e.pointerId;
          this._touchLookPrev.x = e.clientX;
          this._touchLookPrev.y = e.clientY;
          this.stopTour();
          this.flight = null;
        }
        return;
      }
      if (e.pointerType === 'mouse' && e.button === 0 && !this.flyControls.isLocked) {
        try {
          this.flyControls.lock();
        } catch {
          // Ignore browser pointer lock rejection
        }
      }
    };

    this._onCanvasPointerMove = (e) => {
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

  setMode(newMode) {
    if (newMode !== 'fly' && newMode !== 'orbit') return;
    this.mode = newMode;
    this.keys.clear();
    this.setTouchMove(0, 0, 0, false);
    this._touchLookPointerId = null;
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
      this.orbitControls.update();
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
}
