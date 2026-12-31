import json
import os
from pathlib import PurePosixPath
import subprocess

from verify_litert_remote import MODELS as APPROVED, REVISIONS

MODELS = [dict(id=key, repo=entry[0], file=entry[1], revision=REVISIONS[key])
          for key, entry in APPROVED.items()]


def select(files):
    full = {"AiModelCatalog.kt", "AiModelRunner.kt", "build.gradle", "verify_litert_remote.py",
            "ai-model-android-real-inference.yml", "select_inference.py", "run_android_ai_real_inference.sh",
            "AiModelAndroidRealInferenceTest.kt", "verify_android_ai_real_report.py"}
    if files is None or any(PurePosixPath(name).name in full for name in files):
        return MODELS
    return MODELS[:1]


if __name__ == "__main__":
    paths = None
    if os.environ["GITHUB_EVENT_NAME"] == "pull_request":
        paths = subprocess.check_output(["git", "diff", "--name-only", "--no-renames", "-z",
                                         os.environ["BASE_SHA"] + "..." + os.environ["HEAD_SHA"]],
                                        text=True).split(chr(0))
    print("include=" + json.dumps(select(paths), separators=(",", ":")))
