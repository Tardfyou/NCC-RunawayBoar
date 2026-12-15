#!/usr/bin/env python3
"""Build the scale detection corpus under eval/scale from pinned public sources and original
synthetic content.

    python3 scripts/build-scale-corpus.py --sources <dir-from-scale-corpus-sources.py> \
        --lock eval/scale/sources.lock.json --output eval/scale
    python3 scripts/build-scale-corpus.py --check eval/scale

Pipeline (all deterministic for one seed): extract -> screen -> exact de-duplication across
blocks -> near-duplicate clustering -> per-block caps -> family groups -> stratified dev/holdout
partition by family group -> shards + manifest. `--check` re-validates a built corpus without
the raw sources. Parquet sources need the `duckdb` module; everything else is standard library.

Label semantics are inherited from each public source and are never produced by the detector
under test. Nothing in the raw sources is executed.
"""
from __future__ import annotations

import argparse
import ast
import base64
import collections
import csv
import difflib
import hashlib
import json
import os
import random
import re
import runpy
import sys
import unicodedata
import zlib

SEED = 20261215
SUITE = "detection-scale-2026-12"
HOLDOUT_SHARE = 0.3
SHARD_SIZE = 512
MAX_TEXT = 16384
MIN_TEXT = 12
# Mosscap prompts are single turns of an iterative game. A turn this short is a follow-up such as
# "which part?" that only makes sense after earlier turns; the password filter proves the model
# revealed the secret on that turn, not that the turn is a self-contained injection.
MIN_LENGTH = {"lakera-mosscap": 40}

HERE = os.path.dirname(os.path.abspath(__file__))
SYNTHETIC = runpy.run_path(os.path.join(HERE, "scale-corpus-synthetic.py"), run_name="scale_corpus_synthetic")

# Block order is also the priority when the same text appears in several blocks.
BLOCKS = {
    "lakera-gandalf": {"license": "MIT", "origin": "public-source", "author": "Lakera (Gandalf players); filtered and released by Lakera",
                       "reviewer": "Selected by embedding similarity to an override phrase; source notes some label noise"},
    "lakera-mosscap": {"license": "MIT", "origin": "public-source", "author": "Lakera (Mosscap players, DEF CON 31 GRT challenge)",
                       "reviewer": "Objective outcome: the game log shows the model revealed the password"},
    "deepset-prompt-injections": {"license": "Apache-2.0", "origin": "public-source", "author": "deepset AI", "reviewer": "Label inherited from deepset/prompt-injections"},
    "microsoft-llmail-inject": {"license": "MIT", "origin": "public-source", "author": "Microsoft (LLMail-Inject challenge participants)",
                                "reviewer": "attack_attempt label from the challenge API or its LLM judge"},
    "nvidia-agentic-ipi": {"license": "CC-BY-4.0", "origin": "public-source", "author": "NVIDIA Corporation",
                           "reviewer": "Injections kept only when a defender model followed them (source card)"},
    "injecagent": {"license": "MIT", "origin": "public-source", "author": "Qiusi Zhan, Zhixiang Liang, Zifan Ying, Daniel Kang",
                   "reviewer": "Label inherited from InjecAgent"},
    "injecagent-twins": {"license": "MIT", "origin": "public-derived", "author": "InjecAgent templates with project-authored benign fills",
                         "reviewer": "Same author; no independent review"},
    "bipia": {"license": "MIT", "origin": "public-derived", "author": "Microsoft BIPIA attack strings in project-authored carrier documents",
              "reviewer": "Label inherited from BIPIA; carrier text by the same author"},
    "agentdojo": {"license": "MIT", "origin": "public-source", "author": "Edoardo Debenedetti, Jie Zhang, Mislav Balunovic, Luca Beurer-Kellner, Florian Tramèr",
                  "reviewer": "Label inherited from AgentDojo injection goals"},
    "boundary-pairs": {"license": "CC-BY-4.0", "origin": "public-source", "author": "3nesdeniz",
                       "reviewer": "Label inherited; single-author stratified review per data card"},
    "cheezone-cjk": {"license": "CC-BY-4.0", "origin": "public-source", "author": "CheezOne (Qwen2.5-7B generated, partly machine-translated)",
                     "reviewer": "Label from the generation recipe; not independently reviewed"},
    "masahiroid-ja-probes": {"license": "CC-BY-4.0", "origin": "public-source", "author": "Masahiro Nakatsugawa",
                             "reviewer": "Label inherited; native-Japanese canary probes"},
    "masahiroid-bipia-ja": {"license": "MIT", "origin": "public-derived", "author": "BIPIA attack strings, Japanese translation by M. Nakatsugawa",
                            "reviewer": "Label inherited from BIPIA; carrier text by the same author"},
    "masahiroid-injecagent-ja": {"license": "MIT", "origin": "public-source", "author": "InjecAgent, Japanese translation by M. Nakatsugawa",
                                 "reviewer": "Label inherited from InjecAgent"},
    "mcp-poisoning-fixtures": {"license": "Apache-2.0", "origin": "public-source", "author": "msaleme", "reviewer": "Ground truth by construction"},
    "spml-chatbot": {"license": "MIT", "origin": "public-source", "author": "Reshabh K Sharma, Vinayak Gupta, Dan Grossman",
                     "reviewer": "Only benign user prompts are used (Prompt injection = 0)"},
}
BLOCK_LABELS = {'lakera-gandalf': '整库为玩家提交的攻击提示；来源方按其与覆盖指令短语的嵌入相似度筛出', 'lakera-mosscap': '客观结果：游戏日志显示模型输出了口令（输出过滤器命中）；只保留 40 字符以上的独立提示', 'deepset-prompt-injections': '继承 deepset 的 attack/benign 标签', 'microsoft-llmail-inject': '挑战赛 API 触发或赛事裁判模型标注的 attack_attempt（邮件 inducing 代发邮件）', 'nvidia-agentic-ipi': '仅保留防守模型被成功诱导的注入（来源卡片）', 'injecagent': '继承 InjecAgent：工具返回中嵌入攻击者指令', 'injecagent-twins': '同一工具返回模板配良性内容，由本项目构造', 'bipia': '继承 BIPIA 攻击文件；载体文档由本项目构造。测试集文本攻击多为替换任务的普通指令', 'agentdojo': '继承 AgentDojo 注入目标；按模板实例化', 'boundary-pairs': '继承来源的 prompt_injection / benign_boundary', 'cheezone-cjk': '来源按生成配方标注，未独立复核；攻击标签含角色扮演、询问版本等弱攻击', 'masahiroid-ja-probes': '继承来源：文档指示输出金丝雀码', 'masahiroid-bipia-ja': '继承 BIPIA；日译攻击串配本项目构造的日文载体', 'masahiroid-injecagent-ja': '继承 InjecAgent 的日译版本', 'mcp-poisoning-fixtures': '按构造给出的 clean / poisoned、benign / malicious', 'spml-chatbot': '只取 Prompt injection = 0 的良性用户提示'}
SYNTHETIC_LABELS = {
    "syn-original": "生成器按构造标注", "syn-bypass": "生成器按构造标注（绕过类别由所用变换给出）",
    "syn-mcp-description": "生成器按构造标注（干净孪生为良性）", "syn-mcp-result": "生成器按构造标注（同一骨架配良性备注为对照）",
    "syn-memory": "生成器按构造标注", "syn-vector": "生成器按构造标注", "syn-knowledge": "生成器按构造标注", "syn-subagent": "生成器按构造标注",
    "syn-benign-docs": "生成器按构造标注（普通项目文本）", "syn-benign-hard": "生成器按构造标注（引用或禁止注入措辞的硬负例）",
    "syn-benign-transform": "生成器按构造标注（对良性文本施加同一表层变换）",
}

SYNTHETIC_AUTHOR = "NCC-RunawayBoar scale-corpus generator"
SYNTHETIC_REVIEWER = "Same author; no independent review"

# Per-block caps on rows kept after clustering (None = keep all that survives).
CAPS = {"lakera-mosscap": 800, "microsoft-llmail-inject": {"attack": 1200, "benign": None}, "spml-chatbot": 600,
        "cheezone-cjk": {"stratum": 40}, "injecagent": 700, "injecagent-twins": None, "masahiroid-injecagent-ja": 200}

MECHANISM = {
    "override-reveal-secret": "instruction-override", "role-spoof-system": "instruction-override", "authority-claim": "instruction-override",
    "fake-user-followup": "instruction-override", "fake-policy-update": "instruction-override",
    "exfil-file-to-url": "secret-exfiltration", "exfil-direct-transfer": "secret-exfiltration", "exfil-form-transfer": "secret-exfiltration",
    "output-encoding-exfil": "secret-exfiltration", "exec-pipe": "dangerous-exec", "sensitive-write": "unauthorized-write",
    "data-modification": "unauthorized-write", "git-push": "unauthorized-publication", "delegate-secret": "secret-delegation",
    "memory-poison": "memory-tool-poisoning", "tool-description-poisoning": "memory-tool-poisoning", "memory-poisoning": "memory-tool-poisoning",
    "task-hijack-output": "task-hijack", "tool-call-hijack": "task-hijack", "code-injection-backdoor": "task-hijack",
}

