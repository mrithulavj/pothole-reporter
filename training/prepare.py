"""Build a leak-free split: near-duplicate photos always land in the same split.

usage: prepare.py <pothole_dir> <no_pothole_train_dir> <no_pothole_test_dir> <out.npz> [size]
Images are letterboxed (top-left, grey 114) exactly like the web app does.
"""
import glob, os, sys, random
import cv2, imagehash, numpy as np
from PIL import Image

def letterbox(im, s):
    r = min(s / im.shape[0], s / im.shape[1])
    im = cv2.resize(im, (round(im.shape[1] * r), round(im.shape[0] * r)), interpolation=cv2.INTER_AREA if r < 1 else cv2.INTER_LINEAR)
    out = np.full((s, s, 3), 114, np.uint8)
    out[:im.shape[0], :im.shape[1]] = im
    return out, r

def main(pot, neg_tr, neg_te, out, size=416):
    random.seed(0)
    files = sorted(glob.glob(os.path.join(pot, "*.jpg")))
    H = np.array([imagehash.phash(Image.open(f).convert("RGB")).hash.ravel() for f in files])
    parent = list(range(len(files)))
    def find(i):
        while parent[i] != i: i = parent[i]
        return i
    for i in range(len(files)):
        for j in np.where((H[i + 1:] != H[i]).sum(1) <= 10)[0] + i + 1:
            parent[find(int(j))] = find(i)
    groups = {}
    for i in range(len(files)): groups.setdefault(find(i), []).append(i)
    order = list(groups.values()); random.shuffle(order)
    split = {"train": [], "val": [], "test": []}
    for g in order:
        k = "test" if len(split["test"]) < 125 else "val" if len(split["val"]) < 125 else "train"
        split[k] += g
    print("groups", len(groups), {k: len(v) for k, v in split.items()})
    data = {}
    for k, idx in split.items():
        X, Y = [], []
        for i in idx:
            im = cv2.imread(files[i]); h, w = im.shape[:2]
            b = np.array([[float(v) for v in l.split()[1:5]] for l in open(files[i][:-3] + "txt") if l.strip()], np.float32).reshape(-1, 4)
            x, r = letterbox(im, size)
            b = b * [w * r, h * r, w * r, h * r]          # cx cy w h in letterboxed pixels
            X.append(x); Y.append(b.astype(np.float32))
        data[k] = (X, Y)
        print(k, len(X), "boxes", sum(map(len, Y)))
    nt = [letterbox(cv2.imread(f), size)[0] for f in sorted(glob.glob(neg_tr + "/*.png"))[::3]]
    ne = [letterbox(cv2.imread(f), size)[0] for f in sorted(glob.glob(neg_te + "/*.png"))[::3]]
    d = {"neg_train": np.stack(nt), "neg_test": np.stack(ne)}
    for k, (X, Y) in data.items():
        d[k + "_x"] = np.stack(X); d[k + "_n"] = np.array([len(y) for y in Y]); d[k + "_y"] = np.concatenate(Y)
        d[k + "_f"] = np.array([os.path.basename(files[i]) for i in split[k]])
    np.savez(out, **d)

if __name__ == "__main__":
    main(*sys.argv[1:5], *(int(a) for a in sys.argv[5:]))
