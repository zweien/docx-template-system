import { describe, it, expect } from "vitest";
import { validateFormData, summarizeFieldErrors } from "./form-validation.service";
import type { PlaceholderItem } from "@/types/placeholder";

function placeholder(
  overrides: Partial<PlaceholderItem> & Pick<PlaceholderItem, "key">
): PlaceholderItem {
  return {
    id: overrides.key,
    label: overrides.key,
    inputType: "TEXT",
    required: false,
    defaultValue: null,
    sortOrder: 0,
    sourceTableId: null,
    sourceField: null,
    enablePicker: false,
    description: null,
    ...overrides,
  };
}

const choice = placeholder({
  key: "请假类型",
  label: "请假类型",
  inputType: "CHOICE_SINGLE",
  required: true,
  choiceConfig: {
    mode: "single",
    options: [
      { value: "事假", label: "事假" },
      { value: "病假", label: "病假" },
    ],
    marker: { template: "□", checked: "☑", unchecked: "☐" },
  },
});

const table = placeholder({
  key: "明细",
  label: "采购明细",
  inputType: "TABLE",
  columns: [
    { key: "品名", label: "品名" },
    { key: "数量", label: "数量" },
  ],
});

describe("validateFormData", () => {
  it("通过时输出规范化数据：每个占位符都有取值，缺失的可选项为空值", () => {
    const result = validateFormData(
      [placeholder({ key: "请假人", required: true }), placeholder({ key: "备注" }), choice, table],
      { 请假人: "张三", 请假类型: "病假", 明细: [{ 品名: "打印机", 数量: 2 }] }
    );

    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.data).toEqual({
      请假人: "张三",
      备注: "",
      请假类型: "病假",
      明细: [{ 品名: "打印机", 数量: "2" }],
    });
  });

  it("必填文本缺失或只有空白时报 REQUIRED", () => {
    const result = validateFormData(
      [placeholder({ key: "请假人", required: true }), placeholder({ key: "事由", required: true })],
      { 请假人: "   ", 事由: undefined }
    );

    expect(result.valid).toBe(false);
    expect(result.errors.map((e) => [e.key, e.code])).toEqual([
      ["请假人", "REQUIRED"],
      ["事由", "REQUIRED"],
    ]);
  });

  it("模板中不存在的键报 UNKNOWN_KEY", () => {
    const result = validateFormData([placeholder({ key: "请假人" })], { 请假人: "张三", 部门: "办公室" });

    expect(result.valid).toBe(false);
    expect(result.errors).toEqual([
      { key: "部门", code: "UNKNOWN_KEY", message: "表单数据含模板中不存在的字段「部门」" },
    ]);
  });

  it("单选取值必须是选项之一，错误信息列出全部可选项", () => {
    const result = validateFormData([choice], { 请假类型: "婚假" });

    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatchObject({ key: "请假类型", code: "INVALID_OPTION" });
    expect(result.errors[0].message).toContain("事假、病假");
  });

  it("必填单选未选择时报 REQUIRED，非必填单选可以为空", () => {
    expect(validateFormData([choice], { 请假类型: "" }).errors[0]).toMatchObject({
      code: "REQUIRED",
    });
    expect(
      validateFormData([{ ...choice, required: false }], { 请假类型: "" }).valid
    ).toBe(true);
  });

  it("多选逐项校验，必填多选至少选一项，空串视为未选择", () => {
    const multi = placeholder({
      key: "技能",
      inputType: "CHOICE_MULTI",
      required: true,
      choiceConfig: {
        mode: "multiple",
        options: [
          { value: "Java", label: "Java" },
          { value: "Go", label: "Go" },
        ],
        marker: { template: "□", checked: "☑", unchecked: "☐" },
      },
    });

    const invalid = validateFormData([multi], { 技能: ["Java", "Rust"] });
    expect(invalid.errors).toEqual([
      { key: "技能", code: "INVALID_OPTION", message: expect.stringContaining("Rust") },
    ]);

    const empty = validateFormData([multi], { 技能: ["", "  "] });
    expect(empty.valid).toBe(false);
    expect(empty.errors[0]).toMatchObject({ code: "REQUIRED" });
    expect(empty.data["技能"]).toEqual([]);

    const ok = validateFormData([multi], { 技能: ["Go"] });
    expect(ok.valid).toBe(true);
    expect(ok.data["技能"]).toEqual(["Go"]);
  });

  it("明细表：必填至少一行、列名必须在定义内、行必须是对象", () => {
    const empty = validateFormData([{ ...table, required: true }], {});
    expect(empty.errors[0]).toMatchObject({ key: "明细", code: "REQUIRED" });

    const badColumn = validateFormData([table], { 明细: [{ 品名: "打印机", 单价: "100" }] });
    expect(badColumn.errors[0]).toMatchObject({ key: "明细", code: "UNKNOWN_COLUMN" });
    expect(badColumn.errors[0].message).toContain("单价");

    const badRow = validateFormData([table], { 明细: ["打印机"] });
    expect(badRow.errors[0]).toMatchObject({ key: "明细", code: "INVALID_ROW" });

    const notArray = validateFormData([table], { 明细: "打印机" });
    expect(notArray.errors[0]).toMatchObject({ key: "明细", code: "INVALID_TYPE" });

    // 空串按未填写处理，不报错也不崩溃
    const emptyString = validateFormData([table], { 明细: "" });
    expect(emptyString.valid).toBe(true);
    expect(emptyString.data["明细"]).toEqual([]);

    const blankString = validateFormData([{ ...table, required: true }], { 明细: "   " });
    expect(blankString.errors[0]).toMatchObject({ key: "明细", code: "REQUIRED" });
  });

  it("类型不符时报 INVALID_TYPE", () => {
    const result = validateFormData(
      [placeholder({ key: "请假人" }), choice, table],
      { 请假人: ["张三"], 请假类型: ["事假"], 明细: { 品名: "打印机" } }
    );

    expect(result.errors.map((e) => [e.key, e.code])).toEqual([
      ["请假人", "INVALID_TYPE"],
      ["请假类型", "INVALID_TYPE"],
      ["明细", "INVALID_TYPE"],
    ]);
  });

  it("表单数据不是对象时整体报错", () => {
    const result = validateFormData([placeholder({ key: "请假人" })], "张三");

    expect(result.valid).toBe(false);
    expect(result.errors).toEqual([
      { key: "", code: "INVALID_TYPE", message: "表单数据必须是对象" },
    ]);
  });

  it("标签与键名不同时，错误信息同时给出两者", () => {
    const result = validateFormData([placeholder({ key: "days", label: "请假天数", required: true })], {});

    expect(result.errors[0].message).toBe("请假天数（days）不能为空");
  });

  it("summarizeFieldErrors 把字段级错误合并成一句话", () => {
    const message = summarizeFieldErrors([
      { key: "a", code: "REQUIRED", message: "甲不能为空" },
      { key: "b", code: "REQUIRED", message: "乙不能为空" },
    ]);

    expect(message).toBe("甲不能为空；乙不能为空");
  });
});
