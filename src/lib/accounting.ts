import type { Account, Asset, Booking, BookingCostPayment, BookingPayment, EmployeeAdvance, Expense, PayrollPayment, PayrollRun, Transfer } from "@/lib/types";
import { assetCost, bookingCost, number } from "@/lib/calculations";
import { createClient } from "@/lib/supabase/client";

type Supabase = ReturnType<typeof createClient>;
type Line = { account_id: string; description?: string; debit: number; credit: number };
const today = () => new Date().toISOString().slice(0, 10);

function account(accounts: Account[], code: string): string {
  const found = accounts.find((item) => item.code === code);
  if (!found) throw new Error(`لم يتم العثور على الحساب ${code}. أعد تشغيل ترحيل المحاسبة.`);
  return found.id;
}
function debit(accounts: Account[], code: string, amount: number, description?: string): Line | null {
  return amount > 0 ? { account_id: account(accounts, code), description, debit: Number(amount.toFixed(2)), credit: 0 } : null;
}
function credit(accounts: Account[], code: string, amount: number, description?: string): Line | null {
  return amount > 0 ? { account_id: account(accounts, code), description, debit: 0, credit: Number(amount.toFixed(2)) } : null;
}

export type SourceEntry = { source_type: string; source_id: string; entry_date: string; description: string; lines: Line[] };
export type PostingFailure = { source_type: string; source_id: string; description: string; message: string };
export type PostingResult = { posted: number; unchanged: number; errors: PostingFailure[] };
const POST_BATCH = 200;

function sourceEntry(source_type: string, source_id: string, entry_date: string, description: string, lines: Array<Line | null>): SourceEntry {
  return { source_type, source_id, entry_date, description, lines: lines.filter((line): line is Line => Boolean(line)) };
}

function rpcError(error: { code?: string; message: string }) {
  return new Error(error.code === "PGRST202" ? "قاعدة البيانات تحتاج إلى تحديث: شغّل ملف 005_performance_and_accounting_fixes.sql في Supabase." : error.message);
}

/** Posts entries in batches. Unchanged entries are skipped; a failing entry does not stop the others. */
export async function postEntries(supabase: Supabase, workspaceId: string, entries: Array<SourceEntry | null>): Promise<PostingResult> {
  const result: PostingResult = { posted: 0, unchanged: 0, errors: [] };
  const balanced: SourceEntry[] = [];
  for (const entry of entries) {
    if (!entry) continue;
    const difference = entry.lines.reduce((sum, line) => sum + line.debit - line.credit, 0);
    if (entry.lines.length < 2 || Math.abs(difference) > 0.01) {
      result.errors.push({ source_type: entry.source_type, source_id: entry.source_id, description: entry.description, message: "القيد المحاسبي غير متوازن؛ لم يتم ترحيله." });
    } else balanced.push(entry);
  }
  for (let start = 0; start < balanced.length; start += POST_BATCH) {
    const { data, error } = await supabase.rpc("post_source_journals", {
      target_workspace: workspaceId, entries: balanced.slice(start, start + POST_BATCH), reversal_date: today(),
    });
    if (error) throw rpcError(error);
    const batch = data as PostingResult;
    result.posted += batch.posted; result.unchanged += batch.unchanged; result.errors.push(...batch.errors);
  }
  return result;
}

/** Same as postEntries, but throws when any entry could not be posted. */
export async function postEntriesOrThrow(supabase: Supabase, workspaceId: string, entries: Array<SourceEntry | null>) {
  const { errors } = await postEntries(supabase, workspaceId, entries);
  if (errors.length) throw new Error(errors[0].message);
}

export async function reverseSources(supabase: Supabase, workspaceId: string, sources: { source_type: string; source_id: string; description: string }[]) {
  if (!sources.length) return;
  const { error } = await supabase.rpc("reverse_source_journals", { target_workspace: workspaceId, sources, reversal_date: today() });
  if (error) throw rpcError(error);
}

export async function fetchAccountBalances(supabase: Supabase, workspaceId: string) {
  const { data, error } = await supabase.rpc("get_account_balances", { target_workspace: workspaceId });
  if (error) throw rpcError(error);
  return (data || []) as { account_id: string; debit: number; credit: number }[];
}

