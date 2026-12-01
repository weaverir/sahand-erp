"""Experimental PAD and prompted pose sequence. Never authorizes attendance."""
import hashlib
import math
import os
import secrets
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np
from fastapi import HTTPException
import face_lab

MODEL = 'anti-spoof-mn3.onnx'
SHA384 = '6de4534964b723397b3e8c995cadcf43bc007cc2f9930b95ae25f76adccece5d1d4d058d0b15117b9e4a9f758424f92a'
TTL = 60
GUARD = threading.Lock()
SESSIONS = {}
_ENGINE = None

@dataclass
class Trial:
    owner: str
    prompts: tuple
    created: float
    issued: float
    index: int = 0
    anchor: np.ndarray | None = None
    reference: np.ndarray | None = None
    center: float = 0.0
    scores: list = field(default_factory=list)
    seen: set = field(default_factory=set)


def load_pad():
    global _ENGINE
    if _ENGINE is not None:
        return _ENGINE
    root = Path(os.environ.get('LOCAL_FACE_LAB_MODEL_DIR', str(Path(__file__).parent / 'models')))
    p = root / MODEL
    if not p.is_file() or p.stat().st_size != 12270179:
        raise HTTPException(503, 'PAD_MODEL_MISSING_OR_INVALID')
    with p.open('rb') as f:
        if hashlib.file_digest(f, 'sha384').hexdigest() != SHA384:
            raise HTTPException(503, 'PAD_MODEL_HASH_MISMATCH')
    try:
        import onnxruntime as ort
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        options.inter_op_num_threads = 1
        model = ort.InferenceSession(str(p), sess_options=options, providers=['CPUExecutionProvider'])
        if model.get_inputs()[0].shape != [1, 3, 128, 128] or model.get_outputs()[0].shape != [1, 2]:
            raise ValueError('model shape')
    except Exception:
        raise HTTPException(503, 'PAD_MODEL_LOAD_FAILED') from None
    _ENGINE = model
    return model


def preprocess(crop):
    """Prepare raw BGR pixels for the Open Model Zoo converted ONNX graph.

    The downloaded anti-spoof-mn3.onnx is the Model Zoo converted artifact.
    Its model.yml applies mean_values, scale_values and reverse_input_channels
    during conversion; the converted model contract therefore expects BGR
    pixels in the 0..255 range. Do not RGB-convert or normalize a second time.
    """
    if not isinstance(crop, np.ndarray) or crop.ndim != 3 or crop.shape[2] != 3 or crop.size == 0:
        raise HTTPException(422, 'PAD_CROP_INVALID')
    resized = cv2.resize(crop, (128, 128), interpolation=cv2.INTER_LINEAR)
    raw_bgr = resized.astype(np.float32)
    return np.ascontiguousarray(raw_bgr.transpose(2, 0, 1)[None])


def pad_face_crop(image, face):
    """Crop the face with the expansion used by the anti-spoof demo.

    The reference demo expands 10% left/right and 40% upward, retaining the
    chin boundary. This gives PAD context that a tight YuNet box removes.
    """
    frame_h, frame_w = image.shape[:2]
    x, y, width, height = map(float, face[:4])
    if not all(math.isfinite(v) for v in (x, y, width, height)) or width <= 0 or height <= 0:
        raise HTTPException(422, 'PAD_CROP_INVALID')

    x1 = max(0, math.floor(x - width * 0.10))
    y1 = max(0, math.floor(y - height * 0.40))
    x2 = min(frame_w, math.ceil(x + width + width * 0.10))
    y2 = min(frame_h, math.ceil(y + height))
    if x2 <= x1 or y2 <= y1:
        raise HTTPException(422, 'PAD_CROP_INVALID')
    crop = image[y1:y2, x1:x2]
    if crop.size == 0:
        raise HTTPException(422, 'PAD_CROP_INVALID')
    return crop


def class_scores(model, crop):
    values = np.asarray(model.run(None, {model.get_inputs()[0].name: preprocess(crop)})[0], dtype=float)
    if values.shape != (1, 2) or not np.isfinite(values).all() or np.any(values < 0) or np.any(values > 1) or abs(float(values.sum())-1) > .01:
        raise HTTPException(503, 'PAD_OUTPUT_INVALID')
    # Model Zoo contract: class 0 = real, class 1 = spoof.
    return float(values[0, 0]), float(values[0, 1])


def real_score(model, crop):
    return class_scores(model, crop)[0]


def inspect(encoded):
    if not face_lab.LOCK.acquire(blocking=False):
        raise HTTPException(429, 'LAB_BUSY')
    try:
        image = face_lab.decode_frame(encoded)
        detector, recognizer = face_lab.load_engine()
        quality, feature = face_lab.analyze(image, detector, recognizer)
        if feature is None:
            return {'quality': quality}, None
        _, faces = detector.detect(image)
        if faces is None or len(faces) != 1:
            raise HTTPException(422, 'FACE_CHANGED')
        face = faces[0]
        x,y,w,h = map(float, face[:4])
        eyes = sorted([face[4:6], face[6:8]], key=lambda a: a[0])
        axis = eyes[1] - eyes[0]
        norm = float(np.dot(axis, axis))
        if norm < 100 or not np.isfinite(face).all():
            raise HTTPException(422, 'LANDMARK_INVALID')
        pose = float(np.dot(face[8:10] - (eyes[0]+eyes[1])/2, axis)/norm)
        crop = pad_face_crop(image, face)
        real, spoof = class_scores(load_pad(), crop)
        vector = feature.flatten().astype(np.float32)
        vector /= np.linalg.norm(vector)
        # Exact duplicate decoded image detection only, not protection against all replay.
        digest = hashlib.sha256(image.tobytes()).hexdigest()
        return {'quality': quality, 'pose': pose, 'padRealScore': real,
                'padSpoofScore': spoof, 'digest': digest}, vector
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(503, 'PAD_INFERENCE_FAILED') from None
    finally:
        face_lab.LOCK.release()


