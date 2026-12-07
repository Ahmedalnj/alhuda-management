export type PaymentMethod = "Cash" | "Bank";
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
  client_name: string;
  phone: string | null;
  event_date: string;
  booking_items: string | null;
  booking_value: number;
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
