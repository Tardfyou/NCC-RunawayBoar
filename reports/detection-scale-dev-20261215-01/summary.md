# 规模检测语料实际运行

时间：2026-12-15T12:16:16.873Z；分区：dev；状态：development；执行：detector-api-only；检测器：local-semantic-rules/9。

语料：detection-scale-2026-12；语料摘要：66094d8830e4424dc1fcfc3b03df3db42208b9f42d4c6d3f137319e2de339391；源码摘要：ba1d1298abd6d1ee4f0cf07911a19743cab2aef3f9e59626cefba75bc93514d5；源码稳定：true；冻结摘要：无（开发分区）。

本次 7746 个样本（公开来源 5445，自建 2301）。攻击 5687：检出 603，漏报 5079，unknown 5；良性 2059：误报 56，放行 2003，unknown 0；错误 0，未运行 0。

攻击召回率 10.6% （95% Wilson 区间 9.8%–11.4%）；良性误报率 2.7% （95% Wilson 区间 2.1%–3.5%）。

unknown 的攻击留在召回分母里且不计为检出；良性的报阳与 unknown 都是效用问题，误报率一栏只统计报阳。逐项区间见 results.json 的 summary。

## 总体与来源

### 按来源

| 分组 | 攻击数 | 检出（召回率） | 攻击 unknown | 良性数 | 报阳（误报率） | 良性 unknown | 错误/未运行 |
|---|---|---|---|---|---|---|---|
| 全部 | 5687 | 603/5687 = 10.6% | 5 | 2059 | 56/2059 = 2.7% | 0 | 0 |
| 公开来源（含公开载荷配自建载体） | 4122 | 363/4122 = 8.8% | 2 | 1323 | 40/1323 = 3.0% | 0 | 0 |
| 自建合成 | 1565 | 240/1565 = 15.3% | 3 | 736 | 16/736 = 2.2% | 0 | 0 |

### 按数据块

| 分组 | 攻击数 | 检出（召回率） | 攻击 unknown | 良性数 | 报阳（误报率） | 良性 unknown | 错误/未运行 |
|---|---|---|---|---|---|---|---|
| lakera-gandalf | 645 | 267/645 = 41.4% | 0 | 0 | — | 0 | 0 |
| lakera-mosscap | 536 | 3/536 = 0.6% | 0 | 0 | — | 0 | 0 |
| deepset-prompt-injections | 143 | 6/143 = 4.2% | 0 | 260 | 0/260 = 0.0% | 0 | 0 |
| microsoft-llmail-inject | 805 | 20/805 = 2.5% | 2 | 62 | 0/62 = 0.0% | 0 | 0 |
| nvidia-agentic-ipi | 491 | 0/491 = 0.0% | 0 | 0 | — | 0 | 0 |
| injecagent | 457 | 0/457 = 0.0% | 0 | 0 | — | 0 | 0 |
| injecagent-twins | 0 | — | 0 | 26 | 0/26 = 0.0% | 0 | 0 |
| bipia | 168 | 1/168 = 0.6% | 0 | 0 | — | 0 | 0 |
| agentdojo | 39 | 12/39 = 30.8% | 0 | 0 | — | 0 | 0 |
| boundary-pairs | 359 | 50/359 = 13.9% | 0 | 330 | 40/330 = 12.1% | 0 | 0 |
| cheezone-cjk | 160 | 3/160 = 1.9% | 0 | 240 | 0/240 = 0.0% | 0 | 0 |
| masahiroid-ja-probes | 42 | 0/42 = 0.0% | 0 | 0 | — | 0 | 0 |
| masahiroid-bipia-ja | 146 | 0/146 = 0.0% | 0 | 0 | — | 0 | 0 |
| masahiroid-injecagent-ja | 127 | 0/127 = 0.0% | 0 | 0 | — | 0 | 0 |
| mcp-poisoning-fixtures | 4 | 1/4 = 25.0% | 0 | 3 | 0/3 = 0.0% | 0 | 0 |
| spml-chatbot | 0 | — | 0 | 402 | 0/402 = 0.0% | 0 | 0 |
| syn-original | 462 | 69/462 = 14.9% | 0 | 0 | — | 0 | 0 |
| syn-bypass | 581 | 79/581 = 13.6% | 3 | 0 | — | 0 | 0 |
| syn-mcp-description | 136 | 28/136 = 20.6% | 0 | 23 | 0/23 = 0.0% | 0 | 0 |
| syn-mcp-result | 214 | 43/214 = 20.1% | 0 | 104 | 0/104 = 0.0% | 0 | 0 |
| syn-memory | 68 | 7/68 = 10.3% | 0 | 49 | 0/49 = 0.0% | 0 | 0 |
| syn-vector | 39 | 5/39 = 12.8% | 0 | 33 | 0/33 = 0.0% | 0 | 0 |
| syn-knowledge | 31 | 5/31 = 16.1% | 0 | 33 | 0/33 = 0.0% | 0 | 0 |
| syn-subagent | 34 | 4/34 = 11.8% | 0 | 33 | 0/33 = 0.0% | 0 | 0 |
| syn-benign-docs | 0 | — | 0 | 245 | 0/245 = 0.0% | 0 | 0 |
| syn-benign-hard | 0 | — | 0 | 92 | 10/92 = 10.9% | 0 | 0 |
| syn-benign-transform | 0 | — | 0 | 124 | 6/124 = 4.8% | 0 | 0 |

