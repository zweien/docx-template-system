import { ApiTokensTab } from "@/components/settings/api-tokens-tab";
import { AgentSkillsCard } from "@/components/settings/agent-skills-card";
import { PageHeader, ContentCard, Breadcrumbs } from "@/components/shared";

export default function PersonalSettingsPage() {
  // Agent 技能说明里展示给用户复制的系统地址
  const baseUrl = process.env.NEXTAUTH_URL ?? "http://localhost:8060";

  return (
    <div className="space-y-6">
      <Breadcrumbs items={[{ label: "个人设置" }]} />
      <PageHeader
        title="个人设置"
        description="管理当前账号的 API Token 与 Agent 技能下载"
      />
      <div className="space-y-4">
        <ContentCard>
          <ApiTokensTab />
        </ContentCard>

        <ContentCard>
          <AgentSkillsCard baseUrl={baseUrl.replace(/\/$/, "")} />
        </ContentCard>
      </div>
    </div>
  );
}
