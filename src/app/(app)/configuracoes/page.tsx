"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Download,
  FileJson,
  ShieldCheck,
  KeyRound,
  Smartphone,
  Users,
  CreditCard,
  Trash2,
  LogOut,
  Check,
  Copy,
  History,
  Lock,
  TicketCheck,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { PLANS, type PlanId } from "@/lib/billing/plans";
import { formatBRL } from "@/lib/utils";

interface SessionItem {
  id: string;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

interface AuditItem {
  id: string;
  eventType: string;
  createdAt: string;
  metadata: Record<string, unknown> | null;
}

export default function ConfiguracoesPage() {
  const router = useRouter();
  const { me, refreshAll, showToast } = useApp();

  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditItem[]>([]);

  // Senha
  const [curPassword, setCurPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwMsg, setPwMsg] = useState("");

  // 2FA
  const [totpSetup, setTotpSetup] = useState<{ secretBase32: string; qrDataUrl: string } | null>(
    null
  );
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [disable2faPw, setDisable2faPw] = useState("");

  // Convite Parceiro
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");

  // Assinatura
  const [billingCycle, setBillingCycle] = useState<"monthly" | "yearly">("yearly");
  const [hasPaymentGateway, setHasPaymentGateway] = useState(false);
  const [activationCode, setActivationCode] = useState("");
  const [billingNotice, setBillingNotice] = useState("");
  const [billingError, setBillingError] = useState("");
  const [redeemingCode, setRedeemingCode] = useState(false);
  const [selectedPaidHint, setSelectedPaidHint] = useState<PlanId | null>(null);

  // Exclusão LGPD
  const [deletePw, setDeletePw] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleteError, setDeleteError] = useState("");

  async function loadSecurity() {
    const [secRes, billRes] = await Promise.all([
      fetch("/api/auth/sessions", { cache: "no-store" }),
      fetch("/api/billing", { cache: "no-store" }),
    ]);
    if (secRes.ok) {
      const data = await secRes.json();
      setSessions(data.sessions || []);
      setAuditLogs(data.auditLogs || []);
    }
    if (billRes.ok) {
      const bData = await billRes.json();
      setHasPaymentGateway(Boolean(bData.hasPaymentGateway));
    }
  }

