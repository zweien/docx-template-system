#!/usr/bin/env python3
"""上传前本地验证模板语法，规则与 docx-template-system 解析器/渲染引擎一致。

零第三方依赖（仅标准库），可直接在离线内网机器运行。

用法:
    python validate_template.py <file.docx> --type fill     # 填表生成型（FILL）
    python validate_template.py <file.docx> --type report   # 报告撰写模板

退出码: 0=通过（可有警告） 1=存在错误
"""
from __future__ import annotations

import re
import sys
import zipfile
from html import unescape

P_RE = re.compile(r"<w:p[\s>][\s\S]*?</w:p>")
T_RE = re.compile(r"<w:t[^>]*>([\s\S]*?)</w:t>")
TBL_RE = re.compile(r"<w:tbl>[\s\S]*?</w:tbl>")

errors: list[str] = []
warnings: list[str] = []
oks: list[str] = []


def para_text(p_xml: str) -> str:
    return "".join(unescape(m) for m in T_RE.findall(p_xml))


MARKER_RE = re.compile(r"[□☐☑]")


def parse_option_line(text: str):
    """与系统解析器一致的选项行判定：支持框在前（□ 男）与框在后（男 □），
    行内多选项一并拆分。行首或行尾必须是框，避免正文误判。返回 labels 或 None。"""
    t = text.strip()
    if not t or not MARKER_RE.search(t):
        return None
    if not (MARKER_RE.match(t[0]) or MARKER_RE.match(t[-1])):
        return None
    labels = [s.strip() for s in MARKER_RE.split(t) if s.strip()]
    return labels or None


def check_fullwidth(text: str) -> None:
    """全角花括号/百分号是模板失败的头号原因（中文输入法常见）。"""
    for ch, name in [("｛", "全角左花括号"), ("｝", "全角右花括号"), ("％", "全角百分号")]:
        if ch in text:
            errors.append(f"发现{name}「{ch}」——必须替换为半角（切换英文输入法重输）")


