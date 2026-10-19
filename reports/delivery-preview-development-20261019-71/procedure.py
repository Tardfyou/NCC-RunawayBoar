#!/usr/bin/env python3
"""Build v183 from v182's explicit archive builder and bind the 050250Z deployment."""
from pathlib import Path
import types

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = Path(__file__).resolve().parent
BASE = ROOT / 'reports/delivery-preview-development-20261019-70/base-builder.py'
source = BASE.read_text()
replacements = [
    ("VERIFICATION = ROOT / 'reports/verification-development-20261019T041234Z.json'",
     "VERIFICATION = ROOT / 'reports/verification-development-20261019T050250Z.json'", 1),
    ("DEPLOYMENT = ROOT / 'reports/clean-deployment-development-20261019-13'",
     "DEPLOYMENT = ROOT / 'reports/clean-deployment-development-20261019-14'", 1),
    ("selected.add(ROOT / 'reports/delivery-preview-development-20261019-69/base-builder.py')",
     "selected.add(ROOT / 'reports/delivery-preview-development-20261019-70/base-builder.py')", 1),
    ("部署 13 的空 store 新目录复现绑定 041234Z 当前源码，下载 564 个包、复用 0 个并通过 331 项检查；122 个输入摘要逐项匹配。",
     "部署 14 的空 store 新目录复现绑定 050250Z 当前源码，下载 564 个包、复用 0 个并通过 331 项检查；122 个输入摘要逐项匹配。", 1),
    ("/tmp 仍在共享根文件系统，没有 per-run quota。",
     "/tmp 没有独立 per-run quota。Launcher scratch 使用已验证的 `/run/user/<uid>` tmpfs，其页面计入 transient scope 内存上限。", 1),
]
for old, new, expected in replacements:
    assert source.count(old) == expected, old
    source = source.replace(old, new)
previous_builder = "    selected.add(ROOT / 'reports/delivery-preview-development-20261019-70/base-builder.py')"
assert source.count(previous_builder) == 1
source = source.replace(previous_builder, previous_builder + "\n    selected.add(ROOT / 'reports/delivery-preview-development-20261019-70/rebuild-extracted.py')")
source = source.replace('delivery_preview_builder_v182', 'delivery_preview_builder_v183')

builder_path = OUTPUT / 'base-builder.py'
builder_path.write_text(source)
builder_path.chmod(0o644)

rebuild = ROOT / 'reports/delivery-preview-development-20261019-70/rebuild-extracted.py'
rebuild_source = rebuild.read_text()
for old, new in [
    ('v182', 'v183'),
    ('verification-development-20261019T041234Z', 'verification-development-20261019T050250Z'),
    ('clean-deployment-development-20261019-13', 'clean-deployment-development-20261019-14'),
]:
    assert old in rebuild_source, old
    rebuild_source = rebuild_source.replace(old, new)
rebuild_path = OUTPUT / 'rebuild-extracted.py'
rebuild_path.write_text(rebuild_source)
rebuild_path.chmod(0o644)

builder = types.ModuleType('delivery_preview_builder_v183')
builder.__file__ = str(builder_path)
exec(compile(source, builder.__file__, 'exec'), builder.__dict__)
builder.main()
