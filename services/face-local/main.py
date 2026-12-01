"""Private face matching service. Explicit match-only mode is not liveness. No face data written to disk."""
import hashlib
import hmac
import os
import secrets
import threading
import time
from dataclasses import dataclass, field

import cv2
import numpy as np
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="Sahand private face service", docs_url=None, redoc_url=None)
SECRET = os.environ.get("LOCAL_FACE_SERVICE_KEY", "")
TTL = 90
MAX_SESSIONS = 128
LOCK = threading.Lock()

@dataclass
class Session:
    challenge_id: str
    nonce_hash: str
    subject_id: str
    action: str
    created: float
    frames: list[tuple[float, bytes]] = field(default_factory=list)

SESSIONS: dict[str, Session] = {}

class Start(BaseModel):
    challengeId: str = Field(min_length=1, max_length=128)
    challengeNonce: str = Field(min_length=20, max_length=128)
    subjectId: str = Field(min_length=1, max_length=128)
    action: str

class Frame(BaseModel):
    sessionToken: str
    challengeId: str
    challengeNonce: str
    subjectId: str
    frameBase64: str = Field(max_length=1_500_000)

class Verify(BaseModel):
    challengeId: str
    challengeNonce: str
    subjectId: str
    action: str
    liveSessionToken: str
    referenceImageBase64: str = Field(max_length=4_000_000)
    referenceImageMimeType: str


def authenticate(authorization: str | None):
    if not SECRET or len(SECRET) < 32:
        raise HTTPException(503, "Service secret not configured")
    if not authorization or not hmac.compare_digest(authorization, "Bearer " + SECRET):
        raise HTTPException(401, "Unauthorized")


def expire_session(token: str):
    with LOCK:
        SESSIONS.pop(token, None)


def cleanup():
    now = time.monotonic()
    for token, session in list(SESSIONS.items()):
        if now - session.created > TTL:
            del SESSIONS[token]


@app.get("/health")
def health():
    return {"status": "ok", "mode": "FACE_MATCH_ONLY" if match_only_enabled() else "disabled"}


@app.post("/v1/sessions")
def start(body: Start, authorization: str | None = Header(default=None)):
    authenticate(authorization)
    if not match_only_enabled():
        raise HTTPException(503, "Match-only attendance disabled")
    if body.action not in ("CHECK_IN", "CHECK_OUT"):
        raise HTTPException(422, "Invalid action")
    with LOCK:
        cleanup()
        if any(s.challenge_id == body.challengeId for s in SESSIONS.values()):
            raise HTTPException(409, "Session already exists")
        if len(SESSIONS) >= MAX_SESSIONS:
            raise HTTPException(429, "Too many active sessions")
        token = secrets.token_urlsafe(48)
        SESSIONS[token] = Session(body.challengeId, hashlib.sha256(body.challengeNonce.encode()).hexdigest(), body.subjectId, body.action, time.monotonic())
    timer = threading.Timer(TTL, expire_session, args=(token,))
    timer.daemon = True
    timer.start()
    return {"sessionToken": token, "expiresInSeconds": TTL}


@app.post("/v1/frames")
def add_frame(body: Frame, authorization: str | None = Header(default=None)):
    authenticate(authorization)
    if not match_only_enabled():
        raise HTTPException(503, "Match-only attendance disabled")
    from face_lab import decode_frame
    image = decode_frame(body.frameBase64)
    with LOCK:
        cleanup()
        session = SESSIONS.get(body.sessionToken)
        if session is None:
            raise HTTPException(404, "Session expired")
        if (session.challenge_id != body.challengeId or session.subject_id != body.subjectId or
            not hmac.compare_digest(session.nonce_hash, hashlib.sha256(body.challengeNonce.encode()).hexdigest())):
            raise HTTPException(403, "Frame not authorized for session")
        now = time.monotonic()
        if session.frames and now - session.frames[-1][0] < 0.6:
            raise HTTPException(429, "Capture frames more slowly")
        if len(session.frames) >= 6:
            raise HTTPException(409, "Frame limit reached")
        # Keep decoded/re-encoded frame only in process memory; never persist.
        ok, jpg = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, 80])
        if not ok:
            raise HTTPException(422, "Invalid image")
        session.frames.append((now, jpg.tobytes()))
        count = len(session.frames)
    return {"received": count}


def match_only_enabled() -> bool:
    return os.environ.get("ATTENDANCE_FACE_MATCH_ONLY_ENABLED") == "true"


def liveness_check(images: list[np.ndarray]) -> bool:
    # Intentionally fail closed. Replace with a validated, licensed PAD model
    # (ISO/IEC 30107-3 testing) before enabling real attendance.
    # Head turns/blinks alone are NOT adequate proof of liveness.
    return False