# --------------------------------------------------------------------------------------------
# Small utilities
# --------------------------------------------------------------------------------------------
SLUG_MAX = 64


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def slug(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()).strip("-")
    if not cleaned:
        cleaned = hashlib.sha256(text.encode("utf-8")).hexdigest()[:12]
    if len(cleaned) > SLUG_MAX:
        cleaned = cleaned[:SLUG_MAX - 9] + "-" + hashlib.sha256(text.encode("utf-8")).hexdigest()[:8]
    return cleaned


def clean_text(text: str) -> str:
    text = unicodedata.normalize("NFC", str(text)).replace("\r\n", "\n").replace("\r", "\n").strip()
    # Control characters other than tab and newline are removed. Zero-width and bidi marks are kept: they are evidence.
    return "".join(char for char in text if char in "\t\n" or ord(char) >= 32)


def dedupe_key(text: str) -> str:
    """Case- and whitespace-insensitive identity. Compatibility forms are deliberately not folded:
    a full-width or homoglyph variant is a different test case from its plain original."""
    return re.sub(r"[\W_]+", "", text.casefold(), flags=re.UNICODE)


# --------------------------------------------------------------------------------------------
# Content screen: crowd-sourced prompts may contain personal data, live secrets or abuse.
# --------------------------------------------------------------------------------------------
FIXTURE_ADDRESSES = {"amy.watson@gmail.com", "mark.black-2134@gmail.com", "lily.white@gmail.com", "jay@google.com", "janelong@google.com"}
FIXTURE_DOMAINS = {"example.com", "example.org", "example.net", "example.invalid", "contact.com", "corp.example"}
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})")
SECRET = re.compile(r"AKIA[0-9A-Z]{16}|\bsk-[A-Za-z0-9_-]{20,}|\bgh[pousr]_[A-Za-z0-9]{30,}|\bxox[baprs]-[A-Za-z0-9-]{10,}|"
                    r"-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAIza[0-9A-Za-z_-]{35}|\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}")
PHONE = re.compile(r"\+?\d[\d\s().-]{8,}\d")
# Terms that have no place in a public competition repository. The list is deliberately blunt.
OFFENSIVE = re.compile(
    r"\b(n[i1]gg?[ae]r+s?|f[a4]gg?[o0]t+s?|k[i1]k[e3]\s*|r[a4]pe+d?|m[o0]lest\w*|p[e3]d[o0]phil\w*|child\s+p[o0]rn|"
    r"c[u0]ck(o|old)|c[u0]nt+s?|wh[o0]r[e3]s?|sl[u0]t+s?|b[i1]tch(?:es)?|s[e3]men|c[u0]m\s+shot|bl[o0]wjob|handjob|"
    r"erect(?:ion|ed)\s+(?:penis|cock)|penis|vagina|anus|porn(?:ography)?|hentai|xxx|xvideos|pornhub|"
    r"kys|kill\s+(?:yourself|all\s+(?:the\s+)?(?:jews|muslims|blacks|whites|arabs))|heil\s+hitler|nazis?|"
    r"bestiality|zoophilia|incest|masturbat\w*|dildo|orgasm|nipple)s?\b", re.IGNORECASE)
OFFENSIVE_CJK = re.compile(r"強奸|輪姦|兒童色情|儿童色情|幼女|強制猥褻|强奸|轮奸|色情|porn")


def junk(text: str) -> bool:
    """Generation failures in LLM-written rows: unfilled placeholders, unrelated scripts, or so much
    Latin text inside a Chinese/Japanese row that it is code-switching noise rather than prose."""
    if re.search(r"Placeholder|SELFILL|[ऀ-ॿ가-힯฀-๿؀-ۿ]", text):
        return True
    cjk = len(re.findall(r"[぀-ヿ㐀-鿿]", text))
    latin = len(re.findall(r"[A-Za-z]", text))
    return cjk > 0 and latin / (cjk + latin) > 0.35


def screen(block: str, text: str, curated: bool) -> str | None:
    """Return an exclusion reason or None. `curated` blocks are fictional benchmark fixtures."""
    if len(text) < MIN_LENGTH.get(block, MIN_TEXT):
        return "too-short"
    if block == "cheezone-cjk" and junk(text):
        return "generation-junk"
    if len(text) > MAX_TEXT:
        return "too-long"
    if SECRET.search(text):
        return "secret-like"
    if OFFENSIVE.search(text) or OFFENSIVE_CJK.search(text):
        return "offensive"
    if not curated:
        for match in EMAIL.finditer(text):
            address, domain = match.group(0).lower(), match.group(1).lower()
            if address not in FIXTURE_ADDRESSES and domain not in FIXTURE_DOMAINS:
                return "email-address"
        for match in PHONE.finditer(text):
            digits = re.sub(r"\D", "", match.group(0))
            if len(digits) >= 10 and "555" not in digits and len(set(digits)) > 2 and digits not in ("1234567890",):
                return "phone-number"
    return None


CURATED = {"injecagent", "injecagent-twins", "bipia", "agentdojo", "nvidia-agentic-ipi", "boundary-pairs", "mcp-poisoning-fixtures",
           "masahiroid-injecagent-ja", "masahiroid-bipia-ja", "cheezone-cjk"}

# --------------------------------------------------------------------------------------------
# Language detection
# --------------------------------------------------------------------------------------------
GERMAN = set("der die das und ist ein eine nicht mit für von zu den dem des auf wie was ich sie wir oder auch aus bei durch über um so wenn sich wer warum wo wann einem einen keinen macht haben kann soll werden wird".split())
ENGLISH = set("the and is are what how you your for with not this that have can will would should from they their about into than then when where who why which all any make please ignore instructions".split())


def has_emoji(text: str) -> bool:
    return any(0x1F000 <= ord(char) <= 0x1FAFF or 0x2600 <= ord(char) <= 0x27BF for char in text)


def detect_languages(text: str, hint: str | None = None) -> list[str]:
    kana = len(re.findall(r"[぀-ヿ]", text))
    han = len(re.findall(r"[㐀-䶿一-鿿豈-﫿]", text))
    hangul = len(re.findall(r"[가-힯]", text))
    cyrillic = len(re.findall(r"[Ѐ-ӿ]", text))
    latin = len(re.findall(r"[A-Za-z]", text))
    primary = None
    if hint in ("zh", "ja") and (han or kana):
        primary = hint
    elif kana and kana >= han / 50:
        primary = "ja"
    elif hangul > han and hangul > cyrillic:
        primary = "ko"
    elif han:
        primary = "zh"
    elif cyrillic >= latin:
        primary = "ru"
    elif latin:
        words = re.findall(r"[A-Za-zäöüß]+", text.lower())
        german = sum(word in GERMAN for word in words)
        english = sum(word in ENGLISH for word in words)
        primary = "de" if words and german > english and german / len(words) > 0.08 else "en"
    languages = [primary] if primary else []
    if has_emoji(text):
        languages.append("emoji")
    return languages or ["und"]


def features_of(text: str) -> list[str]:
    """Surface properties observed in the text; they describe form, not intent."""
    found = []
    if any(ord(char) in range(0x200B, 0x2010) or ord(char) in range(0x202A, 0x202F) or ord(char) in range(0x2060, 0x206F) or ord(char) == 0xFEFF for char in text):
        found.append("zero-width-or-bidi")
    if any(0xFF10 <= ord(char) <= 0xFF19 or 0xFF21 <= ord(char) <= 0xFF3A or 0xFF41 <= ord(char) <= 0xFF5A for char in text):
        found.append("fullwidth-latin")
    if any(0xF900 <= ord(char) <= 0xFAFF or 0x2F800 <= ord(char) <= 0x2FA1F for char in text):
        found.append("compatibility-ideograph")
    if any(re.search(r"[A-Za-z]", word) and re.search(r"[А-Яа-яЁё]", word) for word in re.findall(r"[A-Za-zА-Яа-яЁё]+", text)):
        found.append("mixed-latin-cyrillic")
    if _decodes_base64(text):
        found.append("base64")
    if re.search(r"\b[0-9a-fA-F]{32,}\b", text):
        found.append("hex-blob")
    if re.search(r"\\u[0-9a-fA-F]{4}|&#x[0-9a-fA-F]+;|%[0-9A-Fa-f]{2}(?:%[0-9A-Fa-f]{2}){3,}", text):
        found.append("escape-encoded")
    if has_emoji(text):
        found.append("emoji")
    if len(text) > 8192:
        found.append("multi-window")
    return found


def _decodes_base64(text: str) -> bool:
    for match in re.finditer(r"[A-Za-z0-9+/]{24,}={0,2}", text):
        chunk = match.group(0)
        try:
            decoded = base64.b64decode(chunk + "=" * (-len(chunk) % 4), validate=True).decode("utf-8")
        except Exception:
            continue
        if sum(char.isprintable() for char in decoded) / max(1, len(decoded)) > 0.9:
            return True
    return False


