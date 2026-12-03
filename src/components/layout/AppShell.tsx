"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  PiggyBank,
  ReceiptText,
  CheckSquare,
  CreditCard,
  Users,
  Calculator,
  Settings,
  UploadCloud,
  Sparkles,
  Plus,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  LogOut,
  AlertTriangle,
  Shield,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import {
  addMonths,
  formatMonthLabel,
  formatMonthShort,
  getCurrentMonthYYYYMM,
} from "@/lib/utils";
import { TransactionModal } from "@/components/transactions/TransactionModal";
import { MiaChatDrawer } from "@/components/ai/MiaChatDrawer";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", shortLabel: "Início", icon: LayoutDashboard },
  { href: "/reserva", label: "Reserva de Emergência", shortLabel: "Reserva", icon: PiggyBank },
  { href: "/extrato", label: "Extrato & Lançamentos", shortLabel: "Extrato", icon: ReceiptText },
  { href: "/contas", label: "Contas & Pagamentos", shortLabel: "Contas", icon: CheckSquare },
  { href: "/cartoes", label: "Cartões & Cofre", shortLabel: "Cartões", icon: CreditCard },
  { href: "/terceiros", label: "Terceiros & Empréstimos", shortLabel: "Terceiros", icon: Users },
  { href: "/simulador", label: "Simulador de Compra", shortLabel: "Simulador", icon: Calculator },
  { href: "/importar", label: "Importar Extratos", shortLabel: "Importar", icon: UploadCloud },
  { href: "/configuracoes", label: "Configurações & Plano", shortLabel: "Config", icon: Settings },
];

