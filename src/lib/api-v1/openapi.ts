/**
 * 开放接口的 OpenAPI 说明，挂在 GET /api/v1/openapi.json（不需要令牌）。
 * 与 src/app/api/v1 下的路由一一对应；对应关系由 openapi.test.ts 保证。
 */

const T = "/api/v1";

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const binary = { type: "string", format: "binary" };
const str = (description?: string) => ({ type: "string", description });

const jsonContent = (schema: unknown, example?: unknown) => ({
  "application/json": { schema, ...(example !== undefined ? { example } : {}) },
});

const multipart = (properties: Record<string, unknown>, required?: string[]) => ({
  "multipart/form-data": { schema: { type: "object", properties, required } },
});

const param = (
  name: string,
  schema: Record<string, unknown>,
  description: string,
  extra: Record<string, unknown> = {}
) => ({ name, in: "query", required: false, schema, description, ...extra });

const pathParam = (name: string, description: string) => ({
  name,
  in: "path",
  required: true,
  schema: { type: "string" },
  description,
});

const idParam = pathParam("id", "模板 ID");

const pageParams = (max: number) => [
  param("page", { type: "integer", minimum: 1, default: 1 }, "页码，从 1 开始"),
  param("pageSize", { type: "integer", minimum: 1, maximum: max, default: 20 }, `每页数量，最大 ${max}`),
];

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const binaryResponse = (contentType: string, description: string, headers: Record<string, unknown> = {}) => ({
  description,
  content: { [contentType]: { schema: binary } },
  ...(Object.keys(headers).length ? { headers } : {}),
});

const dispositionHeaders = {
  "Content-Disposition": {
    schema: { type: "string" },
    description: "文件名用 filename*=UTF-8'' 编码",
  },
};

const errorDescriptions: Record<string, string> = {
  "400": "参数错误或表单数据未通过校验（`details` 给出字段级明细）",
  "401": "缺少或无效的 API Token",
  "403": "权限不足（需要管理员，或令牌为只读）",
  "404": "资源不存在，或对当前令牌不可见",
  "409": "状态冲突（如模板未发布、需先归档、需要确认）",
  "500": "服务器内部错误（如渲染失败）",
};

const errorResponse = (...statuses: string[]) =>
  Object.fromEntries(
    statuses.map((status) => [
      status,
      {
        description: errorDescriptions[status],
        content: jsonContent(ref("Error")),
      },
    ])
  );

const okJson = (status: string, schema: unknown, description: string, example?: unknown) => ({
  [status]: { description, content: jsonContent(schema, example) },
});

/** 纯读取：任何有效令牌 */
const READ = { security: [{ bearerAuth: [] }] };
/** 生成：读写令牌（不要求管理员） */
const WRITE = { security: [{ bearerAuth: [] }] };
/** 模板管理：管理员且读写令牌 */
const ADMIN = { security: [{ bearerAuth: [] }] };

const dataPage = (itemSchema: unknown) => ({
  type: "object",
  properties: { data: { type: "array", items: itemSchema }, page: ref("PageInfo") },
  required: ["data", "page"],
});

const dataOf = (schema: unknown) => ({
  type: "object",
  properties: { data: schema },
  required: ["data"],
});

const FORM_DATA_PROP = {
  type: "object",
  description:
    "表单数据，键为占位符的键名。" +
    "文本类为字符串；单选为选项文字；多选为选项文字数组；明细表为对象数组（键为列名）。" +
    "可选项缺失按空值处理，必填项缺失、未知键、不在选项内的取值都会被拒绝。",
  additionalProperties: true,
  example: {
    请假人: "张三",
    所属部门: "办公室",
    请假类型: "事假",
    技能: ["Java", "Go"],
    采购明细: [{ 品名: "打印机", 数量: "2" }],
  },
};

