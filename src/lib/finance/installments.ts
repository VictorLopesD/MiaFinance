import { addMonths, buildDueDateForMonth } from "@/lib/utils";

/**
 * Calcula o mes de referencia (YYYY-MM) e a data de vencimento (YYYY-MM-DD)
 * da fatura de um cartao com base na data de compra/referencia, dia de fechamento e dia de vencimento.
 *
 * - Se o dia da compra for >= dia de fechamento do mes, entra no ciclo do mes seguinte.
 * - Se o dia de vencimento for < dia de fechamento (ex.: fecha dia 25, vence dia 5),
 *   a fatura que fecha em M vence no mes M+1.
 */
export function computeCardBillingCycle(params: {
  referenceDate: string; // YYYY-MM-DD
  closingDay: number;
  dueDay: number;
}): { referenceMonth: string; dueDate: string } {
  const baseMonth = params.referenceDate.slice(0, 7);
  const [yStr, mStr] = baseMonth.split("-");
  const lastDayOfBaseMonth = new Date(Number(yStr), Number(mStr), 0).getDate();
  const effectiveClosingDay = Math.min(Math.max(1, params.closingDay), lastDayOfBaseMonth);
  const day = Number(params.referenceDate.slice(8, 10)) || 1;

  const closingMonth = day >= effectiveClosingDay ? addMonths(baseMonth, 1) : baseMonth;
  const referenceMonth =
    params.dueDay < params.closingDay ? addMonths(closingMonth, 1) : closingMonth;
  const dueDate = buildDueDateForMonth(referenceMonth, params.dueDay);

  return { referenceMonth, dueDate };
}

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
