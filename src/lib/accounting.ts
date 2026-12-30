import type { Account, AdCampaign, Asset, Booking, BookingCostPayment, BookingPayment, EmployeeAdvance, Expense, PayrollPayment, PayrollRun, Transfer } from "@/lib/types";
import { assetCost, bookingCollected, bookingCost, number } from "@/lib/calculations";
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

export async function postSourceJournal(
  supabase: Supabase,
  workspaceId: string,
  accounts: Account[],
  sourceType: string,
  sourceId: string,
  entryDate: string,
  description: string,
  lines: Array<Line | null>,
) {
  const cleanLines = lines.filter((line): line is Line => Boolean(line));
  const totalDebit = cleanLines.reduce((sum, line) => sum + line.debit, 0);
  const totalCredit = cleanLines.reduce((sum, line) => sum + line.credit, 0);
  if (cleanLines.length < 2 || Math.abs(totalDebit - totalCredit) > 0.01) throw new Error("القيد المحاسبي غير متوازن؛ لم يتم ترحيله.");

  const { data: existing, error: lookupError } = await supabase.from("journal_entries").select("id,status")
    .eq("workspace_id", workspaceId).eq("source_type", sourceType).eq("source_id", sourceId)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (lookupError) throw lookupError;
  if (existing?.status === "posted") {
    const { data: currentLines, error: linesLookupError } = await supabase.from("journal_lines").select("account_id,debit,credit,description")
      .eq("journal_entry_id", existing.id);
    if (linesLookupError) throw linesLookupError;
    const expected = cleanLines.map((line) => ({ account_id: line.account_id, debit: line.debit, credit: line.credit, description: line.description || null }))
      .sort((a, b) => a.account_id.localeCompare(b.account_id) || a.debit - b.debit || a.credit - b.credit);
    const current = (currentLines || []).map((line) => ({ account_id: line.account_id, debit: number(line.debit), credit: number(line.credit), description: line.description || null }))
      .sort((a, b) => a.account_id.localeCompare(b.account_id) || a.debit - b.debit || a.credit - b.credit);
    const { data: currentHeader } = await supabase.from("journal_entries").select("entry_date,description").eq("id", existing.id).single();
    if (currentHeader?.entry_date === entryDate && currentHeader.description === description && JSON.stringify(expected) === JSON.stringify(current)) return existing.id as string;
    const { error } = await supabase.rpc("reverse_journal_entry", {
      target_entry: existing.id, reversal_date: today(), reversal_description: `عكس قيد: ${description}`,
    });
    if (error) throw error;
  } else if (existing?.status === "draft") {
    const { error } = await supabase.from("journal_entries").delete().eq("id", existing.id).eq("workspace_id", workspaceId);
    if (error) throw error;
  }

  const { data: header, error: headerError } = await supabase.from("journal_entries").insert({
    workspace_id: workspaceId, entry_date: entryDate, description, source_type: sourceType, source_id: sourceId, status: "draft",
  } as never).select("id").single();
  if (headerError || !header) throw headerError || new Error("تعذر إنشاء القيد.");
  const { error: linesError } = await supabase.from("journal_lines").insert(cleanLines.map((line) => ({
    workspace_id: workspaceId, journal_entry_id: header.id, ...line,
  })) as never);
  if (linesError) {
    await supabase.from("journal_entries").delete().eq("id", header.id).eq("workspace_id", workspaceId);
    throw linesError;
  }
  const { error: postError } = await supabase.rpc("post_journal_entry", { target_entry: header.id });
  if (postError) {
    await supabase.from("journal_entries").delete().eq("id", header.id).eq("workspace_id", workspaceId);
    throw postError;
  }
  return header.id as string;
}

export async function reverseSourceJournal(supabase: Supabase, workspaceId: string, sourceType: string, sourceId: string, description: string) {
  const { data: existing, error } = await supabase.from("journal_entries").select("id,status")
    .eq("workspace_id", workspaceId).eq("source_type", sourceType).eq("source_id", sourceId)
    .eq("status", "posted").maybeSingle();
  if (error) throw error;
  if (!existing) return;
  const { error: reverseError } = await supabase.rpc("reverse_journal_entry", {
    target_entry: existing.id, reversal_date: today(), reversal_description: `عكس قيد: ${description}`,
  });
  if (reverseError) throw reverseError;
}

