"""Pack the fly's body for the page: physics model, display meshes, recorded steps and recorded grooming.

Run inside a flygym checkout's environment, plus `fast-simplification`:
  python tools/build_body.py <grooming joint_angles.pkl from NeuroMechFly> <output folder>
"""
import gzip, json, pickle, sys, tempfile
from pathlib import Path
import mujoco as mj, numpy as np, yaml
from fast_simplification import simplify
from flygym import assets_dir
from flygym.compose import FlatGroundWorld
from flygym.compose.fly.neuromechfly import NEUROMECHFLY_FULLSIZE_MESH_DIR
from flygym.utils.assets_lazy_loading import lazy_load_asset_dir
from flygym.utils.math import Rotation3D
from flygym_demo.complex_terrain.common import make_locomotion_fly
from flygym_demo.complex_terrain.preprogrammed import PreprogrammedSteps

# Joint, adhesion and actuator values of flygym's own browser demo (scripts/dev/build_wasm_game_assets.py).
fly = make_locomotion_fly(name="fly", joint_stiffness=10, joint_damping=0.5, passive_tarsus_stiffness=10, passive_tarsus_damping=0.5,
                          actuator_gain=150, actuator_forcerange=(-30, 30), add_adhesion=True, adhesion_gain=10)
world = FlatGroundWorld(name="table", half_size=300)
world.add_fly(fly, (0, 0, 0.5), Rotation3D("quat", (1, 0, 0, 0)))
files, tmp = {}, Path(tempfile.mkdtemp())
world.save_xml_with_assets(tmp, "fly.xml")
model = mj.MjModel.from_xml_path(str(tmp / "fly.xml"))
for f in sorted(tmp.iterdir()):
    files[f.name] = f.read_bytes()

steps, legs = PreprogrammedSteps(), list(PreprogrammedSteps.legs)
phase = np.linspace(0, 2 * np.pi, 180, endpoint=False)
table = np.stack([steps._psi_funcs[l](phase).T for l in legs])
swing = [steps.swing_period[l].tolist() for l in legs]
name = lambda kind, i: mj.mj_id2name(model, kind, i)
act = [name(mj.mjtObj.mjOBJ_ACTUATOR, i) for i in range(model.nu)]
ctrl = [[next(i for i, a in enumerate(act) if f"{l}_{child}-{axis}" in a) for _, child, axis in PreprogrammedSteps.dofs_per_leg] for l in legs]
grip = [next(i for i, a in enumerate(act) if l in a and i not in sum(ctrl, [])) for l in legs]


class NumbersOnly(pickle.Unpickler):
    def find_class(self, module, cls):
        if (module, cls) == ("numpy.core.multiarray", "scalar"):
            return np._core.multiarray.scalar
        if (module, cls) == ("numpy", "dtype"):
            return np.dtype
        raise ValueError(f"unexpected {module}.{cls} in pickle")


with open(sys.argv[1], "rb") as f:
    raw = NumbersOnly(f).load()
DOFS = ["ThC_pitch", "ThC_roll", "ThC_yaw", "CTr_pitch", "CTr_roll", "FTi_pitch", "TiTa_pitch"]
groom = np.stack([[np.asarray(raw[f"{l}_leg"][d], float) for d in DOFS] for l in ("LF", "RF")]).transpose(2, 0, 1)
groom[:, 1][:, [1, 2, 4]] *= -1  # right roll and yaw, as PreprogrammedSteps does

# Where are the front feet in each frame? Keep the stretch that spends most time at the head.
data = mj.MjData(model)
mj.mj_resetDataKeyframe(model, data, 0)
qadr = [[model.jnt_qposadr[model.actuator_trnid[c, 0]] for c in ctrl[k]] for k in (0, 3)]
body = {name(mj.mjtObj.mjOBJ_BODY, i).split("/")[-1]: i for i in range(model.nbody)}
tips = np.zeros((len(groom), 2, 3))
for t in range(len(groom)):
    for s in (0, 1):
        data.qpos[qadr[s]] = groom[t, s]
    mj.mj_kinematics(model, data)
    tips[t] = [data.xpos[body[f"{l}f_tarsus5"]] - data.xpos[body["c_thorax"]] for l in "lr"]
