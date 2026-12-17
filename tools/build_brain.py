"""Turn the MaleCNS v1.0 tables into the files the page loads.

Usage: python tools/build_brain.py <folder with the three .feather files> <output folder>
Get them from gs://flyem-male-cns/v1.0/connectome-data/flat-connectome/ (CC BY 4.0).
"""
import gzip, json, sys
from pathlib import Path
import numpy as np, pandas as pd, pyarrow.feather as feather

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
MIN_CONTACTS = 5  # same cut-off as Shiu et al. 2024
table = lambda name, **k: feather.read_table(SRC / name, **k).to_pandas()

a = table("body-annotations-male-cns-v1.0-minconf-0.5.feather")
a = a[a.superclass.notna()].drop_duplicates("bodyId")
nt = table("body-neurotransmitters-male-cns-v1.0.feather", columns=["body", "consensus_nt"]).drop_duplicates("body").set_index("body").consensus_nt
a["nt"] = a.bodyId.map(nt).astype(str)
# Sensory cells have no cell body in the volume, so their side comes from the nerve root.
a["side"] = a.somaSide.where(a.somaSide.isin(["L", "R"]), a.rootSide)
for c in ("superclass", "class", "subclass", "type", "side"):
    a[c] = a[c].astype(object).where(a[c].notna(), "").astype(str)
# Neighbours in this order belong together, so quiet stretches can be skipped by the engine.
a = a.sort_values(["superclass", "type", "side", "bodyId"], kind="stable").reset_index(drop=True)

ids = pd.Index(a.bodyId)
t = feather.read_table(SRC / "connectome-weights-male-cns-v1.0-minconf-0.5-significant-only.feather", columns=["body_pre", "body_post", "weight"])
pre, post, w = ids.get_indexer(t["body_pre"].to_numpy()), ids.get_indexer(t["body_post"].to_numpy()), t["weight"].to_numpy()
keep = (pre >= 0) & (post >= 0) & (w >= MIN_CONTACTS)
pre, post, w = pre[keep], post[keep], np.minimum(w[keep], 32767)
order = np.lexsort((post, pre))
pre, post, w = pre[order], post[order], w[order]
# GABA and glutamate inhibit (Shiu et al.); histamine, the photoreceptor transmitter, does too.
# Local neurons of the antennal lobe are mostly GABAergic, and the excitatory ones couple
# mainly through gap junctions (Wilson & Laurent 2005, Yaksi & Wilson 2010). The table calls
# 137 of them cholinergic, which makes any smell start a loop that never ends.
sign = np.where(a.nt.isin(["gaba", "glutamate", "histamine"]) | (a["class"] == "ALLN"), -1, 1)

def varint(x):
    x = np.asarray(x, np.uint32)
    b = np.stack([(x >> (7 * i)) & 127 for i in range(3)], 1).astype(np.uint8)
    n = 1 + (x >= 1 << 7) + (x >= 1 << 14)
    assert x.max() < 1 << 21
    k = np.arange(3)[None]
    b[k < (n - 1)[:, None]] |= 128
    return b[k < n[:, None]].tobytes()

count = np.bincount(pre, minlength=len(a))
start = np.concatenate([[0], np.cumsum(count)])
gap = np.diff(post, prepend=0)
first = start[:-1][count > 0]
gap[first] = post[first]
somas = np.full((len(a), 3), np.nan)
ok = a.somaLocation.notna().to_numpy()
somas[ok] = np.stack(a.somaLocation[ok].to_numpy())
# 8 nm voxels to 0.1 micrometre, 0 = not known
pos = np.where(np.isnan(somas), 0, np.round(somas * 0.08)).astype(np.uint16)

OUT.mkdir(parents=True, exist_ok=True)
names, name = np.unique(a.type.to_numpy(), return_inverse=True)
kinds, kind = np.unique(a.superclass.to_numpy(), return_inverse=True)
side = a.side.map({"L": 1, "R": 2}).fillna(0).to_numpy(np.uint8)
parts = [varint(count), (sign < 0).astype(np.uint8).tobytes(), pos.tobytes(), varint(gap), varint(w), varint(name), kind.astype(np.uint8).tobytes(), side.tobytes()]
head = json.dumps({"n": len(a), "edges": len(w), "parts": [len(p) for p in parts], "names": names.tolist(), "kinds": kinds.tolist()}).encode()
head += b" " * (-(len(head) + 4) % 4)
(OUT / "brain.bin").write_bytes(gzip.compress(np.uint32(len(head)).tobytes() + head + b"".join(parts), 9, mtime=0))
a[["bodyId", "type", "superclass", "class", "subclass", "side", "nt", "receptorType", "synonyms", "flywireType", "entryNerve", "exitNerve", "somaNeuromere"]].to_pickle(SRC / "cells.pkl")
start.astype(np.uint32).tofile(SRC / "ptr.bin"); post.astype(np.uint32).tofile(SRC / "post.bin"); (w * sign[pre]).astype(np.int16).tofile(SRC / "w.bin")
print(f"{len(a):,} neurons, {len(w):,} connections, {int(w.sum()):,} contacts, {ok.sum():,} with a position, brain.bin {(OUT/'brain.bin').stat().st_size/1e6:.1f} MB")
