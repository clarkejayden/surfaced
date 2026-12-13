"""Audit registered prompt text against tracked archive inputs without parsing outcomes."""
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import unicodedata

HERE = Path(__file__).resolve().parent


def normalized(text):
    return " ".join(re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", text).casefold()))


def texts(item):
    if isinstance(item, list):
        for entry in item:
            yield from texts(entry)
    elif isinstance(item, dict):
        for key, content in item.items():
            if key in ("text", "query", "prompt") and isinstance(content, str):
                yield content
            elif isinstance(content, (list, dict)):
                yield from texts(content)


def main():
    paths = subprocess.check_output(["git", "ls-files", "cache/exports/pastis",
                                     "cache/real", "src/plan/data/pastis", "prompts"], text=True)
    paths = sorted(path for path in paths.splitlines()
                   if Path(path).name in {"prompts.json", "fresh-prompts.json", "queries.json",
                                         "prompts_quad.json", "accuracy_questions.json"}
                   and "pastis-discovery-validation/" not in path)
    archive = set()
    files = []
    for name in paths:
        data = Path(name).read_bytes()
        found = set(map(normalized,texts(json.loads(data))))
        files.append({"path":name, "sha256":sha256(data).hexdigest(), "distinct_texts":len(found)})
        archive.update(found)
    prompts = json.loads((HERE/"prompts.json").read_bytes())
    keys = {normalized(p["text"]) for p in prompts}
    assert len(keys) == len(prompts) == 30
    overlaps = sorted(keys & archive)
    assert not overlaps, overlaps
    print(json.dumps({"archive_distinct_texts":len(archive), "checked_questions":len(keys), "normalized_overlaps":overlaps,
                      "files":files}, indent=2))


if __name__ == "__main__":
    main()
