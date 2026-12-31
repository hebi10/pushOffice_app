from pathlib import Path
from xml.etree import ElementTree

REQUIRED = set(Path(__file__).with_name("required_native_tests.txt").read_text().splitlines())


def verify(root):
    cases = [case for report in root.rglob("TEST-*.xml") for case in ElementTree.parse(report).iter("testcase")]
    names = {case.attrib["classname"] + "#" + case.attrib["name"] for case in cases}
    missing = REQUIRED - names
    if missing or len(names) < 67 or len(REQUIRED) < 67:
        raise ValueError(f"Incomplete instrumentation ({len(names)} distinct cases). Missing: {sorted(missing)}")
    if any(case.find(tag) is not None for case in cases for tag in ("failure", "error", "skipped")):
        raise ValueError("Failed or skipped Android instrumentation")
    print(f"Verified {len(names)} distinct Android instrumentation cases")


if __name__ == "__main__":
    verify(Path("modules/push-office-native/android/build/outputs/androidTest-results/connected"))
