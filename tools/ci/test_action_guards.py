from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

import check_build_request as guard
from select_inference import select
from verify_native_xml import REQUIRED, verify


class ActionTests(TestCase):
    def test_inference_scope(self):
        self.assertEqual(len(select(["android/AiModelDownloadStore.kt"])), 1)
        self.assertEqual(len(select(["app/ai-models.tsx"])), 1)
        for paths in [None, ["android/AiModelRunner.kt"], ["AiModelCatalog.kt"], ["android/build.gradle"]]:
            self.assertEqual(len(select(paths)), 4)
        workflow = (Path(__file__).resolve().parents[2] / ".github/workflows/ai-model-android-real-inference.yml").read_text()
        self.assertIn("src/main/**/AiModel*.kt", workflow)
        self.assertNotIn("docs/", workflow)

    def test_native_case_identity(self):
        with TemporaryDirectory() as temp:
            def write(names, status=""):
                entries = [f'<testcase classname="{cls}" name="{name}">{status}</testcase>'
                           for cls, name in (entry.split("#") for entry in names)]
                (Path(temp) / "TEST-instrumentation.xml").write_text("<testsuite>" + "".join(entries) + "</testsuite>")

            write(REQUIRED)
            verify(Path(temp))
            missing = next(case for case in REQUIRED if "LocalBackupRestoreTest#" in case)
            write((REQUIRED - {missing}) | {"OtherTest#unrelated"})
            with self.assertRaisesRegex(ValueError, "LocalBackupRestoreTest"):
                verify(Path(temp))
            for tag in ("failure", "error", "skipped"):
                with self.subTest(tag=tag):
                    write(REQUIRED, f"<{tag}/>")
                    with self.assertRaisesRegex(ValueError, "Failed or skipped"):
                        verify(Path(temp))

    def test_request_receipt_and_checks_are_bound_to_builder(self):
        sha = "a" * 40
        main = {"object": {"sha": sha}}
        receipt = dict(schema="ops03-build-request-v1", repo=guard.REPO, main_sha=sha, request_run_id="19",
                       builder_workflow="android-release.yml", builder_run_id=20, status="dispatched_unverified")
        qa = dict(run_number=3, head_sha=sha, head_branch="main", event="workflow_dispatch",
                  status="completed", conclusion="success", path=".github/workflows/final-device-qa.yml")

        def query(path):
            if path == "git/ref/heads/main":
                return main
            if path == "actions/runs/19":
                return dict(qa, id=19, path=".github/workflows/release-build.yml", conclusion="success")
            if "ui-validation.yml" in path:
                return dict(total_count=1, workflow_runs=[
                    dict(qa, path=".github/workflows/ui-validation.yml", event="push", conclusion="success")])
            return dict(total_count=1, workflow_runs=[qa])

        def check(request="19", builder="20"):
            guard.verify(sha, request, builder, sha, query, lambda _: receipt)

        check()
        with self.assertRaises(ValueError):
            check(request="")
        with self.assertRaises(ValueError):
            check(builder="21")
        main["object"]["sha"] = "b" * 40
        with self.assertRaisesRegex(ValueError, "main moved"):
            check()
        main["object"]["sha"] = sha
        qa["conclusion"] = "failure"
        with self.assertRaisesRegex(ValueError, "final-device-qa"):
            check()
