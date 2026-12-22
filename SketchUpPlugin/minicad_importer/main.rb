# frozen_string_literal: true

require 'json'
require_relative 'geometry_builder'
require_relative 'cnc_builder'
require_relative 'label_builder'
require_relative 'exporter'

module MiniCadImporter
  module Main
    module_function

    def import_dialog
      file_path = UI.openpanel(
        'Chọn file MiniCAD (.skmini.json / .minicad)',
        '',
        'MiniCAD Files (*.skmini.json;*.minicad;*.json)|*.skmini.json;*.minicad;*.json||'
      )
      return if file_path.nil? || file_path.empty?

      import_file(file_path)
    end

    def import_file(file_path)
      raw = File.read(file_path, encoding: 'bom|utf-8')
      data = JSON.parse(raw)
      solids = data['solids']
      unless solids.is_a?(Array) && !solids.empty?
        UI.messagebox('File không chứa khối 3D (solids) hợp lệ từ MiniCAD.')
        return false
      end

      model = Sketchup.active_model
      model.start_operation('Nhập từ MiniCAD', true)
      begin
        stats = import_payload(model, data)
        model.commit_operation
        model.active_view.zoom_extents if model.respond_to?(:active_view) && model.active_view
        UI.messagebox(
          "Nhập MiniCAD hoàn tất!\n" \
          "• Tấm 3D: #{stats[:solids]}\n" \
          "• Group tủ: #{stats[:groups]}\n" \
          "• Rãnh CNC / Zigzag: #{stats[:grooves]}\n" \
          "• Lỗ khoan CNC: #{stats[:holes]}\n" \
          "• Mộng Chân Chó: #{stats[:mortises]}\n" \
          "• Tem nhãn 3D: #{stats[:labels]}"
        )
        true
      rescue StandardError => e
        model.abort_operation
        UI.messagebox("Lỗi khi nhập file MiniCAD:\n#{e.message}")
        false
      end
    rescue JSON::ParserError => e
      UI.messagebox("File JSON không hợp lệ:\n#{e.message}")
      false
    rescue StandardError => e
      UI.messagebox("Không đọc được file:\n#{e.message}")
      false
    end

    def import_payload(model, data)
      stats = { solids: 0, groups: 0, grooves: 0, holes: 0, mortises: 0, labels: 0 }

      # 1. Tạo sẵn danh sách Tags/Layers khai báo trong file
      if data['tags'].is_a?(Array)
        data['tags'].each do |entry|
          tag_name = entry.is_a?(Array) ? entry[0].to_s : entry.to_s
          visible  = entry.is_a?(Array) ? (entry[1] != false) : true
          tag = GeometryBuilder.ensure_tag(model, tag_name)
          tag.visible = visible if tag && tag.respond_to?(:visible=)
        end
      end

      # 2. Bản đồ tên Group tủ cha
      group_names = {}
      if data['groups'].is_a?(Array)
        data['groups'].each do |g|
          next unless g.is_a?(Hash) && g['id']

          group_names[g['id'].to_s] = g['name'].to_s
        end
      end

      root_entities = model.active_entities
      parent_groups = {}

      # 3. Dựng từng khối 3D + CNC + Tem nhãn
      data['solids'].each do |s_data|
        next unless s_data.is_a?(Hash)

        gid = s_data['groupId'].to_s.strip
        target_entities = root_entities
        unless gid.empty?
          unless parent_groups.key?(gid)
            pg = root_entities.add_group
            gname = group_names[gid]
            gname = s_data['groupName'].to_s.strip if gname.nil? || gname.empty?
            pg.name = gname.empty? ? gid : gname
            parent_groups[gid] = pg
            stats[:groups] += 1
          end
          target_entities = parent_groups[gid].entities
        end

        panel_grp = GeometryBuilder.build_solid_group(model, target_entities, s_data)
        next unless panel_grp

        stats[:solids] += 1
        attrs = s_data['attributes'].is_a?(Hash) ? s_data['attributes'] : {}
        stats[:grooves]  += attrs['cncGrooves'].length  if attrs['cncGrooves'].is_a?(Array)
        stats[:holes]    += attrs['cncHoles'].length    if attrs['cncHoles'].is_a?(Array)
        stats[:mortises] += attrs['cncMortises'].length if attrs['cncMortises'].is_a?(Array)

        CncBuilder.build_panel_cnc(model, panel_grp, s_data)
        lbl_grp = LabelBuilder.build_panel_label(model, panel_grp, s_data)
        stats[:labels] += 1 if lbl_grp
      end

      stats
    end

    def setup_ui
      return if @ui_loaded

      @ui_loaded = true
      cmd_in = UI::Command.new('Nhập từ MiniCAD (.skmini.json / .minicad)') { import_dialog }
      cmd_in.tooltip = 'Nhập file từ MiniCAD'
      cmd_in.status_bar_text = 'Nhập mô hình 3D, Tem nhãn & trọn bộ CNC (ABF_XE_RANH, ABF_BVE, Cam/Chốt/Mộng) từ MiniCAD.'

      in_svg = File.join(MiniCadImporter::PLUGIN_DIR, 'icons', 'import_minicad.svg')
      in_png = File.join(MiniCadImporter::PLUGIN_DIR, 'icons', 'import_minicad.png')
      in_path = File.exist?(in_svg) ? in_svg : in_png
      if File.exist?(in_path)
        cmd_in.small_icon = in_path
        cmd_in.large_icon = in_path
      end

      cmd_out = UI::Command.new('Xuất sang MiniCAD (.minicad / .skmini.json)') { Exporter.export_dialog }
      cmd_out.tooltip = 'Xuất sang MiniCAD (Đang chọn hoặc toàn bộ)'
      cmd_out.status_bar_text = 'Xuất mô hình 3D (Extrude + Mesh), Group, Vật liệu & dữ liệu ABF/CNC sang MiniCAD.'

      out_svg = File.join(MiniCadImporter::PLUGIN_DIR, 'icons', 'export_minicad.svg')
      out_png = File.join(MiniCadImporter::PLUGIN_DIR, 'icons', 'export_minicad.png')
      out_path = File.exist?(out_svg) ? out_svg : out_png
      if File.exist?(out_path)
        cmd_out.small_icon = out_path
        cmd_out.large_icon = out_path
      end

      menu = UI.menu('Extensions')
      sub = menu.add_submenu('MiniCAD Bridge')
      sub.add_item(cmd_in)
      sub.add_item(cmd_out)

      tb = UI::Toolbar.new('MiniCAD Importer')
      tb.add_item(cmd_in)
      tb.add_item(cmd_out)
      tb.restore
    end
  end

  Main.setup_ui if defined?(Sketchup) && defined?(UI)
end
