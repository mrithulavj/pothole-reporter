"""Fine-tune COCO-pretrained YOLOX-tiny (Apache-2.0) to one class: pothole.

usage: train.py <data.npz> <yolox_repo> <yolox_tiny.pth> <out.pt> [epochs]
Runs on CPU; a GPU is used if there is one.
"""
import copy, math, sys, time
import cv2, numpy as np, torch
data, repo, weights, out = sys.argv[1:5]
epochs = int(sys.argv[5]) if len(sys.argv) > 5 else 20
sys.path.insert(0, repo)
from yolox.models import YOLOX, YOLOPAFPN, YOLOXHead

def build():
    m = YOLOX(YOLOPAFPN(0.33, 0.375), YOLOXHead(1, 0.375))
    for x in m.modules():
        if isinstance(x, torch.nn.BatchNorm2d): x.eps, x.momentum = 1e-3, 0.03
    return m

def load(d, k):
    ys = np.split(d[k + "_y"], np.cumsum(d[k + "_n"])[:-1])
    return d[k + "_x"], ys

def warp(im, b, S, rng):
    """random scale / shift / rotation / flip, then colour jitter"""
    if rng.random() < .5: im = im[:, ::-1]; b = b * [-1, 1, 1, 1] + [im.shape[1], 0, 0, 0]
    s = rng.uniform(.6, 1.5); a = math.radians(rng.uniform(-6, 6)); n = im.shape[0]
    c, q = s * math.cos(a), s * math.sin(a)
    M = np.array([[c, -q, 0], [q, c, 0]], np.float32)
    M[:, 2] = S / 2 - M[:, :2] @ [n / 2, n / 2] + rng.uniform(-.2, .2, 2) * S
    im = cv2.warpAffine(im, M, (S, S), borderValue=(114,) * 3)
    if len(b):
        x1, y1, x2, y2 = b[:, 0] - b[:, 2] / 2, b[:, 1] - b[:, 3] / 2, b[:, 0] + b[:, 2] / 2, b[:, 1] + b[:, 3] / 2
        P = np.stack([np.stack([x1, y1], 1), np.stack([x2, y1], 1), np.stack([x1, y2], 1), np.stack([x2, y2], 1)], 1) @ M[:, :2].T + M[:, 2]
        lo, hi = P.min(1), P.max(1); area = (hi - lo).prod(1)
        lo, hi = lo.clip(0, S), hi.clip(0, S); wh = hi - lo
        keep = (wh.min(1) > 3) & (wh.prod(1) > .3 * area)
        b = np.concatenate([(lo + hi) / 2, wh], 1)[keep]
    hsv = cv2.cvtColor(im, cv2.COLOR_BGR2HSV).astype(np.float32)
    hsv[..., 0] = (hsv[..., 0] + rng.uniform(-6, 6)) % 180
    hsv[..., 1] *= rng.uniform(.5, 1.5); hsv[..., 2] = hsv[..., 2] * rng.uniform(.6, 1.4)
    return cv2.cvtColor(hsv.clip(0, 255).astype(np.uint8), cv2.COLOR_HSV2BGR), b

def empty_crop(im, b, rng):
    """a pothole-free piece of a pothole photo: the hardest kind of negative"""
    n = im.shape[0]
    for _ in range(12):
        s = int(rng.uniform(.3, .7) * n); x, y = rng.integers(0, n - s, 2)
        hit = (b[:, 0] + b[:, 2] / 2 > x) & (b[:, 0] - b[:, 2] / 2 < x + s) & (b[:, 1] + b[:, 3] / 2 > y) & (b[:, 1] - b[:, 3] / 2 < y + s)
        c = im[y:y + s, x:x + s]
        if not hit.any() and (c == 114).all(2).mean() < .1: return cv2.resize(c, (n, n))

class Set(torch.utils.data.Dataset):
    def __init__(s, X, Y, neg, S): s.X, s.Y, s.neg, s.S, s.mosaic = X, Y, neg, S, True
    def __len__(s): return len(s.X)
    def one(s, i, S, rng):
        r = rng.random()
        if r < .08: return warp(s.neg[rng.integers(len(s.neg))], np.zeros((0, 4)), S, rng)
        if r < .18:
            c = empty_crop(s.X[i], s.Y[i], rng)
            if c is not None: return warp(c, np.zeros((0, 4)), S, rng)
        return warp(s.X[i], s.Y[i].astype(np.float64), S, rng)
    def __getitem__(s, i):
        rng = np.random.default_rng(); S = s.S
        if s.mosaic and rng.random() < .4:
            h = S // 2; im = np.zeros((S, S, 3), np.uint8); B = []
            for q, j in enumerate([i, *rng.integers(0, len(s), 3)]):
                p, b = s.one(j, h, rng); ox, oy = q % 2 * h, q // 2 * h
                im[oy:oy + h, ox:ox + h] = p; B.append(b + [ox, oy, 0, 0])
            b = np.concatenate(B)
        else: im, b = s.one(i, S, rng)
        t = np.zeros((60, 5), np.float32); b = b[:60]; t[:len(b), 1:] = b
        return torch.from_numpy(im.transpose(2, 0, 1).copy()).float(), torch.from_numpy(t)

if __name__ == "__main__":
    torch.manual_seed(0); cv2.setNumThreads(1)
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    d = np.load(data); X, Y = load(d, "train"); ds = Set(X, Y, d["neg_train"], X.shape[1])
    m = build(); sd = torch.load(weights, map_location="cpu", weights_only=False)["model"]; own = m.state_dict()
    ok = {k: v for k, v in sd.items() if k in own and own[k].shape == v.shape}
    m.load_state_dict(ok, strict=False)
    print("loaded", len(ok), "of", len(own), "tensors", flush=True)
    m.to(dev); ema = copy.deepcopy(m).eval()
    dec = [p for p in m.parameters() if p.ndim > 1]; nod = [p for p in m.parameters() if p.ndim <= 1]
    opt = torch.optim.AdamW([{"params": dec, "weight_decay": .02}, {"params": nod, "weight_decay": 0}], lr=1e-3)
    dl = torch.utils.data.DataLoader(ds, 16, shuffle=True, drop_last=True, num_workers=1, persistent_workers=False)
    total = epochs * len(dl); it = 0; t0 = time.time()
    for ep in range(epochs):
        m.train(); ds.mosaic = ep < epochs * .75; tot = 0
        for x, t in dl:
            lr = 1e-3 * min(1, (it + 1) / 60) * (.03 + .97 * .5 * (1 + math.cos(math.pi * it / total)))
            for g in opt.param_groups: g["lr"] = lr
            loss = m(x.to(dev), t.to(dev))["total_loss"]
            opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(m.parameters(), 10.); opt.step()
            it += 1; tot += float(loss); k = .998 * (1 - math.exp(-it / 150))
            with torch.no_grad():
                for a, b in zip(ema.state_dict().values(), m.state_dict().values()):
                    a.mul_(k).add_(b, alpha=1 - k) if a.is_floating_point() else a.copy_(b)
        torch.save(ema.state_dict(), out)
        print(f"epoch {ep + 1}/{epochs} loss {tot / len(dl):.3f} {time.time() - t0:.0f}s", flush=True)
