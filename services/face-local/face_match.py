"""One-to-one SFace matching only. Does not detect presentation attacks."""
import math
import cv2
import numpy as np
from fastapi import HTTPException
import face_lab

# Raw cosine, not a probability. Conservative initial policy; validate locally.
MATCH_THRESHOLD = 0.65

def match_frames(reference: str, frames: list[bytes]):
    if not 3 <= len(frames) <= 6:
        raise HTTPException(422, "Insufficient frames")
    if not face_lab.LOCK.acquire(blocking=False):
        raise HTTPException(429, "FACE_ENGINE_BUSY")
    try:
        detector, recognizer = face_lab.load_engine()
        quality, ref = face_lab.analyze(face_lab.decode_frame(reference), detector, recognizer)
        if not quality['qualityOk'] or ref is None:
            return {'verified': False, 'similarityScore': 0.0, 'reason': 'REFERENCE_QUALITY'}
        scores = []
        for raw in frames:
            image = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
            if image is None:
                raise HTTPException(422, 'INVALID_IMAGE')
            quality, feature = face_lab.analyze(image, detector, recognizer)
            if not quality['qualityOk'] or feature is None:
                return {'verified': False, 'similarityScore': 0.0, 'reason': 'FRAME_QUALITY'}
            score = float(recognizer.match(ref, feature, cv2.FaceRecognizerSF_FR_COSINE))
            if not math.isfinite(score) or not -1.00001 <= score <= 1.00001:
                raise HTTPException(503, 'INVALID_SCORE')
            scores.append(score)
        worst = min(scores)
        return {'verified': worst >= MATCH_THRESHOLD, 'similarityScore': max(0.0, min(1.0, worst)),
                'reason': 'MATCHED' if worst >= MATCH_THRESHOLD else 'FACE_MISMATCH'}
    except cv2.error:
        raise HTTPException(503, 'INFERENCE_FAILED') from None
    finally:
        face_lab.LOCK.release()
