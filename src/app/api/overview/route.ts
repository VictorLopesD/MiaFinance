import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/security/session";
import { getMonthlyOverview } from "@/lib/finance/metrics";
import { getCurrentMonthYYYYMM } from "@/lib/utils";

export async function GET(request: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const monthParam = searchParams.get("month");
  const referenceMonth =
    monthParam && /^\d{4}-\d{2}$/.test(monthParam)
      ? monthParam
      : getCurrentMonthYYYYMM();

  const overview = await getMonthlyOverview({
    workspaceId: auth.workspace.id,
    referenceMonth,
    carryOverEnabled: auth.workspace.carryOverEnabled,
    carryOverStartMonth: auth.workspace.carryOverStartMonth,
    userId: auth.user.id,
  });

  return NextResponse.json(overview);
}
