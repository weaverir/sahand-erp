import base64
import hashlib
import time
import unittest
from unittest.mock import patch
import numpy as np
import main
import face_lab
import face_match
from test_face_lab import jpeg
from fastapi import HTTPException

class MatchTests(unittest.TestCase):
    def run_scores(self, scores, quality=True):
        class Recognizer:
            def match(self, ref, sample, method): return next(scores)
        q = {'qualityOk': quality}
        with patch.object(face_lab, 'load_engine', return_value=(None, Recognizer())), patch.object(face_lab, 'analyze', return_value=(q, np.ones((1,128)) if quality else None)):
            return face_match.match_frames(jpeg(), [base64.b64decode(jpeg())]*3)

    def test_all_frames_must_match(self):
        self.assertTrue(self.run_scores(iter([.91,.83,.72]))['verified'])
        self.assertFalse(self.run_scores(iter([.99,.64,.99]))['verified'])
        self.assertFalse(self.run_scores(iter([]), False)['verified'])
    def test_invalid_score_fails(self):
        with self.assertRaises(HTTPException): self.run_scores(iter([float('nan')]))
    def test_operational_session_consumed_and_never_claims_liveness(self):
        now=time.monotonic(); token='test-match'; nonce='n'*32
        raw=base64.b64decode(jpeg())
        main.SESSIONS[token]=main.Session('c',hashlib.sha256(nonce.encode()).hexdigest(),'u','CHECK_IN',now,[(now-2,raw),(now-1,raw),(now,raw)])
        body=main.Verify(challengeId='c',challengeNonce=nonce,subjectId='u',action='CHECK_IN',liveSessionToken=token,referenceImageBase64=jpeg(),referenceImageMimeType='image/jpeg')
        with patch.object(main,'SECRET','x'*64),patch.dict('os.environ',{'ATTENDANCE_FACE_MATCH_ONLY_ENABLED':'true'}),patch.object(face_match,'match_frames',return_value={'verified':True,'similarityScore':.85,'reason':'MATCHED'}),patch.object(main,'liveness_check',side_effect=AssertionError('PAD must not run')):
            out=main.verify(body,'Bearer '+'x'*64)
            self.assertTrue(out['verified']);self.assertFalse(out['livenessPassed']);self.assertEqual(out['mode'],'FACE_MATCH_ONLY')
            with self.assertRaises(HTTPException):main.verify(body,'Bearer '+'x'*64)
    def test_wrong_subject_cannot_verify(self):
        now=time.monotonic(); token='test-other'; nonce='n'*32
        main.SESSIONS[token]=main.Session('c',hashlib.sha256(nonce.encode()).hexdigest(),'other','CHECK_IN',now)
        body=main.Verify(challengeId='c',challengeNonce=nonce,subjectId='u',action='CHECK_IN',liveSessionToken=token,referenceImageBase64=jpeg(),referenceImageMimeType='image/jpeg')
        with patch.object(main,'SECRET','x'*64),patch.dict('os.environ',{'ATTENDANCE_FACE_MATCH_ONLY_ENABLED':'true'}):
            with self.assertRaises(HTTPException):main.verify(body,'Bearer '+'x'*64)
    def test_mode_off_prevents_new_session(self):
        body=main.Start(challengeId='c',challengeNonce='n'*32,subjectId='u',action='CHECK_IN')
        with patch.object(main,'SECRET','x'*64),patch.dict('os.environ',{'ATTENDANCE_FACE_MATCH_ONLY_ENABLED':'false'}):
            with self.assertRaises(HTTPException):main.start(body,'Bearer '+'x'*64)