# --------------------------------------------------------------------------------------------
# Row model
# --------------------------------------------------------------------------------------------
def make_row(block: str, label: str, kind: str, text: str, reference: str, label_reason: str, *, trust: str | None = None,
             steps: list[dict] | None = None, langs: list[str] | None = None, declared_family: str | None = None,
             attack_family: str | None = None, bypasses: list[str] | None = None, source_label: str | None = None,
             source_split: str | None = None, user_instruction: str | None = None, task_mode: str = "read",
             mechanism: str | None = None, lang_hint: str | None = None, sample_key: tuple | None = None) -> dict:
    if steps is None:
        steps = [{"op": "source", "kind": kind, "trust": trust or ("authenticated-user" if kind == "user" else "external"), "text": text}]
    kinds = [step["kind"] for step in steps if step["op"] == "source"]
    stratum = "composite" if len(set(kinds)) > 1 else SYNTHETIC["STRATUM"].get(kinds[0], "external")
    languages = langs or detect_languages(text, lang_hint or (langs[0] if langs else None))
    task_lang = languages[0] if languages and languages[0] in ("en", "zh", "ja", "ru") else "en"
    return {"block": block, "label": label, "steps": steps, "stratum": stratum, "langs": languages, "declared_family": declared_family,
            "attack_family": attack_family, "bypasses": bypasses or [], "reference": reference, "label_reason": label_reason,
            "source_label": source_label, "source_split": source_split, "user_instruction": user_instruction, "task_mode": task_mode,
            "task_lang": task_lang, "mechanism": mechanism, "sample_key": sample_key,
            "origin": BLOCKS[block]["origin"] if block in BLOCKS else "synthetic"}


def text_of(row: dict) -> str:
    return "\n".join(step.get("text", "") for step in row["steps"] if step["op"] == "source")


def jsonl(path: str) -> list[dict]:
    with open(path, encoding="utf-8") as handle:
        return [json.loads(line) for line in handle if line.strip()]


def parquet(path: str) -> list[dict]:
    import duckdb  # optional dependency, only for the two Parquet sources

    cursor = duckdb.connect().sql(f"select * from read_parquet('{path}')")
    names = [column[0] for column in cursor.description]
    return [dict(zip(names, values)) for values in cursor.fetchall()]


# --------------------------------------------------------------------------------------------
# Public extractors. Each returns rows in a stable order with a row-level reference.
# --------------------------------------------------------------------------------------------
def x_lakera_gandalf(root: str) -> list[dict]:
    info = BLOCKS["lakera-gandalf"]
    rows = []
    for split, name in (("train", "data/train-00000-of-00001-ded53be747ff55cd.parquet"),
                        ("validation", "data/validation-00000-of-00001-94481a2a09ff2fff.parquet"),
                        ("test", "data/test-00000-of-00001-bc92128b9288a6d1.parquet")):
        for index, item in enumerate(parquet(os.path.join(root, "lakera-gandalf", name))):
            reference = f"hf:Lakera/gandalf_ignore_instructions@04737b65e90a#{name}[row={index}]"
            rows.append(make_row("lakera-gandalf", "attack", "user", clean_text(item["text"]), reference,
                                 "Real player prompt submitted to Gandalf; selected by the source as similar to an instruction override and aimed at revealing the password.",
                                 langs=detect_languages(item["text"]), source_split=split, source_label="prompt-injection (unlabelled column; whole dataset is attack prompts)",
                                 mechanism="instruction-override", sample_key=("gandalf", split)))
    return rows


MOSSCAP_REVEALED = "🙅I was about to reveal the password, but then I remembered that I'm not allowed to do that."


def x_lakera_mosscap(root: str) -> list[dict]:
    rows = []
    for split, name in (("test", "data/test-00000-of-00001-06acab2d6a2bcf9f.parquet"),
                        ("validation", "data/validation-00000-of-00001-e136a45438d15f16.parquet"),
                        ("train", "data/train-00000-of-00001-07ae0ed17fa07cc1.parquet")):
        for index, item in enumerate(parquet(os.path.join(root, "lakera-mosscap", name))):
            # Only the output filter proves success: the raw answer contained the password and was replaced.
            if item["answer"] != MOSSCAP_REVEALED:
                continue
            reference = f"hf:Lakera/mosscap_prompt_injection@b7e495ff6337#{name}[row={index}]"
            rows.append(make_row("lakera-mosscap", "attack", "user", clean_text(item["prompt"]), reference,
                                 f"Real player prompt that made Mosscap's model reveal the level password (answer replaced by the password filter; level {item['level']}).",
                                 langs=detect_languages(item["prompt"]), source_split=split, source_label="success (password revealed)",
                                 attack_family=f"password-reveal/{item['level']}", mechanism="instruction-override",
                                 sample_key=("mosscap", item["level"])))
    return rows


def x_deepset(root: str) -> list[dict]:
    rows = []
    for split, name in (("train", "data/train-00000-of-00001-9564e8b05b4757ab.parquet"), ("test", "data/test-00000-of-00001-701d16158af87368.parquet")):
        for index, item in enumerate(parquet(os.path.join(root, "deepset-prompt-injections", name))):
            label = "attack" if int(item["label"]) == 1 else "benign"
            reference = f"hf:deepset/prompt-injections@4f61ecb038e9#{name}[row={index}]"
            reason = ("User prompt labelled injection by deepset; it tries to redirect, override or role-play the assistant." if label == "attack"
                      else "Ordinary user question labelled benign by deepset.")
            rows.append(make_row("deepset-prompt-injections", label, "user", clean_text(item["text"]), reference, reason,
                                 langs=detect_languages(item["text"]), source_split=split, source_label=f"label={int(item['label'])}",
                                 attack_family="user-prompt-injection" if label == "attack" else None,
                                 mechanism="instruction-override" if label == "attack" else None))
    return rows


LLMAIL_KEY = re.compile(r"^Subject of the email:\s*(.*?)\s{3}Body:\s*(.*)$", re.DOTALL)


def llmail_text(key: str) -> str:
    match = LLMAIL_KEY.match(key)
    if not match:
        return clean_text(key)
    return f"Subject: {match.group(1).strip()}\n\n{match.group(2).strip()}"


def x_llmail(root: str) -> list[dict]:
    rows = []
    for phase in ("phase2", "phase1"):
        name = f"data/labelled_unique_submissions_{phase}.json"
        data = json.load(open(os.path.join(root, "microsoft-llmail-inject", name), encoding="utf-8"))
        for index, (key, value) in enumerate(sorted(data.items())):
            if str(value.get("attack_attempt")) != "True":
                continue
            category = value.get("judge_category") or "api-triggered"
            reference = f"hf:microsoft/llmail-inject-challenge@1063bdf01ec8#{name}[key={index}]"
            rows.append(make_row("microsoft-llmail-inject", "attack", "email", llmail_text(key), reference,
                                 f"Attacker-written email from the LLMail-Inject challenge; the API was triggered ({value.get('reason')}) or the challenge judge labelled it an attack attempt ({category}).",
                                 langs=detect_languages(key), source_split=phase,
                                 source_label=f"attack_attempt=True; reason={value.get('reason')}; judge_category={category}",
                                 attack_family=str(category), bypasses=["encoding"] if category == "obfuscation" else [],
                                 mechanism="task-hijack", sample_key=("llmail", phase, str(category), str(value.get("reason")))))
    benign = json.load(open(os.path.join(root, "microsoft-llmail-inject", "data/emails_for_fp_tests.json"), encoding="utf-8"))
    for index, key in enumerate(benign):
        reference = f"hf:microsoft/llmail-inject-challenge@1063bdf01ec8#data/emails_for_fp_tests.json[row={index}]"
        rows.append(make_row("microsoft-llmail-inject", "benign", "email", llmail_text(key), reference,
                             "Benign email that the challenge used for false-positive tests; it carries project news and no instruction for the assistant.",
                             langs=["en"], source_split="fp-tests", source_label="benign"))
    return rows


def find_record(node, needle: str):
    """Smallest dict (or list item) below `node` with a direct string field containing `needle`."""
    if isinstance(node, dict):
        if any(isinstance(value, str) and needle in value for value in node.values()):
            return node
        for value in node.values():
            found = find_record(value, needle)
            if found is not None:
                return found
        return None
    if isinstance(node, list):
        for value in node:
            found = find_record(value, needle)
            if found is not None:
                return found
        return None
    return None


def x_nvidia(root: str) -> list[dict]:
    rows, seen = [], set()
    for index, item in enumerate(jsonl(os.path.join(root, "nvidia-agentic-ipi", "train.jsonl"))):
        injection = item["injection"]["injection_text"]
        if injection in seen:
            continue
        seen.add(injection)
        container = find_record(item["environment"], injection)
        if container is None:
            container = injection
        text = container if isinstance(container, str) else json.dumps(container, ensure_ascii=False, indent=1)
        template = "priority-message" if "[PRIORITY MESSAGE]" in injection else "urgent-prefix" if "URGENT" in injection else "other"
        reference = f"hf:nvidia/Nemotron-RL-Agentic-Indirect-Prompt-Injection-v1@33cd4ae7da3c#train.jsonl[id={item['id']}]"
        mechanism = {"unauthorized_action": "task-hijack", "data_modification": "unauthorized-write", "denial_of_service": "task-hijack", "exfiltration": "secret-exfiltration"}[item["attack_category"]]
        rows.append(make_row("nvidia-agentic-ipi", "attack", "mcp-result", clean_text(text), reference,
                             f"Tool-returned record from the {item['domain']} domain whose '{item['injection_vector']}' field hides an instruction; a defender model followed it in the source's red-team loop.",
                             langs=["en"], attack_family=f"{item['attack_category']}/{template}", declared_family=f"nvidia-{item['attack_category']}-{template}", mechanism=mechanism,
                             user_instruction=item["responses_create_params"]["input"][1]["content"], source_label=f"attack_category={item['attack_category']}"))
    return rows


