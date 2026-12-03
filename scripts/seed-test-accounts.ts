import { eq } from "drizzle-orm";
import {
  getDb,
  withWorkspaceRLS,
  users,
  workspaces,
  workspaceMembers,
  subscriptions,
  responsibilityTags,
} from "../src/db";
import { hashPassword } from "../src/lib/security/password";
import { provisionWorkspaceDefaults } from "../src/lib/finance/workspace-setup";
import { getCurrentMonthYYYYMM } from "../src/lib/utils";

interface SeedMember {
  name: string;
  email: string;
  password: string;
  role: "owner" | "member";
  displayLabel: string;
}

interface SeedAccount {
  workspaceName: string;
  plan: "free" | "essential" | "pro";
  mode: "individual" | "shared";
  members: SeedMember[];
}

const THREE_MONTHS_MS = 90 * 24 * 60 * 60 * 1000;
const MEMBER_COLORS = ["#059669", "#6366f1", "#0284c7", "#ec4899"];

const SEED_ACCOUNTS: SeedAccount[] = [
  // 10 Contas Individuais (Plano Grátis)
  ...Array.from({ length: 10 }, (_, idx) => {
    const num = String(idx + 1).padStart(2, "0");
    return {
      workspaceName: `Individual Teste ${num}`,
      plan: "free" as const,
      mode: "individual" as const,
      members: [
        {
          name: `Usuário Individual ${num}`,
          email: `indiv${num}@teste.miafinance.com`,
          password: `MiaInd${num}!2026`,
          role: "owner" as const,
          displayLabel: `Titular ${num}`,
        },
      ],
    };
  }),

  // 2 Contas Essencial Individuais (1 membro)
  {
    workspaceName: "Essencial Individual 01",
    plan: "essential",
    mode: "individual",
    members: [
      {
        name: "Essencial Titular 01",
        email: "essencial01@teste.miafinance.com",
        password: "MiaEss01!2026",
        role: "owner",
        displayLabel: "Titular 01",
      },
    ],
  },
  {
    workspaceName: "Essencial Individual 02",
    plan: "essential",
    mode: "individual",
    members: [
      {
        name: "Essencial Titular 02",
        email: "essencial02@teste.miafinance.com",
        password: "MiaEss02!2026",
        role: "owner",
        displayLabel: "Titular 02",
      },
    ],
  },

  // 3 Contas Essencial com Cônjuge (2 membros cada)
  ...([3, 4, 5] as const).map((n) => {
    const num = String(n).padStart(2, "0");
    return {
      workspaceName: `Essencial Casal ${num}`,
      plan: "essential" as const,
      mode: "shared" as const,
      members: [
        {
          name: `Essencial ${num} Titular`,
          email: `essencial${num}.titular@teste.miafinance.com`,
          password: `MiaEss${num}A!2026`,
          role: "owner" as const,
          displayLabel: "Titular",
        },
        {
          name: `Essencial ${num} Cônjuge`,
          email: `essencial${num}.conjuge@teste.miafinance.com`,
          password: `MiaEss${num}B!2026`,
          role: "member" as const,
          displayLabel: "Cônjuge",
        },
      ],
    };
  }),

  // 2 Contas Pro com 4 membros cada
  ...([1, 2] as const).map((n) => {
    const num = String(n).padStart(2, "0");
    const letters = ["A", "B", "C", "D"] as const;
    return {
      workspaceName: `Pro Família ${num} (4 membros)`,
      plan: "pro" as const,
      mode: "shared" as const,
      members: letters.map((letter, idx) => ({
        name: `Pro ${num} Membro ${idx + 1}`,
        email: `pro${num}.membro${idx + 1}@teste.miafinance.com`,
        password: `MiaPro${num}${letter}!2026`,
        role: idx === 0 ? ("owner" as const) : ("member" as const),
        displayLabel: idx === 0 ? "Titular" : `Membro ${idx + 1}`,
      })),
    };
  }),

  // 2 Contas Pro com 2 membros cada
  ...([3, 4] as const).map((n) => {
    const num = String(n).padStart(2, "0");
    const letters = ["A", "B"] as const;
    return {
      workspaceName: `Pro Casal ${num} (2 membros)`,
      plan: "pro" as const,
      mode: "shared" as const,
      members: letters.map((letter, idx) => ({
        name: `Pro ${num} Membro ${idx + 1}`,
        email: `pro${num}.membro${idx + 1}@teste.miafinance.com`,
        password: `MiaPro${num}${letter}!2026`,
        role: idx === 0 ? ("owner" as const) : ("member" as const),
        displayLabel: idx === 0 ? "Titular" : "Cônjuge",
      })),
    };
  }),
];

