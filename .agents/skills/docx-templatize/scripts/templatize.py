#!/usr/bin/env python3
"""把原始 .docx 改造成 docx-template-system 模板（直接操作 OOXML，保留其余内容）。

零第三方依赖（仅标准库），可直接在离线内网机器运行。

子命令:
  replace         把文本替换为占位符（如 人名 -> {{ 报告人 }}）
  block           把表格的某一行设为模板行，前后插入 {{#块名}} / {{/块名}} 标记行
  report-section  插入报告模板的四段式章节结构（flag/标题/subdoc/endif）
  insert-paragraph 在指定段落后插入自由文本段落

所有子命令都支持 --in-place（原地修改，首次自动备份为 .bak），
否则必须提供 -o 输出路径。文本均做 XML 转义处理。

示例:
  python templatize.py in.docx replace --find "张三" --with "{{ 报告人 }}" --in-place
  python templatize.py in.docx block --table 1 --template-row 2 --name 材料清单 --in-place
  python templatize.py in.docx report-section --after-paragraph 3 \
      --title "一、年度工作概述" --var 工作概述 --heading Heading1 --in-place
"""
from __future__ import annotations

import argparse
import re
import shutil
import sys
import zipfile
from html import escape

P_RE = re.compile(r"<w:p[\s>][\s\S]*?</w:p>")
T_RE = re.compile(r"<w:t[^>]*>([\s\S]*?)</w:t>")
TBL_RE = re.compile(r"<w:tbl>[\s\S]*?</w:tbl>")
TR_RE = re.compile(r"<w:tr[\s>][\s\S]*?</w:tr>")
TC_RE = re.compile(r"(<w:tc>)([\s\S]*?)(</w:tc>)")
TCPR_RE = re.compile(r"<w:tcPr>[\s\S]*?</w:tcPr>")
RPR_RE = re.compile(r"<w:rPr>[\s\S]*?</w:rPr>")
PPR_RE = re.compile(r"<w:pPr>[\s\S]*?</w:pPr>")


def para_text(p_xml: str) -> str:
    from html import unescape
    return "".join(unescape(m) for m in T_RE.findall(p_xml))


def load_docx(path: str) -> tuple[zipfile.ZipFile, str]:
    z = zipfile.ZipFile(path)
    return z, z.read("word/document.xml").decode("utf-8")


def save_docx(src_path: str, xml: str, out_path: str) -> None:
    # 先完整读入内存再写出——支持 in-place（读写同一文件不能同时进行）
    with zipfile.ZipFile(src_path) as zin:
        entries = [(item, zin.read(item.filename)) for item in zin.infolist()]
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as zout:
        for item, data in entries:
            if item.filename == "word/document.xml":
                data = xml.encode("utf-8")
            zout.writestr(item, data)


def resolve_output(args, parser) -> str:
    if args.in_place:
        bak = args.file + ".bak"
        if not zipfile.is_zipfile(bak):
            shutil.copy2(args.file, bak)
            print(f"已备份原件 -> {bak}")
        return args.file
    if not args.out:
        parser.error("需要 -o 输出路径或 --in-place")
    return args.out


def make_para(text: str, style: str | None = None) -> str:
    ppr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
    return (
        f"<w:p>{ppr}<w:r>"
        f'<w:t xml:space="preserve">{escape(text)}</w:t>'
        f"</w:r></w:p>"
    )


def iter_paras(xml: str):
    """yield (序号, match) —— 序号与 analyze_docx.py 输出一致（1-based）。"""
    for i, m in enumerate(P_RE.finditer(xml), 1):
        yield i, m


# ── replace ──────────────────────────────────────────────

