"""Renders the phone for each pose in a list, with its screen off. The film draws the keys over it.

blender -b -P phone.py -- <jobs.json> <out folder> <width> <part> <parts>
"""
import json
import math
import os
import sys
import time

import bpy
from mathutils import Vector

jobs, out, size, part, parts = sys.argv[sys.argv.index("--") + 1:]
size, part, parts = int(size), int(part), int(parts)
os.makedirs(out, exist_ok=True)

def rgb(value):
    c = [int(value[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1,)


def outline(w, h, r, n=2.5, steps=20):
    """A rounded rectangle whose corners are superellipses, as on real phones."""
    points = []
    for quarter, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for i in range(steps + 1):
            a = math.pi / 2 * i / steps
            if quarter % 2:
                a = math.pi / 2 - a
            x, y = max(math.cos(a), 0) ** (2 / n), max(math.sin(a), 0) ** (2 / n)
            points.append((sx * (w / 2 - r + r * x), sy * (h / 2 - r + r * y)))
    return points


def slab(name, w, h, r, z0, z1, material, bevel=0.0):
    points = outline(w, h, r)
    n = len(points)
    vertices = [(x, y, z0) for x, y in points] + [(x, y, z1) for x, y in points]
    faces = [tuple(range(n, 2 * n)), tuple(reversed(range(n)))] + [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if bevel:
        edge = obj.modifiers.new("edge", "BEVEL")
        edge.width, edge.segments, edge.limit_method, edge.angle_limit = bevel, 8, "ANGLE", math.radians(60)
        for polygon in mesh.polygons:
            polygon.use_smooth = True
        obj.modifiers.new("normals", "WEIGHTED_NORMAL")
    return obj


def principled(name, **values):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    node = material.node_tree.nodes["Principled BSDF"]
    for key, value in values.items():
        node.inputs[key].default_value = value
    return material, node


def light(name, location, size, power):
    data = bpy.data.lights.new(name, "AREA")
    data.shape, data.size, data.size_y, data.energy = "RECTANGLE", size[0], size[1], power
    obj = bpy.data.objects.new(name, data)
    obj.location = location
    obj.rotation_euler = (-Vector(location)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(obj)


def build(shot):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.preferences.addon_enable(module="cycles")
    scene = bpy.context.scene
    w, h, depth, r, rim = (shot[k] for k in ("w", "h", "d", "r", "rim"))

    metal, _ = principled("metal", **{"Base Color": (0.42, 0.42, 0.44, 1), "Metallic": 1.0, "Roughness": 0.26})
    bezel, _ = principled("bezel", **{"Base Color": (0.002, 0.002, 0.002, 1), "Roughness": 0.12, "Specular IOR Level": 0.3})
    screen, _ = principled("screen", **{"Base Color": (0, 0, 0, 1), "Roughness": 0.07, "Specular IOR Level": 0.3})
    slab("body", w, h, r, -depth, 0, metal, bevel=0.2)
    slab("bezel", w - 0.22, h - 0.22, r - 0.11, -0.05, 0.012, bezel)
    slab("screen", w - 2 * rim, h - 2 * rim, r - rim * 0.8, 0.0, 0.016, screen)
    for x in (-w * 0.27, -w * 0.17):  # volume buttons
        slab("button", 1.2, 0.16, 0.07, -depth * 0.62, -depth * 0.36, metal, bevel=0.03).location = (x, h / 2 + 0.01, 0)

    # The ground's own color lights the metal, and two softboxes draw its edges.
    black = shot["ground"] == "#000000"
    dark = black or shot["ground"] == "#171719"
    world = bpy.data.worlds.new("ground")
    scene.world = world
    world.use_nodes = True
    background = world.node_tree.nodes["Background"]
    background.inputs["Color"].default_value = rgb(shot["ground"])
    background.inputs["Strength"].default_value = 0.55
    light("back", (-6, 26, 13), (34, 5), 330 if black else 3400 if dark else 5200)
    light("left", (-26, -4, 12), (5, 24), 420 if black else 1300 if dark else 1500)
    if not dark:
        side = 120
        plane = bpy.data.meshes.new("floor")
        plane.from_pydata([(-side, -side, 0), (side, -side, 0), (side, side, 0), (-side, side, 0)], [], [(0, 1, 2, 3)])
        floor = bpy.data.objects.new("floor", plane)
        floor.location.z = -3.4
        floor.is_shadow_catcher = True
        bpy.context.collection.objects.link(floor)

    camera = bpy.data.cameras.new("camera")
    eye = bpy.data.objects.new("camera", camera)
    bpy.context.collection.objects.link(eye)
    scene.camera = eye

    scene.render.engine = "CYCLES"
    preferences = bpy.context.preferences.addons["cycles"].preferences
    preferences.compute_device_type = "METAL"
    preferences.get_devices()
    for device in preferences.devices:
        device.use = device.type == "METAL"
    scene.cycles.device = "GPU"
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.cycles.denoising_use_gpu = True
    scene.render.use_persistent_data = True
    scene.render.film_transparent = True
    scene.view_settings.view_transform = "Standard"  # keeps the brand's colors as they are
    scene.render.resolution_x, scene.render.resolution_y = size, size * 9 // 16
    scene.render.image_settings.compression = 15
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    return scene


def aim(shot):
    eye = bpy.context.scene.camera
    up, turn, at = math.radians(shot["up"]), math.radians(shot["side"]), Vector((shot["x"], shot["y"], 0))
    eye.location = at + Vector((math.sin(turn) * math.cos(up), -math.cos(turn) * math.cos(up), math.sin(up))) * shot["far"]
    eye.rotation_euler = (at - eye.location).to_track_quat("-Z", "Y").to_euler()
    eye.data.lens = shot["lens"]
    eye.data.clip_start = 0.01


built = None
start = time.time()
todo = [job for i, job in enumerate(json.load(open(jobs))) if i % parts == part and not os.path.exists(f"{out}/{job['id']}.png")]
for n, job in enumerate(todo):
    body = [job[k] for k in ("ground", "w", "h", "d", "r", "rim")]
    if body != built:
        scene, built = build(job), body
    aim(job)
    # Written aside first, so a stopped run never leaves half a picture behind.
    scene.render.filepath = os.path.abspath(f"{out}/part-{part}.png")
    bpy.ops.render.render(write_still=True)
    os.replace(scene.render.filepath, f"{out}/{job['id']}.png")
print(f"DONE {len(todo)} in {time.time() - start:.0f}s", flush=True)
