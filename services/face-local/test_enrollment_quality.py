import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from fastapi import HTTPException
import numpy as np
import face_lab
import main
from test_face_lab import jpeg

class EnrollmentTests(unittest.TestCase):
    def test_quality_only_no_feature_or_authorization(self):
        with patch.object(face_lab, 'load_engine', return_value=(None, None)), patch.object(face_lab, 'analyze', return_value=({'faceCount':1,'qualityOk':True}, np.ones((1,128)))):
            result = face_lab.enrollment_quality(jpeg())
        self.assertEqual(result, {'mode':'ENROLLMENT_QUALITY_ONLY','faceCount':1,'qualityOk':True,'attendanceAuthorized':False})

    def test_missing_feature_and_invalid_image_rejected(self):
        with patch.object(face_lab, 'load_engine', return_value=(None,None)), patch.object(face_lab, 'analyze', return_value=({'faceCount':1,'qualityOk':True},None)):
            self.assertFalse(face_lab.enrollment_quality(jpeg())['qualityOk'])
        self.assertFalse(face_lab.enrollment_quality('not-base64')['qualityOk'])

    def test_multiple_faces_rejected(self):
        with patch.object(face_lab, 'load_engine', return_value=(None,None)), patch.object(face_lab, 'analyze', return_value=({'faceCount':2,'qualityOk':False},None)):
            self.assertFalse(face_lab.enrollment_quality(jpeg())['qualityOk'])

    def test_engine_failure_no_acceptance(self):
        with patch.object(face_lab,'load_engine',side_effect=HTTPException(503,'MODEL_MISSING')):
            with self.assertRaises(HTTPException): face_lab.enrollment_quality(jpeg())
        self.assertTrue(face_lab.LOCK.acquire(blocking=False)); face_lab.LOCK.release()

    def test_route_auth_flag_consent(self):
        url='/v1/enrollment/quality'; client=TestClient(main.app); auth={'Authorization':'Bearer '+'x'*64}
        body={'referenceImageBase64':jpeg(),'consentAccepted':True}
        with patch.object(main,'SECRET','x'*64), patch.dict('os.environ',{'ATTENDANCE_FACE_ENROLLMENT_ENABLED':'false'}):
            self.assertEqual(client.post(url,json=body).status_code,401)
            self.assertEqual(client.post(url,json=body,headers=auth).status_code,404)
            with patch.dict('os.environ',{'ATTENDANCE_FACE_ENROLLMENT_ENABLED':'true'}):
                self.assertEqual(client.post(url,json={**body,'consentAccepted':False},headers=auth).status_code,400)
                with patch.object(face_lab,'enrollment_quality',return_value={'attendanceAuthorized':False}):
                    self.assertEqual(client.post(url,json=body,headers=auth).json(),{'attendanceAuthorized':False})