def cmd_replace(args, parser) -> None:
    _, xml = load_docx(args.file)
    find_esc = escape(args.find)
    with_esc = escape(args.replacement)

    hit_paras = [
        (i, para_text(m.group(0)))
        for i, m in iter_paras(xml)
        if args.find in para_text(m.group(0))
    ]

    # 策略 1：目标完整位于单个 <w:t> 内 —— 原位替换，完全保留格式
    n_hits = sum(m.count(find_esc) for m in re.findall(r"<w:t[^>]*>([\s\S]*?)</w:t>", xml))

    if n_hits == 0:
        # 目标被 Word 拆到多个 run —— 需要 merge 模式
        if not args.merge:
            print(f"未找到目标文本（可能被 Word 拆分到多个文本块）。含该文本的段落:")
            for i, t in hit_paras:
                print(f"  段落 {i}: {t.strip()[:50]}")
            print("加 --merge 以合并段落 run 后替换（段内局部格式会统一）。")
            sys.exit(2)
        if not hit_paras:
            print(f"错误: 文档中不存在文本「{args.find}」")
            sys.exit(1)
        new_xml = replace_via_merge(xml, hit_paras, args)
        print(f"已通过合并 run 替换 {len(hit_paras)} 个段落中的「{args.find}」")
    else:
        if n_hits > 1 and not args.all:
            print(f"「{args.find}」出现 {n_hits} 次。相关段落:")
            for i, t in hit_paras:
                print(f"  段落 {i}: {t.strip()[:50]}")
            print("确认全部替换请加 --all，或换更长的唯一文本。")
            sys.exit(2)
        new_xml = re.sub(
            r"<w:t[^>]*>[\s\S]*?</w:t>",
            lambda m: m.group(0).replace(find_esc, with_esc)
            if find_esc in m.group(0)
            else m.group(0),
            xml,
        )
        print(f"已替换 {n_hits if args.all else 1} 处:「{args.find}」→「{args.replacement}」")

    out = resolve_output(args, parser)
    save_docx(args.file, new_xml, out)
    print(f"已写入: {out}")


def replace_via_merge(xml: str, hit_paras, args) -> str:
    """对含目标的段落：保留段落属性与首个 run 格式，重建为单一文本块后替换。"""
    find_esc, with_esc = escape(args.find), escape(args.replacement)
    targets = {i for i, _ in hit_paras}
    out = []
    last = 0
    for i, m in iter_paras(xml):
        if i in targets:
            p = m.group(0)
            merged = para_text(p)
            if args.find not in merged:
                continue
            new_text = merged.replace(args.find, args.replacement)
            ppr_m = PPR_RE.search(p)
            rpr_m = RPR_RE.search(p)
            ppr = ppr_m.group(0) if ppr_m else ""
            rpr = rpr_m.group(0) if rpr_m else ""
            rebuilt = f"<w:p>{ppr}<w:r>{rpr}<w:t xml:space=\"preserve\">{escape(new_text)}</w:t></w:r></w:p>"
            out.append(xml[last : m.start()])
            out.append(rebuilt)
            last = m.end()
    out.append(xml[last:])
    return "".join(out)


# ── block ────────────────────────────────────────────────

def rebuild_tr(tr_xml: str, first_cell_text: str) -> str:
    """复制模板行结构：第一个单元格放标记文本，其余清空。保留各 tcPr 列宽。"""

    def fix_tc(m: re.Match, state={"first": True}) -> str:
        tcpr_m = TCPR_RE.search(m.group(2))
        tcpr = tcpr_m.group(0) if tcpr_m else ""
        text = first_cell_text if state["first"] else ""
        state["first"] = False
        para = make_para(text)
        return f"{m.group(1)}{tcpr}{para}{m.group(3)}"

    return TC_RE.sub(fix_tc, tr_xml)


def cmd_block(args, parser) -> None:
    _, xml = load_docx(args.file)
    tbls = list(TBL_RE.finditer(xml))
    if not (1 <= args.table <= len(tbls)):
        print(f"错误: --table {args.table} 超出范围（共 {len(tbls)} 个表格，先用 analyze_docx.py 查看）")
        sys.exit(1)
    tm = tbls[args.table - 1]
    rows = list(TR_RE.finditer(tm.group(0)))
    if not (1 <= args.template_row <= len(rows)):
        print(f"错误: --template-row {args.template_row} 超出范围（表格 {args.table} 共 {len(rows)} 行）")
        sys.exit(1)
    tr = rows[args.template_row - 1]

    start_row = rebuild_tr(tr.group(0), "{{#" + args.name + "}}")
    end_row = rebuild_tr(tr.group(0), "{{/" + args.name + "}}")

    # 在整个文档坐标系里拼接：表格内 tr 前后插行
    tr_abs_start = tm.start() + tr.start()
    tr_abs_end = tm.start() + tr.end()
    new_xml = (
        xml[:tr_abs_start]
        + start_row
        + tr.group(0)
        + end_row
        + xml[tr_abs_end:]
    )
    print(
        f"表格 {args.table} 第 {args.template_row} 行已设为模板行，"
        f"块名「{args.name}」（记得把模板行各单元格文本替换为 {{{{列key}}}}）"
    )
    out = resolve_output(args, parser)
    save_docx(args.file, new_xml, out)
    print(f"已写入: {out}")


