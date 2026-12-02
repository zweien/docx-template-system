import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { SessionProvider } from "@/components/providers/session-provider";
import { TourProvider } from "@/components/onboarding/tour-provider";
import { getAppVersion } from "@/lib/app-version";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();

  if (!session) {
    redirect("/login");
  }

  const version = await getAppVersion();

  return (
    <SessionProvider session={session}>
      <TourProvider>
        <div className="flex h-screen bg-background text-foreground">
          <Sidebar version={version} />
          <div className="flex-1 flex flex-col overflow-hidden">
            <Header />
            <main className="flex-1 flex flex-col overflow-y-auto bg-transparent p-4 sm:p-6">
              {children}
            </main>
          </div>
        </div>
      </TourProvider>
    </SessionProvider>
  );
}
