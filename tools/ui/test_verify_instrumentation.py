import contextlib
import io
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from verify_instrumentation import collect, RESULTS


class EvidenceTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.xml = self.root / "modules/push-office-native/android/build" / RESULTS / "debug/TEST-emulator.xml"
        self.xml.parent.mkdir(parents=True)
        self.record()

    def record(self, result=""):
        self.xml.write_text('<testsuite tests="1"><testcase classname="A" name="first">' +
                            result + '</testcase></testsuite>', encoding="utf-8")

    def verify(self, selectors="A"):
        with contextlib.redirect_stdout(io.StringIO()):
            return collect(self.root, selectors, 29, "c" * 40)

    def test_byte_identical_xml_and_method_selector(self):
        report = self.verify("A,A#first")
        self.assertEqual(report["executed"], 1)
        dest = self.root / "android/push-office-native/build" / RESULTS
        self.assertEqual((dest / "debug/TEST-emulator.xml").read_bytes(), self.xml.read_bytes())
        self.assertTrue((dest / "instrumentation-summary.json").is_file())

    def test_no_silent_omission(self):
        for selectors in ("A,B", "A#second"):
            with self.assertRaises(ValueError):
                self.verify(selectors)
        for tag in ("failure", "error", "skipped"):
            self.record("<" + tag + "/>")
            with self.assertRaises(ValueError):
                self.verify()
        self.xml.write_text('<testsuite tests="0"/>')
        with self.assertRaises(ValueError):
            self.verify()
        self.xml.unlink()
        with self.assertRaises(ValueError):
            self.verify()
