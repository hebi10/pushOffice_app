import json
import os
from pathlib import PurePosixPath
import subprocess

MODELS = [
    {
        "id": "qwen3-06",
        "repo": "litert-community/Qwen3-0.6B",
        "file": "Qwen3-0.6B.litertlm"
    },
    {
        "id": "qwen35-08",
        "repo": "litert-community/Qwen3.5-0.8B",
        "file": "Qwen3.5-0.8B_int8.litertlm"
    },
    {
        "id": "qwen35-2",
        "repo": "litert-community/Qwen3.5-2B",
        "file": "Qwen3.5-2B_int8.litertlm"
    },
    {
        "id": "gemma4-e2b",
        "repo": "litert-community/gemma-4-E2B-it-litert-lm",
        "file": "gemma-4-E2B-it.litertlm"
    }
]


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
