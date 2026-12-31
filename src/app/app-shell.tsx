"use client";

import { FormEvent, Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Activity, ArrowDownLeft, ArrowLeft, ArrowRightLeft, BookOpen, Boxes, BriefcaseBusiness,
  CalendarDays, Check, CircleDollarSign, CreditCard, Download, FileChartColumnIncreasing,
  Eye, LayoutDashboard, LoaderCircle, LogOut, Menu, Pencil, Plus, Search, Settings2, SlidersHorizontal,
  Megaphone, Sparkles, Trash2, TrendingUp, UserRound, Users, Wallet, X,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { assetCategories, expenseTypes, transferTypes, type AdCampaign, type Asset, type Booking, type BookingCostPayment, type CustomCategory, type Expense, type Settings, type Transfer } from "@/lib/types";
import { assetCost, bookingCollected, bookingCost, currency, formatDate, monthlySeries, number, signedCurrency, summarize } from "@/lib/calculations";
import { createClient } from "@/lib/supabase/client";
import { fetchTable, type TableKey, type Tables } from "@/lib/data";
import { assetEntry, bookingCostEntry, bookingRevenueEntry, expenseEntry, postEntriesOrThrow, reverseSources, transferEntry, type SourceEntry } from "@/lib/accounting";
import { AccountingPage, AdsPage, BookingDetailsDialog, CustomersPage, EmployeesPage } from "@/app/operations-pages";
import { Dialog } from "@/app/dialog";
import { Pager, usePager } from "@/app/pager";
import { displayLabel, statusLabels } from "@/lib/labels";

type ModuleKey = "dashboard" | "bookings" | "customers" | "ads" | "employees" | "expenses" | "assets" | "transfers" | "accounting" | "reports" | "settings";
type FieldType = "text" | "date" | "number" | "select" | "textarea";
type FieldSpec = { section?: string; key: string; label: string; type: FieldType; required?: boolean; options?: readonly string[] | string[]; min?: number; step?: number };
type RecordRow = Booking | Expense | Asset | Transfer;

const navigation: { key: ModuleKey; title: string; icon: typeof LayoutDashboard }[] = [
  { key: "dashboard", title: "نظرة عامة", icon: LayoutDashboard },
  { key: "bookings", title: "الحجوزات", icon: CalendarDays },
  { key: "customers", title: "الزبائن", icon: UserRound },
  { key: "ads", title: "الإعلانات الممولة", icon: Megaphone },
  { key: "employees", title: "الموظفون", icon: Users },
  { key: "expenses", title: "المصاريف", icon: CreditCard },
  { key: "assets", title: "الأصول", icon: Boxes },
  { key: "transfers", title: "التحويلات", icon: ArrowRightLeft },
  { key: "accounting", title: "المحاسبة", icon: BookOpen },
  { key: "reports", title: "التقارير", icon: FileChartColumnIncreasing },
];
const bottomNavigation: ModuleKey[] = ["dashboard", "bookings", "expenses", "accounting"];
const tableFor = { bookings: "bookings", expenses: "expenses", assets: "assets", transfers: "transfers" } as const;
const prettyModule: Record<ModuleKey, string> = {
  dashboard: "نظرة عامة", bookings: "الحجوزات", customers: "الزبائن", ads: "الإعلانات الممولة", employees: "الموظفون", expenses: "المصاريف", assets: "الأصول", transfers: "التحويلات", accounting: "المحاسبة", reports: "التقارير", settings: "الإعدادات",
};
const tickFormatter = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 0 });
const currencyTick = (value: number) => tickFormatter.format(value);

// Tables each screen reads. They load the first time the screen opens, then stay cached.
const tablesFor: Record<ModuleKey, TableKey[]> = {
  dashboard: ["bookings", "bookingPayments", "expenses", "assets", "transfers"],
  bookings: ["bookings", "bookingPayments", "bookingCostPayments", "campaigns", "expenses", "accounts"],
  customers: ["bookings", "bookingPayments"],
  ads: ["campaigns", "expenses", "customCategories", "accounts"],
  employees: ["employees", "employeeAdvances", "payrollRuns", "payrollPayments", "advanceDeductions", "accounts"],
  expenses: ["expenses", "bookings", "bookingPayments", "campaigns", "customCategories", "accounts"],
  assets: ["assets", "customCategories", "accounts"],
  transfers: ["transfers", "accounts"],
  accounting: ["accounts", "bookingPayments", "expenses", "assets", "employeeAdvances", "payrollPayments"],
  reports: ["bookings", "bookingPayments", "expenses"],
  settings: ["customCategories"],
};
const emptyTables: Tables = {
  bookings: [], expenses: [], assets: [], transfers: [], campaigns: [], bookingPayments: [], bookingCostPayments: [], customCategories: [],
  employees: [], employeeAdvances: [], payrollRuns: [], payrollPayments: [], advanceDeductions: [], accounts: [],
};

// The open screen lives in the address (#bookings), so Back, reload and bookmarks work.
const screenListeners = new Set<() => void>();
const notifyScreen = () => screenListeners.forEach((listener) => listener());
function subscribeScreen(listener: () => void) {
  screenListeners.add(listener); window.addEventListener("popstate", notifyScreen); window.addEventListener("hashchange", notifyScreen);
  return () => {
    screenListeners.delete(listener);
    if (!screenListeners.size) { window.removeEventListener("popstate", notifyScreen); window.removeEventListener("hashchange", notifyScreen); }
  };
}
const readScreen = (): ModuleKey => { const key = window.location.hash.slice(1); return Object.hasOwn(prettyModule, key) ? key as ModuleKey : "dashboard"; };

