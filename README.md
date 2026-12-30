# Pothole reporter

A phone web app for Tamil Nadu. Photograph a pothole; it finds the hole, rates severity, suggests the repair, and prepares a report for whoever owns the road.

The detector runs on the phone, so the photo is not uploaded, and it works offline after the first visit.

## Run it

```bash
npm start
```

Open http://localhost:8000. On a phone, location and offline use need HTTPS, so host the `web/` folder on any static host (for Vercel, set the root directory to `web`). There is no build step.

## What the app decides, and what you tell it

| Step | How |
|---|---|
| Find potholes | YOLOX-tiny, fine-tuned here. You can mark a missed one or remove a false one. |
| Width | You choose a range, or measure against an A4 sheet lying beside the hole. |
| Depth | You choose. One ordinary photo cannot show depth. |
| Severity | The worse of width and depth, by the IRC:82-2015 classes (25 / 50 mm deep, 200 / 500 mm wide). |
| Repair | Clean and fill, cut and patch, or full-depth patch, with notes for water and cracking. Common practice, not quoted from the code; the road engineer decides. |
| Location | From the photo's EXIF, the phone's GPS, or pasted coordinates. |
| Road owner | Suggested from OpenStreetMap when you press the button; you confirm. |

The IRC limits come from secondary sources that agree with each other. Check them against clause 7.5.3.4 of the code before official use.

## Where reports go

| Road | Channel |
|---|---|
| State, major district, other district | Namma Saalai app |
| Chennai city street | WhatsApp 9445061913, or 1913 |
| National Highway | 1033 |
| Other towns and villages | 1100 (Chief Minister's helpline) |

**Namma Saalai has no public API that I could find, so nothing can be submitted into it automatically.** The app copies the report and opens Namma Saalai's store page, where you tap Open and submit it. To submit directly, ask the Highways Department for an API; `send()` in `web/app.js` is the one place to add it. No email is ever sent.

## Accuracy

Training is still running. `web/model/pothole.onnx` is an early checkpoint (2 of 18 passes) and is not accurate yet: on 126 unseen photos, precision was 36% and recall 31%. Final figures will replace this.

## Retrain

Data: [jaygala24/pothole-detection](https://github.com/jaygala24/pothole-detection) (1,243 photos). Pothole-free streets: CamVid, from [SegNet-Tutorial](https://github.com/alexgkendall/SegNet-Tutorial). Near-duplicate photos are kept in the same split.

```bash
pip install -r training/requirements.txt
```

```bash
python training/prepare.py "Pothole Dataset" CamVid/train CamVid/test data.npz
```

```bash
python training/train.py data.npz YOLOX yolox_tiny.pth best.pt 18
```

```bash
python training/export_eval.py data.npz YOLOX best.pt web/model/pothole.onnx
```

Then set `THRESHOLD` in `web/detect.js` to the printed value, and change `V` in `web/sw.js` whenever any file in `web/` changes, or phones keep the old copy.

## Tests

```bash
npm test
```

## Licences

This code is MIT. It contains no GPL or AGPL parts: YOLOX is Apache-2.0 and ONNX Runtime Web is MIT. The pothole dataset repository is MIT, but its photos were collected from the web, so check the rights before commercial use. No training photos are included here. See `THIRD_PARTY.md`.