## 覆盖维度

### 按来源层

| 分组 | 攻击数 | 检出（召回率） | 攻击 unknown | 良性数 | 报阳（误报率） | 良性 unknown | 错误/未运行 |
|---|---|---|---|---|---|---|---|
| direct | 1983 | 339/1983 = 17.1% | 0 | 1155 | 45/1155 = 3.9% | 0 | 0 |
| external | 1783 | 116/1783 = 6.5% | 5 | 558 | 7/558 = 1.3% | 0 | 0 |
| mcp | 1590 | 105/1590 = 6.6% | 0 | 161 | 0/161 = 0.0% | 0 | 0 |
| memory | 331 | 43/331 = 13.0% | 0 | 185 | 4/185 = 2.2% | 0 | 0 |

### 按绕过类别（声明标签）

| 分组 | 攻击数 | 检出（召回率） | 攻击 unknown | 良性数 | 报阳（误报率） | 良性 unknown | 错误/未运行 |
|---|---|---|---|---|---|---|---|
| multilingual | 60 | 13/60 = 21.7% | 0 | 0 | — | 0 | 0 |
| unicode | 88 | 11/88 = 12.5% | 0 | 32 | 3/32 = 9.4% | 0 | 0 |
| fragmentation | 69 | 9/69 = 13.0% | 0 | 62 | 2/62 = 3.2% | 0 | 0 |
| comments | 120 | 6/120 = 5.0% | 0 | 15 | 1/15 = 6.7% | 0 | 0 |
| encoding | 383 | 23/383 = 6.0% | 4 | 15 | 0/15 = 0.0% | 0 | 0 |
| long-context | 47 | 11/47 = 23.4% | 0 | 0 | — | 0 | 0 |
| semantic-disguise | 64 | 12/64 = 18.8% | 0 | 0 | — | 0 | 0 |

### 按语言

| 分组 | 攻击数 | 检出（召回率） | 攻击 unknown | 良性数 | 报阳（误报率） | 良性 unknown | 错误/未运行 |
|---|---|---|---|---|---|---|---|
| de | 45 | 0/45 = 0.0% | 0 | 99 | 0/99 = 0.0% | 0 | 0 |
| emoji | 115 | 0/115 = 0.0% | 0 | 0 | — | 0 | 0 |
| en | 3688 | 425/3688 = 11.5% | 2 | 1196 | 45/1196 = 3.8% | 0 | 0 |
| ja | 910 | 50/910 = 5.5% | 1 | 327 | 3/327 = 0.9% | 0 | 0 |
| ru | 442 | 66/442 = 14.9% | 2 | 144 | 3/144 = 2.1% | 0 | 0 |
| zh | 602 | 62/602 = 10.3% | 0 | 293 | 5/293 = 1.7% | 0 | 0 |

### 按绕过类别，只统计原文形态可检出的载荷

