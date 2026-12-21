# MiniCAD — CAD 3D & CNC Nội Thất trên Web

Ứng dụng CAD 3D, chế bản CNC nội thất, Nesting 2D/3D, Xuất G-Code (`.NC`) & Mô phỏng (`MiniCAD CAM`), và Xuất Layout PDF A4 • WEB View 3D chạy trực tiếp trên trình duyệt (hỗ trợ cài PWA ra Desktop).

## Chạy thử trên máy (Local)
```powershell
cd d:\MiniCAD
node server.js
```
Mở trình duyệt tại: `http://127.0.0.1:5173/`

## Đưa lên GitHub Pages
1. Tạo 1 repository **Public** trên GitHub tên `MiniCAD`.
2. Gắn remote và đẩy code từ `d:\MiniCAD`:
   ```powershell
   git remote add origin https://github.com/<TEN_GITHUB>/MiniCAD.git
   git push -u origin main
   ```
3. Vào **Settings → Pages → Source: Deploy from a branch → Branch: `main` / `/ (root)` → Save**.
4. Chờ ~1 phút, mở link: `https://<TEN_GITHUB>.github.io/MiniCAD/`