at_head = (tips[:, :, 2] > -0.55).all(1)
FPS, LEN = 100, 400
score = np.convolve(at_head, np.ones(LEN), "valid")
busy = np.convolve(np.abs(np.diff(groom, axis=0, prepend=groom[:1])).sum((1, 2)), np.ones(LEN), "valid")
start = int((score * busy).argmax())
clip = groom[start : start + LEN]
print(f"grooming: {at_head.mean():.0%} of frames have both feet at the head; using {start/FPS:.2f} to {(start+LEN)/FPS:.2f} s, {score[start]/LEN:.0%} at the head")

# Display meshes: the detailed scans, thinned where they are far denser than a screen can show.
KEEP = {"c_head": 24000, "l_eye": 5000, "l_arista": 7000, "l_wing": 8000, "l_pedicel": 5000}
src, meshes, blob = Path(lazy_load_asset_dir(NEUROMECHFLY_FULLSIZE_MESH_DIR)), {}, []
rig = yaml.safe_load((assets_dir / "model/neuromechfly/rigging.yaml").read_text())
for part in (p for p in rig if (src / f"{p}.stl").exists()):
    d = np.frombuffer((src / f"{part}.stl").read_bytes()[84:], np.dtype([("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")]))
    v, f = np.unique(d["v"].reshape(-1, 3) * 1000, axis=0, return_inverse=True)
    f = f.reshape(-1, 3)
    if len(f) > KEEP.get(part, 1e9):
        v, f = simplify(v.astype(np.float32), f.astype(np.int32), target_count=KEEP[part])
    lo, size = v.min(0), max(np.ptp(v, 0).max(), 1e-6)
    assert len(v) < 65536
    q = np.round((v - lo) / size * 65535).astype(np.uint16)
    meshes[part] = {"lo": lo.tolist(), "size": float(size), "verts": len(q), "tris": len(f)}
    blob += [q.tobytes(), f.astype(np.uint16).tobytes()]

# Legs and thorax move with the physics; the rest hangs from the thorax and is posed by the page.
HANGS = {"c_head": "c_thorax", "c_rostrum": "c_head", "c_haustellum": "c_rostrum", "c_abdomen12": "c_thorax", "c_abdomen3": "c_abdomen12",
         "c_abdomen4": "c_abdomen3", "c_abdomen5": "c_abdomen4", "c_abdomen6": "c_abdomen5", "l_eye": "c_head", "l_pedicel": "c_head",
         "l_funiculus": "l_pedicel", "l_arista": "l_funiculus", "l_haltere": "c_thorax", "l_wing": "c_thorax"}
bodies = [{"name": n, "id": i} for n, i in body.items() if n == "c_thorax" or n[1] in "fmh" and n[2] == "_"]
parts = [{"name": n, "on": on, "pos": rig[n]["pos"], "quat": rig[n]["quat"]} for n, on in HANGS.items()]
mj.mj_resetDataKeyframe(model, data, 0)
meta = {"bodies": bodies, "parts": parts, "meshes": meshes, "legs": legs, "ctrl": ctrl, "grip": grip, "mass": float(model.body_mass.sum()),
        "steps": table.round(4).tolist(), "swing": swing, "neutral": np.stack([steps.neutral_pos[l][:, 0] for l in legs]).round(4).tolist(),
        "groom": clip.round(3).tolist(), "groomFps": FPS, "files": {k: len(v) for k, v in files.items()}}
head = json.dumps(meta).encode()
head += b" " * (-(len(head) + 4) % 4)
out = Path(sys.argv[2]) / "body.bin"
out.write_bytes(gzip.compress(np.uint32(len(head)).tobytes() + head + b"".join(blob) + b"".join(files.values()), 9, mtime=0))
print(f"{len(bodies)} bodies, {sum(m['tris'] for m in meshes.values()):,} display triangles, mass {meta['mass']:.6f} g, body.bin {out.stat().st_size/1e6:.1f} MB; grip {grip}")
