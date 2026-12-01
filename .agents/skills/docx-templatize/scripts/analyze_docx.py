#!/usr/bin/env python3
"""分析 .docx 的结构：段落、表格、已有模板标记。

零第三方依赖（仅标准库），可直接在离线内网机器运行。

用法:
    python analyze_docx.py <file.docx>

段落/表格的文本提取逻辑与 docx-template-system 的 src/lib/docx-parser.ts
保持一致：按 <w:p> 分段、段内合并所有 <w:t>。因此这里的输出就是
系统上传解析时"看到"的内容。
"""
from __future__ import annotations

import re
import sys
import zipfile
from html import unescape

P_RE = re.compile(r"<w:p[\s>][\s\S]*?</w:p>")
T_RE = re.compile(r"<w:t[^>]*>([\s\S]*?)</w:t>")
TBL_RE = re.compile(r"<w:tbl>([\s\S]*?)</w:tbl>")
TR_RE = re.compile(r"<w:tr[\s>][\s\S]*?</w:tr>")
STYLE_RE = re.compile(r'<w:pStyle w:val="([^"]+)"')

MARKER_RE = re.compile(
    r"(\{\{#([^}]+)\}\}|\{\{/([^}]+)\}\}|\{\{p\s+[^}]+\}\}|\{%p[^%]*%\}|\{\{[^{}#/%]*\}\}|\[\[PROMPT:[^\]]*\]\])"
)


def para_text(p_xml: str) -> str:
    return "".join(unescape(m) for m in T_RE.findall(p_xml))


def para_style(p_xml: str) -> str:
    m = STYLE_RE.search(p_xml)
    return m.group(1) if m else ""


def load_document_xml(path: str) -> str:
    with zipfile.ZipFile(path) as z:
        return z.read("word/document.xml").decode("utf-8")


def marker_kind(tok: str) -> str:
    if tok.startswith("{{#"):
        return "块开始"
    if tok.startswith("{{/"):
        return "块结束"
    if tok.startswith("{{p"):
        return "子文档占位符"
    if tok.startswith("{{选项"):
        return "勾选项控制"
    if tok.startswith("{%p"):
        return "段落级Jinja标签"
    if tok.startswith("[[PROMPT"):
        return "PROMPT注解"
    return "简单占位符"


def analyze(path: str) -> None:
    xml = load_document_xml(path)
    print(f"# 文档结构分析: {path}")
    print()

    # 表格区间，用于给段落标注"位于表格内"
    tbl_spans = []
    for m in re.finditer(r"<w:tbl>[\s\S]*?</w:tbl>", xml):
        tbl_spans.append((m.start(), m.end()))

    def in_table(pos: int) -> bool:
        return any(s <= pos < e for s, e in tbl_spans)

    # ── 段落清单 ──
    print("## 段落（编号供 templatize.py --after-paragraph 使用）")
    print()
    print("| # | 样式 | 位置 | 文本 |")
    print("|---|------|------|------|")
    p_no = 0
    all_markers: list[str] = []
    for m in P_RE.finditer(xml):
        p_no += 1
        text = para_text(m.group(0))
        style = para_style(m.group(0))
        loc = "表格内" if in_table(m.start()) else "正文"
        display = text.strip()
        if len(display) > 60:
            display = display[:57] + "..."
        all_markers.extend(m.group(0) for m in MARKER_RE.finditer(text))
        print(f"| {p_no} | {style or '—'} | {loc} | {display or '(空)'} |")
    print()

    # ── 表格清单 ──
    tbls = list(re.finditer(r"<w:tbl>[\s\S]*?</w:tbl>", xml))
    print(f"## 表格（共 {len(tbls)} 个，编号供 --table 使用）")
    print()
    for i, tm in enumerate(tbls, 1):
        rows = TR_RE.findall(tm.group(0))
        print(f"### 表格 {i}：{len(rows)} 行")
        print()
        print("| 行# | 单元格 |")
        print("|-----|--------|")
        for r_no, tr in enumerate(rows, 1):
            cells = [para_text(p).strip() or "(空)" for p in P_RE.findall(tr)]
            joined = " | ".join(c if len(c) <= 20 else c[:17] + "..." for c in cells)
            print(f"| {r_no} | {joined} |")
        print()

    # ── 已有标记汇总 ──
    print("## 已有模板标记")
    print()
    if not all_markers:
        print("（无——这是一个待模板化的原始文档）")
    else:
        for tok in all_markers:
            kind = marker_kind(tok)
            print(f"- `{tok.strip()}` → {kind}")
    print()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(1)
    try:
        analyze(sys.argv[1])
    except zipfile.BadZipFile:
        print(f"错误: {sys.argv[1]} 不是有效的 zip/docx 文件", file=sys.stderr)
        sys.exit(1)
    except KeyError:
        print(f"错误: {sys.argv[1]} 中缺少 word/document.xml", file=sys.stderr)
        sys.exit(1)
