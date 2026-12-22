# frozen_string_literal: true

module MiniCadImporter
  module CncBuilder
    module_function

    def build_panel_cnc(model, panel_group, solid_data)
      attrs = solid_data['attributes']
      return unless attrs.is_a?(Hash)

      build_grooves(model, panel_group.entities, attrs['cncGrooves'])
      build_holes(model, panel_group.entities, attrs['cncHoles'])
      build_mortises(model, panel_group.entities, attrs['cncMortises'])
      build_edge_bands(model, panel_group.entities, attrs['cncEdgeBands'])
      build_door_swing(model, panel_group.entities, attrs['doorSwing'])
    end

    def abf_group_name(layer_name, idx = nil)
      base = layer_name.to_s.strip
      base = 'ABF_CNC' if base.empty?
      base = "ABF_#{base}" unless base.upcase.start_with?('ABF_')
      idx.nil? ? base : "#{base}_#{idx + 1}"
    end

    # =========================================================================
    # 1. RÃNH CNC (Đặt sát mặt ván 0.0 mm + tên Group bắt đầu bằng ABF_ để ABF Nesting nhận 100%):
    #    - ABF_XE_RANH (isPolyline + points3D): 1 đường polyline zigzag liền mạch
    #    - ABF_BVE (isCenterline / fromPolyline): 1 đường tâm đơn liền mạch
    #    - ABF_RANH (rãnh thường): hình chữ nhật 2D lenMm x widthMm
    # =========================================================================
    def build_grooves(model, panel_entities, grooves)
      return unless grooves.is_a?(Array) && !grooves.empty?

      grooves.each_with_index do |g, idx|
        next unless g.is_a?(Hash)

        layer_name = g['layer'].to_s.strip
        layer_name = 'ABF_RANH' if layer_name.empty?
        tag = GeometryBuilder.ensure_tag(model, layer_name)

        n_v = GeometryBuilder.vec_unit(g['normal'] || [0, 0, 1], [0, 0, 1])
        sub = panel_entities.add_group
        sub.name  = abf_group_name(layer_name, idx)
        sub.layer = tag if tag

        # a) Đường Zigzag liền mạch (ABF_XE_RANH) — nằm sát mặt ván 0.0 mm
        if g['isPolyline'] && g['points3D'].is_a?(Array) && g['points3D'].length >= 2
          pts = []
          g['points3D'].each do |p3|
            next unless p3.is_a?(Array) && p3.length >= 3

            pt = GeometryBuilder.pt_mm(p3)
            pts << pt unless !pts.empty? && pts.last.distance(pt) < 1e-4
          end
          if pts.length >= 2
            edges = sub.entities.add_curve(pts)
            edges = sub.entities.add_edges(pts) if !edges || edges.empty?
            edges.each { |e| e.layer = tag } if tag && edges
          end
          next
        end

        # b) Đường tâm đơn (ABF_BVE hoặc tương thích ngược file v4 fromPolyline) — sát mặt 0.0 mm
        if (g['isCenterline'] || g['fromPolyline']) && g['center'].is_a?(Array) && g['uAxis'].is_a?(Array)
          c_pt = GeometryBuilder.pt_mm(g['center'])
          u_v  = GeometryBuilder.vec_unit(g['uAxis'], [1, 0, 0])
          half = GeometryBuilder.mm((g['lenMm'].to_f > 0 ? g['lenMm'].to_f : 100.0) * 0.5)
          p1   = c_pt.offset(u_v, -half)
          p2   = c_pt.offset(u_v, half)
          edge = sub.entities.add_line(p1, p2)
          edge.layer = tag if tag && edge
          next
        end

        # c) Rãnh bào CNC 2D thông thường (hình chữ nhật lenMm x widthMm) — sát mặt 0.0 mm
        next unless g['center'].is_a?(Array) && g['uAxis'].is_a?(Array) && g['vAxis'].is_a?(Array)

        c_pt = GeometryBuilder.pt_mm(g['center'])
        u_v  = GeometryBuilder.vec_unit(g['uAxis'], [1, 0, 0])
        v_v  = GeometryBuilder.vec_unit(g['vAxis'], [0, 1, 0])
        hl   = GeometryBuilder.mm([g['lenMm'].to_f, 1.0].max * 0.5)
        hw   = GeometryBuilder.mm([g['widthMm'].to_f, 1.0].max * 0.5)

        p0 = c_pt.offset(u_v, -hl).offset(v_v, -hw)
        p1 = c_pt.offset(u_v,  hl).offset(v_v, -hw)
        p2 = c_pt.offset(u_v,  hl).offset(v_v,  hw)
        p3 = c_pt.offset(u_v, -hl).offset(v_v,  hw)
        face = sub.entities.add_face(p0, p1, p2, p3)
        if face && face.valid?
          face.reverse! if face.normal.dot(n_v) < 0
          face.layer = tag if tag
          face.edges.each { |e| e.layer = tag } if tag
          if g['ledSim']
            mat = GeometryBuilder.ensure_color_material(model, 'SX_Ranh_LED', 0xfde047, 0.85)
            face.material = mat
          end
        end
      end
    end

    # =========================================================================
    # 2. LỖ KHOAN CNC (Cam D16, Chốt D5, Bản lề ABF_BLE/ABF_KM, Khử dao ABF_KhuDao)
    # =========================================================================
    def build_holes(model, panel_entities, holes)
      return unless holes.is_a?(Array) && !holes.empty?

      holes.each_with_index do |h, idx|
        next unless h.is_a?(Hash) && h['center'].is_a?(Array) && h['normal'].is_a?(Array)

        h_type = h['type'].to_s
        layer_name = (h['tag'] || h['layer']).to_s.strip
        if layer_name.empty?
          layer_name = case h_type
                       when 'cam'         then 'ABF_CAM_D16'
                       when 'khudao'      then 'ABF_KhuDao'
                       when 'hinge_cup'   then 'ABF_BLE'
                       when 'hinge_pilot' then 'ABF_KM'
                       else 'ABF_CHOT_D5'
                       end
        end

        tag = GeometryBuilder.ensure_tag(model, layer_name)
        n_v = GeometryBuilder.vec_unit(h['normal'], [0, 0, 1])
        c_pt = GeometryBuilder.pt_mm(h['center'])
        r_mm = [h['diaMm'].to_f * 0.5, 1.0].max

        sub = panel_entities.add_group
        sub.name  = abf_group_name(layer_name, idx)
        sub.layer = tag if tag

        edges = sub.entities.add_circle(c_pt, n_v, GeometryBuilder.mm(r_mm), 24)
        next unless edges && !edges.empty?

        edges.each { |e| e.layer = tag } if tag
        face = sub.entities.add_face(edges)
        if face && face.valid?
          face.reverse! if face.normal.dot(n_v) < 0
          face.layer = tag if tag
        end
      end
    end

    # =========================================================================
    # 3. MỘNG ÂM CHÂN CHÓ (ABF_CHAN_CHO — 4 góc tai bán nguyệt khử dao)
    # =========================================================================
    def build_mortises(model, panel_entities, mortises)
      return unless mortises.is_a?(Array) && !mortises.empty?

      mortises.each_with_index do |m, idx|
        next unless m.is_a?(Hash) && m['center'].is_a?(Array) && m['normal'].is_a?(Array) &&
                    m['uAxis'].is_a?(Array) && m['vAxis'].is_a?(Array)

        layer_name = (m['tag'] || m['layer'] || 'ABF_CHAN_CHO').to_s.strip
        layer_name = 'ABF_CHAN_CHO' if layer_name.empty?
        tag = GeometryBuilder.ensure_tag(model, layer_name)

        u_v  = GeometryBuilder.vec_unit(m['uAxis'], [1, 0, 0])
        v_v  = GeometryBuilder.vec_unit(m['vAxis'], [0, 1, 0])
        n_v  = GeometryBuilder.vec_unit(m['normal'], [0, 0, 1])
        c_pt = GeometryBuilder.pt_mm(m['center'])

        len_mm = [m['lenMm'].to_f, 4.0].max
        thk_mm = [m['thkMm'].to_f, 4.0].max
        r_db   = [m['dogboneR'].to_f, 0.0].max

        pts2d = build_dogbone_pts_2d(len_mm, thk_mm, r_db)
        pts3d = pts2d.map do |lx, ly|
          c_pt.offset(u_v, GeometryBuilder.mm(lx)).offset(v_v, GeometryBuilder.mm(ly))
        end

        sub = panel_entities.add_group
        sub.name  = abf_group_name(layer_name, idx)
        sub.layer = tag if tag

        face = sub.entities.add_face(pts3d)
        if face && face.valid?
          face.reverse! if face.normal.dot(n_v) < 0
          face.layer = tag if tag
          face.edges.each { |e| e.layer = tag } if tag
        end
      end
    end

    def build_dogbone_pts_2d(len_mm, thk_mm, r_db)
      hl = len_mm * 0.5
      ht = thk_mm * 0.5
      if r_db <= 0.1 || r_db * 2.1 >= [len_mm, thk_mm].min
        return [[-hl, -ht], [hl, -ht], [hl, ht], [-hl, ht]]
      end

      # 4 góc tai khử dao dọc theo chiều dài (chuẩn Mộng Chân Chó ABF)
      pts = []
      segs = 6
      corners = [
        { cx: -hl + r_db, cy: -ht, a0: Math::PI,       a1: Math::PI * 2.0 },
        { cx:  hl - r_db, cy: -ht, a0: Math::PI,       a1: Math::PI * 2.0 },
        { cx:  hl - r_db, cy:  ht, a0: 0.0,            a1: Math::PI },
        { cx: -hl + r_db, cy:  ht, a0: 0.0,            a1: Math::PI },
      ]

      # Cạnh dưới: trái -> phải
      pts << [-hl, -ht]
      append_arc(pts, corners[0][:cx], corners[0][:cy], r_db, Math::PI, 2.0 * Math::PI, segs)
      append_arc(pts, corners[1][:cx], corners[1][:cy], r_db, Math::PI, 2.0 * Math::PI, segs)
      pts << [hl, -ht]
      # Cạnh phải -> trên
      pts << [hl, ht]
      append_arc(pts, corners[2][:cx], corners[2][:cy], r_db, 0.0, Math::PI, segs)
      append_arc(pts, corners[3][:cx], corners[3][:cy], r_db, 0.0, Math::PI, segs)
      pts << [-hl, ht]
      pts
    end

    def append_arc(pts, cx, cy, r, a0, a1, segs)
      (0..segs).each do |i|
        a = a0 + (a1 - a0) * i.to_f / segs
        x = cx + Math.cos(a) * r
        y = cy + Math.sin(a) * r
        next if !pts.empty? && (pts.last[0] - x).abs < 1e-3 && (pts.last[1] - y).abs < 1e-3

        pts << [x, y]
      end
    end

    # =========================================================================
    # 4. CHỈ DÁN CẠNH (cncEdgeBands)
    # =========================================================================
    def build_edge_bands(model, panel_entities, bands)
      return unless bands.is_a?(Array) && !bands.empty?

      bands.each_with_index do |eb, idx|
        next unless eb.is_a?(Hash) && eb['center'].is_a?(Array) && eb['normal'].is_a?(Array) &&
                    eb['uAxis'].is_a?(Array) && eb['vAxis'].is_a?(Array)

        thk = eb['thkMm'].to_f
        hex = eb['colorHex'].nil? ? (thk <= 0.01 ? 0xef4444 : 0xec4899) : eb['colorHex'].to_i
        tag_name = thk <= 0.01 ? 'ABF_CHAN_DAN_CANH' : format('ABF_CHI_%.1fMM', thk)
        tag = GeometryBuilder.ensure_tag(model, tag_name)
        mat = GeometryBuilder.ensure_color_material(model, "SX_#{tag_name}", hex, 0.92)

        u_v  = GeometryBuilder.vec_unit(eb['uAxis'], [1, 0, 0])
        v_v  = GeometryBuilder.vec_unit(eb['vAxis'], [0, 1, 0])
        n_v  = GeometryBuilder.vec_unit(eb['normal'], [0, 0, 1])
        c_pt = GeometryBuilder.pt_mm(eb['center']).offset(n_v, GeometryBuilder.mm(0.05))
        hl   = GeometryBuilder.mm([eb['lenMm'].to_f, 2.0].max * 0.5)
        hw   = GeometryBuilder.mm([eb['widthMm'].to_f, 2.0].max * 0.5)

        sub = panel_entities.add_group
        sub.name  = abf_group_name(tag_name, idx)
        sub.layer = tag if tag

        p0 = c_pt.offset(u_v, -hl).offset(v_v, -hw)
        p1 = c_pt.offset(u_v,  hl).offset(v_v, -hw)
        p2 = c_pt.offset(u_v,  hl).offset(v_v,  hw)
        p3 = c_pt.offset(u_v, -hl).offset(v_v,  hw)
        face = sub.entities.add_face(p0, p1, p2, p3)
        if face && face.valid?
          face.reverse! if face.normal.dot(n_v) < 0
          face.material = mat if mat
          face.back_material = mat if mat
          face.layer = tag if tag
          face.edges.each { |e| e.layer = tag } if tag
        end
      end
    end

    # =========================================================================
    # 5. HƯỚNG MỞ CÁNH (ABF_MO_CANH)
    # =========================================================================
    def build_door_swing(model, panel_entities, swing)
      return unless swing.is_a?(Hash) && swing['apex'].is_a?(Array) &&
                    swing['corner1'].is_a?(Array) && swing['corner2'].is_a?(Array) &&
                    swing['normal'].is_a?(Array)

      layer_name = swing['layer'].to_s.strip
      layer_name = 'ABF_MO_CANH' if layer_name.empty?
      tag = GeometryBuilder.ensure_tag(model, layer_name)
      n_v = GeometryBuilder.vec_unit(swing['normal'], [0, -1, 0])

      apex = GeometryBuilder.pt_mm(swing['apex']).offset(n_v, GeometryBuilder.mm(0.05))
      c1   = GeometryBuilder.pt_mm(swing['corner1']).offset(n_v, GeometryBuilder.mm(0.05))
      c2   = GeometryBuilder.pt_mm(swing['corner2']).offset(n_v, GeometryBuilder.mm(0.05))

      sub = panel_entities.add_group
      sub.name  = abf_group_name(layer_name)
      sub.layer = tag if tag

      e1 = sub.entities.add_line(apex, c1)
      e2 = sub.entities.add_line(apex, c2)
      e1.layer = tag if tag && e1
      e2.layer = tag if tag && e2
    end
  end
end
