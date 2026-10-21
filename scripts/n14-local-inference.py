#!/usr/bin/env python3
"""N14 reference harness for a locally controlled, real inference path.

The prompt is rendered once, tokenized as one complete byte string, and those
exact token IDs are sent to llama.cpp. This harness is intentionally separate
from the DeepSeek API adapter and does not claim API equivalence.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import sys
import time

from llama_cpp import Llama


MODEL = Path(os.environ.get("N14_GGUF", ".codex-work/n14/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf"))
MODEL_REPO = "bartowski/Qwen2.5-0.5B-Instruct-GGUF"
MODEL_REVISION = "41ba88dbac95fed2528c92514c131d73eb5a174b"
EXPECTED_MODEL_SHA256 = "6eb923e7d26e9cea28811e1a8e852009b21242fb157b26149d3b188f3a8c8653"
TEMPLATE_ID = "n14-explicit-qwen-chat-template/1"
DEFAULT_CONTEXT_LIMIT = 2048
MAX_CONTEXT_LIMIT = 32768


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--artifact", default=".codex-work/n14/latest.json")
    parser.add_argument("--sources", default=".codex-work/n14/sources.json")
    parser.add_argument("--request", default=None, help="N14LocalAdapter request with session-registered source IDs")
    parser.add_argument("--join-source-text", action="store_true", help="Boundary probe: concatenate source bodies without labels or separators")
    parser.add_argument("--context-limit", type=int, default=DEFAULT_CONTEXT_LIMIT,
                        help=f"explicit local context budget ({DEFAULT_CONTEXT_LIMIT} default; maximum {MAX_CONTEXT_LIMIT})")
    args = parser.parse_args()

    if args.context_limit < 1 or args.context_limit > MAX_CONTEXT_LIMIT:
        parser.error(f"--context-limit must be between 1 and {MAX_CONTEXT_LIMIT}")

    if not MODEL.is_file():
        raise SystemExit(f"pinned model artifact missing: {MODEL}")
    model_sha = sha256_file(MODEL)
    if model_sha != EXPECTED_MODEL_SHA256:
        raise SystemExit("pinned model artifact digest mismatch")
    template_sha = sha256_file(Path(__file__).resolve())

    # The TypeScript driver obtains these IDs directly from SourceRegistry.
    source_path = Path(args.request) if args.request else Path(args.sources)
    source_data = json.loads(source_path.read_text(encoding="utf-8"))
    components = source_data.get("components") if args.request and isinstance(source_data, dict) else source_data
    if not isinstance(components, list) or len(components) < 1:
        raise SystemExit("source registry input must be a non-empty JSON array")
    for component in components:
        if not isinstance(component, dict) or not all(isinstance(component.get(key), str) and component[key]
                for key in ("sourceId", "kind", "label", "text")) or ("role" in component and not isinstance(component["role"], str)):
            raise SystemExit("invalid source registry component")
    prefix = "<|im_start|>system\nYou are a concise assistant.\n<|im_end|>\n<|im_start|>user\n"
    prompt_parts = [prefix]
    spans: list[dict[str, object]] = []
    unmapped_spans: list[dict[str, object]] = []
    cursor = len(prefix.encode("utf-8"))
    unmapped_spans.append({"startByte": 0, "endByte": cursor, "reason": "chat-template"})
    for component in components:
        source_id, kind, role, label, text = (component["sourceId"], component["kind"], component.get("role", component["kind"]),
                                         component["label"], component["text"])
        segment = text if args.join_source_text else f"{label}: {text}\n"
        label_bytes = 0 if args.join_source_text else len(f"{label}: ".encode("utf-8"))
        if label_bytes:
            unmapped_spans.append({"startByte": cursor, "endByte": cursor + label_bytes,
                                   "reason": "renderer-label-separator"})
        body_bytes = len(text.encode("utf-8"))
        prompt_parts.append(segment)
        spans.append({"sourceId": source_id, "kind": kind, "role": role,
                      "startByte": cursor + label_bytes,
                      "endByte": cursor + label_bytes + body_bytes,
                      "sourceStartByte": 0, "sourceEndByte": body_bytes})
        cursor += len(segment.encode("utf-8"))
        if not args.join_source_text:
            unmapped_spans.append({"startByte": cursor - 1, "endByte": cursor,
                                   "reason": "renderer-label-separator"})
    suffix = "<|im_end|>\n<|im_start|>assistant\n"
    prompt_parts.append(suffix)
    unmapped_spans.append({"startByte": cursor, "endByte": cursor + len(suffix.encode("utf-8")),
                           "reason": "chat-template"})
    rendered = "".join(prompt_parts)
    rendered_bytes = rendered.encode("utf-8")

    started = time.monotonic()
    threads = min(8, os.cpu_count() or 1)
    llm = Llama(model_path=str(MODEL), n_ctx=args.context_limit, n_threads=threads, n_threads_batch=threads, verbose=False)
    tokens = llm.tokenize(rendered_bytes, add_bos=False, special=True)
    reconstructed = b"".join(llm.detokenize([token], special=True) for token in tokens)
    if reconstructed != rendered_bytes:
        raise SystemExit("token pieces do not exactly reconstruct the rendered model input")

    token_records: list[dict[str, object]] = []
    byte_cursor = 0
    for token_index, token_id in enumerate(tokens):
        piece = llm.detokenize([token_id], special=True)
        token_end = byte_cursor + len(piece)
        overlaps = []
        for span in spans:
            start = max(byte_cursor, int(span["startByte"]))
            end = min(token_end, int(span["endByte"]))
            if start < end:
                overlaps.append({"sourceId": span["sourceId"], "kind": span["kind"], "role": span["role"],
                                 "fieldStartByte": start, "fieldEndByte": end,
                                 "sourceStartByte": start - int(span["startByte"]),
                                 "sourceEndByte": end - int(span["startByte"])})
        covered = sum(int(item["fieldEndByte"]) - int(item["fieldStartByte"]) for item in overlaps)
        token_records.append({"tokenIndex": token_index, "tokenId": int(token_id),
                              "fieldStartByte": byte_cursor, "fieldEndByte": token_end,
                              "sourceCoverage": "complete" if covered == len(piece) else ("partial" if covered else "unmapped"),
                              "unmapped": [{"startByte": max(byte_cursor, int(span["startByte"])),
                                            "endByte": min(token_end, int(span["endByte"])),
                                            "reason": span["reason"]}
                                           for span in unmapped_spans
                                           if max(byte_cursor, int(span["startByte"])) < min(token_end, int(span["endByte"]))],
                              "sources": overlaps})
        byte_cursor = token_end
    if byte_cursor != len(rendered_bytes):
        raise SystemExit("token byte spans do not cover full rendered input")

    model_identity = {"repo": MODEL_REPO, "revision": MODEL_REVISION,
                      "file": MODEL.name, "sha256": model_sha,
                      "quantization": "Q4_K_M", "runtime": "llama-cpp-python 0.3.16"}
    tokenizer_identity = {
        "source": "tokenizer metadata embedded in the exact GGUF model file",
        "tokenizer": "Qwen2 tokenizer.ggml.pre=qwen2; GGUF tokenizer.ggml.model=gpt2",
        "chatTemplate": {"id": TEMPLATE_ID, "sha256": template_sha,
                         "rendering": "explicit system/user message framing with GGUF special tokens; see input.renderedText"},
        "binding": "model file digest binds embedded tokenizer metadata and weights; template implementation is bound by this harness digest",
    }
    input_evidence = {"sha256": hashlib.sha256(rendered_bytes).hexdigest(),
                      "byteLength": len(rendered_bytes), "renderedText": rendered,
                      "tokenCount": len(tokens), "tokenIds": [int(x) for x in tokens],
                      "tokenPiecesReconstructInput": True,
                      "sentTokenIdsEqualRecordedTokenIds": False,
                      "contextLimit": args.context_limit, "truncation": "none",
                      "sourceSpans": spans, "unmappedSpans": unmapped_spans, "tokens": token_records}
    if len(tokens) > args.context_limit:
        rejection = {"schema": "n14-local-inference-evidence/1", "pathKind": "real-local-model-inference",
                     "outcome": "rejected", "reason": "context-overflow", "provider": "local llama.cpp CPU inference",
                     "model": model_identity, "tokenizerAndTemplate": tokenizer_identity, "input": input_evidence,
                     "rejection": {"tokenCount": len(tokens), "contextLimit": args.context_limit, "truncation": "none",
                                   "inferenceStarted": False}}
        out = Path(args.artifact); out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(rejection, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"prompt context overflow: token_count={len(tokens)} context_limit={args.context_limit}; truncation=none", file=sys.stderr)
        return 3

    # These are the very same IDs above, evaluated by the real local model.
    response = llm.create_completion(prompt=tokens, max_tokens=64, temperature=0,
                                     seed=7, stop=["<|im_end|>"])
    completion = response["choices"][0]["text"]
    usage = response["usage"]
    llm.close()

    artifact = {
        "schema": "n14-local-inference-evidence/1",
        "pathKind": "real-local-model-inference",
        "provider": "local llama.cpp CPU inference",
        "outcome": "completed",
        "model": model_identity,
        "tokenizerAndTemplate": tokenizer_identity,
        "input": {**input_evidence, "sentTokenIdsEqualRecordedTokenIds": True},
        "inference": {"completion": completion.strip(), "usage": usage,
                      "elapsedMs": round((time.monotonic() - started) * 1000, 2)},
        "limitations": [
            "This is a separate local model path, not DeepSeek API equivalence.",
            "Model is a 0.5B instruct model quantized to Q4_K_M; capability evidence is limited to this concrete inference path.",
            "MCP descriptor, schema, arguments, result, and summary are source-bearing text sections in the tested prompt; this does not prove native MCP dispatch or tool execution.",
        ],
    }
    out = Path(args.artifact)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(artifact, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"artifact": str(out), "modelSha256": model_sha,
                      "promptSha256": artifact["input"]["sha256"],
                      "tokenCount": len(tokens), "sourceCount": len(spans),
                      "completion": completion.strip(), "usage": usage,
                      "elapsedMs": artifact["inference"]["elapsedMs"]}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
