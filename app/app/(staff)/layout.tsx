import { TopBar } from "@/components/TopBar";
import { getCurrentUser } from "@/lib/auth";
import { isDemoMode } from "@/lib/config";

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  return (
    <>
      <TopBar demo={isDemoMode()} user={user} />
      <main className="flex flex-1 flex-col">{children}</main>
      <footer className="mx-auto w-full max-w-[1200px] px-6 py-10 text-[14px] text-graphite">
        Built on Sully M1. Plain code keeps the score, and only a tapped answer counts. This app alerts nobody by itself: no page, call or message goes out. Do not use it unattended. PHQ-9 and GAD-7 are screening questionnaires, not a diagnosis. Their authors do not endorse this app.
      </footer>
    </>
  );
}
