import base64
import io
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image
from fastapi import HTTPException
from fastapi.testclient import TestClient

import face_lab
import main


def jpeg(size=(320, 240)):
    buffer = io.BytesIO()
    Image.new('RGB', size, (120, 120, 120)).save(buffer, 'JPEG')
    return base64.b64encode(buffer.getvalue()).decode()


class LabTests(unittest.TestCase):
    def test_decode(self):
        self.assertEqual(face_lab.decode_frame(jpeg()).shape, (240, 320, 3))
        for frame in ('not-base64', jpeg((40, 40)), jpeg((1500, 1500))):
            with self.assertRaises(HTTPException):
                face_lab.decode_frame(frame)

    def test_multiple_or_no_face(self):
        class Detector:
            def setInputSize(self, size): pass
            def detect(self, image): return 1, self.faces
        d = Detector()
        for faces, issue in [(None, 'NO_FACE'), (np.ones((2, 15)), 'MULTIPLE_FACES')]:
            d.faces = faces
            result, feature = face_lab.analyze(np.zeros((240,320,3), np.uint8), d, None)
            self.assertIn(issue, result['issues'])
            self.assertIsNone(feature)

    def test_bad_light_blocks_feature(self):
        class Detector:
            def setInputSize(self, size): pass
            def detect(self, image): return 1, np.array([[50,50,100,100] + [0]*11], dtype=np.float32)
        result, feature = face_lab.analyze(np.zeros((240,320,3), np.uint8), Detector(), None)
        self.assertIn('BAD_LIGHT', result['issues'])
        self.assertIsNone(feature)

    def test_comparison_never_authorizes_attendance(self):
        class Recognizer:
            def match(self, a, b, mode): return .99
        quality = {'qualityOk': True}
        with patch.object(face_lab, 'load_engine', return_value=(None, Recognizer())), patch.object(face_lab, 'analyze', return_value=(quality, np.ones((1,128)))):
            result = face_lab.compare(jpeg(), jpeg())
        self.assertEqual(result['cosineSimilarity'], .99)
        self.assertFalse(result['attendanceAuthorized'])
        self.assertFalse(result['livenessPassed'])

    def test_missing_models_fail_closed(self):
        import tempfile
        with tempfile.TemporaryDirectory() as root, patch.object(face_lab, '_ENGINE', None), patch.dict('os.environ', {'LOCAL_FACE_LAB_MODEL_DIR': root}):
            with self.assertRaises(HTTPException) as err:
                face_lab.load_engine()
            self.assertEqual(err.exception.status_code, 503)

    def test_lab_secret_flag_and_consent(self):
        client = TestClient(main.app)
        body = {'referenceImageBase64': jpeg(), 'sampleImageBase64': jpeg(), 'consentAccepted': True}
        url = '/v1/diagnostics/compare'
        with patch.object(main, 'SECRET', 'x'*64), patch.dict('os.environ', {'LOCAL_FACE_DIAGNOSTICS':'false'}):
            auth = {'Authorization': 'Bearer ' + 'x'*64}
            self.assertEqual(client.post(url, json=body).status_code, 401)
            self.assertEqual(client.post(url, json=body, headers=auth).status_code, 404)
            with patch.dict('os.environ', {'LOCAL_FACE_DIAGNOSTICS':'true'}):
                self.assertEqual(client.post(url, json={**body, 'consentAccepted':False}, headers=auth).status_code, 400)
                with patch.object(face_lab, 'compare', return_value={'attendanceAuthorized':False}):
                    self.assertEqual(client.post(url, json=body, headers=auth).json(), {'attendanceAuthorized':False})

    def test_real_verification_still_fails_closed(self):
        import time, hashlib
        token = 'test-token'; nonce = 'n'*32
        raw = base64.b64decode(jpeg())
        now = time.monotonic()
        session = main.Session('c', hashlib.sha256(nonce.encode()).hexdigest(), 'u', 'CHECK_IN', now, [(now-2, raw), (now-1,raw), (now,raw)])
        main.SESSIONS[token] = session
        body = main.Verify(challengeId='c', challengeNonce=nonce, subjectId='u', action='CHECK_IN', liveSessionToken=token, referenceImageBase64=jpeg(), referenceImageMimeType='image/jpeg')
        with patch.object(main, 'SECRET', 'x'*64), patch.dict('os.environ', {'ATTENDANCE_FACE_MATCH_ONLY_ENABLED':'false'}):
            result = main.verify(body, 'Bearer '+'x'*64)
            self.assertFalse(result['verified']); self.assertFalse(result['livenessPassed'])
            self.assertNotIn(token, main.SESSIONS)
            with self.assertRaises(HTTPException): main.verify(body, 'Bearer '+'x'*64)

if __name__ == '__main__': unittest.main()
