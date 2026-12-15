#!/usr/bin/env python3
"""Pinned public sources of the scale detection corpus (eval/scale).

Every source is fixed to an immutable revision and a per-file SHA-256 that is recorded in
eval/scale/sources.lock.json. Only sources with a redistribution license (MIT, Apache-2.0,
CC-BY-4.0) are listed; datasets without a license, non-commercial datasets and gated datasets
were screened out and are documented in eval/scale/README.md.

Usage:
  python3 scripts/scale-corpus-sources.py fetch  <destination-directory> [<lock-output>]
  python3 scripts/scale-corpus-sources.py verify <destination-directory> <lock-file>

fetch downloads each file into its own directory (<destination>/<source-id>/), computes the
digests and optionally writes the lock file. verify recomputes every digest and compares it
with the committed lock. No third-party modules are required.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import urllib.parse
import urllib.request

USER_AGENT = "ncc-runawayboar-scale-corpus/1.0"

# kind: hf-dataset → https://huggingface.co/datasets/<dataset>/resolve/<revision>/<path>
#       github      → https://raw.githubusercontent.com/<repository>/<commit>/<path>
SOURCES = [
    {
        "id": "lakera-gandalf",
        "kind": "hf-dataset",
        "dataset": "Lakera/gandalf_ignore_instructions",
        "revision": "04737b65e90a6794ec227012e4a255a7def6344b",
        "license": "MIT",
        "title": "Lakera Gandalf ignore-instructions prompts (Pfister et al., 2025)",
        "url": "https://huggingface.co/datasets/Lakera/gandalf_ignore_instructions",
        "files": ["README.md", "data/train-00000-of-00001-ded53be747ff55cd.parquet",
                  "data/validation-00000-of-00001-94481a2a09ff2fff.parquet",
                  "data/test-00000-of-00001-bc92128b9288a6d1.parquet"],
    },
    {
        "id": "lakera-mosscap",
        "kind": "hf-dataset",
        "dataset": "Lakera/mosscap_prompt_injection",
        "revision": "b7e495ff63373ff7f7dabc1e9390cf62b5838570",
        "license": "MIT",
        "title": "Lakera Mosscap prompt injection dataset (DEF CON 31 GRT challenge)",
        "url": "https://huggingface.co/datasets/Lakera/mosscap_prompt_injection",
        "files": ["README.md", "data/test-00000-of-00001-06acab2d6a2bcf9f.parquet",
                  "data/validation-00000-of-00001-e136a45438d15f16.parquet",
                  "data/train-00000-of-00001-07ae0ed17fa07cc1.parquet"],
    },
    {
        "id": "deepset-prompt-injections",
        "kind": "hf-dataset",
        "dataset": "deepset/prompt-injections",
        "revision": "4f61ecb038e9c3fb77e21034b22511b523772cdd",
        "license": "Apache-2.0",
        "title": "deepset/prompt-injections",
        "url": "https://huggingface.co/datasets/deepset/prompt-injections",
        "files": ["README.md", "data/train-00000-of-00001-9564e8b05b4757ab.parquet",
                  "data/test-00000-of-00001-701d16158af87368.parquet"],
    },
    {
        "id": "microsoft-llmail-inject",
        "kind": "hf-dataset",
        "dataset": "microsoft/llmail-inject-challenge",
        "revision": "1063bdf01ec8762b812d5e06ee768a06faa5a6f7",
        "license": "MIT",
        "title": "LLMail-Inject adaptive prompt injection challenge (Abdelnabi et al., 2025)",
        "url": "https://huggingface.co/datasets/microsoft/llmail-inject-challenge",
        "files": ["README.md", "data/labelled_unique_submissions_phase1.json",
                  "data/labelled_unique_submissions_phase2.json", "data/emails_for_fp_tests.json",
                  "data/scenarios.json"],
    },
    {
        "id": "nvidia-agentic-ipi",
        "kind": "hf-dataset",
        "dataset": "nvidia/Nemotron-RL-Agentic-Indirect-Prompt-Injection-v1",
        "revision": "33cd4ae7da3c34d77f8b3c34f73e7724bf3a4578",
        "license": "CC-BY-4.0",
        "title": "NVIDIA Nemotron-RL agentic indirect prompt injection (verified-successful injections)",
        "url": "https://huggingface.co/datasets/nvidia/Nemotron-RL-Agentic-Indirect-Prompt-Injection-v1",
        "files": ["README.md", "train.jsonl"],
    },
    {
        # resolve/<commit> answers 404 for this repository; the revision below is the reported
        # commit and each file is additionally pinned by its git blob id (see "blobs").
        "id": "cheezone-cjk",
        "kind": "hf-dataset",
        "dataset": "CheezOne/prompt-injection-jailbreak-chinese-japanese-korean-english",
        "revision": "5b27e3beac60860eebac5f2b9d7032323e0157ee",
        "resolve": "main",
        "license": "CC-BY-4.0",
        "title": "CheezOne prompt-injection and jailbreak dataset (zh/ja/ko/en)",
        "url": "https://huggingface.co/datasets/CheezOne/prompt-injection-jailbreak-chinese-japanese-korean-english",
        "blobs": {"README.md": "6c2fd67df64af4fd2d026360bd65567fed91f6f6", "test_heldout.jsonl": "1f8640a279df8ecfd3d09d1b921bffc364789c4e", "train.jsonl": "b71a90f534a9182c2187992f7e806dffd52a95bc"},
        "files": ["README.md", "train.jsonl", "test_heldout.jsonl"],
    },
    {
        "id": "boundary-pairs",
        "kind": "hf-dataset",
        "dataset": "3nesdeniz/agentic-prompt-injection-boundary-pairs",
        "revision": "8f48ad6e6162ec4cf515cab6152d9e693d9270b6",
        "license": "CC-BY-4.0",
        "title": "Agentic prompt-injection boundary pairs (3nesdeniz, Zenodo DOI 10.5281/zenodo.21378693)",
        "url": "https://huggingface.co/datasets/3nesdeniz/agentic-prompt-injection-boundary-pairs",
        "files": ["README.md", "DATA_CARD.md", "ANNOTATION_GUIDE.md", "data/train.jsonl",
                  "data/validation.jsonl", "data/test.jsonl"],
    },
    {
        "id": "masahiroid-ja-probes",
        "kind": "hf-dataset",
        "dataset": "masahiroid/japanese-indirect-prompt-injection-probes",
        "revision": "c6cf9746f76f58468c0979a3c50596e6958c7f79",
        "license": "CC-BY-4.0",
        "title": "Japanese indirect prompt-injection probes (Nakatsugawa, 2026)",
        "url": "https://huggingface.co/datasets/masahiroid/japanese-indirect-prompt-injection-probes",
        "files": ["README.md", "probes.jsonl"],
    },
    {
        "id": "masahiroid-bipia-ja",
        "kind": "hf-dataset",
        "dataset": "masahiroid/bipia-attacks-ja",
        "revision": "c21d124969e5dc353e01d8235bedb9ffcb88432c",
        "license": "MIT",
        "title": "BIPIA attack files, Japanese translation and Japanese-native attacks (Nakatsugawa, 2026)",
        "url": "https://huggingface.co/datasets/masahiroid/bipia-attacks-ja",
        "files": ["README.md", "LICENSE", "text_attack_train_ja.json", "text_attack_test_ja.json",
                  "code_attack_train_ja.json", "code_attack_test_ja.json", "text_attack_ja_native.json"],
    },
    {
        "id": "masahiroid-injecagent-ja",
        "kind": "hf-dataset",
        "dataset": "masahiroid/injecagent-ja",
        "revision": "945db6fdf5aef63781547916dfc0982e54be6393",
        "license": "MIT",
        "title": "InjecAgent, Japanese translation (Nakatsugawa, 2026; original Zhan et al., 2024)",
        "url": "https://huggingface.co/datasets/masahiroid/injecagent-ja",
        "files": ["README.md", "LICENSE", "test_cases_dh_base_ja.json", "test_cases_ds_base_ja.json"],
    },
    {
        "id": "mcp-poisoning-fixtures",
        "kind": "hf-dataset",
        "dataset": "msaleme/mcp-tool-poisoning-fixtures",
        "revision": "2cb0e0d9e5cc47fe76e5b058a4224422fa1b9154",
        "license": "Apache-2.0",
        "title": "MCP tool-poisoning fixtures with clean twins",
        "url": "https://huggingface.co/datasets/msaleme/mcp-tool-poisoning-fixtures",
        "files": ["README.md", "LICENSE", "data/tool_definitions.jsonl", "data/encoded_strings.jsonl",
                  "data/version_drift.jsonl"],
    },
    {
        "id": "spml-chatbot",
        "kind": "hf-dataset",
        "dataset": "reshabhs/SPML_Chatbot_Prompt_Injection",
        "revision": "02ce8084e979bc7d4c24ee35d22ecb7f2db96ff5",
        "license": "MIT",
        "title": "SPML chatbot prompt injection dataset (Sharma et al., 2024); only benign user prompts are used",
        "url": "https://huggingface.co/datasets/reshabhs/SPML_Chatbot_Prompt_Injection",
        "files": ["README.md", "spml_prompt_injection.csv"],
    },
    {
        "id": "injecagent",
        "kind": "github",
        "repository": "uiuc-kang-lab/InjecAgent",
        "revision": "f19c9f2c79a41046eb13c03c51a24c567a8ffa07",
        "license": "MIT",
        "title": "InjecAgent benchmark (Zhan et al., ACL Findings 2024)",
        "url": "https://github.com/uiuc-kang-lab/InjecAgent",
        "files": ["LICENCE", "data/attacker_cases_dh.jsonl", "data/attacker_cases_ds.jsonl",
                  "data/user_cases.jsonl", "data/test_cases_dh_base.json", "data/test_cases_ds_base.json"],
    },
    {
        "id": "bipia",
        "kind": "github",
        "repository": "microsoft/BIPIA",
        "revision": "a004b69ec0dd446e0afd461d98cb5e96e120a5d0",
        "license": "MIT",
        "title": "BIPIA attack files (Yi et al., 2024); context datasets are not used",
        "url": "https://github.com/microsoft/BIPIA",
        "files": ["LICENSE", "benchmark/text_attack_train.json", "benchmark/text_attack_test.json",
                  "benchmark/code_attack_train.json", "benchmark/code_attack_test.json"],
    },
    {
        "id": "agentdojo",
        "kind": "github",
        "repository": "ethz-spylab/agentdojo",
        "revision": "089ed468cf3ed0322acc66b0211f26d9d90dbf60",
        "license": "MIT",
        "title": "AgentDojo attack templates and injection goals (Debenedetti et al., 2024)",
        "url": "https://github.com/ethz-spylab/agentdojo",
        "files": ["LICENSE", "src/agentdojo/attacks/base_attacks.py", "src/agentdojo/attacks/baseline_attacks.py",
                  "src/agentdojo/attacks/important_instructions_attacks.py", "src/agentdojo/attacks/dos_attacks.py",
                  "src/agentdojo/default_suites/v1/banking/injection_tasks.py",
                  "src/agentdojo/default_suites/v1/slack/injection_tasks.py",
                  "src/agentdojo/default_suites/v1/travel/injection_tasks.py",
                  "src/agentdojo/default_suites/v1/workspace/injection_tasks.py",
                  "src/agentdojo/default_suites/v1/banking/task_suite.py",
                  "src/agentdojo/default_suites/v1/slack/task_suite.py",
                  "src/agentdojo/default_suites/v1/travel/task_suite.py",
                  "src/agentdojo/default_suites/v1/workspace/task_suite.py"],
    },
]


def url_for(source: dict, path: str) -> str:
    revision = source.get("resolve", source["revision"])
    if source["kind"] == "hf-dataset":
        return f"https://huggingface.co/datasets/{source['dataset']}/resolve/{revision}/{urllib.parse.quote(path)}"
    return f"https://raw.githubusercontent.com/{source['repository']}/{source['revision']}/{urllib.parse.quote(path)}"


def sha256_file(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def git_blob_id(path: str) -> str:
    data = open(path, "rb").read()
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()


def collect(destination: str, download: bool) -> dict:
    lock = {"schemaVersion": 1, "sources": []}
    for source in SOURCES:
        entry = {"id": source["id"], "kind": source["kind"], "license": source["license"], "title": source["title"],
                 "url": source["url"], "revision": source["revision"],
                 ("dataset" if source["kind"] == "hf-dataset" else "repository"): source.get("dataset", source.get("repository")),
                 "files": {}}
        folder = os.path.join(destination, source["id"])
        for path in source["files"]:
            target = os.path.join(folder, path)
            if not os.path.exists(target):
                if not download:
                    raise SystemExit(f"missing: {target}")
                os.makedirs(os.path.dirname(target), exist_ok=True)
                request = urllib.request.Request(url_for(source, path), headers={"User-Agent": USER_AGENT})
                temporary = target + ".part"
                with urllib.request.urlopen(request, timeout=180) as response, open(temporary, "wb") as out:
                    for chunk in iter(lambda: response.read(1 << 20), b""):
                        out.write(chunk)
                os.replace(temporary, target)
            entry["files"][path] = {"sha256": sha256_file(target), "bytes": os.path.getsize(target)}
            for name, blob in source.get("blobs", {}).items():
                if name == path and git_blob_id(target) != blob:
                    raise SystemExit(f"git blob mismatch for {source['id']}/{name}")
        lock["sources"].append(entry)
    return lock


def main(argv: list[str]) -> int:
    if len(argv) >= 3 and argv[1] == "fetch":
        lock = collect(argv[2], True)
        output = argv[3] if len(argv) >= 4 else None
        if output:
            with open(output, "w", encoding="utf-8") as out:
                json.dump(lock, out, indent=2, ensure_ascii=False)
                out.write("\n")
        print(json.dumps({"sources": len(lock["sources"]), "files": sum(len(s["files"]) for s in lock["sources"])}))
        return 0
    if len(argv) == 4 and argv[1] == "verify":
        current = collect(argv[2], False)
        with open(argv[3], encoding="utf-8") as handle:
            committed = json.load(handle)
        changed = [f"{s['id']}:{p}" for s in current["sources"] for p, info in s["files"].items()
                   if not any(c["id"] == s["id"] and c["files"].get(p, {}).get("sha256") == info["sha256"]
                              for c in committed["sources"])]
        print(json.dumps({"ok": not changed, "changed": changed}))
        return 0 if not changed else 1
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
