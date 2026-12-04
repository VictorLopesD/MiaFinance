"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { MonthlyOverviewResult } from "@/lib/finance/metrics";
import { getCurrentMonthYYYYMM } from "@/lib/utils";

export interface MeResponse {
  user: {
    id: string;
    name: string;
    email: string;
    emailVerifiedAt: string | null;
    totpEnabled: boolean;
    isSuperAdmin: boolean;
  };
  workspace: {
    id: string;
    name: string;
    mode: "individual" | "shared";
    carryOverEnabled: boolean;
    carryOverStartMonth: string | null;
    onboardingCompleted: boolean;
  };
  role: "owner" | "member";
  displayLabel: string;
  subscription: {
    plan: "free" | "essential" | "pro";
    planName: string;
    billingCycle: "monthly" | "yearly";
    status: "active" | "trialing" | "past_due" | "canceled";
    currentPeriodEnd: string | null;
    aiMessagesUsedMonth: number;
    aiLimit: number;
    maxCards: number;
    maxMembers: number;
    isReadOnly: boolean;
    features: Record<string, boolean>;
  };
  members: Array<{
    id: string;
    userId: string;
    role: string;
    displayLabel: string;
    name: string;
    email: string;
  }>;
  categories: Array<{
    id: string;
    name: string;
    type: string;
    color: string;
    icon: string;
    isEssential: boolean;
    monthlyBudgetCents: number | null;
  }>;
  tags: Array<{
    id: string;
    name: string;
    color: string;
    linkedUserId: string | null;
  }>;
  cards: Array<{
    id: string;
    nickname: string;
    holderName: string;
    color: string;
    brand: string;
    creditLimitCents: number;
    closingDay: number;
    dueDay: number;
    status: "active" | "paused";
    pausedDebtCents: number;
  }>;
}

export interface TransactionPrefill {
  id?: string;
  description?: string;
  type?: "expense" | "income" | "third_party_receivable" | "third_party_payable";
  amountCents?: number;
  date?: string;
  dueDate?: string | null;
  referenceMonth?: string;
  paymentMethod?: "pix" | "debit" | "boleto" | "cash" | "transfer" | "credit_card";
  categoryId?: string | null;
  cardId?: string | null;
  responsibleTagId?: string | null;
  status?: "pending" | "paid";
  installments?: number;
  recurringRuleId?: string | null;
  thirdPartyPerson?: string | null;
  deductFromCardId?: string | null;
  notes?: string;
}

interface AppContextValue {
  me: MeResponse | null;
  overview: MonthlyOverviewResult | null;
  selectedMonth: string;
  setSelectedMonth: (month: string) => void;
  loading: boolean;
  refreshAll: () => Promise<void>;
  txModalOpen: boolean;
  txModalPrefill: TransactionPrefill | null;
  openTransactionModal: (prefill?: TransactionPrefill) => void;
  closeTransactionModal: () => void;
  miaOpen: boolean;
  setMiaOpen: (open: boolean) => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [overview, setOverview] = useState<MonthlyOverviewResult | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentMonthYYYYMM());
  const [loading, setLoading] = useState(true);
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txModalPrefill, setTxModalPrefill] = useState<TransactionPrefill | null>(null);
  const [miaOpen, setMiaOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
    }, 3500);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [meRes, ovRes] = await Promise.all([
        fetch("/api/auth/me", { cache: "no-store" }),
        fetch(`/api/overview?month=${encodeURIComponent(selectedMonth)}`, {
          cache: "no-store",
        }),
      ]);

      if (meRes.status === 401 || ovRes.status === 401) {
        router.push("/login");
        return;
      }

      if (meRes.ok) {
        setMe(await meRes.json());
      }
      if (ovRes.ok) {
        setOverview(await ovRes.json());
      }
    } finally {
      setLoading(false);
    }
  }, [router, selectedMonth]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const openTransactionModal = useCallback((prefill?: TransactionPrefill) => {
    setTxModalPrefill(prefill ?? null);
    setTxModalOpen(true);
  }, []);

  const closeTransactionModal = useCallback(() => {
    setTxModalOpen(false);
    setTxModalPrefill(null);
  }, []);

  return (
    <AppContext.Provider
      value={{
        me,
        overview,
        selectedMonth,
        setSelectedMonth,
        loading,
        refreshAll,
        txModalOpen,
        txModalPrefill,
        openTransactionModal,
        closeTransactionModal,
        miaOpen,
        setMiaOpen,
        toastMessage,
        showToast,
      }}
    >
      {children}
      {toastMessage && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 z-50 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-xl border border-slate-700 animate-fade-in">
          {toastMessage}
        </div>
      )}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
