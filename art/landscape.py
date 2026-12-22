"""Builds the ziggurat and bakes its light. Run: blender -b --python art/landscape.py
With `-- --meshes` it only rewrites the light ground meshes.

Two separate lights are stored: the sky, and the glow from inside the building. The site mixes them,
so the glow can swell without any lighting being computed on the visitor's device.
"""
import os
import sys
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
from stone import Block, bake, build_blocks, emissive_material, fresh_scene, make_mesh, stone_material, vertex_normals  # noqa: E402

BUILD = HERE / "build"
QUALITY = float(os.environ.get("QUALITY", 1))
GROUND = 0.5
WALL = 0.62
GAP = 0.03
PAVING = 0.26
# (half width, courses, course height, usual block length)
TIERS = ((5.0, 2, 0.95, 1.6), (3.55, 2, 0.78, 1.35), (2.25, 2, 0.66, 1.1))
STAIR_WIDTH = 1.9
STEP, WALL_BLOCK, PAVER, SHRINE = 0.2, 0.0, 0.4, 0.6

rng = np.random.default_rng(20)


def split(length, usual):
    count = max(1, round(length / usual))
    parts = rng.uniform(0.8, 1.2, count)
    return parts / parts.sum() * length


def ring(half, z, height, usual, mirrored, depth=WALL, kind=WALL_BLOCK, skip=None):
    """One course of blocks around a square. Corners alternate direction from course to course."""
    blocks = []
    for turn in range(4):
        at = -half + (depth if mirrored else 0)
        for length in split(2 * half - depth, usual):
            middle = at + length / 2
            at += length
            local = Block((0, 0, 0), (length - GAP, depth - GAP, height - GAP), turn, kind)
            local.centre = local.to_world(np.array([[middle, -half + depth / 2, z + height / 2]]))[0]
            if not (skip and skip(turn, middle)):
                blocks.append(local)
    return blocks


def ziggurat():
    blocks, cores, z = [], [], GROUND
    for index, (half, courses, height, usual) in enumerate(TIERS):
        for course in range(courses):
            blocks += ring(half - 0.05 * course, z + course * height, height, usual, course % 2 == 1)
        top = z + courses * height
        inner = TIERS[index + 1][0] if index + 1 < len(TIERS) else 1.2
        width = half - 0.05 - WALL - inner + 0.12
        blocks += ring(half - 0.05 - WALL, top - PAVING, PAVING, usual, index % 2 == 0, depth=width, kind=PAVER)
        core = half - WALL - 0.12
        cores.append(((0, 0, (z + top - PAVING) / 2 - 0.02), (2 * core, 2 * core, top - PAVING - z - 0.06)))
        blocks += stairs(half, z, top, index)
        z = top
    for course in range(2):
        blocks += ring(1.15, z + course * 0.62, 0.62, 0.9, course == 1, depth=0.42, kind=SHRINE,
                       skip=lambda turn, middle: turn == 0 and abs(middle) < 0.36)
    for side in (-1, 1):
        blocks.append(Block((side * 0.6, 0, z + 1.24 + 0.15), (1.17, 2.5, 0.27), 0, SHRINE))
    cores.append(((0, 0.12, z + 0.6), (1.3, 1.15, 1.1)))
    return blocks, cores


def stairs(half, low, high, tier):
    run = 3.3 if tier == 0 else 1.0
    count = 9 if tier == 0 else 6
    width = STAIR_WIDTH - tier * 0.25
    rise, tread = (high - low) / count, run / count
    blocks = []
    for step in range(count):
        depth = tread * (count - step)
        shown = min(depth, tread * 2.2)
        y = -half - depth + shown / 2
        blocks.append(Block((0, y, low + rise * (step + 0.5)), (width - GAP, shown - GAP / 2, rise - GAP / 2), 0, STEP))
    for side in (-1, 1):
        pieces = 3 if tier == 0 else 2
        for piece in range(pieces):
            length = run / pieces
            tall = (high - low) * (piece + 0.62) / pieces + 0.12
            y = -half - run + length * (piece + 0.5)
            blocks.append(Block((side * (width / 2 + 0.2), y, low + tall / 2), (0.4 - GAP, length - GAP, tall), 0, STEP))
    return blocks


def boxes(items):
    vertices, faces = [], []
    for centre, size in items:
        base = len(vertices)
        for corner in range(8):
            sign = np.array([(corner >> bit & 1) * 2 - 1 for bit in range(3)])
            vertices.append(np.array(centre) + sign * np.array(size) / 2)
        faces += [[base + i for i in face] for face in ((0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5))]
    return np.array(vertices), np.array(faces)


