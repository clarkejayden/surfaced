"""Replay the previous exact-Places/official pilot's real positive and negative decisions."""
from hashlib import sha256
from importlib.util import module_from_spec, spec_from_file_location
import json
import os
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
PREVIOUS = HERE.parent / "pastis-evidence-gated"
trees = Path(os.environ.get("SURFACED_WORKTREES", Path.home() / ".codex/worktrees"))
private = trees / "claude-accuracy/surfaced/cache/raw"
module = spec_from_file_location("previous_official", PREVIOUS / "retrieve.py")
old = module_from_spec(module)
module.loader.exec_module(old)
old.PAIRED = private / "pastis-places-paired"
scratch = HERE.parents[1] / "raw/pastis-exact-question"
scratch.mkdir(parents=True, exist_ok=True, mode=0o700)
with TemporaryDirectory(dir=scratch) as directory:
    old.RAW = Path(directory)
    old.PUBLIC = Path(directory)
    (old.RAW / "pages").symlink_to(private / "pastis-evidence-gated/pages", target_is_directory=True)
    copyfile(private / "pastis-evidence-gated/paired-review.json", old.RAW / "paired-review.json")
    copyfile(PREVIOUS / "protocol.md", old.PUBLIC / "protocol.md")
    old.freeze(old.plan(old.frozen_captures(), True), None)
    published = (old.PUBLIC / "retrieval.json").read_bytes()
    assert sha256(published).digest() == sha256((PREVIOUS / "retrieval.json").read_bytes()).digest()
    assert sha256((old.RAW / "paired-evidence.json").read_bytes()).digest() == sha256(
        (private / "pastis-evidence-gated/paired-evidence.json").read_bytes()).digest()
    cases = json.loads(published)["candidates"]
    reviewed = [c for c in cases if "review" in c]
    positive = sum("source_sha256" in c for c in reviewed)
    assert len(reviewed) == 24 and positive == 3
    print(f"Verified {positive} accepted and {len(reviewed) - positive} rejected real page/question cases against the archived receipt.")
