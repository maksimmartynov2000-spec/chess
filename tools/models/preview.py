"""Быстрый показ статуй при лепке: python tools/models/preview.py pawn queen … → .work/prev-*.png"""
import sys, os, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import numpy as np
from concurrent.futures import ProcessPoolExecutor
import figures, sdf

H = .007
LO, HI = (-.42, -.48, -.01), (.46, .52, 1.96)


def job(a):
    name, p = a
    return figures.field(name, p)


def pts(name, n):
    from skimage.measure import marching_cubes
    ex = ProcessPoolExecutor(4)
    pool = lambda f, jobs: [r[0] for r in ex.map(job, [(name, (j * H + np.array(LO)).astype(np.float32)) for j in jobs])]
    vol = sdf.grid_eval(lambda q: figures.field(name, q), LO, HI, H, pool)
    v, f, _, _ = marching_cubes(vol, 0)
    v = v * H + np.array(LO)
    m = np.concatenate([r[1] for r in ex.map(job, [(name, c.astype(np.float32)) for c in np.array_split(v, 16)])])
    return v, f, m


def main():
    names = sys.argv[1:] or list(figures.MAKE)
    data = {n: pts(n, 0) for n in names}
    import bpy
    out = Path(__file__).resolve().parents[2] / '.work'
    out.mkdir(exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 24
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 3
    mat = bpy.data.materials.new('s')
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes['Principled BSDF']
    at = nt.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'm'
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'
    mx.inputs[6].default_value = (.2, .25, .32, 1); mx.inputs[7].default_value = (.55, .33, .14, 1)
    nt.links.new(at.outputs['Fac'], mx.inputs[0]); nt.links.new(mx.outputs[2], b.inputs['Base Color'])
    b.inputs['Metallic'].default_value = .55; b.inputs['Roughness'].default_value = .42
    views = os.environ.get('VIEWS', '30,180').split(',')
    i = 0
    for n in names:
        v, f, m = data[n]
        for ang in views:
            me = bpy.data.meshes.new(n); me.from_pydata(v.tolist(), [], f.tolist())
            me.attributes.new('m', 'FLOAT', 'POINT').data.foreach_set('value', m.astype(np.float32))
            me.polygons.foreach_set('use_smooth', np.ones(len(f), bool)); me.materials.append(mat)
            o = bpy.data.objects.new(n, me); sc.collection.objects.link(o)
            o.location = (i * .95, 0, 0); o.rotation_euler = (0, 0, np.radians(180 + float(ang))); i += 1
        print(n, len(f), v.min(0).round(2), v.max(0).round(2))
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (.10, .14, .22, 1)
    def light(loc, col, e, size=1.5):
        l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.color = col; l.size = size
        o = bpy.data.objects.new('l', l); sc.collection.objects.link(o); o.location = loc
        import mathutils
        o.rotation_euler = (mathutils.Vector((loc[0] * .2 + (i - 1) * .38, 0, .8)) - o.location).to_track_quat('-Z', 'Y').to_euler()
    cx = (i - 1) * .475
    light((cx - 3, -4, 4), (.8, .9, 1), 260 * max(1, i / 3), 2)
    light((cx + 4, 2, 2), (1, .55, .2), 260 * max(1, i / 3), 1.5)
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'
    zoom = float(os.environ.get('ZOOM', 1)); cz = float(os.environ.get('CZ', .9))
    cam.ortho_scale = max(i * .95, 2.05) / zoom if os.environ.get('ZOOM') else max(i * .95, 2.05)
    co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co)
    el = np.radians(float(os.environ.get('EL', 12)))
    co.location = (cx, -6 * np.cos(el), cz + 6 * np.sin(el)); co.rotation_euler = (np.pi / 2 - el, 0, 0); sc.camera = co
    W = int(os.environ.get('W', min(1800, max(700, i * 330))))
    sc.render.resolution_x = W; sc.render.resolution_y = int(W * 2.05 / max(i * .95, 2.05)) if not os.environ.get('ZOOM') else W
    sc.view_settings.view_transform = 'Standard'
    sc.render.filepath = str(out / f'prev-{"-".join(names)}.png')
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    t = time.time(); main(); print('t', round(time.time() - t))
