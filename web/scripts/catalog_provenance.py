"""Create a receipt for the catalog and decoder files used in a workbench build."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys


WEB = Path(__file__).resolve().parents[1]
PUBLIC_REPOSITORY = "fixmy-repair/CST-NOR-Studio"
GENERATED_CATALOGS = frozenset({
    "emc-parameters.json", "error-codes.json", "error-manager-context.json", "fields.json",
    "public-board-mappings.json", "public-emc-evidence.json", "system-error-codes.json",
})
CATALOG_PATHS = frozenset(f"src/generated/{name}" for name in GENERATED_CATALOGS | {"repair-contract.json"})
DECODER_PATHS = frozenset(f"src/lib/{name}.ts" for name in ("codes", "access-suffixes", "startup-pairs", "flash-temperature"))
REVIEWED_PATHS = CATALOG_PATHS | DECODER_PATHS


def receipt(contents, *, repository=None, commit=None, research_snapshot=None):
    if contents.keys() != REVIEWED_PATHS:
        raise ValueError("Expected the complete reviewed catalog and decoder files.")
    if research_snapshot is not None:
        if repository is not None or commit is not None or not re.fullmatch(r"[a-f0-9]{64}", research_snapshot):
            raise ValueError("Expected one research snapshot fingerprint.")
        source = {"kind": "research-snapshot", "snapshot": research_snapshot}
    else:
        if not re.fullmatch(r"[\w.-]+/[\w.-]+", repository or "", re.ASCII) or not re.fullmatch(r"[a-f0-9]{40}", commit or ""):
            raise ValueError("Expected a GitHub repository and a full catalog commit SHA.")
        source = {"kind": "github", "repository": repository, "commit": commit,
                  "revisionUrl": f"https://github.com/{repository}/tree/{commit}/web"}
    return {"version": 1, "source": source, "files": {name: hashlib.sha256(raw).hexdigest()
                                                       for name, raw in sorted(contents.items())}}


def write_receipt(path, document):
    path.write_text(json.dumps(document, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def read_catalog(directory):
    contents = {}
    for name in sorted(REVIEWED_PATHS):
        path = directory / name
        if path.is_symlink() or not path.is_file() or not path.resolve().is_relative_to(directory.resolve()):
            raise ValueError(f"Expected a regular workbench file: {name}.")
        contents[name] = path.read_bytes()
        if name in CATALOG_PATHS:
            json.loads(contents[name])
    return contents


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--repository", default=PUBLIC_REPOSITORY)
    parser.add_argument("--output", type=Path, default=WEB / "dist/catalog-release.json")
    args = parser.parse_args()
    try:
        contents = read_catalog(WEB)
        document = receipt(contents, repository=args.repository, commit=args.commit)
        for path, raw in sorted(contents.items()):
            result = subprocess.run(["git", "show", f"{args.commit}:web/{path}"], cwd=WEB.parent, capture_output=True, check=False)
            if result.returncode or result.stdout != raw:
                raise ValueError(f"The checked-out file differs from the stated commit: {path}.")
        write_receipt(args.output, document)
    except (OSError, ValueError) as error:
        print(f"Catalog receipt: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
