"""Stone blocks and baking helpers shared by the Blender scripts. Blender axes: z up, viewer at -y."""
import bpy
import numpy as np

# The six faces of a box as (normal axis, sign, u axis, v axis).
FACES = ((1, -1, 0, 2), (1, 1, 0, 2), (0, -1, 1, 2), (0, 1, 1, 2), (2, 1, 0, 1), (2, -1, 0, 1))


class Block:
    """A worn stone block. `turn` rotates it around z in quarter turns; its outer face looks to local -y."""

    def __init__(self, centre, size, turn=0, kind=0.0):
        self.centre, self.size, self.turn, self.kind = np.array(centre, float), np.array(size, float), turn, kind

    def to_world(self, points):
        angle = self.turn * np.pi / 2
        c, s = round(np.cos(angle)), round(np.sin(angle))
        return points @ np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]]) + self.centre

    def outward(self):
        angle = self.turn * np.pi / 2
        return np.array([np.sin(angle), -np.cos(angle), 0.0])


def face_grid(half, axis, sign, u, v, radius):
    """A 4 x 4 grid of points over one face, rounded towards the edges."""
    def ticks(extent):
        return np.array([-extent, -extent + radius, extent - radius, extent])

    vs, us = np.meshgrid(ticks(half[v]), ticks(half[u]), indexing="ij")
    points = np.zeros((16, 3))
    points[:, u], points[:, v], points[:, axis] = us.ravel(), vs.ravel(), sign * half[axis]
    core = np.clip(points, -(half - radius), half - radius)
    direction = points - core
    length = np.linalg.norm(direction, axis=1, keepdims=True)
    return core + direction / np.maximum(length, 1e-9) * radius


def wear(points, seed, amount):
    """Nudges points with smooth pseudo-noise, equal for equal points so faces stay joined."""
    rng = np.random.default_rng(seed)
    offset = np.zeros_like(points)
    for frequency, gain in ((1.7, 1.0), (4.3, 0.55)):
        waves = rng.normal(size=(3, 3)) * frequency
        phase = rng.uniform(0, 6.28, 3)
        offset += np.sin(points @ waves.T + phase) * gain
    return points + offset * amount


class ShelfPacker:
    """Places rectangles in rows, tallest first. Returns top-left corners in pixels."""

    @staticmethod
    def pack(sizes, width, margin):
        order = np.argsort(-sizes[:, 1])
        spots, x, y, row = np.zeros((len(sizes), 2)), margin, margin, 0
        for index in order:
            w, h = sizes[index]
            if x + w + margin > width:
                x, y, row = margin, y + row + margin, 0
            spots[index] = (x, y)
            x, row = x + w + margin, max(row, h)
        return spots, y + row + margin


def build_blocks(blocks, resolution, radius=0.055, amount=0.011, margin=4):
    """Merges blocks into arrays with one shared lightmap layout."""
    grids, sizes, owners, densities = [], [], [], []
    for number, block in enumerate(blocks):
        half = block.size / 2
        edge = min(radius, half.min() * 0.6)
        for face, (axis, sign, u, v) in enumerate(FACES):
            grids.append(block.to_world(wear(face_grid(half, axis, sign, u, v, edge), number, amount)))
            sizes.append((block.size[u], block.size[v]))
            owners.append(number)
            densities.append(0.3 if face in (1, 5) else 1.0)
    sizes, densities = np.array(sizes), np.array(densities)[:, None]
    low, high = 5.0, 400.0
    for _ in range(40):
        density = (low + high) / 2
        _, used = ShelfPacker.pack(np.ceil(sizes * density * densities), resolution, margin)
        low, high = (density, high) if used <= resolution else (low, density)
    pixels = np.ceil(sizes * low * densities)
    spots, _ = ShelfPacker.pack(pixels, resolution, margin)

    vertices, uvs, quads, centres, outward, kinds = [], [], [], [], [], []
    for index, grid in enumerate(grids):
        block, (axis, sign, u, v) = blocks[owners[index]], FACES[index % 6]
        half, edge = block.size / 2, min(radius, (block.size / 2).min() * 0.6)
        tu = np.array([0, edge, block.size[u] - edge, block.size[u]]) / block.size[u]
        tv = np.array([0, edge, block.size[v] - edge, block.size[v]]) / block.size[v]
        gv, gu = np.meshgrid(tv, tu, indexing="ij")
        base = len(vertices) * 16
        vertices.append(grid)
        uvs.append((np.stack((gu, gv), -1).reshape(-1, 2) * (pixels[index] - 1) + spots[index] + 0.5) / resolution)
        flip = np.cross(np.eye(3)[u], np.eye(3)[v])[axis] * sign < 0
        for row in range(3):
            for col in range(3):
                quad = [base + row * 4 + col, base + row * 4 + col + 1, base + row * 4 + col + 5, base + row * 4 + col + 4]
                quads.append(quad[::-1] if flip else quad)
        centres.append(np.tile(block.centre, (16, 1)))
        outward.append(np.tile(block.outward(), (16, 1)))
        kinds.append(np.full(16, block.kind))
    print(f"blocks {len(blocks)}, {low:.0f} px per metre")
    return dict(
        position=np.concatenate(vertices), uv=np.concatenate(uvs), quads=np.array(quads),
        centre=np.concatenate(centres), outward=np.concatenate(outward), kind=np.concatenate(kinds),
    )


