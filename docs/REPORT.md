# Pothole detection, severity grading and complaint routing from phone photos

Project report · 30 December 2026 · [mrithulavj/pothole-reporter](https://github.com/mrithulavj/pothole-reporter)

## Summary

This project is a phone web app that finds potholes in a road photo, grades their severity, recommends a repair, and prepares a complaint for the authority that owns the road. It targets Tamil Nadu, where the right channel depends on the type of road.

The detector is a YOLOX-tiny model fine-tuned on 991 photos. On 126 unseen photos it reaches **AP@0.5 of 0.661** (95% interval 0.585 to 0.729), with precision 0.641 and recall 0.679. It draws at least one correct box in 89.7% of those photos. It runs entirely on the phone.

Three conclusions matter most:

1. **The detector is good enough to assist a person, not to file reports unattended.** About one box in three is wrong and about one pothole in three is missed, so the app has the user confirm every report.
2. **Most of the weakness is in small or distant potholes.** Recall is 82% for large ones and 38% for the smallest.
3. **Reports cannot be submitted into Namma Saalai automatically.** No public API was found, so the last step is a manual handoff.

It has not yet been tested on a physical phone or on photos taken for this project on Tamil Nadu roads.

## 1. Problem

A useful pothole complaint needs three things: where the hole is, how bad it is, and the right recipient. A road user often knows only the first. Two difficulties follow.

- **Severity is a matter of measurement.** The Indian maintenance code, IRC:82-2015, classes potholes by depth and width, which most complaints leave out.
- **Ownership is split.** State and district highways, National Highways, Chennai city streets and other local roads each have a different channel. The Namma Saalai app accepts only roads kept by the Highways Department.

### Objectives

| Objective | Outcome |
|---|---|
| Detect potholes in ordinary phone photos | Met, with the accuracy limits in section 4 |
| Assess the repair needed | Met by rule, using a depth and width the user confirms |
| Send the report to Namma Saalai | Partly met: report prepared and app opened, user submits |
| Avoid GPL and AGPL code in the app | Met |
| Never send email automatically | Met: nothing is sent without the user |

## 2. System design

```mermaid
flowchart LR
  P[Phone photo] --> D[Detect potholes]
  P --> E[Read GPS and time]
  D --> U[User confirms boxes, width, depth]
  U --> S[Severity and repair]
  E --> R[Road owner]
  S --> T[Report]
  R --> T
  T --> H[Namma Saalai, WhatsApp or helpline]
  T --> L[Local log and CSV]
```

### Main decisions

| Decision | Reason | Cost |
|---|---|---|
| Web app, not a native app | Works on Android and iPhone from one codebase, with no store approval | Less access to phone hardware |
| Detection on the phone | Photos stay private, no server cost, works without signal | About 35 MB on first load |
| YOLOX, not Ultralytics YOLO | Apache-2.0 fits an MIT project; Ultralytics is AGPL-3.0 | Custom training code |
| Severity by rule, not learned | Traceable to a published standard, and no severity labels exist in the dataset | User must give depth |
| User confirms before reporting | Detector errors would otherwise become false complaints | A few extra taps |

### Severity and repair

Severity is the worse of the depth class and the width class.

| Class | Depth | Width | Recommended repair |
|---|---|---|---|
| Small | up to 25 mm | up to 200 mm | Clean and fill |
| Medium | 25 to 50 mm | 200 to 500 mm | Cut and patch |
| Large | over 50 mm | over 500 mm | Full-depth patch |

One ordinary photo cannot show depth, so the user supplies it. If the depth is unknown, for example because the hole is full of water, the grade is never below Medium and the report says the depth was not checked. Width can be measured against an A4 sheet lying beside the hole.

Further advice is added for standing water, cracked surroundings, and four or more potholes in one view. The repairs are common practice, not quotations from IRC:82.

### Routing

| Road | Channel |
|---|---|
| State, major district and other district roads | Namma Saalai |
| Chennai city streets | WhatsApp 9445061913, or 1913 |
| National Highways | 1033 |
| Other towns and villages | 1100 |

The app suggests the owner from the road's reference number in OpenStreetMap, and the user confirms it. In one live check, a point on Old Mahabalipuram Road returned `SH49A`, which routes to Namma Saalai.

The Highways Department's 2025-26 policy note states a repair time of 24 hours on State Highways and 72 hours on district roads for potholes reported through the app.

## 3. Detector

### Data

The source is a public set of 1,243 photos with 4,076 labelled potholes, collected from the web (Chitale et al., 2020).

| Split | Photos | Potholes |
|---|---:|---:|
| Train | 991 | 3,238 |
| Validation | 126 | 417 |
| Test | 126 | 421 |

Two problems in this data were handled before training:

- **Near-duplicates.** Copies of a photo in both training and test sets would inflate the results. Photos were grouped by perceptual hash into 865 groups, and each group was kept in one split.
- **No intact roads.** Every photo contains a pothole. Street scenes from CamVid and pothole-free crops of the training photos were added as negatives.

### Training

YOLOX-tiny (5.0 million parameters, 416 × 416 input) was initialised from COCO weights and trained for 18 epochs with AdamW, using flips, scaling, rotation, colour changes and mosaics. Training took 42 minutes on a 4-core CPU. Mean training loss fell from 6.36 to 4.12.

## 4. Results

All figures come from the exported model that the phone runs. The confidence threshold (0.25) was chosen on the validation split only.

| Metric, 126 test photos | Value | 95% interval |
|---|---:|---:|
| AP@0.5 | 0.661 | 0.585 to 0.729 |
| Precision | 0.641 | 0.574 to 0.707 |
| Recall | 0.679 | 0.623 to 0.729 |
| Photos with at least one correct box | 89.7% | not computed |

At the chosen threshold the model drew 446 boxes, of which 286 were correct, against 421 labelled potholes. Intervals come from 1,000 bootstrap resamples of the test photos.

### Which potholes are missed

| Longest side, at 416 px input | Potholes | Found |
|---|---:|---:|
| Under 32 px | 65 | 38% |
| 32 to 96 px | 219 | 68% |
| Over 96 px | 137 | 82% |

Someone reporting a pothole normally stands close to it, so the largest group is nearest to the intended use.

### What the wrong boxes are

Of 160 wrong boxes, 68 (42%) partly overlap a labelled pothole but not closely enough to count. These are errors of outline, or duplicate or merged boxes, rather than inventions. The other 92 are on road with little or no labelled pothole beneath them.

### False alarms where there is no pothole

| Images without labelled potholes | Images | With a false alarm |
|---|---:|---:|
| Street scenes (CamVid) | 78 | 1.3% |
| Close crops of plain road | 32 | 18.8% |

Ordinary street scenes are handled well. Close views of rough road surface are harder. The second set is small, so its rate is only indicative.

## 5. Software testing

| Check | Result |
|---|---|
| Unit tests: severity, repair, routing, coordinates, report text, EXIF, box decoding | 9 of 9 pass |
| Full flow in Chromium emulating a Pixel 7: photo, detection, measurement, location, report, log, CSV | Pass |
| Reload and detect with the network off | Pass |
| Detection time, including any remaining model load, on the test computer | About 1 second |
| Physical Android phone or iPhone | Not tested |
| Submitting a report in Namma Saalai | Not tested |

The road lookup was replaced by a fixed reply in the automated flow, apart from the single live check in section 2.

## 6. Limitations

- **Unknown performance on local roads.** Training and test photos come from the same web collection, so results in the field may be lower.
- **Small test set.** The AP interval is about 0.14 wide.
- **Depth depends on the user**, and it can decide the severity.
- **Width measurement ignores perspective.** It holds only when the reference object lies flat beside the hole and the photo is taken from fairly directly above.
- **Severity limits need checking.** They were confirmed only in secondary sources, not in the text of IRC:82-2015, clause 7.5.3.4.
- **Photo rights.** The dataset repository is MIT, but its photos came from the web. Check the rights before commercial use.

## 7. Next steps

In order of expected value:

1. **Collect 100 to 200 photos on Tamil Nadu roads**, including undamaged ones. Measure the current model on them first, then add some to training.
2. **Test on real phones**, including one full submission through Namma Saalai.
3. **Check the severity limits** against the published code.
4. **Ask the Highways Department about an API**, which would allow direct submission.
5. **Raise the input size** from 416 to 640 px to find smaller potholes, if phones remain fast enough.
6. **Add a Tamil interface.**

## References

1. P. A. Chitale, K. Y. Kekre, H. R. Shenai, R. Karani, J. P. Gala. "Pothole Detection and Dimension Estimation System using Deep Learning (YOLO) and Image Processing." IVCNZ, 2020. [doi:10.1109/IVCNZ51579.2020.9290547](https://doi.org/10.1109/IVCNZ51579.2020.9290547)
2. Z. Ge, S. Liu, F. Wang, Z. Li, J. Sun. "YOLOX: Exceeding YOLO Series in 2021." arXiv:2107.08430, 2021.
3. Indian Roads Congress. IRC:82-2015, *Code of Practice for Maintenance of Bituminous Road Surfaces*. Not consulted directly.
4. Tamil Nadu Highways and Minor Ports Department. [Policy Note 2025-2026](https://www.tnhighways.tn.gov.in/admin/uploads/fnews_pdf34.pdf). Read through search extracts.
5. CamVid street scenes, from [SegNet-Tutorial](https://github.com/alexgkendall/SegNet-Tutorial).

To reproduce the model, see the [README](../README.md#reproducing-the-model). The intervals and error analysis in section 4 come from `training/analyse.py`.