def height_grid(height, x_range, y_range, every=1, floor=None):
    """Turns a height map into a mesh with a top-down lightmap layout, dropping what stays under water."""
    rows, cols = height.shape
    ri, ci = np.arange(0, rows, every), np.arange(0, cols, every)
    y, x = np.meshgrid(np.interp(ri, (0, rows - 1), y_range), np.interp(ci, (0, cols - 1), x_range), indexing="ij")
    z = height[np.ix_(ri, ci)]
    vertices = np.stack((x, y, z), -1).reshape(-1, 3)
    uv = np.stack(np.meshgrid(ci / (cols - 1), ri / (rows - 1)), -1).reshape(-1, 2)
    h, w = z.shape
    first = (np.arange(h - 1)[:, None] * w + np.arange(w - 1)).ravel()
    faces = np.stack((first, first + 1, first + w + 1, first + w), -1)
    if floor is not None:
        faces = faces[(vertices[faces][..., 2] > floor).any(1)]
        used, inverse = np.unique(faces, return_inverse=True)
        vertices, uv, faces = vertices[used], uv[used], inverse.reshape(-1, 4)
    return vertices, faces, uv


def set_sky(scene, on):
    nodes, links = scene.world.node_tree.nodes, scene.world.node_tree.links
    nodes.clear()
    output, background = nodes.new("ShaderNodeOutputWorld"), nodes.new("ShaderNodeBackground")
    links.new(background.outputs[0], output.inputs[0])
    background.inputs[1].default_value = 1.0 if on else 0.0
    # Brighter overhead and towards the coming dawn, behind and to the left.
    direction = nodes.new("ShaderNodeTexCoord").outputs["Generated"]
    dot = nodes.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    links.new(direction, dot.inputs[0])
    dot.inputs[1].default_value = (-0.62, 0.42, 0.66)
    ramp = nodes.new("ShaderNodeMapRange")
    links.new(dot.outputs["Value"], ramp.inputs[0])
    for index, value in zip((1, 2, 3, 4), (-0.6, 1.0, 0.06, 1.15)):
        ramp.inputs[index].default_value = value
    links.new(ramp.outputs[0], background.inputs[0])


def grey(image):
    return image.mean(-1).astype("f4")


def main():
    scene = fresh_scene()
    blocks, cores = ziggurat()
    size = 2048
    built = build_blocks(blocks, size)
    stone = stone_material("stone", scale=1.0, bump=0.42)
    temple = make_mesh("temple", built["position"], built["quads"], built["uv"], stone)
    temple.data.validate()

    maps = np.load(BUILD / "terrain.npz")
    rock = stone_material("rock", scale=0.55, bump=0.75, tone=(0.34, 0.6), grain=6, cracked=False)
    cliff = stone_material("cliff", scale=0.06, bump=0.5, tone=(0.46, 0.6), cracked=False)
    ground = make_mesh("ground", *height_grid(maps["island"], (-32, 32), (-20, 28)), rock)
    far = make_mesh("far", *height_grid(maps["far"], (-130, 130), (46, 136)), cliff)

    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle = 3.1, np.radians(10)
    sun.rotation_euler = np.radians(66), 0, np.radians(-122)
    bpy.context.collection.objects.link(sun)
    set_sky(scene, True)

    samples = lambda count: max(4, int(count * QUALITY))  # noqa: E731
    result = {}
    result["temple_sky"] = grey(bake(temple, size, size, samples(160)))
    result["ground_sky"] = grey(bake(ground, 2048, 1536, samples(96)))
    result["far_sky"] = grey(bake(far, 2048, 710, samples(64)))
    print("sky baked", flush=True)

    # The glow is baked with the blocks slightly apart, the way they stand when light escapes.
    set_sky(scene, False)
    sun.hide_render = True
    middle = np.array([0, 0, 1.6])
    apart = built["position"] + (built["centre"] - middle) * np.array([0.05, 0.05, 0.04]) + built["outward"] * 0.05
    temple.data.vertices.foreach_set("co", apart.astype("f4").ravel())
    temple.data.update()
    core_vertices, core_faces = boxes(cores)
    make_mesh("core", core_vertices, core_faces, material=emissive_material("glow", 10), smooth=False)
    result["temple_glow"] = grey(bake(temple, size, size, samples(200)))
    result["ground_glow"] = grey(bake(ground, 2048, 1536, samples(400)))
    print("glow baked", flush=True)

    temple.data.vertices.foreach_set("co", built["position"].astype("f4").ravel())
    temple.data.update()
    np.savez(BUILD / "landscape.npz", temple_normal=vertex_normals(temple), **{f"temple_{k}": v for k, v in built.items()},
             core_position=core_vertices, core_quads=core_faces, **result)
    write_light_meshes(maps)


def write_light_meshes(maps):
    """The versions of the ground the site loads; the baked light carries the lost detail."""
    for name, key, ranges, every, floor in (("ground", "island", ((-32, 32), (-20, 28)), 3, -0.12), ("far", "far", ((-130, 130), (46, 136)), 7, -0.2)):
        vertices, faces, uv = height_grid(maps[key], *ranges, every=every, floor=floor)
        np.savez(BUILD / f"{name}-mesh.npz", position=vertices, quads=faces, uv=uv)


if "--meshes" in sys.argv:
    write_light_meshes(np.load(BUILD / "terrain.npz"))
else:
    main()
