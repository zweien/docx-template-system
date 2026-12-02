import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { AgentSkillsCard } from "./agent-skills-card";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

describe("AgentSkillsCard", () => {
  it("展示两个技能的下载链接", () => {
    const { container } = render(<AgentSkillsCard baseUrl="http://10.0.0.5:8060" />);

    for (const file of ["docx-generate-skill.zip", "docx-templatize-skill.zip"]) {
      const link = container.querySelector(`a[href="/skills/${file}"]`);
      expect(link, `缺少 ${file} 的下载链接`).not.toBeNull();
      expect(link).toHaveAttribute("download");
    }
  });

  it("环境变量示例带系统地址，并注明需要哪种令牌", () => {
    render(<AgentSkillsCard baseUrl="http://10.0.0.5:8060" />);

    expect(screen.getByText(/IDRL_API_URL=http:\/\/10\.0\.0\.5:8060/)).toBeInTheDocument();
    expect(screen.getByText(/IDRL_API_TOKEN=idrl_你的Token/)).toBeInTheDocument();
    expect(screen.getByText(/需读写令牌/)).toBeInTheDocument();
    expect(screen.getByText(/需管理员的读写令牌/)).toBeInTheDocument();
  });

  it("给出开放接口说明入口", () => {
    render(<AgentSkillsCard baseUrl="http://localhost:8060" />);

    expect(
      screen.getByRole("link", { name: /\/api\/v1\/openapi\.json/ })
    ).toHaveAttribute("href", "/api/v1/openapi.json");
  });
});
