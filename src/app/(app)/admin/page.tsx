"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Shield,
  Users,
  Building2,
  Crown,
  ArrowRightLeft,
  KeyRound,
  Plus,
  Trash2,
  History,
  Search,
  X,
  TicketCheck,
  Copy,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";

interface AdminWorkspace {
  id: string;
  name: string;
  mode: string;
  createdAt: string;
  members: Array<{
    memberId: string;
    userId: string;
    role: string;
    displayLabel: string;
    name: string;
    email: string;
    isSuperAdmin: boolean;
    totpEnabled: boolean;
  }>;
  subscription: {
    plan: "free" | "essential" | "pro";
    status: "active" | "trialing" | "past_due" | "canceled";
    billingCycle: string;
    currentPeriodEnd: string | null;
    aiMessagesUsedMonth: number;
  } | null;
}

interface AdminData {
  activeWorkspaceId: string;
  stats: {
    totalUsers: number;
    totalWorkspaces: number;
    freeCount: number;
    essentialCount: number;
    proCount: number;
    activeCount: number;
  };
  workspaces: AdminWorkspace[];
  activationCodes: Array<{
    id: string;
    codePrefix: string;
    plan: "essential" | "pro";
    billingCycle: "monthly" | "yearly";
    durationDays: number;
    targetEmail: string | null;
    paymentReference: string | null;
    usedAt: string | null;
    usedByWorkspaceId: string | null;
    expiresAt: string;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    eventType: string;
    createdAt: string;
    metadata: Record<string, unknown> | null;
  }>;
}

