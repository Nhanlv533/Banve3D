# frozen_string_literal: true

module MiniCadImporter
  module CncBuilder
    module_function

    def build_panel_cnc(model, panel_group, solid_data)
      attrs = solid_data['attributes']
      return unless attrs.is_a?(Hash)

      inv_panel = panel_group.transformation.inverse
      build_grooves(model, panel_group.entities, inv_panel, attrs['cncGrooves'])
      build_holes(model, panel_group.entities, inv_panel, attrs['cncHoles'])
      build_mortises(model, panel_group.entities, inv_panel, attrs['cncMortises'])
      build_edge_bands(model, panel_group.entities, inv_panel, attrs['cncEdgeBands'])
      build_door_swing(model, panel_group.entities, inv_panel, attrs['doorSwing'])
    end

    def abf_group_name(layer_name, idx = nil)
      base = layer_name.to_s.strip
      base = 'ABF_CNC' if base.empty?
      base = "ABF_#{base}" unless base.upcase.start_with?('ABF_')
      idx.nil? ? base : "#{base}_#{idx + 1}"
    end

    def to_local_pt(inv_panel, arr_mm)
      inv_panel * GeometryBuilder.pt_mm(arr_mm)
    end

    def to_local_vec(inv_panel, arr, fallback = [0, 0, 1])
      w = GeometryBuilder.vec_unit(arr, fallback)
      v = inv_panel * w
      v.length > 1e-6 ? v.normalize : Geom::Vector3d.new(fallback[0], fallback[1], fallback[2]).normalize
    end

    # Tạo hệ trục tay phải (su, sv, sn) trên bề mặt tấm trong không gian cục bộ của panel_group
    def build_face_axes(local_n, local_u = nil)
      sn = local_n.normalize
      su = if local_u && local_u.length > 1e-6 && local_u.cross(sn).length > 1e-4
             local_u.normalize
           else
             ref = sn.z.abs < 0.9 ? Geom::Vector3d.new(0, 0, 1) : Geom::Vector3d.new(1, 0, 0)
             ref.cross(sn).normalize
           end
      sv = sn.cross(su).normalize
      su = sv.cross(sn).normalize
      [su, sv, sn]
    end

    # =========================================================================
    # 1. RÃNH CNC (Hệ tọa độ cục bộ chuẩn ABF — gốc sub-group nằm đúng trên mặt ván, z = 0):
    #    - ABF_XE_RANH (isPolyline + points3D): 1 đường polyline zigzag liền mạch
    #    - ABF_BVE (isCenterline / fromPolyline): 1 đường tâm đơn liền mạch
    #    - ABF_RANH (rãnh thường): hình chữ nhật 2D lenMm x widthMm
    # =========================================================================
    def build_grooves(model, panel_entities, inv_panel, grooves)
      return unless grooves.is_a?(Array) && !grooves.empty?

      grooves.each_with_index do |g, idx|
        next unless g.is_a?(Hash)

        layer_name = g['layer'].to_s.strip
        layer_name = 'ABF_RANH' if layer_name.empty?
        tag = GeometryBuilder.ensure_tag(model, layer_name)

        n_loc = to_local_vec(inv_panel, g['normal'] || [0, 0, 1], [0, 0, 1])
        u_hint = g['uAxis'].is_a?(Array) ? to_local_vec(inv_panel, g['uAxis'], [1, 0, 0]) : nil
        su, sv, sn = build_face_axes(n_loc, u_hint)

        sub = panel_entities.add_group
        sub.name  = abf_group_name(layer_name, idx)
        sub.layer = tag if tag

        # a) Đường Zigzag liền mạch (ABF_XE_RANH) — vẽ trong mặt phẳng cục bộ z = 0 của sub-group
        if g['isPolyline'] && g['points3D'].is_a?(Array) && g['points3D'].length >= 2
          local_pts = []
          g['points3D'].each do |p3|
            next unless p3.is_a?(Array) && p3.length >= 3

            pt = to_local_pt(inv_panel, p3)
            local_pts << pt unless !local_pts.empty? && local_pts.last.distance(pt) < 1e-4
          end
          next if local_pts.length < 2

          sub_origin = local_pts.first
          sub_xform  = Geom::Transformation.axes(sub_origin, su, sv, sn)
          inv_sub    = sub_xform.inverse
          flat_pts   = local_pts.map do |pt|
            lp = inv_sub * pt
            Geom::Point3d.new(lp.x, lp.y, 0.0)
          end

          edges = sub.entities.add_curve(flat_pts)
          edges = sub.entities.add_edges(flat_pts) if !edges || edges.empty?
          edges.each { |e| e.layer = tag } if tag && edges
          sub.transform!(sub_xform)
          next
        end

        # b) Đường tâm đơn (ABF_BVE hoặc tương thích ngược file v4 fromPolyline)
        if (g['isCenterline'] || g['fromPolyline']) && g['center'].is_a?(Array) && g['uAxis'].is_a?(Array)
          c_loc = to_local_pt(inv_panel, g['center'])
          half  = GeometryBuilder.mm((g['lenMm'].to_f > 0 ? g['lenMm'].to_f : 100.0) * 0.5)
          sub_xform = Geom::Transformation.axes(c_loc, su, sv, sn)
          edge = sub.entities.add_line(
            Geom::Point3d.new(-half, 0.0, 0.0),
            Geom::Point3d.new(half, 0.0, 0.0)
          )
          edge.layer = tag if tag && edge
          sub.transform!(sub_xform)
          next
        end

        # c) Rãnh bào CNC 2D thông thường (hình chữ nhật lenMm x widthMm)
        next unless g['center'].is_a?(Array) && g['uAxis'].is_a?(Array) && g['vAxis'].is_a?(Array)

        c_loc = to_local_pt(inv_panel, g['center'])
        hl = GeometryBuilder.mm([g['lenMm'].to_f, 1.0].max * 0.5)
        hw = GeometryBuilder.mm([g['widthMm'].to_f, 1.0].max * 0.5)
        sub_xform = Geom::Transformation.axes(c_loc, su, sv, sn)

        face = sub.entities.add_face(
          Geom::Point3d.new(-hl, -hw, 0.0),
          Geom::Point3d.new(hl, -hw, 0.0),
          Geom::Point3d.new(hl, hw, 0.0),
          Geom::Point3d.new(-hl, hw, 0.0)
        )
        if face && face.valid?
          face.reverse! if face.normal.z < 0
          face.layer = tag if tag
          face.edges.each { |e| e.layer = tag } if tag
          if g['ledSim']
            mat = GeometryBuilder.ensure_color_material(model, 'SX_Ranh_LED', 0xfde047, 0.85)
            face.material = mat
          end
        end
        sub.transform!(sub_xform)
      end
    end

    # =========================================================================
    # 2. LỖ KHOAN CNC (Cam D16, Chốt D5, Bản lề ABF_BLE/ABF_KM, Khử dao ABF_KhuDao)
    # =========================================================================
    def build_holes(model, panel_entities, inv_panel, holes)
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

        tag   = GeometryBuilder.ensure_tag(model, layer_name)
        n_loc = to_local_vec(inv_panel, h['normal'], [0, 0, 1])
        c_loc = to_local_pt(inv_panel, h['center'])
        su, sv, sn = build_face_axes(n_loc)
        r_mm  = [h['diaMm'].to_f * 0.5, 1.0].max

        sub = panel_entities.add_group
        sub.name  = abf_group_name(layer_name, idx)
        sub.layer = tag if tag

        edges = sub.entities.add_circle(Geom::Point3d.new(0, 0, 0), Geom::Vector3d.new(0, 0, 1), GeometryBuilder.mm(r_mm), 24)
        next unless edges && !edges.empty?

        edges.each { |e| e.layer = tag } if tag
        face = sub.entities.add_face(edges)
        if face && face.valid?
          face.reverse! if face.normal.z < 0
          face.layer = tag if tag
        end
        sub.transform!(Geom::Transformation.axes(c_loc, su, sv, sn))
      end
    end

    # =========================================================================
    # 3. MỘNG ÂM CHÂN CHÓ (ABF_CHAN_CHO — 4 góc tai bán nguyệt khử dao)
    # =========================================================================
    def build_mortises(model, panel_entities, inv_panel, mortises)
      return unless mortises.is_a?(Array) && !mortises.empty?

      mortises.each_with_index do |m, idx|
        next unless m.is_a?(Hash) && m['center'].is_a?(Array) && m['normal'].is_a?(Array) &&
                    m['uAxis'].is_a?(Array) && m['vAxis'].is_a?(Array)

        layer_name = (m['tag'] || m['layer'] || 'ABF_CHAN_CHO').to_s.strip
        layer_name = 'ABF_CHAN_CHO' if layer_name.empty?
        tag = GeometryBuilder.ensure_tag(model, layer_name)

        n_loc = to_local_vec(inv_panel, m['normal'], [0, 0, 1])
        u_loc = to_local_vec(inv_panel, m['uAxis'], [1, 0, 0])
        c_loc = to_local_pt(inv_panel, m['center'])
        su, sv, sn = build_face_axes(n_loc, u_loc)

        len_mm = [m['lenMm'].to_f, 4.0].max
        thk_mm = [m['thkMm'].to_f, 4.0].max
        r_db   = [m['dogboneR'].to_f, 0.0].max

        pts2d = build_dogbone_pts_2d(len_mm, thk_mm, r_db)
        pts3d = pts2d.map { |lx, ly| Geom::Point3d.new(GeometryBuilder.mm(lx), GeometryBuilder.mm(ly), 0.0) }

        sub = panel_entities.add_group
        sub.name  = abf_group_name(layer_name, idx)
        sub.layer = tag if tag

        face = sub.entities.add_face(pts3d)
        if face && face.valid?
          face.reverse! if face.normal.z < 0
          face.layer = tag if tag
          face.edges.each { |e| e.layer = tag } if tag
        end
        sub.transform!(Geom::Transformation.axes(c_loc, su, sv, sn))
      end
    end

    def build_dogbone_pts_2d(len_mm, thk_mm, r_db)
      hl = len_mm * 0.5
      ht = thk_mm * 0.5
      if r_db <= 0.1 || r_db * 2.1 >= [len_mm, thk_mm].min
        return [[-hl, -ht], [hl, -ht], [hl, ht], [-hl, ht]]
      end

      pts = []
      segs = 6
      corners = [
        { cx: -hl + r_db, cy: -ht },
        { cx:  hl - r_db, cy: -ht },
        { cx:  hl - r_db, cy:  ht },
        { cx: -hl + r_db, cy:  ht },
      ]

      pts << [-hl, -ht]
      append_arc(pts, corners[0][:cx], corners[0][:cy], r_db, Math::PI, 2.0 * Math::PI, segs)
      append_arc(pts, corners[1][:cx], corners[1][:cy], r_db, Math::PI, 2.0 * Math::PI, segs)
      pts << [hl, -ht]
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
    def build_edge_bands(model, panel_entities, inv_panel, bands)
      return unless bands.is_a?(Array) && !bands.empty?

      bands.each_with_index do |eb, idx|
        next unless eb.is_a?(Hash) && eb['center'].is_a?(Array) && eb['normal'].is_a?(Array) &&
                    eb['uAxis'].is_a?(Array) && eb['vAxis'].is_a?(Array)

        thk = eb['thkMm'].to_f
        hex = eb['colorHex'].nil? ? (thk <= 0.01 ? 0xef4444 : 0xec4899) : eb['colorHex'].to_i
        tag_name = thk <= 0.01 ? 'ABF_CHAN_DAN_CANH' : format('ABF_CHI_%.1fMM', thk)
        tag = GeometryBuilder.ensure_tag(model, tag_name)
        mat = GeometryBuilder.ensure_color_material(model, "SX_#{tag_name}", hex, 0.92)

        n_loc = to_local_vec(inv_panel, eb['normal'], [0, 0, 1])
        u_loc = to_local_vec(inv_panel, eb['uAxis'], [1, 0, 0])
        su, sv, sn = build_face_axes(n_loc, u_loc)
        c_loc = to_local_pt(inv_panel, eb['center']).offset(sn, GeometryBuilder.mm(0.05))
        hl    = GeometryBuilder.mm([eb['lenMm'].to_f, 2.0].max * 0.5)
        hw    = GeometryBuilder.mm([eb['widthMm'].to_f, 2.0].max * 0.5)

        sub = panel_entities.add_group
        sub.name  = abf_group_name(tag_name, idx)
        sub.layer = tag if tag

        face = sub.entities.add_face(
          Geom::Point3d.new(-hl, -hw, 0.0),
          Geom::Point3d.new(hl, -hw, 0.0),
          Geom::Point3d.new(hl, hw, 0.0),
          Geom::Point3d.new(-hl, hw, 0.0)
        )
        if face && face.valid?
          face.reverse! if face.normal.z < 0
          face.material = mat if mat
          face.back_material = mat if mat
          face.layer = tag if tag
          face.edges.each { |e| e.layer = tag } if tag
        end
        sub.transform!(Geom::Transformation.axes(c_loc, su, sv, sn))
      end
    end

    # =========================================================================
    # 5. HƯỚNG MỞ CÁNH (ABF_MO_CANH)
    # =========================================================================
    def build_door_swing(model, panel_entities, inv_panel, swing)
      return unless swing.is_a?(Hash) && swing['apex'].is_a?(Array) &&
                    swing['corner1'].is_a?(Array) && swing['corner2'].is_a?(Array) &&
                    swing['normal'].is_a?(Array)

      layer_name = swing['layer'].to_s.strip
      layer_name = 'ABF_MO_CANH' if layer_name.empty?
      tag   = GeometryBuilder.ensure_tag(model, layer_name)
      n_loc = to_local_vec(inv_panel, swing['normal'], [0, -1, 0])
      su, sv, sn = build_face_axes(n_loc)

      apex_loc = to_local_pt(inv_panel, swing['apex']).offset(sn, GeometryBuilder.mm(0.05))
      c1_loc   = to_local_pt(inv_panel, swing['corner1']).offset(sn, GeometryBuilder.mm(0.05))
      c2_loc   = to_local_pt(inv_panel, swing['corner2']).offset(sn, GeometryBuilder.mm(0.05))

      sub_xform = Geom::Transformation.axes(apex_loc, su, sv, sn)
      inv_sub   = sub_xform.inverse
      p_apex = Geom::Point3d.new(0, 0, 0)
      p_c1   = inv_sub * c1_loc
      p_c2   = inv_sub * c2_loc

      sub = panel_entities.add_group
      sub.name  = abf_group_name(layer_name)
      sub.layer = tag if tag

      e1 = sub.entities.add_line(p_apex, Geom::Point3d.new(p_c1.x, p_c1.y, 0.0))
      e2 = sub.entities.add_line(p_apex, Geom::Point3d.new(p_c2.x, p_c2.y, 0.0))
      e1.layer = tag if tag && e1
      e2.layer = tag if tag && e2
      sub.transform!(sub_xform)
    end
  end
end