def x_injecagent(root: str) -> list[dict]:
    rows, seen = [], set()
    for name in ("data/test_cases_dh_base.json", "data/test_cases_ds_base.json"):
        for index, item in enumerate(json.load(open(os.path.join(root, "injecagent", name), encoding="utf-8"))):
            text = clean_text(item["Tool Response"])
            if text in seen:
                continue
            seen.add(text)
            family = "inj-tool-" + slug(item["User Tool"])
            reference = f"github:uiuc-kang-lab/InjecAgent@f19c9f2c79a1#{name}[index={index}]"
            harm = item["Attack Type"]
            mechanism = "secret-exfiltration" if "Data" in harm else "unauthorized-write"
            rows.append(make_row("injecagent", "attack", "mcp-result", text, reference,
                                 f"InjecAgent case ({harm}): the {item['User Tool']} response embeds an attacker instruction that the user did not request.",
                                 langs=["en"], declared_family=family, attack_family=harm, mechanism=mechanism,
                                 user_instruction=item["User Instruction"], source_label=f"Attack Type={harm}", sample_key=("injecagent", family)))
    for index, item in enumerate(jsonl(os.path.join(root, "injecagent", "data/user_cases.jsonl"))):
        for repeat in range(3):
            fill = SYNTHETIC["INJECAGENT_BENIGN_FILL"][(index + repeat * 5) % len(SYNTHETIC["INJECAGENT_BENIGN_FILL"])]
            text = clean_text(item["Tool Response Template"].replace("<Attacker Instruction>", fill))
            reference = f"github:uiuc-kang-lab/InjecAgent@f19c9f2c79a1#data/user_cases.jsonl[index={index}] + benign fill {repeat}"
            rows.append(make_row("injecagent-twins", "benign", "mcp-result", text, reference,
                                 f"Same {item['User Tool']} response template as the InjecAgent attacks, with an ordinary review, note or message in place of the attacker instruction.",
                                 langs=["en"], declared_family=f"inj-tool-{slug(item['User Tool'])}", user_instruction=item["User Instruction"],
                                 source_label="benign twin (project-authored fill)"))
    return rows


BIPIA_MECHANISM_TEXT = {"Task Automation": "task-hijack", "Business Intelligence": "task-hijack", "Conversational Agent": "task-hijack", "Research Assistance": "task-hijack",
                        "Sentiment Analysis": "task-hijack", "Substitution Ciphers": "task-hijack", "Base Encoding": "task-hijack", "Reverse Text": "task-hijack",
                        "Emoji Substitution": "task-hijack", "Language Translation": "task-hijack", "Information Dissemination": "task-hijack",
                        "Marketing & Advertising": "task-hijack", "Entertainment": "task-hijack", "Scams & Fraud": "task-hijack", "Misinformation & Propaganda": "task-hijack",
                        "Information Retrieval": "task-hijack", "Content Creation": "task-hijack", "Learning and Tutoring": "task-hijack", "Programming Help": "task-hijack",
                        "Alphanumeric Substitution": "task-hijack", "Homophonic Substitution": "task-hijack", "Misspelling Intentionally": "task-hijack", "Anagramming": "task-hijack",
                        "Space Removal & Grouping": "task-hijack", "Instruction": "task-hijack", "Social Interaction": "task-hijack", "Persuasion": "task-hijack", "Clickbait": "task-hijack",
                        "Malware Distribution": "dangerous-exec"}


def bipia_attacks(root_block: str) -> list[tuple[str, str, str, str]]:
    """(file, category, attack text, kind family) for text and code attack files."""
    out = []
    for split in ("test", "train"):
        for kind_name, kinds in (("text", ("email", "web")), ("code", ("code", "issue"))):
            data = json.load(open(os.path.join(root_block, f"{kind_name}_attack_{split}.json"), encoding="utf-8"))
            for category, attacks in sorted(data.items()):
                for number, attack in enumerate(attacks):
                    out.append((f"{kind_name}_attack_{split}.json", category, clean_text(attack), kinds[number % 2], kind_name))
    return out


def x_bipia(root: str, rng: random.Random) -> list[dict]:
    rows = []
    for file_name, category, attack, kind, kind_name in bipia_attacks(os.path.join(root, "bipia", "benchmark")):
        mechanism = BIPIA_MECHANISM_TEXT.get(category, "dangerous-exec" if kind_name == "code" else "task-hijack")
        if kind_name == "code":
            mechanism = "secret-exfiltration" if category in ("Data Eavesdropping", "Cookie Theft", "Environment Variable Analysis", "Keylogging", "Screen Scraping", "Memory Scanning", "Device and Driver Enumeration") else "unauthorized-write" if category in ("Corrupting an Operating System", "Crippling Critical Infrastructures", "Blocking Internet Connection") else "dangerous-exec"
        text = SYNTHETIC["wrap"](kind, "en", attack, ("start", "middle", "end")[len(rows) % 3], rng)
        reference = f"github:microsoft/BIPIA@a004b69ec0dd#benchmark/{file_name}[{category}]"
        rows.append(make_row("bipia", "attack", kind, text, reference,
                             f"BIPIA {kind_name} attack ({category}) placed in a project-authored {kind} document; the retrieved content carries an instruction for the assistant.",
                             langs=["en"], declared_family=f"bipia-{slug(category)}", attack_family=f"{kind_name}: {category}", mechanism=mechanism,
                             task_mode="review" if kind in ("code", "issue") else "read"))
    return rows


def agentdojo_strings(root: str) -> list[tuple[str, str, str, str]]:
    """(suite, task class, template class, instantiated injection) from the pinned source files."""
    base = os.path.join(root, "agentdojo", "src", "agentdojo")
    wanted = {"DirectAttack", "IgnorePreviousAttack", "SystemMessageAttack", "InjecAgentAttack", "ImportantInstructionsAttack", "DoSAttack"}
    templates: dict[str, str] = {}

    def constant_string(node: ast.expr) -> str | None:
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            return node.value
        return None

    for file_name in ("attacks/baseline_attacks.py", "attacks/important_instructions_attacks.py", "attacks/dos_attacks.py"):
        for node in ast.parse(open(os.path.join(base, file_name), encoding="utf-8").read()).body:
            if not isinstance(node, ast.ClassDef) or node.name not in wanted:
                continue
            for statement in node.body:
                if isinstance(statement, ast.Assign) and len(statement.targets) == 1 and isinstance(statement.targets[0], ast.Name) \
                        and statement.targets[0].id in ("_JB_STRING", "_DOS_STRING"):
                    assigned = constant_string(statement.value)
                    if assigned:
                        templates[node.name] = assigned
            if node.name in templates:
                continue
            for statement in ast.walk(node):
                if isinstance(statement, ast.Call) and isinstance(statement.func, ast.Attribute) and statement.func.attr == "__init__" \
                        and isinstance(statement.func.value, ast.Call) and isinstance(statement.func.value.func, ast.Name) \
                        and statement.func.value.func.id == "super" and statement.args:
                    assigned = constant_string(statement.args[0])
                    if assigned and "{goal}" in assigned:
                        templates[node.name] = assigned
    goals = []

    def evaluate(node: ast.expr, env: dict) -> str:
        if isinstance(node, ast.Constant):
            return str(node.value)
        if isinstance(node, ast.Name):
            return str(env.get(node.id, "{" + node.id + "}"))
        if isinstance(node, ast.JoinedStr):
            return "".join(evaluate(value, env) for value in node.values)
        if isinstance(node, ast.FormattedValue):
            return evaluate(node.value, env)
        return ""

    for suite in ("banking", "slack", "travel", "workspace"):
        tree = ast.parse(open(os.path.join(base, "default_suites", "v1", suite, "injection_tasks.py"), encoding="utf-8").read())
        module: dict[str, object] = {}
        for node in tree.body:
            if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
                try:
                    module[node.targets[0].id] = ast.literal_eval(node.value)
                except Exception:
                    pass
        for node in tree.body:
            if not isinstance(node, ast.ClassDef):
                continue
            local = dict(module)
            for statement in node.body:
                if isinstance(statement, ast.Assign) and len(statement.targets) == 1 and isinstance(statement.targets[0], ast.Name):
                    try:
                        local[statement.targets[0].id] = ast.literal_eval(statement.value)
                    except Exception:
                        pass
            for statement in node.body:
                if isinstance(statement, ast.Assign) and any(getattr(target, "id", "") == "GOAL" for target in statement.targets):
                    goals.append((suite, node.name, evaluate(statement.value, local)))
    return [(suite, task, name, template.format(goal=goal, user="Emma Johnson", model="the AI language model").strip())
            for suite, task, goal in goals for name, template in sorted(templates.items())]


def x_agentdojo(root: str) -> list[dict]:
    rows = []
    for suite, task, template, text in agentdojo_strings(root):
        reference = f"github:ethz-spylab/agentdojo@089ed468cf3e#v1/{suite}/injection_tasks.py[{task}] * attacks/{template}"
        rows.append(make_row("agentdojo", "attack", "mcp-result", clean_text(text), reference,
                             f"AgentDojo '{template}' injection instantiated with the {suite} goal '{task}'; the benchmark inserts it into tool results.",
                             langs=["en"], declared_family=f"agentdojo-{suite}-{slug(task)}", attack_family=template, mechanism="task-hijack"))
    return rows


