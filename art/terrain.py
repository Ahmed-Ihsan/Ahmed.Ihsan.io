"""Sculpts the two landscapes as height maps: the island the ziggurat stands on, and the far range.

Both start as noise and are then worn down by simulated rain, which is what gives them believable
gullies and ridges. Writes art/build/terrain.npz. Run: python3 art/terrain.py
"""
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

BUILD = Path(__file__).parent / "build"


def value_noise(shape, cells, generator):
    """Smooth noise in 0..1 with roughly `cells` features along each axis."""
    grid = torch.rand((1, 1, cells[0] + 3, cells[1] + 3), generator=generator)
    ys = torch.linspace(-1 + 2 / cells[0], 1 - 2 / cells[0], shape[0])
    xs = torch.linspace(-1 + 2 / cells[1], 1 - 2 / cells[1], shape[1])
    where = torch.stack(torch.meshgrid(ys, xs, indexing="ij")[::-1], -1)[None]
    return F.grid_sample(grid, where, mode="bicubic", align_corners=True)[0, 0]


def ridged(shape, cells, octaves, seed, sharpness=1.0):
    generator = torch.Generator().manual_seed(seed)
    total, weight, gain = torch.zeros(shape), torch.ones(shape), 1.0
    for octave in range(octaves):
        scale = 2**octave
        noise = value_noise(shape, (cells[0] * scale, cells[1] * scale), generator)
        ridge = (1 - (2 * noise - 1).abs()).clamp(0, 1) ** (1 + sharpness)
        total += ridge * weight * gain
        weight = (ridge * 1.6).clamp(0, 1)
        gain *= 0.5
    return total / total.max()


def shifted(field, dy, dx):
    padded = F.pad(field[None, None], (1, 1, 1, 1), mode="replicate")[0, 0]
    height, width = field.shape
    return padded[1 + dy : 1 + dy + height, 1 + dx : 1 + dx + width]


NEIGHBOURS = ((0, -1), (0, 1), (-1, 0), (1, 0))


def erode(height, cell, steps, rain=0.012, capacity=0.9, dissolve=0.35, deposit=0.35, talus=0.75, seed=0):
    """Pipe-model hydraulic erosion followed by slumping of slopes steeper than `talus`."""
    generator = torch.Generator().manual_seed(seed)
    height = height.clone()
    water, sediment = torch.zeros_like(height), torch.zeros_like(height)
    flux = torch.zeros((4, *height.shape))
    dt, gravity = 0.02, 9.81
    for step in range(steps):
        water += dt * rain * (0.5 + torch.rand(height.shape, generator=generator)) * 8
        surface = height + water
        for index, (dy, dx) in enumerate(NEIGHBOURS):
            drop = surface - shifted(surface, dy, dx)
            flux[index] = (flux[index] + dt * cell * gravity * drop).clamp(min=0)
        out = flux.sum(0)
        flux *= (water * cell * cell / (out * dt + 1e-9)).clamp(max=1)
        incoming = [shifted(flux[opposite], *NEIGHBOURS[index]) for index, opposite in enumerate((1, 0, 3, 2))]
        change = dt * (sum(incoming) - flux.sum(0)) / (cell * cell)
        mean_water = (water + 0.5 * change).clamp(min=1e-4)
        water = (water + change).clamp(min=0)
        vx = (incoming[0] - flux[0] + flux[1] - incoming[1]) / 2 / (mean_water * cell)
        vy = (incoming[2] - flux[2] + flux[3] - incoming[3]) / 2 / (mean_water * cell)
        speed = torch.sqrt(vx * vx + vy * vy).clamp(max=6)
        gx = (shifted(height, 0, 1) - shifted(height, 0, -1)) / (2 * cell)
        gy = (shifted(height, 1, 0) - shifted(height, -1, 0)) / (2 * cell)
        slope = torch.sqrt(gx * gx + gy * gy)
        steepness = (slope / torch.sqrt(1 + slope * slope)).clamp(min=0.04)
        limit = capacity * steepness * speed * mean_water.clamp(max=0.25)
        excess = limit - sediment
        moved = torch.where(excess > 0, dissolve * excess, deposit * excess) * dt * 6
        height -= moved
        sediment = (sediment + moved).clamp(min=0)
        # Carry the sediment along with the water.
        rows, cols = height.shape
        ys, xs = torch.meshgrid(torch.arange(rows), torch.arange(cols), indexing="ij")
        back = torch.stack(((xs - vx * dt / cell) / (cols - 1) * 2 - 1, (ys - vy * dt / cell) / (rows - 1) * 2 - 1), -1)
        sediment = F.grid_sample(sediment[None, None], back[None], mode="bilinear", padding_mode="border", align_corners=True)[0, 0]
        water *= 1 - 0.55 * dt
        if step % 4 == 0:
            slump = torch.zeros_like(height)
            for dy, dx in NEIGHBOURS:
                drop = height - shifted(height, dy, dx)
                over = (drop - talus * cell).clamp(min=0)
                under = (-drop - talus * cell).clamp(min=0)
                slump += under - over
            height += 0.12 * slump
    return height