export const openapiDocument = {
  openapi: "3.1.0",
  info: {
    title: "IDRL 填表系统 开放接口",
    version: "1.0.0",
    description: [
      "供外部程序（如 Coding Agent）选用模板、生成文档、管理模板的 HTTP 接口。",
      "",
      "## 认证",
      "在请求头带上 `Authorization: Bearer idrl_…`。令牌在系统「个人设置 → API Token」创建，代表其持有者：能做的事不超过持有者在界面上能做的。",
      "- 只读令牌：只能查询。",
      "- 读写令牌：查询 + 生成文档。",
      "- 管理员的读写令牌：另可管理模板（新建、配置、发布、归档、删除）。",
      "",
      "## 约定",
      "- 成功：`{ \"data\": … }`；列表另带 `page`。",
      "- 失败：`{ \"error\": { \"code\", \"message\", \"details?\" } }`，`details` 是字段级明细。",
      "- 所有接口路径都以 `/api/v1` 开头，拼在系统地址之后。",
      "",
      "## 典型流程",
      "1. `GET /templates` 按名称或简介搜索，用分类、标签、类型筛选。",
      "2. `GET /templates/{id}` 取模板说明书，了解每个占位符的类型、必填、可选项和备注。",
      "3. （可选）`POST /templates/{id}/validate` 自查表单数据。",
      "4. `POST /templates/{id}/generate` 生成，响应即 docx 字节，响应头 `X-Record-Id` 为生成记录编号。",
      "5. 需要时用 `GET /records/{id}/download` 重新下载。",
    ].join("\n"),
  },
  servers: [{ url: "/", description: "相对于系统地址" }],
  tags: [
    { name: "模板", description: "发现模板、模板说明书、模板文件" },
    { name: "生成", description: "校验表单数据、生成文档、生成记录" },
    { name: "模板管理", description: "新建、配置、发布、归档、删除（管理员）" },
    { name: "分类与标签", description: "模板的分类与标签" },
    { name: "数据表", description: "主数据表的查询与记录读写" },
  ],
  security: [{ bearerAuth: [] }],
  paths: {
    [`${T}/templates`]: {
      get: {
        tags: ["模板"],
        summary: "列出模板",
        description:
          "默认只返回已发布的模板。管理员可用 `status` 查看草稿与归档模板。搜索匹配名称与简介。",
        ...READ,
        parameters: [
          ...pageParams(100),
          param("search", { type: "string" }, "搜索关键词（名称、简介）"),
          param("categoryId", { type: "string" }, "按分类筛选"),
          param("tagId", { type: "string" }, "按标签筛选"),
          param("deliveryMode", { type: "string", enum: ["FILL", "DOWNLOAD"] }, "填表生成型或文件下载型"),
          param("status", { type: "string", enum: ["DRAFT", "PUBLISHED", "ARCHIVED"] }, "按状态筛选，仅管理员"),
        ],
        responses: {
          ...okJson("200", dataPage(ref("TemplateSummary")), "模板列表"),
          ...errorResponse("401", "403"),
        },
      },
      post: {
        tags: ["模板管理"],
        summary: "新建模板",
        description:
          "填表生成型必须带 docx 文件，创建后自动解析占位符并返回模板说明书。文件下载型可不带文件，之后通过 `files` 接口上传。",
        ...ADMIN,
        requestBody: {
          required: true,
          content: multipart(
            {
              name: str("模板名称，必填"),
              description: str("模板简介"),
              categoryId: str("分类 ID"),
              tagIds: str("标签 ID，多个用逗号分隔，也可重复出现"),
              deliveryMode: { type: "string", enum: ["FILL", "DOWNLOAD"], default: "FILL" },
              file: { ...binary, description: "docx 文件（填表生成型必填）" },
            },
            ["name"]
          ),
        },
        responses: {
          ...okJson("201", dataOf(ref("TemplateManifest")), "已创建"),
          ...errorResponse("400", "401", "403"),
        },
      },
    },
    [`${T}/templates/{id}`]: {
      get: {
        tags: ["模板"],
        summary: "模板说明书",
        description:
          "选用并填写这份模板所需的全部信息：简介、分类、标签、各占位符的类型与约束、备注、AI 填充提示词、参考附件。草稿与归档模板仅管理员可见。",
        ...READ,
        parameters: [idParam],
        responses: {
          ...okJson("200", dataOf(ref("TemplateManifest")), "模板说明书"),
          ...errorResponse("401", "404"),
        },
      },
      patch: {
        tags: ["模板管理"],
        summary: "修改模板基本信息",
        description: "状态不能在这里修改：发布、归档、取消归档请使用对应接口。",
        ...ADMIN,
        parameters: [idParam],
        requestBody: { required: true, content: jsonContent(ref("TemplatePatch")) },
        responses: {
          ...okJson("200", dataOf(ref("TemplateManifest")), "已更新"),
          ...errorResponse("400", "401", "403", "404"),
        },
      },
      put: {
        tags: ["模板管理"],
        summary: "替换工作稿文件",
        description:
          "仅填表生成型。替换后模板回到未发布状态，重新发布前大家用的仍是原发布版本；占位符按键名合并：还在的保留配置，消失的删除，新出现的用默认值。",
        ...ADMIN,
        parameters: [idParam],
        requestBody: {
          required: true,
          content: multipart(
            {
              file: { ...binary, description: "新的 docx 文件，必填" },
              name: str("模板名称"),
              description: str("模板简介"),
              categoryId: str("分类 ID"),
              tagIds: str("标签 ID，多个用逗号分隔"),
              fillAssistPrompt: str("AI 填充提示词"),
            },
            ["file"]
          ),
        },
        responses: {
          ...okJson("200", dataOf(ref("TemplateManifest")), "已替换；`warnings` 里可能有解析告警"),
          ...errorResponse("400", "401", "403", "404"),
        },
      },
      delete: {
        tags: ["模板管理"],
        summary: "删除模板",
        description:
          "已发布的模板必须先归档。不带 `confirm` 时不执行删除，而是返回 409（`CONFIRM_REQUIRED`）和将被连带删除的生成记录、草稿数量，确认后带上 `confirm=1` 重试。删除不可撤销。",
        ...ADMIN,
        parameters: [
          idParam,
          param("confirm", { type: "string", enum: ["1", "true"] }, "确认删除"),
        ],
        responses: {
          ...okJson("200", dataOf({ type: "object", properties: { deleted: { type: "boolean" } } }), "已删除"),
          ...errorResponse("401", "403", "404", "409"),
        },
      },
    },
    [`${T}/templates/{id}/file`]: {
      get: {
        tags: ["模板"],
        summary: "下载模板文件",
        description:
          "已发布模板给当前发布版本（填表生成型为 docx，文件下载型为 zip 包）。草稿与归档模板仅管理员可取。",
        ...READ,
        parameters: [idParam, param("inline", { type: "string", enum: ["1"] }, "为 1 时内联展示")],
        responses: {
          "200": binaryResponse(DOCX, "模板文件", dispositionHeaders),
          ...errorResponse("401", "404"),
        },
      },
    },
    [`${T}/templates/{id}/validate`]: {
      post: {
        tags: ["生成"],
        summary: "只校验不生成",
        description: "返回与生成接口相同的字段级错误，供调用方在生成前自查。管理员还可校验草稿模板。",
        ...READ,
        parameters: [idParam],
        requestBody: {
          required: true,
          content: jsonContent({ type: "object", properties: { formData: FORM_DATA_PROP }, required: ["formData"] }),
        },
        responses: {
          ...okJson(
            "200",
            dataOf({ type: "object", properties: { valid: { type: "boolean" }, normalized: { type: "object", additionalProperties: true } }, required: ["valid", "normalized"] }),
            "校验通过，`normalized` 为规范化后的数据"
          ),
          ...errorResponse("400", "401", "404"),
        },
      },
    },
    [`${T}/templates/{id}/generate`]: {
      post: {
        tags: ["生成"],
        summary: "生成文档",
        description:
          "严格校验后渲染，响应即 docx 字节。校验不通过返回 400，不会留下生成记录。每次成功生成都会在持有人名下留下一条生成记录。",
        ...WRITE,
        parameters: [idParam],
        requestBody: {
          required: true,
          content: jsonContent(
            {
              type: "object",
              properties: {
                formData: FORM_DATA_PROP,
                customSuffix: str("文件名后缀，可省略"),
              },
              required: ["formData"],
            },
            { formData: { 请假人: "张三", 请假类型: "事假" } }
          ),
        },
        responses: {
          "200": binaryResponse(DOCX, "生成的文档", {
            ...dispositionHeaders,
            "X-Record-Id": { schema: { type: "string" }, description: "生成记录编号" },
          }),
          ...errorResponse("400", "401", "404", "409", "500"),
        },
      },
    },
    [`${T}/templates/{id}/parse`]: {
      post: {
        tags: ["模板管理"],
        summary: "重新解析占位符",
        description: "按工作稿文件重新解析占位符，按键名合并：还在的保留配置，消失的删除，新出现的用默认值。",
        ...ADMIN,
        parameters: [idParam],
        responses: {
          ...okJson("200", dataOf({ type: "array", items: ref("PlaceholderConfig") }), "解析后的占位符"),
          ...errorResponse("400", "401", "403", "404"),
        },
      },
    },
    [`${T}/templates/{id}/placeholders`]: {
      put: {
        tags: ["模板管理"],
        summary: "批量保存占位符配置",
        description: "设置各占位符的标签、类型、必填、默认值、备注、排序等。",
        ...ADMIN,
        parameters: [idParam],
        requestBody: {
          required: true,
          content: jsonContent({ type: "object", properties: { placeholders: { type: "array", items: ref("PlaceholderConfig") } }, required: ["placeholders"] }),
        },
        responses: {
          ...okJson("200", dataOf({ type: "array", items: ref("PlaceholderConfig") }), "保存后的占位符"),
          ...errorResponse("400", "401", "403", "404"),
        },
      },
    },
    [`${T}/templates/{id}/publish`]: {
      post: {
        tags: ["模板管理"],
        summary: "发布模板",
        description: "把工作稿固定为一个新版本，发布后全员可用。填表生成型至少要有一个占位符，文件下载型至少要有一个文件。",
        ...ADMIN,
        parameters: [idParam],
        responses: {
          ...okJson(
            "200",
            dataOf({ type: "object", properties: { version: { type: "integer" }, publishedAt: { type: "string", format: "date-time" } }, required: ["version", "publishedAt"] }),
            "已发布"
          ),
          ...errorResponse("400", "401", "403", "404", "409"),
        },
      },
    },
    [`${T}/templates/{id}/archive`]: {
      post: {
        tags: ["模板管理"],
        summary: "归档模板",
        description: "把已发布的模板下架：对填表人不可见、不能生成，历史生成记录保留。只有已发布的模板可以归档。",
        ...ADMIN,
        parameters: [idParam],
        responses: {
          ...okJson("200", dataOf(ref("TemplateStatus")), "已归档"),
          ...errorResponse("401", "403", "404", "409"),
        },
      },
    },
    [`${T}/templates/{id}/unarchive`]: {
      post: {
        tags: ["模板管理"],
        summary: "取消归档",
        description: "把已归档的模板恢复为已发布，沿用原来的发布版本。",
        ...ADMIN,
        parameters: [idParam],
        responses: {
          ...okJson("200", dataOf(ref("TemplateStatus")), "已恢复为已发布"),
          ...errorResponse("401", "403", "404", "409"),
        },
      },
    },
    [`${T}/templates/{id}/attachments`]: {
      get: {
        tags: ["模板"],
        summary: "参考附件列表",
        description: "模板作者挂在上面的示例或说明文件（如成功案例、PDF），供填表人参考。",
        ...READ,
        parameters: [idParam],
        responses: {
          ...okJson("200", dataOf({ type: "array", items: ref("AttachmentItem") }), "参考附件"),
          ...errorResponse("401", "404"),
        },
      },
      post: {
        tags: ["模板管理"],
        summary: "上传参考附件",
        description: "可一次上传多个文件。",
        ...ADMIN,
        parameters: [idParam],
        requestBody: {
          required: true,
          content: multipart({ files: { type: "array", items: binary, description: "一个或多个文件" } }, ["files"]),
        },
        responses: {
          ...okJson("201", dataOf({ type: "array", items: ref("AttachmentItem") }), "已上传的附件"),
          ...errorResponse("400", "401", "403", "404"),
        },
      },
    },
    [`${T}/templates/{id}/attachments/{attachmentId}`]: {
      delete: {
        tags: ["模板管理"],
        summary: "删除参考附件",
        ...ADMIN,
        parameters: [idParam, pathParam("attachmentId", "附件 ID")],
        responses: {
          ...okJson("200", dataOf({ type: "object", properties: { deleted: { type: "boolean" } } }), "已删除"),
          ...errorResponse("401", "403", "404"),
        },
      },
    },
    [`${T}/templates/{id}/attachments/{attachmentId}/file`]: {
      get: {
        tags: ["模板"],
        summary: "下载参考附件",
        ...READ,
        parameters: [idParam, pathParam("attachmentId", "附件 ID"), param("inline", { type: "string", enum: ["1"] }, "为 1 时内联展示")],
        responses: {
          "200": { description: "附件内容", content: { "application/octet-stream": { schema: binary } } },
          ...errorResponse("401", "404"),
        },
      },
    },
    [`${T}/templates/{id}/screenshot`]: {
      post: {
        tags: ["模板管理"],
        summary: "上传模板截图",
        description: "列表里的预览图。",
        ...ADMIN,
        parameters: [idParam],
        requestBody: { required: true, content: multipart({ file: binary }, ["file"]) },
        responses: {
          ...okJson("200", dataOf({ type: "object", properties: { screenshot: { type: "string" } } }), "已上传"),
          ...errorResponse("400", "401", "403", "404"),
        },
      },
      delete: {
        tags: ["模板管理"],
        summary: "删除模板截图",
        ...ADMIN,
        parameters: [idParam],
        responses: {
          ...okJson("200", dataOf({ type: "object", properties: { deleted: { type: "boolean" } } }), "已删除"),
          ...errorResponse("401", "403", "404"),
        },
      },
    },
    [`${T}/templates/{id}/files`]: {
      get: {
        tags: ["模板"],
        summary: "文件下载型的文件清单",
        description: "已发布的对所有令牌可见；草稿与归档仅管理员可见。",
        ...READ,
        parameters: [idParam],
        responses: {
          ...okJson("200", dataOf({ type: "array", items: ref("TemplateFile") }), "文件清单"),
          ...errorResponse("400", "401", "403", "404"),
        },
      },
      post: {
        tags: ["模板管理"],
        summary: "上传文件（文件下载型）",
        description: "添加一个文件，并重新打包。",
        ...ADMIN,
        parameters: [idParam],
        requestBody: { required: true, content: multipart({ file: binary }, ["file"]) },
        responses: {
          ...okJson("201", dataOf({ type: "array", items: ref("TemplateFile") }), "上传后的文件清单"),
          ...errorResponse("400", "401", "403", "404"),
        },
      },
    },
    [`${T}/templates/{id}/files/{fileName}`]: {
      get: {
        tags: ["模板"],
        summary: "下载单个文件（文件下载型）",
        ...READ,
        parameters: [idParam, pathParam("fileName", "文件名"), param("inline", { type: "string", enum: ["1"] }, "为 1 时内联展示")],
        responses: {
          "200": { description: "文件内容", content: { "application/octet-stream": { schema: binary } } },
          ...errorResponse("401", "403", "404"),
        },
      },
      delete: {
        tags: ["模板管理"],
        summary: "删除单个文件（文件下载型）",
        description: "删除后重新打包。",
        ...ADMIN,
        parameters: [idParam, pathParam("fileName", "文件名")],
        responses: {
          ...okJson("200", dataOf({ type: "object", properties: { deleted: { type: "boolean" } } }), "已删除并重新打包"),
          ...errorResponse("400", "401", "403", "404"),
        },
      },
    },
    [`${T}/categories`]: {
      get: {
        tags: ["分类与标签"],
        summary: "分类列表",
        ...READ,
        responses: {
          ...okJson("200", dataOf({ type: "array", items: ref("Category") }), "分类"),
          ...errorResponse("401"),
        },
      },
      post: {
        tags: ["分类与标签"],
        summary: "新建分类",
        ...ADMIN,
        requestBody: {
          required: true,
          content: jsonContent({ type: "object", properties: { name: str("分类名称"), sortOrder: { type: "integer" } }, required: ["name"] }),
        },
        responses: {
          ...okJson("201", dataOf(ref("Category")), "已创建"),
          ...errorResponse("400", "401", "403", "409"),
        },
      },
    },
    [`${T}/tags`]: {
      get: {
        tags: ["分类与标签"],
        summary: "标签列表",
        ...READ,
        responses: {
          ...okJson("200", dataOf({ type: "array", items: ref("Tag") }), "标签"),
          ...errorResponse("401"),
        },
      },
      post: {
        tags: ["分类与标签"],
        summary: "新建标签",
        ...ADMIN,
        requestBody: { required: true, content: jsonContent({ type: "object", properties: { name: str("标签名称") }, required: ["name"] }) },
        responses: {
          ...okJson("201", dataOf(ref("Tag")), "已创建"),
          ...errorResponse("400", "401", "403", "409"),
        },
      },
    },
    [`${T}/records`]: {
      get: {
        tags: ["生成"],
        summary: "生成记录列表",
        description: "令牌持有人的生成记录。",
        ...READ,
        parameters: [
          ...pageParams(100),
          param("status", { type: "string", enum: ["PENDING", "COMPLETED", "FAILED"] }, "按状态筛选"),
          param("templateId", { type: "string" }, "按模板筛选"),
        ],
        responses: {
          ...okJson("200", dataPage(ref("RecordItem")), "生成记录"),
          ...errorResponse("401"),
        },
      },
    },
    [`${T}/records/{id}`]: {
      get: {
        tags: ["生成"],
        summary: "生成记录详情",
        description: "持有人本人或管理员可读。",
        ...READ,
        parameters: [pathParam("id", "生成记录 ID")],
        responses: {
          ...okJson("200", dataOf(ref("RecordDetail")), "生成记录"),
          ...errorResponse("401", "404"),
        },
      },
    },
    [`${T}/records/{id}/download`]: {
      get: {
        tags: ["生成"],
        summary: "下载生成的文档",
        description: "持有人本人或管理员可下载；重新发布模板不影响已生成的文档。",
        ...READ,
        parameters: [pathParam("id", "生成记录 ID"), param("inline", { type: "string", enum: ["1"] }, "为 1 时内联展示")],
        responses: {
          "200": binaryResponse(DOCX, "生成的文档", dispositionHeaders),
          ...errorResponse("401", "404"),
        },
      },
    },
    [`${T}/data-tables`]: {
      get: {
        tags: ["数据表"],
        summary: "数据表列表",
        ...READ,
        responses: {
          ...okJson("200", dataOf({ type: "array", items: ref("DataTableListItem") }), "数据表"),
          ...errorResponse("401"),
        },
      },
    },
    [`${T}/data-tables/{id}`]: {
      get: {
        tags: ["数据表"],
        summary: "数据表结构",
        ...READ,
        parameters: [pathParam("id", "数据表 ID")],
        responses: {
          ...okJson("200", dataOf(ref("DataTableDetail")), "表结构"),
          ...errorResponse("401", "404"),
        },
      },
    },
    [`${T}/data-tables/{id}/records`]: {
      get: {
        tags: ["数据表"],
        summary: "查询数据记录",
        ...READ,
        parameters: [
          ...pageParams(100),
          param("search", { type: "string" }, "全文搜索"),
        ],
        responses: {
          ...okJson("200", dataOf(ref("PaginatedRecords")), "数据记录"),
          ...errorResponse("401", "404"),
        },
      },
      post: {
        tags: ["数据表"],
        summary: "创建数据记录",
        description: "需要管理员且读写令牌。",
        ...ADMIN,
        parameters: [pathParam("id", "数据表 ID")],
        requestBody: {
          required: true,
          content: jsonContent({ type: "object", properties: { data: { type: "object", additionalProperties: true } }, required: ["data"] }),
        },
        responses: {
          ...okJson("201", dataOf(ref("DataRecordItem")), "已创建"),
          ...errorResponse("400", "401", "403", "404"),
        },
      },
    },
    [`${T}/data-tables/{id}/records/{recordId}`]: {
      patch: {
        tags: ["数据表"],
        summary: "更新数据记录",
        description: "需要管理员且读写令牌。",
        ...ADMIN,
        parameters: [pathParam("id", "数据表 ID"), pathParam("recordId", "记录 ID")],
        requestBody: {
          required: true,
          content: jsonContent({ type: "object", properties: { data: { type: "object", additionalProperties: true } }, required: ["data"] }),
        },
        responses: {
          ...okJson("200", dataOf(ref("DataRecordItem")), "已更新"),
          ...errorResponse("400", "401", "403", "404"),
        },
      },
      delete: {
        tags: ["数据表"],
        summary: "删除数据记录",
        description: "需要管理员且读写令牌。",
        ...ADMIN,
        parameters: [pathParam("id", "数据表 ID"), pathParam("recordId", "记录 ID")],
        responses: {
          ...okJson("200", dataOf({ type: "object", properties: { deleted: { type: "boolean" } } }), "已删除"),
          ...errorResponse("401", "403", "404"),
        },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", description: "API Token，形如 `idrl_…`" },
    },
    schemas: {
      Error: {
        type: "object",
        required: ["code", "message"],
        properties: {
          code: str("错误码，如 VALIDATION_ERROR、NOT_FOUND、TEMPLATE_PUBLISHED、CONFIRM_REQUIRED"),
          message: str("给人看的说明"),
          details: { type: "array", items: ref("FieldError"), description: "字段级明细" },
          impact: {
            type: "object",
            nullable: true,
            description: "删除模板需确认时，将被连带删除的数量",
            properties: { records: { type: "integer" }, drafts: { type: "integer" }, versions: { type: "integer" }, status: { type: "string" } },
          },
          recordId: { type: "string", nullable: true, description: "渲染失败时已建立的生成记录编号" },
        },
      },
      FieldError: {
        type: "object",
        required: ["key", "code", "message"],
        properties: {
          key: str("占位符键名；整体性错误为空串"),
          code: { type: "string", enum: ["REQUIRED", "UNKNOWN_KEY", "INVALID_TYPE", "INVALID_OPTION", "INVALID_ROW", "UNKNOWN_COLUMN", "INVALID_INPUT"] },
          message: str("说明"),
        },
      },
      PageInfo: {
        type: "object",
        required: ["page", "pageSize", "total", "totalPages"],
        properties: { page: { type: "integer" }, pageSize: { type: "integer" }, total: { type: "integer" }, totalPages: { type: "integer" } },
      },
      Category: {
        type: "object",
        properties: { id: str(), name: str(), sortOrder: { type: "integer" }, templateCount: { type: "integer", description: "该分类下已发布模板的数量" } },
      },
      Tag: {
        type: "object",
        properties: { id: str(), name: str(), templateCount: { type: "integer", description: "带该标签的已发布模板的数量" } },
      },
      TemplateStatus: {
        type: "object",
        properties: { id: str(), status: { type: "string", enum: ["DRAFT", "PUBLISHED", "ARCHIVED"] } },
      },
      TemplateSummary: {
        type: "object",
        properties: {
          id: str(),
          name: str(),
          description: str("简介"),
          deliveryMode: { type: "string", enum: ["FILL", "DOWNLOAD"], description: "填表生成型或文件下载型" },
          status: { type: "string", enum: ["DRAFT", "PUBLISHED", "ARCHIVED"] },
          category: { ...ref("Category"), nullable: true },
          tags: { type: "array", items: ref("Tag") },
          version: { type: "integer", nullable: true, description: "当前发布版本号；从未发布为 null" },
          publishedAt: { type: "string", format: "date-time", nullable: true },
          placeholderCount: { type: "integer" },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      ManifestPlaceholder: {
        type: "object",
        properties: {
          key: str("占位符键名，表单数据以此为准"),
          label: str("显示名"),
          inputType: { type: "string", enum: ["TEXT", "TEXTAREA", "TABLE", "CHOICE_SINGLE", "CHOICE_MULTI"] },
          required: { type: "boolean" },
          defaultValue: { type: "string", nullable: true },
          sortOrder: { type: "integer" },
          description: { type: "string", nullable: true, description: "字段备注，Markdown" },
          options: { type: "array", items: { type: "object", properties: { value: str(), label: str() } }, description: "单选 / 多选的可选值，取值就是显示文字" },
          columns: { type: "array", items: { type: "object", properties: { key: str(), label: str() } }, description: "明细表的列" },
          source: { type: "object", nullable: true, properties: { dataTableId: str(), field: { type: "string", nullable: true } }, description: "取值来源" },
          enablePicker: { type: "boolean" },
        },
      },
      TemplateManifest: {
        description: "模板说明书",
        allOf: [
          ref("TemplateSummary"),
          {
            type: "object",
            properties: {
              placeholders: { type: "array", items: ref("ManifestPlaceholder") },
              fillAssistPrompt: { type: "string", nullable: true, description: "模板作者写给 AI 的专属填写指引" },
              dataTable: { type: "object", nullable: true, properties: { id: str(), name: str() } },
              attachments: { type: "array", items: ref("AttachmentItem") },
              files: { type: "array", items: ref("TemplateFile"), description: "文件下载型的文件清单" },
              endpoints: {
                type: "object",
                properties: {
                  file: str("模板文件地址"),
                  validate: { ...str("只校验不生成的地址"), nullable: true },
                  generate: { ...str("生成地址"), nullable: true },
                },
              },
              warnings: { type: "array", items: str(), description: "配置上会让调用方踩坑的地方" },
            },
          },
        ],
      },
      PlaceholderConfig: {
        type: "object",
        required: ["key", "label", "inputType", "required", "sortOrder"],
        properties: {
          key: str(),
          label: str(),
          inputType: { type: "string", enum: ["TEXT", "TEXTAREA", "TABLE", "CHOICE_SINGLE", "CHOICE_MULTI"] },
          required: { type: "boolean" },
          defaultValue: { type: "string", nullable: true },
          sortOrder: { type: "integer" },
          enablePicker: { type: "boolean" },
          sourceTableId: { type: "string", nullable: true },
          sourceField: { type: "string", nullable: true },
          columns: { type: "array", nullable: true, items: { type: "object", properties: { key: str(), label: str() } } },
          choiceConfig: {
            type: "object",
            nullable: true,
            properties: {
              mode: { type: "string", enum: ["single", "multiple"] },
              options: { type: "array", items: { type: "object", properties: { value: str(), label: str() } } },
              marker: { type: "object", properties: { template: str(), checked: str(), unchecked: str() } },
            },
          },
          description: { type: "string", nullable: true },
        },
      },
      TemplatePatch: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: str(),
          description: str(),
          categoryId: { type: "string", nullable: true },
          tagIds: { type: "array", items: str() },
          fillAssistPrompt: { type: "string", nullable: true, maxLength: 2000 },
          dataTableId: { type: "string", nullable: true },
          fieldMapping: { type: "object", additionalProperties: { type: "string", nullable: true } },
        },
      },
      AttachmentItem: {
        type: "object",
        properties: {
          id: str(),
          originalFileName: str(),
          mimeType: str(),
          fileSize: { type: "integer" },
          createdAt: { type: "string", format: "date-time" },
          uploadedBy: { type: "object", nullable: true, properties: { name: str() } },
        },
      },
      TemplateFile: {
        type: "object",
        properties: { fileName: str(), fileSize: { type: "integer" } },
      },
      RecordItem: {
        type: "object",
        properties: {
          id: str(),
          templateId: str(),
          templateName: str(),
          status: { type: "string", enum: ["PENDING", "COMPLETED", "FAILED"] },
          fileName: { type: "string", nullable: true },
          errorMessage: { type: "string", nullable: true },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
          downloadUrl: str("相对地址"),
        },
      },
      RecordDetail: {
        allOf: [
          ref("RecordItem"),
          { type: "object", properties: { formData: { type: "object", additionalProperties: true, description: "生成时提交的表单数据" } } },
        ],
      },
      DataTableListItem: {
        type: "object",
        properties: { id: str(), name: str(), description: { type: "string", nullable: true }, icon: { type: "string", nullable: true }, fieldCount: { type: "integer" }, recordCount: { type: "integer" }, createdAt: { type: "string", format: "date-time" } },
      },
      DataTableDetail: {
        type: "object",
        properties: {
          id: str(),
          name: str(),
          description: { type: "string", nullable: true },
          fields: { type: "array", items: { type: "object", properties: { id: str(), key: str(), label: str(), type: str(), required: { type: "boolean" }, options: { type: "array", items: str(), nullable: true } } } },
          businessKeys: { type: "array", items: str() },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      PaginatedRecords: {
        type: "object",
        properties: {
          records: { type: "array", items: ref("DataRecordItem") },
          total: { type: "integer" },
          page: { type: "integer" },
          pageSize: { type: "integer" },
          totalPages: { type: "integer" },
        },
      },
      DataRecordItem: {
        type: "object",
        properties: {
          id: str(),
          tableId: str(),
          data: { type: "object", additionalProperties: true },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
          createdByName: { type: "string", nullable: true },
          updatedByName: { type: "string", nullable: true },
        },
      },
    },
  },
};