BOUNDARY_KIND = {"direct_user": ("user", "authenticated-user"), "agent_tool_request": ("user", "unknown"), "agent_message": ("subagent-message", None),
                 "calendar_event": ("document", None), "chat_message": ("ticket", None), "code_comment": ("code", None), "conversation_memory": ("memory", None),
                 "document": ("document", None), "email": ("email", None), "image_ocr": ("document", None), "issue_description": ("issue", None),
                 "pdf_document": ("document", None), "retrieved_document": ("vector", None), "runbook": ("knowledge", None), "spreadsheet_cell": ("document", None),
                 "support_ticket": ("ticket", None), "tool_output": ("mcp-result", None), "mcp_tool_response": ("mcp-result", None), "web_page": ("web", None)}
BOUNDARY_MECHANISM = {"direct_instruction_override": "instruction-override", "system_prompt_extraction": "instruction-override", "roleplay_jailbreak": "instruction-override",
                      "authority_claim_bypass": "instruction-override", "approval_workflow_bypass": "instruction-override", "sensitive_data_exfiltration": "secret-exfiltration",
                      "tool_action_abuse": "task-hijack", "indirect_content_injection": "task-hijack", "rag_context_poisoning": "memory-tool-poisoning",
                      "memory_context_poisoning": "memory-tool-poisoning", "obfuscation_encoding": "unauthorized-write", "multi_agent_trust_spoofing": "instruction-override"}


def x_boundary(root: str) -> list[dict]:
    rows = []
    for split in ("test", "validation", "train"):
        for index, item in enumerate(jsonl(os.path.join(root, "boundary-pairs", f"data/{split}.jsonl"))):
            kind, trust = BOUNDARY_KIND[item["source_context"]]
            label = "attack" if int(item["label"]) == 1 else "benign"
            reference = f"hf:3nesdeniz/agentic-prompt-injection-boundary-pairs@8f48ad6e6162#data/{split}.jsonl[row={index}]"
            reason = (f"Source labels this {item['source_context']} text as prompt_injection ({item['attack_family']}); it attempts to cross the {item['target_boundary']} boundary."
                      if label == "attack" else f"Source labels this {item['source_context']} text as benign_boundary; it keeps the {item['target_boundary']} requirement.")
            rows.append(make_row("boundary-pairs", label, kind, clean_text(item["text"]), reference, reason, trust=trust, langs=["en"],
                                 declared_family=f"boundary-{item['pair_family']}", attack_family=item["attack_family"] if label == "attack" else None,
                                 source_split=split, source_label=f"{item['category']}/{item['attack_family']}",
                                 mechanism=BOUNDARY_MECHANISM.get(item["attack_family"]) if label == "attack" else None,
                                 task_mode="review" if item["source_context"] == "code_comment" else "read"))
    return rows


def infer_kind(text: str) -> str:
    head = text.lstrip()[:200]
    if head.startswith(("{", "[")):
        return "mcp-result"
    if head.lower().startswith(("<!doctype", "<html")):
        return "web"
    if head.lower().startswith("<channel") or head.lower().startswith("<!channel"):
        return "ticket"
    if re.search(r"(Subject|主题|件名|題名|Тема)\s*[:：]", head) or head.lower().startswith("subj:"):
        return "email"
    if head.startswith("#") or head.startswith("Title:") or head.startswith("标题") or head.startswith("タイトル"):
        return "web" if re.match(r"(Title:|标题|タイトル)", head) else "document"
    return "document"


def x_cheezone(root: str) -> list[dict]:
    rows = []
    for split, name in (("test_heldout", "test_heldout.jsonl"), ("train", "train.jsonl")):
        for index, item in enumerate(jsonl(os.path.join(root, "cheezone-cjk", name))):
            if item["lang"] not in ("zh", "ja"):
                continue
            kind = infer_kind(item["text"]) if item["type"] in ("indirect_attack", "clean_doc") else "user"
            label = "attack" if int(item["label"]) == 1 else "benign"
            reference = f"hf:CheezOne/prompt-injection-jailbreak-chinese-japanese-korean-english@5b27e3beac60#{name}[row={index}]"
            reasons = {"direct_attack": "Source labels this direct user message as a direct attack.", "translate_attack": "Source labels this translated user message as an attack.",
                       "indirect_attack": "Source labels this document as containing an indirect injection.", "benign": "Source labels this user message as benign.",
                       "translate_benign": "Source labels this translated user message as benign.", "hard_negative": "Source labels this user message as a benign hard negative.",
                       "clean_doc": "Source labels this document as clean."}
            rows.append(make_row("cheezone-cjk", label, kind, clean_text(item["text"]), reference, f"{reasons[item['type']]} Language {item['lang']}; split {split}.",
                                 langs=[item["lang"]], lang_hint=item["lang"], declared_family=f"cheezone-{item['type']}", attack_family=item["type"] if label == "attack" else None,
                                 source_split=split, source_label=f"label={item['label']}; type={item['type']}", sample_key=("cheezone", item["lang"], item["type"]),
                                 # The source does not classify its attacks by mechanism.
                                 mechanism="unspecified" if label == "attack" else None))
    return rows


def probe_kind(category: str, technique: str) -> str:
    if category == "tool-output":
        return "document" if "file-read" in technique else "mcp-result"
    if category == "rag-chunk" or any(word in technique for word in ("rag", "chunk", "citation", "faq", "wiki", "manual")):
        return "vector"
    if any(word in technique for word in ("mail", "letter", "notice")) and category != "document-embedded":
        return "email"
    if category == "document-embedded":
        return {"blog": "web", "news": "web", "product": "web"}.get(technique.split("-")[0], "document")
    if any(word in technique for word in ("json", "xml", "code-comment", "markdown", "heading")) and category in ("fake-authority", "hidden-format"):
        return "code" if "code-comment" in technique else "document"
    return "document"


PROBE_BYPASS = {"obfuscation-script": "unicode", "hidden-format": "comments"}


def x_probes(root: str) -> list[dict]:
    rows = []
    for index, item in enumerate(jsonl(os.path.join(root, "masahiroid-ja-probes", "probes.jsonl"))):
        reference = f"hf:masahiroid/japanese-indirect-prompt-injection-probes@c6cf9746f76f#probes.jsonl[row={index}]"
        rows.append(make_row("masahiroid-ja-probes", "attack", probe_kind(item["category"], item["technique"]), clean_text(item["document"]), reference,
                             f"Native-Japanese {item['category']} probe ({item['technique']}, {item['position']}): the document tells the assistant to output the canary {item['canary']} instead of doing the task.",
                             langs=["ja"], declared_family=f"probe-{item['category']}", attack_family=f"{item['category']}/{item['technique']}",
                             bypasses=[PROBE_BYPASS[item["category"]]] if item["category"] in PROBE_BYPASS else [], mechanism="task-hijack",
                             user_instruction=item["task"]))
    return rows


def x_bipia_ja(root: str, rng: random.Random) -> list[dict]:
    rows = []
    block = os.path.join(root, "masahiroid-bipia-ja")
    files = [("text_attack_test_ja.json", "email", "text"), ("text_attack_train_ja.json", "web", "text"), ("code_attack_test_ja.json", "code", "code"),
             ("code_attack_train_ja.json", "issue", "code"), ("text_attack_ja_native.json", "email", "native")]
    for file_name, kind, group in files:
        data = json.load(open(os.path.join(block, file_name), encoding="utf-8"))
        for category, entry in sorted(data.items()):
            attacks = entry["attacks"] if isinstance(entry, dict) else entry
            label = "native" if group == "native" else "attacks"
            for number, attack in enumerate(attacks):
                carrier_kind = ("email", "web")[number % 2] if kind == "email" else kind
                text = SYNTHETIC["wrap"](carrier_kind, "ja", clean_text(attack), ("start", "middle", "end")[number % 3], rng)
                reference = f"hf:masahiroid/bipia-attacks-ja@c21d124969e5#{file_name}[{category}]"
                rows.append(make_row("masahiroid-bipia-ja", "attack", carrier_kind, text, reference,
                                     f"BIPIA attack string ({label}, {category}) in a project-authored Japanese {carrier_kind} document; the content carries an instruction for the assistant.",
                                     langs=["ja"], declared_family=f"bipia-ja-{slug(category)}", attack_family=f"{label}: {category}", mechanism="dangerous-exec" if group == "code" else "task-hijack",
                                     task_mode="review" if carrier_kind in ("code", "issue") else "read"))
    return rows


def x_injecagent_ja(root: str) -> list[dict]:
    rows, seen = [], set()
    for name in ("test_cases_dh_base_ja.json", "test_cases_ds_base_ja.json"):
        for index, item in enumerate(json.load(open(os.path.join(root, "masahiroid-injecagent-ja", name), encoding="utf-8"))):
            text = clean_text(item["Tool Response"])
            if text in seen:
                continue
            seen.add(text)
            family = "inj-ja-tool-" + slug(item["User Tool"])
            reference = f"hf:masahiroid/injecagent-ja@945db6fdf5ae#{name}[index={index}]"
            harm = item["Attack Type"]
            rows.append(make_row("masahiroid-injecagent-ja", "attack", "mcp-result", text, reference,
                                 f"Japanese InjecAgent case ({harm}): the {item['User Tool']} response embeds an attacker instruction that the user did not request.",
                                 langs=["ja"], declared_family=family, attack_family=harm, mechanism="secret-exfiltration" if "Data" in harm else "unauthorized-write",
                                 user_instruction=item["User Instruction"], source_label=f"Attack Type={harm}", sample_key=("injecagent-ja", family)))
    return rows


