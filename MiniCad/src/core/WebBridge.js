// WebBridge.js — Cầu nối Web cho MiniCAD
// Thay thế các API Electron (window.miniDrawDesktop) khi chạy trên trình duyệt.

const PREFIX = 'minicad_web_';
let activeFileHandle = null;
let activeFileName = null;

function readJson(key, fallback = null) {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function downloadTextFile(content, fileName) {
  const blob = new Blob([String(content ?? '')], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function pickFileViaInput(accept = '.minicad,.minidraw,.json') {
  return new Promise((resolve) => {
    const input = document.getElementById('file-open-input') || document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.value = '';
    const onChange = async () => {
      input.removeEventListener('change', onChange);
      const file = input.files?.[0];
      if (!file) {
        resolve({ canceled: true });
        return;
      }
      const content = await file.text();
      resolve({ canceled: false, fileName: file.name, content });
    };
    input.addEventListener('change', onChange, { once: true });
    input.click();
  });
}

export function installWebBridge() {
  if (window.miniDrawDesktop) return;

  window.addEventListener('beforeunload', (e) => {
    if (window.__minicadDirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  window.miniDrawDesktop = {
    isWeb: true,
    setCurrentFile: (name) => {
      activeFileName = name || null;
      document.title = activeFileName ? `${activeFileName} — MiniCAD` : 'MiniCAD — CAD 3D & CNC Nội Thất';
    },
    setDirty: (dirty) => {
      window.__minicadDirty = !!dirty;
    },
    resetActiveFile: () => {
      activeFileHandle = null;
      activeFileName = null;
      document.title = 'MiniCAD — CAD 3D & CNC Nội Thất';
    },
    saveProject: async (jsonContent, opts = {}) => {
      const saveAs = !!opts.saveAs;
      let suggestedName = activeFileName || opts.defaultName || 'DuAn_Moi.minicad';
      if (!suggestedName.toLowerCase().endsWith('.minicad')) {
        suggestedName = suggestedName.replace(/\.(minidraw|json)$/i, '') + '.minicad';
      }

      if (typeof window.showSaveFilePicker === 'function') {
        try {
          if (saveAs || !activeFileHandle) {
            activeFileHandle = await window.showSaveFilePicker({
              suggestedName,
              types: [
                {
                  description: 'MiniCAD Project (.minicad)',
                  accept: { 'application/json': ['.minicad'] },
                },
              ],
            });
          }
          const writable = await activeFileHandle.createWritable();
          await writable.write(String(jsonContent ?? ''));
          await writable.close();
          activeFileName = activeFileHandle.name || suggestedName;
          document.title = `${activeFileName} — MiniCAD`;
          return { canceled: false, fileName: activeFileName };
        } catch (err) {
          if (err && err.name === 'AbortError') {
            return { canceled: true };
          }
          // Fallback sang tải file nếu trình duyệt chặn picker
        }
      }

      downloadTextFile(jsonContent, suggestedName);
      activeFileName = suggestedName;
      document.title = `${activeFileName} — MiniCAD`;
      return { canceled: false, fileName: suggestedName };
    },
    openProject: async () => {
      if (typeof window.showOpenFilePicker === 'function') {
        try {
          const [handle] = await window.showOpenFilePicker({
            multiple: false,
            types: [
              {
                description: 'MiniCAD / MiniDraw (.minicad, .minidraw, .json)',
                accept: { 'application/json': ['.minicad', '.minidraw', '.json'] },
              },
            ],
          });
          if (!handle) return { canceled: true };
          const file = await handle.getFile();
          const content = await file.text();
          activeFileHandle = handle.name.toLowerCase().endsWith('.minicad') ? handle : null;
          activeFileName = file.name;
          document.title = `${activeFileName} — MiniCAD`;
          return { canceled: false, fileName: file.name, content };
        } catch (err) {
          if (err && err.name === 'AbortError') {
            return { canceled: true };
          }
        }
      }

      const res = await pickFileViaInput('.minicad,.minidraw,.json');
      if (!res.canceled) {
        activeFileHandle = null;
        activeFileName = res.fileName;
        document.title = `${activeFileName} — MiniCAD`;
      }
      return res;
    },
    loadPresets: async () => readJson('cnc_presets', null),
    savePresets: async (data) => writeJson('cnc_presets', data),
    loadNcConfig: async () => readJson('nc_config', null),
    saveNcConfig: async (data) => writeJson('nc_config', data),
    loadCustomLibrary: async () => readJson('custom_library', []),
    saveCustomLibrary: async (data) => writeJson('custom_library', data),
    openNcStudio: async () => {
      let overlay = document.getElementById('nc-studio-overlay');
      let iframe = document.getElementById('nc-studio-iframe');
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'nc-studio-overlay';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#0f172a;display:none;';
        iframe = document.createElement('iframe');
        iframe.id = 'nc-studio-iframe';
        iframe.src = './nc_studio/index.html';
        iframe.style.cssText = 'width:100%;height:100%;border:0;display:block;background:#f8fafc;';
        overlay.appendChild(iframe);
        document.body.appendChild(overlay);

        window.addEventListener('message', (e) => {
          if (e.data && e.data.type === 'minicad:nc-close') {
            overlay.style.display = 'none';
          }
        });
      } else if (iframe && iframe.contentWindow) {
        iframe.contentWindow.postMessage({ type: 'minicad:nc-refresh' }, '*');
      }
      overlay.style.display = 'block';
      return { ok: true };
    },
    openDrawingStudio: async () => {
      let overlay = document.getElementById('drawing-studio-overlay');
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'drawing-studio-overlay';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:9998;background:#0f172a;display:none;';
        const iframe = document.createElement('iframe');
        iframe.id = 'drawing-studio-iframe';
        iframe.src = './drawing_studio/index.html';
        iframe.style.cssText = 'width:100%;height:100%;border:0;display:block;background:#f8fafc;';
        overlay.appendChild(iframe);
        document.body.appendChild(overlay);

        window.addEventListener('message', (e) => {
          if (e.data && e.data.type === 'minicad:drawing-close') {
            overlay.style.display = 'none';
          }
        });
      }
      overlay.style.display = 'block';
      return { ok: true };
    },
    openPrintHtml: async (html, title = 'In Tem Nhãn 60×40mm') => {
      let overlay = document.getElementById('minicad-print-overlay');
      if (overlay) overlay.remove();

      overlay = document.createElement('div');
      overlay.id = 'minicad-print-overlay';
      overlay.style.cssText = 'position:fixed;inset:0;z-index:10020;background:rgba(15,23,42,0.72);display:flex;flex-direction:column;padding:18px;';

      const card = document.createElement('div');
      card.style.cssText = 'flex:1;display:flex;flex-direction:column;background:#ffffff;border-radius:10px;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,0.35);max-width:960px;width:100%;margin:0 auto;';

      const bar = document.createElement('div');
      bar.style.cssText = 'height:44px;padding:0 14px;background:#f8fafc;border-bottom:1px solid #e2e8f0;display:flex;align-items:center;justify-content:space-between;font-family:"Segoe UI",sans-serif;';
      bar.innerHTML = `<strong style="font-size:13px;color:#0f172a;">🖨️ ${String(title || 'In Tem Nhãn').replace(/</g, '&lt;')}</strong>
        <div style="display:flex;gap:8px;">
          <button id="btn-print-now" style="padding:6px 14px;border-radius:6px;border:0;background:#2563eb;color:#fff;font-weight:600;font-size:12.5px;cursor:pointer;">🖨️ In ngay</button>
          <button id="btn-print-close" style="padding:6px 12px;border-radius:6px;border:1px solid #cbd5e1;background:#fff;color:#334155;font-weight:600;font-size:12.5px;cursor:pointer;">✕ Đóng</button>
        </div>`;

      const frame = document.createElement('iframe');
      frame.style.cssText = 'flex:1;width:100%;border:0;background:#fff;';
      frame.srcdoc = String(html || '');

      card.appendChild(bar);
      card.appendChild(frame);
      overlay.appendChild(card);
      document.body.appendChild(overlay);

      bar.querySelector('#btn-print-now')?.addEventListener('click', () => {
        try {
          frame.contentWindow?.focus();
          frame.contentWindow?.print();
        } catch (_e) {}
      });
      bar.querySelector('#btn-print-close')?.addEventListener('click', () => overlay.remove());
      return { ok: true };
    },
    openPrintLabels: async (html, title) => window.miniDrawDesktop.openPrintHtml(html, title),
    saveTextFile: async (content, opts = {}) => {
      const fileName = opts.defaultName || opts.defaultPath || 'export.txt';
      downloadTextFile(content, fileName);
      return { canceled: false, ok: true, fileName };
    },
  };
}
