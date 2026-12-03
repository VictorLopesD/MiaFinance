import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatBRL(cents: number): string {
  const value = (cents || 0) / 100;
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value);
}

export function parseBRLToCents(input: string | number): number {
  if (typeof input === "number") {
    return Math.round(input * 100);
  }
  const cleaned = input
    .replace(/[^\d,.-]/g, "")
    .trim();
  if (!cleaned) return 0;

  // Detect Brazilian format (e.g. "1.234,56") vs dot decimal ("1234.56")
  const hasComma = cleaned.includes(",");
  const normalized = hasComma
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : cleaned;
  const parsed = Number.parseFloat(normalized);
  if (Number.isNaN(parsed)) return 0;
  return Math.round(parsed * 100);
}

export function getCurrentMonthYYYYMM(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function addMonths(yyyyMm: string, delta: number): string {
  const [yStr, mStr] = yyyyMm.split("-");
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  const d = new Date(Date.UTC(y, m + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function compareMonths(a: string, b: string): number {
  return a.localeCompare(b);
}

export function monthsRange(startMonth: string, endMonth: string): string[] {
  const result: string[] = [];
  if (compareMonths(startMonth, endMonth) > 0) return result;
  let current = startMonth;
  let guard = 0;
  while (compareMonths(current, endMonth) <= 0 && guard < 120) {
    result.push(current);
    current = addMonths(current, 1);
    guard++;
  }
  return result;
}

export function formatMonthLabel(yyyyMm: string): string {
  const [yStr, mStr] = yyyyMm.split("-");
  const date = new Date(Number(yStr), Number(mStr) - 1, 1);
  const formatted = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatMonthShort(yyyyMm: string): string {
  const [yStr, mStr] = yyyyMm.split("-");
  const date = new Date(Number(yStr), Number(mStr) - 1, 1);
  const formatted = new Intl.DateTimeFormat("pt-BR", {
    month: "short",
    year: "2-digit",
  }).format(date);
  return formatted.replace(".", "").charAt(0).toUpperCase() + formatted.replace(".", "").slice(1);
}

export function buildDueDateForMonth(yyyyMm: string, day: number): string {
  const [yStr, mStr] = yyyyMm.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const lastDay = new Date(y, m, 0).getDate();
  const clampedDay = Math.min(Math.max(1, day), lastDay);
  return `${yStr}-${mStr}-${String(clampedDay).padStart(2, "0")}`;
}

export function todayYYYYMMDD(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
}
