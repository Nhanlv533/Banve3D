# frozen_string_literal: true

module MiniCadImporter
  module LabelBuilder
    TAG_NAME = 'SX_TEM_NHAN'

    module_function

    def build_panel_label(model, panel_group, solid_data)
      lbl = solid_data['label']
      return unless lbl.is_a?(Hash) && lbl['enabled'] != false
      return unless lbl['facePoint'].is_a?(Array) && lbl['faceNormal'].is_a?(Array) &&
                    lbl['axisU'].is_a?(Array) && lbl['axisV'].is_a?(Array)

      tag = GeometryBuilder.ensure_tag(model, TAG_NAME)
      inv_panel = panel_group.transformation.inverse
      n_v = (inv_panel * GeometryBuilder.vec_unit(lbl['faceNormal'], [0, 0, 1])).normalize
      u_v = (inv_panel * GeometryBuilder.vec_unit(lbl['axisU'], [1, 0, 0])).normalize
      v_v = (inv_panel * GeometryBuilder.vec_unit(lbl['axisV'], [0, 1, 0])).normalize
      # Đảm bảo hệ trục tay phải (u x v cùng chiều n)
      v_v = n_v.cross(u_v).normalize if u_v.cross(v_v).dot(n_v) < 0

      origin = (inv_panel * GeometryBuilder.pt_mm(lbl['facePoint'])).offset(n_v, GeometryBuilder.mm(0.25))
      span_u = [lbl['spanU'].to_f, 60.0].max
      span_v = [lbl['spanV'].to_f, 40.0].max

      sub = panel_group.entities.add_group
      sub.name  = TAG_NAME
      sub.layer = tag if tag

      # Dựng trong hệ tọa độ cục bộ phẳng XY rồi transform đúng vị trí & mặt ván
      arrow_len = [[span_u * 0.62, 420.0].min, 45.0].max
      half_len  = arrow_len * 0.5
      diamond_r = [[span_v * 0.14, 24.0].min, 8.0].max
      head_len  = diamond_r * 0.9
      head_w    = diamond_r * 0.65

      ents = sub.entities
      # Thân mũi tên chiều vân
      line_x0 = -half_len + diamond_r * 2.0
      line_x1 = half_len - head_len
      if line_x1 > line_x0 + 2.0
        ents.add_line(
          Geom::Point3d.new(GeometryBuilder.mm(line_x0), 0, 0),
          Geom::Point3d.new(GeometryBuilder.mm(line_x1), 0, 0)
        )
      end

      # Hình thoi chứa số ID bên trái
      dcx = -half_len + diamond_r
      d_pts = [
        Geom::Point3d.new(GeometryBuilder.mm(dcx - diamond_r), 0, 0),
        Geom::Point3d.new(GeometryBuilder.mm(dcx), GeometryBuilder.mm(diamond_r), 0),
        Geom::Point3d.new(GeometryBuilder.mm(dcx + diamond_r), 0, 0),
        Geom::Point3d.new(GeometryBuilder.mm(dcx), GeometryBuilder.mm(-diamond_r), 0),
        Geom::Point3d.new(GeometryBuilder.mm(dcx - diamond_r), 0, 0),
      ]
      ents.add_edges(d_pts)

      # Đầu mũi tên bên phải
      a_pts = [
        Geom::Point3d.new(GeometryBuilder.mm(line_x1), GeometryBuilder.mm(head_w), 0),
        Geom::Point3d.new(GeometryBuilder.mm(half_len), 0, 0),
        Geom::Point3d.new(GeometryBuilder.mm(line_x1), GeometryBuilder.mm(-head_w), 0),
        Geom::Point3d.new(GeometryBuilder.mm(line_x1), GeometryBuilder.mm(head_w), 0),
      ]
      ents.add_edges(a_pts)

      # Chữ ID trong hình thoi & Tên tấm trên thân mũi tên (3D Text phẳng, không đùn dày)
      pid = solid_data['panelId']
      text_h = [[diamond_r * 0.85, 18.0].min, 6.0].max
      unless pid.nil?
        id_grp = ents.add_group
        id_grp.entities.add_3d_text(pid.to_s, TextAlignCenter, 'Arial', false, false, GeometryBuilder.mm(text_h), 0.0, 0.0, false, 0.0)
        bb = id_grp.bounds
        if bb.valid? && !bb.empty?
          dx = GeometryBuilder.mm(dcx) - bb.center.x
          dy = -bb.center.y
          id_grp.transform!(Geom::Transformation.translation(Geom::Vector3d.new(dx, dy, 0)))
        end
        id_grp.explode
      end

      panel_name = solid_data['name'].to_s.strip
      unless panel_name.empty?
        name_grp = ents.add_group
        name_h = [[text_h * 0.9, 16.0].min, 5.5].max
        name_grp.entities.add_3d_text(panel_name, TextAlignCenter, 'Arial', false, false, GeometryBuilder.mm(name_h), 0.0, 0.0, false, 0.0)
        bb = name_grp.bounds
        if bb.valid? && !bb.empty?
          max_text_w = GeometryBuilder.mm([arrow_len - diamond_r * 2.4 - head_len, 20.0].max)
          if bb.width > max_text_w && bb.width > 1e-4
            scale_f = max_text_w / bb.width
            name_grp.transform!(Geom::Transformation.scaling(bb.center, scale_f, scale_f, 1.0))
            bb = name_grp.bounds
          end
          mid_x = GeometryBuilder.mm((line_x0 + line_x1) * 0.5)
          dx = mid_x - bb.center.x
          dy = GeometryBuilder.mm(3.0) - bb.min.y
          name_grp.transform!(Geom::Transformation.translation(Geom::Vector3d.new(dx, dy, 0)))
        end
        name_grp.explode
      end

      ents.each { |e| e.layer = tag if e.respond_to?(:layer=) } if tag

      xform = Geom::Transformation.axes(origin, u_v, v_v, n_v)
      sub.transform!(xform)
      sub
    rescue StandardError => e
      warn("[MiniCAD Importer] Label error (#{solid_data['name']}): #{e.message}")
      nil
    end
  end
end