def outcome(reason, scores, complete=False):
    return {'mode':'PAD_DIAGNOSTIC_ONLY', 'done': True, 'experimentalPassed':complete,
            'reason':reason, 'scores':scores, 'livenessPassed':False, 'attendanceAuthorized':False}


def expire(token):
    with GUARD:
        SESSIONS.pop(token, None)


def start(owner, reference_encoded=None):
    reference = None
    if not face_lab.LOCK.acquire(blocking=False):
        raise HTTPException(429, 'LAB_BUSY')
    try:
        detector, recognizer = face_lab.load_engine() if reference_encoded is not None else (None, None)
        if reference_encoded is None:
            face_lab.load_engine()
        load_pad()
        if reference_encoded is not None:
            quality, feature = face_lab.analyze(face_lab.decode_frame(reference_encoded), detector, recognizer)
            if feature is None or not quality['qualityOk']:
                raise HTTPException(422, 'REFERENCE_QUALITY')
            reference = feature.flatten().astype(np.float32)
            norm = float(np.linalg.norm(reference))
            if not math.isfinite(norm) or norm < 1e-8:
                raise HTTPException(422, 'REFERENCE_QUALITY')
            reference /= norm
    finally:
        face_lab.LOCK.release()
    with GUARD:
        now = time.monotonic()
        for key, trial in list(SESSIONS.items()):
            if now-trial.created >= TTL:
                del SESSIONS[key]
        if any(trial.owner == owner for trial in SESSIONS.values()):
            raise HTTPException(429, 'TRIAL_ALREADY_ACTIVE')
        if len(SESSIONS) >= 8:
            raise HTTPException(429, 'LAB_BUSY')
        directions = ['LEFT', 'RIGHT']
        if secrets.randbelow(2): directions.reverse()
        token = secrets.token_urlsafe(32)
        SESSIONS[token] = Trial(owner, ('CENTER', directions[0], 'CENTER', directions[1]), now, now, reference=reference)
        timer = threading.Timer(TTL, expire, args=(token,))
        timer.daemon = True
        timer.start()
    return {'token':token, 'prompt':'CENTER', 'step':1, 'total':4, 'done':False, 'attendanceAuthorized':False}


def step(owner, token, index, encoded):
    with GUARD:
        trial = SESSIONS.get(token)
        if not trial or trial.owner != owner:
            raise HTTPException(404, 'TRIAL_INVALID')
        # Consume on every invalid or failed step; prevent reuse or concurrent inference.
        del SESSIONS[token]
        now = time.monotonic()
        if now-trial.created >= TTL or not 1 <= now-trial.issued <= 15 or index != trial.index+1:
            return outcome('EXPIRED_OR_SEQUENCE', trial.scores)
        data, vector = inspect(encoded)
        if vector is None:
            return outcome('QUALITY', trial.scores + [{'quality':data['quality']}])
        pose, score = data['pose'], data['padRealScore']
        same = None if trial.anchor is None else float(np.dot(trial.anchor, vector))
        sample = {'step':index, 'prompt':trial.prompts[trial.index], 'padRealScore':round(score,4),
                  'padSpoofScore':round(data['padSpoofScore'],4),
                  'cosineSimilarity':None if same is None else round(same,4), 'quality':data['quality']}
        reference_similarity = None if trial.reference is None else float(np.dot(trial.reference, vector))
        if trial.reference is not None:
            sample['referenceCosineSimilarity'] = round(reference_similarity, 4) if math.isfinite(reference_similarity) else None
        trial.scores.append(sample)
        if data['digest'] in trial.seen:
            return outcome('DUPLICATE', trial.scores)
        trial.seen.add(data['digest'])
        if score < .8:
            return outcome('PAD_REJECTED', trial.scores)
        if trial.reference is not None and (not math.isfinite(reference_similarity) or reference_similarity < .45):
            return outcome('REFERENCE_MISMATCH', trial.scores)
        if same is not None and (not math.isfinite(same) or same < .45):
            return outcome('FACE_CONTINUITY', trial.scores)
        prompt = trial.prompts[trial.index]
        if trial.anchor is None:
            if abs(pose) > .22: return outcome('POSE', trial.scores)
            trial.anchor, trial.center = vector, pose
        elif (prompt == 'CENTER' and abs(pose-trial.center) > .12 or
              prompt == 'LEFT' and pose-trial.center > -.16 or
              prompt == 'RIGHT' and pose-trial.center < .16):
            return outcome('POSE', trial.scores)
        trial.index += 1
        if trial.index == len(trial.prompts):
            return outcome('EXPERIMENTAL_PASS', trial.scores, True)
        trial.issued = time.monotonic()
        if trial.issued-trial.created >= TTL:
            return outcome('EXPIRED_OR_SEQUENCE', trial.scores)
        SESSIONS[token] = trial
        return {'token':token, 'prompt':trial.prompts[trial.index], 'step':trial.index+1, 'total':4,
                'done':False, 'attendanceAuthorized':False}
