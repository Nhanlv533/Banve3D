# MiniCAD Bridge — Plugin SketchUp 2 Chiều (2023–2026)

Plugin Ruby gọn nhẹ kết nối 2 chiều **MiniCAD ↔ SketchUp Pro** (định dạng `.minicad` & `.skmini.json`).

## Tính năng (v1.1.0)
- **Nhập từ MiniCAD (nút xanh dương):**
  - Tái dựng đầy đủ khối 3D (`extrude` + `mesh`), Group tủ cha-con, Tag độ dày, Vật liệu/Kính.
  - Chuẩn gốc cục bộ & tiền tố `ABF_` cho **ABF Solutions Nesting**: `ABF_XE_RANH` (zigzag liền mạch), `ABF_BVE`, `ABF_RANH`, lỗ Cam/Chốt/Bản lề/Khử dao, Mộng Chân Chó (`ABF_CHAN_CHO`), Chỉ dán cạnh, Hướng mở cánh (`ABF_MO_CANH`) và Tem nhãn 3D (`SX_TEM_NHAN`).
- **Xuất sang MiniCAD (nút xanh lá):**
  - Nếu đang chọn Group/Component → chỉ xuất phần đang chọn; không chọn gì → xuất toàn bộ mô hình đang hiện.
  - Tự nhận dạng tấm phẳng thành khối `extrude` (chỉnh sửa/Push-Pull tiếp được trong MiniCAD) và khối cong/Boolean thành `mesh`.
  - Xuất ngược đầy đủ Group cha-con, tên tấm, Tag, màu/kính và các sub-group `ABF_` / `SX_TEM_NHAN`.
  - Sang MiniCAD dùng **Tệp → Mở file** (thay thế cảnh) hoặc **Tệp → Chèn thêm từ SketchUp / MiniCAD** (gộp vào cảnh đang vẽ, hỗ trợ Undo).

## Cách cài đặt (1 click)
1. Tải file **`MiniCAD_Importer.rbz`** trong thư mục này.
2. Mở SketchUp → **Extensions → Extension Manager → Install Extension...**
3. Chọn `MiniCAD_Importer.rbz` → khởi động lại SketchUp → dùng 2 nút trên thanh công cụ **MiniCAD Importer** (hoặc menu **Extensions → MiniCAD Bridge**).
