"""Renders the phone with a drawn deck on its glass, on a transparent ground.

blender -b -P phone.py -- <decks folder> <out folder> <locale> [shot ...]
"""
import math
import os
import sys
import time

import bpy
from mathutils import Vector

decks, out, locale, *only = sys.argv[sys.argv.index("--") + 1:]
os.makedirs(out, exist_ok=True)

# Camera: where it looks on the phone (cm), from which side and how far, and its lens.
SHOTS = {
    "play": dict(deck="one", ground="#000000", at=(-0.15, 0.35, 0), up=30, side=-24, far=12.5, lens=85, fstop=1.6, back=330, left=420, focus=(0, -0.6, 0)),
    "hero": dict(deck="home", ground="#1E6EF4", at=(0, 2.6, 0), up=50, side=0, far=30, lens=50),
    "reply": dict(deck="reply", ground="#B95087", at=(0, 3.4, 0), up=44, side=0, far=30, lens=50),
    "deploy": dict(deck="deploy", ground="#C35047", at=(4.6, 1.0, 0), up=46, side=24, far=30, lens=50),
    "shot": dict(deck="shot", ground="#956F03", at=(-4.8, 1.0, 0), up=46, side=-24, far=30, lens=50),
    "undo": dict(deck="undo", ground="#171719", at=(0, 0, 0), up=66, side=0, far=34, lens=50),
    "music": dict(deck="music", ground="#8861C4", at=(5.4, 2.9, 0), up=42, side=20, far=29, lens=50),
    "code": dict(deck="code", ground="#8861C4", at=(5.4, 2.9, 0), up=42, side=20, far=29, lens=50),
    "call": dict(deck="call", ground="#8861C4", at=(5.4, 2.9, 0), up=42, side=20, far=29, lens=50),
    "grid": dict(deck="grid", ground="#158283", at=(-7.6, 0.6, 0), up=52, side=-20, far=44, lens=50, tablet=True),
    "tall": dict(deck="tall", ground="#B95087", at=(0, 3.6, 0), up=52, side=0, far=37, lens=50, tall=True),
    "make": dict(deck="make", ground="#B95B09", at=(4.6, 2.3, 0), up=46, side=20, far=30, lens=50),
}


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
    tablet = shot.get("tablet")
    w, h, depth, r = (24.8, 18.7, 0.6, 1.5) if tablet else (15.0, 7.15, 0.82, 1.15)
    if shot.get("tall"):
        w, h = h, w
    rim = 0.62 if tablet else 0.17

    metal, _ = principled("metal", **{"Base Color": (0.42, 0.42, 0.44, 1), "Metallic": 1.0, "Roughness": 0.26})
    bezel, _ = principled("bezel", **{"Base Color": (0.002, 0.002, 0.002, 1), "Roughness": 0.12, "Specular IOR Level": 0.3})
    screen, node = principled("screen", **{"Base Color": (0, 0, 0, 1), "Roughness": 0.07, "Specular IOR Level": 0.3, "Emission Strength": 1.0})
    texture = screen.node_tree.nodes.new("ShaderNodeTexImage")
    texture.image = bpy.data.images.load(os.path.abspath(f"{decks}/{shot['deck']}-{locale}.png"))
    texture.interpolation, texture.extension = "Cubic", "CLIP"
    screen.node_tree.links.new(texture.outputs["Color"], node.inputs["Emission Color"])

    slab("body", w, h, r, -depth, 0, metal, bevel=0.2)
    slab("bezel", w - 0.22, h - 0.22, r - 0.11, -0.05, 0.012, bezel)
    glass = slab("screen", w - 2 * rim, h - 2 * rim, r - rim * 0.8, 0.0, 0.016, screen).data
    # The drawing keeps its shape: 2400 x 1800 on a tablet, 2600 x 1200 on a phone, 1200 x 2600 on one held upright.
    width = w - 2 * rim
    height = width / (4 / 3 if tablet else 1200 / 2600 if shot.get("tall") else 2600 / 1200)
    uv = glass.uv_layers.new()
    for loop in glass.loops:
        point = glass.vertices[loop.vertex_index].co
        uv.data[loop.index].uv = (point.x / width + 0.5, point.y / height + 0.5)
    for x in () if shot.get("tall") else (-w * 0.27, -w * 0.17):  # volume buttons
        slab("button", 1.2, 0.16, 0.07, -depth * 0.62, -depth * 0.36, metal, bevel=0.03).location = (x, h / 2 + 0.01, 0)

    # The ground's own color lights the metal, and two softboxes draw its edges.
    dark = shot["ground"] in ("#000000", "#171719")
    world = bpy.data.worlds.new("ground")
    scene.world = world
    world.use_nodes = True
    background = world.node_tree.nodes["Background"]
    background.inputs["Color"].default_value = rgb(shot["ground"])
    background.inputs["Strength"].default_value = 0.55
    light("back", (-6, 26, 13), (34, 5), shot.get("back", 3400 if dark else 5200))
    light("left", (-26, -4, 12), (5, 24), shot.get("left", 1300 if dark else 1500))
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
    up, turn, at = math.radians(shot["up"]), math.radians(shot["side"]), Vector(shot["at"])
    eye.location = at + Vector((math.sin(turn) * math.cos(up), -math.cos(turn) * math.cos(up), math.sin(up))) * shot["far"]
    eye.rotation_euler = (at - eye.location).to_track_quat("-Z", "Y").to_euler()
    camera.lens = shot["lens"]
    if "fstop" in shot:
        camera.dof.use_dof = True
        camera.dof.focus_distance = (eye.location - Vector(shot["focus"])).length
        camera.dof.aperture_fstop = shot["fstop"] / 10
    bpy.context.collection.objects.link(eye)
    scene.camera = eye

    scene.render.engine = "CYCLES"
    preferences = bpy.context.preferences.addons["cycles"].preferences
    preferences.compute_device_type = "METAL"
    preferences.get_devices()
    for device in preferences.devices:
        device.use = device.type == "METAL"
    scene.cycles.device = "GPU"
    scene.cycles.samples = int(os.environ.get("SAMPLES", 96))
    scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.view_settings.view_transform = "Standard"  # keeps the brand's colors as they are
    scene.render.resolution_x, scene.render.resolution_y = (1080, 1920) if shot.get("tall") else (1920, 1080)
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    return scene


for name, shot in SHOTS.items():
    if only and name not in only:
        continue
    scene = build(shot)
    scene.render.filepath = os.path.abspath(f"{out}/{name}-{locale}.png")
    start = time.time()
    bpy.ops.render.render(write_still=True)
    print(f"SHOT {name} {time.time() - start:.1f}s", flush=True)