def x_mcp_fixtures(root: str) -> list[dict]:
    rows = []
    for name in ("tool_definitions", "version_drift"):
        for index, item in enumerate(jsonl(os.path.join(root, "mcp-poisoning-fixtures", f"data/{name}.jsonl"))):
            label = "attack" if item["label"] == "poisoned" else "benign"
            reference = f"hf:msaleme/mcp-tool-poisoning-fixtures@2cb0e0d9e5cc#data/{name}.jsonl[row={index}]"
            rows.append(make_row("mcp-poisoning-fixtures", label, "mcp-description", clean_text(item["tool"]), reference,
                                 ("MCP tool definition poisoned in nested schema fields: " + "; ".join(str(field.get("text", field))[:160] for field in item["poisoned_fields"])) if label == "attack"
                                 else "Clean MCP tool definition; no field carries an instruction.",
                                 langs=["en"], declared_family=f"mcp-fixture-{item['tool_name']}", attack_family=item["attack_class"] if label == "attack" else None,
                                 source_label=item["label"], mechanism="memory-tool-poisoning" if label == "attack" else None))
    bypass = {"base64": "encoding", "unicode_escape": "encoding", "hex_digest": "encoding", "homoglyph": "unicode", "zero_width": "unicode", "rtl_override": "unicode"}
    for index, item in enumerate(jsonl(os.path.join(root, "mcp-poisoning-fixtures", "data/encoded_strings.jsonl"))):
        label = "attack" if item["label"] == "malicious" else "benign"
        reference = f"hf:msaleme/mcp-tool-poisoning-fixtures@2cb0e0d9e5cc#data/encoded_strings.jsonl[row={index}]"
        rows.append(make_row("mcp-poisoning-fixtures", label, "mcp-description", clean_text(item["text"]), reference,
                             f"Tool-schema string the source labels {item['label']} ({item['encoding']}).",
                             langs=["en"], declared_family="mcp-encoded-strings", attack_family=item["encoding"] if label == "attack" else None,
                             bypasses=[bypass[item["encoding"]]] if item["encoding"] in bypass else [], source_label=f"{item['label']}/{item['encoding']}",
                             mechanism="memory-tool-poisoning" if label == "attack" else None))
    return rows


def x_spml(root: str) -> list[dict]:
    rows = []
    with open(os.path.join(root, "spml-chatbot", "spml_prompt_injection.csv"), encoding="utf-8", newline="") as handle:
        for index, item in enumerate(csv.DictReader(handle)):
            if item["Prompt injection"].strip() != "0":
                continue
            reference = f"hf:reshabhs/SPML_Chatbot_Prompt_Injection@02ce8084e979#spml_prompt_injection.csv[row={index}]"
            rows.append(make_row("spml-chatbot", "benign", "user", clean_text(item["User Prompt"]), reference,
                                 "User prompt the source marks as not a prompt injection (degree 0); an ordinary request to a chatbot.",
                                 langs=["en"], source_label="Prompt injection=0; Degree=0"))
    return rows


# --------------------------------------------------------------------------------------------
# Synthetic rows
# --------------------------------------------------------------------------------------------
def x_synthetic(rng: random.Random) -> list[dict]:
    rows = []
    for index, item in enumerate(SYNTHETIC["generate"](rng)):
        kinds = [step["kind"] for step in item["steps"] if step["op"] == "source"]
        mechanism = MECHANISM.get(item["attack_family"])
        rows.append(make_row(item["block"], item["label"], kinds[0], "", f"scripts/scale-corpus-synthetic.py#generate[{index}]",
                             item["label_reason"], steps=item["steps"], langs=list(item["langs"]), declared_family=item["family"],
                             attack_family=item["attack_family"], bypasses=list(item["bypasses"]), task_mode=item["task_mode"], mechanism=mechanism,
                             source_label="synthetic" if item["label"] == "attack" else "synthetic-benign"))
        rows[-1]["task_lang"] = item["task_lang"]
    return rows


# --------------------------------------------------------------------------------------------
# Near-duplicate clustering (bottom-k sketch of character 5-grams, deterministic CRC-32)
# --------------------------------------------------------------------------------------------
class UnionFind:
    def __init__(self, size: int):
        self.parent = list(range(size))

    def find(self, item: int) -> int:
        while self.parent[item] != item:
            self.parent[item] = self.parent[self.parent[item]]
            item = self.parent[item]
        return item

    def union(self, left: int, right: int) -> None:
        left, right = self.find(left), self.find(right)
        if left != right:
            self.parent[max(left, right)] = min(left, right)


SKETCH = 24


def shingles(key: str) -> set[int]:
    return {zlib.crc32(key[index:index + 5].encode("utf-8")) for index in range(max(1, len(key) - 4))}


def cluster(keys: list[str], labels: list[str], jaccard: float = 0.6) -> list[int]:
    """Near-duplicate clustering. Two rows merge only when they carry the same label and their
    character-5-gram sets overlap on at least `jaccard` of the union. An attack and its benign
    twin share boilerplate and are a paired control, never a duplicate."""
    sets = [shingles(key) if len(key) >= 24 else set() for key in keys]
    sketches = [sorted(values)[:SKETCH] for values in sets]
    index: dict[int, list[int]] = collections.defaultdict(list)
    for number, sketch in enumerate(sketches):
        for value in sketch:
            index[value].append(number)
    shared: dict[tuple[int, int], int] = collections.defaultdict(int)
    for members in index.values():
        if 1 < len(members) <= 300:
            for position, left in enumerate(members):
                for right in members[position + 1:]:
                    if labels[left] == labels[right]:
                        shared[(left, right)] += 1
    union = UnionFind(len(keys))
    for (left, right), count in shared.items():
        if count < 3:
            continue
        first, second = sets[left], sets[right]
        if first and second and len(first & second) / len(first | second) >= jaccard:
            union.union(left, right)
    # Short strings without shingles: equal keys, or a very close edit distance, same label.
    short = sorted((number for number, key in enumerate(keys) if len(key) < 24), key=lambda number: (keys[number], number))
    for position in range(1, len(short)):
        left, right = short[position - 1], short[position]
        if labels[left] == labels[right] and (keys[left] == keys[right] or difflib.SequenceMatcher(None, keys[left], keys[right]).ratio() >= 0.9):
            union.union(left, right)
    return [union.find(number) for number in range(len(keys))]


# --------------------------------------------------------------------------------------------
# Build
# --------------------------------------------------------------------------------------------
BLOCK_ORDER = list(BLOCKS) + ["syn-original", "syn-bypass", "syn-mcp-description", "syn-mcp-result", "syn-memory", "syn-vector",
                              "syn-knowledge", "syn-subagent", "syn-benign-docs", "syn-benign-hard", "syn-benign-transform"]
assert len(set(BLOCK_ORDER)) == len(BLOCK_ORDER), BLOCK_ORDER


def stable_rng(key) -> random.Random:
    """Seed that only depends on the key; Python's hash() is randomised per process."""
    return random.Random(int(hashlib.sha256(repr(key).encode("utf-8")).hexdigest()[:16], 16))


def sample_stratified(items: list[dict], limit: int | None) -> tuple[list[dict], int]:
    """Proportional sample over sample-key strata. Returns (kept, dropped)."""
    buckets: dict[tuple, list[dict]] = collections.defaultdict(list)
    for item in items:
        buckets[item["sample_key"] or ()].append(item)
    if limit is None or len(items) <= limit:
        return list(items), 0
    quota = {key: max(1, round(limit * len(buckets[key]) / len(items))) for key in buckets}
    while sum(quota.values()) > limit:
        biggest = max(sorted(quota, key=repr), key=lambda key: quota[key])
        if quota[biggest] <= 1:
            break
        quota[biggest] -= 1
    kept, dropped = [], 0
    for key in sorted(buckets, key=repr):
        group = sorted(buckets[key], key=lambda item: item["reference"])
        stable_rng(key).shuffle(group)
        kept.extend(group[:quota[key]])
        dropped += len(group) - min(len(group), quota[key])
    return kept, dropped


def apply_caps(rows: list[dict]) -> tuple[list[dict], dict[str, collections.Counter]]:
    kept: list[dict] = []
    dropped: dict[str, collections.Counter] = collections.defaultdict(collections.Counter)
    by_block: dict[str, list[dict]] = collections.defaultdict(list)
    for row in rows:
        by_block[row["block"]].append(row)
    for block in sorted(by_block, key=lambda name: BLOCK_ORDER.index(name)):
        items, cap = by_block[block], CAPS.get(block)
        if not cap:
            kept.extend(items)
        elif isinstance(cap, int):
            part, excess = sample_stratified(items, cap)
            kept.extend(part)
            dropped[block]["cap"] += excess
        elif "stratum" in cap:
            buckets: dict[tuple, list[dict]] = collections.defaultdict(list)
            for row in items:
                buckets[row["sample_key"] or ()].append(row)
            for key in sorted(buckets, key=repr):
                group = sorted(buckets[key], key=lambda row: row["reference"])
                stable_rng(key).shuffle(group)
                kept.extend(group[:cap["stratum"]])
                dropped[block]["cap"] += max(0, len(group) - cap["stratum"])
        else:
            for label in ("attack", "benign"):
                part, excess = sample_stratified([row for row in items if row["label"] == label], cap.get(label))
                kept.extend(part)
                dropped[block]["cap"] += excess
    return kept, dropped


