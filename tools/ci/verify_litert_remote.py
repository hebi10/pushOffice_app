#!/usr/bin/env python3
"""Audit approved LiteRT model files on Hugging Face; never print signed links."""
import argparse, hashlib, json, pathlib, urllib.error, urllib.parse, urllib.request

MODELS = {
 "qwen3-06": ("litert-community/Qwen3-0.6B","Qwen3-0.6B.litertlm",613_722_264,"c5f39b4191926786c3e6668b62af4d6eb15248dfc7a5348252a9b406f33f2108"),
 "qwen35-08": ("litert-community/Qwen3.5-0.8B","Qwen3.5-0.8B_int8.litertlm",964_657_152,"d6702088983b3a997db5299558a37d2fd924a94daf2b09bd42c4e618c6f694a4"),
 "qwen35-2": ("litert-community/Qwen3.5-2B","Qwen3.5-2B_int8.litertlm",2_119_843_840,"c2438cb9c050220e667366b4beeca4daac56e693b226420674f53fc40f007c49"),
 "gemma4-e2b": ("litert-community/gemma-4-E2B-it-litert-lm","gemma-4-E2B-it.litertlm",2_588_147_712,"181938105e0eefd105961417e8da75903eacda102c4fce9ce90f50b97139a63c")
}
REVISIONS = {
    "qwen3-06": "8d42ab5f1db14cad987fac57aeb17d070f9e180d",
    "qwen35-08": "c35e1d1b0a855f085b3ddd970061b0a409293c47",
    "qwen35-2": "fd68c5270d9757025b047568ccd08acfbb9b9b29",
    "gemma4-e2b": "0cf3bf1bda4b23e529296ca85ea8ba97807e027c"
}

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, url):
        return None


def require(condition, message):
    if not condition:
        raise ValueError(message)


def metadata(selected=None):
    opener = urllib.request.build_opener(NoRedirect)
    evidence = []
    for model in ([selected] if selected else MODELS):
        repo, name, size, expected = MODELS[model]
        revision = REVISIONS[model]
        url = f"https://huggingface.co/{repo}/resolve/{revision}/{name}"
        request = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "PushOffice-public-model-audit"})
        try:
            response = opener.open(request, timeout=45)
        except urllib.error.HTTPError as error:
            if error.code not in (301, 302, 303, 307, 308):
                raise
            response = error
        with response:
            sha = response.headers.get("X-Linked-Etag", "").strip('"').lower()
            actual_size = int(response.headers.get("X-Linked-Size", "0"))
            commit = response.headers.get("X-Repo-Commit", "")
            redirect = urllib.parse.urlparse(response.headers.get("Location", ""))
        require(commit == revision, model + ": upstream revision changed")
        require(sha == expected, model + ": upstream pinned digest changed")
        require(actual_size == size, model + ": wrong file size")
        require(redirect.scheme == "https" and (redirect.hostname or "").endswith((".hf.co", ".huggingface.co")),
                model + ": unexpected redirect")
        evidence.append(dict(id=model, repo=repo, filename=name, revision=revision, size=size,
                             sha256=sha, pinned=expected, result="verified"))
        print(model, "revision", revision, "SHA256", sha, "bytes", size, flush=True)
    pathlib.Path("model-head-evidence.json").write_text(json.dumps(evidence, indent=2), encoding="utf-8")


def digest(model, path):
    repo, name, size, expected = MODELS[model]
    file = pathlib.Path(path)
    require(file.is_file() and file.name == name, "Unexpected path")
    records = json.loads(pathlib.Path("model-head-evidence.json").read_text(encoding="utf-8"))
    evidence = [entry for entry in records if entry["id"] == model]
    require(evidence == [dict(id=model, repo=repo, filename=name, revision=REVISIONS[model], size=size,
                              sha256=expected, pinned=expected, result="verified")], "Unexpected HEAD evidence")
    require(file.stat().st_size == size, "Byte size mismatch")
    hasher = hashlib.sha256()
    with file.open("rb") as source:
        for chunk in iter(lambda: source.read(8 * 1024 * 1024), b""):
            hasher.update(chunk)
    actual = hasher.hexdigest()
    require(actual == expected, "Full-file checksum mismatch")
    print("ACTUAL FULL FILE VALIDATED:", model, "bytes", size, "sha256", actual, flush=True)
    result = dict(id=model, size=size, revision=REVISIONS[model], sha256=actual, verified=True)
    pathlib.Path("model-full-sha.json").write_text(json.dumps(result, indent=2), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("metadata", "digest", "revision"))
    parser.add_argument("model", nargs="?", choices=MODELS)
    parser.add_argument("file", nargs="?")
    args = parser.parse_args()
    if args.mode == "metadata":
        metadata(args.model)
    elif args.mode == "revision" and args.model:
        print(REVISIONS[args.model])
    elif args.mode == "digest" and args.model and args.file:
        digest(args.model, args.file)
    else:
        parser.error("Supply an approved model ID and, for digest, a file path")
