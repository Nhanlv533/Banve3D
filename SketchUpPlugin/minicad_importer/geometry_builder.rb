# frozen_string_literal: true

module MiniCadImporter
  module GeometryBuilder
    MM_TO_IN = 1.0 / 25.4

    PRESET_MATERIALS = {
      'carcass'       => { name: 'SX_Van_Thung',   hex: 0xffffff, opacity: 1.0 },
      'door'          => { name: 'SX_Van_Canh',    hex: 0xffffff, opacity: 1.0 },
      'back'          => { name: 'SX_Van_Hau',     hex: 0xffffff, opacity: 1.0 },
      'plinth'        => { name: 'SX_Chan_De',     hex: 0xffffff, opacity: 1.0 },
      'drawer'        => { name: 'SX_Ngan_Keo',    hex: 0xffffff, opacity: 1.0 },
      'default'       => { name: 'Default',        hex: 0xffffff, opacity: 1.0 },
      'wood_ash'      => { name: 'Wood_Ash',       hex: 0xefe6d5, opacity: 1.0 },
      'wood_oak_lt'   => { name: 'Wood_Oak_Light', hex: 0xd9b98b, opacity: 1.0 },
      'wood_oak_md'   => { name: 'Wood_Oak_Honey', hex: 0xc4955a, opacity: 1.0 },
      'wood_teak'     => { name: 'Wood_Teak',      hex: 0xa66e43, opacity: 1.0 },
      'wood_walnut_l' => { name: 'Wood_Walnut_Lt', hex: 0x7c5338, opacity: 1.0 },
      'wood_walnut_d' => { name: 'Wood_Walnut_Dk', hex: 0x4f3424, opacity: 1.0 },
      'wood_ebony'    => { name: 'Wood_Ebony',     hex: 0x2f241f, opacity: 1.0 },
      'mel_white'     => { name: 'Mel_White',      hex: 0xffffff, opacity: 1.0 },
      'mel_cream'     => { name: 'Mel_Cream',      hex: 0xf5efe2, opacity: 1.0 },
      'mel_beige'     => { name: 'Mel_Beige',      hex: 0xdcd3c4, opacity: 1.0 },
      'mel_grey_l'    => { name: 'Mel_Grey_Lt',    hex: 0xcbd5e1, opacity: 1.0 },
      'mel_grey_m'    => { name: 'Mel_Grey_Md',    hex: 0x94a3b8, opacity: 1.0 },
      'mel_anthracite'=> { name: 'Mel_Anthracite', hex: 0x475569, opacity: 1.0 },
      'mel_black'     => { name: 'Mel_Black',      hex: 0x1e293b, opacity: 1.0 },
      'mel_sage'      => { name: 'Mel_Sage',       hex: 0x9fb8a0, opacity: 1.0 },
      'mel_navy'      => { name: 'Mel_Navy',       hex: 0x283e59, opacity: 1.0 },
      'mel_blush'     => { name: 'Mel_Blush',      hex: 0xe8c4c4, opacity: 1.0 },
      'glass_clear'   => { name: 'Glass_Clear',    hex: 0xdbeafe, opacity: 0.35 },
      'glass_blue'    => { name: 'Glass_Blue',     hex: 0x93c5fd, opacity: 0.40 },
      'glass_tea'     => { name: 'Glass_Tea',      hex: 0xa16207, opacity: 0.45 },
      'glass_smoke'   => { name: 'Glass_Smoke',    hex: 0x475569, opacity: 0.50 },
      'glass_frost'   => { name: 'Glass_Frost',    hex: 0xe2e8f0, opacity: 0.72 },
      'mirror'        => { name: 'Mirror',         hex: 0xcbd5e1, opacity: 0.92 },
      'metal_alu'     => { name: 'Metal_Alu',      hex: 0xd1d5db, opacity: 1.0 },
      'metal_champ'   => { name: 'Metal_Champ',    hex: 0xc7b299, opacity: 1.0 },
      'metal_gold'    => { name: 'Metal_Gold',     hex: 0xd4af37, opacity: 1.0 },
      'metal_rose'    => { name: 'Metal_Rose',     hex: 0xc88d7c, opacity: 1.0 },
      'metal_steel'   => { name: 'Metal_Steel',    hex: 0x9ca3af, opacity: 1.0 },
      'metal_black'   => { name: 'Metal_Black',    hex: 0x18181b, opacity: 1.0 },
    }.freeze

    module_function

    def mm(val)
      val.to_f * MM_TO_IN
    end

    def pt_mm(arr)
      Geom::Point3d.new(mm(arr[0]), mm(arr[1]), mm(arr[2]))
    end

    def vec_unit(arr, fallback = [0.0, 0.0, 1.0])
      v = Geom::Vector3d.new(arr[0].to_f, arr[1].to_f, arr[2].to_f)
      return v.normalize if v.length > 1e-6

      Geom::Vector3d.new(fallback[0], fallback[1], fallback[2]).normalize
    end

    def ensure_tag(model, tag_name)
      name = tag_name.to_s.strip
      return nil if name.empty?

      layers = model.layers
      layers[name] || layers.add(name)
    end

    def ensure_material(model, solid_data)
      custom = solid_data['customMaterial']
      key    = solid_data['materialKey'].to_s

      name = nil
      hex  = nil
      op   = 1.0

      if custom.is_a?(Hash) && !custom['hex'].nil?
        hex  = custom['hex'].to_i & 0xffffff
        op   = custom['opacity'].nil? ? 1.0 : custom['opacity'].to_f.clamp(0.05, 1.0)
        name = custom['name'].to_s.strip
        name = format('MC_%06X', hex) if name.empty?
      elsif key.start_with?('color_')
        parts = key.split('_')
        if parts.length >= 3 && parts[2] =~ /\A[0-9a-fA-F]{6}\z/
          hex  = parts[2].to_i(16)
          name = "MC_Color_#{parts[2].upcase}"
        end
      elsif PRESET_MATERIALS.key?(key)
        spec = PRESET_MATERIALS[key]
        name = spec[:name]
        hex  = spec[:hex]
        op   = spec[:opacity]
      end

      return nil if name.nil? || hex.nil?
      return nil if name == 'Default' && hex == 0xffffff && op >= 0.99

      mats = model.materials
      mat  = mats[name]
      unless mat
        mat = mats.add(name)
        r = (hex >> 16) & 0xff
        g = (hex >> 8) & 0xff
        b = hex & 0xff
        mat.color = Sketchup::Color.new(r, g, b)
        mat.alpha = op if op < 0.999
      end
      mat
    end

    def ensure_color_material(model, name, hex, opacity = 1.0)
      mats = model.materials
      mat  = mats[name]
      unless mat
        mat = mats.add(name)
        h = hex.to_i & 0xffffff
        mat.color = Sketchup::Color.new((h >> 16) & 0xff, (h >> 8) & 0xff, h & 0xff)
        mat.alpha = opacity.to_f.clamp(0.05, 1.0) if opacity.to_f < 0.999
      end
      mat
    end

    def panel_display_name(solid_data)
      base_name = solid_data['name'].to_s.strip
      base_name = 'Panel' if base_name.empty?
      pid = solid_data['panelId']
      lbl = solid_data['label']
      if !pid.nil? && lbl.is_a?(Hash) && lbl['enabled'] != false
        "__#{pid}. #{base_name}"
      else
        base_name
      end
    end

    def build_solid_group(model, parent_entities, solid_data)
      grp = parent_entities.add_group
      grp.name = panel_display_name(solid_data)

      tag_name = solid_data['tag'].to_s.strip
      unless tag_name.empty?
        tag = ensure_tag(model, tag_name)
        grp.layer = tag if tag
      end

      mat = ensure_material(model, solid_data)
      grp.material = mat if mat

      geom_type = solid_data['geomType'].to_s
      if geom_type == 'mesh' && solid_data['meshData'].is_a?(Hash)
        build_mesh_geometry(grp, solid_data['meshData'])
      else
        build_extrude_geometry(grp, solid_data)
      end

      grp.hidden = true if solid_data['visible'] == false
      grp.locked = true if solid_data['locked'] == true
      grp
    end

    def build_extrude_geometry(grp, solid_data)
      origin  = solid_data['origin']
      axis_u  = solid_data['axisU']
      axis_v  = solid_data['axisV']
      axis_n  = solid_data['axisN']
      profile = solid_data['profile']
      depth   = solid_data['depth'].to_f

      return false unless origin.is_a?(Array) && profile.is_a?(Array) && profile.length >= 3

      o_pt = pt_mm(origin)
      ex   = vec_unit(axis_u || [1, 0, 0], [1, 0, 0])
      ey   = vec_unit(axis_v || [0, 1, 0], [0, 1, 0])
      n_v  = vec_unit(axis_n || [0, 0, 1], [0, 0, 1])

      # Hệ trục tay phải chuẩn (det = +1) để SketchUp & ABF không bao giờ bị lật / lệch tọa độ
      ez = ex.cross(ey)
      if ez.length < 1e-6
        ref = ex.z.abs < 0.9 ? Geom::Vector3d.new(0, 0, 1) : Geom::Vector3d.new(1, 0, 0)
        ey = ref.cross(ex).normalize
        ez = ex.cross(ey).normalize
      else
        ez = ez.normalize
        ey = ez.cross(ex).normalize
      end

      # Đưa profile về góc cục bộ [min_u, min_v] = [0, 0] để gốc Group trùng góc tấm ván
      raw_2d = []
      profile.each do |p2|
        next unless p2.is_a?(Array) && p2.length >= 2

        raw_2d << [p2[0].to_f, p2[1].to_f]
      end
      return false if raw_2d.length < 3

      min_u = raw_2d.map { |p| p[0] }.min
      min_v = raw_2d.map { |p| p[1] }.min

      # Nếu chiều đùn ngược chiều ez, dịch gốc theo n_v * depth rồi đùn dương along +ez
      t_origin = o_pt.offset(ex, mm(min_u)).offset(ey, mm(min_v))
      extrude_len = depth.abs
      if extrude_len > 0.01 && ez.dot(n_v) < 0
        t_origin = t_origin.offset(n_v, mm(depth))
      elsif depth < -0.01 && ez.dot(n_v) >= 0
        t_origin = t_origin.offset(ez, mm(depth))
      end

      pts = []
      raw_2d.each do |u_mm, v_mm|
        pt = Geom::Point3d.new(mm(u_mm - min_u), mm(v_mm - min_v), 0.0)
        pts << pt unless !pts.empty? && pts.last.distance(pt) < 1e-4
      end
      pts.pop if pts.length >= 2 && pts.first.distance(pts.last) < 1e-4
      return false if pts.length < 3

      entities = grp.entities
      face = entities.add_face(pts)
      return false unless face && face.valid?

      if extrude_len > 0.01
        face.reverse! if face.normal.z < 0
        face.pushpull(mm(extrude_len))
      end

      grp.transform!(Geom::Transformation.axes(t_origin, ex, ey, ez))
      true
    rescue StandardError => e
      warn("[MiniCAD Importer] Extrude error (#{solid_data['name']}): #{e.message}")
      false
    end

    def build_mesh_geometry(grp, mesh_data)
      positions = mesh_data['positions']
      indices   = mesh_data['indices']
      return false unless positions.is_a?(Array) && positions.length >= 9

      v_count = positions.length / 3
      min_x = Float::INFINITY
      min_y = Float::INFINITY
      min_z = Float::INFINITY
      v_count.times do |i|
        x = positions[i * 3].to_f
        y = positions[i * 3 + 1].to_f
        z = positions[i * 3 + 2].to_f
        min_x = x if x < min_x
        min_y = y if y < min_y
        min_z = z if z < min_z
      end

      pm = Geom::PolygonMesh.new
      v_count.times do |i|
        pm.add_point(Geom::Point3d.new(
          mm(positions[i * 3].to_f - min_x),
          mm(positions[i * 3 + 1].to_f - min_y),
          mm(positions[i * 3 + 2].to_f - min_z)
        ))
      end

      if indices.is_a?(Array) && indices.length >= 3
        t_count = indices.length / 3
        t_count.times do |t|
          i0 = indices[t * 3].to_i + 1
          i1 = indices[t * 3 + 1].to_i + 1
          i2 = indices[t * 3 + 2].to_i + 1
          next if i0 == i1 || i1 == i2 || i0 == i2

          pm.add_polygon(i0, i1, i2)
        end
      else
        t_count = v_count / 3
        t_count.times do |t|
          pm.add_polygon(t * 3 + 1, t * 3 + 2, t * 3 + 3)
        end
      end

      entities = grp.entities
      entities.fill_from_mesh(pm, true, 0)
      soften_coplanar_edges(entities)
      grp.transform!(Geom::Transformation.translation(Geom::Vector3d.new(mm(min_x), mm(min_y), mm(min_z))))
      true
    rescue StandardError => e
      warn("[MiniCAD Importer] Mesh error: #{e.message}")
      false
    end

    def soften_coplanar_edges(entities)
      to_erase = []
      entities.grep(Sketchup::Edge).each do |edge|
        faces = edge.faces
        next unless faces.length == 2

        n1 = faces[0].normal
        n2 = faces[1].normal
        if n1.dot(n2) > 0.9999
          to_erase << edge
        elsif n1.dot(n2) > 0.96
          edge.soft = true
          edge.smooth = true
        end
      end
      entities.erase_entities(to_erase) unless to_erase.empty?
    rescue StandardError
      nil
    end
  end
end