const MOBILE_BOTTOM_TABS = [
  NAV_ITEMS[0], // Dashboard
  NAV_ITEMS[2], // Extrato
  NAV_ITEMS[3], // Contas
  NAV_ITEMS[4], // Cartões
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    me,
    selectedMonth,
    setSelectedMonth,
    openTransactionModal,
    setMiaOpen,
  } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems = me?.user.isSuperAdmin
    ? [
        ...NAV_ITEMS,
        {
          href: "/admin",
          label: "Painel Admin (Master)",
          shortLabel: "Admin",
          icon: Shield,
        },
      ]
    : NAV_ITEMS;

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white z-30">
        <div className="flex items-center gap-2.5 px-5 py-4 border-b border-slate-100">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-teal-800 text-white font-bold shadow-xs">
            M
          </div>
          <div className="min-w-0">
            <p className="text-base font-extrabold tracking-tight text-slate-900 truncate">
              Mia<span className="text-emerald-700">Finance</span>
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              {me?.workspace.name || "Carregando..."}
            </p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                  active
                    ? "bg-emerald-50 text-emerald-800 font-semibold shadow-2xs"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? "text-emerald-700" : "text-slate-400"
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Card Mia IA + Usuário */}
        <div className="p-3 border-t border-slate-100 space-y-2.5">
          <button
            type="button"
            onClick={() => setMiaOpen(true)}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-700 to-teal-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:opacity-95 cursor-pointer"
          >
            <Sparkles className="h-4 w-4" />
            Falar com a Mia IA
          </button>

          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">
                {me?.user.name || "..."}
              </p>
              <p className="text-[10px] font-medium text-emerald-700">
                Plano {me?.subscription.planName || "..."} •{" "}
                {me?.workspace.mode === "shared" ? "Modo Casal" : "Individual"}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Sair"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col lg:pl-64 min-w-0">
        {/* Sticky Top Header (Desktop + Mobile) */}
        <header className="sticky top-0 z-20 border-b border-slate-200/90 bg-white/90 backdrop-blur-md">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:px-6">
            {/* Mobile Brand */}
            <div className="flex items-center gap-2 lg:hidden">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-600 to-teal-800 text-white text-sm font-bold">
                M
              </div>
            </div>

            {/* Seletor Global Dinâmico de Mês/Ano (sem limite fixo de datas) */}
            <div className="flex items-center gap-0.5 sm:gap-1 rounded-xl border border-slate-200 bg-slate-50 p-0.5 sm:p-1 min-w-0">
              <button
                type="button"
                onClick={() => setSelectedMonth(addMonths(selectedMonth, -1))}
                className="rounded-lg p-1 sm:p-1.5 text-slate-600 hover:bg-white hover:shadow-2xs cursor-pointer shrink-0"
                aria-label="Mês anterior"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <label className="relative flex items-center cursor-pointer px-1 sm:px-1.5">
                <span className="sm:hidden text-xs font-bold text-slate-800 whitespace-nowrap">
                  {formatMonthShort(selectedMonth)}
                </span>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => {
                    if (/^\d{4}-\d{2}$/.test(e.target.value)) {
                      setSelectedMonth(e.target.value);
                    }
                  }}
                  aria-label="Selecionar mês e ano"
                  className="absolute inset-0 opacity-0 sm:static sm:opacity-100 bg-transparent text-xs sm:text-sm font-bold text-slate-800 focus:outline-none cursor-pointer sm:w-auto w-full"
                />
              </label>

              <button
                type="button"
                onClick={() => setSelectedMonth(addMonths(selectedMonth, 1))}
                className="rounded-lg p-1 sm:p-1.5 text-slate-600 hover:bg-white hover:shadow-2xs cursor-pointer shrink-0"
                aria-label="Próximo mês"
              >
                <ChevronRight className="h-4 w-4" />
              </button>

              {selectedMonth !== getCurrentMonthYYYYMM() && (
                <button
                  type="button"
                  onClick={() => setSelectedMonth(getCurrentMonthYYYYMM())}
                  className="hidden sm:inline-block rounded-lg bg-emerald-100 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-200 cursor-pointer"
                >
                  Hoje
                </button>
              )}
            </div>

            {/* Ações Rápidas */}
            <div className="flex items-center gap-2">
              <span className="hidden xl:inline-block text-xs font-medium text-slate-500 mr-1">
                {formatMonthLabel(selectedMonth)}
              </span>

              <button
                type="button"
                onClick={() => setMiaOpen(true)}
                className="lg:hidden flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-pointer"
                aria-label="Abrir Mia IA"
              >
                <Sparkles className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => openTransactionModal()}
                disabled={me?.subscription.isReadOnly}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-xs hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span className="hidden sm:inline">Novo Lançamento</span>
                <span className="sm:hidden">Novo</span>
              </button>
            </div>
          </div>

          {/* Aviso de Modo Somente Leitura (Regra de respeito em inadimplência) */}
          {me?.subscription.isReadOnly && (
            <div className="bg-amber-50 border-t border-amber-200 px-4 py-2 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                Assinatura vencida/cancelada — conta em <strong>modo somente leitura</strong>. Seus
                dados estão intactos e exportáveis em Excel/JSON.
              </span>
              <Link
                href="/configuracoes"
                className="font-bold underline text-amber-950 hover:text-emerald-800"
              >
                Renovar assinatura →
              </Link>
            </div>
          )}
        </header>

        {/* Page Body */}
        <main className="flex-1 mx-auto w-full max-w-7xl px-3 py-5 sm:px-6 pb-24 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md safe-bottom">
        <div className="grid grid-cols-5 items-center">
          {MOBILE_BOTTOM_TABS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center py-2 text-[11px] font-medium ${
                  active ? "text-emerald-700 font-bold" : "text-slate-500"
                }`}
              >
                <Icon className={`h-5 w-5 mb-0.5 ${active ? "text-emerald-700" : "text-slate-400"}`} />
                {item.shortLabel}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center py-2 text-[11px] font-medium text-slate-500 cursor-pointer"
          >
            <Menu className="h-5 w-5 mb-0.5 text-slate-400" />
            Mais
          </button>
        </div>
      </nav>

      {/* Mobile Drawer "Mais" */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-xs">
          <div className="w-72 max-w-[85vw] h-full bg-white shadow-2xl flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4">
              <div>
                <p className="text-sm font-bold text-slate-900">{me?.workspace.name}</p>
                <p className="text-xs text-emerald-700">
                  {formatMonthShort(selectedMonth)} • Plano {me?.subscription.planName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium ${
                      active ? "bg-emerald-50 text-emerald-800 font-semibold" : "text-slate-700"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </div>
            <div className="p-3 border-t border-slate-100">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-700"
              >
                <LogOut className="h-4 w-4" /> Sair da conta
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modais e Drawers Globais */}
      <TransactionModal />
      <MiaChatDrawer />
    </div>
  );
}