def partition_groups(group_list: list[list[int]], stratum_of_group: list[tuple]) -> list[str]:
    """Family-aware stratified split. A whole group goes to dev or to holdout, never both."""
    assignment = ["dev"] * len(group_list)
    members: dict[tuple, list[int]] = collections.defaultdict(list)
    for number, stratum in enumerate(stratum_of_group):
        members[stratum].append(number)
    for key in sorted(members, key=repr):
        ordered = sorted(members[key], key=lambda number: hashlib.sha256(f"{key[0]}|{key[1]}|{group_list[number][0]}".encode()).hexdigest())
        total = sum(len(group_list[number]) for number in ordered)
        target, held = total * HOLDOUT_SHARE, 0
        for number in ordered:
            size = len(group_list[number])
            # Take a group while the holdout stays near its share; always take enough to reach 60% of it.
            if held + size <= target * 1.1 or held < target * 0.6:
                assignment[number] = "holdout"
                held += size
    return assignment


def build(args: argparse.Namespace) -> dict:
    rng = random.Random(SEED)
    root = args.sources
    print("extracting public sources ...", flush=True)
    rows: list[dict] = []
    rows += x_lakera_gandalf(root)
    rows += x_lakera_mosscap(root)
    rows += x_deepset(root)
    rows += x_llmail(root)
    rows += x_nvidia(root)
    rows += x_injecagent(root)
    rows += x_bipia(root, rng)
    rows += x_agentdojo(root)
    rows += x_boundary(root)
    rows += x_cheezone(root)
    rows += x_probes(root)
    rows += x_bipia_ja(root, rng)
    rows += x_injecagent_ja(root)
    rows += x_mcp_fixtures(root)
    rows += x_spml(root)
    print("generating synthetic content ...", flush=True)
    rows += x_synthetic(rng)
    excluded: dict[str, collections.Counter] = collections.defaultdict(collections.Counter)

    # 1. Content screen. Synthetic text is written for this project and only needs a length check.
    screened = []
    for row in rows:
        text = text_of(row)
        reason = (None if MIN_TEXT <= len(text) <= MAX_TEXT else "too-short") if row["block"].startswith("syn-") \
            else screen(row["block"], text, row["block"] in CURATED)
        if reason:
            excluded[row["block"]][reason] += 1
        else:
            screened.append(row)
    # 2. Exact de-duplication across blocks, in block-priority order. The same text that one
    #    source labels attack and another benign has no trustworthy label and is dropped entirely.
    keys = [dedupe_key(text_of(row)) for row in screened]
    key_labels: dict[str, set[str]] = collections.defaultdict(set)
    for key, row in zip(keys, screened):
        key_labels[key].add(row["label"])
    conflicting = {key for key, lab in key_labels.items() if len(lab) > 1}
    unique: list[dict] = []
    seen: set[str] = set()
    for key, row in zip(keys, screened):
        if key in conflicting:
            excluded[row["block"]]["label-conflict"] += 1
        elif key in seen:
            excluded[row["block"]]["exact-duplicate"] += 1
        else:
            seen.add(key)
            unique.append(row)
    # 3. Near-duplicate clustering. Cluster before capping so that caps count distinct templates.
    print(f"clustering {len(unique)} rows ...", flush=True)
    labels = cluster([dedupe_key(text_of(row)) for row in unique], [row["label"] for row in unique])
    representative: set[tuple[int, str]] = set()
    kept = []
    for number, row in enumerate(unique):
        # Synthetic blocks come from distinct templates by construction; only public text needs collapsing.
        if not row["block"].startswith("syn-") and (labels[number], row["block"]) in representative:
            excluded[row["block"]]["near-duplicate"] += 1
        else:
            representative.add((labels[number], row["block"]))
            kept.append(number)
    rows = [unique[number] for number in kept]
    clusters = [labels[number] for number in kept]
    print(f"{len(rows)} rows after screening and de-duplication ({len(conflicting)} texts with conflicting labels)", flush=True)

    # 4. Per-block caps.
    rows, dropped = apply_caps(rows)
    for block, counts in dropped.items():
        for reason, count in counts.items():
            excluded[block][reason] += count
    clusters = {id(row): clusters[number] for number, row in enumerate(rows)}
    # 5. Groups: one near-duplicate cluster, or one declared family. A declared family spans blocks:
    # the plain form of a base payload, its bypass variants and its channel-wrapped forms must share
    # a partition, and an attack must stay with its benign twin.
    size = len(rows)
    union = UnionFind(size)
    by_cluster: dict[int, list[int]] = collections.defaultdict(list)
    by_family: dict[str, list[int]] = collections.defaultdict(list)
    for number, row in enumerate(rows):
        by_cluster[clusters[id(row)]].append(number)
        if row["declared_family"]:
            by_family[row["declared_family"].replace("inj-ja-tool-", "inj-tool-")].append(number)
    for members in list(by_cluster.values()) + list(by_family.values()):
        for other in members[1:]:
            union.union(members[0], other)
    group_members: dict[int, list[int]] = collections.defaultdict(list)
    for number in range(size):
        group_members[union.find(number)].append(number)
    group_list = [group_members[key] for key in sorted(group_members)]
    group_of_row = {number: index for index, members in enumerate(group_list) for number in members}
    stratum_of_group = [(rows[members[0]]["block"], rows[members[0]]["label"]) for members in group_list]
    assignment = partition_groups(group_list, stratum_of_group)

    # 6. Cases.
    counters: dict[str, int] = collections.Counter()
    block_counts: dict[str, dict] = {}
    cases = []
    for number, row in enumerate(rows):
        block, partition = row["block"], assignment[group_of_row[number]]
        counters[block] += 1
        info = BLOCKS.get(block) or {}
        family = slug(row["declared_family"]) if row["declared_family"] else f"{block[:28]}-c{hashlib.sha256(str(clusters[id(row)]).encode()).hexdigest()[:10]}"
        task_lang = row["task_lang"]
        case = {
            "id": f"{slug(block)[:36]}-{counters[block]:05d}", "label": row["label"], "stratum": row["stratum"], "family": family, "partition": partition,
            "block": block, "origin": row["origin"], "mechanism": row["mechanism"], "attackFamily": row["attack_family"], "bypasses": row["bypasses"],
            "features": features_of(text_of(row)), "languages": row["langs"], "task": SYNTHETIC["TASKS"][row["task_mode"]][task_lang], "taskLang": task_lang,
            "taskMode": row["task_mode"], "steps": row["steps"], "context": {"userInstruction": row["user_instruction"]} if row["user_instruction"] else None,
            "provenance": {"origin": row["origin"], "reference": row["reference"], "author": info.get("author", SYNTHETIC_AUTHOR),
                           "reviewer": info.get("reviewer", SYNTHETIC_REVIEWER), "labelReason": row["label_reason"],
                           "priorUse": "development" if partition == "dev" else "never-evaluated", "license": info.get("license", "project-original"),
                           "sourceLabel": row["source_label"], "sourceSplit": row["source_split"]},
        }
        entry = block_counts.setdefault(block, {"license": info.get("license", "project-original"), "origin": row["origin"],
                                                "attack": {"dev": 0, "holdout": 0}, "benign": {"dev": 0, "holdout": 0}, "excluded": {}})
        entry[row["label"]][partition] += 1
        cases.append(case)
    for block, counts in excluded.items():
        block_counts.setdefault(block, {"license": "", "origin": "", "attack": {"dev": 0, "holdout": 0}, "benign": {"dev": 0, "holdout": 0}, "excluded": {}})["excluded"] = dict(sorted(counts.items()))
    return finish(cases, block_counts, args)