# ── delete-row ───────────────────────────────────────────

def cmd_delete_row(args, parser) -> None:
    _, xml = load_docx(args.file)
    tbls = list(TBL_RE.finditer(xml))
    if not (1 <= args.table <= len(tbls)):
        print(f"错误: --table {args.table} 超出范围（共 {len(tbls)} 个表格）")
        sys.exit(1)
    tm = tbls[args.table - 1]
    rows = list(TR_RE.finditer(tm.group(0)))
    row_ids = sorted(
        {r for r in args.rows if 1 <= r <= len(rows)},
    )
    invalid = [r for r in args.rows if r not in row_ids]
    if invalid:
        print(f"警告: 行号 {invalid} 超出范围（表格 {args.table} 共 {len(rows)} 行），已忽略")
    if not row_ids:
        print("错误: 没有可删除的有效行")
        sys.exit(1)
    # 从后往前删，避免坐标位移
    new_tbl = tm.group(0)
    for r in reversed(row_ids):
        tr = rows[r - 1]
        new_tbl = new_tbl.replace(tr.group(0), "", 1)
    new_xml = xml[: tm.start()] + new_tbl + xml[tm.end():]
    print(f"已删除表格 {args.table} 的行: {row_ids}")
    out = resolve_output(args, parser)
    save_docx(args.file, new_xml, out)
    print(f"已写入: {out}")


# ── delete-paragraph ─────────────────────────────────────

def cmd_delete_paragraph(args, parser) -> None:
    _, xml = load_docx(args.file)
    paras = [m for _, m in iter_paras(xml)]
    ids = sorted({p for p in args.paragraphs if 1 <= p <= len(paras)})
    invalid = [p for p in args.paragraphs if p not in ids]
    if invalid:
        print(f"警告: 段落号 {invalid} 超出范围（共 {len(paras)} 段），已忽略")
    if not ids:
        print("错误: 没有可删除的有效段落")
        sys.exit(1)
    # 按坐标从文档中切除（避免子串误删）
    spans = sorted(paras[p - 1].span() for p in ids)
    out_parts = []
    last = 0
    for s, e in spans:
        out_parts.append(xml[last:s])
        last = e
    out_parts.append(xml[last:])
    xml = "".join(out_parts)
    print(f"已删除段落: {ids}（注意后续段落编号前移）")
    out = resolve_output(args, parser)
    save_docx(args.file, xml, out)
    print(f"已写入: {out}")


# ── report-section ───────────────────────────────────────

def cmd_report_section(args, parser) -> None:
    _, xml = load_docx(args.file)
    paras = [m for _, m in iter_paras(xml)]
    if not (1 <= args.after_paragraph <= len(paras)):
        print(f"错误: --after-paragraph {args.after_paragraph} 超出范围（共 {len(paras)} 段）")
        sys.exit(1)
    insert_at = paras[args.after_paragraph - 1].end()

    var = args.var
    block = (
        make_para(f"{{%p if ENABLE_{var} %}}")
        + make_para(args.title, style=None if args.heading in ("none", "") else args.heading)
        + make_para(f"{{{{p {var}_SUBDOC }}}}")
        + make_para("{%p endif %}")
    )
    new_xml = xml[:insert_at] + block + xml[insert_at:]
    print(
        f"已在段落 {args.after_paragraph} 后插入章节「{args.title}」"
        f"（ENABLE_{var} / {var}_SUBDOC，含 endif）"
    )
    out = resolve_output(args, parser)
    save_docx(args.file, new_xml, out)
    print(f"已写入: {out}")


# ── insert-paragraph ─────────────────────────────────────

