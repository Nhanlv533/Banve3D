# frozen_string_literal: true

require 'json'

module MiniCadImporter
  module Exporter
    IN_TO_MM = 25.4

    module_function

    def in_to_mm(val)
      (val.to_f * IN_TO_MM).round(3)
    end

    def pt_to_mm(pt)
      [in_to_mm(pt.x), in_to_mm(pt.y), in_to_mm(pt.z)]
    end

    def vec_to_arr(vec)
      v = vec.length > 1e-9 ? vec.normalize : Geom::Vector3d.new(0, 0, 1)
      [v.x.round(6), v.y.round(6), v.z.round(6)]
    end

    def export_dialog
      model = Sketchup.active_model
      default_name = 'SketchUp_To_MiniCAD.minicad'
      if model.respond_to?(:title) && !model.title.to_s.strip.empty?
        default_name = "#{model.title.to_s.strip}.minicad"
      end

      file_path = UI.savepanel(
        'Xuất sang MiniCAD (.minicad / .skmini.json)',
        '',
        default_name
      )
      return if file_path.nil? || file_path.empty?

      unless file_path.downcase.end_with?('.minicad', '.skmini.json', '.json')
        file_path = "#{file_path}.minicad"
      end

      export_to_file(model, file_path)
    end

    def export_to_file(model, file_path)
      payload, stats = build_payload(model)
      if payload['solids'].empty?
        UI.messagebox('Không tìm thấy tấm 3D (Group / Component có mặt) nào để xuất sang MiniCAD.')
        return false
      end

      File.write(file_path, JSON.pretty_generate(payload), encoding: 'utf-8')
      UI.messagebox(
        "Xuất sang MiniCAD hoàn tất!\n" \
        "• File: #{File.basename(file_path)}\n" \
        "• Tấm 3D: #{stats[:solids]} (Extrude: #{stats[:extrudes]}, Mesh: #{stats[:meshes]})\n" \
        "• Group tủ: #{stats[:groups]}\n" \
        "• Rãnh / Zigzag ABF: #{stats[:grooves]}\n" \
        "• Lỗ khoan ABF: #{stats[:holes]}\n" \
        "• Mộng Chân Chó: #{stats[:mortises]}"
      )
      true
    rescue StandardError => e
      UI.messagebox("Lỗi khi xuất sang MiniCAD:\n#{e.message}")
      false
    end

    def build_payload(model)
      sel = model.respond_to?(:selection) ? model.selection.to_a : []
      roots = sel.empty? ? model.active_entities.to_a : sel

      ctx = {
        solids: [],
        groups: {},
        tags: {},
        solid_seq: 0,
        group_seq: 0,
        stats: { solids: 0, extrudes: 0, meshes: 0, groups: 0, grooves: 0, holes: 0, mortises: 0 },
      }

      if model.respond_to?(:layers)
        model.layers.each do |lay|
          next unless lay && lay.respond_to?(:name)

          ctx[:tags][lay.name.to_s] = lay.respond_to?(:visible?) ? lay.visible? : true
        end
      end

      id_xf = Geom::Transformation.new
      roots.each do |ent|
        walk_entity(ent, id_xf, nil, nil, nil, ctx)
      end

      payload = {
        'format'  => 'SketchUpMini',
        'version' => 3,
        'unit'    => 'mm',
        'savedAt' => Time.now.utc.strftime('%Y-%m-%dT%H:%M:%S.000Z'),
        'groups'  => ctx[:groups].values,
        'tags'    => ctx[:tags].map { |k, v| [k, v] },
        'solids'  => ctx[:solids],
        'guides'  => [],
      }
      [payload, ctx[:stats]]
    end

    def container?(ent)
      ent.is_a?(Sketchup::Group) || ent.is_a?(Sketchup::ComponentInstance)
    end

    def container_entities(ent)
      ent.is_a?(Sketchup::Group) ? ent.entities : ent.definition.entities
    end

    def container_name(ent)
      n = ent.name.to_s.strip
      if n.empty? && ent.is_a?(Sketchup::ComponentInstance) && ent.definition
        n = ent.definition.name.to_s.strip
      end
      n
    end

    def abf_or_label_container?(ent)
      n = container_name(ent).upcase
      lay = ent.layer ? ent.layer.name.to_s.upcase : ''
      n.start_with?('ABF_', 'SX_TEM_NHAN') || lay.start_with?('ABF_', 'SX_TEM_NHAN')
    end

    def walk_entity(ent, parent_xf, group_id, group_name, inherited_mat, ctx)
      return unless container?(ent)
      return if ent.respond_to?(:hidden?) && ent.hidden?
      return if abf_or_label_container?(ent)

      world_xf = parent_xf * ent.transformation
      ents = container_entities(ent)
      faces = ents.grep(Sketchup::Face)
      cur_mat = ent.material || inherited_mat

      if !faces.empty?
        # Đây là 1 tấm ván 3D (có trực tiếp Face + có thể chứa các sub-group ABF_ bên trong)
        solid = extract_solid(ent, ents, faces, world_xf, group_id, group_name, cur_mat, ctx)
        if solid
          ctx[:solids] << solid
          ctx[:stats][:solids] += 1
        end
      end

      # Group / Component cha (VD: Tủ, Giường, Bàn...) hoặc Group con lồng trong Group có mặt
      children = ents.select { |c| container?(c) && !(c.respond_to?(:hidden?) && c.hidden?) && !abf_or_label_container?(c) }
      return if children.empty?

      my_gid = group_id
      my_gname = group_name
      if my_gid.nil?
        ctx[:group_seq] += 1
        my_gid = "grp_skp_#{ctx[:group_seq]}"
        my_gname = container_name(ent)
        my_gname = "Group_#{ctx[:group_seq]}" if my_gname.empty?
        ctx[:groups][my_gid] = { 'id' => my_gid, 'name' => my_gname }
        ctx[:stats][:groups] += 1
      end

      children.each do |child|
        walk_entity(child, world_xf, my_gid, my_gname, cur_mat, ctx)
      end
    end

    def parse_panel_name(raw_name, fallback_idx)
      str = raw_name.to_s.strip
      if str =~ /\A__(\d+)\.\s*(.+)\z/
        return [Regexp.last_match(1).to_i, Regexp.last_match(2).strip]
      end
      [nil, str.empty? ? "Tam_#{fallback_idx}" : str]
    end

    def extract_material_info(mat)
      return ['default', nil] unless mat && mat.respond_to?(:color) && mat.color

      c = mat.color
      hex = ((c.red.to_i & 0xff) << 16) | ((c.green.to_i & 0xff) << 8) | (c.blue.to_i & 0xff)
      op = mat.respond_to?(:alpha) ? mat.alpha.to_f.clamp(0.05, 1.0).round(2) : 1.0
      mname = mat.respond_to?(:display_name) ? mat.display_name.to_s.strip : mat.name.to_s.strip
      mname = format('SKP_%06X', hex) if mname.empty?
      ['custom', { 'name' => mname, 'hex' => hex, 'opacity' => op }]
    end

    def extract_solid(ent, ents, faces, world_xf, group_id, group_name, mat, ctx)
      ctx[:solid_seq] += 1
      pid, clean_name = parse_panel_name(container_name(ent), ctx[:solid_seq])
      tag_name = (ent.layer && ent.layer.name.to_s != 'Layer0') ? ent.layer.name.to_s : 'Untagged'
      ctx[:tags][tag_name] = true unless tag_name == 'Untagged'

      mat_key, custom_mat = extract_material_info(mat || faces.first.material)

      # Thử nhận dạng hình hộp / lăng trụ phẳng (extrude) để chỉnh sửa tiếp trong MiniCAD
      geom = try_extract_extrude(faces, world_xf)
      if geom
        ctx[:stats][:extrudes] += 1
      else
        geom = extract_mesh(faces, world_xf)
        return nil unless geom

        ctx[:stats][:meshes] += 1
      end

      # Đọc ngược các sub-group ABF_ & SX_TEM_NHAN bên trong tấm
      attrs = {}
      label_data = nil
      cnc_grooves = []
      cnc_holes = []
      cnc_mortises = []
      cnc_edge_bands = []
      door_swing = nil

      ents.each do |child|
        next unless container?(child)
        next if child.respond_to?(:hidden?) && child.hidden?
        next unless abf_or_label_container?(child)

        sub_xf = world_xf * child.transformation
        sub_ents = container_entities(child)
        sub_name = container_name(child).upcase
        sub_lay = (child.layer ? child.layer.name.to_s : '').strip
        sub_lay_up = sub_lay.upcase

        if sub_name.start_with?('SX_TEM_NHAN') || sub_lay_up == 'SX_TEM_NHAN'
          label_data = extract_label(sub_ents, sub_xf, geom[:thicknessMm], geom[:spanU], geom[:spanV])
          next
        end

        layer_key = !sub_lay.empty? && sub_lay_up != 'LAYER0' && sub_lay_up != 'UNTAGGED' ? sub_lay : container_name(child)
        layer_up = layer_key.upcase
        ctx[:tags][layer_key] = true unless layer_key.empty?

        if layer_up == 'ABF_XE_RANH' || sub_name.start_with?('ABF_XE_RANH')
          g = extract_polyline_groove(sub_ents, sub_xf, layer_key, container_name(child))
          cnc_grooves << g if g
        elsif layer_up == 'ABF_BVE' || sub_name.start_with?('ABF_BVE')
          g = extract_centerline_groove(sub_ents, sub_xf, layer_key, container_name(child))
          cnc_grooves << g if g
        elsif layer_up == 'ABF_MO_CANH' || sub_name.start_with?('ABF_MO_CANH')
          door_swing = extract_door_swing(sub_ents, sub_xf, layer_key)
        elsif layer_up.include?('CAM') || layer_up.include?('CHOT') || layer_up == 'ABF_BLE' || layer_up == 'ABF_KM' || layer_up == 'ABF_KHUDAO'
          h = extract_hole(sub_ents, sub_xf, layer_key)
          cnc_holes << h if h
        elsif layer_up == 'ABF_CHAN_CHO' || sub_name.start_with?('ABF_CHAN_CHO')
          m = extract_mortise(sub_ents, sub_xf, layer_key)
          cnc_mortises << m if m
        elsif layer_up.start_with?('ABF_CHI_', 'ABF_CHAN_DAN_CANH')
          eb = extract_edge_band(sub_ents, sub_xf, layer_key)
          cnc_edge_bands << eb if eb
        else
          # Mặc định: rãnh bào 2D (ABF_RANH hoặc layer ABF_ tùy chỉnh)
          g = extract_rect_groove(sub_ents, sub_xf, layer_key, container_name(child))
          cnc_grooves << g if g
        end
      end

      unless cnc_grooves.empty?
        attrs['cncGrooves'] = cnc_grooves
        ctx[:stats][:grooves] += cnc_grooves.length
      end
      unless cnc_holes.empty?
        attrs['cncHoles'] = cnc_holes
        ctx[:stats][:holes] += cnc_holes.length
      end
      unless cnc_mortises.empty?
        attrs['cncMortises'] = cnc_mortises
        ctx[:stats][:mortises] += cnc_mortises.length
      end
      attrs['cncEdgeBands'] = cnc_edge_bands unless cnc_edge_bands.empty?
      attrs['doorSwing'] = door_swing if door_swing

      {
        'id'             => "skp_solid_#{ctx[:solid_seq]}",
        'panelId'        => pid,
        'name'           => clean_name,
        'label'          => label_data,
        'groupId'        => group_id,
        'groupName'      => group_name,
        'componentId'    => nil,
        'kind'           => 'carcass',
        'thicknessMm'    => geom[:thicknessMm],
        'tag'            => tag_name,
        'materialKey'    => mat_key,
        'customMaterial' => custom_mat,
        'visible'        => true,
        'locked'         => ent.respond_to?(:locked?) ? ent.locked? : false,
        'attributes'     => attrs,
        'geomType'       => geom[:geomType],
        'origin'         => geom[:origin],
        'axisU'          => geom[:axisU],
        'axisV'          => geom[:axisV],
        'axisN'          => geom[:axisN],
        'profile'        => geom[:profile],
        'depth'          => geom[:depth],
        'meshData'       => geom[:meshData],
      }
    end

    # =========================================================================
    # NHẬN DẠNG KHỐI EXTRUDE PHẲNG (2 mặt đáy song song + các mặt bên vuông góc)
    # - Tính pháp tuyến hình học trực tiếp từ đỉnh thế giới (Newell) -> miễn nhiễm Scale -1 / Mirror / DC co giãn
    # - Đùn đúng chiều base -> opp, chặn lỗ khoét trong (inner loops) và đối chiếu World BBox (< 0.05 mm)
    # =========================================================================
    def try_extract_extrude(faces, world_xf)
      return nil if faces.length < 5 || faces.length > 64

      all_world_pts = []
      face_info = faces.map do |f|
        pts_w = f.outer_loop.vertices.map { |v| world_xf * v.position }
        all_world_pts.concat(pts_w)
        n_w, area = polygon_newell_normal_and_area(pts_w)
        next nil if n_w.nil? || area < 1e-6

        has_holes = f.respond_to?(:loops) && f.loops.length > 1
        { face: f, normal: n_w, pts: pts_w, area: area, has_holes: has_holes }
      end.compact
      return nil if face_info.length < 5

      face_info.sort_by! { |fi| -fi[:area] }
      base = face_info[0]
      return nil if base[:has_holes]

      p0_base = base[:pts].first
      base_n  = base[:normal]
      opp = face_info[1..].find do |fi|
        !fi[:has_holes] &&
          fi[:normal].dot(base_n).abs > 0.999 &&
          (fi[:area] - base[:area]).abs <= [base[:area] * 0.02, 0.01].max &&
          (fi[:pts].first - p0_base).dot(base_n).abs > 1e-3
      end
      return nil unless opp

      # Kiểm tra mọi mặt còn lại đều vuông góc với pháp tuyến đáy
      side_ok = face_info.all? do |fi|
        fi.equal?(base) || fi.equal?(opp) || fi[:normal].dot(base_n).abs < 0.02
      end
      return nil unless side_ok

      # Hướng đùn LUÔN đi từ mặt base TỚI mặt opp (tránh lỗi nhảy lệch 1 chiều dày ±17.5mm!)
      p0_opp   = opp[:pts].first
      signed_d = (p0_opp - p0_base).dot(base_n)
      depth_in = signed_d.abs
      return nil if depth_in < 1e-3

      n_axis = signed_d >= 0 ? base_n : Geom::Vector3d.new(-base_n.x, -base_n.y, -base_n.z)

      # Kiểm tra mọi đỉnh của khối chỉ nằm trên mặt đáy (w ≈ 0) hoặc mặt đối diện (w ≈ depth_in)
      plane_tol = 0.002 # ~0.05 mm
      return nil unless all_world_pts.all? do |p|
        w = (p - p0_base).dot(n_axis)
        w.abs <= plane_tol || (w - depth_in).abs <= plane_tol
      end

      # Tạo hệ trục (u_axis, v_axis, n_axis) tay phải căn theo cạnh dài nhất của profile mặt base
      pts = base[:pts]
      best_edge = nil
      best_len = 0.0
      pts.each_with_index do |a, i|
        b = pts[(i + 1) % pts.length]
        d = b - a
        if d.length > best_len
          best_len = d.length
          best_edge = d
        end
      end
      return nil unless best_edge && best_len > 1e-4

      u_axis = best_edge.normalize
      v_axis = n_axis.cross(u_axis).normalize
      u_axis = v_axis.cross(n_axis).normalize

      o_pt = pts.first
      uvs = pts.map do |p|
        d = p - o_pt
        [d.dot(u_axis), d.dot(v_axis)]
      end
      min_u = uvs.map { |u, _| u }.min
      max_u = uvs.map { |u, _| u }.max
      min_v = uvs.map { |_, v| v }.min
      max_v = uvs.map { |_, v| v }.max

      shifted_o  = o_pt.offset(u_axis, min_u).offset(v_axis, min_v)
      origin_mm  = pt_to_mm(shifted_o)
      axis_u_arr = vec_to_arr(u_axis)
      axis_v_arr = vec_to_arr(v_axis)
      axis_n_arr = vec_to_arr(n_axis)
      profile_mm = uvs.map { |u, v| [in_to_mm(u - min_u), in_to_mm(v - min_v)] }
      depth_mm   = in_to_mm(depth_in)

      # Chốt chặn đối chiếu World BBox (mm): nếu sai lệch > 0.05 mm so với SketchUp -> tự rơi về mesh
      return nil unless extrude_matches_world_bbox?(all_world_pts, origin_mm, axis_u_arr, axis_v_arr, axis_n_arr, profile_mm, depth_mm, 0.05)

      dims_mm = [in_to_mm(max_u - min_u), in_to_mm(max_v - min_v), depth_mm].sort
      {
        geomType:    'extruded',
        origin:      origin_mm,
        axisU:       axis_u_arr,
        axisV:       axis_v_arr,
        axisN:       axis_n_arr,
        profile:     profile_mm,
        depth:       depth_mm,
        thicknessMm: dims_mm[0],
        spanU:       dims_mm[2],
        spanV:       dims_mm[1],
        meshData:    nil,
      }
    rescue StandardError
      nil
    end

    def polygon_newell_normal_and_area(pts)
      return [nil, 0.0] if pts.length < 3

      nx = 0.0; ny = 0.0; nz = 0.0
      n = pts.length
      n.times do |i|
        a = pts[i]
        b = pts[(i + 1) % n]
        nx += (a.y - b.y) * (a.z + b.z)
        ny += (a.z - b.z) * (a.x + b.x)
        nz += (a.x - b.x) * (a.y + b.y)
      end
      v = Geom::Vector3d.new(nx, ny, nz)
      len = v.length
      return [nil, 0.0] if len < 1e-9

      [v.normalize, len * 0.5]
    end

    def extrude_matches_world_bbox?(world_pts_in, origin_mm, au, av, an, profile_mm, depth_mm, tol_mm = 0.05)
      s_min = [Float::INFINITY, Float::INFINITY, Float::INFINITY]
      s_max = [-Float::INFINITY, -Float::INFINITY, -Float::INFINITY]
      world_pts_in.each do |p|
        x = p.x.to_f * IN_TO_MM; y = p.y.to_f * IN_TO_MM; z = p.z.to_f * IN_TO_MM
        s_min[0] = x if x < s_min[0]; s_max[0] = x if x > s_max[0]
        s_min[1] = y if y < s_min[1]; s_max[1] = y if y > s_max[1]
        s_min[2] = z if z < s_min[2]; s_max[2] = z if z > s_max[2]
      end

      r_min = [Float::INFINITY, Float::INFINITY, Float::INFINITY]
      r_max = [-Float::INFINITY, -Float::INFINITY, -Float::INFINITY]
      [0.0, depth_mm].each do |w|
        profile_mm.each do |u, v|
          3.times do |k|
            val = origin_mm[k] + au[k] * u + av[k] * v + an[k] * w
            r_min[k] = val if val < r_min[k]
            r_max[k] = val if val > r_max[k]
          end
        end
      end

      3.times do |k|
        return false if (s_min[k] - r_min[k]).abs > tol_mm
        return false if (s_max[k] - r_max[k]).abs > tol_mm
      end
      true
    end

    def xf_determinant(xf)
      xf.xaxis.cross(xf.yaxis).dot(xf.zaxis)
    rescue StandardError
      1.0
    end

    # =========================================================================
    # XUẤT DẠNG MESH (Cho khối cong / khấu phức tạp / lỗ khoét / Boolean)
    # =========================================================================
    def extract_mesh(faces, world_xf)
      positions = []
      indices = []
      v_offset = 0
      mirrored = xf_determinant(world_xf) < 0.0
      min_x = Float::INFINITY; max_x = -Float::INFINITY
      min_y = Float::INFINITY; max_y = -Float::INFINITY
      min_z = Float::INFINITY; max_z = -Float::INFINITY

      faces.each do |f|
        pm = f.mesh(0)
        next unless pm && pm.count_points >= 3 && pm.count_polygons >= 1

        (1..pm.count_points).each do |pi|
          wp = world_xf * pm.point_at(pi)
          mx = in_to_mm(wp.x); my = in_to_mm(wp.y); mz = in_to_mm(wp.z)
          positions.push(mx, my, mz)
          min_x = mx if mx < min_x; max_x = mx if mx > max_x
          min_y = my if my < min_y; max_y = my if my > max_y
          min_z = mz if mz < min_z; max_z = mz if mz > max_z
        end
        (1..pm.count_polygons).each do |ti|
          tri = pm.polygon_at(ti)
          next unless tri.is_a?(Array) && tri.length >= 3

          i0 = v_offset + tri[0].abs - 1
          i1 = v_offset + tri[1].abs - 1
          i2 = v_offset + tri[2].abs - 1
          if mirrored
            indices.push(i0, i2, i1)
          else
            indices.push(i0, i1, i2)
          end
        end
        v_offset += pm.count_points
      end
      return nil if positions.empty? || indices.empty?

      dims = [(max_x - min_x).abs, (max_y - min_y).abs, (max_z - min_z).abs].sort
      {
        geomType:    'mesh',
        origin:      nil,
        axisU:       nil,
        axisV:       nil,
        axisN:       nil,
        profile:     nil,
        depth:       0,
        thicknessMm: dims[0].round(1),
        spanU:       dims[2].round(1),
        spanV:       dims[1].round(1),
        meshData:    { 'positions' => positions, 'indices' => indices },
      }
    end

    # =========================================================================
    # ĐỌC NGƯỢC CÁC SUB-GROUP ABF_ & SX_TEM_NHAN
    # =========================================================================
    def extract_polyline_groove(sub_ents, sub_xf, layer_key, display_name)
      edges = sub_ents.grep(Sketchup::Edge)
      return nil if edges.empty?

      ordered_pts = order_connected_edges(edges, sub_xf)
      return nil if ordered_pts.length < 2

      pts_mm = ordered_pts.map { |p| pt_to_mm(p) }
      n_w = sub_xf.zaxis.length > 1e-6 ? sub_xf.zaxis.normalize : Geom::Vector3d.new(0, 0, 1)
      u_w = sub_xf.xaxis.length > 1e-6 ? sub_xf.xaxis.normalize : Geom::Vector3d.new(1, 0, 0)
      v_w = n_w.cross(u_w).normalize

      xs = pts_mm.map { |p| p[0] }
      ys = pts_mm.map { |p| p[1] }
      zs = pts_mm.map { |p| p[2] }
      center = [((xs.min + xs.max) * 0.5).round(3), ((ys.min + ys.max) * 0.5).round(3), ((zs.min + zs.max) * 0.5).round(3)]

      {
        'layer'       => layer_key,
        'instance'    => layer_key,
        'displayName' => display_name,
        'center'      => center,
        'normal'      => vec_to_arr(n_w),
        'uAxis'       => vec_to_arr(u_w),
        'vAxis'       => vec_to_arr(v_w),
        'lenMm'       => [((xs.max - xs.min).abs), ((ys.max - ys.min).abs), ((zs.max - zs.min).abs)].max.round(2),
        'widthMm'     => 5.0,
        'isPolyline'  => true,
        'points3D'    => pts_mm,
      }
    end

    def order_connected_edges(edges, sub_xf)
      # Ghép chuỗi cạnh nối tiếp theo đầu/cuối (từ 1 điểm bậc 1 nếu có)
      adj = Hash.new { |h, k| h[k] = [] }
      pts_map = {}
      key_of = ->(pt) { "#{pt.x.round(4)}_#{pt.y.round(4)}_#{pt.z.round(4)}" }

      edges.each do |e|
        p1 = sub_xf * e.start.position
        p2 = sub_xf * e.end.position
        k1 = key_of.call(p1)
        k2 = key_of.call(p2)
        next if k1 == k2

        pts_map[k1] ||= p1
        pts_map[k2] ||= p2
        adj[k1] << k2
        adj[k2] << k1
      end
      return [] if pts_map.empty?

      start_k = adj.keys.find { |k| adj[k].length == 1 } || adj.keys.first
      visited_edges = {}
      chain = [pts_map[start_k]]
      cur = start_k

      loop do
        nxt = adj[cur].find do |nb|
          ek = cur < nb ? "#{cur}|#{nb}" : "#{nb}|#{cur}"
          !visited_edges[ek]
        end
        break unless nxt

        ek = cur < nxt ? "#{cur}|#{nxt}" : "#{nxt}|#{cur}"
        visited_edges[ek] = true
        chain << pts_map[nxt]
        cur = nxt
      end
      chain
    end

    def extract_centerline_groove(sub_ents, sub_xf, layer_key, display_name)
      edges = sub_ents.grep(Sketchup::Edge)
      return nil if edges.empty?

      p1 = sub_xf * edges.first.start.position
      p2 = sub_xf * edges.last.end.position
      d = p2 - p1
      return nil if d.length < 1e-4

      n_w = sub_xf.zaxis.length > 1e-6 ? sub_xf.zaxis.normalize : Geom::Vector3d.new(0, 0, 1)
      u_w = d.normalize
      v_w = n_w.cross(u_w).normalize
      mid = Geom::Point3d.linear_combination(0.5, p1, 0.5, p2)

      {
        'layer'        => layer_key,
        'instance'     => layer_key,
        'displayName'  => display_name,
        'center'       => pt_to_mm(mid),
        'normal'       => vec_to_arr(n_w),
        'uAxis'        => vec_to_arr(u_w),
        'vAxis'        => vec_to_arr(v_w),
        'lenMm'        => in_to_mm(d.length),
        'widthMm'      => 5.0,
        'isCenterline' => true,
      }
    end

    def extract_face_rect(sub_ents, sub_xf)
      faces = sub_ents.grep(Sketchup::Face)
      return nil if faces.empty?

      f = faces.first
      n_w = (sub_xf * f.normal).normalize
      pts = f.outer_loop.vertices.map { |v| sub_xf * v.position }
      return nil if pts.length < 3

      u_w = sub_xf.xaxis.length > 1e-6 && sub_xf.xaxis.cross(n_w).length > 1e-4 ? sub_xf.xaxis.normalize : (pts[1] - pts[0]).normalize
      v_w = n_w.cross(u_w).normalize
      u_w = v_w.cross(n_w).normalize

      o = pts.first
      us = pts.map { |p| (p - o).dot(u_w) }
      vs = pts.map { |p| (p - o).dot(v_w) }
      center = o.offset(u_w, (us.min + us.max) * 0.5).offset(v_w, (vs.min + vs.max) * 0.5)
      {
        center: pt_to_mm(center),
        normal: vec_to_arr(n_w),
        uAxis:  vec_to_arr(u_w),
        vAxis:  vec_to_arr(v_w),
        lenMm:  in_to_mm(us.max - us.min),
        widMm:  in_to_mm(vs.max - vs.min),
      }
    end

    def extract_rect_groove(sub_ents, sub_xf, layer_key, display_name)
      r = extract_face_rect(sub_ents, sub_xf)
      return nil unless r

      {
        'layer'       => layer_key,
        'instance'    => layer_key,
        'displayName' => display_name,
        'center'      => r[:center],
        'normal'      => r[:normal],
        'uAxis'       => r[:uAxis],
        'vAxis'       => r[:vAxis],
        'lenMm'       => r[:lenMm],
        'widthMm'     => r[:widMm],
      }
    end

    def extract_hole(sub_ents, sub_xf, layer_key)
      r = extract_face_rect(sub_ents, sub_xf)
      return nil unless r

      lu = layer_key.upcase
      h_type = if lu.include?('CAM') then 'cam'
               elsif lu == 'ABF_KHUDAO' then 'khudao'
               elsif lu == 'ABF_BLE' then 'hinge_cup'
               elsif lu == 'ABF_KM' then 'hinge_pilot'
               else 'chot'
               end
      {
        'type'   => h_type,
        'tag'    => layer_key,
        'layer'  => layer_key,
        'center' => r[:center],
        'normal' => r[:normal],
        'diaMm'  => ((r[:lenMm] + r[:widMm]) * 0.5).round(2),
      }
    end

    def extract_mortise(sub_ents, sub_xf, layer_key)
      r = extract_face_rect(sub_ents, sub_xf)
      return nil unless r

      {
        'tag'      => layer_key,
        'layer'    => layer_key,
        'center'   => r[:center],
        'normal'   => r[:normal],
        'uAxis'    => r[:uAxis],
        'vAxis'    => r[:vAxis],
        'lenMm'    => [r[:lenMm], r[:widMm]].max,
        'thkMm'    => [r[:lenMm], r[:widMm]].min,
        'dogboneR' => 2.5,
      }
    end

    def extract_edge_band(sub_ents, sub_xf, layer_key)
      r = extract_face_rect(sub_ents, sub_xf)
      return nil unless r

      thk = layer_key.upcase.include?('CHAN_DAN_CANH') ? 0.0 : (layer_key[/(\d+(?:\.\d+)?)/, 1]&.to_f || 1.0)
      {
        'normal'   => r[:normal],
        'thkMm'    => thk,
        'colorHex' => thk <= 0.01 ? 0xef4444 : 0xec4899,
        'center'   => r[:center],
        'uAxis'    => r[:uAxis],
        'vAxis'    => r[:vAxis],
        'lenMm'    => r[:lenMm],
        'widthMm'  => r[:widMm],
      }
    end

    def extract_door_swing(sub_ents, sub_xf, layer_key)
      edges = sub_ents.grep(Sketchup::Edge)
      return nil if edges.length < 2

      n_w = sub_xf.zaxis.length > 1e-6 ? sub_xf.zaxis.normalize : Geom::Vector3d.new(0, -1, 0)
      p_a = sub_xf * edges[0].start.position
      p_b = sub_xf * edges[0].end.position
      p_c = sub_xf * edges[1].end.position
      {
        'layer'   => layer_key,
        'apex'    => pt_to_mm(p_a),
        'corner1' => pt_to_mm(p_b),
        'corner2' => pt_to_mm(p_c),
        'normal'  => vec_to_arr(n_w),
      }
    end

    def extract_label(_sub_ents, sub_xf, thk_mm, span_u, span_v)
      {
        'enabled'    => true,
        'facePoint'  => pt_to_mm(sub_xf.origin),
        'faceNormal' => vec_to_arr(sub_xf.zaxis),
        'axisU'      => vec_to_arr(sub_xf.xaxis),
        'axisV'      => vec_to_arr(sub_xf.yaxis),
        'spanU'      => span_u || 200.0,
        'spanV'      => span_v || 100.0,
        'lengthMm'   => span_u || 200.0,
        'widthMm'    => span_v || 100.0,
        'thkMm'      => thk_mm || 17.5,
      }
    end
  end
end