function paymentChannels(accounts: Account[], cash: number, card: number, bank: number, side: "debit" | "credit", label: string) {
  const make = side === "debit" ? debit : credit;
  return [make(accounts, "1000", number(cash), `${label} · نقداً`), make(accounts, "1020", number(card), `${label} · بطاقة`), make(accounts, "1010", number(bank), `${label} · تحويل مصرفي`)];
}

export async function postExpenseJournal(supabase: Supabase, workspaceId: string, accounts: Account[], expense: Expense) {
  let cash = number(expense.cash_paid), card = number(expense.card_paid), bank = number(expense.bank_paid);
  if (cash + card + bank === 0 && number(expense.amount) > 0) {
    if (expense.payment_method === "Cash") cash = number(expense.amount); else bank = number(expense.amount);
  }
  const paid = cash + card + bank;
  const type = expense.expense_type.toLowerCase();
  const expenseAccount = type.includes("advert") || type.includes("market") || expense.ad_campaign_id ? "5100" : type.includes("transport") || type.includes("printing") || type.includes("labor") ? "5000" : "5300";
  await postSourceJournal(supabase, workspaceId, accounts, "expense", expense.id, expense.expense_date, `مصروف: ${expense.description}`, [
    debit(accounts, expenseAccount, number(expense.amount), expense.description),
    ...paymentChannels(accounts, cash, card, bank, "credit", expense.description),
    credit(accounts, "2000", Math.max(0, number(expense.amount) - paid), "مبلغ مستحق للمورد"),
  ]);
}

export async function postAssetJournal(supabase: Supabase, workspaceId: string, accounts: Account[], asset: Asset) {
  const total = assetCost(asset);
  let cash = number(asset.cash_paid), card = number(asset.card_paid), bank = number(asset.bank_paid);
  if (cash + card + bank === 0 && total > 0) { if (asset.payment_method === "Cash") cash = total; else bank = total; }
  await postSourceJournal(supabase, workspaceId, accounts, "asset", asset.id, asset.purchase_date, `شراء أصل: ${asset.name}`, [
    debit(accounts, "1200", total, asset.name), ...paymentChannels(accounts, cash, card, bank, "credit", asset.name),
    credit(accounts, "2000", Math.max(0, total - cash - card - bank), "مبلغ مستحق للمورد"),
  ]);
}

export async function postTransferJournal(supabase: Supabase, workspaceId: string, accounts: Account[], transfer: Transfer) {
  const amount = number(transfer.amount);
  const map: Record<Transfer["transfer_type"], [string, string]> = {
    "Cash to Bank": ["1010", "1000"], "Bank to Cash": ["1000", "1010"],
    "Owner Withdrawal (Cash)": ["3100", "1000"], "Capital Injection (Cash)": ["1000", "3000"],
    "Owner Withdrawal (Bank)": ["3100", "1010"], "Capital Injection (Bank)": ["1010", "3000"],
  };
  const [debitCode, creditCode] = map[transfer.transfer_type];
  await postSourceJournal(supabase, workspaceId, accounts, "transfer", transfer.id, transfer.transfer_date, transfer.transfer_type, [debit(accounts, debitCode, amount), credit(accounts, creditCode, amount)]);
}

export async function postBookingPaymentJournal(supabase: Supabase, workspaceId: string, accounts: Account[], booking: Booking, payment: BookingPayment) {
  const amount = number(payment.cash_amount) + number(payment.card_amount) + number(payment.bank_amount);
  const methodLines = paymentChannels(accounts, payment.cash_amount, payment.card_amount, payment.bank_amount, payment.direction === "received" ? "debit" : "credit", booking.client_name);
  const lines = payment.direction === "received"
    ? [...methodLines, credit(accounts, "2100", amount, booking.client_name)]
    : [debit(accounts, booking.status === "Completed" ? "4000" : "2100", amount, `استرداد · ${booking.client_name}`), ...paymentChannels(accounts, payment.cash_amount, payment.card_amount, payment.bank_amount, "credit", booking.client_name)];
  await postSourceJournal(supabase, workspaceId, accounts, "booking_payment", payment.id, payment.payment_date, `${payment.direction === "refund" ? "استرداد دفعة" : "تحصيل دفعة"} · ${booking.client_name}`, lines);
}

