// Viewport 3D dùng Three.js theo chuẩn Z-up của SketchUp & QUY_CHUAN.md
// Hỗ trợ: Orbit/Pan/Zoom bám chuột, Perspective <-> Parallel Projection, X-Ray, Grid, Axes, Picking, 2D Overlay.

import * as THREE from '../../vendor/three.module.min.js';
import { AXIS_COLORS, MATERIALS } from '../core/Constants.js';
import { getSavedAppFontFamily } from '../core/SettingsManager.js';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

export class Viewport3D {
  constructor(containerEl, sceneModel) {
    this.container = containerEl;
    this.model = sceneModel;

    // Trạng thái hiển thị
    this.projection = 'perspective'; // 'perspective' | 'ortho'
    this.xray = false;
    this.hideRestOfModel = false;
    this.showGrid = false;
    this.showAxes = true;
    this.showGuides = true;
    this.showLabels = false;

    // Tham số camera cầu (Z-up chuẩn SketchUp: azimuth=0, polar=PI/2 -> nhìn từ -Y vào +Y)
    this.target = new THREE.Vector3(400, 280, 405);
    this.distance = 2400;
    this.azimuth = -0.58; // góc quay quanh Z (rad)
    this.polar = 1.18;    // góc từ +Z xuống (rad)
    // Giới hạn Zoom chuẩn nội thất (120mm = 2000% sát mép ván | 2400mm = 100% | 24000mm = 10% bao quát)
    this.minZoomDistance = 120;
    this.maxZoomDistance = 24000;
    this.baseZoomDistance = 2400;

    // Bản đồ mesh theo solidId
    this.solidGroups = new Map(); // id -> { root, mesh, edges, solid }
    this.pickableMeshes = [];
    this.hoveredId = null;
    this.highlightIds = new Set(); // Tập tấm cần tô đặc nổi bật khi Tìm tấm / Tìm Group / Vượt khổ
    this.roleTintMap = new Map(); // Tô màu vai trò tạm thời (VD: Khấu ván -> Vàng dao khấu / Xám bị khấu)
    this._keepHighlightOnce = false;

    // Renderer WebGL
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0xeef2f7, 1);
    this.renderer.domElement.className = 'viewport-webgl';
    this.container.appendChild(this.renderer.domElement);

    // Canvas 2D overlay vẽ bắt điểm, hộp chọn, nét preview công cụ
    this.overlay = document.createElement('canvas');
    this.overlay.className = 'viewport-overlay';
    this.container.appendChild(this.overlay);
    this.ctx2d = this.overlay.getContext('2d');

    // Scene & Cameras
    this.scene = new THREE.Scene();
    this.perspCamera = new THREE.PerspectiveCamera(38, 1, 5, 600000);
    this.orthoCamera = new THREE.OrthographicCamera(-500, 500, 500, -500, -300000, 600000);
    this.perspCamera.up.set(0, 0, 1);
    this.orthoCamera.up.set(0, 0, 1);
    this.camera = this.perspCamera;

    // Ánh sáng chuẩn CAD sáng rõ phân tách 3 mặt X/Y/Z
    this._setupLights();

    // Bầu trời xanh nhạt + đường chân trời + mặt đất dịu chuẩn SketchUp PC
    this._setupSketchUpSky();

    // Các nhóm đối tượng trên Scene
    this.helpersGroup = new THREE.Group();
    this.solidsRoot = new THREE.Group();
    this.cncRoot = new THREE.Group();
    this.labelsRoot = new THREE.Group();
    this.guidesRoot = new THREE.Group();
    this.scene.add(this.helpersGroup);
    this.scene.add(this.solidsRoot);
    this.scene.add(this.cncRoot);
    this.scene.add(this.labelsRoot);
    this.scene.add(this.guidesRoot);

    this._buildAxesAndGrid();

    // Raycaster, kích thước viewport cache & các vector tạm tránh tạo rác GC mỗi khung hình
    this.raycaster = new THREE.Raycaster();
    this._vw = 1;
    this._vh = 1;
    this._tmpVec2 = new THREE.Vector2();
    this._tmpVec3 = new THREE.Vector3();
    this._tmpVec3B = new THREE.Vector3();
    this._tmpVec3C = new THREE.Vector3();
    this._tmpVec3D = new THREE.Vector3();
    this._tmpPlane = new THREE.Plane();
    this.onDrawOverlay = null; // (ctx, width, height) => void
    this.onCameraChange = null;

    // Lắng nghe thay đổi từ SceneModel
    this.model.on('change', () => this.rebuildSolids());
    this.model.on('selection', () => {
      if (this._keepHighlightOnce) {
        this._keepHighlightOnce = false;
      } else if (this.highlightIds.size > 0) {
        this.highlightIds.clear();
      }
      this.updateSelectionStyles();
      this.rebuildGuides();
      this.render();
    });
    this.model.on('guides', () => this.rebuildGuides());

    // Điều hướng chuột giữa & cuộn chuột (hoạt động xuyên suốt mọi Tool giống SketchUp)
    this._navDrag = null;
    this._bindNavigationEvents();

