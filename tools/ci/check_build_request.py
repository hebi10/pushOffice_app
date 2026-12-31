"""Require the actual OPS-03 dispatch receipt and current successful checks."""
from io import BytesIO
import json
import os
import re
import subprocess
import time
from zipfile import ZipFile

REPO = "hebi10/pushOffice_app"


def get(path):
    return subprocess.check_output(["gh", "api", f"repos/{REPO}/{path}"], timeout=30)


def api(path):
    return json.loads(get(path))


def request_receipt(request_id):
    listing = api(f"actions/runs/{request_id}/artifacts?per_page=100")
    items = [a for a in listing["artifacts"] if a["name"] == f"ops03-request-pushoffice_app-{request_id}"]
    if listing["total_count"] != len(listing["artifacts"]) or len(items) != 1 or items[0]["expired"]:
        raise ValueError("Missing or ambiguous request artifact")
    with ZipFile(BytesIO(get(f"actions/artifacts/{items[0]['id']}/zip"))) as archive:
        if archive.namelist() != ["request.json"] or archive.infolist()[0].file_size > 16384:
            raise ValueError("Unexpected receipt contents")
        return json.loads(archive.read("request.json"))


def check_run(run, workflow, sha, event):
    expected = dict(path=".github/workflows/" + workflow, head_sha=sha, head_branch="main",
                    event=event, status="completed", conclusion="success")
    if any(run.get(key) != value for key, value in expected.items()):
        raise ValueError("Missing exact-main successful run for " + workflow)


def verify(sha, request, builder, head, query=api, receipt=request_receipt):
    if not re.fullmatch("[a-f0-9]{40}", sha) or sha != head or not re.fullmatch("[1-9][0-9]{0,18}", request):
        raise ValueError("Missing or invalid OPS-03 request ID or approved SHA")
    for attempt in range(16):
        parent = query("actions/runs/" + request)
        if parent["status"] != "in_progress" or attempt == 15:
            break
        time.sleep(4)
    check_run(parent, "release-build.yml", sha, "workflow_dispatch")
    data = receipt(request)
    required = dict(schema="ops03-build-request-v1", repo=REPO, main_sha=sha, request_run_id=request,
                    builder_workflow="android-release.yml", builder_run_id=int(builder), status="dispatched_unverified")
    if str(parent["id"]) != request or any(data.get(key) != value for key, value in required.items()):
        raise ValueError("OPS-03 did not approve this build")
    for workflow, event in [("ui-validation.yml", "push"), ("final-device-qa.yml", "workflow_dispatch")]:
        inventory = query(f"actions/workflows/{workflow}/runs?head_sha={sha}&branch=main&event={event}&per_page=100")
        runs = inventory["workflow_runs"]
        if not runs or inventory["total_count"] != len(runs):
            raise ValueError("Missing or incomplete inventory for " + workflow)
        check_run(max(runs, key=lambda r: int(r["run_number"])), workflow, sha, event)
    if query("git/ref/heads/main")["object"]["sha"] != sha:
        raise ValueError("main moved after approval")


if __name__ == "__main__":
    checkout = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    if checkout != os.environ["GITHUB_SHA"] or os.environ["GITHUB_REPOSITORY"] != REPO:
        raise SystemExit("Checkout or repository mismatch")
    verify(os.environ["EXPECTED_MAIN_SHA"], os.environ["REQUEST_RUN_ID"], os.environ["GITHUB_RUN_ID"], checkout)
