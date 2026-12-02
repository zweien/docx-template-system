---
name: docx-templatize
description: 把 Word 文档（.docx）改造成 docx-template-system 可用的模板并本地验证语法：添加 {{ 占位符 }}、动态表格块 {{#块名}}、报告章节 {%p if %} 标记。当用户要在离线/内网环境把现有文档"模板化"、"做成模板"、"加占位符"、"改成周报/申请单/报告模板"，或拿到一份 Word 想让系统能按模板填表生成时使用——即使用户只说"把这个文件做成模板"。改造验证通过后，若已配置系统地址与管理员 API Token，还能直接上传、配置，并在征得用户确认后发布。
---

# DOCX 模板化改造

把用户提供的原始 Word 文档改造成符合 docx-template-system 语法的模板 .docx，验证通过后即可带去内网上传，供大家填表/撰写使用。

**改造在文件级完成（直接操作 OOXML），全程无需打开 Word、无需联网。**

## 第 0 步：确定模板类型

先问清（或从文件判断）用户要哪种，然后**读对应的 reference 再动手**：

| 类型 | 用途 | 细则 |
|------|------|------|
| 填表生成型（FILL） | 在线填表生成文档（周报、申请单、签收单…） | [references/fill-syntax.md](references/fill-syntax.md) |
| 报告撰写模板 | 报告中心在线撰写 + AI 写作，导出 .docx | [references/report-syntax.md](references/report-syntax.md) |
| 文件下载型（DOWNLOAD） | 打包一套文件供直接下载，**无需改造** | [references/download-syntax.md](references/download-syntax.md) |

DOWNLOAD 型直接告诉用户"原样上传即可"，不要做任何改造。

## 第 1 步：分析文档

```bash
python scripts/analyze_docx.py 原始文件.docx
```

输出段落清单（带编号/样式/正文 or 表格内）、表格清单（带行列内容）、已有标记。段落编号和表格编号是后续所有命令的定位依据。

## 第 2 步：与用户确认字段清单（不要跳过）

基于分析结果，把「原文本 → 模板写法」整理成表给用户确认。例如：

| 原文本 | 改成 | 说明 |
|--------|------|------|
| 张三 | `{{ 报告人 }}` | 每次填表变化 |
| 研发部 2026 年度 | `{{ 部门名称 }}` / `{{ 报告年度 }}` | 拆成两个变量更好填 |
| 表格 2 第 2-4 行 | 模板行 + `{{#任务清单}}` 块 | 行数不固定的明细 |

判断经验：

- **人名、日期、部门、编号、金额** → 占位符
- **打钩选项（□ 是 □ 否、多选配件清单）** → 勾选项（`{{选项:key|single/multiple}}`，见 fill-syntax.md）
- **行数会变的明细表格** → 表格块（模板行取一行有代表性的数据行，不是表头行）
- **整段都要重写的** → FILL 型给 `{{ 多行内容 }}`；报告型这是章节（SUBDOC）
- **永远不变的**（公司名、落款公章）→ 保留原文，别模板化
- 变量名用中文短标签（即表单字段名），同文档内不重复

## 第 3 步：执行改造

统一用 `scripts/templatize.py`，建议先 `cp` 一份工作副本再 `--in-place`（首次自动备份 .bak）。**每条命令做完看输出确认成功再下一条**：

```bash
# 文本 → 占位符（默认只在唯一匹配时替换；多处出现会列出段落让用户决定）
python scripts/templatize.py 工作副本.docx replace --find "报告人：张三" --with "报告人：{{ 报告人 }}" --in-place
#   提示"被 Word 拆分"时加 --merge（段落格式统一为首个 run 的格式）
#   确认替换所有出现时加 --all
#   多处出现时用「标签+值」这类更长文本让匹配唯一（如上例带"报告人："前缀）

# 明细表格 → 动态块（1-based；表格 N 的第 M 行设为模板行，前后自动插标记行）
python scripts/templatize.py 工作副本.docx block --table 1 --template-row 2 --name 任务清单 --in-place
#   之后把模板行各单元格的数据文本再逐个 replace 成 {{列key}}：
python scripts/templatize.py 工作副本.docx replace --find "机房扩容方案评审" --with "{{任务名称}}" --in-place

# 删除表格多余数据行（模板化时明细表只留一行作模板行）
python scripts/templatize.py 工作副本.docx delete-row --table 1 --rows 3 4 --in-place

# 删除段落（报告模板化时删掉样例正文；删除后注意段落编号前移，重新 analyze 定位）
python scripts/templatize.py 工作副本.docx delete-paragraph --paragraphs 6 7 --in-place

# 勾选项（控制行 + □ 选项行一次插全；mode: single 单选 / multiple 多选）
python scripts/templatize.py 工作副本.docx choice --after-paragraph 8 \
    --key 支付方式 --mode single --options 现金 转账 支票 --in-place

# 行内勾选项：「□ 男 □ 女」在系统 v0.11.2+ 已原生支持（自动拆分打钩），无需转换；
# 仅当内网系统为旧版本（≤v0.11.1），或原文档用的是 Word 默认插入的 Wingdings 符号（F0A3，
# 系统不识别）时，才需要本命令转换成合法符号格式
python scripts/templatize.py 工作副本.docx inline-choice --paragraph 6 --key 性别 --mode single --in-place

# 报告模板章节（四段式：flag/标题/SUBDOC/endif 一次插全）
python scripts/templatize.py 工作副本.docx report-section --after-paragraph 3 \
    --title "一、年度工作概述" --var 工作概述 --heading Heading1 --in-place

# 通用插段（标题、分隔等）
python scripts/templatize.py 工作副本.docx insert-paragraph --after-paragraph 5 \
    --text "六、其他说明" --style Heading1 --in-place
```

复杂结构改造中途可以随时重跑 `analyze_docx.py` 核对段落编号变化（插入段落后，后续编号会变，**务必重新分析再定位**）。

## 第 4 步：验证（必须，且要 PASS）

```bash
python scripts/validate_template.py 工作副本.docx --type fill     # FILL 型
python scripts/validate_template.py 工作副本.docx --type report   # 报告型
```

退出码 0 才算过。规则与系统解析器一致：占位符合法性、块配对且同表、章节四段式闭合（含 endif）、全角字符检测等。警告项逐条人工判断是否要修。

## 第 5 步：交付

产出两样东西：

1. **改造后的 .docx**（命名建议：`原文件名-模板.docx`）
2. **字段说明.md**——给上传的人看：模板类型、字段清单（key、含义、建议的输入类型/必填）、表格块的列定义、章节清单

字段说明示例：

```markdown
# 会议纪要 模板说明（填表生成型）

| 字段 | 说明 | 建议配置 |
|------|------|----------|
| 会议名称 | | 单行，必填 |
| 召开日期 | | 单行，必填 |
| 任务清单 | 明细表，列：任务/负责人/期限 | 明细表 |
```

## 第 6 步：上传到系统（可选）

改造并验证通过后，如果用户想把模板直接放进系统，并且已经设置了 `IDRL_API_URL`（系统地址）和 `IDRL_API_TOKEN`（必须是**管理员的读写令牌**，普通用户的令牌不能管理模板），就用 `scripts/idrl_api.py` 完成。没有这两个环境变量就跳过本步，回到手动上传：FILL → 模板库 → 新建模板（填表生成型）；报告 → 报告中心 → 报告模板。

```bash
# 1. 查重：是否已有同名模板
python scripts/idrl_api.py templates --status DRAFT --search 模板名
#    已发布的不加 --status 也能搜到；草稿和归档的只有管理员能搜

# 2a. 新建（填表生成型必须带 docx；创建后自动解析占位符并打印模板说明书）
python scripts/idrl_api.py upload --file 改造后.docx --name "会议纪要" \
    --description "部门例会、专题会议纪要" --category <分类ID> --tag <标签ID>
#    分类、标签的 ID 用 python scripts/idrl_api.py categories / tags 查

# 2b. 已有同名模板、要出新版本：替换工作稿（占位符按键名合并，已有配置保留）
python scripts/idrl_api.py replace <模板ID> --file 改造后.docx

# 3. 配置占位符（按键名，只写要改的字段）
python scripts/idrl_api.py configure <模板ID> --data 配置.json

# 4. 发布（见下面的规则）
python scripts/idrl_api.py publish <模板ID>
```

`配置.json` 是一个数组，由第 2 步与用户确认过的字段清单生成：

```json
[
  { "key": "会议名称", "required": true, "description": "填写正式会议名称" },
  { "key": "召开日期", "required": true },
  { "key": "任务清单", "inputType": "TABLE" }
]
```

可改的字段：`label`、`inputType`（TEXT / TEXTAREA / TABLE / CHOICE_SINGLE / CHOICE_MULTI）、`required`、`defaultValue`、`description`、`sortOrder`。没提到的占位符保持原样。

两条必须遵守的规则：

- **同名模板已存在时先问用户**：是给现有模板出新版本，还是另建一个。不要擅自覆盖。
- **发布前必须征得用户确认**：发布后全员立刻可用。把模板名和字段配置清单给用户看，用户明确同意后再执行 `publish`。用户没有说要发布，就停在未发布状态，并告知之后可以在系统里手动发布，或再让你执行 `publish`。

补充：

- 替换工作稿会让已发布的模板回到未发布状态；重新发布前大家用的仍是原版本，所以迭代是安全的。
- 想先看效果再发布：未发布的模板对管理员令牌也能校验和生成，可以按 `docx-generate` 技能的流程试填一份。

## 环境要求

- Python 3.8+（脚本仅用标准库 zipfile/re/argparse/urllib，无第三方依赖，离线可用）
- 第 6 步需要系统能被本机访问，并已设置环境变量 `IDRL_API_URL` 与 `IDRL_API_TOKEN`
- 若本机恰好运行着 docx-template-system 开发环境，可以额外把模板上传实测一遍解析；没有也不影响交付（validate 已覆盖解析规则）

## 失败排查

- `replace` 找不到文本：文本被 Word 拆分（拼写检查标记会打断 run）→ `--merge`；或文本在页眉页脚/文本框里（脚本只处理正文 document.xml，页眉在 header*.xml，需手动处理或把内容挪到正文）
- `--table/--template-row` 越界：改造后行号变了 → 重跑 analyze
- validate 报全角字符：让用户在 Word 里用英文输入法重输那处标记，或用 replace 修正
- 块生成不循环：见 fill-syntax.md 的失败对照表