    // ResizeObserver
    this._resizeObs = new ResizeObserver(() => this.resize());
    this._resizeObs.observe(this.container);
    this.resize();
    this.rebuildSolids();
    this.rebuildGuides();
    this.render();
  }

  _setupLights() {
    // Ánh sáng CAD trung tính chuẩn SketchUp Pro (bù hệ số PI của Three.js r155+ để trắng tinh & gỗ kem sáng chuẩn xác 100%)
    const amb = new THREE.AmbientLight(0xffffff, 1.85);
    this.scene.add(amb);

    const hemi = new THREE.HemisphereLight(0xffffff, 0xf2efe8, 0.72);
    hemi.position.set(0, 0, 5000);
    this.scene.add(hemi);

    const dir1 = new THREE.DirectionalLight(0xffffff, 1.15);
    dir1.position.set(-2200, -3400, 4200);
    this.scene.add(dir1);

    const dir2 = new THREE.DirectionalLight(0xfffdf8, 0.45);
    dir2.position.set(3000, 2200, 1500);
    this.scene.add(dir2);
  }

  _buildAxesAndGrid() {
    // 1. Lưới mặt sàn Z = 0 (bước nhỏ 100mm, bước lớn 500mm, phạm vi ±4000mm)
    this.gridGroup = new THREE.Group();
    const extent = 4000;
    const step = 100;
    const minorPts = [];
    const majorPts = [];

    for (let v = -extent; v <= extent; v += step) {
      if (v === 0) continue; // Trục chính vẽ riêng bằng màu Đỏ/Lục
      const targetArr = (v % 500 === 0) ? majorPts : minorPts;
      targetArr.push(v, -extent, 0, v, extent, 0);
      targetArr.push(-extent, v, 0, extent, v, 0);
    }

    const minorGeo = new THREE.BufferGeometry();
    minorGeo.setAttribute('position', new THREE.Float32BufferAttribute(minorPts, 3));
    this.minorGridMat = new THREE.LineBasicMaterial({ color: 0xdbe3ee, transparent: true, opacity: 0.75 });
    const minorLines = new THREE.LineSegments(minorGeo, this.minorGridMat);
    this.gridGroup.add(minorLines);

    const majorGeo = new THREE.BufferGeometry();
    majorGeo.setAttribute('position', new THREE.Float32BufferAttribute(majorPts, 3));
    this.majorGridMat = new THREE.LineBasicMaterial({ color: 0xc2cedd, transparent: true, opacity: 0.9 });
    const majorLines = new THREE.LineSegments(majorGeo, this.majorGridMat);
    this.gridGroup.add(majorLines);
    this.gridGroup.visible = this.showGrid;
    this.helpersGroup.add(this.gridGroup);

    // 2. Hệ 3 trục tọa độ chuẩn SketchUp dài vô tận (nét liền cho chiều dương, nét đứt cho chiều âm)
    this.axesGroup = new THREE.Group();
    const axisLen = 250000; // 250m mỗi chiều -> dài vô tận như SketchUp PC ở mọi góc nhìn
    const addAxis = (dirVec, colorHex) => {
      // Chiều dương (nét liền)
      const posGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        dirVec.clone().multiplyScalar(axisLen),
      ]);
      const posLine = new THREE.Line(posGeo, new THREE.LineBasicMaterial({ color: colorHex }));
      posLine.frustumCulled = false;
      this.axesGroup.add(posLine);

      // Chiều âm (nét đứt giống SketchUp)
      const negGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        dirVec.clone().multiplyScalar(-axisLen),
      ]);
      const negMat = new THREE.LineDashedMaterial({
        color: colorHex,
        dashSize: 60,
        gapSize: 45,
        transparent: true,
        opacity: 0.72,
      });
      const negLine = new THREE.Line(negGeo, negMat);
      negLine.computeLineDistances();
      negLine.frustumCulled = false;
      this.axesGroup.add(negLine);
    };

    addAxis(new THREE.Vector3(1, 0, 0), AXIS_COLORS.x);
    addAxis(new THREE.Vector3(0, 1, 0), AXIS_COLORS.y);
    addAxis(new THREE.Vector3(0, 0, 1), AXIS_COLORS.z);
    this.helpersGroup.add(this.axesGroup);
  }

  _bindNavigationEvents() {
    const dom = this.renderer.domElement;
    dom.addEventListener('contextmenu', (e) => e.preventDefault());

    dom.addEventListener('pointerdown', (e) => {
      // Chuột giữa = Orbit | Shift + Chuột giữa = Pan | Alt + Chuột trái = Orbit (hỗ trợ laptop trackpad)
      const isMiddle = e.button === 1;
      const isAltLeft = e.button === 0 && e.altKey;
      if (!isMiddle && !isAltLeft) return;

      e.preventDefault();
      dom.setPointerCapture(e.pointerId);
      this._navDrag = {
        pointerId: e.pointerId,
        mode: e.shiftKey ? 'pan' : 'orbit',
        lastX: e.clientX,
        lastY: e.clientY,
      };
      dom.style.cursor = this._navDrag.mode === 'pan' ? 'grabbing' : 'move';
    });

    dom.addEventListener('pointermove', (e) => {
      if (!this._navDrag || this._navDrag.pointerId !== e.pointerId) return;
      const dx = e.clientX - this._navDrag.lastX;
      const dy = e.clientY - this._navDrag.lastY;
      this._navDrag.lastX = e.clientX;
      this._navDrag.lastY = e.clientY;

      if (this._navDrag.mode === 'pan') {
        this.panByPixels(dx, dy);
      } else {
        this.orbitByPixels(dx, dy);
      }
      this.render();
    });

    const endNav = (e) => {
      if (!this._navDrag || this._navDrag.pointerId !== e.pointerId) return;
      this._navDrag = null;
      dom.style.cursor = '';
    };
    dom.addEventListener('pointerup', endNav);
    dom.addEventListener('pointercancel', endNav);

    // Zoom bám vị trí con trỏ chuột (kiểu SketchUp)
    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = dom.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const zoomFactor = e.deltaY < 0 ? 0.87 : 1.15;
      this.zoomAtPixel(mx, my, zoomFactor);
      this.render();
    }, { passive: false });
  }

  isNavigating() {
    return this._navDrag !== null;
  }

  orbitByPixels(dx, dy) {
    // Giảm 15% độ nhạy xoay (0.0075 -> 0.0063) cho cảm giác đằm tay giống SketchUp
    this.azimuth -= dx * 0.0063;
    this.polar = Math.max(0.01, Math.min(Math.PI - 0.01, this.polar - dy * 0.0063));
    this._syncCamera();
  }

  panByPixels(dx, dy) {
    const height = this._vh || Math.max(1, this.container.clientHeight);
    const fovRad = THREE.MathUtils.degToRad(this.perspCamera.fov);
    const worldPerPx = (2 * this.distance * Math.tan(fovRad / 2)) / Math.max(1, height);

    const right = this._tmpVec3;
    const up = this._tmpVec3B;
    this.camera.matrixWorld.extractBasis(right, up, this._tmpVec3C);

    this.target.addScaledVector(right, -dx * worldPerPx);
    this.target.addScaledVector(up, dy * worldPerPx);
    this._syncCamera();
  }

  getZoomLimits() {
    const minD = this.minZoomDistance || 120;
    const maxD = Math.max(this.maxZoomDistance || 24000, this.distance);
    const minPct = Math.max(1, Math.round((this.baseZoomDistance / maxD) * 100));
    const maxPct = Math.round((this.baseZoomDistance / minD) * 100);
    return { minD, maxD, minPct, maxPct };
  }

  getZoomPercent() {
    const d = Math.max(this.minZoomDistance || 120, this.distance || this.baseZoomDistance);
    return Math.max(1, Math.round((this.baseZoomDistance / d) * 100));
  }

  setZoomPercent(pct) {
    const { minD, maxD, minPct, maxPct } = this.getZoomLimits();
    const clampedPct = Math.max(minPct, Math.min(maxPct, Number(pct) || 100));
    this.distance = Math.max(minD, Math.min(maxD, this.baseZoomDistance * (100 / clampedPct)));
    this._syncCamera();
    this.render();
  }

  zoomAtPixel(mx, my, factor) {
    const MIN_DIST = this.minZoomDistance || 120;
    const MAX_DIST = this.maxZoomDistance || 24000;

    // Kẹp cứng khoảng cách zoom trong [MIN_DIST, MAX_DIST] — không bao giờ nhảy vọt ra xa hay xuyên qua mặt ván
    const prevDist = this.distance;
    const nextDist = Math.max(MIN_DIST, Math.min(MAX_DIST, prevDist * factor));
    if (Math.abs(nextDist - prevDist) < 1e-4) {
      return;
    }
    const ratio = nextDist / Math.max(1e-4, prevDist);

    if (this.projection === 'ortho') {
      const beforePt = this._cursorTargetPlanePoint(mx, my);
      this.distance = nextDist;
      if (beforePt) {
        this.target.lerpVectors(beforePt, this.target, ratio);
      }
      this._syncCamera();
      return;
    }

    // Chế độ Phối cảnh (Perspective): bám điểm neo dưới con trỏ chuột nhưng tuyệt đối không tăng distance khi đang zoom vào
    let focusPt = null;
    if (factor < 1) {
      const solidHit = this.raycastSolids(mx, my);
      if (solidHit && solidHit.point) {
        focusPt = this._tmpVec3B.set(solidHit.point[0], solidHit.point[1], solidHit.point[2]);
      }
    }
    if (!focusPt) {
      focusPt = this._cursorTargetPlanePoint(mx, my);
    }

    this.distance = nextDist;
    if (focusPt) {
      // Kéo nhẹ target về phía điểm dưới con trỏ khi zoom in/out để cảm giác bám chuột mượt kiểu SketchUp
      const maxShift = prevDist * 0.45;
      const dx = (focusPt.x - this.target.x) * (1 - ratio);
      const dy = (focusPt.y - this.target.y) * (1 - ratio);
      const dz = (focusPt.z - this.target.z) * (1 - ratio);
      const shiftLen = Math.hypot(dx, dy, dz);
      if (shiftLen > maxShift && shiftLen > 1e-4) {
        const s = maxShift / shiftLen;
        this.target.x += dx * s;
        this.target.y += dy * s;
        this.target.z += dz * s;
      } else {
        this.target.x += dx;
        this.target.y += dy;
        this.target.z += dz;
      }
    }
    this._syncCamera();
  }

  _cursorTargetPlanePoint(mx, my) {
    const ray = this.getRayFromPixel(mx, my);
    const camDir = this._tmpVec3D;
    this.camera.getWorldDirection(camDir);
    this._tmpPlane.setFromNormalAndCoplanarPoint(camDir, this.target);
    const hit = new THREE.Vector3();
    return ray.intersectPlane(this._tmpPlane, hit) ? hit : null;
  }

  _syncCamera() {
    const width = this._vw || Math.max(1, this.container.clientWidth);
    const height = this._vh || Math.max(1, this.container.clientHeight);
    const aspect = Math.max(0.01, width / Math.max(1, height));

    const sinP = Math.sin(this.polar);
    const cosP = Math.cos(this.polar);
    const sinA = Math.sin(this.azimuth);
    const cosA = Math.cos(this.azimuth);

    const pos = this._tmpVec3D.set(
      this.target.x + this.distance * sinP * sinA,
      this.target.y - this.distance * sinP * cosA,
      this.target.z + this.distance * cosP
    );

    // Perspective
    this.perspCamera.aspect = aspect;
    this.perspCamera.position.copy(pos);
    this.perspCamera.lookAt(this.target);
    this.perspCamera.updateProjectionMatrix();
    this.perspCamera.updateMatrixWorld();

    // Orthographic (đồng bộ cùng khung nhìn chiều cao thực tế)
    const halfH = this.distance * Math.tan(THREE.MathUtils.degToRad(this.perspCamera.fov / 2));
    const halfW = halfH * aspect;
    this.orthoCamera.left = -halfW;
    this.orthoCamera.right = halfW;
    this.orthoCamera.top = halfH;
    this.orthoCamera.bottom = -halfH;
    this.orthoCamera.position.copy(pos);
    this.orthoCamera.lookAt(this.target);
    this.orthoCamera.updateProjectionMatrix();
    this.orthoCamera.updateMatrixWorld();

    this.camera = this.projection === 'ortho' ? this.orthoCamera : this.perspCamera;
    if (typeof this.onCameraChange === 'function') this.onCameraChange();
  }

  setProjection(mode) {
    this.projection = mode === 'ortho' ? 'ortho' : 'perspective';
    this._syncCamera();
    this.render();
  }

  setViewPreset(preset) {
    const views = {
      iso:   { azimuth: -0.58, polar: 1.18 },
      front: { azimuth: 0, polar: Math.PI / 2 },
      back:  { azimuth: Math.PI, polar: Math.PI / 2 },
      left:  { azimuth: -Math.PI / 2, polar: Math.PI / 2 },
      right: { azimuth: Math.PI / 2, polar: Math.PI / 2 },
      top:   { azimuth: 0, polar: 0.012 },
    };
    const v = views[preset];
    if (!v) return;
    this.azimuth = v.azimuth;
    this.polar = v.polar;
    this._syncCamera();
    this.render();
  }

  zoomExtents() {
    const solids = this.model.getVisibleSolids();
    if (solids.length === 0) {
      this.target.set(0, 0, 0);
      this.distance = 2200;
      this._syncCamera();
      this.render();
      return;
    }

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const s of solids) {
      minX = Math.min(minX, s.bounds.min[0]);
      minY = Math.min(minY, s.bounds.min[1]);
      minZ = Math.min(minZ, s.bounds.min[2]);
      maxX = Math.max(maxX, s.bounds.max[0]);
      maxY = Math.max(maxY, s.bounds.max[1]);
      maxZ = Math.max(maxZ, s.bounds.max[2]);
    }
    this.target.set((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5);
    const diag = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) || 1200;
    this.distance = Math.max(450, Math.min(this.maxZoomDistance, diag * 1.65));
    if (diag * 1.65 > this.maxZoomDistance) {
      this.maxZoomDistance = Math.ceil(diag * 2.2);
      this.distance = diag * 1.65;
    }
    this._syncCamera();
    this.render();
  }

  setHideRestOfModel(enabled) {
    this.hideRestOfModel = !!enabled;
    this.rebuildScene();
  }

  setXRay(enabled) {
    this.xray = !!enabled;
    this.updateSelectionStyles();
    this.render();
  }

  setShowGrid(visible) {
    this.showGrid = !!visible;
    this.gridGroup.visible = this.showGrid;
    this.render();
  }

  setShowAxes(visible) {
    this.showAxes = !!visible;
    this.axesGroup.visible = this.showAxes;
    this.render();
  }

  setShowGuides(visible) {
    this.showGuides = !!visible;
    this.guidesRoot.visible = this.showGuides;
    this.render();
  }

  setShowLabels(visible) {
    this.showLabels = !!visible;
    const labelTagHidden = this.model.tags && this.model.tags.has('ABF_LABEL') && !this.model.tags.get('ABF_LABEL');
    this.labelsRoot.visible = this.showLabels && !labelTagHidden;
    this.render();
  }

  _setupSketchUpSky() {
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 256;
    const ctx = c.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#9fc7eb');
    grad.addColorStop(0.36, '#cce1f5');
    grad.addColorStop(0.495, '#edf4fb');
    grad.addColorStop(0.505, '#dce3d6');
    grad.addColorStop(0.66, '#d3d9cc');
    grad.addColorStop(1.0, '#c6cdbf');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 4, 256);

    const tex = new THREE.CanvasTexture(c);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.SphereGeometry(480000, 24, 16);
    geo.rotateX(Math.PI / 2); // Z-up: cực Bắc (trên) hướng +Z
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    this.skyDome = new THREE.Mesh(geo, mat);
    this.skyDome.renderOrder = -1000;
    this.skyDome.frustumCulled = false;
    this.skyDome.visible = true;
    this.scene.add(this.skyDome);
  }

  setViewportTheme(bgHex, gridMinorHex, gridMajorHex) {
    this.renderer.setClearColor(bgHex, 1);
    if (this.skyDome) {
      const r = (bgHex >> 16) & 255;
      const g = (bgHex >> 8) & 255;
      const b = bgHex & 255;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      this.skyDome.visible = lum > 0.72;
    }
    if (this.minorGridMat) this.minorGridMat.color.setHex(gridMinorHex);
    if (this.majorGridMat) this.majorGridMat.color.setHex(gridMajorHex);
    this.render();
  }

  setHighlightSolids(ids = [], fitCamera = false, offsetForRightWindow = false) {
    this.highlightIds = new Set(ids);
    if (ids.length > 0) {
      this._keepHighlightOnce = true;
      this.model.setSelection(Array.from(ids), []);
      if (fitCamera) {
        const list = Array.from(ids).map((id) => this.model.solids.get(id)).filter(Boolean);
        if (list.length > 0) {
          this.zoomToSolids(list, offsetForRightWindow);
        }
      }
    }
    this.updateSelectionStyles();
    this.render();
  }

  zoomToSolids(solidsList, offsetForRightWindow = false) {
    if (!Array.isArray(solidsList) || solidsList.length === 0) {
      this.zoomExtents();
      return;
    }
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const s of solidsList) {
      const b = s.bounds || (typeof s.computeWorldBounds === 'function' ? s.computeWorldBounds() : null);
      if (!b || !b.min || !b.max) continue;
      minX = Math.min(minX, b.min[0]); minY = Math.min(minY, b.min[1]); minZ = Math.min(minZ, b.min[2]);
      maxX = Math.max(maxX, b.max[0]); maxY = Math.max(maxY, b.max[1]); maxZ = Math.max(maxZ, b.max[2]);
    }
    if (!Number.isFinite(minX)) return;
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 450);

    if (this.projection === 'ortho') {
      this.projection = 'perspective';
      const bp = document.getElementById('btn-proj-persp');
      const bo = document.getElementById('btn-proj-ortho');
      if (bp) bp.classList.add('active');
      if (bo) bo.classList.remove('active');
    }
    if (this.polar < 0.25) {
      this.azimuth = -0.52;
      this.polar = 1.12;
    }
    this.distance = span * (offsetForRightWindow ? 2.85 : 2.15);
    this.target.set(cx + (offsetForRightWindow ? span * 0.55 : 0), cy, cz);
    this._syncCamera();
    this.render();
  }

  setHoveredSolid(id) {
    if (this.hoveredId === id) return;
    this.hoveredId = id;
    this.updateSelectionStyles();
    this.render();
  }

  // --- Đồng bộ SceneModel -> Three.js Meshes ---
  rebuildSolids() {
    // Dọn GPU buffer cũ
    for (const entry of this.solidGroups.values()) {
      entry.mesh.geometry.dispose();
      if (Array.isArray(entry.mesh.material)) {
        entry.mesh.material.forEach((m) => m && m.dispose());
      } else if (entry.mesh.material) {
        entry.mesh.material.dispose();
      }
      entry.edges.geometry.dispose();
      entry.edges.material.dispose();
      this.solidsRoot.remove(entry.root);
    }
    this.solidGroups.clear();
    this.pickableMeshes = [];

    const activeGrp = this.model.activeGroupId;
    const activeSid = this.model.activeSolidId;
    for (const solid of this.model.solids.values()) {
      if (!this.model.isSolidVisible(solid)) continue;
      if (activeSid && this.hideRestOfModel && solid.id !== activeSid) continue;
      if (!activeSid && activeGrp && this.hideRestOfModel && solid.groupId !== activeGrp) continue;

      const isMeshSolid = solid.geomType === 'mesh' && solid.meshData;
      const is2D = solid.isFace2D();
      let geo = null;
      let edges = null;

      const bands = !is2D && Array.isArray(solid.attributes?.cncEdgeBands) ? solid.attributes.cncEdgeBands : [];
      const khauSlots = !is2D && Array.isArray(solid.attributes?.cncKhauSlots) ? solid.attributes.cncKhauSlots : [];
      const flags = isMeshSolid && Array.isArray(solid.meshData.redTriFlags) ? solid.meshData.redTriFlags : null;
      const hasMultiFaceColors = !is2D && (bands.length > 0 || khauSlots.length > 0 || (flags && flags.some((f) => f === 1)));

      if (isMeshSolid) {
        geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(solid.meshData.positions, 3));
        geo.setIndex(solid.meshData.indices);
        geo.computeVertexNormals();

        // Nét viền sắc nét từ sharpEdges của SolidKernel (sạch, không lộ nét tam giác phẳng!)
        const edgePts = [];
        for (const [a, b] of solid.meshData.sharpEdges || []) {
          edgePts.push(a[0], a[1], a[2], b[0], b[1], b[2]);
        }
        const edgeGeo = new THREE.BufferGeometry();
        edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePts, 3));
        edges = new THREE.LineSegments(edgeGeo, new THREE.LineBasicMaterial({ color: 0x1e293b }));
      } else {
        if (!solid.profile || solid.profile.length < 3) continue;
        const shape = new THREE.Shape();
        shape.moveTo(solid.profile[0][0], solid.profile[0][1]);
        for (let i = 1; i < solid.profile.length; i++) {
          shape.lineTo(solid.profile[i][0], solid.profile[i][1]);
        }
        shape.closePath();

        geo = is2D
          ? new THREE.ShapeGeometry(shape)
          : new THREE.ExtrudeGeometry(shape, { depth: solid.depth, bevelEnabled: false, curveSegments: 1 });

        if (is2D) {
          const pts = solid.profile.map(([u, v]) => new THREE.Vector3(u, v, 0));
          pts.push(pts[0].clone());
          const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
          edges = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0x0f172a }));
        } else {
          // Dựng nét viền CAD giải tích chuẩn từ biên dạng 2D solid.profile + depth
          // -> TUYỆT ĐỐI KHÔNG BAO GIỜ vẽ nhầm vệt chéo tam giác cắt ngang mặt ván phẳng!
          const prof = solid.profile;
          const nP = prof.length;
          const d = solid.depth;
          const linePts = [];
          for (let i = 0; i < nP; i++) {
            const a = prof[i];
            const b = prof[(i + 1) % nP];
            // Viền mặt đáy (w = 0) & mặt đỉnh (w = d)
            linePts.push(a[0], a[1], 0, b[0], b[1], 0);
            linePts.push(a[0], a[1], d, b[0], b[1], d);
            // Cạnh đứng tại góc thực + ranh giới tiếp tuyến đầu/cuối cung bo góc (giống SketchUp PC)
            const prev = prof[(i - 1 + nP) % nP];
            const v1x = a[0] - prev[0], v1y = a[1] - prev[1];
            const v2x = b[0] - a[0], v2y = b[1] - a[1];
            const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
            let isCorner = true;
            if (l1 > 1e-5 && l2 > 1e-5) {
              const cosA = (v1x * v2x + v1y * v2y) / (l1 * l2);
              const lenRatio = Math.max(l1, l2) / Math.min(l1, l2);
              const isTangentJoin = lenRatio > 1.8 && cosA < 0.999999;
              if (cosA > Math.cos((12 * Math.PI) / 180) && !isTangentJoin) isCorner = false;
            }
            if (isCorner) {
              linePts.push(a[0], a[1], 0, a[0], a[1], d);
            }
          }
          const edgeGeo = new THREE.BufferGeometry();
          edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
          edges = new THREE.LineSegments(edgeGeo, new THREE.LineBasicMaterial({ color: 0x1e293b }));
        }
      }

      // Tô màu dán cạnh (Hồng 1.0/0.5mm | Chặn Đỏ -1.0) & rãnh Khấu Đỏ TRỰC TIẾP lên mặt 3D của tấm (khít góc 100%, không hở nhựa!)
      if (hasMultiFaceColors) {
        const posAttr = geo.getAttribute('position');
        const idxAttr = geo.getIndex();
        const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
        const buckets = [[], [], [], []]; // 0: base, 1: 1.0mm hồng đậm, 2: 0.5mm hồng nhạt, 3: chặn Đỏ (-1.0 / Khấu)

        const toW = (idx) => {
          const x = posAttr.getX(idx), y = posAttr.getY(idx), z = posAttr.getZ(idx);
          return isMeshSolid ? [x, y, z] : solid.toWorld(x, y, z);
        };

        for (let t = 0; t < triCount; t++) {
          const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
          const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
          const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;

          let matIdx = 0;
          if (flags && flags[t] === 1) {
            matIdx = 3;
          } else if (bands.length > 0 || khauSlots.length > 0) {
            const p0 = toW(i0), p1 = toW(i1), p2 = toW(i2);
            const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
            const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
            let nx = uy * vz - uz * vy;
            let ny = uz * vx - ux * vz;
            let nz = ux * vy - uy * vx;
            const nLen = Math.hypot(nx, ny, nz);
            if (nLen > 1e-6) {
              nx /= nLen; ny /= nLen; nz /= nLen;
              const cx = (p0[0] + p1[0] + p2[0]) / 3;
              const cy = (p0[1] + p1[1] + p2[1]) / 3;
              const cz = (p0[2] + p1[2] + p2[2]) / 3;
              const cent = [cx, cy, cz];
              const nrm = [nx, ny, nz];

              // Kiểm tra mặt thành & 2 cung trụ khử dao bên trong rãnh Khấu Âm Dương -> tô Đỏ chuẩn ZSU!
              for (const sl of khauSlots) {
                if (sl.lLow == null || sl.lHigh == null || sl.thkAxis == null) continue;
                if (Math.abs(nrm[sl.thkAxis]) > 0.25) continue;
                if (cent[sl.sideAxis] >= sl.gapMin - 0.6 && cent[sl.sideAxis] <= sl.gapMax + 0.6 &&
                    cent[sl.entryAxis] >= sl.lLow && cent[sl.entryAxis] <= sl.lHigh) {
                  matIdx = 3;
                  break;
                }
              }

              if (matIdx === 0 && bands.length > 0) {
                // Ưu tiên kiểm tra Chặn Đỏ (thkMm < 0 / lockedByKhau) trước để mặt khấu Đỏ luôn thắng tuyệt đối!
                for (let pass = 0; pass < 2 && matIdx === 0; pass++) {
                  for (const b of bands) {
                    if (!b || !b.normal || !b.center || !b.uAxis) continue;
                    const isRed = Number(b.thkMm) < 0;
                    if (pass === 0 && !isRed) continue;
                    if (pass === 1 && isRed) continue;
                    const dotN = nx * b.normal[0] + ny * b.normal[1] + nz * b.normal[2];
                    if (dotN < 0.90) continue;
                    const dx = cx - b.center[0], dy = cy - b.center[1], dz = cz - b.center[2];
                    const distPlane = Math.abs(dx * b.normal[0] + dy * b.normal[1] + dz * b.normal[2]);
                    if (distPlane > 1.5) continue;
                    const projU = Math.abs(dx * b.uAxis[0] + dy * b.uAxis[1] + dz * b.uAxis[2]);
                    if (projU <= (Number(b.lenMm) || 0) * 0.5 + 1.5) {
                      matIdx = isRed ? 3 : (b.thkMm <= 0.6 ? 2 : 1);
                      break;
                    }
                  }
                }
              }
            }
          }
          buckets[matIdx].push(i0, i1, i2);
        }

        const merged = [];
        geo.clearGroups();
        let offset = 0;
        for (let m = 0; m < 4; m++) {
          if (buckets[m].length > 0) {
            for (let k = 0; k < buckets[m].length; k++) merged.push(buckets[m][k]);
            geo.addGroup(offset, buckets[m].length, m);
            offset += buckets[m].length;
          }
        }
        geo.setIndex(merged);
      }

      const matInfo = solid.getMaterialInfo();
      const baseHex = (is2D && !solid.customMaterial) ? 0xffffff : matInfo.hex;
      const baseOpacity = matInfo.opacity != null ? matInfo.opacity : 1;
      const makeFaceMat = (hex) => new THREE.MeshLambertMaterial({
        color: hex,
        flatShading: true,
        side: is2D ? THREE.DoubleSide : THREE.FrontSide,
        transparent: baseOpacity < 0.99,
        opacity: baseOpacity,
        depthWrite: baseOpacity >= 0.99,
        polygonOffset: true,
        polygonOffsetFactor: is2D ? -2 : 1,
        polygonOffsetUnits: is2D ? -2 : 1,
      });

      const mat = makeFaceMat(baseHex);
      const meshMat = hasMultiFaceColors
        ? [
            mat,
            makeFaceMat(0xd9369c), // 1: Chỉ 1.0mm (Hồng đậm sắc nét)
            makeFaceMat(0xf472b6), // 2: Chỉ 0.5mm (Hồng nhạt)
            makeFaceMat(0xcc1111), // 3: Chặn dán cạnh Đỏ (-1.0) & rãnh Khấu chuẩn ZSU
          ]
        : mat;

      const mesh = new THREE.Mesh(geo, meshMat);
      mesh.userData.solidId = solid.id;

      const root = new THREE.Group();
      root.add(mesh);
      root.add(edges);

      if (!isMeshSolid) {
        const m4 = new THREE.Matrix4();
        m4.makeBasis(
          new THREE.Vector3(...solid.axisU),
          new THREE.Vector3(...solid.axisV),
          new THREE.Vector3(...solid.axisN)
        );
        m4.setPosition(solid.origin[0], solid.origin[1], solid.origin[2]);
        root.matrixAutoUpdate = false;
        root.matrix.copy(m4);
        root.updateMatrixWorld(true);
      }

      this.solidsRoot.add(root);
      this.solidGroups.set(solid.id, { root, mesh, edges, solid, baseHex, baseOpacity });
      this.pickableMeshes.push(mesh);
    }

    this.updateSelectionStyles();
    this.rebuildCncVisuals();
    this.rebuildLabels();
    this.render();
  }

  /**
   * Tạo danh sách điểm 2D cục bộ [x, y] của mộng âm Chân Chó có 4 tai bán nguyệt khử dao Ø5 (khớp 100% Nesting & SketchUp!)
   */
  _buildDogboneLocalPts2D(lenMm, thkMm, rDb = 2.5) {
    const hl = Math.max(4, Number(lenMm) || 40.1) * 0.5;
    const ht = Math.max(3, Number(thkMm) || 17.5) * 0.5;
    const r = Number(rDb) || 2.5;
    if (r <= 0.4 || r >= ht * 0.48) {
      return [[-hl, -ht], [hl, -ht], [hl, ht], [-hl, ht]];
    }
    const pts = [];
    const segs = 6;
    for (let k = 0; k <= segs; k++) {
      const a = Math.PI * 0.5 + (Math.PI * k) / segs;
      pts.push([-hl + r * Math.cos(a), -ht + r + r * Math.sin(a)]);
    }
    for (let k = 0; k <= segs; k++) {
      const a = -Math.PI * 0.5 + (Math.PI * k) / segs;
      pts.push([hl + r * Math.cos(a), -ht + r + r * Math.sin(a)]);
    }
    for (let k = 0; k <= segs; k++) {
      const a = -Math.PI * 0.5 + (Math.PI * k) / segs;
      pts.push([hl + r * Math.cos(a), ht - r + r * Math.sin(a)]);
    }
    for (let k = 0; k <= segs; k++) {
      const a = Math.PI * 0.5 + (Math.PI * k) / segs;
      pts.push([-hl + r * Math.cos(a), ht - r + r * Math.sin(a)]);
    }
    return pts;
  }

  /**
   * Bắt chọn chi tiết CNC con (ABF_KhuDao, Rãnh bào, Chân chó, Lỗ Cam/Chốt) bên trong tấm đang nháy đúp mở!
   */
  pickSubFeatureAt(solidId, mx, my) {
    const s = this.model.solids.get(solidId);
    if (!s || !s.attributes) return null;
    const attrs = s.attributes;
    let best = null;
    let bestScore = Infinity;

    const holes = Array.isArray(attrs.cncHoles) ? attrs.cncHoles : [];
    for (let i = 0; i < holes.length; i++) {
      const h = holes[i];
      if (!h || !h.center) continue;
      const tagKey = h.tag || h.layer || (h.type === 'cam' ? 'ABF_CAM_D16' : (h.type === 'khudao' ? 'ABF_KhuDao' : 'ABF_CHOT_D5'));
      if (tagKey && this.model.tags && this.model.tags.has(tagKey) && !this.model.tags.get(tagKey)) continue;
      const sc = this.projectToScreen(h.center);
      if (!sc) continue;
      const edgePt = [h.center[0] + (Number(h.diaMm) || 5) * 0.5, h.center[1], h.center[2]];
      const se = this.projectToScreen(edgePt);
      const radPx = Math.max(14, se ? Math.hypot(se.x - sc.x, se.y - sc.y) + 8 : 16);
      const d = Math.hypot(sc.x - mx, sc.y - my);
      if (d <= radPx && d < bestScore) {
        bestScore = d;
        best = { solidId, kind: 'hole', index: i };
      }
    }

    const testRect3D = (rect, kind, index, wKey) => {
      if (!rect || !rect.center || !rect.uAxis || !rect.vAxis) return;
      const hl = (Number(rect.lenMm) || 40) * 0.5;
      const hw = (Number(rect[wKey]) || 17.5) * 0.5;
      const c = rect.center, u = rect.uAxis, v = rect.vAxis;
      const corners = [
        [c[0] - u[0] * hl - v[0] * hw, c[1] - u[1] * hl - v[1] * hw, c[2] - u[2] * hl - v[2] * hw],
        [c[0] + u[0] * hl - v[0] * hw, c[1] + u[1] * hl - v[1] * hw, c[2] + u[2] * hl - v[2] * hw],
        [c[0] + u[0] * hl + v[0] * hw, c[1] + u[1] * hl + v[1] * hw, c[2] + u[2] * hl + v[2] * hw],
        [c[0] - u[0] * hl + v[0] * hw, c[1] - u[1] * hl + v[1] * hw, c[2] - u[2] * hl + v[2] * hw],
      ].map((p) => this.projectToScreen(p));
      if (corners.some((p) => !p)) return;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of corners) {
        if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
      }
      if (mx < minX - 8 || mx > maxX + 8 || my < minY - 8 || my > maxY + 8) return;
      const sc = this.projectToScreen(c);
      const d = sc ? Math.hypot(sc.x - mx, sc.y - my) * 0.25 : 10;
      if (d < bestScore) {
        bestScore = d;
        best = { solidId, kind, index };
      }
    };

    const mortises = Array.isArray(attrs.cncMortises) ? attrs.cncMortises : [];
    for (let i = 0; i < mortises.length; i++) {
      testRect3D(mortises[i], 'mortise', i, 'thkMm');
    }
    const grooves = Array.isArray(attrs.cncGrooves) ? attrs.cncGrooves : [];
    for (let i = 0; i < grooves.length; i++) {
      const g = grooves[i];
      if (g?.layer && this.model.tags && this.model.tags.has(g.layer) && !this.model.tags.get(g.layer)) continue;
      testRect3D(g, 'groove', i, 'widthMm');
    }
    return best;
  }

  /**
   * Hiển thị trực quan 3D toàn bộ dữ liệu SanXuat CNC (Dán cạnh Hồng/Đỏ, Lỗ Cam/Chốt ABF, Khử dao ABF_KhuDao, Mộng Chân Chó 4 tai Ø5)
   */
  rebuildCncVisuals() {
    while (this.cncRoot.children.length > 0) {
      const ch = this.cncRoot.children[0];
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) ch.material.dispose();
      this.cncRoot.remove(ch);
    }

    const activeGrp = this.model.activeGroupId;
    const activeSid = this.model.activeSolidId;
    const selSub = this.model.selectedSubFeature;

    for (const solid of this.model.solids.values()) {
      if (!this.model.isSolidVisible(solid)) continue;
      if (activeSid && this.hideRestOfModel && solid.id !== activeSid) continue;
      if (!activeSid && activeGrp && this.hideRestOfModel && solid.groupId !== activeGrp) continue;
      const attrs = solid.attributes || {};

      // 2. Lỗ Cam D16 (Vàng), Chốt D5 (Xanh lá) & Khử dao ABF_KhuDao (Vòng tròn đen/xanh chuẩn ZSU)
      if (Array.isArray(attrs.cncHoles)) {
        for (let hi = 0; hi < attrs.cncHoles.length; hi++) {
          const h = attrs.cncHoles[hi];
          if (!h || !h.center || !h.normal) continue;
          const tagKey = h.tag || h.layer;
          if (tagKey && this.model.tags && this.model.tags.has(tagKey) && !this.model.tags.get(tagKey)) continue;

          const isSubSel = Boolean(selSub && selSub.solidId === solid.id && selSub.kind === 'hole' && selSub.index === hi);
          const r = Math.max(1.2, (Number(h.diaMm) || 16) * 0.5);
          const segs = 24;
          const pts = [];
          for (let i = 0; i <= segs; i++) {
            const a = (Math.PI * 2 * i) / segs;
            pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0));
          }
          const geo = new THREE.BufferGeometry().setFromPoints(pts);
          const isKhuDao = h.type === 'khudao';
          const isCam = h.type === 'cam';
          const isHingeCup = h.type === 'hinge_cup';
          const isHingePilot = h.type === 'hinge_pilot';
          const strokeHex = isSubSel
            ? 0x2563eb
            : (isHingeCup ? 0x9333ea : (isHingePilot ? 0xeab308 : (isKhuDao ? 0x0f172a : (isCam ? 0xf59e0b : 0x16a34a))));
          const mat = new THREE.LineBasicMaterial({ color: strokeHex });
          const loop = new THREE.Line(geo, mat);

          const n = new THREE.Vector3(...h.normal).normalize();
          const ref = Math.abs(n.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
          const u = new THREE.Vector3().crossVectors(ref, n).normalize();
          const v = new THREE.Vector3().crossVectors(n, u).normalize();
          const pos = new THREE.Vector3(...h.center).addScaledVector(n, 0.48);
          const m4 = new THREE.Matrix4().makeBasis(u, v, n);
          m4.setPosition(pos);
          loop.matrixAutoUpdate = false;
          loop.matrix.copy(m4);
          loop.updateMatrixWorld(true);
          this.cncRoot.add(loop);

          if (isKhuDao || isHingeCup || isSubSel) {
            const discGeo = new THREE.CircleGeometry(r, segs);
            const discMat = new THREE.MeshBasicMaterial({
              color: isSubSel ? 0x2563eb : (isHingeCup ? 0xa855f7 : 0x38bdf8),
              side: THREE.DoubleSide,
              transparent: true,
              opacity: isSubSel ? 0.58 : (isHingeCup ? 0.24 : 0.30),
              polygonOffset: true,
              polygonOffsetFactor: -2,
              polygonOffsetUnits: -2,
            });
            const disc = new THREE.Mesh(discGeo, discMat);
            disc.matrixAutoUpdate = false;
            disc.matrix.copy(m4);
            disc.updateMatrixWorld(true);
            this.cncRoot.add(disc);
          }
        }
      }

      // 3. Mộng âm Chân Chó (ABF_CHAN_CHO — chuẩn 4 góc tai bán nguyệt khử dao Ø5 y hệt Nesting!)
      if (Array.isArray(attrs.cncMortises)) {
        for (let mi = 0; mi < attrs.cncMortises.length; mi++) {
          const m = attrs.cncMortises[mi];
          if (!m || !m.center || !m.normal || !m.uAxis || !m.vAxis) continue;
          const tagKey = m.tag || m.layer || 'ABF_CHAN_CHO';
          if (this.model.tags && this.model.tags.has(tagKey) && !this.model.tags.get(tagKey)) continue;

          const isSubSel = Boolean(selSub && selSub.solidId === solid.id && selSub.kind === 'mortise' && selSub.index === mi);
          const dbPts = this._buildDogboneLocalPts2D(m.lenMm || 40.1, m.thkMm || 17.5, m.dogboneR || 2.5);
          const shape = new THREE.Shape();
          shape.moveTo(dbPts[0][0], dbPts[0][1]);
          for (let k = 1; k < dbPts.length; k++) shape.lineTo(dbPts[k][0], dbPts[k][1]);
          shape.closePath();

          const geo = new THREE.ShapeGeometry(shape);
          const mat = new THREE.MeshBasicMaterial({
            color: isSubSel ? 0x2563eb : 0x22c55e,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: isSubSel ? 0.85 : 0.78,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
          });
          const mesh = new THREE.Mesh(geo, mat);
          const u = new THREE.Vector3(...m.uAxis).normalize();
          const v = new THREE.Vector3(...m.vAxis).normalize();
          const n = new THREE.Vector3(...m.normal).normalize();
          const pos = new THREE.Vector3(...m.center).addScaledVector(n, 0.45);
          const m4 = new THREE.Matrix4().makeBasis(u, v, n);
          m4.setPosition(pos);
          mesh.matrixAutoUpdate = false;
          mesh.matrix.copy(m4);
          mesh.updateMatrixWorld(true);
          this.cncRoot.add(mesh);

          const lineVecs = dbPts.map(([lx, ly]) => new THREE.Vector3(lx, ly, 0.05));
          lineVecs.push(lineVecs[0].clone());
          const lineGeo = new THREE.BufferGeometry().setFromPoints(lineVecs);
          const lineLoop = new THREE.Line(
            lineGeo,
            new THREE.LineBasicMaterial({ color: isSubSel ? 0x1d4ed8 : 0x15803d })
          );
          lineLoop.matrixAutoUpdate = false;
          lineLoop.matrix.copy(m4);
          lineLoop.updateMatrixWorld(true);
          this.cncRoot.add(lineLoop);
        }
      }

      // 4. Rãnh CNC kiểu ZSU (Đóng mặt 2D + Tag lên bề mặt ván, tôn trọng ẩn/hiện Tag trong bảng Tags)
      if (Array.isArray(attrs.cncGrooves)) {
        for (let gi = 0; gi < attrs.cncGrooves.length; gi++) {
          const g = attrs.cncGrooves[gi];
          if (!g || !g.center || !g.normal || !g.uAxis || !g.vAxis) continue;
          if (g.layer && this.model.tags && this.model.tags.has(g.layer) && !this.model.tags.get(g.layer)) {
            continue;
          }
          const isSubSel = Boolean(selSub && selSub.solidId === solid.id && selSub.kind === 'groove' && selSub.index === gi);
          const u = new THREE.Vector3(...g.uAxis).normalize();
          const v = new THREE.Vector3(...g.vAxis).normalize();
          const n = new THREE.Vector3(...g.normal).normalize();
          const wLen = Math.max(4, Number(g.lenMm) || 100);
          const wWid = Math.max(1.5, Number(g.widthMm) || 18);
          const surfPos = new THREE.Vector3(...g.center).addScaledVector(n, 0.35);
          const m4 = new THREE.Matrix4().makeBasis(u, v, n);
          m4.setPosition(surfPos);

          // 1. Đường Zigzag liền mạch (ABF_XE_RANH: isPolyline + points3D)
          if (g.isPolyline && Array.isArray(g.points3D) && g.points3D.length >= 2) {
            const pts = g.points3D.map((p) => new THREE.Vector3(
              p[0] + n.x * 0.42,
              p[1] + n.y * 0.42,
              p[2] + n.z * 0.42
            ));
            const zigGeo = new THREE.BufferGeometry().setFromPoints(pts);
            const zigLine = new THREE.Line(
              zigGeo,
              new THREE.LineBasicMaterial({ color: isSubSel ? 0x2563eb : 0x111827 })
            );
            this.cncRoot.add(zigLine);
            continue;
          }

          // 2. Đường tâm đơn (VD: 2 đường bảo vệ ABF_BVE trên/dưới cách mép 2mm)
          if (g.isCenterline) {
            const hw = wLen * 0.5;
            const isBve = String(g.layer || '').toUpperCase() === 'ABF_BVE';
            const lineGeo = new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(-hw, 0, 0.10),
              new THREE.Vector3(hw, 0, 0.10),
            ]);
            const cutLine = new THREE.Line(
              lineGeo,
              new THREE.LineBasicMaterial({ color: isSubSel ? 0x2563eb : (isBve ? 0x0284c7 : 0x111827) })
            );
            cutLine.matrixAutoUpdate = false;
            cutLine.matrix.copy(m4);
            cutLine.updateMatrixWorld(true);
            this.cncRoot.add(cutLine);
            continue;
          }

          const planeGeo = new THREE.PlaneGeometry(wLen, wWid);
          const planeMat = new THREE.MeshBasicMaterial({
            color: isSubSel ? 0x2563eb : (g.ledSim ? 0xfde047 : 0x64748b),
            side: THREE.DoubleSide,
            transparent: true,
            opacity: isSubSel ? 0.55 : (g.ledSim ? 0.88 : 0.22),
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
          });
          const planeMesh = new THREE.Mesh(planeGeo, planeMat);
          planeMesh.matrixAutoUpdate = false;
          planeMesh.matrix.copy(m4);
          planeMesh.updateMatrixWorld(true);
          this.cncRoot.add(planeMesh);

          // Viền nét đen mảnh sắc nét quanh rãnh 2D (giống hệt SketchUp ABF Tag)
          const hw = wLen * 0.5;
          const hh = wWid * 0.5;
          const borderPts = [
            new THREE.Vector3(-hw, -hh, 0.05),
            new THREE.Vector3(hw, -hh, 0.05),
            new THREE.Vector3(hw, hh, 0.05),
            new THREE.Vector3(-hw, hh, 0.05),
            new THREE.Vector3(-hw, -hh, 0.05),
          ];
          const borderGeo = new THREE.BufferGeometry().setFromPoints(borderPts);
          const borderLine = new THREE.Line(borderGeo, new THREE.LineBasicMaterial({ color: 0x111827 }));
          borderLine.matrixAutoUpdate = false;
          borderLine.matrix.copy(m4);
          borderLine.updateMatrixWorld(true);
          this.cncRoot.add(borderLine);
        }
      }

      // Hướng mở cánh (Layer ABF_MO_CANH — nét đứt vừa mắt 2.6mm trên mặt ngoài cánh, không gia công CNC)
      const swing = attrs.doorSwing;
      if (swing && swing.apex && swing.corner1 && swing.corner2 && swing.normal) {
        const swLayer = swing.layer || 'ABF_MO_CANH';
        const swVisible = !this.model.tags || !this.model.tags.has(swLayer) || this.model.tags.get(swLayer) !== false;
        if (swVisible) {
          const n = new THREE.Vector3(...swing.normal).normalize();
          const apexV = new THREE.Vector3(...swing.apex).addScaledVector(n, 0.55);
          const c1V = new THREE.Vector3(...swing.corner1).addScaledVector(n, 0.55);
          const c2V = new THREE.Vector3(...swing.corner2).addScaledVector(n, 0.55);
          const dashPos = [];
          const dashLen = 22;
          const gapLen = 14;
          const halfW = 1.3; // Độ rộng 2.6mm: rõ nét, không quá mảnh (1px) cũng không quá dày

          const pushDashedRibbon = (pStart, pEnd) => {
            const dir = new THREE.Vector3().subVectors(pEnd, pStart);
            const totalLen = dir.length();
            if (totalLen < 5) return;
            dir.divideScalar(totalLen);
            const side = new THREE.Vector3().crossVectors(n, dir).normalize().multiplyScalar(halfW);
            let dist = 4;
            while (dist < totalLen - 3) {
              const dEnd = Math.min(totalLen - 3, dist + dashLen);
              const a = new THREE.Vector3().copy(pStart).addScaledVector(dir, dist);
              const b = new THREE.Vector3().copy(pStart).addScaledVector(dir, dEnd);
              const v0 = new THREE.Vector3().copy(a).sub(side);
              const v1 = new THREE.Vector3().copy(b).sub(side);
              const v2 = new THREE.Vector3().copy(b).add(side);
              const v3p = new THREE.Vector3().copy(a).add(side);
              dashPos.push(
                v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z,
                v0.x, v0.y, v0.z, v2.x, v2.y, v2.z, v3p.x, v3p.y, v3p.z
              );
              dist += dashLen + gapLen;
            }
          };

          pushDashedRibbon(apexV, c1V);
          pushDashedRibbon(apexV, c2V);

          if (dashPos.length > 0) {
            const dashGeo = new THREE.BufferGeometry();
            dashGeo.setAttribute('position', new THREE.Float32BufferAttribute(dashPos, 3));
            const dashMat = new THREE.MeshBasicMaterial({
              color: 0x16a34a,
              side: THREE.DoubleSide,
              polygonOffset: true,
              polygonOffsetFactor: -2,
              polygonOffsetUnits: -2,
            });
            this.cncRoot.add(new THREE.Mesh(dashGeo, dashMat));
          }
        }
      }
    }
  }

  /**
   * Vẽ Tem nhãn 3D sắc nét dán trực tiếp trên bề mặt từng tấm ván (CanvasTexture PlaneGeometry +0.6mm chống Z-fighting)
   */
  rebuildLabels() {
    while (this.labelsRoot.children.length > 0) {
      const ch = this.labelsRoot.children[0];
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) {
        if (ch.material.map) ch.material.map.dispose();
        ch.material.dispose();
      }
      this.labelsRoot.remove(ch);
    }

    const activeGrp = this.model.activeGroupId;
    for (const solid of this.model.solids.values()) {
      if (!this.model.isSolidVisible(solid)) continue;
      if (activeGrp && this.hideRestOfModel && solid.groupId !== activeGrp) continue;
      if (!solid.label || !solid.label.enabled) continue;

      const lbl = solid.label;
      const rot90 = Number(solid.attributes?.grainRotation || 0) === 90;
      const rawSpanU = Math.max(20, Number(lbl.spanU) || 180);
      const rawSpanV = Math.max(15, Number(lbl.spanV) || 90);
      const spanU = rot90 ? rawSpanV : rawSpanU;
      const spanV = rot90 ? rawSpanU : rawSpanV;

      // Tỉ lệ khung tem ABF tối giản (768 × 220 ≈ 3.49 : 1), khớp chuẩn canvas không bóp chữ
      const aspect = 768 / 220;
      let wMm = Math.min(200, spanU * 0.78);
      let hMm = wMm / aspect;
      if (hMm > spanV * 0.78) {
        hMm = Math.min(64, spanV * 0.78);
        wMm = hMm * aspect;
      }
      wMm = Math.max(54, wMm);
      hMm = wMm / aspect;

      const tex = this._createLabelTexture(solid, lbl);
      const planeGeo = new THREE.PlaneGeometry(wMm, hMm);
      const planeMat = new THREE.MeshBasicMaterial({
        map: tex,
        side: THREE.DoubleSide,
        transparent: true,
        alphaTest: 0.04,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });

      const mesh = new THREE.Mesh(planeGeo, planeMat);
      const rawU = new THREE.Vector3(...lbl.axisU).normalize();
      const rawV = new THREE.Vector3(...lbl.axisV).normalize();
      const n = new THREE.Vector3(...lbl.faceNormal).normalize();
      const u = rot90 ? rawV.clone() : rawU;
      const v = rot90 ? rawU.clone().negate() : rawV;
      const pos = new THREE.Vector3(...lbl.facePoint).addScaledVector(n, 0.8);

      const m4 = new THREE.Matrix4().makeBasis(u, v, n);
      m4.setPosition(pos);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(m4);
      mesh.updateMatrixWorld(true);
      this.labelsRoot.add(mesh);
    }

    const labelTagHidden = this.model.tags && this.model.tags.has('ABF_LABEL') && !this.model.tags.get('ABF_LABEL');
    this.labelsRoot.visible = this.showLabels && !labelTagHidden;
  }

  _createLabelTexture(solid, _lbl) {
    const c = document.createElement('canvas');
    c.width = 768;
    c.height = 220;
    const ctx = c.getContext('2d');
    const fontFamily = getSavedAppFontFamily();

    // Nền trong suốt hoàn toàn — kiểu tem nhãn ABF tối giản nét đen sắc nét, cân đối tuyệt đối
    ctx.clearRect(0, 0, c.width, c.height);

    const cy = 110;
    const diaCx = 76;
    const diaR = 52;
    const lineStartX = diaCx + diaR;
    const arrowBaseX = 674;
    const arrowTipX = 724;
    const arrowHalfH = 34;

    ctx.strokeStyle = '#111827';
    ctx.fillStyle = '#111827';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'round';

    // 1. Hình thoi bên trái chứa số thứ tự tấm (◇ 27)
    ctx.beginPath();
    ctx.moveTo(diaCx, cy - diaR);
    ctx.lineTo(diaCx + diaR, cy);
    ctx.lineTo(diaCx, cy + diaR);
    ctx.lineTo(diaCx - diaR, cy);
    ctx.closePath();
    ctx.stroke();

    const idTxt = `${solid.panelId != null ? solid.panelId : '?'}`;
    const idPx = idTxt.length >= 3 ? 34 : 44;
    ctx.font = `700 ${idPx}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(idTxt, diaCx, cy + 2, diaR * 1.45);

    // 2. Đường trục ngang chỉ chiều vân gỗ
    ctx.beginPath();
    ctx.moveTo(lineStartX, cy);
    ctx.lineTo(arrowBaseX, cy);
    ctx.stroke();

    // 3. Đầu mũi tên tam giác rỗng bên phải (▷)
    ctx.beginPath();
    ctx.moveTo(arrowBaseX, cy - arrowHalfH);
    ctx.lineTo(arrowTipX, cy);
    ctx.lineTo(arrowBaseX, cy + arrowHalfH);
    ctx.closePath();
    ctx.stroke();

    // Hàm tự động căn vừa chữ trong khoảng trống giữa hình thoi và đầu mũi tên (tuyệt đối không đè!)
    const drawFittedText = (rawText, y, baseline, maxPx, minPx, weight) => {
      const text = String(rawText || '').trim();
      if (!text) return;
      const safeW = (arrowBaseX - lineStartX) - 44;
      const midX = (lineStartX + arrowBaseX) * 0.5;
      let px = maxPx;
      ctx.font = `${weight} ${px}px ${fontFamily}`;
      while (px > minPx && ctx.measureText(text).width > safeW) {
        px -= 2;
        ctx.font = `${weight} ${px}px ${fontFamily}`;
      }
      let finalStr = text;
      if (ctx.measureText(finalStr).width > safeW) {
        while (finalStr.length > 3 && ctx.measureText(`${finalStr}…`).width > safeW) {
          finalStr = finalStr.slice(0, -1);
        }
        finalStr = `${finalStr}…`;
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = baseline;
      ctx.fillText(finalStr, midX, y, safeW);
    };

    // 4. Tên tấm thoáng phía trên đường trục
    drawFittedText(solid.name || 'Tam_Van', cy - 18, 'bottom', 40, 22, 600);

    // 5. Tên nhóm / Vật liệu thoáng phía dưới đường trục (bỏ chữ Untagged)
    let subStr = (solid.tag && solid.tag !== 'Untagged') ? solid.tag : '';
    if (solid.groupId && this.model && this.model.groups && this.model.groups.has(solid.groupId)) {
      const grp = this.model.groups.get(solid.groupId);
      if (grp && grp.name) subStr = grp.name;
    }
    if (!subStr && solid.getMaterialInfo) {
      const mi = solid.getMaterialInfo();
      if (mi && mi.name) subStr = mi.name;
    }
    if (subStr) {
      drawFittedText(subStr, cy + 20, 'top', 28, 18, 500);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  setRoleTints(entries = []) {
    this.roleTintMap.clear();
    if (entries instanceof Map) {
      for (const [k, v] of entries.entries()) this.roleTintMap.set(k, v);
    } else if (Array.isArray(entries)) {
      for (const item of entries) {
        if (item && item.id) this.roleTintMap.set(item.id, item);
      }
    }
    this.updateSelectionStyles();
    this.render();
  }

  clearRoleTints() {
    if (this.roleTintMap.size === 0) return;
    this.roleTintMap.clear();
    this.updateSelectionStyles();
    this.render();
  }

  updateSelectionStyles() {
    const activeGrp = this.model.activeGroupId;
    const activeSid = this.model.activeSolidId;
    for (const [id, entry] of this.solidGroups.entries()) {
      const isSel = activeSid ? false : this.model.selection.has(id);
      const isHov = this.hoveredId === id;
      const isDimmed = activeSid
        ? id !== activeSid
        : (activeGrp && entry.solid.groupId !== activeGrp);
      const roleTint = this.roleTintMap.get(id) || null;

      const mats = Array.isArray(entry.mesh.material) ? entry.mesh.material : [entry.mesh.material];
      const baseOp = entry.baseOpacity != null ? entry.baseOpacity : 1.0;
      const isGlass = baseOp < 0.99;

      for (let mIdx = 0; mIdx < mats.length; mIdx++) {
        const mat = mats[mIdx];
        mat.transparent = this.xray || isGlass || isDimmed;
        mat.opacity = isDimmed
          ? Math.min(baseOp, 0.22)
          : (this.xray ? Math.min(baseOp, isSel ? 0.45 : 0.28) : baseOp);
        mat.depthWrite = !(this.xray || isGlass || isDimmed);

        if (mIdx === 0) {
          const isHL = this.highlightIds.has(id);
          if (roleTint && roleTint.fillHex != null) {
            mat.color.setHex(roleTint.fillHex);
          } else if (isHL) {
            // Tô đặc rõ nét cả tấm (xanh ngọc sáng) để nhìn nổi bật tức thì mà vẫn đọc rõ ID & Tên tấm màu đen trên bề mặt!
            mat.color.setHex(entry.baseHex).lerp(new THREE.Color(0x38bdf8), 0.62);
          } else if (isSel) {
            mat.color.setHex(entry.baseHex).lerp(new THREE.Color(0x60a5fa), 0.26);
          } else if (isHov) {
            mat.color.setHex(entry.baseHex).lerp(new THREE.Color(0x93c5fd), 0.12);
          } else {
            mat.color.setHex(entry.baseHex);
          }
        }
        mat.needsUpdate = true;
      }
      if (roleTint && roleTint.edgeHex != null) {
        entry.edges.material.color.setHex(roleTint.edgeHex);
      } else if (this.highlightIds.has(id)) {
        entry.edges.material.color.setHex(0x0369a1);
      } else if (isSel) {
        entry.edges.material.color.setHex(0x1d4ed8);
      } else if (isHov) {
        entry.edges.material.color.setHex(0x0284c7);
      } else {
        entry.edges.material.color.setHex(isDimmed ? 0x94a3b8 : 0x1e293b);
      }
    }
  }

  rebuildGuides() {
    while (this.guidesRoot.children.length > 0) {
      const ch = this.guidesRoot.children[0];
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) ch.material.dispose();
      this.guidesRoot.remove(ch);
    }

    for (const guide of this.model.guides.values()) {
      const isSel = this.model.selectedGuides.has(guide.id);
      const colorHex = isSel ? 0x2563eb : 0x1e293b; // Nét đứt đen mảnh chuẩn SketchUp (xanh dương khi đang chọn)
      const seg = guide.getSegmentEndpoints();

      if (seg) {
        const geo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(...seg[0]),
          new THREE.Vector3(...seg[1]),
        ]);
        const mat = new THREE.LineDashedMaterial({
          color: colorHex,
          dashSize: 16,
          gapSize: 14,
          transparent: true,
          opacity: isSel ? 1.0 : 0.85,
        });
        const line = new THREE.Line(geo, mat);
        line.computeLineDistances();
        this.guidesRoot.add(line);
      }

      // Chỉ vẽ dấu chấm thập nhỏ tại Guide Point (không vẽ dấu cộng to trên đường gióng vô tận giống SketchUp)
      if (guide.type === 'point' && guide.p2) {
        const pt = guide.p2;
        const r = 10;
        const crossPts = [
          pt[0] - r, pt[1], pt[2], pt[0] + r, pt[1], pt[2],
          pt[0], pt[1] - r, pt[2], pt[0], pt[1] + r, pt[2],
          pt[0], pt[1], pt[2] - r, pt[0], pt[1], pt[2] + r,
        ];
        const cGeo = new THREE.BufferGeometry();
        cGeo.setAttribute('position', new THREE.Float32BufferAttribute(crossPts, 3));
        const cLines = new THREE.LineSegments(cGeo, new THREE.LineBasicMaterial({ color: colorHex }));
        this.guidesRoot.add(cLines);
      }
    }

    this.guidesRoot.visible = this.showGuides;
    this.render();
  }

  /**
   * Kiểm tra chuột (mx, my) có đang chỉ trúng đường gióng / điểm gióng nào không (để Chọn hoặc Tẩy xóa!)
   */
  pickGuideAt(mx, my, tolerancePx = 10) {
    let bestId = null;
    let bestDist = tolerancePx;

    for (const guide of this.model.guides.values()) {
      // Kiểm tra điểm gióng
      if (guide.type === 'point' && guide.p2) {
        const sp = this.projectToScreen(guide.p2);
        if (sp) {
          const d = Math.hypot(sp.x - mx, sp.y - my);
          if (d < bestDist) {
            bestDist = d;
            bestId = guide.id;
          }
        }
      }

      // Kiểm tra đoạn đường gióng (chiếu đoạn 3D đã cắt gần camera để tránh lỗi phối cảnh sau camera)
      const seg = guide.getSegmentEndpoints();
      if (!seg) continue;
      const clipped = this._projectSegmentClipped(seg[0], seg[1]);
      if (!clipped) continue;
      const [sa, sb] = clipped;
      const dx = sb.x - sa.x;
      const dy = sb.y - sa.y;
      const len2 = dx * dx + dy * dy;
      if (len2 < 1) continue;
      const t = Math.max(0, Math.min(1, ((mx - sa.x) * dx + (my - sa.y) * dy) / len2));
      const px = sa.x + t * dx;
      const py = sa.y + t * dy;
      const d = Math.hypot(px - mx, py - my);
      if (d < bestDist) {
        bestDist = d;
        bestId = guide.id;
      }
    }
    return bestId;
  }

  // Chiếu đoạn thẳng 3D dài (như đường gióng vô tận) an toàn không bị lộn ngược khi 1 đầu nằm sau camera
  _projectSegmentClipped(aArr, bArr) {
    const cam = this.camera;
    const inv = cam.matrixWorldInverse;
    const va = new THREE.Vector3(...aArr).applyMatrix4(inv);
    const vb = new THREE.Vector3(...bArr).applyMatrix4(inv);
    const nearZ = -Math.max(5, cam.near + 1);

    if (this.projection === 'perspective') {
      if (va.z > nearZ && vb.z > nearZ) return null;
      if (va.z > nearZ) {
        const t = (nearZ - va.z) / (vb.z - va.z);
        va.lerp(vb, t);
      } else if (vb.z > nearZ) {
        const t = (nearZ - vb.z) / (va.z - vb.z);
        vb.lerp(va, t);
      }
    }

    const { width, height } = this.getViewportSize();
    va.applyMatrix4(cam.projectionMatrix);
    vb.applyMatrix4(cam.projectionMatrix);
    return [
      { x: (va.x * 0.5 + 0.5) * width, y: (0.5 - va.y * 0.5) * height, ndcZ: va.z },
      { x: (vb.x * 0.5 + 0.5) * width, y: (0.5 - vb.y * 0.5) * height, ndcZ: vb.z },
    ];
  }

  // --- Tiện ích tọa độ & Raycasting cho Tool & Inference (dùng kích thước cache & vector tái sử dụng giảm GC) ---
  getViewportSize() {
    if (this._vw > 1 && this._vh > 1) {
      return { width: this._vw, height: this._vh };
    }
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this._vw = width;
    this._vh = height;
    return { width, height };
  }

  getLocalCoords(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  getRayFromPixel(mx, my) {
    const { width, height } = this.getViewportSize();
    this._tmpVec2.set((mx / width) * 2 - 1, -(my / height) * 2 + 1);
    this.raycaster.setFromCamera(this._tmpVec2, this.camera);
    return this.raycaster.ray.clone();
  }

  pickEdgeSegmentAt(solidId, sx, sy, pxTol = 9) {
    const entry = this.solidGroups.get(solidId);
    const edges = entry && entry.edges;
    const posAttr = edges && edges.geometry && edges.geometry.attributes && edges.geometry.attributes.position;
    if (!posAttr || posAttr.count < 2) return null;

    edges.updateWorldMatrix(true, false);
    const m = edges.matrixWorld;
    const segs = [];
    let bestIdx = -1;
    let bestDist = pxTol;
    let bestZ = Infinity;

    for (let i = 0; i + 1 < posAttr.count; i += 2) {
      const a = new THREE.Vector3().fromBufferAttribute(posAttr, i).applyMatrix4(m);
      const b = new THREE.Vector3().fromBufferAttribute(posAttr, i + 1).applyMatrix4(m);
      const len = a.distanceTo(b);
      if (len < 1e-4) continue;
      const idx = segs.length;
      segs.push({ a, b, len });

      const sa = this.projectToScreen(a);
      const sb = this.projectToScreen(b);
      if (!sa || !sb) continue;

      const vx = sb.x - sa.x;
      const vy = sb.y - sa.y;
      const lenSq = vx * vx + vy * vy;
      let t = lenSq > 1e-6 ? ((sx - sa.x) * vx + (sy - sa.y) * vy) / lenSq : 0;
      t = Math.max(0, Math.min(1, t));
      const px = sa.x + vx * t;
      const py = sa.y + vy * t;
      const d = Math.hypot(sx - px, sy - py);
      const midZ = sa.ndcZ * (1 - t) + sb.ndcZ * t;
      if (d <= pxTol && (d < bestDist - 2.0 || (Math.abs(d - bestDist) <= 2.0 && midZ < bestZ))) {
        bestDist = d;
        bestZ = midZ;
        bestIdx = idx;
      }
    }
    if (bestIdx < 0) return null;

    // Nối liền cả cung cong (Curve) nếu các đoạn liên tiếp mượt (góc < 12° & tỉ lệ chiều dài <= 1.8) — dừng đúng tại 2 vạch đứng ranh giới!
    const cosSmooth = Math.cos((12 * Math.PI) / 180);
    const used = new Set([bestIdx]);
    const chain = [segs[bestIdx].a.clone(), segs[bestIdx].b.clone()];
    let totalLen = segs[bestIdx].len;

    const findSmoothNeighbor = (tipPt, prevPt) => {
      const dir = new THREE.Vector3().subVectors(tipPt, prevPt);
      const curLen = dir.length();
      if (curLen < 1e-4) return null;
      dir.divideScalar(curLen);

      for (let j = 0; j < segs.length; j++) {
        if (used.has(j)) continue;
        const s = segs[j];
        let nextPt = null;
        if (s.a.distanceToSquared(tipPt) < 0.04) nextPt = s.b;
        else if (s.b.distanceToSquared(tipPt) < 0.04) nextPt = s.a;
        if (!nextPt) continue;

        const nextDir = new THREE.Vector3().subVectors(nextPt, tipPt);
        const nextLen = nextDir.length();
        if (nextLen < 1e-4) continue;
        nextDir.divideScalar(nextLen);

        const cosA = dir.dot(nextDir);
        const ratio = Math.max(curLen, nextLen) / Math.min(curLen, nextLen);
        if (cosA > cosSmooth && ratio <= 1.8) {
          return { idx: j, nextPt: nextPt.clone(), len: nextLen };
        }
      }
      return null;
    };

    // Lần xuôi theo chiều b -> ...
    while (true) {
      const hitN = findSmoothNeighbor(chain[chain.length - 1], chain[chain.length - 2]);
      if (!hitN) break;
      used.add(hitN.idx);
      chain.push(hitN.nextPt);
      totalLen += hitN.len;
    }
    // Lần ngược theo chiều a -> ...
    while (true) {
      const hitP = findSmoothNeighbor(chain[0], chain[1]);
      if (!hitP) break;
      used.add(hitP.idx);
      chain.unshift(hitP.nextPt);
      totalLen += hitP.len;
    }

    const points = chain.map((p) => [p.x, p.y, p.z]);
    const segments = points.length - 1;
    return {
      solidId,
      p0: points[0],
      p1: points[points.length - 1],
      points,
      segments,
      isCurve: segments > 1,
      lengthMm: Number(totalLen.toFixed(2)),
    };
  }

  projectToScreen(ptArrOrVec) {
    const width = this._vw || Math.max(1, this.container.clientWidth);
    const height = this._vh || Math.max(1, this.container.clientHeight);
    const v = this._tmpVec3;
    if (Array.isArray(ptArrOrVec)) {
      v.set(ptArrOrVec[0], ptArrOrVec[1], ptArrOrVec[2]);
    } else {
      v.copy(ptArrOrVec);
    }
    v.project(this.camera);
    if (v.z < -1.01 || v.z > 1.01) return null;
    return {
      x: (v.x * 0.5 + 0.5) * width,
      y: (0.5 - v.y * 0.5) * height,
      ndcZ: v.z,
    };
  }

  raycastSolids(mx, my) {
    const { width, height } = this.getViewportSize();
    this._tmpVec2.set((mx / width) * 2 - 1, -(my / height) * 2 + 1);
    this.raycaster.setFromCamera(this._tmpVec2, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickableMeshes, false);
    if (hits.length === 0) return null;

    // Ưu tiên Mặt 2D nằm sát ngay trên bề mặt khối 3D (chênh khoảng cách < 4mm) để Push/Pull & Select chọn cực dễ!
    let h = hits[0];
    for (let i = 1; i < hits.length; i++) {
      if (hits[i].distance - hits[0].distance > 4.0) break;
      const cand = this.model.solids.get(hits[i].object.userData.solidId);
      if (cand && cand.isFace2D()) {
        h = hits[i];
        break;
      }
    }

    const normal = h.face ? this._tmpVec3.copy(h.face.normal).transformDirection(h.object.matrixWorld).normalize() : this._tmpVec3.set(0, 0, 1);
    return {
      solidId: h.object.userData.solidId,
      point: [h.point.x, h.point.y, h.point.z],
      normal: [normal.x, normal.y, normal.z],
      distance: h.distance,
    };
  }

  raycastPlane(mx, my, planeNormalArr = [0, 0, 1], planePointArr = [0, 0, 0]) {
    const ray = this.getRayFromPixel(mx, my);
    const n = this._tmpVec3.set(planeNormalArr[0], planeNormalArr[1], planeNormalArr[2]).normalize();
    const p = this._tmpVec3B.set(planePointArr[0], planePointArr[1], planePointArr[2]);
    this._tmpPlane.setFromNormalAndCoplanarPoint(n, p);
    const hit = this._tmpVec3C;
    if (ray.intersectPlane(this._tmpPlane, hit)) {
      return [hit.x, hit.y, hit.z];
    }
    return null;
  }

  /**
   * Chụp nhanh ảnh Phối cảnh Iso nền trắng sắc nét cho cụm tủ / Group được chỉ định (phục vụ Xuất Bản Vẽ PDF - WEB VIEW).
   * Tự cô lập đúng nhóm tấm mục tiêu, ẩn lưới/trục/nesting/tem, chụp JPEG 960x720 rồi khôi phục nguyên trạng 100%.
   */
  captureIsolatedIso(solidsList, frontRotDeg = 0, outW = 960, outH = 720) {
    const targets = Array.isArray(solidsList) && solidsList.length > 0
      ? solidsList
      : this.model.getVisibleSolids();
    if (targets.length === 0) return '';

    const targetIdSet = new Set(targets.map((s) => s.id));
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const s of targets) {
      const b = s.bounds || (typeof s.computeWorldBounds === 'function' ? s.computeWorldBounds() : null);
      if (!b || !b.min || !b.max) continue;
      minX = Math.min(minX, b.min[0]); minY = Math.min(minY, b.min[1]); minZ = Math.min(minZ, b.min[2]);
      maxX = Math.max(maxX, b.max[0]); maxY = Math.max(maxY, b.max[1]); maxZ = Math.max(maxZ, b.max[2]);
    }
    if (!Number.isFinite(minX)) return '';

    // Lưu trạng thái cũ để khôi phục tuyệt đối không ảnh hưởng viewport chính
    const savedClearColor = new THREE.Color();
    this.renderer.getClearColor(savedClearColor);
    const savedClearAlpha = this.renderer.getClearAlpha();
    const savedSize = new THREE.Vector2();
    this.renderer.getSize(savedSize);
    const savedDpr = this.renderer.getPixelRatio();

    const savedVis = {
      helpers: this.helpersGroup.visible,
      cnc: this.cncRoot.visible,
      labels: this.labelsRoot.visible,
      guides: this.guidesRoot.visible,
    };
    const extraGroupsVis = [];
    for (const child of this.scene.children) {
      if (
        child !== this.solidsRoot &&
        child !== this.helpersGroup &&
        child !== this.cncRoot &&
        child !== this.labelsRoot &&
        child !== this.guidesRoot &&
        !child.isLight
      ) {
        extraGroupsVis.push([child, child.visible]);
        child.visible = false;
      }
    }
    const solidVis = [];
    for (const [id, entry] of this.solidGroups.entries()) {
      solidVis.push([entry.root, entry.root.visible]);
      entry.root.visible = targetIdSet.has(id);
    }

    this.helpersGroup.visible = false;
    this.cncRoot.visible = false;
    this.labelsRoot.visible = false;
    this.guidesRoot.visible = false;

    let dataUrl = '';
    try {
      const cx = (minX + maxX) * 0.5;
      const cy = (minY + maxY) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const dx = Math.max(50, maxX - minX);
      const dy = Math.max(50, maxY - minY);
      const dz = Math.max(50, maxZ - minZ);
      const radius = Math.hypot(dx, dy, dz) * 0.5;

      // Góc nhìn Iso 3/4 nhìn thẳng vào mặt tiền tủ theo frontRotDeg
      const rotRad = THREE.MathUtils.degToRad(Number(frontRotDeg) || 0);
      const az = -0.58 + rotRad;
      const pol = 1.15;
      const fov = 32;
      const aspect = outW / outH;
      const fovRad = THREE.MathUtils.degToRad(fov);
      const dist = (radius / Math.sin(fovRad * 0.5)) * 1.18;

      const isoCam = new THREE.PerspectiveCamera(fov, aspect, Math.max(5, dist * 0.01), dist * 20);
      isoCam.up.set(0, 0, 1);
      isoCam.position.set(
        cx + dist * Math.sin(pol) * Math.sin(az),
        cy - dist * Math.sin(pol) * Math.cos(az),
        cz + dist * Math.cos(pol)
      );
      isoCam.lookAt(cx, cy, cz);
      isoCam.updateProjectionMatrix();
      isoCam.updateMatrixWorld();

      this.renderer.setPixelRatio(1);
      this.renderer.setSize(outW, outH, false);
      this.renderer.setClearColor(0xffffff, 1);
      this.renderer.render(this.scene, isoCam);
      dataUrl = this.renderer.domElement.toDataURL('image/jpeg', 0.90);
    } catch (_err) {
      dataUrl = '';
    } finally {
      // Khôi phục toàn bộ hiển thị và viewport
      for (const [obj, vis] of solidVis) obj.visible = vis;
      for (const [obj, vis] of extraGroupsVis) obj.visible = vis;
      this.helpersGroup.visible = savedVis.helpers;
      this.cncRoot.visible = savedVis.cnc;
      this.labelsRoot.visible = savedVis.labels;
      this.guidesRoot.visible = savedVis.guides;
      this.renderer.setPixelRatio(savedDpr);
      this.renderer.setSize(savedSize.x, savedSize.y, false);
      this.renderer.setClearColor(savedClearColor, savedClearAlpha);
      this.render();
    }
    return dataUrl;
  }

  resize() {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this._vw = width;
    this._vh = height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setSize(width, height, false);
    this.overlay.width = Math.floor(width * dpr);
    this.overlay.height = Math.floor(height * dpr);
    this.ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._syncCamera();
    this.render();
  }

  render() {
    if (this.skyDome && this.skyDome.visible) {
      this.skyDome.position.copy(this.camera.position);
    }
    this.renderer.render(this.scene, this.camera);
    const width = this._vw || Math.max(1, this.container.clientWidth);
    const height = this._vh || Math.max(1, this.container.clientHeight);
    this.ctx2d.clearRect(0, 0, width, height);
    if (typeof this.onDrawOverlay === 'function') {
      this.onDrawOverlay(this.ctx2d, width, height);
    }
    const selEdge = this.model && this.model.selectedEdge;
    if (selEdge && selEdge.solidId === this.model.activeSolidId) {
      const pts = Array.isArray(selEdge.points) && selEdge.points.length >= 2
        ? selEdge.points
        : (selEdge.p0 && selEdge.p1 ? [selEdge.p0, selEdge.p1] : null);
      if (pts) {
        this.ctx2d.save();
        this.ctx2d.beginPath();
        let started = false;
        for (let i = 0; i < pts.length; i++) {
          const sp = this.projectToScreen(pts[i]);
          if (!sp) {
            started = false;
            continue;
          }
          if (!started) {
            this.ctx2d.moveTo(sp.x, sp.y);
            started = true;
          } else {
            this.ctx2d.lineTo(sp.x, sp.y);
          }
        }
        this.ctx2d.strokeStyle = '#2563eb';
        this.ctx2d.lineWidth = 3.5;
        this.ctx2d.lineCap = 'round';
        this.ctx2d.lineJoin = 'round';
        this.ctx2d.stroke();
        this.ctx2d.restore();
      }
    }
  }
}
