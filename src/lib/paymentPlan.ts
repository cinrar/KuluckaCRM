export const MAX_PAYMENT_INSTALLMENTS = 18;

export type PaymentScheduleKind = "down_payment" | "installment";

export type PaymentScheduleItem = {
  key: string;
  kind: PaymentScheduleKind;
  title: string;
  amount: number;
  dueDate: string;
};

export type PaymentPlanInput = {
  totalAmount: number;
  downPayment: number;
  installmentCount: number;
  downPaymentDueDate: string;
  firstInstallmentDate: string;
};

export type PaymentPlanResult = {
  items: PaymentScheduleItem[];
  remaining: number;
  installmentAmount: number;
  error: string | null;
};

const toKurus = (value: number) => Math.round((Number(value) || 0) * 100);

const fromKurus = (value: number) => value / 100;

export const addMonthsToDateKey = (dateKey: string, months: number): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    return dateKey;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const cursor = new Date(year, month - 1 + months, 1);
  const lastDay = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  cursor.setDate(Math.min(day, lastDay));

  const nextYear = cursor.getFullYear();
  const nextMonth = String(cursor.getMonth() + 1).padStart(2, "0");
  const nextDay = String(cursor.getDate()).padStart(2, "0");
  return `${nextYear}-${nextMonth}-${nextDay}`;
};

export const splitAmount = (amount: number, count: number): number[] => {
  if (count <= 0) {
    return [];
  }

  const total = toKurus(amount);
  const base = Math.floor(total / count);
  const extra = total % count;
  return Array.from({ length: count }, (_, index) => fromKurus(base + (index < extra ? 1 : 0)));
};

const splitKurusLastGetsExtra = (total: number, count: number): number[] => {
  if (count <= 0) {
    return [];
  }
  const base = Math.floor(total / count);
  const extra = total % count;
  return Array.from({ length: count }, (_, index) => base + (index >= count - extra ? 1 : 0));
};

/** Net tutarı satırlara eşit böler. Tahsilatı olan satır tahsilatın altına inmez; kuruş farkı son serbest satırda kalır. */
export const distributeAmountsWithFloors = <T extends { expectedAmount: number; collectedAmount: number }>(
  rows: T[],
  total: number,
): T[] => {
  if (rows.length === 0) {
    return rows;
  }

  const target = Math.max(0, toKurus(total));
  const floors = rows.map((row) => Math.max(0, toKurus(row.collectedAmount)));
  const pinned = floors.map(() => false);
  const assigned = floors.map(() => 0);

  for (let guard = 0; guard <= rows.length; guard += 1) {
    const open = assigned.map((_, index) => index).filter((index) => !pinned[index]);
    if (open.length === 0) {
      break;
    }
    const pinnedSum = assigned.reduce((sum, value, index) => sum + (pinned[index] ? value : 0), 0);
    const leftover = Math.max(0, target - pinnedSum);
    const shares = splitKurusLastGetsExtra(leftover, open.length);
    let pinnedNow = false;
    open.forEach((index, shareIndex) => {
      if (shares[shareIndex] < floors[index]) {
        assigned[index] = floors[index];
        pinned[index] = true;
        pinnedNow = true;
      }
    });
    if (!pinnedNow) {
      open.forEach((index, shareIndex) => {
        assigned[index] = shares[shareIndex];
      });
      break;
    }
  }

  return rows.map((row, index) => ({
    ...row,
    expectedAmount: fromKurus(assigned[index]),
  }));
};

export const formatPlanDate = (dateKey: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    return dateKey || "-";
  }
  return `${match[3]}.${match[2]}.${match[1]}`;
};

