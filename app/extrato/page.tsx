import { Suspense } from "react";
import { connection } from "next/server";
import { requireAuthForPage } from "@/lib/auth/session";
import { getDashboardData, getExtratoData } from "@/lib/finance";
import { CofrinhoAppShell } from "@/components/finance/CofrinhoAppShell";
import { fallbackDashboardData, fallbackExtratoData } from "@/lib/fallbackData";
import { AppShellSkeleton } from "@/components/ui/AppShellSkeleton";

async function ExtratoDataLoader() {
  await connection();
  await requireAuthForPage();

  const [dashboardData, extratoData] = await Promise.all([
    getDashboardData().catch((error) => {
      console.error("Erro ao carregar dados do Supabase:", error);
      return fallbackDashboardData;
    }),
    getExtratoData().catch((error) => {
      console.error("Erro ao carregar extrato do Supabase:", error);
      return fallbackExtratoData;
    }),
  ]);

  return (
    <CofrinhoAppShell
      initialTab="extrato"
      initialDashboardData={dashboardData || fallbackDashboardData}
      initialExtratoData={extratoData || fallbackExtratoData}
    />
  );
}

export default function ExtratoPage() {
  return (
    <Suspense fallback={<AppShellSkeleton variant="extrato" />}>
      <ExtratoDataLoader />
    </Suspense>
  );
}
