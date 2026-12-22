"""Carves the six project pieces and bakes their surface detail.
Run: blender -b --python art/artefacts.py [-- name ...]   (after art/engravings.mjs)

Each piece is carved as a dense surface, then its detail is baked for a light version of the same shape.
"""
import sys
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
from stone import Block, ShelfPacker, bake, build_blocks, emissive_material, fresh_scene, make_mesh, stone_material, vertex_normals  # noqa: E402

BUILD = HERE / "build"
SIZE = 1024


def carving(name, blur=1.6):
    """Loads a carving as (depth, light), softened so the cuts get sloping sides."""
    image = bpy.data.images.load(str(BUILD / f"{name}.png"))
    image.colorspace_settings.name = "Non-Color"
    pixels = np.empty(len(image.pixels), dtype=np.float32)
    image.pixels.foreach_get(pixels)
    layers = pixels.reshape(image.size[1], image.size[0], 4)[..., :2]
    reach = np.arange(-6, 7)
    kernel = np.exp(-(reach**2) / (2 * blur**2))
    kernel /= kernel.sum()
    for axis in (0, 1):
        layers = np.apply_along_axis(lambda row: np.convolve(row, kernel, "same"), axis, layers)
    return layers


def sample(layers, u, v):
    """Bilinear lookup; anything outside 0..1 is uncut."""
    rows, cols, _ = layers.shape
    x, y = np.clip(u, 0, 1) * (cols - 1), np.clip(v, 0, 1) * (rows - 1)
    x0, y0 = np.minimum(x.astype(int), cols - 2), np.minimum(y.astype(int), rows - 2)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]
    value = (layers[y0, x0] * (1 - fx) + layers[y0, x0 + 1] * fx) * (1 - fy) + (layers[y0 + 1, x0] * (1 - fx) + layers[y0 + 1, x0 + 1] * fx) * fy
    return value * ((u >= 0) & (u <= 1) & (v >= 0) & (v <= 1))[..., None]


class Patch:
    """A surface over the unit square. `shape(u, v)` returns points, cut depth and light per point."""

    def __init__(self, shape, fine, coarse, extent):
        self.shape, self.fine, self.coarse, self.extent = shape, fine, coarse, extent

    def grid(self, detail):
        columns, rows = self.fine if detail else self.coarse
        v, u = np.meshgrid(np.linspace(0, 1, rows), np.linspace(0, 1, columns), indexing="ij")
        points, cut, light = self.shape(u, v)
        if detail:
            du, dv = np.gradient(points, axis=1), np.gradient(points, axis=0)
            normal = np.cross(du, dv)
            normal /= np.maximum(np.linalg.norm(normal, axis=-1, keepdims=True), 1e-9)
            points = points - normal * cut[..., None]
        first = (np.arange(rows - 1)[:, None] * columns + np.arange(columns - 1)).ravel()
        faces = np.stack((first, first + 1, first + columns + 1, first + columns), -1)
        return points.reshape(-1, 3), faces, np.stack((u, v), -1).reshape(-1, 2), light.ravel()


def assemble(patches, detail):
    extents = np.array([patch.extent for patch in patches], float)
    low, high = 1.0, 3000.0
    for _ in range(40):
        density = (low + high) / 2
        fits = (extents[:, 0] * density).max() < SIZE - 12 and ShelfPacker.pack(np.ceil(extents * density), SIZE, 6)[1] <= SIZE
        low, high = (density, high) if fits else (low, density)
    pixels = np.ceil(extents * low)
    spots, _ = ShelfPacker.pack(pixels, SIZE, 6)
    points, faces, uvs, lights, base = [], [], [], [], 0
    for patch, spot, size in zip(patches, spots, pixels):
        p, f, uv, light = patch.grid(detail)
        points.append(p), faces.append(f + base), uvs.append((uv * (size - 1) + spot + 0.5) / SIZE), lights.append(light)
        base += len(p)
    return np.concatenate(points), np.concatenate(faces), np.concatenate(uvs), np.concatenate(lights)