def cmd_insert_paragraph(args, parser) -> None:
    _, xml = load_docx(args.file)
    paras = [m for _, m in iter_paras(xml)]
    if not (1 <= args.after_paragraph <= len(paras)):
        print(f"错误: --after-paragraph {args.after_paragraph} 超出范围（共 {len(paras)} 段）")
        sys.exit(1)
    insert_at = paras[args.after_paragraph - 1].end()
    style = None if args.style in ("none", "") else args.style
    new_xml = xml[:insert_at] + make_para(args.text, style) + xml[insert_at:]
    print(f"已在段落 {args.after_paragraph} 后插入文本段落")
    out = resolve_output(args, parser)
    save_docx(args.file, new_xml, out)
    print(f"已写入: {out}")


# ── choice ───────────────────────────────────────────────

def cmd_choice(args, parser) -> None:
    """插入勾选项：控制行 + 每选项一行「□ 文本」。"""
    _, xml = load_docx(args.file)
    paras = [m for _, m in iter_paras(xml)]
    if not (1 <= args.after_paragraph <= len(paras)):
        print(f"错误: --after-paragraph {args.after_paragraph} 超出范围（共 {len(paras)} 段）")
        sys.exit(1)
    insert_at = paras[args.after_paragraph - 1].end()

    lines = ["{{选项:" + args.key + "|" + args.mode + "}}"]
    lines += [args.marker + " " + opt for opt in args.options]
    block = "".join(make_para(t) for t in lines)
    new_xml = xml[:insert_at] + block + xml[insert_at:]
    print(f"已插入勾选项「{args.key}」（{args.mode}，{len(args.options)} 个选项，标记 {args.marker}）")
    out = resolve_output(args, parser)
    save_docx(args.file, new_xml, out)
    print(f"已写入: {out}")


# ── inline-choice ────────────────────────────────────────

SYM_RUN = (
    '<w:r><w:rPr><w:rFonts w:ascii="Wingdings" w:hAnsi="Wingdings"/></w:rPr>'
    '<w:sym w:font="Wingdings" w:char="00A3"/></w:r>'
)


def cmd_inline_choice(args, parser) -> None:
    """把「□ 男 □ 女」纯文本行内选项段转换为系统支持的符号行内格式。

    系统只识别 w:sym 字符码 00A3（空框）/0052（勾）的行内复选框；
    纯文本 □ 行内写法、以及 Word 默认插入的 F0A3 符号均不被识别。
    本命令自动从原段落提取选项并重建为：控制行 + 符号行内段。
    """
    _, xml = load_docx(args.file)
    paras = [m for _, m in iter_paras(xml)]
    if not (1 <= args.paragraph <= len(paras)):
        print(f"错误: --paragraph {args.paragraph} 超出范围（共 {len(paras)} 段）")
        sys.exit(1)
    target = paras[args.paragraph - 1]
    text = para_text(target.group(0)).strip()

    # 提取选项：按 □/☐/☑ 分割
    parts = [s.strip() for s in re.split(r"[□☐☑]", text) if s.strip()]
    if len(parts) < 2:
        print(f"错误: 段落 {args.paragraph} 中未发现 2 个及以上选项（文本: {text[:40]}）")
        sys.exit(1)

    sep = " " + (args.separator or "  ") + " "
    runs = []
    for i, opt in enumerate(parts):
        if i > 0:
            runs.append(f'<w:r><w:t xml:space="preserve">{escape(sep)}</w:t></w:r>')
        runs.append(SYM_RUN)
        runs.append(f'<w:r><w:t xml:space="preserve"> {escape(opt)} </w:t></w:r>')
    inline_para = f"<w:p>{''.join(runs)}</w:p>"

    key = args.key or "_".join(parts)
    # 前一段若已是本变量的控制行则不重复插入
    prev_ctrl = False
    if args.paragraph >= 2:
        prev_text = para_text(paras[args.paragraph - 2].group(0)).strip()
        m = re.match(r"\{\{选项:([\w\u4e00-\u9fff]+)\|(single|multiple)\}\}$", prev_text)
        if m:
            if args.key and m.group(1) != args.key:
                print(f"警告: 前一段已存在控制行「{prev_text}」，与 --key {args.key} 不一致，沿用前者的变量名")
            key = m.group(1)
            prev_ctrl = True
    replacement = ("" if prev_ctrl else make_para("{{选项:" + key + "|" + args.mode + "}}")) + inline_para
    new_xml = xml[: target.start()] + replacement + xml[target.end():]
    print(f"已转换行内勾选项: 变量「{key}」，选项 {parts}（符号 00A3 格式）" + ("（沿用已有控制行）" if prev_ctrl else ""))
    out = resolve_output(args, parser)
    save_docx(args.file, new_xml, out)
    print(f"已写入: {out}")


