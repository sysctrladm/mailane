import datetime
import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location('entitlements', pathlib.Path(__file__).resolve().parents[1]/'build/developer-entitlements.py')
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class SigningProfileTests(unittest.TestCase):
    def profile(self):
        return {'ExpirationDate':datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(days=30), 'TeamIdentifier':['TEAM123456'], 'Entitlements':{'com.apple.application-identifier':'TEAM123456.ir.rootprompt.mailane','keychain-access-groups':['TEAM123456.*']}}
    def test_matching_profile(self):
        self.assertEqual(mod.entitlements(self.profile())['keychain-access-groups'],['TEAM123456.ir.rootprompt.mailane'])
    def test_no_sharing_claim_if_not_authorized(self):
        p=self.profile();p['Entitlements']['keychain-access-groups']=['TEAM123456.other'];self.assertNotIn('keychain-access-groups',mod.entitlements(p))
    def test_wrong_app(self):
        p=self.profile();p['Entitlements']['com.apple.application-identifier']='TEAM123456.other'
        with self.assertRaises(ValueError):mod.entitlements(p)
    def test_legacy_identifier_is_not_authorized(self):
        p=self.profile();p['Entitlements']['com.apple.application-identifier']='TEAM123456.com.mailane.desktop'
        with self.assertRaises(ValueError):mod.entitlements(p)
    def test_expired(self):
        p=self.profile();p['ExpirationDate']=datetime.datetime(2020,1,1)
        with self.assertRaises(ValueError):mod.entitlements(p)
    def test_development_profile(self):
        p=self.profile();p['Entitlements']['com.apple.security.get-task-allow']=True
        with self.assertRaises(ValueError):mod.entitlements(p)
    def test_mismatched_team(self):
        p=self.profile();p['Entitlements']['com.apple.developer.team-identifier']='OTHER'
        with self.assertRaises(ValueError):mod.entitlements(p)
