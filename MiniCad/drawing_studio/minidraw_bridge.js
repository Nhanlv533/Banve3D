// minidraw_bridge.js — Cầu nối 1-1 giả lập window.sketchup.* cho Drawing Studio chạy trực tiếp trên Electron MiniDraw
(function () {
  const api = window.drawingStudioApi;
  if (!api) return;

  function parsePayload(raw) {
    if (raw === undefined || raw === null) return undefined;
    if (typeof raw === 'string') {
      try {
        return JSON.parse(raw);
      } catch (_err) {
        return raw;
      }
    }
    return raw;
  }

  function invoke(action, raw) {
    const payload = parsePayload(raw);
    api.sendAction(action, payload);
  }

  // Đăng ký đầy đủ các hàm mà app.js gọi thông qua window.sketchup.<action>(...)
  const ACTIONS = [
    'ready',
    'save_rules',
    'save_project',
    'load_cabinet',
    'refresh_cabinet',
    'load_room_shell',
    'capture_view',
    'capture_room_overview',
    'export_pdf_direct',
    'export_interactive_html',
    'save_cloud_config',
    'publish_cloud_3d',
    'publish_cloud_batch',
    'list_cloud_3d',
    'delete_cloud_3d',
    'open_external_url',
    'export_excel',
    'export_qr_labels',
  ];

  const bridge = {};
  for (const act of ACTIONS) {
    bridge[act] = (raw) => invoke(act, raw);
  }
  window.sketchup = bridge;

  // Nhận phản hồi từ Electron Main / MiniDraw 3D Viewport và đẩy thẳng vào window.AppBridge[handler](data)
  api.onBridgeReply(({ handler, data }) => {
    if (window.AppBridge && typeof window.AppBridge[handler] === 'function') {
      window.AppBridge[handler](data);
    }
  });
})();
