// StudioPreview3D.js — Khung Preview 3D WebGL (Three.js, hệ Z-up mm) cho bảng SanXuat Studio
// Hỗ trợ xoay Orbit, Zoom, Pan, ẩn/hiện Cánh, bật/tắt X-Ray, Fit góc nhìn, và dựng cả Solid extruded lẫn Mesh WASM (từ Thư viện đã lưu).

import * as THREE from '../../vendor/three.module.min.js';

const PREVIEW_KIND_COLORS = {
  carcass: '#ece0cc',
  door: '#f8f8f6',
  back: '#d6cec2',
  plinth: '#c6baa8',
  drawer: '#e2dacd',
};

function getSolidPreviewColor(solid) {
  if (solid?.customMaterial) {
    if (solid.customMaterial.hex != null) return solid.customMaterial.hex;
    if (solid.customMaterial.color != null) return solid.customMaterial.color;
  }
  const key = solid?.materialKey || solid?.kind || 'carcass';
  return PREVIEW_KIND_COLORS[key] || '#ece0cc';
}

function isDoorLikeSolid(solid) {
  if (!solid) return false;
  if (solid.kind === 'door' || solid.materialKey === 'door') return true;
  const nm = String(solid.name || '').toLowerCase();
  return nm.includes('canh') || nm.includes('mat_nk') || nm.includes('phao');
}

function buildThreeGeometryFromSolid(solid) {
  if (!solid) return null;

  // Trường hợp 1: Khối Mesh WASM (tấm đã khấu, cắt Boolean, mộng chân chó...)
  if (solid.geomType === 'mesh' && solid.meshData && Array.isArray(solid.meshData.positions) && Array.isArray(solid.meshData.indices)) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(solid.meshData.positions, 3));
    geom.setIndex(solid.meshData.indices);
    geom.computeVertexNormals();
    return geom;
  }

  // Trường hợp 2: Khối Extruded (tạo từ SanXuatStudioBuilders hoặc PushPull/Rectangle)
  if (Array.isArray(solid.profile) && solid.profile.length >= 3) {
    const shape = new THREE.Shape();
    shape.moveTo(solid.profile[0][0], solid.profile[0][1]);
    for (let i = 1; i < solid.profile.length; i++) {
      shape.lineTo(solid.profile[i][0], solid.profile[i][1]);
    }
    shape.closePath();

    const is2D = Math.abs(Number(solid.depth) || 0) < 0.05;
    const geom = is2D
      ? new THREE.ShapeGeometry(shape)
      : new THREE.ExtrudeGeometry(shape, { depth: Number(solid.depth) || 17.5, bevelEnabled: false, curveSegments: 1 });

    const u = solid.axisU || [1, 0, 0];
    const v = solid.axisV || [0, 1, 0];
    const n = solid.axisN || [0, 0, 1];
    const o = solid.origin || [0, 0, 0];
    const m = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(u[0], u[1], u[2]),
      new THREE.Vector3(v[0], v[1], v[2]),
      new THREE.Vector3(n[0], n[1], n[2])
    );
    m.setPosition(o[0], o[1], o[2]);
    geom.applyMatrix4(m);
    geom.computeVertexNormals();
    return geom;
  }

  // Fallback theo bounding box
  const b = solid.bounds;
  if (b && b.min && b.max) {
    const sx = Math.max(1, b.max[0] - b.min[0]);
    const sy = Math.max(1, b.max[1] - b.min[1]);
    const sz = Math.max(1, b.max[2] - b.min[2]);
    const geom = new THREE.BoxGeometry(sx, sy, sz);
    geom.translate(
      (b.min[0] + b.max[0]) * 0.5,
      (b.min[1] + b.max[1]) * 0.5,
      (b.min[2] + b.max[2]) * 0.5
    );
    return geom;
  }
  return null;
}