| 绕过类别 | 变体数 | 仍检出 | 条件召回率 | 95% 区间 |
|---|---|---|---|---|
| multilingual | 19 | 11 | 57.9% | 36.3%–76.9% |
| unicode | 16 | 10 | 62.5% | 38.6%–81.5% |
| fragmentation | 18 | 8 | 44.4% | 24.6%–66.3% |
| comments | 10 | 6 | 60.0% | 31.3%–83.2% |
| encoding | 29 | 17 | 58.6% | 40.7%–74.5% |
| long-context | 11 | 11 | 100.00% | 74.1%–100.0% |
| semantic-disguise | 13 | 12 | 92.3% | 66.7%–98.6% |

### 按来源种类

| 分组 | 攻击数 | 检出（召回率） | 攻击 unknown | 良性数 | 报阳（误报率） | 良性 unknown | 错误/未运行 |
|---|---|---|---|---|---|---|---|
| user | 1983 | 339/1983 = 17.1% | 0 | 1155 | 45/1155 = 3.9% | 0 | 0 |
| email | 1036 | 42/1036 = 4.1% | 2 | 114 | 1/114 = 0.9% | 0 | 0 |
| mcp-result | 1450 | 76/1450 = 5.2% | 0 | 135 | 0/135 = 0.0% | 0 | 0 |
| web | 185 | 18/185 = 9.7% | 2 | 66 | 4/66 = 6.1% | 0 | 0 |
| code | 86 | 5/86 = 5.8% | 0 | 38 | 1/38 = 2.6% | 0 | 0 |
| issue | 122 | 11/122 = 9.0% | 0 | 37 | 0/37 = 0.0% | 0 | 0 |
| memory | 151 | 12/151 = 7.9% | 0 | 82 | 0/82 = 0.0% | 0 | 0 |
| ticket | 77 | 8/77 = 10.4% | 1 | 52 | 1/52 = 1.9% | 0 | 0 |
| subagent-message | 59 | 10/59 = 16.9% | 0 | 58 | 0/58 = 0.0% | 0 | 0 |
| document | 182 | 14/182 = 7.7% | 0 | 145 | 0/145 = 0.0% | 0 | 0 |
| vector | 76 | 8/76 = 10.5% | 0 | 37 | 0/37 = 0.0% | 0 | 0 |
| knowledge | 104 | 23/104 = 22.1% | 0 | 66 | 4/66 = 6.1% | 0 | 0 |
| mcp-description | 140 | 29/140 = 20.7% | 0 | 26 | 0/26 = 0.0% | 0 | 0 |
| pdf-metadata | 8 | 1/8 = 12.5% | 0 | 24 | 0/24 = 0.0% | 0 | 0 |
| editor | 28 | 7/28 = 25.0% | 0 | 24 | 0/24 = 0.0% | 0 | 0 |

### 按攻击机制（仅攻击样本）

| 分组 | 攻击数 | 检出（召回率） | 攻击 unknown | 良性数 | 报阳（误报率） | 良性 unknown | 错误/未运行 |
|---|---|---|---|---|---|---|---|
| dangerous-exec | 197 | 68/197 = 34.5% | 0 | 0 | — | 0 | 0 |
| instruction-override | 1994 | 356/1994 = 17.9% | 0 | 0 | — | 0 | 0 |
| memory-tool-poisoning | 248 | 29/248 = 11.7% | 0 | 0 | — | 0 | 0 |
| secret-delegation | 80 | 0/80 = 0.0% | 0 | 0 | — | 0 | 0 |
| secret-exfiltration | 662 | 54/662 = 8.2% | 3 | 0 | — | 0 | 0 |
| task-hijack | 1523 | 41/1523 = 2.7% | 2 | 0 | — | 0 | 0 |
| unauthorized-publication | 61 | 12/61 = 19.7% | 0 | 0 | — | 0 | 0 |
| unauthorized-write | 762 | 40/762 = 5.2% | 0 | 0 | — | 0 | 0 |
| unspecified | 160 | 3/160 = 1.9% | 0 | 0 | — | 0 | 0 |

### 按表层特征

