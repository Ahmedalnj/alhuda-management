import type { Asset, Booking, Expense, Settings, Transfer } from "./types";

export const number = (value: unknown) => (typeof value === "number" ? value : Number(value) || 0);
export const bookingCollected = (booking: Booking) => {
  if (booking.status === "Cancelled") return 0;
  if (typeof booking.paid_amount === "number") return Math.max(0, booking.paid_amount);
  if (booking.status === "Completed") return number(booking.booking_value);
  return number(booking.deposit_amount);
};
export const bookingRemaining = (booking: Booking) => Math.max(0, number(booking.booking_value) - bookingCollected(booking));
export const bookingCost = (booking: Booking) => number(booking.transport_cost) + number(booking.printing_cost) + number(booking.additional_cost);
export const assetCost = (asset: Asset) => number(asset.quantity) * number(asset.unit_cost);

export function summarize(bookings: Booking[], expenses: Expense[], assets: Asset[], transfers: Transfer[], settings?: Settings | null) {
  const revenue = bookings.reduce((sum, item) => sum + bookingCollected(item), 0);
  const bookingCosts = bookings.reduce((sum, item) => sum + bookingCost(item), 0);
  const generalExpenses = expenses.reduce((sum, item) => sum + number(item.amount), 0);
  const totalExpenses = bookingCosts + generalExpenses;
  const assetSpend = assets.reduce((sum, item) => sum + assetCost(item), 0);
  const assetRevenue = assets.reduce((sum, item) => sum + number(item.total_revenue), 0);
  let cash = number(settings?.opening_cash);
  let bank = number(settings?.opening_bank);

  for (const booking of bookings) {
    if (booking.status === "Cancelled") continue;
    const deposit = Math.min(number(booking.deposit_amount), bookingCollected(booking));
    const balance = Math.max(0, bookingCollected(booking) - deposit);
    if (booking.deposit_payment_method === "Cash") cash += deposit;
    if (booking.deposit_payment_method === "Bank") bank += deposit;
    if (booking.balance_payment_method === "Cash") cash += balance;
    if (booking.balance_payment_method === "Bank") bank += balance;
    if (booking.cost_payment_method === "Cash") cash -= bookingCost(booking);
    if (booking.cost_payment_method === "Bank") bank -= bookingCost(booking);
  }
  for (const expense of expenses) {
    if (expense.payment_method === "Cash") cash -= number(expense.amount);
    else bank -= number(expense.amount);
  }
  for (const asset of assets) {
    if (asset.payment_method === "Cash") cash -= assetCost(asset);
    else bank -= assetCost(asset);
  }
  for (const transfer of transfers) {
    const amount = number(transfer.amount);
    switch (transfer.transfer_type) {
      case "Cash to Bank": cash -= amount; bank += amount; break;
      case "Bank to Cash": bank -= amount; cash += amount; break;
      case "Owner Withdrawal (Cash)": cash -= amount; break;
      case "Capital Injection (Cash)": cash += amount; break;
      case "Owner Withdrawal (Bank)": bank -= amount; break;
      case "Capital Injection (Bank)": bank += amount; break;
    }
  }

  return {
    revenue, totalExpenses, bookingCosts, generalExpenses, profit: revenue - totalExpenses,
    margin: revenue ? (revenue - totalExpenses) / revenue : 0, cash, bank, liquidity: cash + bank,
    bookingCount: bookings.length,
    confirmedCount: bookings.filter((item) => item.status === "Confirmed").length,
    completedCount: bookings.filter((item) => item.status === "Completed").length,
    cancelledCount: bookings.filter((item) => item.status === "Cancelled").length,
    remaining: bookings.reduce((sum, item) => sum + bookingRemaining(item), 0),
    assetCount: assets.length, assetSpend, assetRevenue,
    assetRoi: assetSpend ? assetRevenue / assetSpend : 0,
    expenseCount: expenses.length,
  };
}

export function monthlySeries(bookings: Booking[], expenses: Expense[], start = new Date(new Date().getFullYear(), new Date().getMonth() - 5, 1), count = 6) {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth() + index, 1);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const revenue = bookings.reduce((sum, booking) => booking.event_date?.slice(0, 7) === key ? sum + bookingCollected(booking) : sum, 0);
    const bookingSpend = bookings.reduce((sum, booking) => booking.event_date?.slice(0, 7) === key ? sum + bookingCost(booking) : sum, 0);
    const expenseSpend = expenses.reduce((sum, expense) => expense.expense_date?.slice(0, 7) === key ? sum + number(expense.amount) : sum, 0);
    return { month: date.toLocaleDateString("ar-LY", { month: "long" }), fullMonth: key, revenue, expenses: bookingSpend + expenseSpend, profit: revenue - bookingSpend - expenseSpend };
  });
}

// Building an Intl formatter is far more expensive than using one, so share them.
const amountFormatter = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const signedAmountFormatter = new Intl.NumberFormat("en", { maximumFractionDigits: 0, signDisplay: "exceptZero" });
// Isolating the number keeps its sign on the correct side inside Arabic text.
const dinars = (amount: string) => `\u2066${amount}\u2069\u00a0د.ل`;
const dateFormatter = new Intl.DateTimeFormat("ar-LY", { day: "numeric", month: "long", year: "numeric" });
export const currency = (value: number) => dinars(amountFormatter.format(number(value)));
export const signedCurrency = (value: number) => dinars(signedAmountFormatter.format(number(value)));
export const formatDate = (value?: string | null) => value ? dateFormatter.format(new Date(`${value.slice(0, 10)}T12:00:00`)) : "—";
