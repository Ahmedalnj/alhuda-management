export type PaymentMethod = "Cash" | "Card" | "Bank";
export type BookingStatus = "Pending" | "Confirmed" | "Completed" | "Cancelled";
export type TransferType =
  | "Cash to Bank"
  | "Bank to Cash"
  | "Owner Withdrawal (Cash)"
  | "Capital Injection (Cash)"
  | "Owner Withdrawal (Bank)"
  | "Capital Injection (Bank)";

export type Booking = {
  id: string;
  workspace_id: string;
  client_name: string;
  phone: string | null;
  venue?: string | null;
  ad_campaign_id?: string | null;
  hold_expires_at?: string | null;
  event_date: string;
  booking_items: string | null;
  booking_value: number;
  paid_amount?: number;
  deposit_amount: number;
  deposit_date: string | null;
  transport_cost: number;
  printing_cost: number;
  additional_cost: number;
  cost_payment_method: PaymentMethod | null;
  status: BookingStatus;
  deposit_payment_method: PaymentMethod | null;
  balance_payment_method: PaymentMethod | null;
  notes: string | null;
  created_at: string;
};

export type Expense = {
  id: string;
  expense_date: string;
  expense_type: string;
  description: string;
  amount: number;
  payment_method: PaymentMethod;
  cash_paid?: number;
  card_paid?: number;
  bank_paid?: number;
  ad_campaign_id?: string | null;
  linked_booking_id: string | null;
  notes: string | null;
  created_at: string;
};

export type Asset = {
  id: string;
  name: string;
  category: string;
  quantity: number;
  unit_cost: number;
  purchase_date: string;
  payment_method: PaymentMethod;
  cash_paid?: number;
  card_paid?: number;
  bank_paid?: number;
  status: "Available" | "Rented" | "Maintenance" | "Damaged" | "Retired";
  rental_count: number;
  total_revenue: number;
  notes: string | null;
  created_at: string;
};

export type Transfer = {
  id: string;
  transfer_date: string;
  transfer_type: TransferType;
  amount: number;
  notes: string | null;
  created_at: string;
};

export type Settings = { workspace_id: string; opening_cash: number; opening_bank: number };
export type CustomCategory = { id: string; workspace_id: string; group_key: "expense_type" | "asset_category" | "ad_platform"; name: string; created_at: string };

export type BookingPayment = {
  id: string; workspace_id: string; booking_id: string; payment_date: string;
  direction: "received" | "refund"; cash_amount: number; card_amount: number; bank_amount: number; notes: string | null;
};
export type BookingCostPayment = {
  id: string; workspace_id: string; booking_id: string; cost_type: "transport" | "printing" | "additional";
  payment_date: string; amount: number; cash_amount: number; card_amount: number; bank_amount: number; notes: string | null;
};
export type AdCampaign = {
  id: string; workspace_id: string; name: string; platform: string;
  status: "draft" | "active" | "paused" | "completed" | "archived";
  budget: number; starts_on: string; ends_on: string | null; notes: string | null;
};
export type Employee = {
  id: string; workspace_id: string; full_name: string; phone: string | null; job_title: string | null;
  hire_date: string; monthly_salary: number; status: "active" | "inactive"; notes: string | null;
};
export type EmployeeAdvance = {
  id: string; workspace_id: string; employee_id: string; advance_date: string; amount: number;
  cash_amount: number; card_amount: number; bank_amount: number; notes: string | null;
};
export type PayrollRun = {
  id: string; workspace_id: string; employee_id: string; period_month: string; gross_salary: number;
  advance_deduction: number; other_deductions: number; bonus: number; notes: string | null;
};
export type PayrollPayment = {
  id: string; workspace_id: string; payroll_run_id: string; payment_date: string;
  cash_amount: number; card_amount: number; bank_amount: number; notes: string | null;
};
export type Account = { id: string; workspace_id: string; code: string; name_ar: string; account_type: "asset" | "liability" | "equity" | "revenue" | "expense"; is_system: boolean; is_active: boolean };
export type JournalEntry = {
  id: string; workspace_id: string; entry_number: number; entry_date: string; description: string;
  source_type: string; source_id: string | null; status: "draft" | "posted" | "reversed"; created_at: string;
};
export type JournalLine = { id: string; workspace_id: string; journal_entry_id: string; account_id: string; description: string | null; debit: number; credit: number };

export const expenseTypes = [
  "Transportation / النقل", "Printing / الطباعة", "Marketing / التسويق", "Advertising / الإعلانات",
  "Labor / العمالة", "Maintenance / الصيانة", "Packaging / التغليف", "Operational / تشغيلية", "Other / أخرى",
];
export const assetCategories = [
  "Decorations / ديكورات", "Furniture / أثاث", "Lighting / إضاءة", "Fabrics / أقمشة",
  "Structures / هياكل", "Electronics / إلكترونيات", "Tableware / أدوات مائدة", "Floral / زهور صناعية", "Other / أخرى",
];
export const transferTypes: TransferType[] = [
  "Cash to Bank", "Bank to Cash", "Owner Withdrawal (Cash)", "Capital Injection (Cash)",
  "Owner Withdrawal (Bank)", "Capital Injection (Bank)",
];