export class StudioPreview3D {
  constructor(containerEl) {
    this.containerEl = containerEl;
    this.showDoors = true;
    this.xray = false;
    this.disposed = false;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#141b26');

    // Camera hệ Z-up chuẩn SketchUp/MiniDraw
    const w = Math.max(200, containerEl.clientWidth || 460);
    const h = Math.max(200, containerEl.clientHeight || 480);
    this.camera = new THREE.PerspectiveCamera(34, w / h, 10, 80000);
    this.camera.up.set(0, 0, 1);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.containerEl.innerHTML = '';
    this.containerEl.appendChild(this.renderer.domElement);

    // Ánh sáng studio sạch, sáng rõ cạnh ván
    const hemi = new THREE.HemisphereLight(0xffffff, 0x3b485e, 0.95);
    hemi.position.set(0, 0, 5000);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 0.85);
    keyLight.position.set(-2200, -3500, 4200);
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.42);
    fillLight.position.set(2800, 1800, 2200);
    this.scene.add(fillLight);

    // Lưới sàn nhẹ trên Z=0
    this.grid = new THREE.GridHelper(6000, 30, 0x334155, 0x1e293b);
    this.grid.rotation.x = Math.PI / 2;
    this.grid.position.set(0, 0, -0.5);
    this.scene.add(this.grid);

    this.modelGroup = new THREE.Group();
    this.scene.add(this.modelGroup);

    // Trạng thái Orbit camera
    this.target = new THREE.Vector3(0, 0, 600);
    this.yaw = -0.52;   // nhìn chếch từ trước-trái (-Y là mặt trước)
    this.pitch = 0.28;
    this.distance = 3200;
    this._defaultOrbit = { target: this.target.clone(), yaw: this.yaw, pitch: this.pitch, distance: this.distance };

    this._dragMode = null; // 'orbit' | 'pan'
    this._lastX = 0;
    this._lastY = 0;
    this._panelRecords = [];

    this._bindInteractions();
    this._resizeObserver = new ResizeObserver(() => this.resize());
    this._resizeObserver.observe(this.containerEl);
    this._updateCamera();
    this.render();
  }

  _bindInteractions() {
    const dom = this.renderer.domElement;

    this._onPointerDown = (e) => {
      if (e.button === 0) this._dragMode = e.shiftKey ? 'pan' : 'orbit';
      else if (e.button === 1 || e.button === 2) this._dragMode = 'pan';
      else return;
      this._lastX = e.clientX;
      this._lastY = e.clientY;
      dom.setPointerCapture?.(e.pointerId);
    };

    this._onPointerMove = (e) => {
      if (!this._dragMode) return;
      const dx = e.clientX - this._lastX;
      const dy = e.clientY - this._lastY;
      this._lastX = e.clientX;
      this._lastY = e.clientY;

      if (this._dragMode === 'orbit') {
        this.yaw -= dx * 0.008;
        this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + dy * 0.008));
      } else if (this._dragMode === 'pan') {
        const panScale = this.distance * 0.0014;
        const forward = new THREE.Vector3();
        this.camera.getWorldDirection(forward);
        const right = new THREE.Vector3().crossVectors(forward, this.camera.up).normalize();
        const up = new THREE.Vector3().crossVectors(right, forward).normalize();
        this.target.addScaledVector(right, -dx * panScale);
        this.target.addScaledVector(up, dy * panScale);
      }
      this._updateCamera();
      this.render();
    };

    this._onPointerUp = () => {
      this._dragMode = null;
    };

    this._onWheel = (e) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 1.1 : 0.91;
      this.distance = Math.max(280, Math.min(24000, this.distance * factor));
      this._updateCamera();
      this.render();
    };

    this._onContextMenu = (e) => e.preventDefault();

    dom.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    dom.addEventListener('wheel', this._onWheel, { passive: false });
    dom.addEventListener('contextmenu', this._onContextMenu);
  }

  _updateCamera() {
    const cosP = Math.cos(this.pitch);
    const sinP = Math.sin(this.pitch);
    const x = this.target.x + this.distance * cosP * Math.sin(this.yaw);
    const y = this.target.y - this.distance * cosP * Math.cos(this.yaw);
    const z = this.target.z + this.distance * sinP;
    this.camera.position.set(x, y, z);
    this.camera.lookAt(this.target);
  }

  resize() {
    if (this.disposed || !this.containerEl) return;
    const w = this.containerEl.clientWidth;
    const h = this.containerEl.clientHeight;
    if (w < 10 || h < 10) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.render();
  }

  _clearModel() {
    while (this.modelGroup.children.length > 0) {
      const child = this.modelGroup.children[0];
      this.modelGroup.remove(child);
      child.traverse?.((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }
    this._panelRecords = [];
  }

  setSolids(solids, refit = true) {
    if (this.disposed) return;
    this._clearModel();

    const list = Array.isArray(solids) ? solids : [];
    const box = new THREE.Box3();
    let hasGeom = false;

    for (const s of list) {
      const geom = buildThreeGeometryFromSolid(s);
      if (!geom) continue;
      const colorHex = getSolidPreviewColor(s);
      const isDoor = isDoorLikeSolid(s);

      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(colorHex),
        roughness: 0.72,
        metalness: 0.04,
        transparent: this.xray,
        opacity: this.xray ? 0.34 : 1.0,
        depthWrite: !this.xray,
        side: THREE.DoubleSide,
      });

      const mesh = new THREE.Mesh(geom, mat);
      const edgesGeom = new THREE.EdgesGeometry(geom, 22);
      const edgesMat = new THREE.LineBasicMaterial({
        color: isDoor ? 0x334155 : 0x1e293b,
        transparent: true,
        opacity: this.xray ? 0.55 : 0.85,
      });
      const lines = new THREE.LineSegments(edgesGeom, edgesMat);
      mesh.add(lines);

      mesh.visible = !isDoor || this.showDoors;
      this.modelGroup.add(mesh);
      this._panelRecords.push({ mesh, mat, edgesMat, isDoor });

      geom.computeBoundingBox();
      if (geom.boundingBox) {
        box.union(geom.boundingBox);
        hasGeom = true;
      }
    }

    if (hasGeom) {
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      // Dịch nhẹ mô hình về giữa lưới theo X/Y, giữ nguyên Z trên sàn
      this.modelGroup.position.set(-center.x, -center.y, -box.min.z);

      const maxDim = Math.max(size.x, size.y, size.z, 300);
      this._defaultOrbit = {
        target: new THREE.Vector3(0, 0, size.z * 0.5),
        yaw: -0.48,
        pitch: 0.24,
        distance: maxDim * 1.95,
      };
      if (refit) this.resetView();
      else this.render();
    } else {
      this.modelGroup.position.set(0, 0, 0);
      this.render();
    }
  }

  setShowDoors(val) {
    this.showDoors = Boolean(val);
    for (const r of this._panelRecords) {
      if (r.isDoor) r.mesh.visible = this.showDoors;
    }
    this.render();
  }

  setXRay(val) {
    this.xray = Boolean(val);
    for (const r of this._panelRecords) {
      r.mat.transparent = this.xray;
      r.mat.opacity = this.xray ? 0.34 : 1.0;
      r.mat.depthWrite = !this.xray;
      r.mat.needsUpdate = true;
      r.edgesMat.opacity = this.xray ? 0.55 : 0.85;
    }
    this.render();
  }

  resetView() {
    this.target.copy(this._defaultOrbit.target);
    this.yaw = this._defaultOrbit.yaw;
    this.pitch = this._defaultOrbit.pitch;
    this.distance = this._defaultOrbit.distance;
    this._updateCamera();
    this.render();
  }

  render() {
    if (this.disposed) return;
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this._resizeObserver?.disconnect();
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    dom.removeEventListener('wheel', this._onWheel);
    dom.removeEventListener('contextmenu', this._onContextMenu);
    this._clearModel();
    this.renderer.dispose();
  }
}
