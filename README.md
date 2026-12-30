# pothole-reporter

On-device pothole detection from phone photos, with rule-based severity grading, repair recommendation and complaint routing for roads in Tamil Nadu, India.

A single-class YOLOX-tiny detector (5.0 M parameters) runs in the browser through ONNX Runtime Web. Inference happens on the phone: photos are not uploaded, there is no backend, and the app works offline after the first visit.

<img src="docs/home.png" width="260" alt="Opening screen of the app: photo buttons above a drawing of a pothole with an A4 sheet beside it for scale">

**Contents:** [Results](#results) · [Method](#method) · [Architecture](#architecture) · [Quick start](#quick-start) · [Reproducing the model](#reproducing-the-model) · [Limitations](#limitations) · [Licence and citation](#licence-and-citation)

## Results

| Metric (held-out test split) | Value |
|---|---:|
| AP@0.5 | 0.661 |
| Precision | 0.641 |
| Recall | 0.679 |
| Photos with at least one correct box | 89.7% (n = 126) |
| False-alarm rate, street scenes without labelled potholes (CamVid) | 1.3% (n = 78) |
| False-alarm rate, pothole-free crops of test photos | 18.8% (n = 32) |

Weights: epoch 18 of 18, EMA. Confidence threshold: 0.25. AP@0.5 on the validation split is 0.604.

In practice, about one box in three is wrong and about one pothole in three is missed, which is why the app asks the user to confirm, remove or add boxes before reporting.

**Protocol.** A detection is correct at IoU ≥ 0.5, with each ground-truth box matched at most once. Non-maximum suppression uses IoU 0.45. The confidence threshold is the one that maximises F1 on the validation split, and is then applied unchanged to the test split. A false alarm is an image with at least one detection above that threshold. Metrics are computed on the exported ONNX file, not the PyTorch model.

The last two rows are reported separately because they measure different things: CamVid tests ordinary street scenes, while the crops test bare road surface with texture close to the potholes themselves. The crop set is small, so treat its rate as indicative.

## Method

### Detection

| | |
|---|---|
| Model | YOLOX-tiny (depth 0.33, width 0.375), one class |
| Initialisation | COCO weights; 456 of 462 tensors transfer, and the class-prediction layers are re-initialised |
| Input | 416 × 416, aspect-preserving letterbox, BGR, 0 to 255 |
| Optimiser | AdamW, peak learning rate 1e-3, 60-step warm-up, cosine decay to 3%, weight decay 0.02 |
| Schedule | 18 epochs, batch size 16, weight EMA |
| Augmentation | Flip, scale, shift, rotation up to 6°, HSV jitter; 4-image mosaic until the last quarter of training |

**Data.** 1,243 labelled photos from [jaygala24/pothole-detection](https://github.com/jaygala24/pothole-detection) (Chitale et al., 2020).

| Split | Photos | Boxes |
|---|---:|---:|
| Train | 991 | 3,238 |
| Validation | 126 | 417 |
| Test | 126 | 421 |

**Leakage control.** The photos were collected from the web and include near-duplicates. They are clustered by perceptual hash (Hamming distance ≤ 10, single linkage, giving 865 clusters), and each cluster is assigned whole to one split.

**Negatives.** Every photo in the source dataset contains a pothole, so a detector trained on it alone has never seen an intact road. Two kinds of negative are mixed in: CamVid street scenes (123 for training; 78 others for testing) and pothole-free crops cut from the training photos.

### Severity

Severity is computed by rule, not learned. It is the worse of two classes, following the pothole categories in IRC:82-2015:

| Class | Depth | Width |
|---|---|---|
| Small | ≤ 25 mm | ≤ 200 mm |
| Medium | 25 to 50 mm | 200 to 500 mm |
| Large | > 50 mm | > 500 mm |

- **Depth** is entered by the user. Metric depth is not recoverable from one uncalibrated photo. An unknown depth, such as a water-filled hole, never grades below Medium and is flagged in the report.
- **Width** is entered by the user, or measured in the image against a reference object of known length such as an A4 sheet.

### Repair recommendation

| Severity | Recommendation |
|---|---|
| Small | Clean and fill |
| Medium | Cut and patch |
| Large | Full-depth patch |

Standing water, cracking around the hole, and four or more potholes in one photo add further advice. These follow common maintenance practice; they are not quoted from IRC:82, and an engineer should confirm them.

### Routing

Reverse geocoding (OpenStreetMap Nominatim, only when the user asks) returns the road's reference number, which suggests the owner. The user confirms it.

| Road | Rule | Channel |
|---|---|---|
| National Highway | `NH` reference | 1033 |
| State or district highway | `SH`, `MDR` or `ODR` reference | Namma Saalai app |
| Chennai city street | Other road in Chennai | WhatsApp 9445061913, or 1913 |
| Other | Any other road | 1100 |

**Namma Saalai is a manual handoff.** No public API was found, so the app copies the report and opens the store page; the user submits it. If an API becomes available, `send()` in `web/app.js` is the integration point. The app never sends anything by itself.

## Architecture

```mermaid
flowchart LR
  P[Phone photo] --> E[EXIF: GPS, time]
  P --> D[Detector: ONNX, WebAssembly]
  D --> U[User confirms boxes, width, depth]
  U --> S[Severity and repair rules]
  E --> R[Road owner lookup]
  S --> T[Report]
  R --> T
  T --> H[Namma Saalai, WhatsApp or helpline]
  T --> L[Local log, CSV export]
```

Plain JavaScript modules, with no framework or build step.

| Path | Responsibility |
|---|---|
| `web/detect.js` | Model loading, preprocessing, box decoding, non-maximum suppression |
| `web/rules.js` | Severity, repair, routing and report text; pure functions with no DOM access |
| `web/exif.js` | GPS and capture-time reader for JPEG |
| `web/app.js` | Interface, location, sharing, log |
| `web/sw.js` | Offline cache |
| `training/` | Data preparation, training, export and evaluation |
| `tests/` | Unit tests for the rules, EXIF reader and box decoding |

## Quick start

Requires Python 3 to serve the files, and Node.js 22 for the tests.

```bash
git clone https://github.com/mrithulavj/pothole-reporter.git
```

```bash
cd pothole-reporter
```

```bash
npm start
```

Open http://localhost:8000. Run the tests with:

```bash
npm test
```

**Deployment.** Serve `web/` from any static host. HTTPS is required for GPS and offline use. On Vercel, set the root directory to `web`. When any file in `web/` changes, also change the cache name `V` in `web/sw.js`; otherwise returning users keep the old version.

## Reproducing the model

Developed with Python 3.13, PyTorch 2.16 and ONNX Runtime 1.32. Training runs on a CPU (about 2.3 minutes per epoch on 4 cores) and uses a CUDA GPU if one is present. Data order and augmentation are not fully seeded, so expect small differences between runs.

1. Install the dependencies.

   ```bash
   pip install -r training/requirements.txt
   ```

2. Get YOLOX and its COCO weights.

   ```bash
   git clone https://github.com/Megvii-BaseDetection/YOLOX.git && git -C YOLOX checkout 6ddff4824372906469a7fae2dc3206c7aa4bbaee
   ```

   ```bash
   curl -LO https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_tiny.pth
   ```

3. Get the pothole photos and the CamVid scenes.

   ```bash
   curl -LO https://github.com/jaygala24/pothole-detection/releases/download/v1.0.0/Pothole.Dataset.IVCNZ.zip && unzip -q Pothole.Dataset.IVCNZ.zip
   ```

   ```bash
   git clone --depth 1 https://github.com/alexgkendall/SegNet-Tutorial.git
   ```

4. Build the splits, train, then export and evaluate.

   ```bash
   python training/prepare.py "Pothole Dataset" SegNet-Tutorial/CamVid/train SegNet-Tutorial/CamVid/test data.npz
   ```

   ```bash
   python training/train.py data.npz YOLOX yolox_tiny.pth best.pt 18
   ```

   ```bash
   python training/export_eval.py data.npz YOLOX best.pt web/model/pothole.onnx
   ```

5. Copy the printed threshold into `THRESHOLD` in `web/detect.js`.

## Limitations

- **Small, web-collected dataset.** Results may not carry over to other cameras, night photos or road types. No field evaluation on Tamil Nadu roads has been done.
- **No cross-dataset test.** Train and test photos come from the same collection, so the test figures are likely optimistic for new locations.
- **Planar width measurement.** It ignores perspective, so it holds only when the reference object lies flat beside the pothole and the photo is taken from fairly directly above.
- **Unverified severity limits.** The IRC:82-2015 limits come from secondary sources. Check them against clause 7.5.3.4 before official use.
- **Not tested on physical phones.** The app has been tested in Chromium with phone emulation only.

## Licence and citation

The code is [MIT](LICENSE), with no GPL or AGPL dependencies in the app. The weights derive from YOLOX (Apache-2.0), and the bundled runtime is ONNX Runtime Web (MIT); see [THIRD_PARTY.md](THIRD_PARTY.md). The dataset repository is MIT, but its photos came from the web: check the rights to them before commercial use. No training photos are redistributed here.

If you use the detector, cite the dataset and YOLOX:

```bibtex
@inproceedings{chitale2020pothole,
  author    = {Chitale, Pranjal A. and Kekre, Kaustubh Y. and Shenai, Hrishikesh R. and Karani, Ruhina and Gala, Jay P.},
  title     = {Pothole Detection and Dimension Estimation System using Deep Learning (YOLO) and Image Processing},
  booktitle = {35th International Conference on Image and Vision Computing New Zealand (IVCNZ)},
  year      = {2020},
  doi       = {10.1109/IVCNZ51579.2020.9290547}
}

@article{ge2021yolox,
  author  = {Ge, Zheng and Liu, Songtao and Wang, Feng and Li, Zeming and Sun, Jian},
  title   = {{YOLOX}: Exceeding {YOLO} Series in 2021},
  journal = {arXiv preprint arXiv:2107.08430},
  year    = {2021}
}
```
