# Colour analysis repeatability experiment

A small measurement tool that answers one question before any app is built:

> Does calibrating a phone photo against a sheet of white paper make "personal colour analysis"
> give the **same result for the same person under different lighting**?

Seasonal colour analysis apps are widely criticised for returning a different season every time the
same person takes a new selfie. The idea under test is to take a few photos with a white sheet of
paper in frame and use the paper to cancel the lighting. This tool measures whether that works on
real phone photos. It measures repeatability only, not whether the season is "correct".

![Results page](docs/result.png)

*Results page for the synthetic test set (see [Verification](#verification)).*

## How it works

```mermaid
flowchart LR
    A[Photos<br>person / lighting / file] --> B[Face landmarks<br>and segmentation]
    B --> C[Sample skin, hair,<br>iris and paper]
    C --> D[Uncalibrated colour<br>Lab from sRGB]
    C --> E[Calibrated colour<br>paper = neutral reference]
    D --> F[Repeatability statistics]
    E --> F
    F --> G[Verdict against<br>fixed criteria]
```

1. Photos are read from `foto/<person>/<lighting>/<file>`.
2. Each photo is analysed in the browser with MediaPipe: face landmarks locate the cheeks, forehead
   and irises; a segmentation mask separates face skin and hair.
3. The paper is found as the brightest even, unclipped patch on the chest below the chin.
4. Every colour is computed twice: straight from the photo, and after per-channel gains that turn
   the paper into a neutral grey of fixed reflectance (this removes white balance and exposure).
5. Both versions go through the same statistics, so the page shows calibrated and uncalibrated
   results side by side.

Photos are processed locally and are never uploaded. The two model files are downloaded from
Google's MediaPipe model storage the first time the page runs.

## What is measured

| Measure | Meaning |
|---|---|
| Within-person colour difference (ΔE) | How far one person's skin colour moves between lighting conditions. Should be small. |
| Between-person colour difference (ΔE) | How far apart different people are. Should be large compared with the row above. |
| Reliability (ICC) | Share of the variation that comes from real differences between people rather than lighting. |
| Chance of the same season | Chance that a person gets one label in every lighting condition. |

The season is a stand-in rule: undertone (skin hue angle) × depth (skin lightness), with skin chroma
as a third axis for finer classes. A real app has fixed thresholds whose position relative to the
test group is unknown, so each threshold is treated as equally likely anywhere between the lowest
and the highest person. A label flips exactly when the threshold lands inside the span of that
person's own measurements, which makes the chance of a flip on one axis `span / range`.

## Pass criteria

Fixed before collecting data (`CRITERIA` in [`lib/stats.js`](lib/stats.js)):

| Check | Threshold |
|---|---|
| Data | at least 6 people with at least 3 lighting conditions each |
| Chance of the same season, calibrated | at least 80% |
| ICC of skin hue, calibrated | at least 0.75 |
| ICC of skin lightness, calibrated | at least 0.75 |
| Gain over uncalibrated | at least 20 percentage points |

Outcomes: **pass**, **fail** (calibrated results still move with the light), **no gain**
(calibrated results are stable, but so are uncalibrated ones) and **insufficient data**.

## Running it

Requires Node.js 20 or newer.

```bash
npm install
npm start        # http://localhost:5199
npm test         # unit tests for the colour maths and statistics
```

The shooting protocol (lighting conditions, how to hold the paper, folder layout, how to read the
results) is in [`PROTOKOL.md`](PROTOKOL.md) (Turkish).

## Verification

The page was checked end to end with synthetic photo sets built by
[`tools/make_synthetic.py`](tools/make_synthetic.py): frames of six people from local video clips,
a white paper pasted on the chest, and four simulated light sources applied in linear light
(72 photos per set).

| Set | What it simulates | Skin ΔE within person (uncalibrated → calibrated) | ICC skin hue | Chance of the same season | Verdict |
|---|---|---|---|---|---|
| `sentetik` | Paper lit by the same light as the face | 13.2 → 0.5 | 0.73 → 0.99 | 53% → 94% | pass |
| `sentetik-kontrol` | Paper keeps neutral light while the face changes | 13.2 → 9.5 | 0.74 → 0.74 | 54% → 65% | fail |

The first set shows the pipeline recovers a known lighting change; the second shows the verdict is
able to fail. Neither says anything about real cameras, whose tone mapping is not a simple
per-channel gain. That is what the real photos are for.

To rebuild the sets (needs Python with `opencv-python-headless` and `numpy`):

```bash
python tools/make_synthetic.py <folder with the video clips>
```

Then open `http://localhost:5199/?set=sentetik` or `?set=sentetik-kontrol`.

## Project structure

```
lib/color.js      sRGB -> linear -> Lab, calibration, robust region mean
lib/stats.js      ICC, colour differences, label stability, verdict
web/analyze.js    per-photo measurement (landmarks, segmentation, paper search)
web/app.js        page logic: run, tables, audit thumbnails, CSV export
server.js         local static server and photo listing
test/             unit tests (node --test)
tools/            synthetic test set generator
PROTOKOL.md       shooting protocol and how to read the results
```

## Limits

- Repeatability only; no ground truth for the "right" season exists in this experiment.
- One phone per run; differences between phone models are not measured.
- Eight to ten people give a direction, not a precise rate.
- The season rule is a stand-in. The ΔE and ICC rows do not depend on it.

## Status

The tool is built and verified on synthetic data. Real photos have not been collected yet.
