import unittest
from upgrade_identity import capture, compare

PKG = "com.snowmastered.foodradar"
class UpgradeIdentityTests(unittest.TestCase):
    def test_android_variants(self):
        for field in ("userId", "appId"):
            dump = f"  {field}=10123\n    versionCode=8 minSdk=26\n  User 0: installed=true\n    firstInstallTime=2026-12-12 10:00:00\n"
            old = capture(dump, f"package:{PKG} uid:10123\n", PKG)
            new = capture(dump.replace("versionCode=8 ", "versionCode=1036 "), f"package:{PKG} uid:10123\n", PKG)
            compare(old, new, 1000)
            with self.assertRaises(ValueError):
                compare(old, dict(new, uid=10124), 1000)
            with self.assertRaises(ValueError):
                compare(old, dict(new, firstInstallTime="different"), 1000)
            with self.assertRaises(ValueError):
                compare(old, dict(new, versionCode=8), 1000)
    def test_missing_fields(self):
        with self.assertRaises(ValueError):
            capture("versionCode=8", f"package:{PKG} uid:10123", PKG)
if __name__ == "__main__":
    unittest.main()
