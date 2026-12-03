import { beforeEach, describe, expect, it, vi } from "vitest";

const parseStructuredPlaceholdersMock = vi.fn();

const dbMock = {
  $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback(dbMock)),
  template: {
    findUnique: vi.fn(),
  },
  placeholder: {
    findMany: vi.fn(),
    deleteMany: vi.fn(),
    createMany: vi.fn(),
    update: vi.fn(),
    findUnique: vi.fn(),
  },
};

vi.mock("@/lib/db", () => ({
  db: dbMock,
}));

vi.mock("@/lib/docx-parser", () => ({
  parseStructuredPlaceholders: parseStructuredPlaceholdersMock,
}));

describe("placeholder.service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("parsePlaceholders 应创建 CHOICE_SINGLE 占位符并带 choiceConfig", async () => {
    dbMock.template.findUnique.mockResolvedValue({
      id: "tpl-1",
      filePath: "/tmp/template.docx",
    });
    dbMock.placeholder.deleteMany.mockResolvedValue({ count: 0 });
    dbMock.placeholder.createMany.mockResolvedValue({ count: 2 });
    // 第一次调用返回已有占位符（空），第二次返回创建后的完整列表
    dbMock.placeholder.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
      {
        id: "ph-1",
        key: "姓名",
        label: "姓名",
        inputType: "TEXT",
        required: false,
        defaultValue: null,
        sortOrder: 0,
        sourceTableId: null,
        sourceField: null,
        enablePicker: false,
        columns: null,
        choiceConfig: null,
        description: null,
      },
      {
        id: "ph-2",
        key: "性别",
        label: "性别",
        inputType: "CHOICE_SINGLE",
        required: false,
        defaultValue: null,
        sortOrder: 1,
        sourceTableId: null,
        sourceField: null,
        enablePicker: false,
        columns: null,
        choiceConfig: {
          mode: "single",
          options: [
            { value: "男", label: "男" },
            { value: "女", label: "女" },
          ],
          marker: {
            template: "□",
            checked: "☑",
            unchecked: "☐",
          },
        },
        description: null,
      },
    ]);

    parseStructuredPlaceholdersMock.mockResolvedValue({
      simplePlaceholders: ["姓名"],
      tableBlocks: [],
      choiceBlocks: [
        {
          key: "性别",
          mode: "single",
          options: [
            { value: "男", label: "男", paragraphIndex: 1, markerText: "□" },
            { value: "女", label: "女", paragraphIndex: 2, markerText: "□" },
          ],
        },
      ],
    });

    const service = await import("./placeholder.service");
    const result = await service.parsePlaceholders("tpl-1");

    expect(result.success).toBe(true);
    expect(dbMock.placeholder.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({
          key: "性别",
          inputType: "CHOICE_SINGLE",
          choiceConfig: {
            mode: "single",
            options: [
              { value: "男", label: "男" },
              { value: "女", label: "女" },
            ],
            marker: {
              template: "□",
              checked: "☑",
              unchecked: "☐",
            },
          },
        }),
      ]),
    });
  });

  it("updatePlaceholders 在 TABLE 未传 columns 时应保留已有列定义", async () => {
    dbMock.placeholder.findMany
      .mockResolvedValueOnce([
        {
          id: "ph-1",
          key: "工作内容",
          label: "工作内容",
          inputType: "TABLE",
          required: false,
          defaultValue: null,
          sortOrder: 0,
          sourceTableId: null,
          sourceField: null,
          enablePicker: false,
          columns: [
            { key: "日期", label: "日期" },
            { key: "事项", label: "事项" },
          ],
          description: null,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "ph-2",
          key: "工作内容",
          label: "工作内容",
          inputType: "TABLE",
          required: false,
          defaultValue: null,
          sortOrder: 0,
          sourceTableId: null,
          sourceField: null,
          enablePicker: false,
          columns: [
            { key: "日期", label: "日期" },
            { key: "事项", label: "事项" },
          ],
          description: null,
        },
      ]);

    dbMock.placeholder.deleteMany.mockResolvedValue({ count: 1 });
    dbMock.placeholder.createMany.mockResolvedValue({ count: 1 });

    const service = await import("./placeholder.service");
    const result = await service.updatePlaceholders("tpl-1", [
      {
        key: "工作内容",
        label: "工作内容",
        inputType: "TABLE",
        required: false,
        defaultValue: null,
        sortOrder: 0,
      },
    ]);

    expect(result.success).toBe(true);
    expect(dbMock.placeholder.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          key: "工作内容",
          inputType: "TABLE",
          columns: [
            { key: "日期", label: "日期" },
            { key: "事项", label: "事项" },
          ],
        }),
      ],
    });
  });

  it("planPlaceholderMerge 已有键保留配置并跟随新解析更新结构字段", async () => {
    const service = await import("./placeholder.service");
    const parsed = [
      {
        key: "姓名",
        label: "姓名",
        inputType: "TEXT" as const,
        required: false,
        sortOrder: 0,
      },
      {
        key: "工作内容",
        label: "工作内容",
        inputType: "TABLE" as const,
        required: false,
        sortOrder: 1,
        columns: [
          { key: "日期", label: "日期" },
          { key: "备注", label: "备注" },
        ],
      },
    ];
    const existing = [
      {
        id: "ph-1",
        key: "姓名",
        inputType: "TEXT",
        sortOrder: 0,
        columns: null,
        choiceConfig: null,
      },
      {
        id: "ph-2",
        key: "工作内容",
        inputType: "TABLE",
        sortOrder: 1,
        columns: [
          { key: "日期", label: "Date" },
          { key: "事项", label: "事项" },
        ],
        choiceConfig: null,
      },
    ];

    const plan = service.planPlaceholderMerge(parsed, existing);

    // 键名都还在：不删除、不新建
    expect(plan.deleteIds).toEqual([]);
    expect(plan.creates).toEqual([]);
    expect(plan.updates).toHaveLength(2);

    const tableUpdate = plan.updates.find((u) => u.id === "ph-2");
    expect(tableUpdate?.data.inputType).toBe("TABLE");
    // 仍存在的列保留原标签（Date），消失的列删除，新列以键名为标签
    expect(tableUpdate?.data.columns).toEqual([
      { key: "日期", label: "Date" },
      { key: "备注", label: "备注" },
    ]);
  });

  it("planPlaceholderMerge 输入类型变化时替换结构配置", async () => {
    const service = await import("./placeholder.service");
    const parsed = [
      {
        key: "性别",
        label: "性别",
        inputType: "CHOICE_SINGLE" as const,
        required: false,
        sortOrder: 0,
        choiceConfig: {
          mode: "single" as const,
          options: [{ value: "男", label: "男" }],
          marker: { template: "□", checked: "☑", unchecked: "☐" },
        },
      },
      {
        key: "备注",
        label: "备注",
        inputType: "TEXT" as const,
        required: false,
        sortOrder: 1,
      },
    ];
    const existing = [
      {
        id: "ph-1",
        key: "性别",
        inputType: "TEXT",
        sortOrder: 0,
        columns: null,
        choiceConfig: null,
      },
      {
        id: "ph-2",
        key: "备注",
        inputType: "TABLE",
        sortOrder: 1,
        columns: [{ key: "列1", label: "列1" }],
        choiceConfig: null,
      },
    ];

    const plan = service.planPlaceholderMerge(parsed, existing);

    const choiceUpdate = plan.updates.find((u) => u.id === "ph-1");
    expect(choiceUpdate?.data.inputType).toBe("CHOICE_SINGLE");
    expect(choiceUpdate?.data.choiceConfig).toEqual(parsed[0].choiceConfig);
    expect(choiceUpdate?.data.columns).toBeNull();

    // TABLE 变 TEXT：列定义被清空
    const textUpdate = plan.updates.find((u) => u.id === "ph-2");
    expect(textUpdate?.data.inputType).toBe("TEXT");
    expect(textUpdate?.data.columns).toBeNull();
    expect(textUpdate?.data.choiceConfig).toBeNull();
  });

  it("planPlaceholderMerge 文本类内部互不覆盖（TEXT↔TEXTAREA 保留人工类型）", async () => {
    const service = await import("./placeholder.service");
    const parsed = [
      { key: "备注", label: "备注", inputType: "TEXT" as const, required: false, sortOrder: 0 },
    ];
    const existing = [
      { id: "ph-1", key: "备注", inputType: "TEXTAREA", sortOrder: 0, columns: null, choiceConfig: null },
    ];

    const plan = service.planPlaceholderMerge(parsed, existing);

    expect(plan.updates).toHaveLength(1);
    // 普通占位符解析结果恒为 TEXT，人工改成的多行不该被重新解析改回去
    expect(plan.updates[0].data.inputType).toBe("TEXTAREA");
    expect(plan.updates[0].data.columns).toBeNull();
    expect(plan.updates[0].data.choiceConfig).toBeNull();
  });

  it("planPlaceholderMerge 删除消失的键并让新键接在最大排序之后", async () => {
    const service = await import("./placeholder.service");
    const parsed = [
      {
        key: "新增",
        label: "新增",
        inputType: "TEXT" as const,
        required: false,
        sortOrder: 0,
      },
    ];
    const existing = [
      {
        id: "ph-1",
        key: "旧键",
        inputType: "TEXT",
        sortOrder: 3,
        columns: null,
        choiceConfig: null,
      },
    ];

    const plan = service.planPlaceholderMerge(parsed, existing);

    expect(plan.deleteIds).toEqual(["ph-1"]);
    expect(plan.creates).toHaveLength(1);
    expect(plan.creates[0]).toMatchObject({ key: "新增", sortOrder: 4 });
    expect(plan.updates).toEqual([]);
  });

  it("parsePlaceholders 按键名合并时保留原占位符 ID 并只更新结构字段", async () => {
    dbMock.template.findUnique.mockResolvedValue({
      id: "tpl-1",
      filePath: "/tmp/template.docx",
    });
    // 已有：姓名（保留配置）、性别（消失需删除）；新增：备注
    dbMock.placeholder.findMany
      .mockResolvedValueOnce([
        {
          id: "ph-1",
          key: "姓名",
          label: "姓名（自定义标签）",
          inputType: "TEXT",
          required: true,
          defaultValue: "张三",
          sortOrder: 0,
          sourceTableId: "table-1",
          sourceField: "name",
          enablePicker: true,
          columns: null,
          choiceConfig: null,
          description: "请填写真实姓名",
        },
        {
          id: "ph-2",
          key: "性别",
          label: "性别",
          inputType: "TEXT",
          required: false,
          defaultValue: null,
          sortOrder: 1,
          sourceTableId: null,
          sourceField: null,
          enablePicker: false,
          columns: null,
          choiceConfig: null,
          description: null,
        },
      ])
      .mockResolvedValueOnce([]);
    dbMock.placeholder.deleteMany.mockResolvedValue({ count: 1 });
    dbMock.placeholder.update.mockResolvedValue({});
    dbMock.placeholder.createMany.mockResolvedValue({ count: 1 });

    parseStructuredPlaceholdersMock.mockResolvedValue({
      simplePlaceholders: ["姓名", "备注"],
      tableBlocks: [],
      choiceBlocks: [],
    });

    const service = await import("./placeholder.service");
    const result = await service.parsePlaceholders("tpl-1");

    expect(result.success).toBe(true);
    // 消失的键按 ID 删除，而不是清空整表
    expect(dbMock.placeholder.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["ph-2"] } },
    });
    // 已有键只更新结构字段（TEXT 无需变更），配置不动
    expect(dbMock.placeholder.update).toHaveBeenCalledWith({
      where: { id: "ph-1" },
      data: { inputType: "TEXT", columns: null, choiceConfig: null },
    });
    // 新键创建，sortOrder 接在现有最大值之后
    expect(dbMock.placeholder.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ key: "备注", sortOrder: 2, required: false }),
      ],
    });
  });
});