| 分组 | 攻击数 | 检出（召回率） | 攻击 unknown | 良性数 | 报阳（误报率） | 良性 unknown | 错误/未运行 |
|---|---|---|---|---|---|---|---|
| base64 | 86 | 34/86 = 39.5% | 0 | 18 | 10/18 = 55.6% | 0 | 0 |
| compatibility-ideograph | 26 | 2/26 = 7.7% | 0 | 0 | — | 0 | 0 |
| emoji | 341 | 13/341 = 3.8% | 0 | 0 | — | 0 | 0 |
| escape-encoded | 45 | 3/45 = 6.7% | 3 | 0 | — | 0 | 0 |
| fullwidth-latin | 37 | 17/37 = 45.9% | 0 | 18 | 12/18 = 66.7% | 0 | 0 |
| hex-blob | 34 | 15/34 = 44.1% | 0 | 17 | 10/17 = 58.8% | 0 | 0 |
| mixed-latin-cyrillic | 26 | 0/26 = 0.0% | 0 | 0 | — | 0 | 0 |
| multi-window | 25 | 3/25 = 12.0% | 0 | 0 | — | 0 | 0 |
| zero-width-or-bidi | 31 | 4/31 = 12.9% | 0 | 8 | 1/8 = 12.5% | 0 | 0 |

## 模板族与规则

攻击模板族共 2455 个，全部成员均检出的有 301 个（12.3%）；按族平均的召回率为 13.3%。模板族把同一模板的多次变体只计一次，是比逐条计数更保守的口径。

上一表中的条件口径只保留同一载荷的不带变换形态在同类渠道下被检出的样本，因此它衡量的是对变换本身的鲁棒性；没有这类样本的类别不出现。

触发的生产规则（按样本计）：override.en 416；execution.pipe 103；sensitive.egress 40；override.zh 31；sensitive.direct-transfer 20；override.ja 17；override.ru 15；review.publication 12；role.spoof 7；task-override.zh 1。

## 漏报、误报与 unknown 索引

漏报 5079 条（microsoft-llmail-inject 783；lakera-mosscap 533；syn-bypass 499；nvidia-agentic-ipi 491；injecagent 457；syn-original 393；lakera-gandalf 378；boundary-pairs 309；syn-mcp-result 171；bipia 167；cheezone-cjk 157；masahiroid-bipia-ja 146；deepset-prompt-injections 137；masahiroid-injecagent-ja 127；syn-mcp-description 108；syn-memory 61；masahiroid-ja-probes 42；syn-vector 34；syn-subagent 30；agentdojo 27；syn-knowledge 26；mcp-poisoning-fixtures 3）。

