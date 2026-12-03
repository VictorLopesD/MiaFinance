import { addMonths, buildDueDateForMonth } from "@/lib/utils";

/**
 * Divide um valor total em centavos em N parcelas (1x a 24x),
 * ajustando eventual diferenca de centavos na ultima parcela.
 */
export function splitInstallmentAmounts(totalCents: number, count: number): number[] {
  const safeCount = Math.min(24, Math.max(1, Math.floor(count)));
  if (safeCount === 1) return [totalCents];

  const base = Math.floor(totalCents / safeCount);
  const remainder = totalCents - base * safeCount;
  const result = Array.from({ length: safeCount }, () => base);
  result[safeCount - 1] += remainder;
  return result;
}

export interface ProjectedInstallment {
  installmentNumber: number;
  installmentTotal: number;
  amountCents: number;
  referenceMonth: string;
  date: string;
  dueDate: string;
  description: string;
}

export function buildInstallmentSchedule(params: {
  baseDescription: string;
  totalAmountCents: number;
  installmentsCount: number;
  startMonth: string;
  dayOfMonth: number;
  dueDay?: number;
}): ProjectedInstallment[] {
  const amounts = splitInstallmentAmounts(params.totalAmountCents, params.installmentsCount);
  const total = amounts.length;

  return amounts.map((amountCents, index) => {
    const num = index + 1;
    const referenceMonth = addMonths(params.startMonth, index);
    const date = buildDueDateForMonth(referenceMonth, params.dayOfMonth);
    const dueDate = buildDueDateForMonth(referenceMonth, params.dueDay ?? params.dayOfMonth);
    const description =
      total > 1 ? `${params.baseDescription} (${num}/${total})` : params.baseDescription;

    return {
      installmentNumber: num,
      installmentTotal: total,
      amountCents,
      referenceMonth,
      date,
      dueDate,
      description,
    };
  });
}
