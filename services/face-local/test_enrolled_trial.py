import time
import unittest
from unittest.mock import patch
import numpy as np
from fastapi.testclient import TestClient
from fastapi import HTTPException
import main
import pad_lab as p

class EnrolledTests(unittest.TestCase):
    def setUp(self):
        p.SESSIONS.clear()
        self.addCleanup(p.SESSIONS.clear)
        for target, name, kwargs in [(p.face_lab,'load_engine',{'return_value':(None,None)}),(p,'load_pad',{}),(p.threading,'Timer',{}),(p.face_lab,'decode_frame',{}),(p.face_lab,'analyze',{'return_value':({'qualityOk':True},np.array([[1.,0.]],np.float32))}),(p.secrets,'randbelow',{'return_value':0})]:
            mock=patch.object(target,name,**kwargs); mock.start(); self.addCleanup(mock.stop)
    def trial(self): return p.start('enrolled:owner','ref')['token']
    def sample(self,t,i,pose=0,vector=None,score=.95):
        p.SESSIONS[t].issued=time.monotonic()-2
        with patch.object(p,'inspect',return_value=({'quality':{'qualityOk':True},'pose':pose,'padRealScore':score,'padSpoofScore':1-score,'digest':str(i)},np.array([1.,0.],np.float32) if vector is None else vector)):
            return p.step('enrolled:owner',t,i,'frame')
    def test_every_frame_matches_enrolled_reference(self):
        t=self.trial()
        for i,pose in enumerate([0,-.23,0,.23],1): result=self.sample(t,i,pose)
        self.assertTrue(result['experimentalPassed']); self.assertFalse(result['attendanceAuthorized']); self.assertFalse(result['livenessPassed']); self.assertEqual([s['referenceCosineSimilarity'] for s in result['scores']],[1.]*4); self.assertNotIn(t,p.SESSIONS)
    def test_first_frame_wrong_identity(self):
        t=self.trial(); r=self.sample(t,1,vector=np.array([0.,1.])); self.assertEqual(r['reason'],'REFERENCE_MISMATCH'); self.assertNotIn(t,p.SESSIONS)
    def test_later_frame_wrong_identity(self):
        t=self.trial(); self.sample(t,1); self.assertEqual(self.sample(t,2,-.23,vector=np.array([0.,1.]))['reason'],'REFERENCE_MISMATCH')
    def test_pad_not_bypassed_by_match(self):
        t=self.trial(); self.assertEqual(self.sample(t,1,score=.01)['reason'],'PAD_REJECTED')
    def test_namespace_revision_cannot_use_other_token(self):
        t=self.trial()
        for other in ['owner','enrolled:other']:
            with self.assertRaises(HTTPException): p.step(other,t,1,'frame')
        self.assertIn(t,p.SESSIONS)
    def test_missing_quality_rejected_without_session(self):
        with patch.object(p.face_lab,'analyze',return_value=({'qualityOk':False},None)):
            with self.assertRaises(HTTPException): self.trial()
        self.assertFalse(p.SESSIONS)
    def test_endpoint_flag_and_consent(self):
        c=TestClient(main.app); url='/v1/diagnostics/enrolled'; body={'operation':'start','subjectId':'a'*64,'consentAccepted':True,'referenceImageBase64':'abcd'}; headers={'Authorization':'Bearer '+'x'*64}
        with patch.object(main,'SECRET','x'*64),patch.dict('os.environ',{'ATTENDANCE_FACE_SELF_TEST_ENABLED':'false'}):
            self.assertEqual(c.post(url,json=body).status_code,401)
            self.assertEqual(c.post(url,json=body,headers=headers).status_code,404)
            with patch.dict('os.environ',{'ATTENDANCE_FACE_SELF_TEST_ENABLED':'true'}):
                self.assertEqual(c.post(url,json={**body,'consentAccepted':False},headers=headers).status_code,400)
                self.assertEqual(c.post(url,json={**body,'subjectId':'x'},headers=headers).status_code,400)
                r=c.post(url,json=body,headers=headers); self.assertEqual(r.status_code,200); self.assertFalse(r.json()['attendanceAuthorized'])