def validate_fill(xml: str) -> None:
    para_matches = list(P_RE.finditer(xml))
    paras = [para_text(m.group(0)) for m in para_matches]
    positions = [m.start() for m in para_matches]
    tbl_spans = [(m.start(), m.end()) for m in re.finditer(r"<w:tbl>[\s\S]*?</w:tbl>", xml)]
    cell_spans = [(m.start(), m.end()) for m in re.finditer(r"<w:tc>[\s\S]*?</w:tc>", xml)]

    def cell_of(pos: int):
        for k, (s, e) in enumerate(cell_spans):
            if s <= pos < e:
                return k
        return None

    # 全角字符检查
    check_fullwidth("".join(paras))

    # Word 默认符号复选框（F0A3/F052）不被系统识别——只认 00A3/0052
    for bad_char in ("F0A3", "F052", "f0a3", "f052"):
        if 'w:char="%s"' % bad_char in xml:
            errors.append(
                '发现 w:sym 字符码 ' + bad_char + '（Word 默认插入的 Wingdings 符号）——系统只识别 00A3/0052，'
                "上传会解析失败。请用 templatize.py inline-choice 重建该行内勾选项"
            )

    # 勾选项控制行：{{选项:key|single/multiple}}，其后须紧跟 □ 选项行
    choice_ctrl_strict = re.compile(r"\{\{\s*选项:([\w\u4e00-\u9fff]+)\|(single|multiple)\s*\}\}")
    choice_ctrl_loose = re.compile(r"\{\{\s*选项:[^}]*\}\}")
    option_line = re.compile(r"^([□☐☑])\s*(.+)$")
    stop_line = re.compile(
        r"\{\{[#/]?|\{%|\{\{p\s|\{\{\s*选项:"
    )
    # 表格块标记段落流（块内不允许勾选项）——深度计数
    block_mark_re = re.compile(r"\{\{[#/]\s*([^}]+?)\s*\}\}")
    in_block_at: list[bool] = []
    _depth = 0
    for _t in paras:
        _m = block_mark_re.fullmatch(_t.strip())
        if _m:
            if _t.strip().startswith("{{#"):
                _depth += 1
            else:
                _depth = max(0, _depth - 1)
            in_block_at.append(False)  # 标记行自身不算块内
        else:
            in_block_at.append(_depth > 0)

    i = 0
    while i < len(paras):
        t = paras[i]
        strict_m = choice_ctrl_strict.search(t)
        loose_m = choice_ctrl_loose.search(t)
        if loose_m and not strict_m:
            errors.append("勾选项控制行「" + loose_m.group(0).strip() + "」格式错误——正确写法 {{选项:变量名|single}} 或 {{选项:变量名|multiple}}")
            i += 1
            continue
        if strict_m:
            key, mode = strict_m.group(1), strict_m.group(2)
            ctrl_pos = positions[i]
            if in_block_at[i]:
                errors.append("勾选项「" + key + "」位于动态表格块内部——块内列不支持勾选项语法（解析会失败），改为 {{列key}} 文本占位符")

            opts = []
            j = i + 1
            last_opt_idx = None
            inline_found = False
            while j < len(paras):
                nxt = paras[j].strip()
                pxml = para_matches[j].group(0)
                # 符号行内段（w:sym 00A3/0052 + 文本交替）是合法格式
                if re.search(r'w:char="(00A3|0052)"', pxml, re.IGNORECASE):
                    inline_opts = [
                        t.strip()
                        for t in re.findall(
                            r'w:char="(?:00A3|0052)"[^>]*/>\s*</w:r><w:r[^>]*>(?:<w:rPr>[\s\S]*?</w:rPr>)?<w:t[^>]*>([^<]+)</w:t>',
                            pxml, re.IGNORECASE,
                        )
                        if t.strip()
                    ]
                    if inline_opts:
                        oks.append(
                            "勾选项「" + key + "」（" + mode + "）行内符号格式，选项: " + "、".join(inline_opts)
                        )
                    else:
                        warnings.append(
                            "勾选项「" + key + "」的行内符号段中未提取到选项文本（sym 后须紧跟选项文字）"
                        )
                    inline_found = True
                    j += 1
                    break
                if not nxt:
                    j += 1  # 系统解析会过滤空段落，此处跳过保持一致
                    continue
                if stop_line.search(nxt):
                    break
                parsed_opt = parse_option_line(nxt)
                if parsed_opt is None:
                    break
                sub = parsed_opt
                if len(sub) >= 2:
                    # 行内多选项（一段里多个选项）：新版系统已原生支持拆分；旧版（≤v0.11.1）会当成一个长选项
                    opts.extend(sub)
                    last_opt_idx = j
                    warnings.append(
                        "选项行「" + nxt[:30] + "」为行内多选项（" + "、".join(sub) + "）——系统 v0.11.2+ 原生支持自动拆分打钩；"
                        "若内网部署的是旧版本（≤v0.11.1），请用 inline-choice 命令转为符号格式，或拆成每项一段"
                    )
                else:
                    opts.append(sub[0])
                    last_opt_idx = j
                j += 1
            if not opts and not inline_found:
                errors.append("勾选项「" + key + "」后面没有选项行——控制行之后须紧跟「□ 选项文本」段落（每项一段）")
            elif opts and last_opt_idx is not None:
                # 渲染按「同一段落序列」处理：控制行与选项行必须同单元格（或同在正文）
                ctrl_cell = cell_of(ctrl_pos)
                last_opt_cell = cell_of(positions[last_opt_idx])
                if ctrl_cell != last_opt_cell:
                    warnings.append(
                        "勾选项「" + key + "」的控制行与选项行不在同一个单元格——解析能通过但生成时不会打钩，"
                        "请把控制行和全部选项行放到同一个单元格内（同一段落序列）"
                    )
                else:
                    oks.append("勾选项「" + key + "」（" + mode + "）选项: " + "、".join(opts))
            elif opts:
                oks.append("勾选项「" + key + "」（" + mode + "）选项: " + "、".join(opts))
            i = j
            continue
        i += 1

    # 简单占位符与块标记（先移除勾选项控制行，避免误判为非法占位符）
    ph_re = re.compile(r"\{\{\s*([^{}#/%]+?)\s*\}\}")
    block_open = re.compile(r"\{\{#\s*([^}]+?)\s*\}\}")
    block_close = re.compile(r"\{\{/\s*([^}]+?)\s*\}\}")

    cleaned = [choice_ctrl_loose.sub("", t) for t in paras]
    keys: list[str] = []
    for t in cleaned:
        keys.extend(k for k in ph_re.findall(t) if not k.startswith("p "))

    opens: list[str] = []
    closes: list[str] = []
    for t in paras:
        opens.extend(block_open.findall(t))
        closes.extend(block_close.findall(t))

    for k in keys:
        if not re.fullmatch(r"[\w\u4e00-\u9fff]+", k):
            errors.append(f"占位符「{k}」含非常规字符（仅支持中文/英文/数字/下划线）")

    n_choices = sum(1 for t in paras if choice_ctrl_strict.search(t))
    if not keys and not opens and not n_choices:
        errors.append("未发现任何占位符——FILL 型模板必须至少有 1 个 {{ 占位符 }} 或勾选项，否则无法发布")
    else:
        oks.append(f"简单占位符 {len(keys)} 个: {', '.join(dict.fromkeys(keys))}")

    # 块配对
    for name in opens:
        if opens.count(name) > 1:
            errors.append(f"块「{name}」的起始标记出现 {opens.count(name)} 次（每个块只能一对）")
    for name in closes:
        if name not in opens:
            errors.append("块结束标记「{{/" + name + "}}」没有对应的起始标记")
    for name in opens:
        if name not in closes:
            errors.append("块起始标记「{{#" + name + "}}」没有对应的结束标记")

    # 块必须位于同一个表格内：按表格文本域检查
    tbl_texts = [m.group(0) for m in TBL_RE.finditer(xml)]
    for name in dict.fromkeys(opens):
        open_ok = any("{{#" + name + "}}" in para_text_of(tbl) for tbl in tbl_texts)
        close_ok = any("{{/" + name + "}}" in para_text_of(tbl) for tbl in tbl_texts)
        same = any(
            "{{#" + name + "}}" in para_text_of(tbl) and "{{/" + name + "}}" in para_text_of(tbl)
            for tbl in tbl_texts
        )
        if not same and (open_ok or close_ok):
            if open_ok and close_ok and not same:
                errors.append(f"块「{name}」的起始/结束标记不在同一个表格内")
        if same:
            oks.append(f"表格块「{name}」配对正确且位于同一表格")

    # 块内模板行应有列定义
    for name in dict.fromkeys(opens):
        for tbl in tbl_texts:
            tp = para_text_of(tbl)
            if "{{#" + name + "}}" in tp and "{{/" + name + "}}" in tp:
                inner = tp.split("{{#" + name + "}}", 1)[1].split("{{/" + name + "}}", 1)[0]
                cols = ph_re.findall(inner)
                if not cols:
                    warnings.append(f"块「{name}」内部未发现 {{{{列key}}}} 列定义——生成时该块将没有数据列")
                else:
                    oks.append(f"块「{name}」列定义: {', '.join(cols)}")
                break