export default function AdminPage() {
  const router = useRouter();
  const { me, refreshAll, showToast } = useApp();
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [planFilter, setPlanFilter] = useState("all");

  // Modal Reset Senha
  const [resetTarget, setResetTarget] = useState<{ userId: string; email: string } | null>(null);
  const [newPass, setNewPass] = useState("");

  // Modal Criar Conta
  const [createOpen, setCreateOpen] = useState(false);
  const [cName, setCName] = useState("");
  const [cEmail, setCEmail] = useState("");
  const [cPass, setCPass] = useState("MiaTeste!2026");
  const [cWsName, setCWsName] = useState("");
  const [cPlan, setCPlan] = useState<"free" | "essential" | "pro">("pro");
  const [cMode, setCMode] = useState<"individual" | "shared">("shared");
  const [cDays, setCDays] = useState("90");

  // Modal Gerar Código de Verificação de Pagamento
  const [codeModalOpen, setCodeModalOpen] = useState(false);
  const [codePlan, setCodePlan] = useState<"essential" | "pro">("pro");
  const [codeCycle, setCodeCycle] = useState<"monthly" | "yearly">("monthly");
  const [codeDays, setCodeDays] = useState("30");
  const [codeExpiresDays, setCodeExpiresDays] = useState("7");
  const [codeTargetEmail, setCodeTargetEmail] = useState("");
  const [codePaymentRef, setCodePaymentRef] = useState("");
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);

  async function loadAdmin() {
    setError("");
    const res = await fetch("/api/admin", { cache: "no-store" });
    if (res.status === 403) {
      setError("Acesso restrito ao Administrador Master.");
      return;
    }
    if (res.ok) {
      setData(await res.json());
    }
  }

  useEffect(() => {
    loadAdmin();
  }, []);

  if (me && !me.user.isSuperAdmin) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-sm text-rose-800">
        Acesso negado. Esta área é exclusiva para o Administrador Master.
      </div>
    );
  }

  async function updateSub(
    workspaceId: string,
    plan: "free" | "essential" | "pro",
    status: "active" | "trialing" | "past_due" | "canceled",
    extendDays?: number
  ) {
    const res = await fetch("/api/admin", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_subscription",
        workspaceId,
        plan,
        status,
        extendDays,
      }),
    });
    if (res.ok) {
      await Promise.all([loadAdmin(), refreshAll()]);
      showToast("Assinatura atualizada pelo Admin!");
    }
  }

  async function switchWorkspace(workspaceId: string, wsName: string) {
    const res = await fetch("/api/admin", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "switch_workspace", workspaceId }),
    });
    if (res.ok) {
      await refreshAll();
      showToast(`Sessão alternada para: ${wsName}`);
      router.push("/dashboard");
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    const res = await fetch("/api/admin", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reset_user_password",
        userId: resetTarget.userId,
        newPassword: newPass,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      showToast(json.error || "Erro ao redefinir senha.");
      return;
    }
    setResetTarget(null);
    setNewPass("");
    showToast("Senha redefinida com sucesso!");
  }

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_account",
        name: cName,
        email: cEmail,
        password: cPass,
        workspaceName: cWsName || `Workspace ${cName}`,
        plan: cPlan,
        mode: cMode,
        durationDays: Number(cDays) || 90,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      showToast(json.error || "Erro ao criar conta.");
      return;
    }
    setCreateOpen(false);
    setCName("");
    setCEmail("");
    setCWsName("");
    await loadAdmin();
    showToast("Nova conta criada com sucesso!");
  }

  async function deleteWorkspace(workspaceId: string, name: string) {
    if (!window.confirm(`Excluir permanentemente o workspace "${name}" e seus dados?`)) return;
    const res = await fetch("/api/admin", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId }),
    });
    if (res.ok) {
      await loadAdmin();
      showToast("Workspace removido.");
    }
  }

  async function handleGenerateActivationCode(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "generate_activation_code",
        plan: codePlan,
        billingCycle: codeCycle,
        durationDays: Number(codeDays) || (codeCycle === "yearly" ? 365 : 30),
        expiresInDays: Number(codeExpiresDays) || 7,
        targetEmail: codeTargetEmail.trim(),
        paymentReference: codePaymentRef.trim(),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      showToast(json.error || "Erro ao gerar código.");
      return;
    }
    setGeneratedCode(json.code);
    setCodeTargetEmail("");
    setCodePaymentRef("");
    await loadAdmin();
    showToast("Código de verificação de pagamento gerado!");
  }

  async function revokeActivationCode(codeId: string) {
    if (!window.confirm("Revogar este código de pagamento não utilizado?")) return;
    const res = await fetch("/api/admin", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "revoke_activation_code", codeId }),
    });
    if (res.ok) {
      await loadAdmin();
      showToast("Código revogado.");
    }
  }

  const filteredWorkspaces = (data?.workspaces ?? []).filter((ws) => {
    if (planFilter !== "all" && ws.subscription?.plan !== planFilter) return false;
    if (query.trim()) {
      const q = query.toLowerCase();
      const hay = `${ws.name} ${ws.members.map((m) => `${m.name} ${m.email}`).join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3 py-1 text-[11px] font-bold text-emerald-300 mb-1.5">
            <Shield className="h-3.5 w-3.5" /> Acesso Total — Administrador Master
          </span>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            Painel Administrativo Global (SaaS)
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Gerencie todos os workspaces, planos, prazos de assinatura, senhas e acesse qualquer
            conta para suporte.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setGeneratedCode(null);
              setCodeModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
          >
            <TicketCheck className="h-4 w-4 text-emerald-400" /> Gerar Código de Pagamento
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Criar Nova Conta
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
          {error}
        </div>
      )}

      {/* KPIs Globais */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <Building2 className="h-3.5 w-3.5" /> Workspaces
            </p>
            <p className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
              {data.stats.totalWorkspaces}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <Users className="h-3.5 w-3.5" /> Usuários
            </p>
            <p className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
              {data.stats.totalUsers}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-semibold text-slate-500">Plano Grátis</p>
            <p className="mt-1 text-2xl font-extrabold text-slate-700 tabular-nums">
              {data.stats.freeCount}
            </p>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
            <p className="text-[11px] font-semibold text-emerald-800">Plano Essencial</p>
            <p className="mt-1 text-2xl font-extrabold text-emerald-800 tabular-nums">
              {data.stats.essentialCount}
            </p>
          </div>
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 col-span-2 lg:col-span-1">
            <p className="text-[11px] font-semibold text-indigo-800 flex items-center gap-1">
              <Crown className="h-3.5 w-3.5" /> Plano Pro
            </p>
            <p className="mt-1 text-2xl font-extrabold text-indigo-800 tabular-nums">
              {data.stats.proCount}
            </p>
          </div>
        </div>
      )}

      {/* Filtros */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar workspace, nome ou e-mail..."
            className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-xs"
          />
        </div>
        <select
          value={planFilter}
          onChange={(e) => setPlanFilter(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
        >
          <option value="all">Todos os Planos</option>
          <option value="free">Grátis</option>
          <option value="essential">Essencial</option>
          <option value="pro">Pro</option>
        </select>
      </div>

      {/* Lista de Workspaces */}
      <div className="space-y-3">
        {filteredWorkspaces.map((ws) => {
          const isCurrent = data?.activeWorkspaceId === ws.id;
          const sub = ws.subscription;
          return (
            <div
              key={ws.id}
              className={`rounded-2xl border bg-white p-4 space-y-3 ${
                isCurrent ? "border-emerald-600 ring-1 ring-emerald-600" : "border-slate-200"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-extrabold text-slate-900">{ws.name}</h3>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                      {ws.mode === "shared" ? "Compartilhado" : "Individual"} ({ws.members.length}{" "}
                      membro{ws.members.length !== 1 ? "s" : ""})
                    </span>
                    {isCurrent && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        Em visualização atual
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Validade:{" "}
                    <strong>
                      {sub?.currentPeriodEnd
                        ? new Date(sub.currentPeriodEnd).toLocaleDateString("pt-BR")
                        : "Sem expiração"}
                    </strong>{" "}
                    • Status: <strong>{sub?.status ?? "—"}</strong> • IA usada no mês:{" "}
                    <strong>{sub?.aiMessagesUsedMonth ?? 0}</strong>
                  </p>
                </div>

                {/* Controles rápidos de plano & acesso */}
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={sub?.plan ?? "free"}
                    onChange={(e) =>
                      updateSub(
                        ws.id,
                        e.target.value as "free" | "essential" | "pro",
                        (sub?.status ?? "active") as "active"
                      )
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="free">Grátis</option>
                    <option value="essential">Essencial</option>
                    <option value="pro">Pro</option>
                  </select>

                  <select
                    value={sub?.status ?? "active"}
                    onChange={(e) =>
                      updateSub(
                        ws.id,
                        (sub?.plan ?? "free") as "free",
                        e.target.value as "active" | "trialing" | "past_due" | "canceled"
                      )
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="active">Ativo</option>
                    <option value="trialing">Trial</option>
                    <option value="past_due">Inadimplente (Leitura)</option>
                    <option value="canceled">Cancelado</option>
                  </select>

                  <button
                    type="button"
                    onClick={() =>
                      updateSub(
                        ws.id,
                        (sub?.plan ?? "pro") as "pro",
                        "active",
                        90
                      )
                    }
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                  >
                    +90 dias
                  </button>

                  <button
                    type="button"
                    onClick={() => switchWorkspace(ws.id, ws.name)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <ArrowRightLeft className="h-3 w-3" /> Entrar no Workspace
                  </button>

                  {!isCurrent && (
                    <button
                      type="button"
                      onClick={() => deleteWorkspace(ws.id, ws.name)}
                      className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="Excluir workspace"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Membros do Workspace */}
              <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4 pt-2 border-t border-slate-100">
                {ws.members.map((m) => (
                  <div
                    key={m.memberId}
                    className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-800 truncate">
                        {m.name} {m.isSuperAdmin && "🛡️"}
                      </p>
                      <p className="text-slate-500 truncate">{m.email}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setResetTarget({ userId: m.userId, email: m.email })}
                      title="Redefinir senha deste usuário"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-emerald-700 cursor-pointer shrink-0"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Códigos de Verificação de Pagamento */}
      {data && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <TicketCheck className="h-4 w-4 text-emerald-700" /> Códigos de Verificação de
                Pagamento
              </h2>
              <p className="text-[11px] text-slate-500">
                Usuários só conseguem ativar Essencial/Pro após pagamento confirmado (webhook ou
                código único emitido aqui).
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setGeneratedCode(null);
                setCodeModalOpen(true);
              }}
              className="rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
            >
              + Novo Código
            </button>
          </div>

          {(data.activationCodes ?? []).length === 0 ? (
            <p className="text-xs text-slate-400">
              Nenhum código emitido ainda. Clique em &ldquo;Gerar Código de Pagamento&rdquo; após
              confirmar um pagamento.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto text-xs">
              {(data.activationCodes ?? []).map((c) => {
                const isUsed = Boolean(c.usedAt);
                const isExpired = !isUsed && new Date(c.expiresAt).getTime() <= Date.now();
                return (
                  <div
                    key={c.id}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-800">{c.codePrefix}</span>
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 uppercase">
                          {c.plan} · {c.durationDays}d
                        </span>
                        {isUsed ? (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                            Usado
                          </span>
                        ) : isExpired ? (
                          <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                            Expirado
                          </span>
                        ) : (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            Disponível
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {c.targetEmail ? `Restrito a: ${c.targetEmail}` : "Qualquer e-mail"}
                        {c.paymentReference ? ` · Ref: ${c.paymentReference}` : ""}
                        {" · "}Validade do código:{" "}
                        {new Date(c.expiresAt).toLocaleDateString("pt-BR")}
                      </p>
                    </div>
                    {!isUsed && (
                      <button
                        type="button"
                        onClick={() => revokeActivationCode(c.id)}
                        className="rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                      >
                        Revogar
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Auditoria Global */}
      {data && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <History className="h-4 w-4 text-emerald-700" /> Auditoria Global Recente
          </h2>
          <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto text-xs">
            {data.auditLogs.map((a) => (
              <div key={a.id} className="py-2 flex items-center justify-between gap-2">
                <span className="font-mono font-semibold text-slate-700">{a.eventType}</span>
                <span className="text-[11px] text-slate-400">
                  {new Date(a.createdAt).toLocaleString("pt-BR")}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal Reset Senha */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleResetPassword}
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Redefinir senha: {resetTarget.email}
              </h3>
              <button type="button" onClick={() => setResetTarget(null)} className="cursor-pointer">
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <input
              type="text"
              required
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="Nova senha forte (ex: MiaNova!2026)"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Salvar Nova Senha
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Gerar Código de Verificação de Pagamento */}
      {codeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <TicketCheck className="h-4 w-4 text-emerald-700" /> Código de Verificação de
                Pagamento
              </h3>
              <button
                type="button"
                onClick={() => setCodeModalOpen(false)}
                className="cursor-pointer"
              >
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>

            {generatedCode ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  Envie este código ao cliente após a confirmação do pagamento. Ele é exibido{" "}
                  <strong>apenas uma vez</strong> e permite ativar o plano em{" "}
                  <strong>Configurações → Gestão de Assinatura</strong>.
                </p>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-extrabold text-emerald-950 tracking-wider">
                    {generatedCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(generatedCode);
                      showToast("Código copiado!");
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copiar
                  </button>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setGeneratedCode(null)}
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Gerar Outro
                  </button>
                  <button
                    type="button"
                    onClick={() => setCodeModalOpen(false)}
                    className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleGenerateActivationCode} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600">Plano Pago</label>
                    <select
                      value={codePlan}
                      onChange={(e) => setCodePlan(e.target.value as "essential" | "pro")}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="essential">Essencial</option>
                      <option value="pro">Pro (IA & Automação)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600">Ciclo</label>
                    <select
                      value={codeCycle}
                      onChange={(e) => {
                        const v = e.target.value as "monthly" | "yearly";
                        setCodeCycle(v);
                        setCodeDays(v === "yearly" ? "365" : "30");
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="monthly">Mensal (30d)</option>
                      <option value="yearly">Anual (365d)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600">
                      Duração da assinatura (dias)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      required
                      value={codeDays}
                      onChange={(e) => setCodeDays(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600">
                      Validade p/ resgatar (dias)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      required
                      value={codeExpiresDays}
                      onChange={(e) => setCodeExpiresDays(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-600">
                    Travar para e-mail do comprador (recomendado)
                  </label>
                  <input
                    type="email"
                    value={codeTargetEmail}
                    onChange={(e) => setCodeTargetEmail(e.target.value)}
                    placeholder="cliente@email.com (opcional)"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-600">
                    Referência do pagamento (Pix / Comprovante)
                  </label>
                  <input
                    type="text"
                    value={codePaymentRef}
                    onChange={(e) => setCodePaymentRef(e.target.value)}
                    placeholder="Ex: Pix 04/12 #E12345 (opcional)"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setCodeModalOpen(false)}
                    className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    Gerar Código Único
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal Criar Nova Conta */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleCreateAccount}
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Criar Nova Conta / Workspace</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="cursor-pointer">
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <input
              type="text"
              required
              value={cName}
              onChange={(e) => setCName(e.target.value)}
              placeholder="Nome completo"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="email"
              required
              value={cEmail}
              onChange={(e) => setCEmail(e.target.value)}
              placeholder="E-mail de login"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              required
              value={cPass}
              onChange={(e) => setCPass(e.target.value)}
              placeholder="Senha forte"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
            />
            <input
              type="text"
              value={cWsName}
              onChange={(e) => setCWsName(e.target.value)}
              placeholder="Nome do workspace"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={cPlan}
                onChange={(e) => setCPlan(e.target.value as "free" | "essential" | "pro")}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="free">Grátis</option>
                <option value="essential">Essencial</option>
                <option value="pro">Pro</option>
              </select>
              <select
                value={cMode}
                onChange={(e) => setCMode(e.target.value as "individual" | "shared")}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="individual">Individual</option>
                <option value="shared">Casal/Família</option>
              </select>
              <input
                type="number"
                min={1}
                max={3650}
                value={cDays}
                onChange={(e) => setCDays(e.target.value)}
                placeholder="Dias"
                className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Criar Conta
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
