# frozen_string_literal: true
# MiniCAD Importer for SketchUp (2023–2026)
# Nhập trực tiếp file .skmini.json và .minicad từ MiniCAD vào SketchUp:
# - Khối 3D Solid (Extrude & Mesh Boolean), Group cha-con, Tag độ dày, Vật liệu & Kính
# - Trọn bộ CNC chuẩn ABF: Zigzag xẻ rãnh uốn cong (ABF_XE_RANH), đường bảo vệ (ABF_BVE),
#   rãnh bào (ABF_RANH), lỗ Cam/Chốt/Bản lề/Khử dao, Mộng Chân Chó (ABF_CHAN_CHO),
#   Chỉ dán cạnh, Hướng mở cánh (ABF_MO_CANH) và Tem nhãn 3D (SX_TEM_NHAN).

require 'sketchup.rb'
require 'extensions.rb'

module MiniCadImporter
  PLUGIN_ID      = 'minicad_importer'
  PLUGIN_NAME    = 'MiniCAD Importer'
  PLUGIN_VERSION = '1.1.0'
  PLUGIN_DIR     = File.join(__dir__, PLUGIN_ID)

  unless file_loaded?(__FILE__)
    ext = SketchupExtension.new(
      PLUGIN_NAME,
      File.join(PLUGIN_DIR, 'main')
    )
    ext.description = 'Cầu nối 2 chiều MiniCAD ↔ SketchUp (.skmini.json & .minicad): Nhập & Xuất 3D Solid, Group, Tem 3D, ABF_XE_RANH, ABF_BVE, Cam/Chốt/Mộng/Chỉ cạnh.'
    ext.version     = PLUGIN_VERSION
    ext.copyright   = '2026 MiniCAD / Nhanlv533'
    ext.creator     = 'MiniCAD Team'
    Sketchup.register_extension(ext, true)
    file_loaded(__FILE__)
  end
end