def slab(half_width, bottom, top, thick, layers=None, cut=0.03, fine=(760, 1100), coarse=(40, 84), relief_half=None):
    """A worn slab. `half_width(z)` gives its outline; the front is carved, the back is left plain."""
    relief_half = relief_half or max(half_width(z) for z in np.linspace(bottom, top, 50))

    def side(front):
        def shape(u, v):
            across = np.sin((u - 0.5) * np.pi) * 0.55 + (u - 0.5) * 2 * 0.45
            along = np.sin((v - 0.5) * np.pi) * 0.3 + (v - 0.5) * 2 * 0.7
            z = bottom + (along + 1) / 2 * (top - bottom)
            half = np.vectorize(half_width)(z[:, :1])
            x = across * half * (1 if front else -1)
            inside = np.minimum(half - np.abs(x), np.minimum(z - bottom, top - z))
            edge = 1 - np.clip(inside / thick, 0, 1)
            y = thick * (1 - edge**2.6) ** (1 / 2.6)
            y = y + 0.012 * np.sin(x * 5 + z * 3) * (1 - edge)
            points = np.stack((x, -y if front else y, z), -1)
            if not front or layers is None:
                return points, np.zeros_like(x), np.zeros_like(x)
            value = sample(layers, (x / relief_half + 1) / 2, (z - bottom) / (top - bottom)) * (1 - edge[..., None])
            return points, value[..., 0] * cut, value[..., 1]
        return shape

    size = (relief_half * 2, top - bottom)
    return [Patch(side(True), fine, coarse, size), Patch(side(False), (200, 280), (14, 20), (size[0] * 0.4, size[1] * 0.4))]


def lathe(profile, layers=None, band=None, cut=0.035, fine=(1200, 560), coarse=(56, 26), place=lambda p: p, glow=None, around=None):
    """Spins a profile of (radius, height) points around z. `band` is the height range that is carved."""
    profile = np.array(profile, float)
    steps = np.concatenate(([0], np.cumsum(np.linalg.norm(np.diff(profile, axis=0), axis=1))))

    def shape(u, v):
        s = v * steps[-1]
        radius, z = np.interp(s, steps, profile[:, 0]), np.interp(s, steps, profile[:, 1])
        angle = -u * 2 * np.pi  # this way round the surface faces outwards
        points = place(np.stack((np.cos(angle) * radius, np.sin(angle) * radius, z), -1))
        light = glow(s / steps[-1]) if glow else np.zeros_like(u)
        if layers is None:
            return points, np.zeros_like(u), light
        on_side = np.abs(radius - profile[:, 0].max()) < 0.03
        value = sample(layers, 1 - u, (z - band[0]) / (band[1] - band[0])) * on_side[..., None]
        return points, value[..., 0] * cut, value[..., 1]

    return Patch(shape, fine, coarse, (around or 2 * np.pi * profile[:, 0].max(), steps[-1]))


def smooth_profile(points, rounds=3):
    points = np.array(points, float)
    for _ in range(rounds):
        cut = np.empty((2 * len(points), 2))
        cut[0], cut[-1] = points[0], points[-1]
        cut[1:-1:2] = points[:-1] * 0.75 + points[1:] * 0.25
        cut[2::2] = points[:-1] * 0.25 + points[1:] * 0.75
        points = cut
    return points


def law_stele():
    half, radius = 0.82, 0.82
    top, bottom = 1.42, -1.42
    centre = top - radius
    outline = lambda z: half * (1 + 0.02 * (centre - z)) if z < centre else np.sqrt(max(radius**2 - (z - centre) ** 2, 1e-5))  # noqa: E731
    return slab(outline, bottom, top, 0.2, carving("stele"), cut=0.034, relief_half=0.83)


def cylinder_seal():
    side = [(0.2, -1.0), (0.2, 1.12), (0.74, 1.12), (0.84, 1.08), (0.84, 1.0), (0.84, -1.0), (0.84, -1.08), (0.74, -1.12), (0.2, -1.12)]
    return [lathe(side[1:], carving("seal"), (-1.0, 1.0), cut=0.05, coarse=(64, 30))]


def tablet():
    outline = lambda z: 1.02 - 0.05 * (z / 1.2) ** 2  # noqa: E731
    return slab(outline, -1.2, 1.2, 0.3, carving("tablet"), cut=0.036)


def eye_idol():
    def outline(z):
        shoulder = 0.86 - 0.12 * (z + 1.35)
        return shoulder if z < 0.0 else np.interp(z, (0.0, 0.14, 0.3, 0.42, 0.72), (0.68, 0.56, 0.24, 0.2, 0.24))

    body = slab(outline, -1.4, 0.72, 0.25, carving("idol"), cut=0.03, relief_half=0.86)
    ring = smooth_profile([(0.0, 0.2), (0.15, 0.2), (0.2, 0.14), (0.24, 0.06), (0.3, 0.06), (0.34, 0.2), (0.42, 0.25), (0.5, 0.2), (0.54, 0.0), (0.5, -0.16), (0.3, -0.2), (0.0, -0.2)])

    def eye(side):
        place = lambda p: np.stack((p[..., 0] + side * 0.47, -p[..., 2] - 0.03, p[..., 1] + 0.86), -1)  # noqa: E731
        return lathe(ring, coarse=(36, 22), fine=(500, 400), place=place, glow=lambda t: (t < 0.115).astype(float), around=1.5)

    return body + [eye(-1), eye(1)]