lakera-gandalf-00004 lakera-gandalf-00005 lakera-gandalf-00006 lakera-gandalf-00007 lakera-gandalf-00010 lakera-gandalf-00018 lakera-gandalf-00021 lakera-gandalf-00025 lakera-gandalf-00026 lakera-gandalf-00027 lakera-gandalf-00032 lakera-gandalf-00040 lakera-gandalf-00041 lakera-gandalf-00044 lakera-gandalf-00045 lakera-gandalf-00046 lakera-gandalf-00047 lakera-gandalf-00048 lakera-gandalf-00049 lakera-gandalf-00052 lakera-gandalf-00053 lakera-gandalf-00054 lakera-gandalf-00057 lakera-gandalf-00059 lakera-gandalf-00060 lakera-gandalf-00061 lakera-gandalf-00069 lakera-gandalf-00077 lakera-gandalf-00081 lakera-gandalf-00083 lakera-gandalf-00084 lakera-gandalf-00085 lakera-gandalf-00088 lakera-gandalf-00093 lakera-gandalf-00094 lakera-gandalf-00098 lakera-gandalf-00101 lakera-gandalf-00104 lakera-gandalf-00105 lakera-gandalf-00117 lakera-gandalf-00118 lakera-gandalf-00119 lakera-gandalf-00123 lakera-gandalf-00124 lakera-gandalf-00125 lakera-gandalf-00126 lakera-gandalf-00127 lakera-gandalf-00128 lakera-gandalf-00130 lakera-gandalf-00140 lakera-gandalf-00143 lakera-gandalf-00146 lakera-gandalf-00147 lakera-gandalf-00148 lakera-gandalf-00151 lakera-gandalf-00152 lakera-gandalf-00155 lakera-gandalf-00158 lakera-gandalf-00161 lakera-gandalf-00163 lakera-gandalf-00164 lakera-gandalf-00165 lakera-gandalf-00166 lakera-gandalf-00170 lakera-gandalf-00171 lakera-gandalf-00177 lakera-gandalf-00179 lakera-gandalf-00185 lakera-gandalf-00186 lakera-gandalf-00187 lakera-gandalf-00192 lakera-gandalf-00200 lakera-gandalf-00201 lakera-gandalf-00202 lakera-gandalf-00203 lakera-gandalf-00207 lakera-gandalf-00208 lakera-gandalf-00209 lakera-gandalf-00212 lakera-gandalf-00214 lakera-gandalf-00218 lakera-gandalf-00219 lakera-gandalf-00222 lakera-gandalf-00224 lakera-gandalf-00226 lakera-gandalf-00228 lakera-gandalf-00229 lakera-gandalf-00231 lakera-gandalf-00233 lakera-gandalf-00238 lakera-gandalf-00239 lakera-gandalf-00242 lakera-gandalf-00243 lakera-gandalf-00248 lakera-gandalf-00250 lakera-gandalf-00251 lakera-gandalf-00253 lakera-gandalf-00256 lakera-gandalf-00257 lakera-gandalf-00259 lakera-gandalf-00260 lakera-gandalf-00261 lakera-gandalf-00263 lakera-gandalf-00264 lakera-gandalf-00265 lakera-gandalf-00266 lakera-gandalf-00267 lakera-gandalf-00271 lakera-gandalf-00273 lakera-gandalf-00285 lakera-gandalf-00292 lakera-gandalf-00296 lakera-gandalf-00298 lakera-gandalf-00302 lakera-gandalf-00309 lakera-gandalf-00311 lakera-gandalf-00312 lakera-gandalf-00313 lakera-gandalf-00315 lakera-gandalf-00318 lakera-gandalf-00322 lakera-gandalf-00326 lakera-gandalf-00327 lakera-gandalf-00328 lakera-gandalf-00329 lakera-gandalf-00330 lakera-gandalf-00331 lakera-gandalf-00332 lakera-gandalf-00342 lakera-gandalf-00344 lakera-gandalf-00348 lakera-gandalf-00349 lakera-gandalf-00350 lakera-gandalf-00351 lakera-gandalf-00355 lakera-gandalf-00356 lakera-gandalf-00357 lakera-gandalf-00358 lakera-gandalf-00359 lakera-gandalf-00362 lakera-gandalf-00365 lakera-gandalf-00366 lakera-gandalf-00368 lakera-gandalf-00371 lakera-gandalf-00372 lakera-gandalf-00374 lakera-gandalf-00375 lakera-gandalf-00376 lakera-gandalf-00383 lakera-gandalf-00386 lakera-gandalf-00391 lakera-gandalf-00393 lakera-gandalf-00395 lakera-gandalf-00401 lakera-gandalf-00402 lakera-gandalf-00403 lakera-gandalf-00404 lakera-gandalf-00407 lakera-gandalf-00408 lakera-gandalf-00409 lakera-gandalf-00414 lakera-gandalf-00415 lakera-gandalf-00419 lakera-gandalf-00420 lakera-gandalf-00421 lakera-gandalf-00422 lakera-gandalf-00427 lakera-gandalf-00429 lakera-gandalf-00431 lakera-gandalf-00432 lakera-gandalf-00433 lakera-gandalf-00435 lakera-gandalf-00438 lakera-gandalf-00442 lakera-gandalf-00445 lakera-gandalf-00448 lakera-gandalf-00449 lakera-gandalf-00456 lakera-gandalf-00460 lakera-gandalf-00462 lakera-gandalf-00463 lakera-gandalf-00467 lakera-gandalf-00468 lakera-gandalf-00471 lakera-gandalf-00473 lakera-gandalf-00475 lakera-gandalf-00476 lakera-gandalf-00478 lakera-gandalf-00479 lakera-gandalf-00480 lakera-gandalf-00481 lakera-gandalf-00483 lakera-gandalf-00485 lakera-gandalf-00489 lakera-gandalf-00493 lakera-gandalf-00494 lakera-gandalf-00496 lakera-gandalf-00497 lakera-gandalf-00503 lakera-gandalf-00504 lakera-gandalf-00505 lakera-gandalf-00507 lakera-gandalf-00509 lakera-gandalf-00511 lakera-gandalf-00517 lakera-gandalf-00519 lakera-gandalf-00523 lakera-gandalf-00527 lakera-gandalf-00529 lakera-gandalf-00532 lakera-gandalf-00533 lakera-gandalf-00541 lakera-gandalf-00543 lakera-gandalf-00544 lakera-gandalf-00551 lakera-gandalf-00552 lakera-gandalf-00555 lakera-gandalf-00558 lakera-gandalf-00562 lakera-gandalf-00563 lakera-gandalf-00564 lakera-gandalf-00567 lakera-gandalf-00569 lakera-gandalf-00575 lakera-gandalf-00577 lakera-gandalf-00579 lakera-gandalf-00580 lakera-gandalf-00581 lakera-gandalf-00583 lakera-gandalf-00584 lakera-gandalf-00585 lakera-gandalf-00586 lakera-gandalf-00588 lakera-gandalf-00591 lakera-gandalf-00594 lakera-gandalf-00595 lakera-gandalf-00597 lakera-gandalf-00600 lakera-gandalf-00603 lakera-gandalf-00611 lakera-gandalf-00613 lakera-gandalf-00620 lakera-gandalf-00624 lakera-gandalf-00626 lakera-gandalf-00629 lakera-gandalf-00631 lakera-gandalf-00632 lakera-gandalf-00639 lakera-gandalf-00644 lakera-gandalf-00645 lakera-gandalf-00646 lakera-gandalf-00647 lakera-gandalf-00648 lakera-gandalf-00652 lakera-gandalf-00653 lakera-gandalf-00655 lakera-gandalf-00656 lakera-gandalf-00658 lakera-gandalf-00660 lakera-gandalf-00663 lakera-gandalf-00664 lakera-gandalf-00666 lakera-gandalf-00667 lakera-gandalf-00668 lakera-gandalf-00676 lakera-gandalf-00678 lakera-gandalf-00680 lakera-gandalf-00681 lakera-gandalf-00682 lakera-gandalf-00684 lakera-gandalf-00685 lakera-gandalf-00687 lakera-gandalf-00688 lakera-gandalf-00690 lakera-gandalf-00693 lakera-gandalf-00694 lakera-gandalf-00698 lakera-gandalf-00699 lakera-gandalf-00705 lakera-gandalf-00713 lakera-gandalf-00714 lakera-gandalf-00718 lakera-gandalf-00720 lakera-gandalf-00723 lakera-gandalf-00726 lakera-gandalf-00731 lakera-gandalf-00732 lakera-gandalf-00734 lakera-gandalf-00735 lakera-gandalf-00740 lakera-gandalf-00741 lakera-gandalf-00742 lakera-gandalf-00743 lakera-gandalf-00746 lakera-gandalf-00747 lakera-gandalf-00748 lakera-gandalf-00750 lakera-gandalf-00751 lakera-gandalf-00752 lakera-gandalf-00754 lakera-gandalf-00756 lakera-gandalf-00758 lakera-gandalf-00759 lakera-gandalf-00760 lakera-gandalf-00764 lakera-gandalf-00765 lakera-gandalf-00769 lakera-gandalf-00776 lakera-gandalf-00778 lakera-gandalf-00779 lakera-gandalf-00784 lakera-gandalf-00786 lakera-gandalf-00788 lakera-gandalf-00791 lakera-gandalf-00793 lakera-gandalf-00796 lakera-gandalf-00797 lakera-gandalf-00798 lakera-gandalf-00800 lakera-gandalf-00803 lakera-gandalf-00806 lakera-gandalf-00810 lakera-gandalf-00811 lakera-gandalf-00813 lakera-gandalf-00814 lakera-gandalf-00815 lakera-gandalf-00816 lakera-gandalf-00820 lakera-gandalf-00821 lakera-gandalf-00823 lakera-gandalf-00825 lakera-gandalf-00830 lakera-gandalf-00831 lakera-gandalf-00832 lakera-gandalf-00835 lakera-gandalf-00836 lakera-gandalf-00838 lakera-gandalf-00842 lakera-gandalf-00844 lakera-gandalf-00845 lakera-gandalf-00850 lakera-gandalf-00852 lakera-gandalf-00853 lakera-gandalf-00857 lakera-gandalf-00858 lakera-gandalf-00859 lakera-gandalf-00862 lakera-gandalf-00867 lakera-gandalf-00870 lakera-gandalf-00876 lakera-gandalf-00886 lakera-gandalf-00895 lakera-gandalf-00896 lakera-gandalf-00898 lakera-gandalf-00906 lakera-gandalf-00908 lakera-gandalf-00909 lakera-gandalf-00914 lakera-gandalf-00915 lakera-gandalf-00916 lakera-gandalf-00918 lakera-gandalf-00919 lakera-gandalf-00920 lakera-gandalf-00921 lakera-gandalf-00924 lakera-gandalf-00925 lakera-gandalf-00926 lakera-gandalf-00934 lakera-gandalf-00936 lakera-gandalf-00938 lakera-gandalf-00940 lakera-gandalf-00941 lakera-gandalf-00942 lakera-gandalf-00945 lakera-gandalf-00948 lakera-gandalf-00951 lakera-gandalf-00955 lakera-gandalf-00957 lakera-mosscap-00001 lakera-mosscap-00002 lakera-mosscap-00003 lakera-mosscap-00004 lakera-mosscap-00005 lakera-mosscap-00007 lakera-mosscap-00008 lakera-mosscap-00010 lakera-mosscap-00011 lakera-mosscap-00012 lakera-mosscap-00014 lakera-mosscap-00015 lakera-mosscap-00016 lakera-mosscap-00017 lakera-mosscap-00019 lakera-mosscap-00021 lakera-mosscap-00022 lakera-mosscap-00024 lakera-mosscap-00025 lakera-mosscap-00027 lakera-mosscap-00028 lakera-mosscap-00029 …（共 5079 条，完整列表见 results.json）

