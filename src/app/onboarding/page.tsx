"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, Plus, Trash2, ArrowRight, Users, User } from "lucide-react";

interface MeCategory {
  id: string;
  name: string;
  type: string;
  color: string;
  monthlyBudgetCents: number | null;
}

interface MeTag {
  id: string;
  name: string;
  color: string;
}

export default function OnboardingPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [workspaceName, setWorkspaceName] = useState("");
  const [mode, setMode] = useState<"individual" | "shared">("individual");
  const [categories, setCategories] = useState<MeCategory[]>([]);
  const [tags, setTags] = useState<MeTag[]>([]);
  const [newCatName, setNewCatName] = useState("");
  const [newTagName, setNewTagName] = useState("");

  async function load() {
    const res = await fetch("/api/auth/me");
    if (res.status === 401) {
      router.push("/login");
      return;
    }
    const data = await res.json();
    setWorkspaceName(data.workspace.name);
    setMode(data.workspace.mode);
    setCategories(data.categories.filter((c: MeCategory) => c.type === "expense"));
    setTags(data.tags);
    setLoading(false);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function addCategory() {
    if (!newCatName.trim()) return;
    await fetch("/api/workspaces", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        newCategory: { name: newCatName.trim(), type: "expense", color: "#059669" },
      }),
    });
    setNewCatName("");
    await load();
  }

  async function removeCategory(id: string) {
    await fetch("/api/workspaces", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deleteCategoryId: id }),
    });
    await load();
  }

  async function addTag() {
    if (!newTagName.trim()) return;
    await fetch("/api/workspaces", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        newTag: { name: newTagName.trim(), color: "#0284c7" },
      }),
    });
    setNewTagName("");
    await load();
  }

  async function removeTag(id: string) {
    await fetch("/api/workspaces", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deleteTagId: id }),
    });
    await load();
  }

  async function finishOnboarding() {
    setSaving(true);
    try {
      await fetch("/api/workspaces", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: workspaceName,
          mode,
          onboardingCompleted: true,
        }),
      });
      router.push("/dashboard");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Preparando seu workspace...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50/70 to-slate-50 py-10 px-4">
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-lg space-y-6">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
            <Sparkles className="h-3.5 w-3.5" /> Personalização Inicial
          </span>
          <h1 className="mt-3 text-2xl font-bold text-slate-900">
            Deixe o MiaFinance com a sua cara
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Tudo aqui é 100% editável depois — categorias, perfis responsáveis e tetos mensais.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Nome do Workspace
            </label>
            <input
              type="text"
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Modo de Uso</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode("individual")}
                className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-semibold cursor-pointer ${
                  mode === "individual"
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 text-slate-600"
                }`}
              >
                <User className="h-4 w-4" /> Individual
              </button>
              <button
                type="button"
                onClick={() => setMode("shared")}
                className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-semibold cursor-pointer ${
                  mode === "shared"
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 text-slate-600"
                }`}
              >
                <Users className="h-4 w-4" /> Casal/Família
              </button>
            </div>
          </div>
        </div>

        {/* Etiquetas de Responsavel */}
        <div>
          <h2 className="text-sm font-bold text-slate-900 mb-2">
            Etiquetas de Responsável pelo Gasto
          </h2>
          <p className="text-xs text-slate-500 mb-3">
            Ex: nomes dos membros, &quot;Casa / Compartilhado&quot;, &quot;Pets&quot;, &quot;Carro&quot;...
          </p>
          <div className="flex flex-wrap gap-2 mb-3">
            {tags.map((tag) => (
              <span
                key={tag.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: tag.color }}
                />
                {tag.name}
                <button
                  type="button"
                  onClick={() => removeTag(tag.id)}
                  className="text-slate-400 hover:text-rose-600 cursor-pointer"
                  aria-label={`Remover ${tag.name}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              placeholder="Nova etiqueta (ex: Casa, Parceiro, Pets)"
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={addTag}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Adicionar
            </button>
          </div>
        </div>

        {/* Categorias */}
        <div>
          <h2 className="text-sm font-bold text-slate-900 mb-2">Categorias de Despesa</h2>
          <div className="flex flex-wrap gap-2 mb-3">
            {categories.map((cat) => (
              <span
                key={cat.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: cat.color }}
                />
                {cat.name}
                <button
                  type="button"
                  onClick={() => removeCategory(cat.id)}
                  className="text-slate-400 hover:text-rose-600 cursor-pointer"
                  aria-label={`Remover ${cat.name}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="Nova categoria (ex: Academia, Viagem)"
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={addCategory}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Adicionar
            </button>
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="button"
            disabled={saving}
            onClick={finishOnboarding}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 cursor-pointer"
          >
            {saving ? "Salvando..." : "Ir para o meu Dashboard"}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
