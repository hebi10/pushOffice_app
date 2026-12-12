"""Preserve the Android library's original reports in the CI artifact tree."""
from hashlib import sha256
import json
from pathlib import Path
import shutil
import subprocess
import sys
from xml.etree import ElementTree as ET

RESULTS = Path("outputs/androidTest-results/connected")
REPORTS = Path("reports/androidTests/connected")
ROOT = Path(__file__).resolve().parents[2]


def collect(root, selectors, api, commit):
    source = root / "modules/push-office-native/android/build"
    # This path is already covered by every PR and release artifact glob.
    dest = root / "android/push-office-native/build"
    paths = sorted((source / RESULTS).rglob("TEST-*.xml"))
    if not paths:
        raise ValueError("No connected Android test XML in the native library build")
    if (source / REPORTS).is_dir():
        shutil.copytree(source / REPORTS, dest / REPORTS, dirs_exist_ok=True)
    seen = set()
    record = dict(api=api, commit=commit, executed=0, failures=0, errors=0, skipped=0, xml={})
    for path in paths:
        relative = path.relative_to(source)
        copy = dest / relative
        copy.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, copy)
        digest = sha256(path.read_bytes()).hexdigest()
        if sha256(copy.read_bytes()).hexdigest() != digest:
            raise ValueError("XML copy mismatch")
        record["xml"][str(relative)] = digest
    for path in paths:
        root_node = ET.parse(path).getroot()
        cases = list(root_node.iter("testcase"))
        if root_node.tag != "testsuite" or int(root_node.get("tests", "-1")) != len(cases) or not cases:
            raise ValueError("Empty or incomplete test report " + path.name)
        for tag, key in [("failure", "failures"), ("error", "errors"), ("skipped", "skipped")]:
            record[key] += max(int(root_node.get(key, "0")), sum(c.find(tag) is not None for c in cases))
        for case in cases:
            if case.find("skipped") is None:
                record["executed"] += 1
                name = case.attrib["classname"]
                seen.update((name, name + "#" + case.attrib["name"]))
    record["missing"] = sorted(set(selectors.split(",")) - seen)
    output = json.dumps(record, indent=2, sort_keys=True)
    (dest / RESULTS / "instrumentation-summary.json").write_text(output + "\n", encoding="utf-8")
    print(output)
    if not record["executed"] or any(record[key] for key in ("failures", "errors", "skipped", "missing")):
        raise ValueError("Instrumentation did not pass every requested test group")
    return record


if __name__ == "__main__":
    api = int(subprocess.check_output(["adb", "shell", "getprop", "ro.build.version.sdk"], text=True).strip())
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    collect(ROOT, sys.argv[1], api, commit)
