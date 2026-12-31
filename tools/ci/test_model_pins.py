from contextlib import chdir
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import MagicMock, patch

import verify_litert_remote as verifier
from select_inference import select


class ModelPinsTest(TestCase):
    def test_ci_and_installer_agree_on_every_model(self):
        root = Path(__file__).resolve().parents[2]
        catalog = (root / "modules/push-office-native/android/src/main/java/expo/modules/pushoffice/AiModelCatalog.kt").read_text()
        self.assertNotIn("/resolve/main/", catalog)
        self.assertEqual(set(verifier.REVISIONS), set(verifier.MODELS))
        for row in select(None):
            key = row["id"]
            repo, filename, _, expected = verifier.MODELS[key]
            self.assertEqual((row["repo"], row["file"]), (repo, filename))
            self.assertRegex(row["revision"], "^[a-f0-9]{40}$")
            self.assertRegex(expected, "^[a-f0-9]{64}$")
            block = catalog.split(f'AiModelDefinition("{key}"', 1)[1].split(')', 1)[0]
            for field in (repo, filename, expected, row["revision"]):
                self.assertIn('"' + field + '"', block)

    def test_metadata_and_full_digest_are_both_mandatory(self):
        model = "gemma4-e2b"
        revision = verifier.REVISIONS[model]
        filename = "fixture.litertlm"
        checksum = sha256(b"approved").hexdigest()
        expected = {"X-Repo-Commit": revision, "X-Linked-Etag": checksum, "X-Linked-Size": "8",
                    "Location": "https://cdn.hf.co/test-only"}
        opener = MagicMock()
        response = opener.open.return_value
        with TemporaryDirectory() as tmp, chdir(tmp), \
                patch.dict(verifier.MODELS, {model: ("owner/repo", filename, 8, checksum)}), \
                patch.object(verifier.urllib.request, "build_opener", return_value=opener):
            for name, wrong in [("X-Repo-Commit", "a" * 40), ("X-Linked-Etag", "a" * 64),
                                ("X-Linked-Size", "7"), ("Location", "https://hf.co.example.org/test")]:
                response.headers = {**expected, name: wrong}
                with self.subTest(name=name), self.assertRaises(ValueError):
                    verifier.metadata(model)
            response.headers = expected
            verifier.metadata(model)
            self.assertEqual(opener.open.call_args.args[0].full_url,
                             f"https://huggingface.co/owner/repo/resolve/{revision}/{filename}")
            self.assertEqual(len(json.loads(Path("model-head-evidence.json").read_text())), 1)
            Path(filename).write_bytes(b"replaced")
            with self.assertRaisesRegex(ValueError, "checksum"):
                verifier.digest(model, filename)
            Path(filename).write_bytes(b"approved")
            verifier.digest(model, filename)
            self.assertEqual(json.loads(Path("model-full-sha.json").read_text())["revision"], revision)
