"""Bounded Cycles rendering of a validated, self-contained Studio scene. No AI."""
import bpy, json, math, os, sys, time
from pathlib import Path

root = Path(sys.argv[sys.argv.index('--') + 1]).resolve()
settings = json.loads((root / 'settings.json').read_text())
started = time.monotonic()
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root / 'scene.glb'))
scene = bpy.context.scene
cameras = [o for o in scene.objects if o.type == 'CAMERA']
if len(cameras) != 1:
    raise RuntimeError('Une caméra est requise.')
scene.camera = cameras[0]
# Studio uses an artistic directional-light strength. glTF's lux -> Blender's
# radiant watts conversion divides it by 683; restore that chosen Studio strength.
for obj in scene.objects:
    if obj.type == 'LIGHT' and obj.data.type == 'SUN':
        obj.data.energy *= 683
        obj.data.angle = math.radians(2)
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 96
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = .015
scene.cycles.use_denoising = True
scene.cycles.denoiser = 'OPENIMAGEDENOISE'
scene.cycles.max_bounces = 8
scene.cycles.diffuse_bounces = 4
scene.cycles.glossy_bounces = 4
scene.cycles.transmission_bounces = 8
scene.cycles.transparent_max_bounces = 12
scene.cycles.seed = 0
scene.render.threads_mode = 'FIXED'
scene.render.threads = 1
aspect, edge = settings['aspect'], settings['longEdge']
scene.render.resolution_x = edge if aspect >= 1 else round(edge * aspect)
scene.render.resolution_y = round(edge / aspect) if aspect >= 1 else edge
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.image_settings.color_depth = '8'
scene.render.filepath = str(root / 'result.tmp.png')
scene.render.film_transparent = False
world = bpy.data.worlds.new('Studio sky')
world.use_nodes = True
scene.world = world
background = world.node_tree.nodes.get('Background')
background.inputs['Strength'].default_value = settings['environmentIntensity']
if (root / 'sky.hdr').exists():
    sky = world.node_tree.nodes.new('ShaderNodeTexEnvironment')
    sky.image = bpy.data.images.load(str(root / 'sky.hdr'))
    world.node_tree.links.new(sky.outputs['Color'], background.inputs['Color'])
else:
    background.inputs['Color'].default_value = (*settings['background'], 1)
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.view_settings.exposure = math.log2(settings['exposure'])
scene.view_settings.gamma = 1
# Geometry, placement and camera are never changed after import.
proof = {'engine': 'Cycles', 'blender': bpy.app.version_string, 'samples': 96,
         'width': scene.render.resolution_x, 'height': scene.render.resolution_y,
         'objects': sum(o.type == 'MESH' for o in scene.objects),
         'triangles': sum(len(o.data.loop_triangles) for o in scene.objects if o.type == 'MESH'),
         'cameraMatrix': [list(row) for row in scene.camera.matrix_world],
         'projection': [list(row) for row in scene.camera.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(), x=scene.render.resolution_x, y=scene.render.resolution_y)]}
bpy.ops.render.render(write_still=True)
os.replace(root / 'result.tmp.png', root / 'result.png')
proof['calculationMs'] = round((time.monotonic() - started) * 1000)
(root / 'proof.json').write_text(json.dumps(proof))
