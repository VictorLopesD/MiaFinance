import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import {
  getDb,
  withWorkspaceRLS,
  categories,
  responsibilityTags,
  cards,
  workspaceMembers,
  users,
} from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { PLANS } from "@/lib/billing/plans";

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const db = await getDb();
  const members = await db
    .select({
      id: workspaceMembers.id,
      userId: workspaceMembers.userId,
      role: workspaceMembers.role,
      displayLabel: workspaceMembers.displayLabel,
      joinedAt: workspaceMembers.joinedAt,
      name: users.name,
      email: users.email,
    })
    .from(workspaceMembers)
    .innerJoin(users, eq(workspaceMembers.userId, users.id))
    .where(eq(workspaceMembers.workspaceId, auth.workspace.id));

  const workspaceData = await withWorkspaceRLS(auth.workspace.id, async (tx) => {
    const [cats, tags, cardList] = await Promise.all([
      tx
        .select()
        .from(categories)
        .where(eq(categories.workspaceId, auth.workspace.id))
        .orderBy(asc(categories.sortOrder), asc(categories.name)),
      tx
        .select()
        .from(responsibilityTags)
        .where(eq(responsibilityTags.workspaceId, auth.workspace.id))
        .orderBy(asc(responsibilityTags.name)),
      tx
        .select()
        .from(cards)
        .where(eq(cards.workspaceId, auth.workspace.id))
        .orderBy(asc(cards.nickname)),
    ]);

    return { categories: cats, tags, cards: cardList };
  });

  const planDef = PLANS[auth.subscription.plan] ?? PLANS.free;

  return NextResponse.json({
    user: auth.user,
    workspace: auth.workspace,
    role: auth.role,
    displayLabel: auth.displayLabel,
    subscription: {
      ...auth.subscription,
      planName: planDef.name,
      aiLimit: planDef.aiMessagesPerMonth,
      maxCards: planDef.maxCards,
      maxMembers: planDef.maxMembers,
      features: planDef.features,
    },
    members,
    ...workspaceData,
  });
}
