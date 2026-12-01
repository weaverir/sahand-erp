"""Local-only experimental one-to-one comparison, never attendance authorization."""
import base64
import binascii
import hashlib
import io
import math
import os
import threading
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, UnidentifiedImageError
from fastapi import HTTPException

MODEL_FILES = {
    'face_detection_yunet_2023mar.onnx': '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
    'face_recognition_sface_2021dec.onnx': '0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79',
}
LOCK = threading.Lock()
_ENGINE = None


def decode_frame(encoded: str) -> np.ndarray:
    try:
        raw = base64.b64decode(encoded, validate=True)
        if not raw or len(raw) > 600_000:
            raise ValueError('size')
        with Image.open(io.BytesIO(raw)) as image:
            w, h = image.size
            if image.format != 'JPEG' or min(w, h) < 160 or max(w, h) > 1280 or w*h > 1_000_000:
                raise ValueError('dimensions')
            rgb = np.asarray(image.convert('RGB'))
        return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    except (ValueError, OSError, binascii.Error, UnidentifiedImageError, Image.DecompressionBombError):
        raise HTTPException(422, 'INVALID_IMAGE') from None


def load_engine():
    global _ENGINE
    if _ENGINE is not None:
        return _ENGINE
    root = Path(os.environ.get('LOCAL_FACE_LAB_MODEL_DIR', str(Path(__file__).parent / 'models')))
    paths = []
    for name, expected in MODEL_FILES.items():
        path = root / name
        if not path.is_file():
            raise HTTPException(503, 'MODEL_MISSING')
        with path.open('rb') as f:
            digest = hashlib.file_digest(f, 'sha256').hexdigest()
        if digest != expected:
            raise HTTPException(503, 'MODEL_HASH_MISMATCH')
        paths.append(str(path))
    try:
        detector = cv2.FaceDetectorYN_create(paths[0], '', (320, 320), 0.85, 0.3, 5000)
        recognizer = cv2.FaceRecognizerSF_create(paths[1], '')
    except cv2.error:
        raise HTTPException(503, 'MODEL_LOAD_FAILED') from None
    _ENGINE = detector, recognizer
    return _ENGINE


def analyze(image, detector, recognizer):
    h, w = image.shape[:2]
    detector.setInputSize((w, h))
    _, faces = detector.detect(image)
    count = 0 if faces is None else len(faces)
    result = {'faceCount': count, 'qualityOk': False, 'issues': [], 'brightness': None, 'sharpness': None}
    if count != 1:
        result['issues'] = ['NO_FACE' if count == 0 else 'MULTIPLE_FACES']
        return result, None
    face = faces[0]
    x, y, fw, fh = [float(v) for v in face[:4]]
    if not all(math.isfinite(v) for v in (x, y, fw, fh)) or fw <= 0 or fh <= 0:
        result['issues'] = ['INVALID_FACE']
        return result, None
    if min(fw, fh) < 80:
        result['issues'].append('FACE_TOO_SMALL')
    if x < 0 or y < 0 or x+fw > w or y+fh > h:
        result['issues'].append('FACE_CROPPED')
    crop = image[max(0, int(y)):min(h, math.ceil(y+fh)), max(0, int(x)):min(w, math.ceil(x+fw))]
    if crop.size == 0:
        result['issues'].append('INVALID_FACE')
        return result, None
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    brightness = float(gray.mean())
    sharpness = float(cv2.Laplacian(cv2.resize(gray, (112, 112)), cv2.CV_64F).var())
    result.update(brightness=round(brightness, 1), sharpness=round(sharpness, 1))
    # Heuristics for feedback only, not a calibrated biometric or PAD gate.
    if not 45 <= brightness <= 210:
        result['issues'].append('BAD_LIGHT')
    if sharpness < 35:
        result['issues'].append('BLUR')
    if result['issues']:
        return result, None
    feature = recognizer.feature(recognizer.alignCrop(image, face))
    if not np.isfinite(feature).all() or float(np.linalg.norm(feature)) < 1e-8:
        result['issues'].append('INVALID_FEATURE')
        return result, None
    result['qualityOk'] = True
    return result, feature


def compare(reference: str, sample: str):
    # Serialize the mutable detector and limit concurrent inference.
    if not LOCK.acquire(blocking=False):
        raise HTTPException(429, 'LAB_BUSY')
    try:
        detector, recognizer = load_engine()
        a, af = analyze(decode_frame(reference), detector, recognizer)
        b, bf = analyze(decode_frame(sample), detector, recognizer)
        score = None
        if af is not None and bf is not None:
            raw_score = float(recognizer.match(af, bf, cv2.FaceRecognizerSF_FR_COSINE))
            if math.isfinite(raw_score):
                score = round(max(-1.0, min(1.0, raw_score)), 4)
        return {'mode': 'DIAGNOSTIC_ONLY', 'reference': a, 'sample': b,
                'cosineSimilarity': score, 'livenessPassed': False,
                'attendanceAuthorized': False}
    except cv2.error:
        raise HTTPException(503, 'INFERENCE_FAILED') from None
    finally:
        LOCK.release()


def enrollment_quality(encoded: str):
    """Validate reference quality without issuing identity or attendance decisions."""
    if not LOCK.acquire(blocking=False):
        raise HTTPException(429, 'LAB_BUSY')
    try:
        try:
            image = decode_frame(encoded)
        except HTTPException as exc:
            if exc.status_code != 422:
                raise
            return {'mode': 'ENROLLMENT_QUALITY_ONLY', 'faceCount': 0, 'qualityOk': False,
                    'attendanceAuthorized': False}
        detector, recognizer = load_engine()
        result, feature = analyze(image, detector, recognizer)
        return {'mode': 'ENROLLMENT_QUALITY_ONLY', 'faceCount': result['faceCount'],
                'qualityOk': result['qualityOk'] is True and feature is not None,
                'attendanceAuthorized': False}
    except cv2.error:
        raise HTTPException(503, 'INFERENCE_FAILED') from None
    finally:
        LOCK.release()