  useEffect(() => {
    loadSecurity();
  }, []);

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMsg("");
    const res = await fetch("/api/auth/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: curPassword, newPassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      setPwMsg(data.error || "Erro ao alterar senha.");
      return;
    }
    setCurPassword("");
    setNewPassword("");
    setPwMsg("Senha alterada com sucesso e outras sessões encerradas!");
    await loadSecurity();
  }

  async function start2FASetup() {
    const res = await fetch("/api/auth/2fa");
    if (res.ok) {
      setTotpSetup(await res.json());
    }
  }

  async function enable2FA(e: React.FormEvent) {
    e.preventDefault();
    if (!totpSetup) return;
    const res = await fetch("/api/auth/2fa", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secretBase32: totpSetup.secretBase32,
        code: totpCode,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Código inválido.");
      return;
    }
    setRecoveryCodes(data.recoveryCodes || []);
    setTotpSetup(null);
    setTotpCode("");
    await Promise.all([refreshAll(), loadSecurity()]);
    showToast("2FA ativado com sucesso!");
  }

  async function disable2FA(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/auth/2fa", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: disable2faPw }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Senha incorreta.");
      return;
    }
    setDisable2faPw("");
    await Promise.all([refreshAll(), loadSecurity()]);
    showToast("2FA desativado.");
  }

  async function revokeOtherSessions() {
    const res = await fetch("/api/auth/sessions", { method: "DELETE" });
    if (res.ok) {
      await loadSecurity();
      showToast("Todas as outras sessões foram encerradas.");
    }
  }

  async function sendInvite(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/workspaces/invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: inviteEmail }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Erro ao gerar convite.");
      return;
    }
    setInviteUrl(data.inviteUrl);
    setInviteEmail("");
    await refreshAll();
    showToast("Link de convite assinado gerado (expira em 72h)!");
  }

  async function removeMember(memberId: string) {
    const res = await fetch("/api/workspaces/invites", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId }),
    });
    if (res.ok) {
      await refreshAll();
      showToast("Membro removido do workspace.");
    }
  }

  async function selectPlan(plan: PlanId) {
    setBillingError("");
    setBillingNotice("");

    if (plan === "free") {
      if (
        !window.confirm(
          "Tem certeza que deseja voltar para o plano Grátis? Recursos dos planos pagos ficarão bloqueados até uma nova assinatura."
        )
      ) {
        return;
      }
      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "downgrade_free" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBillingError(data.error || "Erro ao alterar plano.");
        return;
      }
      await Promise.all([refreshAll(), loadSecurity()]);
      showToast("Plano alterado para Grátis.");
      return;
    }

    const res = await fetch("/api/billing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "checkout",
        plan,
        billingCycle,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.requiresPaymentVerification) {
        setSelectedPaidHint(plan);
        setBillingNotice(
          `Para ativar o plano ${PLANS[plan].name}, realize o pagamento e informe abaixo o Código de Verificação de Pagamento recebido.`
        );
        return;
      }
      setBillingError(data.error || "Não foi possível iniciar o pagamento.");
      return;
    }
    if (data.checkoutUrl) {
      window.location.href = data.checkoutUrl;
    }
  }

  async function handleRedeemActivationCode(e: React.FormEvent) {
    e.preventDefault();
    setBillingError("");
    setBillingNotice("");
    setRedeemingCode(true);
    try {
      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "redeem_code",
          code: activationCode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBillingError(data.error || "Código de verificação inválido.");
        return;
      }
      setActivationCode("");
      setSelectedPaidHint(null);
      await Promise.all([refreshAll(), loadSecurity()]);
      setBillingNotice(
        `Pagamento verificado! Plano ${data.planName} ativado com sucesso.`
      );
      showToast(`Plano ${data.planName} ativado!`);
    } finally {
      setRedeemingCode(false);
    }
  }

  async function handleDeleteAccount(e: React.FormEvent) {
    e.preventDefault();
    setDeleteError("");
    const res = await fetch("/api/auth/account", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: deletePw,
        confirmationText: deleteConfirm,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setDeleteError(data.error || "Não foi possível excluir a conta.");
      return;
    }
    router.push("/");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
          Configurações, Exportação, Segurança & Assinatura
        </h1>
        <p className="text-xs sm:text-sm text-slate-500">
          Controle total sobre seus dados (LGPD), autenticação 2FA, membros do casal e plano SaaS.
        </p>
      </div>

      {/* 1. Exportação Excel & Backup LGPD */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <Download className="h-4 w-4 text-emerald-700" /> Exportação & Portabilidade (LGPD)
        </h2>
        <div className="grid sm:grid-cols-2 gap-3">
          <a
            href="/api/export?format=xlsx"
            className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 hover:bg-emerald-100/70 transition-colors"
          >
            <div>
              <p className="text-sm font-bold text-emerald-950">Relatório Excel (.xlsx)</p>
              <p className="text-xs text-emerald-800 mt-0.5">
                3 abas: Lancamentos, Resumo_Mensal e Cartoes_e_Dividas (anti-Formula Injection).
              </p>
            </div>
            <Download className="h-5 w-5 text-emerald-700 shrink-0" />
          </a>

          <a
            href="/api/export?format=json"
            className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-4 hover:bg-slate-100 transition-colors"
          >
            <div>
              <p className="text-sm font-bold text-slate-900">Backup Completo (.json)</p>
              <p className="text-xs text-slate-600 mt-0.5">
                Portabilidade integral de todos os dados do workspace conforme LGPD.
              </p>
            </div>
            <FileJson className="h-5 w-5 text-slate-700 shrink-0" />
          </a>
        </div>
      </div>

      {/* 2. Gestão de Assinatura (SaaS) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-emerald-700" /> Gestão de Assinatura
            </h2>
            <p className="text-xs text-slate-500">
              Plano atual: <strong>{me?.subscription.planName}</strong> ({me?.subscription.status})
            </p>
          </div>

          <div className="inline-flex rounded-xl border border-slate-200 p-1 bg-slate-50 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setBillingCycle("monthly")}
              className={`rounded-lg px-3 py-1.5 cursor-pointer ${
                billingCycle === "monthly" ? "bg-white shadow-2xs text-slate-900" : "text-slate-500"
              }`}
            >
              Mensal
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle("yearly")}
              className={`rounded-lg px-3 py-1.5 cursor-pointer ${
                billingCycle === "yearly" ? "bg-emerald-700 text-white" : "text-slate-500"
              }`}
            >
              Anual (até 25% OFF)
            </button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {(["free", "essential", "pro"] as PlanId[]).map((pid) => {
            const p = PLANS[pid];
            const isCurrent = me?.subscription.plan === pid;
            const price =
              billingCycle === "yearly" ? p.yearlyPriceCents : p.monthlyPriceCents;
            return (
              <div
                key={pid}
                className={`rounded-xl border p-4 flex flex-col justify-between ${
                  isCurrent ? "border-emerald-600 bg-emerald-50/40 ring-1 ring-emerald-600" : "border-slate-200"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">{p.name}</h3>
                    {isCurrent && (
                      <span className="rounded-full bg-emerald-700 px-2 py-0.5 text-[10px] font-bold text-white">
                        Atual
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-xl font-extrabold text-slate-900 tabular-nums">
                    {price === 0 ? "R$ 0" : formatBRL(price)}
                    {price > 0 && (
                      <span className="text-xs font-normal text-slate-500">
                        /{billingCycle === "yearly" ? "ano" : "mês"}
                      </span>
                    )}
                  </p>
                  <ul className="mt-3 space-y-1.5 text-xs text-slate-600">
                    {p.highlights.map((h) => (
                      <li key={h} className="flex items-start gap-1.5">
                        <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={isCurrent || (me?.role !== "owner" && !me?.user.isSuperAdmin)}
                  onClick={() => selectPlan(pid)}
                  className={`mt-4 w-full rounded-xl py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                    isCurrent || (me?.role !== "owner" && !me?.user.isSuperAdmin)
                      ? "bg-slate-200 text-slate-500 cursor-default"
                      : pid === "free"
                        ? "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                        : "bg-emerald-700 text-white hover:bg-emerald-800 cursor-pointer"
                  }`}
                >
                  {isCurrent ? (
                    "Plano Ativo"
                  ) : pid === "free" ? (
                    "Mudar para Grátis"
                  ) : hasPaymentGateway ? (
                    `Pagar e Assinar ${p.name}`
                  ) : (
                    <>
                      <Lock className="h-3.5 w-3.5" /> Assinar {p.name} (Verificação)
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>

        {/* Verificação de Pagamento por Código Único */}
        {me?.role === "owner" || me?.user.isSuperAdmin ? (
          <div
            className={`rounded-xl border p-4 space-y-3 ${
              selectedPaidHint
                ? "border-emerald-400 bg-emerald-50/70 ring-1 ring-emerald-300"
                : "border-slate-200 bg-slate-50/80"
            }`}
          >
            <div className="flex items-start gap-2.5">
              <TicketCheck className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-xs font-bold text-slate-900">
                  Verificação de Pagamento — Ativar Plano Pago
                </h3>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  A troca para <strong>Essencial</strong> ou <strong>Pro</strong> só é liberada após
                  pagamento confirmado. Insira o código único de verificação que você recebeu ao
                  efetuar o pagamento.
                </p>
              </div>
            </div>

            {billingNotice && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900">
                {billingNotice}
              </div>
            )}
            {billingError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                {billingError}
              </div>
            )}

            <form
              onSubmit={handleRedeemActivationCode}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                required
                value={activationCode}
                onChange={(e) => setActivationCode(e.target.value.toUpperCase())}
                placeholder="Ex: MIA-PRO-XXXX-XXXX-XXXX"
                className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-mono tracking-wider uppercase"
              />
              <button
                type="submit"
                disabled={redeemingCode}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                {redeemingCode ? "Verificando..." : "Verificar e Ativar Plano"}
              </button>
            </form>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 flex items-center gap-2">
            <Lock className="h-4 w-4 text-slate-500 shrink-0" />
            <span>Apenas o titular do workspace pode gerenciar ou ativar planos pagos.</span>
          </div>
        )}
      </div>

      {/* 3. Membros do Workspace (Modo Casal / Família) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <Users className="h-4 w-4 text-emerald-700" /> Membros do Workspace ({me?.members.length}/
          {me?.subscription.maxMembers})
        </h2>

        <div className="divide-y divide-slate-100">
          {(me?.members ?? []).map((m) => (
            <div key={m.id} className="flex items-center justify-between py-2.5 text-xs">
              <div>
                <p className="font-bold text-slate-900">
                  {m.name}{" "}
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                    {m.role === "owner" ? "Titular" : "Membro"}
                  </span>
                </p>
                <p className="text-slate-500">{m.email}</p>
              </div>
              {me?.role === "owner" && m.role !== "owner" && (
                <button
                  type="button"
                  onClick={() => removeMember(m.id)}
                  className="text-rose-600 hover:underline font-semibold cursor-pointer"
                >
                  Remover
                </button>
              )}
            </div>
          ))}
        </div>

        {me?.role === "owner" && (
          <form onSubmit={sendInvite} className="flex flex-col sm:flex-row gap-2 pt-2">
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="E-mail do cônjuge ou parceiro(a)"
              className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-xs"
            />
            <button
              type="submit"
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              Gerar Link de Convite Seguro
            </button>
          </form>
        )}

        {inviteUrl && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 flex items-center justify-between gap-2 text-xs">
            <span className="font-mono truncate text-emerald-900">{inviteUrl}</span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(inviteUrl);
                showToast("Link copiado!");
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white shrink-0 cursor-pointer"
            >
              <Copy className="h-3 w-3" /> Copiar
            </button>
          </div>
        )}
      </div>

      {/* 4. Segurança: Senha + 2FA (TOTP) + Sessões + Auditoria */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Alterar Senha */}
        <form
          onSubmit={handleChangePassword}
          className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3"
        >
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-emerald-700" /> Alterar Senha (Argon2id)
          </h2>
          <input
            type="password"
            required
            value={curPassword}
            onChange={(e) => setCurPassword(e.target.value)}
            placeholder="Senha atual"
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs"
          />
          <input
            type="password"
            required
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Nova senha forte (mín. 10 chars, maiúscula, número, símbolo)"
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs"
          />
          {pwMsg && <p className="text-xs font-medium text-emerald-700">{pwMsg}</p>}
          <button
            type="submit"
            className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
          >
            Atualizar Senha
          </button>
        </form>

        {/* 2FA TOTP */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-emerald-700" /> Autenticação em 2 Fatores (2FA)
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                me?.user.totpEnabled
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {me?.user.totpEnabled ? "Ativo" : "Desativado"}
            </span>
          </div>

          {!me?.user.totpEnabled ? (
            !totpSetup ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-500">
                  Proteja sua conta com Google Authenticator, Authy ou 1Password.
                </p>
                <button
                  type="button"
                  onClick={start2FASetup}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  Configurar 2FA agora
                </button>
              </div>
            ) : (
              <form onSubmit={enable2FA} className="space-y-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={totpSetup.qrDataUrl}
                  alt="QR Code 2FA"
                  className="h-40 w-40 rounded-xl border border-slate-200"
                />
                <p className="text-[11px] font-mono text-slate-600 break-all">
                  Chave manual: {totpSetup.secretBase32}
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="Código de 6 dígitos"
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    Ativar
                  </button>
                </div>
              </form>
            )
          ) : (
            <form onSubmit={disable2FA} className="space-y-2.5">
              <p className="text-xs text-emerald-700 font-medium">
                2FA está protegendo seu login. Para desativar, confirme sua senha atual:
              </p>
              <div className="flex gap-2">
                <input
                  type="password"
                  required
                  value={disable2faPw}
                  onChange={(e) => setDisable2faPw(e.target.value)}
                  placeholder="Senha atual"
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-xl border border-rose-200 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                >
                  Desativar
                </button>
              </div>
            </form>
          )}

          {recoveryCodes.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-1.5">
              <p className="text-xs font-bold text-amber-900">
                Guarde seus 8 códigos de recuperação (exibidos apenas uma vez):
              </p>
              <div className="grid grid-cols-2 gap-1 font-mono text-[11px] text-amber-950">
                {recoveryCodes.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Sessões Ativas & Log de Auditoria */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-700" /> Sessões Ativas ({sessions.length})
            </h2>
            <button
              type="button"
              onClick={revokeOtherSessions}
              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" /> Encerrar outras
            </button>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {sessions.map((s) => (
              <div key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-800 truncate">
                    {s.userAgent || "Navegador Web"}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Iniciada em {new Date(s.createdAt).toLocaleString("pt-BR")}
                  </p>
                </div>
                {s.isCurrent && (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 shrink-0">
                    Atual
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <History className="h-4 w-4 text-emerald-700" /> Log de Auditoria Recente
          </h2>
          <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto text-xs">
            {auditLogs.map((a) => (
              <div key={a.id} className="py-2 flex items-center justify-between gap-2">
                <span className="font-mono font-semibold text-slate-700">{a.eventType}</span>
                <span className="text-[11px] text-slate-400">
                  {new Date(a.createdAt).toLocaleString("pt-BR")}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 5. Zona de Perigo: Exclusão Definitiva LGPD */}
      <form
        onSubmit={handleDeleteAccount}
        className="rounded-2xl border border-rose-200 bg-rose-50/60 p-5 space-y-3"
      >
        <h2 className="text-sm font-bold text-rose-900 flex items-center gap-2">
          <Trash2 className="h-4 w-4" /> Exclusão Definitiva da Conta e Dados (LGPD)
        </h2>
        <p className="text-xs text-rose-800">
          Esta ação é irreversível. Recomendamos baixar seu backup JSON/Excel antes de prosseguir.
        </p>
        {deleteError && <p className="text-xs font-bold text-rose-700">{deleteError}</p>}
        <div className="grid sm:grid-cols-3 gap-2.5">
          <input
            type="password"
            required
            value={deletePw}
            onChange={(e) => setDeletePw(e.target.value)}
            placeholder="Sua senha atual"
            className="rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs"
          />
          <input
            type="text"
            required
            value={deleteConfirm}
            onChange={(e) => setDeleteConfirm(e.target.value)}
            placeholder='Digite "EXCLUIR MINHA CONTA"'
            className="rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-xl bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 cursor-pointer"
          >
            Excluir Conta Definitivamente
          </button>
        </div>
      </form>
    </div>
  );
}