export async function postBookingRevenueJournal(supabase: Supabase, workspaceId: string, accounts: Account[], booking: Booking, payments: BookingPayment[]) {
  if (booking.status !== "Completed") return;
  const netReceived = payments.filter((item) => item.direction === "received").reduce((sum, item) => sum + number(item.cash_amount) + number(item.card_amount) + number(item.bank_amount), 0)
    - payments.filter((item) => item.direction === "refund").reduce((sum, item) => sum + number(item.cash_amount) + number(item.card_amount) + number(item.bank_amount), 0);
  const value = number(booking.booking_value);
  if (value <= 0) return;
  const advancesToClear = Math.min(value, Math.max(0, netReceived));
  await postSourceJournal(supabase, workspaceId, accounts, "booking_revenue", booking.id, booking.event_date, `إثبات إيراد الحجز · ${booking.client_name}`, [
    debit(accounts, "2100", advancesToClear, "تسوية الدفعات المقدمة"),
    debit(accounts, "1100", Math.max(0, value - advancesToClear), booking.client_name),
    credit(accounts, "4000", value, booking.client_name),
  ]);
}

export async function postBookingCostJournal(supabase: Supabase, workspaceId: string, accounts: Account[], booking: Booking) {
  const cost = bookingCost(booking);
  if (!cost) return;
  await postSourceJournal(supabase, workspaceId, accounts, "booking_cost", booking.id, booking.event_date, `تكاليف تنفيذ الحجز · ${booking.client_name}`, [
    debit(accounts, "5000", cost, booking.client_name), credit(accounts, "2000", cost, "تكاليف مستحقة للمورد"),
  ]);
}

export async function postBookingCostPaymentJournal(supabase: Supabase, workspaceId: string, accounts: Account[], booking: Booking, payment: BookingCostPayment) {
  await postSourceJournal(supabase, workspaceId, accounts, "booking_cost_payment", payment.id, payment.payment_date, `سداد ${payment.cost_type} · ${booking.client_name}`, [
    debit(accounts, "2000", number(payment.amount), booking.client_name),
    ...paymentChannels(accounts, payment.cash_amount, payment.card_amount, payment.bank_amount, "credit", booking.client_name),
  ]);
}

export async function postEmployeeAdvanceJournal(supabase: Supabase, workspaceId: string, accounts: Account[], employeeName: string, advance: EmployeeAdvance) {
  await postSourceJournal(supabase, workspaceId, accounts, "employee_advance", advance.id, advance.advance_date, `سلفة موظف · ${employeeName}`, [
    debit(accounts, "1300", number(advance.amount), employeeName), ...paymentChannels(accounts, advance.cash_amount, advance.card_amount, advance.bank_amount, "credit", employeeName),
  ]);
}

export async function postPayrollJournal(supabase: Supabase, workspaceId: string, accounts: Account[], employeeName: string, payroll: PayrollRun) {
  const gross = number(payroll.gross_salary) + number(payroll.bonus);
  const advance = number(payroll.advance_deduction), other = number(payroll.other_deductions);
  const net = gross - advance - other;
  if (net < 0) throw new Error("الاستقطاعات تتجاوز الراتب الإجمالي.");
  await postSourceJournal(supabase, workspaceId, accounts, "payroll_run", payroll.id, payroll.period_month, `استحقاق راتب ${payroll.period_month.slice(0, 7)} · ${employeeName}`, [
    debit(accounts, "5200", gross, employeeName), credit(accounts, "2200", net, "صافي الراتب المستحق"),
    credit(accounts, "1300", advance, "خصم سلفة موظف"), credit(accounts, "2300", other, "استقطاعات أخرى مستحقة"),
  ]);
}

export async function postPayrollPaymentJournal(supabase: Supabase, workspaceId: string, accounts: Account[], employeeName: string, payment: PayrollPayment) {
  const amount = number(payment.cash_amount) + number(payment.card_amount) + number(payment.bank_amount);
  await postSourceJournal(supabase, workspaceId, accounts, "payroll_payment", payment.id, payment.payment_date, `صرف راتب · ${employeeName}`, [
    debit(accounts, "2200", amount, employeeName), ...paymentChannels(accounts, payment.cash_amount, payment.card_amount, payment.bank_amount, "credit", employeeName),
  ]);
}

export function campaignSpend(campaign: AdCampaign, expenses: Expense[]) {
  return expenses.filter((expense) => expense.ad_campaign_id === campaign.id).reduce((sum, expense) => sum + number(expense.amount), 0);
}
