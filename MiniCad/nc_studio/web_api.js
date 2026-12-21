// web_api.js — Cầu nối Web cho MiniCAD CAM Studio (nc_studio)
// Cung cấp window.ncStudioApi khi chạy trực tiếp trên trình duyệt (không cần Electron).
(function () {
  if (window.ncStudioApi) return;

  const CFG_KEY = 'minicad_nc_config_v1';
  const HIST_KEY = 'minicad_nc_history_v1';
  const refreshListeners = new Set();

  function readJson(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, val) {
    try {
      window.localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch {
      return false;
    }
  }

  function downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  // Pure JS CRC32 + STORE ZIP builder (0 dependency, giữ nguyên cấu trúc thư mục con)
  const crcTable = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildZipBlob(files) {
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const f of files) {
      const nameStr = String(f.name || 'file.nc').replace(/\\/g, '/').replace(/^\/+/, '');
      const nameBytes = enc.encode(nameStr);
      const dataBytes = enc.encode(String(f.content ?? ''));
      const crc = crc32(dataBytes);

      const lh = new ArrayBuffer(30);
      const lv = new DataView(lh);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8
      lv.setUint16(8, 0, true);      // STORE
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true);
      lv.setUint32(22, dataBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localParts.push(new Uint8Array(lh), nameBytes, dataBytes);

      const ch = new ArrayBuffer(46);
      const cv = new DataView(ch);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); // UTF-8
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralParts.push(new Uint8Array(ch), nameBytes);

      offset += 30 + nameBytes.length + dataBytes.length;
    }

    let centralSize = 0;
    for (const p of centralParts) centralSize += p.length;

    const end = new ArrayBuffer(22);
    const ev = new DataView(end);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, new Uint8Array(end)], { type: 'application/zip' });
  }

  function getParentApp() {
    try {
      return window.parent && window.parent !== window
        ? (window.parent.__MINIDRAW__ || window.parent.__SKETCHUP_MINI__ || null)
        : null;
    } catch {
      return null;
    }
  }

  window.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'minicad:nc-refresh') {
      refreshListeners.forEach((fn) => {
        try { fn(); } catch (_err) {}
      });
    }
  });

  window.ncStudioApi = {
    isWeb: true,
    loadConfig: async () => readJson(CFG_KEY, null),
    saveConfig: async (data) => writeJson(CFG_KEY, data),
    loadHistory: async () => readJson(HIST_KEY, []),
    saveHistory: async (list) => writeJson(HIST_KEY, Array.isArray(list) ? list.slice(0, 80) : []),
    openFolder: async () => ({
      ok: false,
      error: 'Trình duyệt web không thể tự mở File Explorer. Hãy mở thư mục bạn đã chọn lưu.',
    }),
    requestSheets: async () => {
      const app = getParentApp();
      if (!app || !app.model) {
        return { sheets: [], projectName: 'MiniCAD' };
      }
      let res = null;
      if (app.nesting3d?.result?.sheets?.length > 0) {
        res = app.nesting3d.result;
      } else if (app.nestingUi?.result?.sheets?.length > 0) {
        res = app.nestingUi.result;
      } else if (app.nestingUi) {
        const has3DPanels = app.model.getVisibleSolids().some((s) => !s.isFace2D());
        if (has3DPanels) {
          const missingLabels = app.model
            .getVisibleSolids()
            .some((s) => !s.isFace2D() && (!s.label || !s.label.enabled || s.panelId == null));
          if (missingLabels && app.ops?.autoLabelAll) {
            app.ops.autoLabelAll(false);
          }
          res = app.nestingUi.runHeadlessAndSync3D();
        }
      }
      const safeSheets = JSON.parse(JSON.stringify(res?.sheets || []));
      return {
        sheets: safeSheets,
        projectName: 'MiniCAD',
      };
    },
    saveMultipleFiles: async (files, _title) => {
      if (!Array.isArray(files) || files.length === 0) {
        return { canceled: true };
      }
      if (typeof window.showDirectoryPicker === 'function') {
        try {
          const rootDir = await window.showDirectoryPicker({ mode: 'readwrite' });
          let count = 0;
          for (const f of files) {
            const relParts = String(f.name || `sheet_${count + 1}.nc`)
              .replace(/\\/g, '/')
              .split('/')
              .map((p) => p.trim())
              .filter(Boolean);
            const fileName = relParts.pop() || `sheet_${count + 1}.nc`;
            let dir = rootDir;
            for (const folder of relParts) {
              dir = await dir.getDirectoryHandle(folder, { create: true });
            }
            const fileHandle = await dir.getFileHandle(fileName, { create: true });
            const writable = await fileHandle.createWritable();
            await writable.write(String(f.content ?? ''));
            await writable.close();
            count++;
          }
          return { canceled: false, count, dirPath: rootDir.name || 'Thư mục đã chọn' };
        } catch (err) {
          if (err && err.name === 'AbortError') {
            return { canceled: true };
          }
          // Fallback sang tải file .zip nếu trình duyệt không cho ghi thư mục
        }
      }

      const zipBlob = buildZipBlob(files);
      const zipName = 'MiniCAD_GCode.zip';
      downloadBlob(zipBlob, zipName);
      return { canceled: false, count: files.length, dirPath: zipName };
    },
    saveSingleFile: async (content, opts = {}) => {
      const fileName = opts.defaultName || 'sheet.nc';
      if (typeof window.showSaveFilePicker === 'function') {
        try {
          const handle = await window.showSaveFilePicker({
            suggestedName: fileName,
            types: [{ description: 'CNC G-Code', accept: { 'text/plain': ['.nc', '.tap', '.gcode', '.txt'] } }],
          });
          const writable = await handle.createWritable();
          await writable.write(String(content ?? ''));
          await writable.close();
          return { canceled: false, fileName: handle.name || fileName, filePath: handle.name || fileName };
        } catch (err) {
          if (err && err.name === 'AbortError') {
            return { canceled: true };
          }
        }
      }
      const blob = new Blob([String(content ?? '')], { type: 'text/plain;charset=utf-8' });
      downloadBlob(blob, fileName);
      return { canceled: false, fileName, filePath: fileName };
    },
    onRefreshRequest: (cb) => {
      if (typeof cb !== 'function') return () => {};
      refreshListeners.add(cb);
      return () => refreshListeners.delete(cb);
    },
  };

  // Gắn nút "← Quay lại 3D" & ngăn kéo Layers trên Mobile khi mở trong overlay MiniCAD
  window.addEventListener('DOMContentLoaded', () => {
    const btnBack = document.getElementById('btn-back-to-3d');
    if (btnBack) {
      btnBack.style.display = window.parent && window.parent !== window ? '' : 'none';
      btnBack.addEventListener('click', () => {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: 'minicad:nc-close' }, '*');
        }
      });
    }
    const layersSide = document.querySelector('.nc-layers-side');
    const btnMobLayers = document.getElementById('btn-mob-layers');
    const btnMobLayersClose = document.getElementById('btn-mob-layers-close');
    if (layersSide && btnMobLayers) {
      btnMobLayers.addEventListener('click', () => layersSide.classList.toggle('mob-open'));
    }
    if (layersSide && btnMobLayersClose) {
      btnMobLayersClose.addEventListener('click', () => layersSide.classList.remove('mob-open'));
    }
  });
})();
