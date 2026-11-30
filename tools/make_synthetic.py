"""Builds synthetic photo sets that check the measurement page end to end.

Each "person" is a frame from a local video clip. A white paper is pasted on the chest and the
whole picture is re-lit with four simulated light sources (per-channel gain and exposure applied
in linear light). Two sets are written:

  sentetik/          the paper is lit by the same light as the face -> calibration must cancel it
  sentetik-kontrol/  the paper keeps neutral light while the face changes -> calibration must fail

Usage:  python tools/make_synthetic.py <folder with the video clips>
"""

import sys
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
WIDTH = 1200
PAPER = 0.80  # linear reflectance of the paper
SHIRT = 0.12  # filler below the frame when the chest is cut off

# Face geometry as fractions of the (cropped) frame: face centre x, chin y, forehead-to-chin height.
# crop is (x0, y0, x1, y1) in fractions of the original frame.
PEOPLE = {
    "indoor-man": dict(video="indoor-man-4k.mp4", cx=0.50, chin=0.68, face_h=0.51),
    "library-girl": dict(video="library-girl.mp4", cx=0.44, chin=0.63, face_h=0.50),
    "podcast-woman": dict(video="podcast-woman.mp4", cx=0.60, chin=0.57, face_h=0.47),
    "street-girl": dict(video="street-girl.mp4", cx=0.34, chin=0.57, face_h=0.42),
    "street-woman": dict(video="street-woman.mp4", cx=0.50, chin=0.68, face_h=0.50),
    "closeup-girl": dict(video="closeup-girl.mp4", cx=0.44, chin=1.05, face_h=1.30, pad=0.45),
}

# name -> (R, G, B gains, exposure)
LIGHTS = {
    "gun-isigi": ((1.00, 1.00, 1.00), 1.00),
    "sicak-ampul": ((1.18, 1.00, 0.62), 0.85),
    "beyaz-led": ((0.90, 1.00, 1.14), 0.95),
    "golge": ((0.86, 0.95, 1.10), 0.55),
}


def to_linear(bgr8):
    c = bgr8.astype(np.float32) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb8(linear):
    c = np.clip(linear, 0.0, 1.0)
    s = np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)
    return np.round(s * 255).astype(np.uint8)


def read_frame(path, seconds):
    cap = cv2.VideoCapture(str(path))
    cap.set(cv2.CAP_PROP_POS_MSEC, seconds * 1000)
    ok, frame = cap.read()
    cap.release()
    if not ok:
        raise RuntimeError(f"cannot read {path} at {seconds}s")
    return frame


def scene(person, frame, rng):
    """Linear BGR picture with the paper pasted on the chest, plus the paper mask."""
    h0, w0 = frame.shape[:2]
    img = to_linear(cv2.resize(frame, (WIDTH, round(h0 * WIDTH / w0)), interpolation=cv2.INTER_AREA))
    h, w = img.shape[:2]

    # A face that fills the frame is padded on all sides so the detector sees it whole.
    pad = round(person.get("pad", 0) * h)
    if pad:
        img = cv2.copyMakeBorder(img, pad, pad, pad, pad, cv2.BORDER_REPLICATE)
    cx = person["cx"] * w + pad
    chin = person["chin"] * h + pad
    face_h = person["face_h"] * h
    face_w = 0.75 * face_h

    y0 = round(chin + 0.30 * face_h)
    y1 = round(chin + 1.90 * face_h)
    x0 = max(0, round(cx - face_w))
    x1 = min(img.shape[1], round(cx + face_w))
    if y1 + 20 > img.shape[0]:
        filler = np.full((y1 + 20 - img.shape[0], img.shape[1], 3), SHIRT, np.float32)
        img = np.vstack([img, filler])

    mask = np.zeros(img.shape[:2], bool)
    mask[y0:y1, x0:x1] = True
    img[mask] = PAPER + rng.normal(0, 0.004, (int(mask.sum()), 3)).astype(np.float32)
    return img, mask


def relight(img, mask, gains_rgb, exposure, paper_follows_light, rng):
    gains_bgr = np.array(gains_rgb[::-1], np.float32) * exposure
    out = img * gains_bgr
    if not paper_follows_light:
        out[mask] = img[mask] * exposure
    out = out + rng.normal(0, 0.002, out.shape).astype(np.float32)
    return to_srgb8(out)


def main():
    clips = Path(sys.argv[1])
    rng = np.random.default_rng(1)
    for set_name, paper_follows_light in (("sentetik", True), ("sentetik-kontrol", False)):
        for name, person in PEOPLE.items():
            for shot in range(3):
                frame = read_frame(clips / person["video"], 1.0 + 0.4 * shot)
                img, mask = scene(person, frame, rng)
                for light, (gains, exposure) in LIGHTS.items():
                    folder = ROOT / set_name / name / light
                    folder.mkdir(parents=True, exist_ok=True)
                    picture = relight(img, mask, gains, exposure, paper_follows_light, rng)
                    cv2.imwrite(str(folder / f"{shot + 1}.jpg"), picture, [cv2.IMWRITE_JPEG_QUALITY, 92])
        print(f"{set_name}: {len(PEOPLE)} people x {len(LIGHTS)} lights x 3 photos")


if __name__ == "__main__":
    main()
