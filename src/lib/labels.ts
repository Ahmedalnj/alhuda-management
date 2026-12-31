import type { Account, Transfer } from "./types";

export const statusLabels: Record<string, string> = {
  Pending: "مبدئي", Confirmed: "مؤكد", Completed: "مكتمل", Cancelled: "ملغي", Expired: "انتهت المهلة",
  Available: "متاح", Rented: "مؤجر", Maintenance: "صيانة", Damaged: "تالف", Retired: "مستبعد",
};
export const transferLabels: Record<Transfer["transfer_type"], string> = {
  "Cash to Bank": "إيداع كاش في المصرف",
  "Bank to Cash": "سحب من المصرف للكاش",
  "Owner Withdrawal (Cash)": "سحب من المالك · كاش",
  "Capital Injection (Cash)": "إضافة رأس مال · كاش",
  "Owner Withdrawal (Bank)": "سحب من المالك · مصرف",
  "Capital Injection (Bank)": "إضافة رأس مال · مصرف",
};
export const accountTypeLabels: Record<Account["account_type"], string> = {
  asset: "أصول", liability: "التزامات", equity: "حقوق ملكية", revenue: "إيرادات", expense: "مصروفات",
};
const paymentLabels: Record<string, string> = { Cash: "نقداً", Card: "بطاقة", Bank: "مصرف" };

/** Arabic text for a stored value. Built-in categories are stored as "English / عربي". */
export function displayLabel(value: string): string {
  const known = statusLabels[value] || transferLabels[value as Transfer["transfer_type"]] || paymentLabels[value];
  if (known) return known;
  const builtIn = /^[A-Za-z ]+ \/ (.+)$/.exec(value);
  return builtIn ? builtIn[1] : value;
}