def make_mesh(name, vertices, faces, uv=None, material=None, smooth=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(np.asarray(vertices).tolist(), [], np.asarray(faces).tolist())
    if uv is not None:
        layer = mesh.uv_layers.new(name="bake")
        loops = np.empty(len(mesh.loops), dtype=np.int32)
        mesh.loops.foreach_get("vertex_index", loops)
        layer.data.foreach_set("uv", np.asarray(uv)[loops].astype("f4").ravel())
    if smooth:
        mesh.polygons.foreach_set("use_smooth", np.ones(len(mesh.polygons), dtype=bool))
    if material:
        mesh.materials.append(material)
    mesh.update()
    item = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(item)
    return item


def vertex_normals(item):
    normals = np.empty(len(item.data.vertices) * 3, dtype=np.float32)
    item.data.vertex_normals.foreach_get("vector", normals)
    return normals.reshape(-1, 3)


def stone_material(name, scale=1.0, bump=0.35, tone=(0.32, 0.62), grain=9.0, cracked=True):
    """Matte stone: mottled tone, pores and hairline cracks. Everything ends up baked."""
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    shader = nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = 0.95
    shader.inputs["Specular IOR Level"].default_value = 0.1
    place = nodes.new("ShaderNodeNewGeometry").outputs["Position"]

    def noise(frequency, detail=8, rough=0.6):
        node = nodes.new("ShaderNodeTexNoise")
        node.inputs["Scale"].default_value = frequency * scale
        node.inputs["Detail"].default_value = detail
        node.inputs["Roughness"].default_value = rough
        links.new(place, node.inputs["Vector"])
        return node.outputs[0]

    def math(operation, a, b):
        node = nodes.new("ShaderNodeMath")
        node.operation = operation
        for socket, value in zip(node.inputs, (a, b)):
            if isinstance(value, (int, float)):
                socket.default_value = value
            else:
                links.new(value, socket)
        return node.outputs[0]

    cracks = nodes.new("ShaderNodeTexVoronoi")
    cracks.feature = "DISTANCE_TO_EDGE"
    cracks.inputs["Scale"].default_value = 0.9 * scale
    # Bend the coordinates so cracks wander instead of running straight.
    bend = nodes.new("ShaderNodeTexNoise")
    bend.inputs["Scale"].default_value = 2.6 * scale
    links.new(place, bend.inputs["Vector"])
    bent = nodes.new("ShaderNodeVectorMath")
    bent.operation = "MULTIPLY_ADD"
    links.new(bend.outputs[1], bent.inputs[0])
    bent.inputs[1].default_value = (0.9 / scale,) * 3
    links.new(place, bent.inputs[2])
    links.new(bent.outputs[0], cracks.inputs["Vector"])
    crack = math("MINIMUM", math("MULTIPLY", cracks.outputs["Distance"], 22), 1)
    crack = math("MAXIMUM", crack, math("MULTIPLY", math("SUBTRACT", noise(0.8), 0.36), 9))
    crack = math("MINIMUM", crack, 1) if cracked else 1.0

    tint = nodes.new("ShaderNodeMapRange")
    links.new(math("ADD", math("MULTIPLY", noise(0.7), 0.6), math("MULTIPLY", noise(5), 0.4)), tint.inputs[0])
    for index, value in zip((1, 2, 3, 4), (0.32, 0.68, *tone)):
        tint.inputs[index].default_value = value
    shade = math("MULTIPLY", tint.outputs[0], math("ADD", math("MULTIPLY", crack, 0.45), 0.55))
    combine = nodes.new("ShaderNodeCombineColor")
    for socket in combine.inputs[:3]:
        links.new(shade, socket)
    links.new(combine.outputs[0], shader.inputs["Base Color"])

    height = math("ADD", math("MULTIPLY", noise(grain, 10, 0.68), 0.7), math("MULTIPLY", noise(2.2, 6), 0.9))
    height = math("ADD", height, math("MULTIPLY", crack, 0.35))
    node = nodes.new("ShaderNodeBump")
    node.inputs["Strength"].default_value = bump
    node.inputs["Distance"].default_value = 0.12 / scale
    links.new(height, node.inputs["Height"])
    links.new(node.outputs[0], shader.inputs["Normal"])
    return material


def emissive_material(name, strength):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (0, 0, 0, 1)
    shader.inputs["Emission Color"].default_value = (1, 1, 1, 1)
    shader.inputs["Emission Strength"].default_value = strength
    return material


def bake(item, width, height, samples, kind="COMBINED", margin=4, **options):
    """Bakes into a float image and returns it as an array, first row at the bottom."""
    image = bpy.data.images.new("bake", width, height, float_buffer=True, is_data=True)
    for slot in item.material_slots:
        nodes = slot.material.node_tree.nodes
        node = nodes.get("bake target") or nodes.new("ShaderNodeTexImage")
        node.name, node.image = "bake target", image
        nodes.active = node
    bpy.ops.object.select_all(action="DESELECT")
    item.select_set(True)
    bpy.context.view_layer.objects.active = item
    bpy.context.scene.cycles.samples = samples
    bpy.ops.object.bake(type=kind, margin=margin, margin_type="EXTEND", use_clear=True, **options)
    pixels = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    return pixels.reshape(height, width, 4)[..., :3]


def fresh_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 4
    scene.world = bpy.data.worlds.new("sky")
    scene.world.use_nodes = True
    return scene