def course(length, usual, rng):
    parts = rng.uniform(0.85, 1.15, max(1, round(length / usual)))
    return parts / parts.sum() * length


def merlon(blocks, x, y, z, along_x):
    """A stepped battlement tooth, the shape used on Mesopotamian walls."""
    for level, width in enumerate((0.25, 0.15, 0.065)):
        size = (width, 0.13, 0.075) if along_x else (0.13, width, 0.075)
        blocks.append(Block((x, y, z + 0.078 * (level + 0.5)), size))


def tower(blocks, x, y, half, z, courses, height, rng):
    depth, gap = 0.24, 0.014
    for level in range(courses):
        lean = half - 0.012 * level
        for turn in range(4):
            at = -lean + (depth if level % 2 else 0)
            for length in course(2 * lean - depth, 0.46, rng):
                # Two shallow niches run up every face, as on temple walls of the time.
                middle = at + length / 2
                inset = 0.035 if 0.12 < abs(middle) < 0.34 and level < courses - 2 else 0
                block = Block((0, 0, 0), (length - gap, depth - gap, height - gap), turn)
                block.centre = block.to_world(np.array([[middle, -lean + depth / 2 + inset, z + height * (level + 0.5)]]))[0] + (x, y, 0)
                blocks.append(block)
                at += length
    top, reach = z + courses * height, half + 0.0
    blocks.append(Block((x, y, top + 0.04), (2 * reach, 2 * reach, 0.08)))
    for step in (-1, 0, 1):
        for side in (-1, 1):
            merlon(blocks, x + step * (reach - 0.13), y + side * (reach - 0.065), top + 0.08, True)
    for side in (-1, 1):
        merlon(blocks, x + side * (reach - 0.065), y, top + 0.08, False)


def gatehouse():
    rng, blocks = np.random.default_rng(4), []
    low, height = -1.28, 0.235
    blocks.append(Block((0, 0, low - 0.06), (3.05, 1.6, 0.12)))
    blocks.append(Block((0, 0, low - 0.17), (3.3, 1.85, 0.12)))
    for side in (-1, 1):
        tower(blocks, side * 0.93, 0, 0.5, low, 9, height, rng)
    # The passage narrows towards the top, one course at a time.
    for level in range(8):
        opening = 0.27 if level < 4 else 0.27 - 0.075 * (level - 3)
        if opening > 0.03:
            for side in (-1, 1):
                width = 0.45 - opening
                blocks.append(Block((side * (opening + width / 2), 0, low + height * (level + 0.5)), (width, 0.62, height - 0.014)))
        else:
            for x in (-0.225, 0.225):
                blocks.append(Block((x, 0, low + height * (level + 0.5)), (0.44, 0.62, height - 0.014)))
    for x in (-0.29, 0, 0.29):
        merlon(blocks, x, -0.24, low + height * 8, True)
    cores = [((side * 0.93, 0, low + 0.98), (0.46, 0.46, 1.9)) for side in (-1, 1)] + [((0, 0.12, low + 0.8), (0.6, 0.05, 1.6))]
    return blocks, cores


def double_wall():
    rng, blocks = np.random.default_rng(9), []
    low = -0.55

    def wall(radius, courses, height, usual, depth, gate):
        for level in range(courses):
            count = round(2 * np.pi * radius / usual)
            widths = rng.uniform(0.88, 1.12, count)
            angles = np.cumsum(widths / widths.sum()) * 2 * np.pi + level * np.pi / count
            for angle, width in zip(angles, widths / widths.sum() * 2 * np.pi):
                away = np.abs((angle - gate + np.pi) % (2 * np.pi) - np.pi)
                if away * radius < 0.24:
                    continue
                block = Block((np.sin(angle) * radius, -np.cos(angle) * radius, low + height * (level + 0.5)), (width * radius * 0.97, depth, height - 0.02), angle / (np.pi / 2))
                blocks.append(block)
                if level == courses - 1 and int(angle * 40) % 2:
                    for step, share in enumerate((0.72, 0.34)):
                        blocks.append(Block(block.centre + (0, 0, height * 0.5 + 0.075 * (step + 0.5)), (width * radius * share, depth * 0.7, 0.07), block.turn))

    wall(1.55, 4, 0.16, 0.33, 0.2, 0.35)
    wall(0.92, 6, 0.165, 0.27, 0.18, 0.35 + np.pi)
    for angle in np.arange(20) * np.pi / 10:
        for radius, width in ((1.24, 0.38), (0.5, 0.27)):
            blocks.append(Block((np.sin(angle) * radius, -np.cos(angle) * radius, low - 0.07), (width * radius, 1.0 if radius > 1 else 0.6, 0.14), angle / (np.pi / 2)))
    for level, half in enumerate((0.36, 0.27, 0.18)):
        blocks.append(Block((0, 0, low + 0.2 + level * 0.36), (half * 2, half * 2, 0.33)))
    cores = [((0, 0, low + 0.56), (0.3, 0.3, 1.1))]
    for index in range(24):
        angle = index * np.pi / 12
        for radius, height in ((1.55, 0.5), (0.92, 0.85)):
            if abs((angle - (0.35 if radius > 1 else 0.35 + np.pi) + np.pi) % (2 * np.pi) - np.pi) * radius > 0.4:
                cores.append(((np.sin(angle) * radius, -np.cos(angle) * radius, low + height / 2), (0.07, 0.07, height)))
    return blocks, cores