function paymentChannels(accounts: Account[], cash: number, card: number, bank: number, side: "debit" | "credit", label: string) {
  const make = side === "debit" ? debit : credit;
  return [make(accounts, "1000", number(cash), `${label} · نقداً`), make(accounts, "1020", number(card), `${label} · بطاقة`), make(accounts, "1010", number(bank), `${label} · تحويل مصرفي`)];
}

export function expenseEntry(accounts: Account[], expense: Expense): SourceEntry {
  let cash = number(expense.cash_paid), card = number(expense.card_paid), bank = number(expense.bank_paid);
  if (cash + card + bank === 0 && number(expense.amount) > 0) {
    if (expense.payment_method === "Cash") cash = number(expense.amount); else bank = number(expense.amount);
  }
  const paid = cash + card + bank;
  const type = expense.expense_type.toLowerCase();
  const expenseAccount = type.includes("advert") || type.includes("market") || expense.ad_campaign_id ? "5100" : type.includes("transport") || type.includes("printing") || type.includes("labor") ? "5000" : "5300";
  return sourceEntry("expense", expense.id, expense.expense_date, `مصروف: ${expense.description}`, [
    debit(accounts, expenseAccount, number(expense.amount), expense.description),
    ...paymentChannels(accounts, cash, card, bank, "credit", expense.description),
    credit(accounts, "2000", Math.max(0, number(expense.amount) - paid), "مبلغ مستحق للمورد"),
  ]);
}

export function assetEntry(accounts: Account[], asset: Asset): SourceEntry {
  const total = assetCost(asset);
  let cash = number(asset.cash_paid), card = number(asset.card_paid), bank = number(asset.bank_paid);
  if (cash + card + bank === 0 && total > 0) { if (asset.payment_method === "Cash") cash = total; else bank = total; }
  return sourceEntry("asset", asset.id, asset.purchase_date, `شراء أصل: ${asset.name}`, [
    debit(accounts, "1200", total, asset.name), ...paymentChannels(accounts, cash, card, bank, "credit", asset.name),
    credit(accounts, "2000", Math.max(0, total - cash - card - bank), "مبلغ مستحق للمورد"),
  ]);
}

export function transferEntry(accounts: Account[], transfer: Transfer): SourceEntry {
  const amount = number(transfer.amount);
  const map: Record<Transfer["transfer_type"], [string, string]> = {
    "Cash to Bank": ["1010", "1000"], "Bank to Cash": ["1000", "1010"],
    "Owner Withdrawal (Cash)": ["3100", "1000"], "Capital Injection (Cash)": ["1000", "3000"],
    "Owner Withdrawal (Bank)": ["3100", "1010"], "Capital Injection (Bank)": ["1010", "3000"],
  };
  const [debitCode, creditCode] = map[transfer.transfer_type];
  return sourceEntry("transfer", transfer.id, transfer.transfer_date, transfer.transfer_type, [debit(accounts, debitCode, amount), credit(accounts, creditCode, amount)]);
}

export function bookingPaymentEntry(accounts: Account[], booking: Booking, payment: BookingPayment): SourceEntry {
  const amount = number(payment.cash_amount) + number(payment.card_amount) + number(payment.bank_amount);
  const methodLines = paymentChannels(accounts, payment.cash_amount, payment.card_amount, payment.bank_amount, payment.direction === "received" ? "debit" : "credit", booking.client_name);
  const lines = payment.direction === "received"
    ? [...methodLines, credit(accounts, "2100", amount, booking.client_name)]
    : [debit(accounts, booking.status === "Completed" ? "4000" : "2100", amount, `استرداد · ${booking.client_name}`), ...paymentChannels(accounts, payment.cash_amount, payment.card_amount, payment.bank_amount, "credit", booking.client_name)];
  return sourceEntry("booking_payment", payment.id, payment.payment_date, `${payment.direction === "refund" ? "استرداد دفعة" : "تحصيل دفعة"} · ${booking.client_name}`, lines);
}