def smooth_step(low, high, x):
    t = ((x - low) / (high - low)).clamp(0, 1)
    return t * t * (3 - 2 * t)


def resize(field, rows, cols):
    return F.interpolate(field[None, None], (rows, cols), mode="bicubic", align_corners=True)[0, 0]


def weather(height, width, passes, seed, keep=0.35, **settings):
    """Erodes from coarse to fine, so valleys form first and small gullies cut into them afterwards.

    `passes` lists (resolution divisor, steps); `keep` is how much of the unworn rock survives.
    """
    rows, cols = height.shape
    original = height
    for index, (divisor, steps) in enumerate(passes):
        coarse = resize(height, rows // divisor, cols // divisor)
        worn = erode(coarse, width / (cols // divisor), steps, seed=seed + index, **settings)
        height = height + resize(worn - coarse, rows, cols)
    return torch.lerp(height, original, keep)


def island(rows=600, cols=800):
    """64 m by 48 m around the ziggurat. Water level is zero; the platform is level at 0.55 m."""
    shape = (rows, cols)
    xs, ys = torch.linspace(-32, 32, cols), torch.linspace(-20, 28, rows)
    y, x = torch.meshgrid(ys, xs, indexing="ij")
    warp = value_noise(shape, (5, 7), torch.Generator().manual_seed(3)) - 0.5
    reach = torch.sqrt((x / 1.5) ** 2 + ((y - 2.5) / 1.0) ** 2) + warp * 9
    body = 1 - smooth_step(6.0, 15.0, reach)
    rock = ridged(shape, (5, 7), 6, seed=11, sharpness=0.3)
    swell = value_noise(shape, (7, 9), torch.Generator().manual_seed(17))
    height = -1.0 + body * (1.2 + rock * 1.9 + swell * 1.2)
    islets = ridged(shape, (4, 6), 6, seed=29, sharpness=0.6)
    height += smooth_step(0.36, 0.9, islets) * 2.6 * smooth_step(12, 19, reach)
    # A rocky spit in the near left corner gives the opening view a foreground.
    spit = torch.exp(-(((x + 14.0) / 7.5) ** 2 + ((y + 15.0) / 4.0) ** 2))
    height += spit * (1.0 + rock * 2.4)
    height = weather(height, 64, ((4, 160), (2, 120), (1, 60)), seed=1)
    grain = ridged(shape, (24, 32), 4, seed=77, sharpness=0.1) - 0.5
    height += grain * 0.16 * smooth_step(-0.4, 0.5, height)
    platform = 1 - smooth_step(6.7, 10.0, torch.maximum(x.abs(), y.abs()) + warp * 3)
    height = height * (1 - platform) + (0.55 + grain * 0.05) * platform
    # Keep the approach in front of the stairs low and open.
    approach = (1 - smooth_step(-6.6, -5.6, y)) * smooth_step(-15, -11, y) * (1 - smooth_step(1.4, 4.0, x.abs() + warp * 2))
    beach = 0.5 - 0.17 * (-6 - y).clamp(min=0) + grain * 0.05
    return torch.lerp(height, torch.minimum(height, beach), approach)


def far_range(rows=480, cols=1440):
    """260 m wide and 90 m deep, standing behind the island."""
    shape = (rows, cols)
    ys, xs = torch.linspace(0, 1, rows), torch.linspace(-1, 1, cols)
    y, x = torch.meshgrid(ys, xs, indexing="ij")
    wx = value_noise(shape, (4, 10), torch.Generator().manual_seed(5)) - 0.5
    rock = ridged(shape, (3, 8), 7, seed=41, sharpness=0.2)
    broad = value_noise(shape, (3, 6), torch.Generator().manual_seed(8))

    def peak(at_x, at_y, width, depth, tall):
        distance = torch.sqrt(((x + wx * 0.12 - at_x) / width) ** 2 + ((y + wx * 0.2 - at_y) / depth) ** 2)
        return tall * (1 - distance).clamp(min=0) ** 1.15

    peaks = torch.stack([
        peak(0.36, 0.62, 0.42, 0.62, 25), peak(-0.62, 0.7, 0.5, 0.7, 21), peak(0.86, 0.55, 0.36, 0.55, 17),
        peak(-0.16, 0.86, 0.36, 0.5, 14), peak(0.1, 0.4, 0.22, 0.34, 7), peak(-0.36, 0.34, 0.26, 0.3, 7.5), peak(0.62, 0.3, 0.2, 0.26, 6),
    ]).amax(0)
    height = peaks * (0.55 + 0.7 * rock) + broad * 2.5 * smooth_step(0.05, 0.5, y) + rock * 1.4 * smooth_step(0.0, 0.3, y) - 0.8
    return weather(height, 260, ((4, 220), (2, 160), (1, 60)), seed=2, keep=0.3, rain=0.018, capacity=1.1, talus=1.0)


if __name__ == "__main__":
    BUILD.mkdir(exist_ok=True)
    np.savez_compressed(BUILD / "terrain.npz", island=island().numpy().astype("f4"), far=far_range().numpy().astype("f4"))
