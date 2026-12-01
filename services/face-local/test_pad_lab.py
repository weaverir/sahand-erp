import time
import unittest
from unittest.mock import patch
import numpy as np
from fastapi import HTTPException
from fastapi.testclient import TestClient
import main
import pad_lab as p

class Tests(unittest.TestCase):
    def setUp(self):
        p.SESSIONS.clear()
        self.anchor = np.array([1., 0.], np.float32)
        self.patches = [patch.object(p.face_lab, 'load_engine'), patch.object(p, 'load_pad'), patch.object(p.threading, 'Timer')]
        for item in self.patches: item.start(); self.addCleanup(item.stop)
        self.addCleanup(p.SESSIONS.clear)

    def trial(self):
        with patch.object(p.secrets, 'randbelow', return_value=0): return p.start('u')['token']

    def sample(self, token, index, pose=0, score=.95, digest=None, vector=None):
        p.SESSIONS[token].issued = time.monotonic()-2
        with patch.object(p, 'inspect', return_value=({'quality':{'qualityOk':True}, 'pose':pose, 'padRealScore':score, 'padSpoofScore':1-score, 'digest':digest or str(index)}, self.anchor if vector is None else vector)):
            return p.step('u', token, index, 'dummy')

    def test_pass_is_diagnostic_and_one_use(self):
        t=self.trial()
        for i, pose in enumerate([0,-.23,0,.23],1): result=self.sample(t,i,pose)
        self.assertTrue(result['experimentalPassed']); self.assertFalse(result['livenessPassed']); self.assertFalse(result['attendanceAuthorized'])
        with self.assertRaises(HTTPException): p.step('u',t,4,'dummy')

    def test_spoof_fails(self):
        t=self.trial(); self.assertEqual(self.sample(t,1,score=.1)['reason'],'PAD_REJECTED'); self.assertNotIn(t,p.SESSIONS)

    def test_wrong_pose_fails(self):
        t=self.trial(); self.sample(t,1); self.assertEqual(self.sample(t,2,.25)['reason'],'POSE')

    def test_different_face_fails(self):
        t=self.trial(); self.sample(t,1); self.assertEqual(self.sample(t,2,-.25,vector=np.array([0.,1.]))['reason'],'FACE_CONTINUITY')

    def test_duplicate_fails(self):
        t=self.trial(); self.sample(t,1,digest='same'); self.assertEqual(self.sample(t,2,-.25,digest='same')['reason'],'DUPLICATE')

    def test_wrong_owner_does_not_consume(self):
        t=self.trial()
        with self.assertRaises(HTTPException): p.step('other',t,1,'dummy')
        self.assertIn(t,p.SESSIONS)

    def test_early_and_expiry(self):
        t=self.trial(); self.assertEqual(p.step('u',t,1,'dummy')['reason'],'EXPIRED_OR_SEQUENCE')
        t=self.trial(); p.SESSIONS[t].created -= 61; self.assertEqual(self.sample(t,1)['reason'],'EXPIRED_OR_SEQUENCE')

    def test_one_active_and_cleanup(self):
        t=self.trial()
        with self.assertRaises(HTTPException): p.start('u')
        p.expire(t); self.assertNotIn(t,p.SESSIONS)

    def test_preprocessing_matches_converted_onnx_bgr_contract(self):
        image=np.zeros((80,80,3),np.uint8); image[:]=[10,20,30]
        x=p.preprocess(image); self.assertEqual(x.shape,(1,3,128,128)); self.assertEqual(x.dtype,np.float32)
        # Converted Open Model Zoo ONNX expects raw BGR; normalization and
        # channel reversal are embedded in the graph by model_optimizer_args.
        np.testing.assert_array_equal(x[0,:,0,0],np.array([10,20,30],np.float32))
        self.assertEqual(float(x.max()),30.0)

    def test_pad_crop_expands_context(self):
        image=np.zeros((200,200,3),np.uint8)
        face=np.array([50,50,80,100,0,0,0,0,0,0,0,0,0,0],np.float32)
        crop=p.pad_face_crop(image,face)
        self.assertEqual(crop.shape,(140,96,3))

    def test_pad_crop_clips_to_frame(self):
        image=np.zeros((200,200,3),np.uint8)
        face=np.array([0,0,80,100,0,0,0,0,0,0,0,0,0,0],np.float32)
        crop=p.pad_face_crop(image,face)
        self.assertEqual(crop.shape,(100,88,3))

    def test_model_output_contract(self):
        class M:
            def get_inputs(self): return [type('Input',(),{'name':'x'})()]
            def run(self,*args): return [self.value]
        m=M(); image=np.zeros((80,80,3),np.uint8)
        m.value=[[.9,.1]]; self.assertAlmostEqual(p.real_score(m,image),.9)
        self.assertEqual(p.class_scores(m,image),(.9,.1))
        for invalid in ([[.9,.9]],[[float('nan'),0]],[[1.2,-.2]],[[.9]]):
            m.value=invalid
            with self.assertRaises(HTTPException): p.real_score(m,image)

    def test_route_auth_flag_consent(self):
        client=TestClient(main.app); url='/v1/diagnostics/pad'; body={'operation':'start','subjectId':'u','consentAccepted':True}; auth={'Authorization':'Bearer '+'x'*64}
        with patch.object(main,'SECRET','x'*64), patch.dict('os.environ',{'LOCAL_FACE_DIAGNOSTICS':'false'}):
            self.assertEqual(client.post(url,json=body).status_code,401)
            self.assertEqual(client.post(url,json=body,headers=auth).status_code,404)
            with patch.dict('os.environ',{'LOCAL_FACE_DIAGNOSTICS':'true'}):
                self.assertEqual(client.post(url,json={**body,'consentAccepted':False},headers=auth).status_code,400)
                self.assertEqual(client.post(url,json=body,headers=auth).json()['attendanceAuthorized'],False)

if __name__=='__main__': unittest.main()