export function bookingRevenueEntry(accounts: Account[], booking: Booking, payments: BookingPayment[]): SourceEntry | null {
  if (booking.status !== "Completed") return null;
  const netReceived = payments.filter((item) => item.direction === "received").reduce((sum, item) => sum + number(item.cash_amount) + number(item.card_amount) + number(item.bank_amount), 0)
    - payments.filter((item) => item.direction === "refund").reduce((sum, item) => sum + number(item.cash_amount) + number(item.card_amount) + number(item.bank_amount), 0);
  const value = number(booking.booking_value);
  if (value <= 0) return null;
  const advancesToClear = Math.min(value, Math.max(0, netReceived));
  return sourceEntry("booking_revenue", booking.id, booking.event_date, `إثبات إيراد الحجز · ${booking.client_name}`, [
    debit(accounts, "2100", advancesToClear, "تسوية الدفعات المقدمة"),
    debit(accounts, "1100", Math.max(0, value - advancesToClear), booking.client_name),
    credit(accounts, "4000", value, booking.client_name),
  ]);
}

export function bookingCostEntry(accounts: Account[], booking: Booking): SourceEntry | null {
  const cost = bookingCost(booking);
  if (!cost) return null;
  return sourceEntry("booking_cost", booking.id, booking.event_date, `تكاليف تنفيذ الحجز · ${booking.client_name}`, [
    debit(accounts, "5000", cost, booking.client_name), credit(accounts, "2000", cost, "تكاليف مستحقة للمورد"),
  ]);
}

export function bookingCostPaymentEntry(accounts: Account[], booking: Booking, payment: BookingCostPayment): SourceEntry {
  return sourceEntry("booking_cost_payment", payment.id, payment.payment_date, `سداد ${payment.cost_type} · ${booking.client_name}`, [
    debit(accounts, "2000", number(payment.amount), booking.client_name),
    ...paymentChannels(accounts, payment.cash_amount, payment.card_amount, payment.bank_amount, "credit", booking.client_name),
  ]);
}

export function employeeAdvanceEntry(accounts: Account[], employeeName: string, advance: EmployeeAdvance): SourceEntry {
  return sourceEntry("employee_advance", advance.id, advance.advance_date, `سلفة موظف · ${employeeName}`, [
    debit(accounts, "1300", number(advance.amount), employeeName), ...paymentChannels(accounts, advance.cash_amount, advance.card_amount, advance.bank_amount, "credit", employeeName),
  ]);
}

export function payrollEntry(accounts: Account[], employeeName: string, payroll: PayrollRun): SourceEntry {
  const gross = number(payroll.gross_salary) + number(payroll.bonus);
  const advance = number(payroll.advance_deduction), other = number(payroll.other_deductions);
  const net = gross - advance - other;
  if (net < 0) throw new Error("الاستقطاعات تتجاوز الراتب الإجمالي.");
  return sourceEntry("payroll_run", payroll.id, payroll.period_month, `استحقاق راتب ${payroll.period_month.slice(0, 7)} · ${employeeName}`, [
    debit(accounts, "5200", gross, employeeName), credit(accounts, "2200", net, "صافي الراتب المستحق"),
    credit(accounts, "1300", advance, "خصم سلفة موظف"), credit(accounts, "2300", other, "استقطاعات أخرى مستحقة"),
  ]);
}

export function payrollPaymentEntry(accounts: Account[], employeeName: string, payment: PayrollPayment): SourceEntry {
  const amount = number(payment.cash_amount) + number(payment.card_amount) + number(payment.bank_amount);
  return sourceEntry("payroll_payment", payment.id, payment.payment_date, `صرف راتب · ${employeeName}`, [
    debit(accounts, "2200", amount, employeeName), ...paymentChannels(accounts, payment.cash_amount, payment.card_amount, payment.bank_amount, "credit", employeeName),
  ]);
}

export function spendByCampaign(expenses: Expense[]) {
  const totals = new Map<string, number>();
  for (const expense of expenses) if (expense.ad_campaign_id) totals.set(expense.ad_campaign_id, (totals.get(expense.ad_campaign_id) || 0) + number(expense.amount));
  return totals;
}
