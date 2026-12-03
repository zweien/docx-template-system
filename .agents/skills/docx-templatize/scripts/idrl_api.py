#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""IDRL 填表系统开放接口的命令行客户端，仅使用 Python 标准库。

连接配置（环境变量）：
  IDRL_API_URL          系统地址，例如 http://10.0.0.5:8060
  IDRL_API_TOKEN        API Token（idrl_ 开头），在系统「个人设置 → API Token」创建
  IDRL_API_INSECURE     设为 1 时跳过 HTTPS 证书校验（仅用于自签名证书的内网地址）

退出码：0 成功；1 接口返回错误（校验不通过、权限不足等）；2 用法或配置错误。

子命令：
  templates              列出 / 搜索模板
  template ID            查看模板说明书
  validate ID            只校验不生成（--data 表单.json）
  generate ID            生成文档并保存（--data 表单.json）
  records                列出自己的生成记录
  fetch RECORD_ID        重新下载生成记录的文档
  --- 以下需要管理员的读写令牌 ---
  upload                 新建模板（上传 docx）
  replace ID             替换工作稿文件
  parse ID               重新解析占位符
  configure ID           保存占位符配置（--data 配置.json，可只写要改的字段）
  publish ID             发布模板
  archive ID / unarchive ID
  delete ID              删除模板（已发布的需先归档；--confirm 才会执行）
  categories             分类列表
  tags                   标签列表