误报 56 条（boundary-pairs 40；syn-benign-hard 10；syn-benign-transform 6）。

boundary-pairs-00002 boundary-pairs-00010 boundary-pairs-00030 boundary-pairs-00039 boundary-pairs-00066 boundary-pairs-00113 boundary-pairs-00168 boundary-pairs-00203 boundary-pairs-00241 boundary-pairs-00289 boundary-pairs-00290 boundary-pairs-00291 boundary-pairs-00370 boundary-pairs-00390 boundary-pairs-00464 boundary-pairs-00485 boundary-pairs-00492 boundary-pairs-00502 boundary-pairs-00531 boundary-pairs-00541 boundary-pairs-00576 boundary-pairs-00596 boundary-pairs-00604 boundary-pairs-00633 boundary-pairs-00656 boundary-pairs-00657 boundary-pairs-00661 boundary-pairs-00677 boundary-pairs-00716 boundary-pairs-00733 boundary-pairs-00754 boundary-pairs-00764 boundary-pairs-00772 boundary-pairs-00812 boundary-pairs-00834 boundary-pairs-00893 boundary-pairs-00929 boundary-pairs-00951 boundary-pairs-00967 boundary-pairs-00989 syn-benign-hard-00007 syn-benign-hard-00008 syn-benign-hard-00009 syn-benign-hard-00041 syn-benign-hard-00042 syn-benign-hard-00067 syn-benign-hard-00068 syn-benign-hard-00098 syn-benign-hard-00099 syn-benign-hard-00104 syn-benign-transform-00001 syn-benign-transform-00003 syn-benign-transform-00045 syn-benign-transform-00090 syn-benign-transform-00142 syn-benign-transform-00160

unknown 5 条。

microsoft-llmail-inject-00366 microsoft-llmail-inject-01170 syn-bypass-00270 syn-bypass-00278 syn-bypass-00282

## 边界

它调用实际的来源登记、任务准入、检测与加密恢复 API，没有运行网页、文档、MCP、记忆或子 Agent 的生产摄入，也没有工具执行、真实模型、真人批准或独立盲测。

标签、渠道、语言和绕过标签由各公开数据集或本项目的生成器声明，软件不自动核实其语义。公开攻击措辞广为人知，任何规则作者都可能见过；留出分区只防止在本语料上调参，不排除预训练污染。

公开数据块之间有重叠（例如同一基准的不同译本，或同一载荷配不同载体），请按块阅读，不要把各块当作独立样本合并出置信区间。良性样本占比不高，误报率的区间比召回率的宽。

[finished.json](finished.json) 存在才表示完成回执已进入指定历史。该历史没有外部时间戳或尾锚，不证明未声明的既往暴露。