def para_text_of(tbl_xml: str) -> str:
    return "".join(unescape(m) for m in T_RE.findall(tbl_xml))


def validate_report(xml: str) -> None:
    paras = [para_text(m.group(0)).strip() for m in P_RE.finditer(xml)]
    check_fullwidth("".join(paras))

    scalar_re = re.compile(r"\{\{\s*([^{}#/%]+?)\s*\}\}")
    subdoc_re = re.compile(r"\{\{p\s+([^}]+?)\s*\}\}")
    flag_re = re.compile(r"\{%p\s+if\s+([A-Z_][A-Z0-9_\u4e00-\u9fff]*|[\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*)\s*%\}")
    # 用户易错：漏写 if
    no_if_re = re.compile(r"\{%p\s+(?!if\b|endif\b)([^%}]+)%\}")

    flags: list[str] = []
    subdocs: list[str] = []
    endif_count = 0

    for t in paras:
        flags.extend(flag_re.findall(t))
        subdocs.extend(subdoc_re.findall(t))
        endif_count += len(re.findall(r"\{%p\s+endif\s*%\}", t))
        for bad in no_if_re.findall(t):
            errors.append("段落级标签「{%p " + bad.strip() + "%}」缺少 if——正确写法为 {%p if 变量 %}")

        # 标记必须独占段落
        if flag_re.search(t) and t != flag_re.search(t).group(0):
            warnings.append(f"flag 标记未独占段落:「{t[:40]}」——须单独成段，否则解析可能失败")
        for sd in subdoc_re.findall(t):
            m = subdoc_re.search(t)
            if t != m.group(0):
                warnings.append(f"子文档占位符「{m.group(0)}」未独占段落——须单独成段")

    # endif 配对（顺序栈检查）
    depth = 0
    for t in paras:
        for f in flag_re.findall(t):
            depth += 1
        endif_count_t = len(re.findall(r"\{%p\s+endif\s*%\}", t))
        depth -= endif_count_t
        if depth < 0:
            errors.append("出现多余的 {%p endif %}")
            depth = 0
    if depth > 0:
        errors.append("有 " + str(depth) + " 个 {%p if %} 未闭合——缺少 {%p endif %}（渲染导出会直接失败）")

    # flag ↔ subdoc 配对（ENABLE_X ↔ X_SUBDOC）
    for f in flags:
        var = f[len("ENABLE_"):] if f.startswith("ENABLE_") else f
        if var + "_SUBDOC" not in subdocs:
            warnings.append("flag「ENABLE_" + var + "」没有对应的子文档占位符「{{p " + var + "_SUBDOC }}」")
    for sd in subdocs:
        var = sd[:-len("_SUBDOC")] if sd.endswith("_SUBDOC") else sd
        if "ENABLE_" + var not in flags:
            warnings.append(f"子文档占位符「{sd}」没有 ENABLE_{var} flag，将默认启用")
        else:
            oks.append(f"章节「{var}」四段式结构完整")

    if not flags and not subdocs:
        errors.append("未发现任何章节结构——报告模板至少应有 1 组 {%p if ENABLE_X %}...{%p endif %}")

    # 上下文变量（先移除 subdoc 占位符，避免 {{p X_SUBDOC }} 被误提取）
    ctx = []
    for t in paras:
        clean_t = subdoc_re.sub("", t)
        for k in scalar_re.findall(clean_t):
            if not k.startswith("ENABLE_") and k not in ctx:
                ctx.append(k)
    for k in ctx:
        if k.startswith("ENABLE_"):
            continue
        if not re.fullmatch(r"[\w\u4e00-\u9fff]+", k):
            warnings.append(f"上下文变量「{k}」含非常规字符")
    if ctx:
        oks.append(f"上下文变量 {len(ctx)} 个: {', '.join(ctx)}")


def main() -> None:
    import argparse

    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("file")
    ap.add_argument("--type", choices=["fill", "report"], default="fill")
    args = ap.parse_args()

    try:
        with zipfile.ZipFile(args.file) as z:
            xml = z.read("word/document.xml").decode("utf-8")
    except (zipfile.BadZipFile, KeyError) as e:
        print(f"FAIL 无法读取文档: {e}")
        sys.exit(1)

    if args.type == "fill":
        validate_fill(xml)
    else:
        validate_report(xml)

    print(f"# 验证结果（类型: {args.type}）")
    for ok in oks:
        print(f"  [OK] {ok}")
    for w in warnings:
        print(f"  [警告] {w}")
    for e in errors:
        print(f"  [错误] {e}")

    if errors:
        print(f"\nFAIL: {len(errors)} 个错误，{len(warnings)} 个警告——请修复后再上传")
        sys.exit(1)
    print(f"\nPASS: 通过（{len(warnings)} 个警告）——可上传到系统")
    sys.exit(0)


if __name__ == "__main__":
    main()