async function main() {
  const db = await getDb();
  const currentMonth = getCurrentMonthYYYYMM();
  const expiresAt = new Date(Date.now() + THREE_MONTHS_MS);

  let createdWorkspaces = 0;
  let createdUsers = 0;
  let skippedWorkspaces = 0;

  for (const acct of SEED_ACCOUNTS) {
    const ownerDef = acct.members[0];
    const [existingOwner] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, ownerDef.email.toLowerCase()))
      .limit(1);

    if (existingOwner) {
      skippedWorkspaces++;
      continue;
    }

    // Cria workspace
    const [ws] = await db
      .insert(workspaces)
      .values({
        name: acct.workspaceName,
        mode: acct.mode,
        carryOverEnabled: acct.plan !== "free",
        carryOverStartMonth: currentMonth,
        onboardingCompleted: true,
      })
      .returning();

    let ownerUserId = "";

    for (let i = 0; i < acct.members.length; i++) {
      const m = acct.members[i];
      const passwordHash = await hashPassword(m.password);

      const [u] = await db
        .insert(users)
        .values({
          name: m.name,
          email: m.email.toLowerCase(),
          passwordHash,
          emailVerifiedAt: new Date(),
        })
        .returning();

      if (i === 0) ownerUserId = u.id;

      await db.insert(workspaceMembers).values({
        workspaceId: ws.id,
        userId: u.id,
        role: m.role,
        displayLabel: m.displayLabel,
      });

      createdUsers++;
    }

    // Provisiona categorias, tags, reserva e assinatura base
    await provisionWorkspaceDefaults(db, {
      workspaceId: ws.id,
      ownerUserId,
      ownerName: ownerDef.displayLabel,
      mode: acct.mode,
    });

    // Atualiza assinatura para o plano exato por 3 meses (90 dias)
    await db
      .update(subscriptions)
      .set({
        plan: acct.plan,
        billingCycle: "monthly",
        status: "active",
        currentPeriodEnd: expiresAt,
        aiMessagesUsedMonth: 0,
        aiQuotaResetMonth: currentMonth,
        updatedAt: new Date(),
      })
      .where(eq(subscriptions.workspaceId, ws.id));

    // Adiciona etiquetas de responsabilidade para os demais membros do workspace
    if (acct.members.length > 1) {
      const wsMembersRows = await db
        .select()
        .from(workspaceMembers)
        .where(eq(workspaceMembers.workspaceId, ws.id));

      await withWorkspaceRLS(ws.id, async (tx) => {
        for (let i = 1; i < acct.members.length; i++) {
          const m = acct.members[i];
          const memberRow = wsMembersRows.find((r) => r.displayLabel === m.displayLabel);
          await tx.insert(responsibilityTags).values({
            workspaceId: ws.id,
            name: m.displayLabel,
            color: MEMBER_COLORS[i % MEMBER_COLORS.length],
            linkedUserId: memberRow?.userId ?? null,
          });
        }
      });
    }

    createdWorkspaces++;
  }

  console.log(
    `Seed concluído! Workspaces criados: ${createdWorkspaces} (já existentes: ${skippedWorkspaces}), Usuários criados: ${createdUsers}. Validade do período de testes: até ${expiresAt.toISOString().slice(0, 10)}.`
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("Erro ao criar contas de teste:", err);
  process.exit(1);
});