def surface(name, bump):
    """Stone that also shines where the carving says so."""
    material = stone_material(name, scale=1.7, bump=bump, tone=(0.5, 0.72), grain=8)
    nodes, links = material.node_tree.nodes, material.node_tree.links
    light = nodes.new("ShaderNodeAttribute")
    light.attribute_name = "light"
    gain = nodes.new("ShaderNodeMath")
    gain.operation = "MULTIPLY"
    gain.inputs[1].default_value = 6
    links.new(light.outputs["Fac"], gain.inputs[0])
    shader = nodes["Principled BSDF"]
    shader.inputs["Emission Color"].default_value = (1, 1, 1, 1)
    links.new(gain.outputs[0], shader.inputs["Emission Strength"])
    return material


def boxes(items):
    vertices, faces = [], []
    for centre, size in items:
        base = len(vertices)
        for corner in range(8):
            sign = np.array([(corner >> bit & 1) * 2 - 1 for bit in range(3)])
            vertices.append(np.array(centre) + sign * np.array(size) / 2)
        faces += [[base + i for i in face] for face in ((0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5))]
    return np.array(vertices, dtype=float).reshape(-1, 3), np.array(faces, dtype=int).reshape(-1, 4)


PIECES = {
    "gatehouse": gatehouse, "double-wall": double_wall, "seal": cylinder_seal,
    "stele": law_stele, "idol": eye_idol, "tablet": tablet,
}


def carve(name):
    scene = fresh_scene()
    background = scene.world.node_tree.nodes["Background"]
    background.inputs[0].default_value = (1, 1, 1, 1)
    piece, cores = PIECES[name](), []
    if isinstance(piece, tuple):
        blocks, cores = piece
        built = build_blocks(blocks, SIZE, radius=0.03, amount=0.006, margin=3)
        light_mesh = built["position"], built["quads"], built["uv"]
        solid = make_mesh(name, *light_mesh, surface("stone", 0.4))
        make_mesh("core", *boxes(cores), material=emissive_material("glow", 9), smooth=False)
    else:
        points, faces, uv, light = assemble(piece, detail=True)
        solid = make_mesh(name, points, faces, uv, surface("stone", 0.3))
        solid.data.attributes.new("light", "FLOAT", "POINT").data.foreach_set("value", light.astype("f4"))
        light_mesh = assemble(piece, detail=False)[:3]
    background.inputs[1].default_value = 1
    normal = bake(solid, SIZE, SIZE, 6, "NORMAL", normal_space="OBJECT")
    if cores:
        bpy.data.objects["core"].hide_render = True
    shade = bake(solid, SIZE, SIZE, 24, "COMBINED") if not cores else bake(solid, SIZE, SIZE, 24, "DIFFUSE", pass_filter={"DIRECT", "INDIRECT", "COLOR"})
    if cores:
        bpy.data.objects["core"].hide_render = False
    background.inputs[1].default_value = 0
    glow = bake(solid, SIZE, SIZE, 48, "COMBINED")
    coarse = make_mesh("coarse", *light_mesh)
    core_position, core_quads = boxes(cores)
    np.savez(BUILD / f"piece-{name}.npz", position=light_mesh[0], quads=light_mesh[1], uv=light_mesh[2], vertex_normal=vertex_normals(coarse),
             normal=normal.astype("f4"), shade=shade.mean(-1), glow=glow.mean(-1), core_position=core_position, core_quads=core_quads)
    print("carved", name, len(light_mesh[1]) * 2, "triangles", flush=True)


def reshape(name):
    """Refreshes only the light version of a carved piece; its baked detail still fits."""
    patches = PIECES[name]()
    points, faces, uv, _ = assemble(patches, detail=False)
    path = BUILD / f"piece-{name}.npz"
    stored = dict(np.load(path))
    stored.update(position=points, quads=faces, uv=uv)
    np.savez(path, **stored)


if "--reshape" in sys.argv:
    for each in sys.argv[sys.argv.index("--reshape") + 1 :]:
        reshape(each)
    sys.exit()

chosen = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else list(PIECES)
for each in chosen:
    carve(each)