export function AppShell({ email }: { email: string }) {
  const supabase = useMemo(() => createClient(), []);
  const active = useSyncExternalStore<ModuleKey>(subscribeScreen, readScreen, () => "dashboard");
  const [menuOpen, setMenuOpen] = useState(false);
  const [tables, setTables] = useState<Partial<Tables>>({});
  const [settings, setSettings] = useState<Settings | null>(null);
  const [workspaceId, setWorkspaceId] = useState("");
  const [workspaceName, setWorkspaceName] = useState("مساحة العمل");
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [modal, setModal] = useState<{ module: "bookings" | "expenses" | "assets" | "transfers"; row?: RecordRow } | null>(null);
  const [detailBookingId, setDetailBookingId] = useState<string | null>(null);

  const resetView = useCallback(() => { setFilter("All"); setQuery(""); setModal(null); setDetailBookingId(null); setMenuOpen(false); setError(""); }, []);
  const openScreen = useCallback((key: ModuleKey) => {
    resetView();
    if (readScreen() !== key) { window.history.pushState(null, "", `#${key}`); notifyScreen(); }
    window.scrollTo(0, 0);
  }, [resetView]);
  useEffect(() => { window.addEventListener("popstate", resetView); return () => window.removeEventListener("popstate", resetView); }, [resetView]);

  const latestRequest = useRef<Partial<Record<TableKey, number>>>({});
  const requested = useRef<Set<TableKey>>(new Set());

  const loadTables = useCallback(async (keys: TableKey[]) => {
    await Promise.all(keys.map(async (key) => {
      const request = (latestRequest.current[key] || 0) + 1;
      latestRequest.current[key] = request; requested.current.add(key);
      try {
        const rows = await fetchTable(supabase, key, workspaceId);
        // A slower, older response must not overwrite a newer one.
        if (latestRequest.current[key] === request) setTables((previous) => ({ ...previous, [key]: rows }));
      } catch (loadError) {
        if (latestRequest.current[key] === request) requested.current.delete(key);
        throw loadError;
      }
    }));
  }, [supabase, workspaceId]);

  /** Reloads only the tables that changed, keeping the current screen visible. */
  const refresh = useCallback(async (...keys: TableKey[]) => {
    try { await loadTables(keys); }
    catch (loadError) { setError(loadError instanceof Error ? `تم الحفظ لكن تعذر تحديث العرض: ${loadError.message}` : "تعذر تحديث البيانات."); }
  }, [loadTables]);

  const openWorkspace = useCallback(async () => {
    setLoadFailed(false);
    const fail = (message: string) => { setError(message); setLoadFailed(true); };
    const memberResult = await supabase.from("workspace_members").select("workspace_id, workspaces(name)").limit(1).maybeSingle();
    if (memberResult.error) { fail(memberResult.error.message); return; }
    const member = memberResult.data as unknown as { workspace_id: string; workspaces: { name: string } | null } | null;
    if (!member?.workspace_id) { fail("لم يتم العثور على مساحة عمل لهذا الحساب. راجع إعداد قاعدة البيانات في README."); return; }
    const id = member.workspace_id;
    // Setting the workspace starts loading the open screen's tables alongside the settings row.
    setWorkspaceId(id); setWorkspaceName(member.workspaces?.name || "مساحة العمل");
    const settingResult = await supabase.from("business_settings").select("workspace_id, opening_cash, opening_bank").eq("workspace_id", id).maybeSingle();
    if (settingResult.error) { fail(settingResult.error.message); return; }
    if (settingResult.data) { setSettings(settingResult.data as Settings); return; }
    const created = await supabase.from("business_settings").insert({ workspace_id: id, opening_cash: 0, opening_bank: 0 } as never).select().single();
    if (created.error) fail(created.error.message);
    else setSettings(created.data as Settings);
  }, [supabase]);

  const loadScreen = useCallback(async (module: ModuleKey) => {
    setLoadFailed(false);
    try { await loadTables(tablesFor[module].filter((key) => !requested.current.has(key))); }
    catch (loadError) { setError(loadError instanceof Error ? loadError.message : "تعذر تحميل البيانات."); setLoadFailed(true); }
  }, [loadTables]);

  function retryLoading() {
    setError("");
    if (!settings) void openWorkspace();
    if (workspaceId) void loadScreen(active);
  }

  useEffect(() => { const timer = window.setTimeout(() => { void openWorkspace(); }, 0); return () => window.clearTimeout(timer); }, [openWorkspace]);
  useEffect(() => { if (!workspaceId) return; const timer = window.setTimeout(() => { void loadScreen(active); }, 0); return () => window.clearTimeout(timer); }, [active, workspaceId, loadScreen]);

  const { bookings: bookingRows, expenses, assets, transfers, campaigns, bookingPayments, bookingCostPayments, customCategories, employees, employeeAdvances, payrollRuns, payrollPayments, advanceDeductions, accounts } = { ...emptyTables, ...tables };
  const ready = Boolean(settings) && tablesFor[active].every((key) => tables[key]);
  const bookings = useMemo(() => {
    const paid = new Map<string, number>();
    for (const payment of bookingPayments) {
      const amount = number(payment.cash_amount) + number(payment.card_amount) + number(payment.bank_amount);
      paid.set(payment.booking_id, (paid.get(payment.booking_id) || 0) + (payment.direction === "refund" ? -amount : amount));
    }
    return bookingRows.map((booking) => ({ ...booking, paid_amount: paid.get(booking.id) || 0 }));
  }, [bookingRows, bookingPayments]);

  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(""), 2800); return () => clearTimeout(timer); }, [toast]);

  const stats = useMemo(() => summarize(bookings, expenses, assets, transfers, settings), [bookings, expenses, assets, transfers, settings]);
  const monthly = useMemo(() => monthlySeries(bookings, expenses, new Date(new Date().getFullYear(), new Date().getMonth() - 11, 1), 12), [bookings, expenses]);

  async function signOut() {
    if (!window.confirm("هل تريد تسجيل الخروج؟")) return;
    await supabase.auth.signOut(); window.location.reload();
  }

  async function saveRecord(module: "bookings" | "expenses" | "assets" | "transfers", rowId: string | undefined, form: Record<string, string>) {
    setSaving(true); setError("");
    if (module === "bookings" && rowId) {
      const old = modal?.row as Booking | undefined;
      const limits = { transport: Number(form.transport_cost || 0), printing: Number(form.printing_cost || 0), additional: Number(form.additional_cost || 0) };
      const labels = { transport: "النقل والتوصيل", printing: "الطباعة", additional: "التكاليف الإضافية" };
      for (const [type, limit] of Object.entries(limits) as [BookingCostPayment["cost_type"], number][]) {
        const paid = bookingCostPayments.filter((payment) => payment.booking_id === old?.id && payment.cost_type === type).reduce((sum, payment) => sum + number(payment.amount), 0);
        if (limit + 0.009 < paid) { setError(`لا يمكن تخفيض ${labels[type]} عن المبلغ المسدد (${currency(paid)}).`); setSaving(false); return false; }
      }
    }
    const schema = fieldsFor(module, bookings, campaigns, customCategories);
    const payload: Record<string, unknown> = { workspace_id: workspaceId };
    for (const field of schema) {
      const raw = form[field.key] ?? "";
      payload[field.key] = field.type === "number" ? (raw === "" ? 0 : Number(raw)) : raw.trim() === "" ? null : raw.trim();
    }
    if (module === "bookings") {
      payload.phone = form.phone.trim() || null;
      payload.ad_campaign_id = form.ad_campaign_id || null;
      const status = form.status;
      if (status === "Pending" && (!rowId || (modal?.row as Booking | undefined)?.status !== "Pending")) {
        payload.hold_expires_at = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      } else if (status !== "Pending") payload.hold_expires_at = null;
    }
    if (module === "expenses") payload.ad_campaign_id = form.ad_campaign_id || null;
    if (module === "expenses" || module === "assets") {
      payload.payment_method = Number(form.cash_paid || 0) > 0 && Number(form.card_paid || 0) + Number(form.bank_paid || 0) === 0 ? "Cash" : "Bank";
    }
    const table = tableFor[module];
    const result = rowId
      ? await supabase.from(table).update(payload as never).eq("id", rowId).eq("workspace_id", workspaceId).select("*").single()
      : await supabase.from(table).insert(payload as never).select("*").single();
    if (result.error) { setError(result.error.message); setSaving(false); return false; }
    try {
      const saved = result.data as unknown as RecordRow;
      const entries: (SourceEntry | null)[] = [];
      const reversals: { source_type: string; source_id: string; description: string }[] = [];
      if (module === "expenses") entries.push(expenseEntry(accounts, saved as Expense));
      if (module === "assets") entries.push(assetEntry(accounts, saved as Asset));
      if (module === "transfers") entries.push(transferEntry(accounts, saved as Transfer));
      if (module === "bookings") {
        const booking = saved as Booking;
        if (booking.status === "Completed") entries.push(bookingRevenueEntry(accounts, booking, bookingPayments.filter((payment) => payment.booking_id === booking.id)));
        else if (booking.status === "Cancelled") reversals.push({ source_type: "booking_revenue", source_id: booking.id, description: `إيراد الحجز · ${booking.client_name}` });
        if (bookingCost(booking) > 0) entries.push(bookingCostEntry(accounts, booking));
        else reversals.push({ source_type: "booking_cost", source_id: booking.id, description: `تكاليف الحجز · ${booking.client_name}` });
      }
      await reverseSources(supabase, workspaceId, reversals);
      await postEntriesOrThrow(supabase, workspaceId, entries);
    } catch (postingError) {
      setError(postingError instanceof Error ? `تم حفظ السجل لكن تعذر ترحيل قيده: ${postingError.message}` : "تم حفظ السجل لكن تعذر ترحيل قيده.");
    }
    await refresh(module); setSaving(false); setModal(null); setToast(rowId ? "تم تحديث السجل" : "تمت إضافة السجل"); return true;
  }

  async function removeRecord(module: "bookings" | "expenses" | "assets" | "transfers", id: string) {
    if (!window.confirm("هل تريد حذف هذا السجل؟ لا يمكن التراجع عن الحذف.")) return;
    try {
      await reverseSources(supabase, workspaceId, module === "bookings" ? [
        ...bookingPayments.filter((item) => item.booking_id === id).map((item) => ({ source_type: "booking_payment", source_id: item.id, description: "حركة حجز محذوف" })),
        ...bookingCostPayments.filter((item) => item.booking_id === id).map((item) => ({ source_type: "booking_cost_payment", source_id: item.id, description: "دفعة تكلفة حجز محذوف" })),
        { source_type: "booking_revenue", source_id: id, description: "حجز محذوف" },
        { source_type: "booking_cost", source_id: id, description: "حجز محذوف" },
      ] : [{ source_type: module === "expenses" ? "expense" : module === "assets" ? "asset" : "transfer", source_id: id, description: "سجل محذوف" }]);
    } catch (postingError) { setError(postingError instanceof Error ? postingError.message : "تعذر عكس القيد المحاسبي"); return; }
    const { error: removeError } = await supabase.from(tableFor[module]).delete().eq("id", id).eq("workspace_id", workspaceId);
    if (removeError) setError(removeError.message); else {
      // Deleting a booking also removes its payments and unlinks its expenses.
      await refresh(...(module === "bookings" ? ["bookings", "bookingPayments", "bookingCostPayments", "expenses"] as const : [module]));
      setToast("تم حذف السجل");
    }
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError("");
    const form = new FormData(event.currentTarget);
    const values = { workspace_id: workspaceId, opening_cash: Number(form.get("opening_cash") || 0), opening_bank: Number(form.get("opening_bank") || 0) };
    const { data, error: updateError } = await supabase.from("business_settings").upsert(values as never, { onConflict: "workspace_id" }).select().single();
    if (updateError) setError(updateError.message); else { setSettings(data as Settings); setToast("تم حفظ الأرصدة الافتتاحية"); }
    setSaving(false);
  }

  async function addCustomCategory(group_key: CustomCategory["group_key"], rawName: string) {
    const name = rawName.trim(); if (!name) { setError("اكتب اسماً للنوع أولاً."); return; }
    const { error: insertError } = await supabase.from("custom_categories").insert({ workspace_id: workspaceId, group_key, name } as never);
    if (insertError) { setError(insertError.code === "23505" ? "هذا النوع موجود مسبقاً." : insertError.message); return; }
    await refresh("customCategories"); setToast("تمت إضافة النوع إلى القائمة");
  }

  async function deleteCustomCategory(id: string) {
    if (!window.confirm("هل تريد حذف هذا النوع من القائمة؟ السجلات المحفوظة لن تتغير.")) return;
    const { error: deleteError } = await supabase.from("custom_categories").delete().eq("workspace_id", workspaceId).eq("id", id);
    if (deleteError) setError(deleteError.message); else { await refresh("customCategories"); setToast("تم حذف النوع المخصص"); }
  }

  const pageTitle = active === "dashboard" ? "نظرة عامة" : prettyModule[active];
  const filteredRows = useMemo(() => {
    const rows: RecordRow[] = active === "bookings" ? bookings : active === "expenses" ? expenses : active === "assets" ? assets : active === "transfers" ? transfers : [];
    return rows.filter((row) => {
      const values = Object.values(row).filter((value) => typeof value === "string" || typeof value === "number").join(" ").toLowerCase();
      const matchesQuery = !query || values.includes(query.toLowerCase());
      const status = "status" in row ? row.status : "All";
      return matchesQuery && (filter === "All" || status === filter);
    });
  }, [active, assets, bookings, expenses, filter, query, transfers]);

  return (
    <div className="app-shell" dir="ltr">
      <aside className="sidebar" dir="rtl">
        <div className="side-brand"><div className="brand-mark">ه</div><div><strong>الهُدى</strong><small>إدارة الأعمال</small></div><span className="brand-beta">تجريبي</span></div>
        <div className="workspace-switch"><span className="workspace-avatar">{workspaceName.slice(0, 1)}</span><span className="workspace-text"><b>{workspaceName}</b><small>مساحة العمل</small></span></div>
        <p className="nav-label">القائمة الرئيسية</p>
        <nav className="main-nav" aria-label="التنقل الرئيسي">
          {navigation.map(({ key, title, icon: Icon }) => <button key={key} className={`nav-item ${active === key ? "active" : ""}`} aria-current={active === key ? "page" : undefined} onClick={() => openScreen(key)}><Icon size={19} strokeWidth={1.8} aria-hidden /><span>{title}</span></button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="side-tip"><div><Sparkles size={16} /> تلميحة سريعة</div><p>حدّث حالة الحجز بعد المناسبة حتى تظهر إيراداته في تقاريرك.</p></div>
          <button className={`nav-item ${active === "settings" ? "active" : ""}`} aria-current={active === "settings" ? "page" : undefined} onClick={() => openScreen("settings")}><Settings2 size={18} aria-hidden /><span>الإعدادات</span></button>
          <div className="profile-card"><span className="profile-avatar" aria-hidden>{email.slice(0, 1).toUpperCase()}</span><span><b>{email.split("@")[0]}</b><small>{email}</small></span><button className="sign-out" onClick={signOut} aria-label="تسجيل الخروج" title="تسجيل الخروج"><LogOut size={18} /></button></div>
        </div>
      </aside>

      <main className="main-content" dir="rtl">
        <header className="topbar">
          <div className="breadcrumb"><span>الهُدى</span><span className="slash">/</span><b>{pageTitle}</b></div>
          <div className="top-actions"><span className="today-pill"><CalendarDays size={15} />{new Intl.DateTimeFormat("ar-LY", { day: "numeric", month: "long", year: "numeric" }).format(new Date())}</span></div>
        </header>
        <div className="page-wrap">
          {error && <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => setError("")} aria-label="إغلاق"><X size={17} /></button></div>}
          {!ready ? <div className="loading-state" role="status">{loadFailed ? <button className="secondary-button" onClick={retryLoading}>إعادة المحاولة</button> : <><LoaderCircle className="spin" size={28} /><span>جارٍ تحميل بيانات مساحة عملك…</span></>}</div> : <>
            {active === "dashboard" && <Dashboard stats={stats} bookings={bookings} expenses={expenses} assets={assets} transfers={transfers} monthly={monthly} onOpen={openScreen} onAddBooking={() => { openScreen("bookings"); setModal({ module: "bookings" }); }} onOpenBooking={(id) => { openScreen("bookings"); setDetailBookingId(id); }} />}
            {active === "reports" && <Reports monthly={monthly} bookings={bookings} expenses={expenses} />}
            {active === "settings" && <SettingsPage settings={settings} categories={customCategories} onSave={saveSettings} onAddCategory={addCustomCategory} onDeleteCategory={deleteCustomCategory} saving={saving} />}
            {active === "customers" && <CustomersPage bookings={bookings} />}
            {active === "ads" && <AdsPage workspaceId={workspaceId} accounts={accounts} campaigns={campaigns} expenses={expenses} customPlatforms={customCategories.filter(item=>item.group_key==="ad_platform").map(item=>item.name)} onRefresh={refresh} onToast={setToast} onError={setError} />}
            {active === "employees" && <EmployeesPage workspaceId={workspaceId} accounts={accounts} employees={employees} advances={employeeAdvances} payrollRuns={payrollRuns} payrollPayments={payrollPayments} advanceDeductions={advanceDeductions} onRefresh={refresh} onToast={setToast} onError={setError} />}
            {active === "accounting" && <AccountingPage workspaceId={workspaceId} accounts={accounts} bookingPayments={bookingPayments} expenses={expenses} assets={assets} advances={employeeAdvances} payrollPayments={payrollPayments} onToast={setToast} onError={setError} />}
            {["bookings", "expenses", "assets", "transfers"].includes(active) && <RecordsPage key={active}
              module={active as "bookings" | "expenses" | "assets" | "transfers"} rows={filteredRows} query={query} setQuery={setQuery}
              filter={filter} setFilter={setFilter} onAdd={() => setModal({ module: active as "bookings" | "expenses" | "assets" | "transfers" })}
              onEdit={(row) => setModal({ module: active as "bookings" | "expenses" | "assets" | "transfers", row })}
              onDelete={(id) => void removeRecord(active as "bookings" | "expenses" | "assets" | "transfers", id)}
              onDetails={(row) => { if (active === "bookings") setDetailBookingId(row.id); }} />}
          </>}
        </div>
      </main>
      <nav className="bottom-nav" dir="rtl" aria-label="التنقل السريع">
        {navigation.filter((item) => bottomNavigation.includes(item.key)).map(({ key, title, icon: Icon }) => <button key={key} className={active === key ? "active" : ""} aria-current={active === key ? "page" : undefined} onClick={() => openScreen(key)}><Icon size={21} aria-hidden /><span>{title}</span></button>)}
        <button className={bottomNavigation.includes(active) ? "" : "active"} aria-haspopup="dialog" onClick={() => setMenuOpen(true)}><Menu size={21} aria-hidden /><span>المزيد</span></button>
      </nav>
      {menuOpen && <Dialog title="كل الأقسام" description={email} onClose={() => setMenuOpen(false)}>
        <div className="menu-grid">
          {[...navigation, { key: "settings" as const, title: "الإعدادات", icon: Settings2 }].filter((item) => !bottomNavigation.includes(item.key)).map(({ key, title, icon: Icon }) => <button key={key} className={active === key ? "active" : ""} aria-current={active === key ? "page" : undefined} onClick={() => openScreen(key)}><Icon size={20} aria-hidden />{title}</button>)}
          <button className="menu-sign-out" onClick={signOut}><LogOut size={20} aria-hidden />تسجيل الخروج</button>
        </div>
      </Dialog>}
      {ready && modal && modal.module === active && <RecordModal module={modal.module} row={modal.row} bookings={bookings} campaigns={campaigns} customCategories={customCategories} saving={saving} onClose={() => setModal(null)} onSave={(form) => saveRecord(modal.module, modal.row?.id, form)} />}
      {ready && active === "bookings" && detailBookingId && bookings.some((item) => item.id === detailBookingId) && <BookingDetailsDialog booking={bookings.find((item) => item.id === detailBookingId)!} payments={bookingPayments.filter((item) => item.booking_id === detailBookingId)} costPayments={bookingCostPayments.filter((item) => item.booking_id === detailBookingId)} expenses={expenses.filter((item) => item.linked_booking_id === detailBookingId)} campaigns={campaigns} accounts={accounts} onClose={() => setDetailBookingId(null)} onRefresh={refresh} onError={setError} onToast={setToast} />}
      <div role="status">{toast && <div className="toast"><Check size={17} aria-hidden />{toast}</div>}</div>
    </div>
  );
}