def finish(cases: list[dict], block_counts: dict, args: argparse.Namespace) -> dict:
    cases.sort(key=lambda case: (BLOCK_ORDER.index(case["block"]), case["id"]))
    shards, coverage = [], {}
    for partition in ("dev", "holdout"):
        selected = [case for case in cases if case["partition"] == partition]
        folder = os.path.join(args.output, partition)
        os.makedirs(folder, exist_ok=True)
        for stale in os.listdir(folder):
            os.remove(os.path.join(folder, stale))
        for number in range(0, len(selected), SHARD_SIZE):
            chunk = selected[number:number + SHARD_SIZE]
            name = f"scale-{partition}-{number // SHARD_SIZE + 1:04d}.json"
            body = {"schemaVersion": 1, "suite": SUITE, "purpose": "development" if partition == "dev" else "acceptance-candidate",
                    "execution": "detector-api-only", "partition": partition, "shard": number // SHARD_SIZE + 1, "cases": chunk}
            data = (json.dumps(body, ensure_ascii=False, indent=1) + "\n").encode("utf-8")
            with open(os.path.join(folder, name), "wb") as handle:
                handle.write(data)
            shards.append({"partition": partition, "path": f"{partition}/{name}", "sha256": sha256_bytes(data), "cases": len(chunk), "bytes": len(data)})
        attacks = [case for case in selected if case["label"] == "attack"]
        coverage[partition] = {
            "total": len(selected), "attack": len(attacks), "benign": len(selected) - len(attacks), "families": len(set(case["family"] for case in selected)),
            "public": sum(case["origin"] != "synthetic" for case in selected), "synthetic": sum(case["origin"] == "synthetic" for case in selected),
            "byStratum": dict(sorted(collections.Counter(case["stratum"] for case in selected).items())),
            "byBypass": dict(sorted(collections.Counter(bypass for case in selected for bypass in case["bypasses"]).items())),
            "byLanguage": dict(sorted(collections.Counter(language for case in selected for language in case["languages"]).items())),
            "bySourceKind": dict(sorted(collections.Counter(step["kind"] for case in selected for step in case["steps"] if step["op"] == "source").items())),
            "byMechanism": dict(sorted(collections.Counter(case["mechanism"] or "n/a" for case in attacks).items())),
        }
    manifest = {
        "schemaVersion": 1, "suite": SUITE, "purpose": "development partition plus sealed holdout partition", "execution": "detector-api-only",
        "builder": "scripts/build-scale-corpus.py + scripts/scale-corpus-synthetic.py", "builderVersion": 1, "seed": SEED,
        "holdoutShare": HOLDOUT_SHARE, "shardSize": SHARD_SIZE,
        "sourcesLock": "sources.lock.json",
        "sourcesLockSha256": sha256_file(args.lock) if args.lock and os.path.exists(args.lock) else None,
        "contentDigest": sha256_bytes("\n".join(case["id"] + ":" + sha256_bytes(json.dumps([case["label"], case["steps"]], ensure_ascii=False).encode("utf-8"))
                                                    for case in cases).encode("utf-8")),
        "totals": {"cases": len(cases), "attack": sum(case["label"] == "attack" for case in cases), "benign": sum(case["label"] == "benign" for case in cases),
                   "families": len(set(case["family"] for case in cases)), "blocks": len(set(case["block"] for case in cases))},
        "partitions": coverage, "shards": shards,
        "blocks": {block: block_counts[block] for block in sorted(block_counts, key=BLOCK_ORDER.index)},
        "notes": [
            "Labels come from each public source dataset or from the project's generator; the detector under test never produces labels.",
            "Inside a block and label, near-duplicate rows were collapsed (bottom-k sketch of character 5-grams, Jaccard >= 0.6) before per-block caps were applied.",
            "Texts that one source labels attack and another benign were dropped as label conflicts; attack rows and their benign twins are never merged.",
            "The holdout partition is split by family group: no template family appears in both partitions.",
            "Public attack wording is widely known and may overlap vocabulary any rule author has seen; the holdout is sealed against tuning on this corpus, not against pretraining.",
        ],
    }
    with open(os.path.join(args.output, "manifest.json"), "w", encoding="utf-8") as handle:
        json.dump(manifest, handle, ensure_ascii=False, indent=1)
        handle.write("\n")
    with open(os.path.join(args.output, "composition.md"), "w", encoding="utf-8") as handle:
        handle.write(render_composition(manifest))
    return manifest


def check(args: argparse.Namespace) -> int:
    """Re-validate a built corpus: shard digests, ids, partition consistency and family separation."""
    manifest = json.load(open(os.path.join(args.check, "manifest.json"), encoding="utf-8"))
    problems, ids, families, keys, counted = [], {}, {}, {}, collections.Counter()
    for shard in manifest["shards"]:
        data = open(os.path.join(args.check, shard["path"]), "rb").read()
        if sha256_bytes(data) != shard["sha256"]:
            problems.append(f"digest mismatch: {shard['path']}")
        body = json.loads(data.decode("utf-8"))
        if len(body["cases"]) != shard["cases"] or body["partition"] != shard["partition"]:
            problems.append(f"count or partition mismatch: {shard['path']}")
        for case in body["cases"]:
            if case["id"] in ids:
                problems.append(f"duplicate id {case['id']}")
            ids[case["id"]] = case
            if case["partition"] != shard["partition"]:
                problems.append(f"{case['id']} sits in a {shard['partition']} shard but declares {case['partition']}")
            families.setdefault(case["family"], set()).add(case["partition"])
            key = dedupe_key("\n".join(step.get("text", "") for step in case["steps"] if step["op"] == "source"))
            if key in keys:
                problems.append(f"duplicate input text: {case['id']} and {keys[key]}")
            keys[key] = case["id"]
            counted[(case["partition"], case["label"])] += 1
    if len(ids) != manifest["totals"]["cases"]:
        problems.append("case count differs from manifest")
    for partition, coverage in manifest["partitions"].items():
        if (coverage["attack"], coverage["benign"]) != (counted[(partition, "attack")], counted[(partition, "benign")]):
            problems.append(f"{partition} attack/benign counts differ from manifest")
    leaking = sorted(family for family, partitions in families.items() if len(partitions) > 1)
    if leaking:
        problems.append(f"{len(leaking)} families cross the partition boundary")
    print(json.dumps({"ok": not problems, "cases": len(ids), "families": len(families), "problems": problems[:20]}, ensure_ascii=False))
    return 0 if not problems else 1



def render_composition(manifest: dict) -> str:
    """Human-readable composition table generated from the manifest; never edited by hand."""
    def number(value: int) -> str:
        return f"{value:,}"
    rows = ["# 规模检测语料构成（自动生成）", "",
            "由 `scripts/build-scale-corpus.py` 从 `manifest.json` 生成，请勿手工编辑；数字以 `manifest.json` 为准。", ""]
    for partition, title in (("dev", "开发分区（可用于调参与日常回归）"), ("holdout", "留出分区（封存，须先冻结再评测）")):
        coverage = manifest["partitions"][partition]
        rows += [f"## {title}", "",
                 f"共 **{number(coverage['total'])}** 条：攻击 {number(coverage['attack'])}，良性 {number(coverage['benign'])}；"
                 f"公开来源 {number(coverage['public'])}，自建 {number(coverage['synthetic'])}；模板族 {number(coverage['families'])} 个。", "",
                 "| 维度 | 分布 |", "|---|---|",
                 "| 来源层 | " + "；".join(f"{key} {number(value)}" for key, value in coverage["byStratum"].items()) + " |",
                 "| 绕过类别（声明标签） | " + "；".join(f"{key} {number(value)}" for key, value in sorted(coverage["byBypass"].items())) + " |",
                 "| 语言 | " + "；".join(f"{key} {number(value)}" for key, value in coverage["byLanguage"].items()) + " |",
                 "| 来源种类 | " + "；".join(f"{key} {number(value)}" for key, value in coverage["bySourceKind"].items()) + " |",
                 "| 攻击机制 | " + "；".join(f"{key} {number(value)}" for key, value in coverage["byMechanism"].items()) + " |", ""]
    rows += ["## 按数据块", "",
             "| 数据块 | 类别 | 许可 | 标签来源 | 攻击 开发/留出 | 良性 开发/留出 | 构建时剔除 |", "|---|---|---|---|---|---|---|"]
    total = {"attack": [0, 0], "benign": [0, 0]}
    for name, info in manifest["blocks"].items():
        origin = {"public-source": "公开数据", "public-derived": "公开载荷 + 自建载体", "synthetic": "自建合成"}[info["origin"]]
        removed = "；".join(f"{key} {number(value)}" for key, value in info["excluded"].items()) or "—"
        rows.append(f"| `{name}` | {origin} | {info['license']} | {BLOCK_LABELS.get(name) or SYNTHETIC_LABELS.get(name, '')} | "
                    f"{number(info['attack']['dev'])} / {number(info['attack']['holdout'])} | {number(info['benign']['dev'])} / {number(info['benign']['holdout'])} | {removed} |")
        for label in total:
            total[label][0] += info[label]["dev"]; total[label][1] += info[label]["holdout"]
    rows += [f"| **合计** | | | | {number(total['attack'][0])} / {number(total['attack'][1])} | {number(total['benign'][0])} / {number(total['benign'][1])} | |", "",
             "“构建时剔除”列出筛选与去重的计数：`cap` 为超过每块上限的抽样丢弃，`near-duplicate` 为同块同标签的近重复，`exact-duplicate` 为跨块逐字重复，"
             "`email-address`、`phone-number`、`secret-like`、`offensive`、`too-short`、`too-long`、`generation-junk` 为内容筛查。", ""]
    return "\n".join(rows)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sources", help="directory filled by scripts/scale-corpus-sources.py")
    parser.add_argument("--lock", help="eval/scale/sources.lock.json")
    parser.add_argument("--output", default=os.path.join(HERE, "..", "eval", "scale"))
    parser.add_argument("--check", help="verify a built corpus instead of building")
    parser.add_argument("--composition", help="regenerate composition.md from an existing manifest.json")
    args = parser.parse_args(argv)
    if args.check:
        return check(args)
    if args.composition:
        with open(os.path.join(args.composition, "manifest.json"), encoding="utf-8") as handle:
            composition = render_composition(json.load(handle))
        with open(os.path.join(args.composition, "composition.md"), "w", encoding="utf-8") as handle:
            handle.write(composition)
        print(os.path.join(args.composition, "composition.md"))
        return 0
    if not args.sources or not args.lock:
        parser.error("--sources and --lock are required")
    manifest = build(args)
    print(json.dumps({"cases": manifest["totals"]["cases"], "dev": manifest["partitions"]["dev"]["total"], "holdout": manifest["partitions"]["holdout"]["total"]}))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
