"""Export to ONNX, then score exactly what the phone runs.

usage: export_eval.py <data.npz> <yolox_repo> <best.pt> <out.onnx>
The threshold is chosen on the validation split; the numbers to quote are the test ones.
"""
import json, sys
import numpy as np, onnxruntime as ort, torch
data, repo, ckpt, out = sys.argv[1:5]
sys.path.insert(0, repo); sys.path.insert(0, __file__.rsplit("/", 1)[0])
sys.argv = [sys.argv[0], data, repo, "", ""]
from train import build, load, empty_crop

m = build().eval(); m.load_state_dict(torch.load(ckpt, map_location="cpu")); d = np.load(data); S = d["train_x"].shape[1]
torch.onnx.export(m, (torch.zeros(1, 3, S, S),), out, input_names=["images"], output_names=["output"], opset_version=17, dynamo=False)
o = ort.SessionOptions(); o.intra_op_num_threads = 2
s = ort.InferenceSession(out, o)

def iou(a, B):
    lt = np.maximum(a[:2], B[:, :2]); rb = np.minimum(a[2:], B[:, 2:]); i = (rb - lt).clip(0).prod(1)
    return i / ((a[2:] - a[:2]).prod() + (B[:, 2:] - B[:, :2]).prod(1) - i + 1e-9)
def predict(im):
    p = s.run(None, {"images": im.transpose(2, 0, 1)[None].astype(np.float32)})[0][0]
    c = p[:, 4] * p[:, 5]; k = c > .02; p, c = p[k], c[k]; b = np.concatenate([p[:, :2] - p[:, 2:4] / 2, p[:, :2] + p[:, 2:4] / 2], 1)
    keep = []
    for i in np.argsort(-c):
        if not keep or iou(b[i], b[keep]).max() <= .45: keep.append(i)
    return b[keep], c[keep]
def collect(X, Y):
    """score, is-correct (IoU >= .5) for each detection; also per-image hits"""
    R = []; per = []
    for x, y in zip(X, Y):
        b, c = predict(x); g = np.concatenate([y[:, :2] - y[:, 2:] / 2, y[:, :2] + y[:, 2:] / 2], 1); used = set(); q = []
        for bb, cc in zip(b, c):
            v = iou(bb, g) if len(g) else np.zeros(1)
            if used: v[list(used)] = 0
            j = int(v.argmax()); ok = v[j] >= .5
            if ok: used.add(j)
            R.append((cc, ok)); q.append((cc, ok))
        per.append(q)
    return np.array(R, float), sum(map(len, Y)), per
def ap(R, n):
    R = R[np.argsort(-R[:, 0])]; tp = R[:, 1].cumsum(); r, p = tp / n, tp / np.arange(1, len(R) + 1)
    p = np.maximum.accumulate(p[::-1])[::-1]
    return float(np.sum(np.diff(np.concatenate([[0], r])) * p))
def pr(R, n, t): k = R[:, 0] >= t; tp = R[k, 1].sum(); return tp / max(k.sum(), 1), tp / n

V, nv, _ = collect(*load(d, "val"))
f = lambda t: (lambda p, r: 2 * p * r / (p + r + 1e-9))(*pr(V, nv, t))
t = float(max(np.arange(.1, .8, .025), key=f))
X, Y = load(d, "test"); T, nt, per = collect(X, Y); p, r = pr(T, nt, t)
rng = np.random.default_rng(0); crops = [c for x, y in zip(X, Y) if (c := empty_crop(x, y, rng)) is not None]
fp = lambda Z: float(np.mean([(predict(z)[1] >= t).any() for z in Z]))
res = dict(threshold=round(t, 3), val_ap50=ap(V, nv), test_ap50=ap(T, nt), test_precision=p, test_recall=r,
           test_photos=len(X), test_photos_with_a_correct_box=float(np.mean([any(o and c >= t for c, o in q) for q in per])),
           false_alarm_street_scenes=fp(d["neg_test"]), n_street=len(d["neg_test"]), false_alarm_plain_road_crops=fp(crops), n_crops=len(crops))
print(json.dumps({k: round(float(v), 3) for k, v in res.items()}, indent=1))
