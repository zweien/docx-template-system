import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { SimpleMarkdown } from "./simple-markdown";

describe("SimpleMarkdown", () => {
  it("空内容不渲染", () => {
    const { container } = render(<SimpleMarkdown source={null} />);
    expect(container.firstChild).toBeNull();
  });

  it("渲染无序列表", () => {
    render(<SimpleMarkdown source={"- 第一项\n- 第二项"} />);
    const list = screen.getByRole("list");
    expect(list.tagName).toBe("UL");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("第一项")).toBeTruthy();
  });

  it("渲染有序列表", () => {
    render(<SimpleMarkdown source={"1. 步骤一\n2. 步骤二"} />);
    const list = screen.getByRole("list");
    expect(list.tagName).toBe("OL");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("渲染粗体与行内代码", () => {
    render(<SimpleMarkdown source={"**重要**：填写 `合同编号`"} />);
    expect(screen.getByText("重要").tagName).toBe("STRONG");
    expect(screen.getByText("合同编号").tagName).toBe("CODE");
  });

  it("单个换行保留为换行", () => {
    render(<SimpleMarkdown source={"第一行\n第二行"} />);
    const p = screen.getByText(/第一行/);
    expect(p.textContent).toBe("第一行\n第二行");
  });

  it("引用块", () => {
    render(<SimpleMarkdown source={"> 引用内容"} />);
    expect(screen.getByText("引用内容").closest("blockquote")).toBeTruthy();
  });
});
