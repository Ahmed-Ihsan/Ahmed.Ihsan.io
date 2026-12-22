"""Turns the baked results into the small files the site loads. Run: python3 art/pack.py"""
import gzip
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).parent
BUILD, OUT = HERE / "build", HERE.parent / "public" / "scene"
PIECES = ("gatehouse", "double-wall", "seal", "stele", "idol", "tablet")


def to_viewer(points):
    """Blender is z up; the site is y up."""
    return np.stack((points[:, 0], points[:, 2], -points[:, 1]), -1)


def triangles(quads):
    return np.concatenate((quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]), 1).reshape(-1)


def write_mesh(name, quads, **attributes):
    """Attributes become 16-bit numbers within their own range, split into byte planes so they compress well."""
    count = len(next(iter(attributes.values())))
    index = triangles(np.asarray(quads)).astype("u4" if count > 65535 else "u2")
    header, body = {"count": count, "index": len(index), "wide": count > 65535, "attributes": []}, []
    for key, values in attributes.items():
        values = np.asarray(values, float).reshape(count, -1)
        low, span = values.min(0), np.maximum(np.ptp(values, axis=0), 1e-6)
        packed = np.round((values - low) / span * 65535).astype("<u2")
        header["attributes"].append({"name": key, "size": values.shape[1], "low": low.round(5).tolist(), "span": span.round(5).tolist()})
        delta = np.diff(packed.astype("i4"), axis=0, prepend=0).astype("<u2")
        planes = delta.T.copy().view("u1").reshape(values.shape[1], count, 2)
        body.append(planes.transpose(0, 2, 1).tobytes())
    body.append(np.diff(index.astype("i8"), prepend=0).astype("<u4" if count > 65535 else "<u2").tobytes())
    head = json.dumps(header, separators=(",", ":")).encode()
    data = struct.pack("<I", len(head)) + head + b"".join(body)
    (OUT / f"{name}.mesh").write_bytes(gzip.compress(data, 9, mtime=0))


def tone(light, ceiling):
    """Square-root encoding keeps the dark end smooth in 8 bits."""
    return (np.sqrt(np.clip(light / ceiling, 0, 1)) * 255 + 0.5).astype("u1")


def calm(light, strength=0.12):
    """Removes bake speckle: blends each pixel with neighbours of similar brightness."""
    root = np.sqrt(np.clip(light, 0, None))
    total, weight = root.copy(), np.ones_like(root)
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            if dy or dx:
                other = np.roll(root, (dy, dx), (0, 1))
                share = np.exp(-(dy * dy + dx * dx) / 4 - ((other - root) / strength) ** 2)
                total += other * share
                weight += share
    return (total / weight) ** 2


def write_image(name, pixels, quality, size=None):
    image = Image.fromarray(pixels[::-1])
    if size:
        image = image.resize(size, Image.LANCZOS)
    image.save(OUT / f"{name}.webp", quality=quality, method=6)


def tiling_noise(size, exponent, low, high, seed):
    rng = np.random.default_rng(seed)
    fy, fx = np.meshgrid(np.fft.fftfreq(size) * size, np.fft.fftfreq(size) * size, indexing="ij")
    f = np.hypot(fx, fy)
    spectrum = np.where((f >= low) & (f <= high), 1 / np.maximum(f, 1) ** exponent, 0)
    field = np.fft.ifft2(np.fft.fft2(rng.normal(size=(size, size))) * spectrum).real
    return np.clip(field / field.std() / 5.5 + 0.5, 0, 1)


def pack_landscape():
    data = np.load(BUILD / "landscape.npz")
    centre = to_viewer(data["temple_centre"])
    write_mesh("temple", data["temple_quads"], position=to_viewer(data["temple_position"]), uv=data["temple_uv"], centre=centre,
               outward=to_viewer(data["temple_outward"]), kind=data["temple_kind"])
    write_mesh("core", data["core_quads"], position=to_viewer(data["core_position"]))
    write_image("temple-sky", tone(calm(data["temple_sky"]), 1), 82)
    write_image("temple-glow", tone(calm(data["temple_glow"], 0.3), 5), 74, (1024, 1024))
    write_image("ground-sky", tone(calm(data["ground_sky"], 0.07), 1), 80)
    write_image("ground-glow", tone(calm(data["ground_glow"], 0.4), 3), 74, (512, 384))
    write_image("far-sky", tone(calm(data["far_sky"], 0.07), 1), 78)
    for name in ("ground", "far"):
        mesh = np.load(BUILD / f"{name}-mesh.npz")
        quads, position = mesh["quads"], mesh["position"]
        if name == "ground":
            # Stray rocks right in front of the opening view.
            centre = position[quads].mean(1)
            quads = quads[~((centre[:, 1] < -12.5) & (centre[:, 0] > -7))]
        write_mesh(name, quads, position=to_viewer(mesh["position"]), uv=mesh["uv"])


def pack_piece(name):
    data = np.load(BUILD / f"piece-{name}.npz")
    glow = np.clip(data["glow"], 0, None)
    write_mesh(name, data["quads"], position=to_viewer(data["position"]), uv=data["uv"])
    if len(data["core_position"]):
        write_mesh(f"{name}-core", data["core_quads"], position=to_viewer(data["core_position"]))
        shade = data["shade"]
    else:
        shade = np.clip(data["shade"] - glow, 0, None)
        # Where light comes out the difference is only noise, so use ordinary cut stone there.
        shade = np.where(glow > 2, 0.3, shade)
    normal = np.clip(data["normal"], 0, 1)
    image = Image.fromarray((normal[::-1] * 255 + 0.5).astype("u1"))
    image.save(OUT / f"{name}-normal.webp", quality=88, method=6, use_sharp_yuv=True)
    write_image(f"{name}-shade", tone(calm(shade, 0.08), 1), 80)
    write_image(f"{name}-glow", tone(calm(glow, 0.3), 6), 78)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    if (BUILD / "landscape.npz").exists():
        pack_landscape()
    for piece in PIECES:
        if (BUILD / f"piece-{piece}.npz").exists():
            pack_piece(piece)
    # Both repeat seamlessly. Red is drifting mist and green is water ripples; stone grain is kept apart
    # because its sharp detail would bleed into the smooth channels when compressed.
    write_image("grain", (tiling_noise(512, 0.75, 6, 256, 1) * 255).astype("u1"), 80)
    smooth = np.stack((tiling_noise(256, 2.1, 1, 20, 2), tiling_noise(256, 1.7, 3, 30, 3), np.zeros((256, 256))), -1)
    Image.fromarray((smooth * 255).astype("u1")).save(OUT / "noise.webp", lossless=True, method=6)
    files = sorted(OUT.iterdir())
    print("\n".join(f"{f.stat().st_size / 1024:7.0f} KB  {f.name}" for f in files), f"\n{sum(f.stat().st_size for f in files) / 1048576:.2f} MB")