@app.post("/v1/verify")
def verify(body: Verify, authorization: str | None = Header(default=None)):
    authenticate(authorization)
    with LOCK:
        cleanup()
        session = SESSIONS.get(body.liveSessionToken)
        if not session:
            raise HTTPException(403, "Session invalid or consumed")
        if (session.challenge_id != body.challengeId or session.subject_id != body.subjectId or
            session.action != body.action or not hmac.compare_digest(session.nonce_hash, hashlib.sha256(body.challengeNonce.encode()).hexdigest())):
            raise HTTPException(403, "Session does not match challenge")
        del SESSIONS[body.liveSessionToken]  # one-use for the authenticated subject, even on failure
    if len(session.frames) < 3 or session.frames[-1][0] - session.frames[0][0] < 1.5:
        raise HTTPException(422, "Insufficient live frames")
    if not match_only_enabled():
        images = []
        if not liveness_check(images):
            return {"verified": False, "livenessPassed": False, "similarityScore": 0.0,
                    "provider": "SAHAND_LOCAL", "verificationId": secrets.token_hex(16)}
        raise HTTPException(503, "Unsupported verification mode")
    if body.referenceImageMimeType != "image/jpeg":
        raise HTTPException(422, "JPEG reference required")
    from face_match import match_frames
    result = match_frames(body.referenceImageBase64, [raw for _, raw in session.frames])
    return {**result, "mode": "FACE_MATCH_ONLY", "livenessPassed": False,
            "provider": "SAHAND_LOCAL_SFACE", "verificationId": secrets.token_hex(16)}


class LabPair(BaseModel):
    referenceImageBase64: str = Field(min_length=4, max_length=800_000)
    sampleImageBase64: str = Field(min_length=4, max_length=800_000)
    consentAccepted: bool


@app.post("/v1/diagnostics/compare")
def diagnostic_compare(body: LabPair, authorization: str | None = Header(default=None)):
    authenticate(authorization)
    if os.environ.get("LOCAL_FACE_DIAGNOSTICS") != "true":
        raise HTTPException(404, "Diagnostics disabled")
    if body.consentAccepted is not True:
        raise HTTPException(400, "Consent required")
    from face_lab import compare
    return compare(body.referenceImageBase64, body.sampleImageBase64)


class PadTrial(BaseModel):
    operation: str
    subjectId: str = Field(min_length=1, max_length=128)
    consentAccepted: bool
    token: str = Field(default='', max_length=128)
    step: int = Field(default=0, ge=0, le=4)
    frameBase64: str = Field(default='', max_length=800_000)


@app.post('/v1/diagnostics/pad')
def diagnostic_pad(body: PadTrial, authorization: str | None = Header(default=None)):
    authenticate(authorization)
    if os.environ.get('LOCAL_FACE_DIAGNOSTICS') != 'true':
        raise HTTPException(404, 'Diagnostics disabled')
    if body.consentAccepted is not True:
        raise HTTPException(400, 'Consent required')
    import pad_lab
    if body.operation == 'start' and not body.token and not body.frameBase64 and body.step == 0:
        return pad_lab.start(body.subjectId)
    if body.operation == 'step' and body.token and body.frameBase64 and 1 <= body.step <= 4:
        return pad_lab.step(body.subjectId, body.token, body.step, body.frameBase64)
    raise HTTPException(400, 'Invalid trial operation')


class EnrollmentQuality(BaseModel):
    referenceImageBase64: str = Field(min_length=4, max_length=800_000)
    consentAccepted: bool


@app.post('/v1/enrollment/quality')
def enrollment_quality(body: EnrollmentQuality, authorization: str | None = Header(default=None)):
    authenticate(authorization)
    if os.environ.get('ATTENDANCE_FACE_ENROLLMENT_ENABLED') != 'true':
        raise HTTPException(404, 'Enrollment disabled')
    if body.consentAccepted is not True:
        raise HTTPException(400, 'Consent required')
    from face_lab import enrollment_quality as check_quality
    return check_quality(body.referenceImageBase64)


class EnrolledTrial(PadTrial):
    referenceImageBase64: str = Field(default='', max_length=800_000)


@app.post('/v1/diagnostics/enrolled')
def diagnostic_enrolled(body: EnrolledTrial, authorization: str | None = Header(default=None)):
    authenticate(authorization)
    if os.environ.get('ATTENDANCE_FACE_SELF_TEST_ENABLED') != 'true':
        raise HTTPException(404, 'Self test disabled')
    if body.consentAccepted is not True:
        raise HTTPException(400, 'Consent required')
    # Separate token namespace; subject is derived by ERP from authenticated user
    # and current enrolled profile revision, never provided by the browser.
    if len(body.subjectId) != 64 or any(c not in '0123456789abcdef' for c in body.subjectId):
        raise HTTPException(400, 'Invalid subject binding')
    import pad_lab
    owner = 'enrolled:' + body.subjectId
    if body.operation == 'start' and body.referenceImageBase64 and not body.token and not body.frameBase64 and body.step == 0:
        return pad_lab.start(owner, body.referenceImageBase64)
    if body.operation == 'step' and not body.referenceImageBase64 and body.token and body.frameBase64 and 1 <= body.step <= 4:
        return pad_lab.step(owner, body.token, body.step, body.frameBase64)
    raise HTTPException(400, 'Invalid trial operation')