# ── CLI ──────────────────────────────────────────────────

def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)

    def add_common(p):
        p.add_argument("file", help=".docx 文件路径")
        p.add_argument("-o", "--out", help="输出到新文件（与 --in-place 二选一）")
        p.add_argument("--in-place", action="store_true", help="原地修改（首次自动备份 .bak）")

    p = sub.add_parser("replace", help="文本 → 占位符")
    add_common(p)
    p.add_argument("--find", required=True, help="要替换的原始文本")
    p.add_argument("--with", required=True, dest="with_", help="替换成的内容（如 {{ 报告人 }}）")
    p.add_argument("--all", action="store_true", help="替换全部出现（默认仅唯一匹配时替换）")
    p.add_argument("--merge", action="store_true", help="目标被 Word 拆分时合并段落 run 后替换")

    p = sub.add_parser("block", help="表格行 → 动态表格块模板行")
    add_common(p)
    p.add_argument("--table", type=int, required=True, help="表格编号（1-based）")
    p.add_argument("--template-row", type=int, required=True, help="模板行编号（1-based）")
    p.add_argument("--name", required=True, help="块名（中文/英文/下划线，唯一）")

    p = sub.add_parser("report-section", help="插入报告模板章节（flag/标题/subdoc/endif）")
    add_common(p)
    p.add_argument("--after-paragraph", type=int, required=True, help="插入位置：该段落之后（1-based）")
    p.add_argument("--title", required=True, help="章节标题文本")
    p.add_argument("--var", required=True, help="章节变量名（中文，如 工作概述）")
    p.add_argument("--heading", default="Heading1", help="标题样式（Heading1/Heading2/none）")

    p = sub.add_parser("insert-paragraph", help="插入自由文本段落")
    add_common(p)
    p.add_argument("--after-paragraph", type=int, required=True)
    p.add_argument("--text", required=True)
    p.add_argument("--style", default="none", help="段落样式（如 Heading1）")

    p = sub.add_parser("delete-row", help="删除表格行（如多余的数据行）")
    add_common(p)
    p.add_argument("--table", type=int, required=True, help="表格编号（1-based）")
    p.add_argument("--rows", type=int, nargs="+", required=True, help="要删除的行号（1-based，可多个）")

    p = sub.add_parser("delete-paragraph", help="删除段落（如报告模板中的样例正文）")
    add_common(p)
    p.add_argument("--paragraphs", type=int, nargs="+", required=True, help="段落号（1-based，可多个，先删大号）")

    p = sub.add_parser("choice", help="插入勾选项（控制行 + □ 选项行）")
    add_common(p)
    p.add_argument("--after-paragraph", type=int, required=True, help="插入位置：该段落之后（1-based）")
    p.add_argument("--key", required=True, help="变量名（如 支付方式）")
    p.add_argument("--mode", choices=["single", "multiple"], default="single", help="单选/多选")
    p.add_argument("--options", nargs="+", required=True, help="选项文本（可多个）")
    p.add_argument("--marker", default="□", help="选项标记字符（默认 □，也可 ☐）")

    p = sub.add_parser("inline-choice", help="把「□ 男 □ 女」行内选项段转为系统支持的符号格式")
    add_common(p)
    p.add_argument("--paragraph", type=int, required=True, help="目标段落号（1-based，含 □ 选项文本的段）")
    p.add_argument("--key", help="变量名（默认取选项文本拼接）")
    p.add_argument("--mode", choices=["single", "multiple"], default="single", help="单选/多选")
    p.add_argument("--separator", default="  ", help="选项之间的分隔文本（默认两个空格）")

    args = parser.parse_args()

    # replace 的 --with 通过 dest=with_ 传入，这里统一为 with 属性
    if args.cmd == "replace":
        args.replacement = args.with_
    func = {
        "replace": cmd_replace,
        "block": cmd_block,
        "delete-row": cmd_delete_row,
        "delete-paragraph": cmd_delete_paragraph,
        "report-section": cmd_report_section,
        "insert-paragraph": cmd_insert_paragraph,
        "choice": cmd_choice,
        "inline-choice": cmd_inline_choice,
    }[args.cmd]
    func(args, parser)


if __name__ == "__main__":
    main()