export const buildPaymentSchedule = (input: PaymentPlanInput): PaymentPlanResult => {
  const totalAmount = Math.max(0, Number(input.totalAmount) || 0);
  const downPayment = Math.max(0, Number(input.downPayment) || 0);
  const installmentCount = Math.round(Number(input.installmentCount) || 0);
  const remaining = fromKurus(toKurus(totalAmount) - toKurus(downPayment));

  if (totalAmount <= 0) {
    return {
      items: [],
      remaining: 0,
      installmentAmount: 0,
      error: "Önce toplam tutarı girin.",
    };
  }

  if (downPayment > totalAmount) {
    return {
      items: [],
      remaining,
      installmentAmount: 0,
      error: "Peşinat toplam tutardan büyük olamaz.",
    };
  }

  if (remaining > 0 && (installmentCount < 1 || installmentCount > MAX_PAYMENT_INSTALLMENTS)) {
    return {
      items: [],
      remaining,
      installmentAmount: 0,
      error: `Kalan tutar için 1 ile ${MAX_PAYMENT_INSTALLMENTS} arasında taksit seçin.`,
    };
  }

  if (downPayment > 0 && !input.downPaymentDueDate) {
    return {
      items: [],
      remaining,
      installmentAmount: 0,
      error: "Peşinat vadesini seçin.",
    };
  }

  if (remaining > 0 && !input.firstInstallmentDate) {
    return {
      items: [],
      remaining,
      installmentAmount: 0,
      error: "İlk taksit tarihini seçin.",
    };
  }

  const amounts = splitAmount(remaining, remaining > 0 ? installmentCount : 0);
  const items: PaymentScheduleItem[] = [];

  if (downPayment > 0) {
    items.push({
      key: "down-payment",
      kind: "down_payment",
      title: "Peşinat",
      amount: downPayment,
      dueDate: input.downPaymentDueDate,
    });
  }

  amounts.forEach((amount, index) => {
    items.push({
      key: `installment-${index + 1}`,
      kind: "installment",
      title: `${index + 1}. Taksit`,
      amount,
      dueDate: addMonthsToDateKey(input.firstInstallmentDate, index),
    });
  });

  return {
    items,
    remaining,
    installmentAmount: amounts[0] ?? 0,
    error: null,
  };
};

export type OpenInstallmentForPayment = {
  id: number;
  remaining: number;
  dueDate?: string | null;
  sequence?: number;
};

export type PaymentAllocation = {
  installment_id: number;
  amount: number;
};

export const buildPaymentAllocations = (
  installments: OpenInstallmentForPayment[],
  amount: number,
  selectedInstallmentId?: number | null,
): { allocations: PaymentAllocation[]; error: string | null } => {
  const total = toKurus(amount);
  if (total <= 0) {
    return { allocations: [], error: "Ödeme tutarı 0'dan büyük olmalıdır." };
  }

  const sorted = [...installments].sort((left, right) => {
    const dueLeft = left.dueDate || "";
    const dueRight = right.dueDate || "";
    if (dueLeft !== dueRight) {
      return dueLeft.localeCompare(dueRight);
    }
    return (left.sequence || 0) - (right.sequence || 0);
  });

  const pool = selectedInstallmentId
    ? sorted.filter((item) => item.id === selectedInstallmentId)
    : sorted;
  const open = pool.filter((item) => toKurus(item.remaining) > 0);
  const openTotal = open.reduce((sum, item) => sum + toKurus(item.remaining), 0);

  if (selectedInstallmentId && open.length === 0) {
    return { allocations: [], error: "Seçilen taksit açık değil." };
  }
  if (total > openTotal) {
    return {
      allocations: [],
      error: selectedInstallmentId
        ? "Seçilen taksit kalanından fazla ödeme yapılamaz."
        : "Açık taksit, ödeme tutarını karşılamıyor.",
    };
  }

  let leftover = total;
  const allocations: PaymentAllocation[] = [];
  for (const installment of open) {
    if (leftover <= 0) {
      break;
    }
    const take = Math.min(toKurus(installment.remaining), leftover);
    allocations.push({ installment_id: installment.id, amount: fromKurus(take) });
    leftover -= take;
  }

  const allocated = allocations.reduce((sum, item) => sum + toKurus(item.amount), 0);
  if (allocated !== total) {
    return { allocations: [], error: "Dağıtım toplamı ödeme tutarına eşit olmalıdır." };
  }

  return { allocations, error: null };
};