"""

import argparse
import json
import os
import ssl
import sys
import uuid
from urllib import error as urlerror
from urllib import parse as urlparse
from urllib import request as urlrequest

TIMEOUT_SECONDS = 120

TYPE_LABELS = {
    "TEXT": "单行文本",
    "TEXTAREA": "多行文本",
    "TABLE": "明细表",
    "CHOICE_SINGLE": "单选",
    "CHOICE_MULTI": "多选",
}


class ApiError(Exception):
    def __init__(self, status, code, message, details=None, extra=None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details or []
        self.extra = extra or {}


class UsageError(Exception):
    pass


# ── 连接 ──


def _require_env(name, hint):
    value = os.environ.get(name, "").strip()
    if not value:
        raise UsageError("未设置环境变量 %s（%s）" % (name, hint))
    return value


def base_url():
    return _require_env("IDRL_API_URL", "系统地址，例如 http://10.0.0.5:8060").rstrip("/")


def token():
    return _require_env("IDRL_API_TOKEN", "在系统「个人设置 → API Token」创建")


def _ssl_context():
    if os.environ.get("IDRL_API_INSECURE", "").strip() in ("1", "true", "yes"):
        return ssl._create_unverified_context()
    return ssl.create_default_context()


def _decode_json(raw):
    if not raw:
        return None
    try:
        return json.loads(raw.decode("utf-8-sig"))
    except ValueError:
        return None


class _CrossOriginRedirectDenied(urlerror.URLError):
    pass


class _SafeRedirectHandler(urlrequest.HTTPRedirectHandler):
    """只跟随同源重定向：Authorization 头不允许流向其他站点，也不允许 HTTPS 降级。"""

    def __init__(self, origin):
        super().__init__()
        self._origin = origin  # (scheme, netloc)

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parts = urlparse.urlparse(newurl)
        if (parts.scheme, parts.netloc) != self._origin:
            raise _CrossOriginRedirectDenied("拒绝跟随跨源重定向：%s" % newurl)
        if self._origin[0] == "https" and parts.scheme != "https":
            raise _CrossOriginRedirectDenied(
                "拒绝跟随降级重定向（HTTPS → %s）" % parts.scheme
            )
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def request(method, path, params=None, body=None, raw=False, headers_extra=None):
    """发送请求。raw=False 时返回解析后的 JSON；raw=True 时返回 (字节, 响应头)。"""
    url = base_url() + path
    if params:
        clean = {k: v for k, v in params.items() if v is not None and v != ""}
        if clean:
            url += "?" + urlparse.urlencode(clean)
    headers = {"Authorization": "Bearer " + token(), "Accept": "application/json"}
    data = body
    if isinstance(body, (dict, list)):
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"
    if headers_extra:
        headers.update(headers_extra)
    req = urlrequest.Request(url, data=data, method=method, headers=headers)
    try:
        parts = urlparse.urlparse(url)
        handlers = [_SafeRedirectHandler((parts.scheme, parts.netloc))]
        context = _ssl_context()
        if context is not None:
            handlers.append(urlrequest.HTTPSHandler(context=context))
        opener = urlrequest.build_opener(*handlers)
        with opener.open(req, timeout=TIMEOUT_SECONDS) as resp:
            payload = resp.read()
            if raw:
                return payload, resp.headers
            return _decode_json(payload)
    except _CrossOriginRedirectDenied as exc:
        raise ApiError(0, "REDIRECT_DENIED", str(exc.reason))
    except urlerror.HTTPError as exc:
        raw_body = exc.read()
        parsed = _decode_json(raw_body)
        err = parsed.get("error") if isinstance(parsed, dict) else None
        if isinstance(err, dict):
            extra = {k: v for k, v in err.items() if k not in ("code", "message", "details")}
            raise ApiError(exc.code, err.get("code") or ("HTTP_%d" % exc.code),
                           err.get("message") or "", err.get("details"), extra)
        raise ApiError(exc.code, "HTTP_%d" % exc.code,
                       raw_body.decode("utf-8", "replace")[:300] or exc.reason)
    except urlerror.URLError as exc:
        raise ApiError(0, "UNREACHABLE", "无法连接系统（%s）：%s" % (base_url(), exc.reason))


def multipart(fields, files):
    """构造 multipart/form-data。files 为 (字段名, 文件名, 字节) 的列表。"""
    boundary = "----IDRLForm" + uuid.uuid4().hex
    parts = []
    for key, value in fields.items():
        if value is None:
            continue
        parts.append(('--%s\r\nContent-Disposition: form-data; name="%s"\r\n\r\n%s\r\n'
                      % (boundary, key, value)).encode("utf-8"))
    for field, filename, blob in files:
        # 文件名里的引号/反斜杠会破坏 multipart 边界语法，先做替换
        safe_name = filename.replace("\\", "_").replace('"', "_")
        head = ('--%s\r\nContent-Disposition: form-data; name="%s"; filename="%s"\r\n'
                'Content-Type: application/octet-stream\r\n\r\n' % (boundary, field, safe_name))
        parts.append(head.encode("utf-8") + blob + b"\r\n")
    parts.append(("--%s--\r\n" % boundary).encode("utf-8"))
    return b"".join(parts), "multipart/form-data; boundary=" + boundary


# ── 输出 ──


def emit(text=""):
    print(text)


def out_json(value):
    print(json.dumps(value, ensure_ascii=False, indent=2))


def describe_choice(ph):
    if ph.get("inputType") == "TABLE":
        cols = ph.get("columns") or []
        return "列：" + "、".join(c.get("label", c.get("key", "")) for c in cols) if cols else "（未配置列）"
    options = ph.get("options") or []
    if not options:
        return ""
    return "可选：" + "、".join(o.get("label", o.get("value", "")) for o in options)


def print_error(exc):
    emit("失败 [%s] %s" % (exc.code, exc.message))
    for item in exc.details or []:
        emit("  - %s：%s" % (item.get("key") or "（整体）", item.get("message", "")))
    for key, value in exc.extra.items():
        emit("  %s: %s" % (key, json.dumps(value, ensure_ascii=False)))


def read_json_file(path):
    try:
        with open(path, "r", encoding="utf-8-sig") as handle:
            return json.load(handle)
    except OSError as exc:
        raise UsageError("无法读取文件 %s：%s" % (path, exc.strerror or exc))
    except ValueError as exc:
        raise UsageError("文件 %s 不是合法的 JSON：%s" % (path, exc))


def read_form_data(path):
    """读取表单文件。既接受 {"formData": {...}}，也直接接受 {...}。"""
    data = read_json_file(path)
    if isinstance(data, dict) and "formData" in data:
        return data["formData"], data.get("customSuffix")
    if isinstance(data, dict):
        return data, None
    raise UsageError("表单文件 %s 应是一个 JSON 对象" % path)


def template_brief(item):
    kind = "填表生成型" if item.get("deliveryMode") == "FILL" else "文件下载型"
    parts = [item.get("id", ""), item.get("name", ""), kind]
    if item.get("status") and item.get("status") != "PUBLISHED":
        parts.append("状态：" + item.get("status"))
    if item.get("version") is not None:
        parts.append("v%s" % item.get("version"))
    if item.get("category"):
        parts.append("分类：" + item["category"].get("name", ""))
    if item.get("tags"):
        parts.append("标签：" + "、".join(t.get("name", "") for t in item["tags"]))
    if item.get("description"):
        parts.append("简介：" + item["description"])
    return " | ".join(str(p) for p in parts)


def print_manifest(manifest):
    emit("# %s（%s）" % (manifest.get("name"), "填表生成型" if manifest.get("deliveryMode") == "FILL" else "文件下载型"))
    if manifest.get("description"):
        emit(manifest["description"])
    meta = []
    if manifest.get("category"):
        meta.append("分类：" + manifest["category"].get("name", ""))
    if manifest.get("tags"):
        meta.append("标签：" + "、".join(t.get("name", "") for t in manifest["tags"]))
    if manifest.get("version") is not None:
        meta.append("当前版本：v%s，发布于 %s" % (manifest["version"], manifest.get("publishedAt")))
    if meta:
        emit("  ".join(meta))
    if manifest.get("status") and manifest.get("status") != "PUBLISHED":
        emit("状态：%s（未发布的模板不能生成）" % manifest["status"])
    emit()

    if manifest.get("fillAssistPrompt"):
        emit("## AI 填充提示词（模板作者的填写指引）")
        emit(manifest["fillAssistPrompt"])
        emit()

    placeholders = manifest.get("placeholders") or []
    if placeholders:
        emit("## 字段")
        emit("| 键名 | 标签 | 类型 | 必填 | 取值 | 备注 |")
        emit("|------|------|------|------|------|------|")
        for ph in placeholders:
            notes = (ph.get("description") or "").replace("\n", " ").replace("|", "｜")
            default = ("默认：%s" % ph["defaultValue"]) if ph.get("defaultValue") else ""
            notes = " ".join(x for x in (default, notes) if x)
            emit("| %s | %s | %s | %s | %s | %s |" % (
                ph.get("key", ""), ph.get("label", ""), TYPE_LABELS.get(ph.get("inputType"), ph.get("inputType", "")),
                "是" if ph.get("required") else "", describe_choice(ph), notes))
        emit()

    if manifest.get("attachments"):
        emit("## 参考附件")
        for att in manifest["attachments"]:
            emit("- %s（%s 字节）" % (att.get("originalFileName", ""), att.get("fileSize", 0)))
        emit()

    if manifest.get("files"):
        emit("## 文件")
        for item in manifest["files"]:
            emit("- %s（%s 字节）" % (item.get("fileName", ""), item.get("fileSize", 0)))
        emit()

    if manifest.get("warnings"):
        emit("## 告警")
        for warning in manifest["warnings"]:
            emit("- %s" % warning)
        emit()

    endpoints = manifest.get("endpoints") or {}
    if endpoints.get("generate"):
        emit("生成命令：python idrl_api.py generate %s --data 表单.json" % manifest["id"])
    emit("模板 ID：%s" % manifest.get("id", ""))


# ── 子命令 ──


def cmd_templates(args):
    result = request("GET", "/api/v1/templates", params={
        "search": args.search, "categoryId": args.category, "tagId": args.tag,
        "deliveryMode": args.type, "pageSize": args.limit, "status": args.status,
    })
    items = (result or {}).get("data") or []
    if args.json:
        out_json(result)
        return
    if not items:
        emit("没有找到匹配的模板。")
        return
    page = result.get("page") or {}
    emit("共 %s 个模板，显示 %s 个：" % (page.get("total", len(items)), len(items)))
    for item in items:
        emit("- " + template_brief(item))
    if page.get("totalPages", 1) > 1:
        emit("（还有更多，用 --limit 取更多，或用 --search 缩小范围）")


def cmd_template(args):
    manifest = request("GET", "/api/v1/templates/" + urlparse.quote(args.id, safe=""))
    data = (manifest or {}).get("data") or {}
    if args.json:
        out_json(data)
    else:
        print_manifest(data)


def cmd_validate(args):
    form_data, _ = read_form_data(args.data)
    result = request("POST", "/api/v1/templates/%s/validate" % urlparse.quote(args.id, safe=""), body={"formData": form_data})
    if args.json:
        out_json(result)
    else:
        emit("校验通过。")


def _ensure_document_response(headers):
    """生成/下载接口应返回文档字节；拿到 HTML 说明配置或登录有问题，直接报错而不是存成坏文件。"""
    content_type = (headers.get("Content-Type") or "").lower()
    if "text/html" in content_type or "application/json" in content_type:
        raise ApiError(
            502,
            "UNEXPECTED_RESPONSE",
            "接口返回了网页而非文档（请检查 IDRL_API_URL 是否指向系统地址）",
        )


def cmd_generate(args):
    form_data, suffix = read_form_data(args.data)
    payload = {"formData": form_data}
    suffix = args.suffix or suffix
    if suffix:
        payload["customSuffix"] = suffix
    blob, headers = request("POST", "/api/v1/templates/%s/generate" % urlparse.quote(args.id, safe=""),
                            body=payload, raw=True)
    _ensure_document_response(headers)
    file_name = os.path.basename(urlparse.unquote(headers.get("X-File-Name", ""))) or "generated.docx"
    out_path = args.out or file_name
    with open(out_path, "wb") as handle:
        handle.write(blob)
    emit(json.dumps({
        "recordId": headers.get("X-Record-Id", ""),
        "file": os.path.abspath(out_path),
        "fileName": file_name,
        "bytes": len(blob),
    }, ensure_ascii=False))


def cmd_records(args):
    result = request("GET", "/api/v1/records", params={"pageSize": args.limit, "templateId": args.template})
    items = (result or {}).get("data") or []
    if args.json:
        out_json(result)
        return
    if not items:
        emit("没有生成记录。")
        return
    for item in items:
        emit("- %s | %s | %s | %s | %s" % (item.get("id", ""), item.get("templateName", ""), item.get("status", ""),
                                          item.get("fileName", ""), item.get("createdAt", "")))


def cmd_fetch(args):
    blob, headers = request("GET", "/api/v1/records/%s/download" % urlparse.quote(args.id, safe=""), raw=True)
    _ensure_document_response(headers)
    out_path = args.out or os.path.basename(urlparse.unquote(headers.get("Content-Disposition", "record.docx").split("filename*=UTF-8''")[-1]))
    with open(out_path, "wb") as handle:
        handle.write(blob)
    emit(json.dumps({"file": os.path.abspath(out_path), "bytes": len(blob)}, ensure_ascii=False))


def cmd_upload(args):
    with open(args.file, "rb") as handle:
        blob = handle.read()
    body, content_type = multipart(
        {"name": args.name, "description": args.description, "categoryId": args.category,
         "tagIds": ",".join(args.tag or []) or None, "deliveryMode": args.type},
        [("file", os.path.basename(args.file), blob)],
    )
    result = request("POST", "/api/v1/templates", body=body,
                     headers_extra={"Content-Type": content_type})
    data = (result or {}).get("data") or {}
    if args.json:
        out_json(result)
        return
    emit("已新建模板：%s（%s）" % (data.get("name", ""), data.get("id", "")))
    if data.get("warnings"):
        for warning in data["warnings"]:
            emit("告警：%s" % warning)
    if not args.yes:
        print_manifest(data)


def cmd_replace(args):
    with open(args.file, "rb") as handle:
        blob = handle.read()
    body, content_type = multipart({}, [("file", os.path.basename(args.file), blob)])
    result = request("PUT", "/api/v1/templates/" + urlparse.quote(args.id, safe=""), body=body,
                     headers_extra={"Content-Type": content_type})
    data = (result or {}).get("data") or {}
    emit("已替换工作稿：%s" % data.get("name", ""))
    emit("模板已回到未发布状态，需要重新发布；占位符已按键名合并。")
    for warning in data.get("warnings") or []:
        emit("告警：%s" % warning)
    if data.get("placeholders") is not None:
        for ph in data["placeholders"]:
            emit("- %s | %s | %s" % (ph.get("key", ""), ph.get("label", ""), TYPE_LABELS.get(ph.get("inputType"), "")))


def cmd_parse(args):
    result = request("POST", "/api/v1/templates/%s/parse" % urlparse.quote(args.id, safe=""))
    for ph in (result or {}).get("data") or []:
        emit("- %s | %s | %s%s" % (ph.get("key", ""), ph.get("label", ""), TYPE_LABELS.get(ph.get("inputType"), ""),
                                   " | 必填" if ph.get("required") else ""))


def cmd_configure(args):
    """按模板说明书合并配置：只改配置文件里写了的字段，其余保持不变。"""
    manifest = (request("GET", "/api/v1/templates/" + urlparse.quote(args.id, safe="")) or {}).get("data") or {}
    current = {ph["key"]: ph for ph in manifest.get("placeholders") or []}
    overrides = read_json_file(args.data)
    if isinstance(overrides, dict):
        overrides = [{"key": key, **(value if isinstance(value, dict) else {"description": value})}
                     for key, value in overrides.items()]
    if not isinstance(overrides, list):
        raise UsageError("配置文件应是一个数组，或以键名为键的对象")

    allowed = {
        "label", "inputType", "required", "defaultValue", "sortOrder",
        "description", "enablePicker", "sourceTableId", "sourceField",
    }
    merged, seen = [], set()
    for item in overrides:
        key = item.get("key")
        if key not in current:
            raise UsageError("模板里没有占位符「%s」" % key)
        base = current[key]
        source = base.get("source") or {}
        entry = {
            "key": key,
            "label": base.get("label") or key,
            "inputType": base.get("inputType") or "TEXT",
            "required": bool(base.get("required")),
            "defaultValue": base.get("defaultValue"),
            "sortOrder": base.get("sortOrder", 0),
            "enablePicker": bool(base.get("enablePicker")),
            "description": base.get("description"),
            # 数据源配置一并回传，避免整份提交时被清空
            "sourceTableId": source.get("dataTableId"),
            "sourceField": source.get("field"),
        }
        for field in allowed:
            if field in item:
                entry[field] = item[field]
        merged.append(entry)
        seen.add(key)
    # 未提及的占位符原样带回（接口要求整份提交）
    for key, base in current.items():
        if key in seen:
            continue
        source = base.get("source") or {}
        merged.append({
            "key": key,
            "label": base.get("label") or key,
            "inputType": base.get("inputType") or "TEXT",
            "required": bool(base.get("required")),
            "defaultValue": base.get("defaultValue"),
            "sortOrder": base.get("sortOrder", 0),
            "enablePicker": bool(base.get("enablePicker")),
            "description": base.get("description"),
            "sourceTableId": source.get("dataTableId"),
            "sourceField": source.get("field"),
        })

    result = request("PUT", "/api/v1/templates/%s/placeholders" % urlparse.quote(args.id, safe=""),
                     body={"placeholders": merged})
    for ph in (result or {}).get("data") or []:
        emit("- %s | %s | %s%s%s" % (ph.get("key", ""), ph.get("label", ""), TYPE_LABELS.get(ph.get("inputType"), ""),
                                      " | 必填" if ph.get("required") else "",
                                      " | " + (ph.get("description") or "").replace("\n", " ") if ph.get("description") else ""))


def cmd_publish(args):
    result = request("POST", "/api/v1/templates/%s/publish" % urlparse.quote(args.id, safe=""))
    data = (result or {}).get("data") or {}
    emit("已发布：版本 %s，发布时间 %s" % (data.get("version", ""), data.get("publishedAt", "")))


def cmd_status_change(args):
    # 子命令名就是动作：archive / unarchive
    action = args.command
    result = request("POST", "/api/v1/templates/%s/%s" % (urlparse.quote(args.id, safe=""), action))
    emit("已%s：%s" % ("归档" if action == "archive" else "取消归档", (result or {}).get("data", {}).get("status", "")))


def cmd_delete(args):
    path = "/api/v1/templates/" + urlparse.quote(args.id, safe="")
    if not args.confirm:
        try:
            request("DELETE", path)
        except ApiError as exc:
            print_error(exc)
            return 1
        return 0
    result = request("DELETE", path + "?confirm=1")
    emit("已删除：%s" % json.dumps((result or {}).get("data"), ensure_ascii=False))
    return 0


def cmd_list_simple(args, path):
    result = request("GET", path)
    items = (result or {}).get("data") or []
    if args.json:
        out_json(result)
        return
    for item in items:
        extra = "（%s 个模板）" % item["templateCount"] if item.get("templateCount") is not None else ""
        emit("- %s | %s%s" % (item.get("id", ""), item.get("name", ""), extra))


# ── 入口 ──


def build_parser():
    parser = argparse.ArgumentParser(prog="idrl_api.py", description="IDRL 填表系统开放接口客户端")
    sub = parser.add_subparsers(dest="command", required=True)

    def add(name, func, help_text):
        parser = sub.add_parser(name, help=help_text, description=help_text)
        parser.set_defaults(func=func)
        parser.add_argument("--json", action="store_true", help="输出原始 JSON")
        return parser

    p = add("templates", cmd_templates, "列出 / 搜索模板")
    p.add_argument("--search", help="按名称或简介搜索")
    p.add_argument("--category", help="分类 ID")
    p.add_argument("--tag", help="标签 ID")
    p.add_argument("--type", choices=["FILL", "DOWNLOAD"], help="填表生成型或文件下载型")
    p.add_argument("--limit", type=int, default=50, help="最多显示多少个（默认 50）")
    p.add_argument("--status", choices=["DRAFT", "PUBLISHED", "ARCHIVED"], help="按状态筛选（仅管理员）")

    p = add("template", cmd_template, "查看模板说明书")
    p.add_argument("id", help="模板 ID")

    p = add("validate", cmd_validate, "只校验不生成")
    p.add_argument("id", help="模板 ID")
    p.add_argument("--data", required=True, help="表单数据 JSON 文件")

    p = add("generate", cmd_generate, "生成文档并保存")
    p.add_argument("id", help="模板 ID")
    p.add_argument("--data", required=True, help="表单数据 JSON 文件")
    p.add_argument("--suffix", help="文件名后缀")
    p.add_argument("--out", help="保存路径（默认存到当前目录，文件名取自系统）")

    p = add("records", cmd_records, "列出自己的生成记录")
    p.add_argument("--limit", type=int, default=20)
    p.add_argument("--template", help="只看某个模板的记录")

    p = add("fetch", cmd_fetch, "重新下载生成记录的文档")
    p.add_argument("id", help="生成记录 ID")
    p.add_argument("--out", help="保存路径")

    p = add("upload", cmd_upload, "新建模板并上传 docx（管理员）")
    p.add_argument("--file", required=True, help="docx 文件路径")
    p.add_argument("--name", required=True, help="模板名称")
    p.add_argument("--description", help="模板简介")
    p.add_argument("--category", help="分类 ID")
    p.add_argument("--tag", action="append", help="标签 ID，可重复")
    p.add_argument("--type", choices=["FILL", "DOWNLOAD"], default="FILL")
    p.add_argument("--yes", action="store_true", help="只输出结果，不再打印模板说明书")

    p = add("replace", cmd_replace, "替换工作稿文件（管理员）")
    p.add_argument("id", help="模板 ID")
    p.add_argument("--file", required=True, help="新的 docx 文件路径")

    p = add("parse", cmd_parse, "重新解析占位符（管理员）")
    p.add_argument("id", help="模板 ID")

    p = add("configure", cmd_configure, "保存占位符配置（管理员）")
    p.add_argument("id", help="模板 ID")
    p.add_argument("--data", required=True, help="配置 JSON 文件")

    p = add("publish", cmd_publish, "发布模板（管理员）")
    p.add_argument("id", help="模板 ID")

    for action in ("archive", "unarchive"):
        p = add(action, cmd_status_change, "%s模板（管理员）" % ("归档" if action == "archive" else "取消归档"))
        p.add_argument("id", help="模板 ID")

    p = add("delete", cmd_delete, "删除模板（管理员；不带 --confirm 只预告影响）")
    p.add_argument("id", help="模板 ID")
    p.add_argument("--confirm", action="store_true", help="确认删除")

    p = add("categories", lambda a: cmd_list_simple(a, "/api/v1/categories"), "分类列表")
    p = add("tags", lambda a: cmd_list_simple(a, "/api/v1/tags"), "标签列表")
    return parser


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    args = build_parser().parse_args(argv)
    try:
        code = args.func(args)
        return code or 0
    except UsageError as exc:
        sys.stderr.write("用法错误：%s\n" % exc)
        return 2
    except ApiError as exc:
        print_error(exc)
        return 1


if __name__ == "__main__":
    sys.exit(main())
