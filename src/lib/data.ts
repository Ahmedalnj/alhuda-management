import type { Account, AdCampaign, Asset, Booking, BookingCostPayment, BookingPayment, CustomCategory, Employee, EmployeeAdvance, Expense, PayrollPayment, PayrollRun, Transfer } from "@/lib/types";
import { createClient } from "@/lib/supabase/client";

type Supabase = ReturnType<typeof createClient>;
export type AdvanceDeduction = { id: string; advance_id: string; payroll_run_id: string; amount: number };
export type Tables = {
  bookings: Booking[]; expenses: Expense[]; assets: Asset[]; transfers: Transfer[]; campaigns: AdCampaign[];
  bookingPayments: BookingPayment[]; bookingCostPayments: BookingCostPayment[]; customCategories: CustomCategory[];
  employees: Employee[]; employeeAdvances: EmployeeAdvance[]; payrollRuns: PayrollRun[]; payrollPayments: PayrollPayment[];
  advanceDeductions: AdvanceDeduction[]; accounts: Account[];
};
export type TableKey = keyof Tables;

const sources: Record<TableKey, { table: string; order: string; ascending: boolean; columns?: string }> = {
  bookings: { table: "bookings", order: "event_date", ascending: false },
  expenses: { table: "expenses", order: "expense_date", ascending: false },
  assets: { table: "assets", order: "purchase_date", ascending: false },
  transfers: { table: "transfers", order: "transfer_date", ascending: false },
  campaigns: { table: "ad_campaigns", order: "starts_on", ascending: false },
  bookingPayments: { table: "booking_payments", order: "payment_date", ascending: false },
  bookingCostPayments: { table: "booking_cost_payments", order: "payment_date", ascending: false },
  customCategories: { table: "custom_categories", order: "name", ascending: true },
  employees: { table: "employees", order: "full_name", ascending: true },
  employeeAdvances: { table: "employee_advances", order: "advance_date", ascending: false },
  payrollRuns: { table: "payroll_runs", order: "period_month", ascending: false },
  payrollPayments: { table: "payroll_payments", order: "payment_date", ascending: false },
  advanceDeductions: { table: "advance_deductions", order: "created_at", ascending: true, columns: "id,advance_id,payroll_run_id,amount" },
  accounts: { table: "accounts", order: "code", ascending: true },
};
const PAGE = 1000;

/**
 * Loads every row of a table for one workspace. Supabase caps each response (1000 rows by default)
 * without reporting an error, so keep reading until the exact count is reached.
 */
export async function fetchTable<K extends TableKey>(supabase: Supabase, key: K, workspaceId: string): Promise<Tables[K]> {
  const { table, order, ascending, columns = "*" } = sources[key];
  const read = (from: number, size: number, withCount: boolean) => supabase.from(table)
    .select(columns, withCount ? { count: "exact" } : undefined)
    .eq("workspace_id", workspaceId).order(order, { ascending }).order("id").range(from, from + size - 1);

  const first = await read(0, PAGE, true);
  if (first.error) throw new Error(first.error.message);
  const firstRows = (first.data || []) as unknown as { id: string }[];
  const total = first.count ?? firstRows.length;
  const size = firstRows.length;
  const rows = new Map(firstRows.map((row) => [row.id, row]));
  if (size > 0 && size < total) {
    const starts = Array.from({ length: Math.ceil(total / size) - 1 }, (_, index) => (index + 1) * size);
    for (const page of await Promise.all(starts.map((from) => read(from, size, false)))) {
      if (page.error) throw new Error(page.error.message);
      for (const row of (page.data || []) as unknown as { id: string }[]) rows.set(row.id, row);
    }
  }
  return [...rows.values()] as unknown as Tables[K];
}

export async function fetchTables<K extends TableKey>(supabase: Supabase, keys: readonly K[], workspaceId: string): Promise<Pick<Tables, K>> {
  const results = await Promise.all(keys.map((key) => fetchTable(supabase, key, workspaceId)));
  return Object.fromEntries(keys.map((key, index) => [key, results[index]])) as unknown as Pick<Tables, K>;
}