type Summary = ReturnType<typeof summarize>;
function Dashboard({ stats, bookings, expenses, assets, transfers, monthly, onOpen, onAddBooking, onOpenBooking }: { stats: Summary; bookings: Booking[]; expenses: Expense[]; assets: Asset[]; transfers: Transfer[]; monthly: ReturnType<typeof monthlySeries>; onOpen: (key: ModuleKey) => void; onAddBooking: () => void; onOpenBooking: (id: string) => void }) {
  const [now] = useState(() => Date.now());
  const today = localDateKey(new Date());
  const upcoming = [...bookings]
    .filter((item) => item.status !== "Cancelled" && item.event_date >= today && !(item.status === "Pending" && item.hold_expires_at && new Date(item.hold_expires_at).getTime() <= now))
    .sort((a, b) => a.event_date.localeCompare(b.event_date))
    .slice(0, 2);
  const activeBookings = bookings.filter((item) => item.status !== "Cancelled").length;
  const bookingProgress = activeBookings ? Math.round((stats.confirmedCount / activeBookings) * 100) : 0;

  // Finebank's demo card, goals, and bills map to Alhuda's real balance and booking data.
  const recentActivity = [
    ...bookings.map((item) => ({ id: `booking-${item.id}`, title: item.client_name, detail: item.booking_items || "حجز", date: item.created_at.slice(0, 10), amount: bookingCollected(item), module: "bookings" as const, kind: "income" as const, icon: CalendarDays })),
    ...expenses.map((item) => ({ id: `expense-${item.id}`, title: item.description, detail: displayLabel(item.expense_type), date: item.expense_date, amount: number(item.amount), module: "expenses" as const, kind: "expense" as const, icon: CircleDollarSign })),
    ...assets.map((item) => ({ id: `asset-${item.id}`, title: item.name, detail: "شراء أصل", date: item.purchase_date, amount: assetCost(item), module: "assets" as const, kind: "expense" as const, icon: Boxes })),
    ...transfers.map((item) => ({ id: `transfer-${item.id}`, title: displayLabel(item.transfer_type), detail: "تحويل مالي", date: item.transfer_date, amount: number(item.amount), module: "transfers" as const, kind: "transfer" as const, icon: ArrowRightLeft })),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);

  const expenseBreakdown = [
    { label: "تكاليف الحجوزات", amount: stats.bookingCosts },
    ...Object.entries(expenses.reduce<Record<string, number>>((totals, item) => {
      totals[item.expense_type] = (totals[item.expense_type] || 0) + number(item.amount);
      return totals;
    }, {})).map(([label, amount]) => ({ label: displayLabel(label), amount })),
  ].filter((item) => item.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 6);

  const cardClass = "min-w-0 rounded-xl border border-dashboard-line bg-white p-5";
  const headingClass = "text-base font-bold text-dashboard-ink";
  const mutedClass = "text-xs text-dashboard-muted";

  return <div className="dashboard-layout" dir="rtl">
    <div className="welcome-row"><div><h1>نظرة عامة</h1><p className="muted">ملخص السيولة والحجوزات وأداء النشاط.</p></div><button className="primary-button" onClick={onAddBooking}><Plus size={18} aria-hidden />إضافة حجز</button></div>
    <section className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-3">
      <article className={`${cardClass} min-h-[228px]`}>
        <div className="mb-5 flex items-center justify-between gap-4"><div><h2 className={headingClass}>إجمالي السيولة</h2></div><button className="flex items-center gap-1 rounded-md px-3 py-2 text-xs font-medium text-dashboard-accent transition hover:bg-dashboard-soft" onClick={() => onOpen("settings")}><SlidersHorizontal size={14} />تعديل الرصيد</button></div>
        <strong className="block text-[30px] font-bold tracking-tight text-dashboard-ink">{currency(stats.liquidity)}</strong>
        <div className="mt-6 grid grid-cols-2 gap-3">
          <div className="rounded-lg bg-dashboard-soft p-3"><div className="mb-2 flex items-center gap-2 text-xs text-dashboard-muted"><Wallet size={15} /> كاش</div><strong className="text-sm font-semibold text-dashboard-ink">{currency(stats.cash)}</strong></div>
          <div className="rounded-lg bg-dashboard-soft p-3"><div className="mb-2 flex items-center gap-2 text-xs text-dashboard-muted"><CreditCard size={15} /> مصرف</div><strong className="text-sm font-semibold text-dashboard-ink">{currency(stats.bank)}</strong></div>
        </div>
      </article>

      <article className={`${cardClass} min-h-[228px]`}>
        <div className="mb-5 flex items-center justify-between"><div><h2 className={headingClass}>حالة الحجوزات</h2></div><button aria-label="فتح الحجوزات" className="grid size-9 place-items-center rounded-md bg-dashboard-soft text-dashboard-accent transition hover:bg-dashboard-accent/15" onClick={() => onOpen("bookings")}><CalendarDays size={17} /></button></div>
        <div className="flex items-center justify-between gap-5">
          <div><p className={mutedClass}>حجوزات مؤكدة</p><strong className="mt-1 block text-3xl font-bold text-dashboard-ink">{stats.confirmedCount}<span className="mr-2 text-sm font-normal text-dashboard-muted">/ {activeBookings}</span></strong><p className="mt-3 text-sm font-medium text-dashboard-ink">{currency(stats.remaining)} <span className="text-xs font-normal text-dashboard-muted">متبقي للتحصيل</span></p></div>
          <div className="grid size-24 shrink-0 place-items-center rounded-full p-2" style={{ background: `conic-gradient(var(--teal) ${bookingProgress}%, #e8e8e8 ${bookingProgress}% 100%)` }}><div className="grid size-full place-items-center rounded-full bg-white"><strong className="text-lg font-semibold text-dashboard-accent">{bookingProgress}%</strong></div></div>
        </div>
        <p className="mt-4 border-t border-dashboard-line pt-3 text-xs text-dashboard-muted">{currency(stats.revenue)} إيرادات محصلة · {stats.bookingCount} حجز إجمالاً</p>
      </article>

      <article className={`${cardClass} min-h-[228px]`}>
        <div className="mb-4 flex items-center justify-between"><div><h2 className={headingClass}>الحجوزات القادمة</h2></div><button className="text-xs font-medium text-dashboard-muted transition hover:text-dashboard-accent" onClick={() => onOpen("bookings")}>عرض الكل <ArrowLeft className="mr-1 inline" size={14} /></button></div>
        {upcoming.length ? <div className="divide-y divide-dashboard-line">{upcoming.map((booking) => <button key={booking.id} className="flex w-full items-center gap-3 py-3 text-right transition hover:bg-dashboard-soft/70" onClick={() => onOpenBooking(booking.id)}>
          <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-dashboard-soft text-center text-xs font-semibold leading-tight text-dashboard-accent">{new Intl.DateTimeFormat("ar-LY", { day: "numeric", month: "short" }).format(new Date(`${booking.event_date}T12:00:00`))}</span>
          <span className="min-w-0 flex-1"><strong className="block truncate text-sm font-semibold text-dashboard-ink">{booking.client_name}</strong><small className="mt-1 block truncate text-xs text-dashboard-muted">{booking.booking_items || "حجز جديد"} · {formatDate(booking.event_date)}</small></span>
          <span className="shrink-0 text-xs font-semibold text-dashboard-ink">{currency(number(booking.booking_value))}</span>
        </button>)}</div> : <div className="grid min-h-28 place-items-center text-center"><div><CalendarDays className="mx-auto mb-2 text-dashboard-muted" size={20} /><p className="text-sm font-medium text-dashboard-ink">لا توجد حجوزات قادمة</p><button className="mt-1 text-xs font-medium text-dashboard-accent" onClick={onAddBooking}>أضف حجزاً جديداً</button></div></div>}
      </article>
    </section>

    <section className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(300px,352px)_minmax(0,1fr)]">
      <article className={cardClass}>
        <div className="mb-3 flex items-center justify-between"><div><h2 className={headingClass}>أحدث الحركات</h2></div><button className="text-xs font-medium text-dashboard-muted transition hover:text-dashboard-accent" onClick={() => onOpen("reports")}>عرض الكل <ArrowLeft className="mr-1 inline" size={14} /></button></div>
        {recentActivity.length ? <div className="divide-y divide-dashboard-line">{recentActivity.map((item) => { const Icon = item.icon; const amountClass = item.kind === "income" ? "text-dashboard-success" : item.kind === "expense" ? "text-dashboard-danger" : "text-dashboard-ink"; const signed = item.kind === "expense" ? -item.amount : item.amount; return <button key={item.id} className="flex w-full items-center gap-3 py-4 text-right transition hover:bg-dashboard-soft/60" onClick={() => onOpen(item.module)}>
          <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${item.kind === "income" ? "bg-dashboard-accent/10 text-dashboard-accent" : item.kind === "expense" ? "bg-dashboard-soft text-dashboard-muted" : "bg-dashboard-soft text-dashboard-accent"}`}><Icon size={18} /></span>
          <span className="min-w-0 flex-1"><strong className="block truncate text-sm font-semibold text-dashboard-ink">{item.title}</strong><small className="mt-1 block truncate text-xs text-dashboard-muted">{item.detail} · {formatDate(item.date)}</small></span>
          <strong className={`shrink-0 text-xs font-semibold ${amountClass}`}>{item.kind === "transfer" ? currency(item.amount) : signedCurrency(signed)}</strong>
        </button>; })}</div> : <div className="grid min-h-60 place-items-center text-center"><div><Activity className="mx-auto mb-2 text-dashboard-muted" size={22} /><p className="text-sm font-medium text-dashboard-ink">لا توجد حركات مسجلة</p><p className="mt-1 text-xs text-dashboard-muted">ستظهر الحجوزات والمصاريف هنا.</p></div></div>}
      </article>

      <div className="grid min-w-0 gap-5">
        <article className={cardClass}>
          <div className="mb-3 flex items-center justify-between gap-3"><div><h2 className={headingClass}>أداء النشاط</h2><p className={`${mutedClass} mt-1`}>الإيرادات والمصاريف · آخر 12 شهراً</p></div><button className="shrink-0 text-xs font-medium text-dashboard-accent transition hover:underline" onClick={() => onOpen("reports")}>التقارير <ArrowLeft className="mr-1 inline" size={14} /></button></div>
          <div className="mb-3 flex items-center gap-5 text-xs text-dashboard-muted"><span className="flex items-center gap-2"><i className="size-2 rounded-sm bg-dashboard-accent" /> الإيرادات</span><span className="flex items-center gap-2"><i className="size-2 rounded-sm bg-dashboard-expense" /> المصاريف</span></div>
          <div className="h-[245px] w-full" dir="ltr"><ResponsiveContainer width="100%" height="100%"><BarChart data={monthly} margin={{ top: 12, right: 0, left: 0, bottom: 0 }} barGap={5}><CartesianGrid stroke="#e8e8e8" vertical={false} /><XAxis reversed dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "var(--muted)", fontSize: 12 }} /><YAxis orientation="right" axisLine={false} tickLine={false} tick={{ fill: "var(--muted)", fontSize: 12 }} tickFormatter={currencyTick} width={40} /><Tooltip formatter={(value) => currency(Number(value))} contentStyle={{ border: "1px solid #e8e8e8", borderRadius: 8, fontSize: 12 }} /><Bar dataKey="revenue" name="الإيرادات" fill="var(--teal)" radius={[4, 4, 0, 0]} /><Bar dataKey="expenses" name="المصاريف" fill="var(--expense)" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>
        </article>

        <article className={cardClass}>
          <div className="mb-4 flex items-center justify-between"><div><h2 className={headingClass}>توزيع المصاريف</h2></div><button className="text-xs font-medium text-dashboard-accent transition hover:underline" onClick={() => onOpen("expenses")}>كل المصاريف <ArrowLeft className="mr-1 inline" size={14} /></button></div>
          {expenseBreakdown.length ? <div className="grid grid-cols-1 gap-x-5 sm:grid-cols-2 lg:grid-cols-3">{expenseBreakdown.map((item) => { const percent = stats.totalExpenses ? Math.round(item.amount / stats.totalExpenses * 100) : 0; return <div key={item.label} className="flex items-center gap-3 border-t border-dashboard-line py-4 first:border-0">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-dashboard-soft text-dashboard-muted"><CircleDollarSign size={18} /></span><div className="min-w-0 flex-1"><strong className="block truncate text-sm font-medium text-dashboard-ink">{item.label}</strong><div className="mt-1 flex items-center justify-between gap-2"><span className="text-xs text-dashboard-muted">{percent}% من الإجمالي</span><strong className="text-sm font-semibold text-dashboard-ink">{currency(item.amount)}</strong></div></div>
          </div>; })}</div> : <div className="grid min-h-28 place-items-center text-center"><p className="text-sm text-dashboard-muted">ستظهر فئات المصاريف بعد تسجيلها.</p></div>}
        </article>
      </div>
    </section>
  </div>;
}

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function Reports({ monthly, bookings, expenses }: { monthly: ReturnType<typeof monthlySeries>; bookings: Booking[]; expenses: Expense[] }) {
  const [period, setPeriod] = useState("12");
  const data = monthly.slice(-Number(period));
  const rows = [...data].reverse();
  const periodRevenue = data.reduce((sum, row) => sum + row.revenue, 0);
  const periodProfit = data.reduce((sum, row) => sum + row.profit, 0);
  return <>
    <div className="welcome-row report-heading"><div><p className="eyebrow">تحليل مالي</p><h1>التقارير الشهرية</h1><p className="muted">الإيرادات حسب موعد المناسبة، والمصاريف حسب تاريخ تسجيلها.</p></div><select className="period-select" aria-label="فترة التقرير" value={period} onChange={(e) => setPeriod(e.target.value)}><option value="6">آخر 6 أشهر</option><option value="12">آخر 12 شهراً</option></select></div>
    <div className="summary-grid report-metrics"><Metric title="إيرادات الفترة" value={currency(periodRevenue)} icon={TrendingUp} tone="mint" /><Metric title="مصاريف الفترة" value={currency(data.reduce((s, r) => s + r.expenses, 0))} icon={ArrowDownLeft} tone="amber" /><Metric title="صافي الربح" value={currency(periodProfit)} icon={Activity} tone="blue" /><Metric title="هامش الربح" value={`${periodRevenue ? (periodProfit / periodRevenue * 100).toFixed(1) : "0.0"}%`} icon={FileChartColumnIncreasing} tone="rose" /></div>
    <article className="panel report-chart"><div className="panel-head"><div><h2>الإيرادات والمصاريف</h2><small>بالدينار الليبي</small></div><span className="report-info">{bookings.length} حجز · {expenses.length} مصروف</span></div><div className="chart-legend"><span><i className="legend-revenue" />الإيرادات</span><span><i className="legend-expense" />المصاريف</span></div><div className="chart-area tall"><ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{ top: 10, right: 0, left: 0, bottom: 0 }} barGap={5}><CartesianGrid stroke="#edf0ee" vertical={false} /><XAxis reversed dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "var(--muted)", fontSize: 12 }} /><YAxis orientation="right" axisLine={false} tickLine={false} tick={{ fill: "var(--muted)", fontSize: 12 }} tickFormatter={currencyTick} width={36} /><Tooltip formatter={(value) => currency(Number(value))} contentStyle={{ border: "1px solid #e8ece9", borderRadius: 12, fontSize: 12 }} /><Bar dataKey="revenue" name="الإيرادات" fill="var(--teal)" radius={[5, 5, 0, 0]} /><Bar dataKey="expenses" name="المصاريف" fill="var(--expense)" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div></article>
    <article className="panel table-panel report-table"><div className="panel-head"><div><h2>تفاصيل الشهور</h2></div><button className="secondary-button" onClick={() => downloadCsv(rows)}><Download size={16} aria-hidden />تنزيل CSV</button></div><div className="table-scroll"><table><thead><tr><th>الشهر</th><th>الإيرادات</th><th>المصاريف</th><th>صافي الربح</th><th>الهامش</th></tr></thead><tbody>{rows.map((row) => <tr key={row.fullMonth}><td>{new Date(`${row.fullMonth}-01T12:00:00`).toLocaleDateString("ar-LY", { month: "long", year: "numeric" })}</td><td>{currency(row.revenue)}</td><td>{currency(row.expenses)}</td><td className={row.profit < 0 ? "negative" : "strong-cell"}>{currency(row.profit)}</td><td>{row.revenue ? `${(row.profit / row.revenue * 100).toFixed(1)}%` : "—"}</td></tr>)}</tbody></table></div></article>
  </>;
}

function Metric({ title, value, icon: Icon, tone }: { title: string; value: string; icon: typeof Wallet; tone: string }) {
  return <article className="summary-card report-metric-card"><div className={`metric-icon ${tone}`}><Icon size={19} /></div><p>{title}</p><strong className="metric-value">{value}</strong></article>;
}

function RecordsPage({ module, rows, query, setQuery, filter, setFilter, onAdd, onEdit, onDelete, onDetails }: {
  module: "bookings" | "expenses" | "assets" | "transfers"; rows: RecordRow[]; query: string; setQuery: (value: string) => void;
  filter: string; setFilter: (value: string) => void; onAdd: () => void; onEdit: (row: RecordRow) => void; onDelete: (id: string) => void; onDetails: (row: RecordRow) => void;
}) {
  const title: Record<string, string> = { bookings: "سجل الحجوزات", expenses: "سجل المصاريف", assets: "الأصول والمعدات", transfers: "سجل التحويلات" };
  const descriptions: Record<string, string> = { bookings: "تابع تفاصيل العملاء والمواعيد والدفعات والتكاليف.", expenses: "سجّل المصاريف العامة غير المرتبطة بتكلفة حجز.", assets: "تابع مشتريات النشاط والإيرادات الناتجة عن تأجيرها.", transfers: "سجّل حركة السيولة بين الصندوق والمصرف والسحوبات." };
  const statuses = module === "bookings" ? ["All", "Pending", "Confirmed", "Completed", "Cancelled"] : module === "assets" ? ["All", "Available", "Rented", "Maintenance", "Damaged", "Retired"] : [];
  const columns = columnsFor(module);
  const { visible, page, pageCount, setPage } = usePager(rows);
  return <>
    <div className="welcome-row records-heading"><div><h1>{title[module]}</h1><p className="muted">{descriptions[module]}</p></div><button className="primary-button" onClick={onAdd}><Plus size={18} /> {module === "bookings" ? "إضافة حجز" : module === "expenses" ? "تسجيل مصروف" : module === "assets" ? "إضافة أصل" : "تسجيل تحويل"}</button></div>
    <section className="panel records-panel"><div className="records-toolbar"><div className="search-box"><Search size={17} /><input value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} aria-label="ابحث في السجلات" placeholder="ابحث في السجلات…" /></div><div className="toolbar-right">{statuses.length > 0 && <select value={filter} onChange={(e) => { setFilter(e.target.value); setPage(0); }} aria-label="تصفية حسب الحالة">{statuses.map((value) => <option key={value} value={value}>{value === "All" ? "كل الحالات" : displayLabel(value)}</option>)}</select>}<span className="rows-count">{rows.length} سجل</span></div></div>
      {rows.length ? <div className="table-scroll"><table className="records-table card-table"><thead><tr>{columns.map((column) => <th key={column.key}>{column.label}</th>)}<th>إجراءات</th></tr></thead><tbody>{visible.map((row) => <tr key={row.id}>{columns.map((column) => <td key={column.key} data-label={column.label}>{renderCell(row, column.key)}</td>)}<td><div className="row-actions">{module === "bookings" && <button onClick={() => onDetails(row)} title="التفاصيل" aria-label="التفاصيل"><Eye size={17} /></button>}<button onClick={() => onEdit(row)} title="تعديل" aria-label="تعديل"><Pencil size={17} /></button><button onClick={() => onDelete(row.id)} title="حذف" aria-label="حذف" className="delete-action"><Trash2 size={17} /></button></div></td></tr>)}</tbody></table></div> : <EmptyState title={query || filter !== "All" ? "لا توجد نتائج مطابقة" : "لا توجد سجلات بعد"} text={query || filter !== "All" ? "جرّب كلمة بحث أخرى أو غيّر الحالة المحددة." : "ابدأ بإضافة أول سجل إلى هذا القسم."} onClick={onAdd} button={module === "bookings" ? "إضافة حجز" : "إضافة سجل"} />}
      <Pager page={page} pageCount={pageCount} onPage={setPage} />
      <div className="table-footer"><span>تعرض البيانات المحفوظة في مساحة عملك فقط.</span><span>{visible.length} من {rows.length} سجل</span></div>
    </section>
  </>;
}

type Column = { key: string; label: string };
function columnsFor(module: "bookings" | "expenses" | "assets" | "transfers"): Column[] {
  if (module === "bookings") return [{ key: "client_name", label: "الزبون" }, { key: "event_date", label: "موعد المناسبة" }, { key: "venue", label: "المكان" }, { key: "booking_value", label: "قيمة الحجز" }, { key: "collected", label: "المدفوع" }, { key: "remaining", label: "المتبقي" }, { key: "status", label: "الحالة" }];
  if (module === "expenses") return [{ key: "expense_date", label: "التاريخ" }, { key: "expense_type", label: "التصنيف" }, { key: "description", label: "الوصف" }, { key: "amount", label: "المبلغ" }, { key: "payment_method", label: "طريقة الدفع" }];
  if (module === "assets") return [{ key: "name", label: "الأصل" }, { key: "category", label: "الفئة" }, { key: "quantity", label: "الكمية" }, { key: "unit_cost", label: "تكلفة الوحدة" }, { key: "total_cost", label: "إجمالي التكلفة" }, { key: "total_revenue", label: "إيرادات الأصل" }, { key: "status", label: "الحالة" }];
  return [{ key: "transfer_date", label: "التاريخ" }, { key: "transfer_type", label: "نوع الحركة" }, { key: "amount", label: "المبلغ" }, { key: "notes", label: "ملاحظات" }];
}

function renderCell(row: RecordRow, key: string) {
  const record = row as unknown as Record<string, unknown>;
  if (key === "status") {
    const expiredHold = row && "event_date" in row && row.status === "Pending" && row.hold_expires_at && new Date(row.hold_expires_at).getTime() <= Date.now();
    return <StatusBadge value={expiredHold ? "Expired" : String(record[key] || "Pending")} />;
  }
  if (key.endsWith("date")) return <span className="date-cell">{formatDate(String(record[key] || ""))}</span>;
  if (key === "booking_value" || key === "deposit_amount" || key === "amount" || key === "unit_cost" || key === "total_revenue") return <span className="strong-cell">{currency(number(record[key]))}</span>;
  if (key === "collected") return <span className="strong-cell">{currency(bookingCollected(row as Booking))}</span>;
  if (key === "remaining") return currency(Math.max(0, number((row as Booking).booking_value) - bookingCollected(row as Booking)));
  if (key === "total_cost") return currency(assetCost(row as Asset));
  if (key === "client_name" || key === "name") return <b>{String(record[key] || "—")}</b>;
  if (key === "venue" || key === "description" || key === "notes") return <span>{String(record[key] || "—")}</span>;
  return <span>{displayLabel(String(record[key] || "—"))}</span>;
}

function StatusBadge({ value }: { value: string }) {
  const normalized = value.toLowerCase();
  const className = normalized === "completed" || normalized === "available" ? "complete" : normalized === "confirmed" || normalized === "rented" ? "confirmed" : normalized === "cancelled" || normalized === "expired" || normalized === "damaged" || normalized === "retired" ? "cancelled" : normalized === "maintenance" ? "pending" : "pending";
  return <span className={`status-badge ${className}`}><i />{statusLabels[value] || value}</span>;
}

function SettingsPage({ settings, categories, onSave, onAddCategory, onDeleteCategory, saving }: { settings: Settings | null; categories: CustomCategory[]; onSave: (event: FormEvent<HTMLFormElement>) => void; onAddCategory: (group: CustomCategory["group_key"], name: string) => Promise<void>; onDeleteCategory: (id: string) => Promise<void>; saving: boolean }) {
  return <>
    <div className="welcome-row"><div><h1>إعدادات النشاط</h1><p className="muted">أدخل أرصدة الكاش والمصرف كما كانت عند بدء استخدام النظام.</p></div></div>
    <section className="panel settings-panel"><div className="settings-icon"><BriefcaseBusiness size={22} /></div><h2>الأرصدة الافتتاحية</h2><p>تُستخدم مع الحركات المسجّلة لحساب الرصيد الحالي. لا تدخل الأرصدة الافتتاحية ضمن الأرباح.</p><form onSubmit={onSave} className="settings-form"><label>رصيد الكاش الافتتاحي <span>د.ل</span><input name="opening_cash" type="number" step="0.01" min="0" defaultValue={settings?.opening_cash ?? 0} required /></label><label>رصيد المصرف الافتتاحي <span>د.ل</span><input name="opening_bank" type="number" step="0.01" min="0" defaultValue={settings?.opening_bank ?? 0} required /></label><button className="primary-button" disabled={saving}>{saving ? <LoaderCircle className="spin" size={17} /> : <Check size={17} />} حفظ التغييرات</button></form><div className="settings-note"><Sparkles size={17} /><span>الأصول تُسجّل كمشتريات رأسمالية: تقلّل السيولة ولا تدخل ضمن مصاريف الربح.</span></div></section>
    <section className="panel records-panel mt-5"><div className="panel-head mb-4"><div><h2>أنواع القوائم</h2><small>أضف خياراتك الخاصة دون تعديل الكود.</small></div></div><div className="grid gap-5 lg:grid-cols-3"><CategorySettings title="أنواع المصروفات" group="expense_type" rows={categories.filter(c=>c.group_key==="expense_type")} onAdd={onAddCategory} onDelete={onDeleteCategory}/><CategorySettings title="فئات الأصول" group="asset_category" rows={categories.filter(c=>c.group_key==="asset_category")} onAdd={onAddCategory} onDelete={onDeleteCategory}/><CategorySettings title="منصات الإعلانات" group="ad_platform" rows={categories.filter(c=>c.group_key==="ad_platform")} onAdd={onAddCategory} onDelete={onDeleteCategory}/></div></section>
  </>;
}

function CategorySettings({title,group,rows,onAdd,onDelete}:{title:string;group:CustomCategory["group_key"];rows:CustomCategory[];onAdd:(group:CustomCategory["group_key"],name:string)=>Promise<void>;onDelete:(id:string)=>Promise<void>}){const [name,setName]=useState("");return <div className="rounded-xl border border-dashboard-line bg-white p-4"><h3 className="mb-3 font-semibold">{title}</h3><form className="mb-3 flex gap-2" onSubmit={async event=>{event.preventDefault();await onAdd(group,name);setName("")}}><input className="text-field min-w-0 flex-1" value={name} onChange={event=>setName(event.target.value)} aria-label={`نوع جديد في ${title}`} placeholder="أضف نوعاً جديداً"/><button className="primary-button" type="submit"><Plus size={15}/>إضافة</button></form>{rows.length?<ul className="grid gap-2">{rows.map(row=><li key={row.id} className="flex items-center justify-between rounded-md bg-dashboard-soft px-3 py-2 text-sm"><span>{row.name}</span><span className="row-actions"><button className="delete-action" onClick={()=>void onDelete(row.id)} aria-label={`حذف ${row.name}`} title="حذف النوع"><Trash2 size={16}/></button></span></li>)}</ul>:<p className="muted text-xs">لا توجد أنواع مخصصة بعد.</p>}</div>}

function EmptyState({ title, text, onClick, button }: { title: string; text: string; onClick: () => void; button: string }) {
  return <div className="empty-state"><div className="empty-icon"><CalendarDays size={22} /></div><h3>{title}</h3><p>{text}</p><button className="secondary-button" onClick={onClick}><Plus size={16} />{button}</button></div>;
}

function fieldsFor(module: "bookings" | "expenses" | "assets" | "transfers", bookings: Booking[], campaigns: AdCampaign[], customCategories: CustomCategory[]): FieldSpec[] {
  if (module === "bookings") return [
    { section: "الزبون والمناسبة", key: "client_name", label: "اسم الزبون", type: "text", required: true }, { key: "phone", label: "رقم الهاتف", type: "text" },
    { key: "venue", label: "مكان المناسبة", type: "text" },
    { key: "event_date", label: "تاريخ المناسبة", type: "date", required: true }, { section: "القيمة والعربون", key: "booking_value", label: "قيمة الحجز (د.ل)", type: "number", required: true, min: 0, step: 0.01 },
    { key: "deposit_amount", label: "العربون المتفق عليه (د.ل)", type: "number", min: 0, step: 0.01 },
    { key: "deposit_date", label: "تاريخ دفع العربون", type: "date" },
    { section: "التكاليف", key: "transport_cost", label: "تكلفة التوصيل والنقل (د.ل)", type: "number", min: 0, step: 0.01 },
    { key: "printing_cost", label: "تكلفة الطباعة (د.ل)", type: "number", min: 0, step: 0.01 },
    { key: "additional_cost", label: "تكاليف إضافية (د.ل)", type: "number", min: 0, step: 0.01 },
    { section: "التفاصيل والحالة", key: "booking_items", label: "تفاصيل الحجز", type: "textarea" },
    { key: "status", label: "حالة الحجز", type: "select", required: true, options: ["Pending", "Confirmed", "Completed", "Cancelled"] },
    { key: "notes", label: "ملاحظات", type: "textarea" },
  ];
  if (module === "expenses") return [
    { key: "expense_date", label: "التاريخ", type: "date", required: true }, { key: "expense_type", label: "نوع المصروف", type: "select", required: true, options: [...expenseTypes, ...customCategories.filter(item=>item.group_key==="expense_type").map(item=>item.name)] },
    { key: "description", label: "وصف المصروف", type: "text", required: true }, { key: "amount", label: "المبلغ (د.ل)", type: "number", required: true, min: 0, step: 0.01 },
    { key: "cash_paid", label: "المدفوع نقداً", type: "number", min: 0, step: 0.01 },
    { key: "card_paid", label: "المدفوع بالبطاقة", type: "number", min: 0, step: 0.01 },
    { key: "bank_paid", label: "المدفوع بالتحويل", type: "number", min: 0, step: 0.01 },
    { key: "linked_booking_id", label: "مرتبط بحجز (اختياري)", type: "select", options: ["", ...bookings.map((item) => `${item.id}::${item.client_name} · ${item.event_date}`)] },
    { key: "ad_campaign_id", label: "حملة إعلانية (اختياري)", type: "select", options: ["", ...campaigns.map((item) => `${item.id}::${item.name}`)] },
    { key: "notes", label: "ملاحظات", type: "textarea" },
  ];
  if (module === "assets") return [
    { key: "name", label: "اسم الأصل", type: "text", required: true }, { key: "category", label: "الفئة", type: "select", required: true, options: [...assetCategories, ...customCategories.filter(item=>item.group_key==="asset_category").map(item=>item.name)] },
    { key: "quantity", label: "الكمية", type: "number", required: true, min: 1, step: 1 }, { key: "unit_cost", label: "تكلفة الوحدة (د.ل)", type: "number", required: true, min: 0, step: 0.01 },
    { key: "purchase_date", label: "تاريخ الشراء", type: "date", required: true },
    { key: "cash_paid", label: "المدفوع نقداً", type: "number", min: 0, step: 0.01 },
    { key: "card_paid", label: "المدفوع بالبطاقة", type: "number", min: 0, step: 0.01 },
    { key: "bank_paid", label: "المدفوع بالتحويل", type: "number", min: 0, step: 0.01 },
    { key: "status", label: "الحالة", type: "select", required: true, options: ["Available", "Rented", "Maintenance", "Damaged", "Retired"] },
    { key: "rental_count", label: "عدد مرات التأجير", type: "number", min: 0, step: 1 }, { key: "total_revenue", label: "إيرادات الأصل (د.ل)", type: "number", min: 0, step: 0.01 },
    { key: "notes", label: "ملاحظات", type: "textarea" },
  ];
  return [
    { key: "transfer_date", label: "تاريخ الحركة", type: "date", required: true }, { key: "transfer_type", label: "نوع الحركة", type: "select", required: true, options: transferTypes },
    { key: "amount", label: "المبلغ (د.ل)", type: "number", required: true, min: 0, step: 0.01 }, { key: "notes", label: "ملاحظات", type: "textarea" },
  ];
}

function RecordModal({ module, row, bookings, campaigns, customCategories, saving, onClose, onSave }: {
  module: "bookings" | "expenses" | "assets" | "transfers"; row?: RecordRow; bookings: Booking[]; campaigns: AdCampaign[]; customCategories: CustomCategory[]; saving: boolean; onClose: () => void; onSave: (form: Record<string, string>) => Promise<boolean>;
}) {
  const fields = fieldsFor(module, bookings, campaigns, customCategories);
  const record = row as unknown as Record<string, unknown> | undefined;
  const defaultDate = new Date().toISOString().slice(0, 10);
  const initial = Object.fromEntries(fields.map((field) => {
    const value = record?.[field.key];
    if (field.type === "date") return [field.key, typeof value === "string" ? value.slice(0, 10) : defaultDate];
    if (field.key === "status" && value == null) return [field.key, module === "bookings" ? "Pending" : "Available"];
    if (field.key === "quantity" && value == null) return [field.key, "1"];
    if (field.type === "select" && value == null) return [field.key, ""];
    if (field.type === "number") return [field.key, value == null ? "0" : String(value)];
    if (field.key === "linked_booking_id" && value) { const linked = bookings.find((item) => item.id === value); return [field.key, linked ? `${linked.id}::${linked.client_name} · ${linked.event_date}` : ""]; }
    if (field.key === "ad_campaign_id" && value) { const campaign = campaigns.find((item) => item.id === value); return [field.key, campaign ? `${campaign.id}::${campaign.name}` : ""]; }
    return [field.key, typeof value === "string" ? value : ""];
  }));
  const [form, setForm] = useState<Record<string, string>>({
    ...initial,
    ad_campaign_id: module === "bookings" ? String(record?.ad_campaign_id || "") : initial.ad_campaign_id || "",
    ad_linked: record?.ad_campaign_id ? "true" : "false",
  });
  const [localError, setLocalError] = useState("");
  const [conflictWarning, setConflictWarning] = useState("");
  const title = row ? "تعديل السجل" : module === "bookings" ? "إضافة حجز جديد" : module === "expenses" ? "تسجيل مصروف" : module === "assets" ? "إضافة أصل للنشاط" : "تسجيل حركة مالية";
  const today = new Date().toISOString().slice(0, 10);
  const activeCampaigns = campaigns.filter((campaign) => campaign.status === "active" && campaign.starts_on <= today && (!campaign.ends_on || campaign.ends_on >= today));
  const chosenCampaign = campaigns.find((campaign) => campaign.id === form.ad_campaign_id);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLocalError("");
    const outgoing = { ...form };
    if (module === "expenses" && outgoing.linked_booking_id) outgoing.linked_booking_id = outgoing.linked_booking_id.split("::")[0];
    if (module === "expenses" && outgoing.ad_campaign_id) outgoing.ad_campaign_id = outgoing.ad_campaign_id.split("::")[0];
    if (module === "bookings") {
      outgoing.ad_campaign_id = outgoing.ad_linked === "true" ? outgoing.ad_campaign_id : "";
      if (outgoing.ad_linked === "true" && !outgoing.ad_campaign_id) { setLocalError("اختر الإعلان المرتبط بالحجز."); return; }
      if (chosenCampaign && !activeCampaigns.some((campaign) => campaign.id === chosenCampaign.id) && chosenCampaign.id !== record?.ad_campaign_id) { setLocalError("الإعلان المحدد غير نشط حالياً."); return; }
      const venue = (outgoing.venue || "").trim().toLocaleLowerCase();
      const conflicting = venue ? bookings.find((booking) => booking.id !== row?.id && booking.status !== "Cancelled" && booking.event_date === outgoing.event_date && (booking.venue || "").trim().toLocaleLowerCase() === venue && (booking.status !== "Pending" || !booking.hold_expires_at || new Date(booking.hold_expires_at).getTime() > Date.now())) : undefined;
      if (conflicting) {
        setConflictWarning(`يوجد حجز آخر في ${conflicting.venue} يوم ${formatDate(conflicting.event_date)}. يمكنك متابعة الحفظ أو الرجوع لتعديل الموعد أو المكان.`);
        return;
      }
    }
    if (module === "expenses" || module === "assets") {
      const total = module === "expenses" ? Number(outgoing.amount || 0) : Number(outgoing.quantity || 0) * Number(outgoing.unit_cost || 0);
      const paid = Number(outgoing.cash_paid || 0) + Number(outgoing.card_paid || 0) + Number(outgoing.bank_paid || 0);
      if (paid > total + 0.001) { setLocalError("المدفوع لا يمكن أن يتجاوز إجمالي التكلفة."); return; }
      if (paid === 0 && total > 0) outgoing.cash_paid = String(total);
    }
    setConflictWarning("");
    await onSave(outgoing);
  }
  async function saveDespiteConflict() {
    const outgoing = { ...form, ad_campaign_id: form.ad_linked === "true" ? form.ad_campaign_id : "" };
    setConflictWarning("");
    await onSave(outgoing);
  }
  return <Dialog title={title} onClose={onClose}>
    <form onSubmit={submit}>
      {module === "bookings" && <div className="mb-4 rounded-lg border border-dashboard-line bg-dashboard-soft/60 p-3">
        <label className="flex items-center gap-2 text-sm font-medium text-dashboard-ink"><input type="checkbox" checked={form.ad_linked === "true"} onChange={(event) => setForm({ ...form, ad_linked: event.target.checked ? "true" : "false", ad_campaign_id: event.target.checked ? form.ad_campaign_id : "" })} />مرتبط بإعلان</label>
        {form.ad_linked === "true" && <label className="mt-3 grid gap-1 text-[13px] text-dashboard-muted">الإعلان النشط<select value={form.ad_campaign_id || ""} onChange={(event) => setForm({ ...form, ad_campaign_id: event.target.value })}><option value="">اختر إعلاناً نشطاً</option>{activeCampaigns.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name} · {campaign.platform}</option>)}{chosenCampaign && !activeCampaigns.some((campaign) => campaign.id === chosenCampaign.id) && <option value={chosenCampaign.id}>{chosenCampaign.name} · من حملة قديمة</option>}</select>{!activeCampaigns.length && <small>لا توجد حملات نشطة حالياً.</small>}</label>}
      </div>}
      <div className="modal-fields">{fields.map((field) => <Fragment key={field.key}>{field.section && <h3 className="wide-field form-section">{field.section}</h3>}<label className={field.type === "textarea" ? "wide-field" : ""}><span className={field.required ? "required" : ""}>{field.label}</span>{field.type === "select" ? <select required={field.required} value={form[field.key] || ""} onChange={(e) => setForm({ ...form, [field.key]: e.target.value })}><option value="">{field.required ? "اختر من القائمة" : "— اختياري —"}</option>{field.options?.filter((option) => option !== "").map((option) => <option key={option} value={option}>{field.key === "linked_booking_id" || field.key === "ad_campaign_id" ? option.split("::")[1] : displayLabel(option)}</option>)}</select> : field.type === "textarea" ? <textarea rows={3} value={form[field.key] || ""} onChange={(e) => setForm({ ...form, [field.key]: e.target.value })} /> : <input type={field.type} required={field.required} min={field.min} step={field.step} value={form[field.key] ?? ""} onChange={(e) => setForm({ ...form, [field.key]: e.target.value })} />}</label></Fragment>)}</div>
      {conflictWarning && <div className="form-error" role="alert"><p>{conflictWarning}</p><button type="button" className="primary-button mt-2" onClick={saveDespiteConflict}>حفظ الحجز رغم التعارض</button></div>}
      {localError && <p className="form-error" role="alert">{localError}</p>}<div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>إلغاء</button><button className="primary-button" disabled={saving}>{saving ? <LoaderCircle className="spin" size={17} /> : <Check size={17} />}{row ? "حفظ التعديل" : "حفظ السجل"}</button></div>
    </form>
  </Dialog>;
}

function downloadCsv(rows: ReturnType<typeof monthlySeries>) {
  const content = ["Month,Revenue,Expenses,Profit", ...rows.map((row) => `${row.fullMonth},${row.revenue},${row.expenses},${row.profit}`)].join("\n");
  const blob = new Blob(["\ufeff", content], { type: "text/csv;charset=utf-8;" }); const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a"); anchor.href = href; anchor.download = "alhuda-monthly-report.csv"; anchor.click(); URL.revokeObjectURL(href);
}

