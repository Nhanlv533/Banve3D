# MiniCAD Importer — Plugin SketchUp (2023–2026)

Plugin Ruby gọn nhẹ nhập trực tiếp file **`.skmini.json`** và **`.minicad`** từ MiniCAD vào SketchUp Pro.

## Tính năng
- Tái dựng đầy đủ khối 3D (`extrude` + `mesh` Boolean/bo góc) chuẩn đơn vị `mm`, pháp tuyến mặt trắng hướng ra ngoài.
- Giữ nguyên cấu trúc cây: `Group tủ cha` → `Group từng tấm (__ID. Tên_Tấm)` → `Sub-group CNC / Tem nhãn`, tự gắn Tag độ dày và Vật liệu (màu sắc, kính).
- Đọc trực tiếp chuẩn gốc:
  - **Xẻ rãnh uốn cong (`ABF_XE_RANH`)**: vẽ 1 đường polyline zigzag liền mạch (`add_curve` / `add_edges`).
  - **Đường bảo vệ (`ABF_BVE`)**: vẽ nét đơn liền mạch đúng tâm.
  - **Rãnh bào (`ABF_RANH`)**, **Lỗ Cam/Chốt/Bản lề/Khử dao**, **Mộng Chân Chó (`ABF_CHAN_CHO`)**, **Chỉ dán cạnh**, **Hướng mở cánh (`ABF_MO_CANH`)**, và **Tem nhãn 3D (`SX_TEM_NHAN`)**.

## Cách cài đặt (1 click)
1. Tải file **`MiniCAD_Importer.rbz`** trong thư mục này.
2. Mở SketchUp → **Extensions → Extension Manager → Install Extension...**
3. Chọn `MiniCAD_Importer.rbz` → mở thanh công cụ **MiniCAD Importer** (hoặc vào **Extensions → Nhập từ MiniCAD**).
