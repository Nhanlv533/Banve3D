// web_api.js — Cầu nối Web cho MiniCAD Drawing Studio (Xuất Layout • WEB View)
// Cung cấp window.drawingStudioApi khi chạy trực tiếp trên trình duyệt (không cần Electron).
(function () {
  if (window.drawingStudioApi) return;

  const RULES_KEY = 'minicad_drawing_rules_v1';
  const PROJECT_KEY = 'minicad_drawing_project_v1';
  const CLOUD_CFG_KEY = 'minicad_cloud_config_v1';
  const CLOUD_INDEX_FILE = 'minidraw_cloud_index.json';

  const listeners = new Set();
  let cachedTemplate = null;

  function reply(handler, data) {
    listeners.forEach((fn) => {
      try { fn({ handler, data }); } catch (err) { console.error('[DrawingWebApi]', err); }
    });
  }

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

  function getParentApp() {
    try {
      return window.parent && window.parent !== window
        ? (window.parent.__MINIDRAW__ || window.parent.__SKETCHUP_MINI__ || null)
        : null;
    } catch {
      return null;
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function sanitizeFilename(str) {
    return String(str || 'Ban_Ve_Noi_That').replace(/[<>:"/\\|?*]/g, '_').trim() || 'Ban_Ve_Noi_That';
  }

  function slugify(str) {
    let s = String(str || 'cong-trinh').trim();
    s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd');
    s = s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return s || 'cong-trinh';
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

  function strToLatin1(str) {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
    return out;
  }

  function base64ToUint8(b64) {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToUtf8(b64) {
    const bytes = base64ToUint8(String(b64 || '').replace(/\s+/g, ''));
    return new TextDecoder().decode(bytes);
  }

  function concatBytes(parts) {
    let total = 0;
    for (const p of parts) total += p.length;
    const out = new Uint8Array(total);
    let off = 0;
    for (const p of parts) {
      out.set(p, off);
      off += p.length;
    }
    return out;
  }

  // 1. Pure-JS A4 Landscape PDF builder (1-1 port từ drawing_exporters.js)
  function buildPdfBytes(pages) {
    const pageW = '841.89';
    const pageH = '595.28';
    const objects = [strToLatin1('<< /Type /Catalog /Pages 2 0 R >>'), null];
    const pageIds = [];

    for (let idx = 0; idx < pages.length; idx++) {
      const p = pages[idx];
      const b64 = String(p.jpegDataUrl || '').replace(/^data:image\/jpe?g;base64,/i, '');
      const imgBytes = base64ToUint8(b64);
      const imgW = Math.max(100, parseInt(p.width, 10) || 2338);
      const imgH = Math.max(100, parseInt(p.height, 10) || 1654);

      const imgObjId = objects.length + 1;
      const imgHead = strToLatin1(
        `<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`
      );
      objects.push(concatBytes([imgHead, imgBytes, strToLatin1('\nendstream')]));

      const contentStr = `q ${pageW} 0 0 ${pageH} 0 0 cm /Im${idx} Do Q\n`;
      const contentObjId = objects.length + 1;
      objects.push(strToLatin1(`<< /Length ${contentStr.length} >>\nstream\n${contentStr}endstream`));

      const pageObjId = objects.length + 1;
      objects.push(strToLatin1(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im${idx} ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>`
      ));
      pageIds.push(pageObjId);
    }

    const kidsRef = pageIds.map((id) => `${id} 0 R`).join(' ');
    objects[1] = strToLatin1(`<< /Type /Pages /Kids [${kidsRef}] /Count ${pageIds.length} >>`);

    const chunks = [];
    let offset = 0;
    const pushBuf = (b) => { chunks.push(b); offset += b.length; };

    pushBuf(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    const offsets = [0];
    for (let i = 0; i < objects.length; i++) {
      offsets.push(offset);
      pushBuf(strToLatin1(`${i + 1} 0 obj\n`));
      pushBuf(objects[i]);
      pushBuf(strToLatin1('\nendobj\n'));
    }

    const xrefPos = offset;
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
    pushBuf(strToLatin1(xref));

    return concatBytes(chunks);
  }

  async function getWebTemplate() {
    if (cachedTemplate) return cachedTemplate;
    const res = await fetch('./drawing_web_template.html', { cache: 'no-store' });
    if (!res.ok) throw new Error('Không tải được drawing_web_template.html');
    cachedTemplate = await res.text();
    return cachedTemplate;
  }

  function buildCleanWebData(project) {
    const proj = project || {};
    return {
      titleBlock: proj.titleBlock || {},
      roomShell: proj.roomShell || null,
      cabinets: (proj.cabinets || []).map((c) => ({
        id: c.id,
        name: c.name,
        quantity: c.quantity || 1,
        note: c.note || '',
        dimensions: c.dimensions || {},
        front_rotation_deg: c.front_rotation_deg || 0,
        world_origin_mm: c.world_origin_mm,
        world_center_mm: c.world_center_mm,
        bounds_world: c.bounds_world,
        hardware: c.hardware || [],
        parts: (c.parts || []).map((p) => ({
          id: p.id,
          panel_id: p.panel_id,
          name: p.name,
          note: p.note,
          role: p.role,
          hinge_side: p.hinge_side,
          material: p.material,
          color: p.color,
          bbox: p.bbox,
          cut_dims: p.cut_dims,
          faces: p.faces,
          sharp_edges: p.sharp_edges || null,
          detail_edges: p.detail_edges || [],
          label_edges: p.label_edges || [],
        })),
      })),
    };
  }

  async function buildInteractiveHtml(project) {
    const cleanData = buildCleanWebData(project);
    const embeddedJson = JSON.stringify(cleanData).replace(/<\//g, '<\\/');
    const projTitle = String(cleanData.titleBlock?.projectName || 'Bản Vẽ 3D Nội Thất');
    const tpl = await getWebTemplate();
    return tpl
      .replace('{{PROJ_TITLE}}', escapeHtml(projTitle))
      .replace('{{EMBEDDED_JSON}}', embeddedJson);
  }

  // 2. GitHub Cloud API (CORS-enabled trực tiếp từ trình duyệt)
  function ghHeaders(token) {
    return {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    };
  }

  function formatVnDateTime(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  async function ghGetFile(user, repo, branch, token, filePath) {
    const url = `https://api.github.com/repos/${user}/${repo}/contents/${encodeURIComponent(filePath)}?ref=${encodeURIComponent(branch)}`;
    const res = await fetch(url, { headers: ghHeaders(token) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    return res.json();
  }

  async function ghPutFile(user, repo, branch, token, filePath, contentUtf8, message, sha) {
    const url = `https://api.github.com/repos/${user}/${repo}/contents/${encodeURIComponent(filePath)}`;
    const body = { message, content: utf8ToBase64(contentUtf8), branch };
    if (sha) body.sha = sha;
    const res = await fetch(url, { method: 'PUT', headers: ghHeaders(token), body: JSON.stringify(body) });
    const txt = await res.text();
    if (!res.ok) throw new Error(`GitHub ${res.status}: ${txt.slice(0, 140)}`);
    return JSON.parse(txt);
  }

  async function loadCloudIndex(user, repo, branch, token) {
    const meta = await ghGetFile(user, repo, branch, token, CLOUD_INDEX_FILE);
    if (!meta || !meta.content) return { index: { files: {} }, sha: null };
    try {
      const parsed = JSON.parse(base64ToUtf8(meta.content));
      if (!parsed.files) parsed.files = {};
      return { index: parsed, sha: meta.sha };
    } catch {
      return { index: { files: {} }, sha: meta.sha };
    }
  }

  async function uploadSingleToGithub({ user, repo, branch, token, project, targetFileName, createNew, note }) {
    const projName = String(project?.titleBlock?.projectName || 'Cong_Trinh').trim();
    let fileName = String(targetFileName || '').trim();
    if (!fileName || createNew) {
      const ts = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(2, 12);
      fileName = `${slugify(projName)}-${ts}.html`;
    }
    if (!fileName.toLowerCase().endsWith('.html')) fileName += '.html';

    const existing = await ghGetFile(user, repo, branch, token, fileName);
    const html = await buildInteractiveHtml(project);
    const nowStr = formatVnDateTime();
    await ghPutFile(
      user, repo, branch, token, fileName, html,
      `MiniCAD WEB View: ${projName} (${nowStr})`,
      existing ? existing.sha : undefined
    );

    const { index, sha: idxSha } = await loadCloudIndex(user, repo, branch, token);
    const prevRec = index.files[fileName] || {};
    const history = Array.isArray(prevRec.history) ? prevRec.history : [];
    history.unshift({ at: nowStr, note: note || (existing ? 'Cập nhật ghi đè giữ nguyên Link & QR' : 'Tạo mới') });
    index.files[fileName] = {
      fileName,
      houseName: projName,
      cabinetsCount: Array.isArray(project?.cabinets) ? project.cabinets.length : 0,
      updatedAt: nowStr,
      history: history.slice(0, 30),
    };
    try {
      await ghPutFile(user, repo, branch, token, CLOUD_INDEX_FILE, JSON.stringify(index, null, 2), `Update index ${fileName}`, idxSha);
    } catch (_e) {}

    const publicUrl = `https://${user}.github.io/${repo}/${fileName}`;
    return {
      ok: true,
      url: publicUrl,
      fileName,
      updated: Boolean(existing),
      updatedAt: nowStr,
      history: index.files[fileName].history,
    };
  }

  async function handleAction(action, payload) {
    const app = getParentApp();
    try {
      switch (action) {
        case 'ready': {
          reply('onInit', {
            rules: readJson(RULES_KEY, null),
            project: readJson(PROJECT_KEY, null),
            cloudConfig: readJson(CLOUD_CFG_KEY, { user: '', repo: '', branch: 'main', token: '' }),
            modelName: 'Du_An_MiniCAD',
          });
          break;
        }
        case 'save_rules': {
          writeJson(RULES_KEY, payload || {});
          reply('onRulesSaved', payload || {});
          break;
        }
        case 'save_project': {
          writeJson(PROJECT_KEY, payload || null);
          reply('onProjectSaved', { ok: true });
          break;
        }
        case 'load_cabinet': {
          if (!app?.drawingScan?.scanCabinetFromMiniDraw) {
            reply('onCabinetLoaded', { error: 'Không kết nối được khung 3D MiniCAD.' });
            break;
          }
          const res = app.drawingScan.scanCabinetFromMiniDraw(app, { rules: payload?.rules });
          reply('onCabinetLoaded', res);
          break;
        }
        case 'refresh_cabinet': {
          if (!app?.drawingScan?.scanCabinetFromMiniDraw) {
            reply('onCabinetRefreshed', { error: 'Không kết nối được khung 3D MiniCAD.' });
            break;
          }
          const res = app.drawingScan.scanCabinetFromMiniDraw(app, {
            rules: payload?.rules,
            persistentId: payload?.persistent_id || null,
            frontRotationDeg: payload?.front_rotation_deg || 0,
          });
          reply('onCabinetRefreshed', res);
          break;
        }
        case 'load_room_shell': {
          if (!app?.drawingScan?.scanRoomShellFromMiniDraw) {
            reply('onRoomShellLoaded', { error: 'Không kết nối được khung 3D MiniCAD.' });
            break;
          }
          const res = app.drawingScan.scanRoomShellFromMiniDraw(app);
          reply('onRoomShellLoaded', res);
          break;
        }
        case 'export_pdf_direct': {
          const pages = Array.isArray(payload?.pages) ? payload.pages : [];
          if (pages.length === 0) {
            reply('onPdfExported', { error: 'Không có trang bản vẽ nào để xuất PDF.' });
            break;
          }
          const baseName = sanitizeFilename(payload?.defaultName || 'Ban_Ve_Noi_That');
          const fileName = baseName.toLowerCase().endsWith('.pdf') ? baseName : `${baseName}.pdf`;
          const pdfBytes = buildPdfBytes(pages);
          downloadBlob(new Blob([pdfBytes], { type: 'application/pdf' }), fileName);
          reply('onPdfExported', { ok: true, path: fileName });
          break;
        }
        case 'export_interactive_html': {
          const project = payload?.project || {};
          const baseName = sanitizeFilename(project?.titleBlock?.projectName || 'Ban_Ve_3D_Noi_That');
          const fileName = `${baseName}_3D.html`;
          const html = await buildInteractiveHtml(project);
          downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), fileName);
          reply('onHtmlExported', { ok: true, path: fileName });
          break;
        }
        case 'save_cloud_config': {
          const cfg = {
            user: String(payload?.user || '').trim(),
            repo: String(payload?.repo || '').trim(),
            branch: String(payload?.branch || 'main').trim() || 'main',
            token: String(payload?.token || '').trim(),
          };
          writeJson(CLOUD_CFG_KEY, cfg);
          reply('onCloudConfigSaved', { ok: true, config: cfg });
          break;
        }
        case 'publish_cloud_3d': {
          const cfg = { ...readJson(CLOUD_CFG_KEY, {}), ...(payload?.config || {}) };
          if (!cfg.user || !cfg.repo || !cfg.token) {
            reply('onCloudPublished', { error: 'Vui lòng nhập đủ GitHub Username, Repo và Token.' });
            break;
          }
          const res = await uploadSingleToGithub({
            user: cfg.user, repo: cfg.repo, branch: cfg.branch || 'main', token: cfg.token,
            project: payload?.project || {},
            targetFileName: payload?.targetFileName || '',
            createNew: Boolean(payload?.createNew),
            note: payload?.note || '',
          });
          reply('onCloudPublished', res);
          break;
        }
        case 'publish_cloud_batch': {
          const cfg = { ...readJson(CLOUD_CFG_KEY, {}), ...(payload?.config || {}) };
          const houses = Array.isArray(payload?.houses) ? payload.houses : [];
          if (!cfg.user || !cfg.repo || !cfg.token) {
            reply('onCloudBatchPublished', { error: 'Vui lòng nhập đủ GitHub Username, Repo và Token.' });
            break;
          }
          const results = [];
          for (const h of houses) {
            try {
              const r = await uploadSingleToGithub({
                user: cfg.user, repo: cfg.repo, branch: cfg.branch || 'main', token: cfg.token,
                project: h.project || {},
                targetFileName: h.targetFileName || '',
                createNew: Boolean(h.createNew),
                note: h.note || '',
              });
              results.push({ houseId: h.houseId, houseName: h.houseName, ...r });
            } catch (err) {
              results.push({ houseId: h.houseId, houseName: h.houseName, error: err.message });
            }
          }
          reply('onCloudBatchPublished', { ok: true, results });
          break;
        }
        case 'list_cloud_3d': {
          const cfg = { ...readJson(CLOUD_CFG_KEY, {}), ...(payload?.config || {}) };
          if (!cfg.user || !cfg.repo || !cfg.token) {
            reply('onCloudListLoaded', { error: 'Vui lòng nhập đủ GitHub Username, Repo và Token.' });
            break;
          }
          const res = await fetch(`https://api.github.com/repos/${cfg.user}/${cfg.repo}/contents?ref=${encodeURIComponent(cfg.branch || 'main')}`, {
            headers: ghHeaders(cfg.token),
          });
          if (!res.ok) throw new Error(`GitHub ${res.status}`);
          const entries = await res.json();
          const { index } = await loadCloudIndex(cfg.user, cfg.repo, cfg.branch || 'main', cfg.token);
          const files = (Array.isArray(entries) ? entries : [])
            .filter((e) => e && e.type === 'file' && /\.html$/i.test(e.name))
            .map((e) => {
              const meta = index.files[e.name] || {};
              return {
                fileName: e.name,
                sha: e.sha,
                size: e.size,
                url: `https://${cfg.user}.github.io/${cfg.repo}/${e.name}`,
                houseName: meta.houseName || e.name.replace(/\.html$/i, ''),
                updatedAt: meta.updatedAt || '',
                history: Array.isArray(meta.history) ? meta.history : [],
              };
            });
          reply('onCloudListLoaded', { ok: true, files });
          break;
        }
        case 'delete_cloud_3d': {
          const cfg = { ...readJson(CLOUD_CFG_KEY, {}), ...(payload?.config || {}) };
          const names = Array.isArray(payload?.fileNames) ? payload.fileNames : [];
          let deleted = 0;
          for (const fname of names) {
            const meta = await ghGetFile(cfg.user, cfg.repo, cfg.branch || 'main', cfg.token, fname);
            if (!meta) continue;
            const res = await fetch(`https://api.github.com/repos/${cfg.user}/${cfg.repo}/contents/${encodeURIComponent(fname)}`, {
              method: 'DELETE',
              headers: ghHeaders(cfg.token),
              body: JSON.stringify({ message: `Delete ${fname}`, sha: meta.sha, branch: cfg.branch || 'main' }),
            });
            if (res.ok) deleted++;
          }
          reply('onCloudFilesDeleted', { ok: true, deleted });
          break;
        }
        case 'open_external_url': {
          const u = String(payload || '').trim();
          if (/^https?:\/\//i.test(u)) window.open(u, '_blank', 'noopener');
          break;
        }
        default:
          break;
      }
    } catch (err) {
      reply('onCabinetLoaded', { error: err.message });
    }
  }

  window.drawingStudioApi = {
    isWeb: true,
    sendAction: (action, payload) => { handleAction(action, payload); },
    onBridgeReply: (cb) => {
      if (typeof cb !== 'function') return () => {};
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };

  window.addEventListener('DOMContentLoaded', () => {
    const btnBack = document.getElementById('btn-drawing-back-3d');
    if (btnBack) {
      btnBack.style.display = window.parent && window.parent !== window ? '' : 'none';
      btnBack.addEventListener('click', () => {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: 'minicad:drawing-close' }, '*');
        }
      });
    }
  });
})();
