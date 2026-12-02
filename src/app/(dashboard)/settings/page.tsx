import { ApiTokensTab } from "@/components/settings/api-tokens-tab";
import { PageHeader, ContentCard, Breadcrumbs } from "@/components/shared";

export default function PersonalSettingsPage() {
  return (
    <div className="space-y-6">
      <Breadcrumbs items={[{ label: "个人设置" }]} />
      <PageHeader title="个人设置" description="管理当前账号的 API Token" />
      <div className="space-y-4">
        <ContentCard>
          <ApiTokensTab />
        </ContentCard>
      </div>
    </div>
  );
}
