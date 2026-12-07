"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, ArrowDownLeft, ArrowLeft, ArrowRightLeft, Boxes, BriefcaseBusiness,
  CalendarDays, Check, ChevronDown, CircleDollarSign, Clock3, CreditCard, Download, FileChartColumnIncreasing,
  LayoutDashboard, LoaderCircle, LogOut, Plus, Search, Settings2, ShoppingBag, SlidersHorizontal,
  Sparkles, TrendingUp, Wallet, X,
} from "lucide-react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from "recharts";
import { assetCategories, expenseTypes, transferTypes, type Asset, type Booking, type Expense, type Settings, type Transfer } from "@/lib/types";
import { assetCost, bookingCollected, currency, formatDate, monthlySeries, number, summarize } from "@/lib/calculations";
import { createClient } from "@/lib/supabase/client";

type ModuleKey = "dashboard" | "bookings" | "expenses" | "assets" | "transfers" | "reports" | "settings";
type FieldType = "text" | "date" | "number" | "select" | "textarea";
type FieldSpec = { key: string; label: string; type: FieldType; required?: boolean; options?: readonly string[] | string[]; min?: number; step?: number };
type RecordRow = Booking | Expense | Asset | Transfer;

const navigation: { key: ModuleKey; title: string; subtitle: string; icon: typeof LayoutDashboard }[] = [
  { key: "dashboard", title: "نظرة عامة", subtitle: "Dashboard", icon: LayoutDashboard },
  { key: "bookings", title: "الحجوزات", subtitle: "Bookings", icon: CalendarDays },
  { key: "expenses", title: "المصاريف", subtitle: "Expenses", icon: CreditCard },
  { key: "assets", title: "الأصول", subtitle: "Assets", icon: Boxes },
  { key: "transfers", title: "التحويلات", subtitle: "Transfers", icon: ArrowRightLeft },
  { key: "reports", title: "التقارير", subtitle: "Reports", icon: FileChartColumnIncreasing },
];
const tableFor = { bookings: "bookings", expenses: "expenses", assets: "assets", transfers: "transfers" } as const;
const prettyModule: Record<ModuleKey, string> = {
  dashboard: "نظرة عامة", bookings: "الحجوزات", expenses: "المصاريف", assets: "الأصول", transfers: "التحويلات", reports: "التقارير", settings: "الإعدادات",
};
const currencyTick = (value: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 0 }).format(value);

export function AppShell({ email }: { email: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [active, setActive] = useState<ModuleKey>("dashboard");
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [workspaceId, setWorkspaceId] = useState("");
  const [workspaceName, setWorkspaceName] = useState("مساحة العمل");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [modal, setModal] = useState<{ module: Exclude<ModuleKey, "dashboard" | "reports" | "settings">; row?: RecordRow } | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    const [memberResult, bookingResult, expenseResult, assetResult, transferResult] = await Promise.all([
      supabase.from("workspace_members").select("workspace_id, workspaces(name)").limit(1).maybeSingle(),
      supabase.from("bookings").select("*").order("event_date", { ascending: false }).limit(1000),
      supabase.from("expenses").select("*").order("expense_date", { ascending: false }).limit(1000),
      supabase.from("assets").select("*").order("purchase_date", { ascending: false }).limit(1000),
      supabase.from("transfers").select("*").order("transfer_date", { ascending: false }).limit(1000),
    ]);
    const failure = [memberResult.error, bookingResult.error, expenseResult.error, assetResult.error, transferResult.error].find(Boolean);
    if (failure) { setError(failure.message); setLoading(false); return; }
    const member = memberResult.data as unknown as { workspace_id: string; workspaces: { name: string } | null } | null;
    if (!member?.workspace_id) { setError("لم يتم العثور على مساحة عمل لهذا الحساب. راجع إعداد قاعدة البيانات في README."); setLoading(false); return; }
    const id = member.workspace_id;
    setWorkspaceId(id); setWorkspaceName(member.workspaces?.name || "مساحة العمل");
    setBookings((bookingResult.data || []) as Booking[]);
    setExpenses((expenseResult.data || []) as Expense[]);
    setAssets((assetResult.data || []) as Asset[]);
    setTransfers((transferResult.data || []) as Transfer[]);
    const settingResult = await supabase.from("business_settings").select("workspace_id, opening_cash, opening_bank").eq("workspace_id", id).maybeSingle();
    if (settingResult.error) setError(settingResult.error.message);
    else if (settingResult.data) setSettings(settingResult.data as Settings);
    else {
      const initial = { workspace_id: id, opening_cash: 0, opening_bank: 0 };
      const created = await supabase.from("business_settings").insert(initial as never).select().single();
      if (created.error) setError(created.error.message);
      else setSettings(created.data as Settings);
    }
    setLoading(false);
  }, [supabase]);

  useEffect(() => { const timer = window.setTimeout(() => { void refresh(); }, 0); return () => window.clearTimeout(timer); }, [refresh]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(""), 2800); return () => clearTimeout(timer); }, [toast]);

  const stats = useMemo(() => summarize(bookings, expenses, assets, transfers, settings), [bookings, expenses, assets, transfers, settings]);
  const monthly = useMemo(() => monthlySeries(bookings, expenses, new Date(new Date().getFullYear(), new Date().getMonth() - 11, 1), 12), [bookings, expenses]);

  async function signOut() {
    await supabase.auth.signOut(); window.location.reload();
  }

  async function saveRecord(module: Exclude<ModuleKey, "dashboard" | "reports" | "settings">, rowId: string | undefined, form: Record<string, string>) {
    setSaving(true); setError("");
    const schema = fieldsFor(module, bookings);
    const payload: Record<string, unknown> = { workspace_id: workspaceId };
    for (const field of schema) {
      const raw = form[field.key] ?? "";
      payload[field.key] = field.type === "number" ? (raw === "" ? 0 : Number(raw)) : raw.trim() === "" ? null : raw.trim();
    }
    if (module === "bookings") payload.phone = form.phone.trim() || null;
    const table = tableFor[module];
    const result = rowId
      ? await supabase.from(table).update(payload as never).eq("id", rowId).eq("workspace_id", workspaceId)
      : await supabase.from(table).insert(payload as never);
    if (result.error) { setError(result.error.message); setSaving(false); return false; }
    await refresh(); setSaving(false); setModal(null); setToast(rowId ? "تم تحديث السجل" : "تمت إضافة السجل"); return true;
  }

  async function removeRecord(module: Exclude<ModuleKey, "dashboard" | "reports" | "settings">, id: string) {
    if (!window.confirm("هل تريد حذف هذا السجل؟ لا يمكن التراجع عن الحذف.")) return;
    const { error: removeError } = await supabase.from(tableFor[module]).delete().eq("id", id).eq("workspace_id", workspaceId);
    if (removeError) setError(removeError.message); else { await refresh(); setToast("تم حذف السجل"); }
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError("");
    const form = new FormData(event.currentTarget);
    const values = { workspace_id: workspaceId, opening_cash: Number(form.get("opening_cash") || 0), opening_bank: Number(form.get("opening_bank") || 0) };
    const { data, error: updateError } = await supabase.from("business_settings").upsert(values as never, { onConflict: "workspace_id" }).select().single();
    if (updateError) setError(updateError.message); else { setSettings(data as Settings); setToast("تم حفظ الأرصدة الافتتاحية"); }
    setSaving(false);
  }

  const pageTitle = active === "dashboard" ? "نظرة عامة" : prettyModule[active];
  const activeNav = navigation.find((item) => item.key === active);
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
        <div className="side-brand"><div className="brand-mark">ه</div><div><strong>الهُدى</strong><small>إدارة الأعمال</small></div><span className="brand-beta">BETA</span></div>
        <button className="workspace-switch"><span className="workspace-avatar">{workspaceName.slice(0, 1)}</span><span className="workspace-text"><b>{workspaceName}</b><small>مساحة العمل</small></span><ChevronDown size={16} /></button>
        <p className="nav-label">القائمة الرئيسية</p>
        <nav className="main-nav" aria-label="التنقل الرئيسي">
          {navigation.map(({ key, title, subtitle, icon: Icon }) => <button key={key} className={`nav-item ${active === key ? "active" : ""}`} onClick={() => { setActive(key); setFilter("All"); setQuery(""); }}><Icon size={19} strokeWidth={1.8} /><span>{title}</span><small>{subtitle}</small>{active === key && <i />}</button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="side-tip"><div><Sparkles size={16} /> تلميحة سريعة</div><p>حدّث حالة الحجز بعد المناسبة حتى تظهر إيراداته في تقاريرك.</p></div>
          <button className={`nav-item ${active === "settings" ? "active" : ""}`} onClick={() => setActive("settings")}><Settings2 size={18} /><span>الإعدادات</span><small>Settings</small></button>
          <button className="profile-card" onClick={signOut}><span className="profile-avatar">{email.slice(0, 1).toUpperCase()}</span><span><b>{email.split("@")[0]}</b><small>{email}</small></span><LogOut size={17} /></button>
        </div>
      </aside>

      <main className="main-content" dir="rtl">
        <header className="topbar">
          <div className="breadcrumb"><span>الهُدى</span><span className="slash">/</span><b>{pageTitle}</b>{activeNav && <small>{activeNav.subtitle}</small>}</div>
          <div className="top-actions"><span className="today-pill"><CalendarDays size={15} />{new Intl.DateTimeFormat("ar-LY", { day: "numeric", month: "long", year: "numeric" }).format(new Date())}</span><button className="avatar-small" title={email}>{email.slice(0, 1).toUpperCase()}</button></div>
        </header>
        <div className="page-wrap">
          {error && <div className="error-banner"><span>{error}</span><button onClick={() => setError("")} aria-label="إغلاق"><X size={17} /></button></div>}
          {loading ? <div className="loading-state"><LoaderCircle className="spin" size={28} /><span>جارٍ تحميل بيانات مساحة عملك…</span></div> : <>
            {active === "dashboard" && <Dashboard stats={stats} bookings={bookings} expenses={expenses} assets={assets} transfers={transfers} monthly={monthly} onOpen={(key) => setActive(key)} />}
            {active === "reports" && <Reports monthly={monthly} bookings={bookings} expenses={expenses} />}
            {active === "settings" && <SettingsPage settings={settings} onSave={saveSettings} saving={saving} />}
            {["bookings", "expenses", "assets", "transfers"].includes(active) && <RecordsPage
              module={active as "bookings" | "expenses" | "assets" | "transfers"} rows={filteredRows} query={query} setQuery={setQuery}
              filter={filter} setFilter={setFilter} onAdd={() => setModal({ module: active as Exclude<ModuleKey, "dashboard" | "reports" | "settings"> })}
              onEdit={(row) => setModal({ module: active as Exclude<ModuleKey, "dashboard" | "reports" | "settings">, row })}
              onDelete={(id) => void removeRecord(active as Exclude<ModuleKey, "dashboard" | "reports" | "settings">, id)} />}
          </>}
        </div>
      </main>
      {modal && <RecordModal module={modal.module} row={modal.row} bookings={bookings} saving={saving} onClose={() => setModal(null)} onSave={(form) => saveRecord(modal.module, modal.row?.id, form)} />}
      {toast && <div className="toast"><Check size={17} />{toast}</div>}
    </div>
  );
}

type Summary = ReturnType<typeof summarize>;
function Dashboard({ stats, bookings, expenses, assets, transfers, monthly, onOpen }: { stats: Summary; bookings: Booking[]; expenses: Expense[]; assets: Asset[]; transfers: Transfer[]; monthly: ReturnType<typeof monthlySeries>; onOpen: (key: ModuleKey) => void }) {
  const today = localDateKey(new Date());
  const upcoming = [...bookings]
    .filter((item) => item.status !== "Cancelled" && item.event_date >= today)
    .sort((a, b) => a.event_date.localeCompare(b.event_date))
    .slice(0, 2);
  const activeBookings = bookings.filter((item) => item.status !== "Cancelled").length;
  const bookingProgress = activeBookings ? Math.round((stats.confirmedCount / activeBookings) * 100) : 0;

  // Finebank's demo card, goals, and bills map to Alhuda's real balance and booking data.
  const recentActivity = [
    ...bookings.map((item) => ({ id: `booking-${item.id}`, title: item.client_name, detail: item.booking_items || "حجز", date: item.created_at.slice(0, 10), amount: bookingCollected(item), module: "bookings" as const, kind: "income" as const, icon: CalendarDays })),
    ...expenses.map((item) => ({ id: `expense-${item.id}`, title: item.description, detail: item.expense_type.split("/").pop()?.trim() || "مصروف", date: item.expense_date, amount: number(item.amount), module: "expenses" as const, kind: "expense" as const, icon: CircleDollarSign })),
    ...assets.map((item) => ({ id: `asset-${item.id}`, title: item.name, detail: "شراء أصل", date: item.purchase_date, amount: assetCost(item), module: "assets" as const, kind: "expense" as const, icon: Boxes })),
    ...transfers.map((item) => ({ id: `transfer-${item.id}`, title: transferLabel(item.transfer_type), detail: "تحويل مالي", date: item.transfer_date, amount: number(item.amount), module: "transfers" as const, kind: "transfer" as const, icon: ArrowRightLeft })),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);

  const expenseBreakdown = [
    { label: "تكاليف الحجوزات", amount: stats.bookingCosts },
    ...Object.entries(expenses.reduce<Record<string, number>>((totals, item) => {
      totals[item.expense_type] = (totals[item.expense_type] || 0) + number(item.amount);
      return totals;
    }, {})).map(([label, amount]) => ({ label: label.split("/").pop()?.trim() || label, amount })),
  ].filter((item) => item.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 6);

  const cardClass = "min-w-0 rounded-lg bg-white p-5 shadow-[0_20px_25px_rgba(76,103,100,0.10)]";
  const headingClass = "text-[15px] font-semibold text-dashboard-ink";
  const mutedClass = "text-xs text-dashboard-muted";

  return <div className="dashboard-layout" dir="rtl">
    <section className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-3">
      <article className={`${cardClass} min-h-[228px]`}>
        <div className="mb-5 flex items-center justify-between gap-4"><div><h2 className={headingClass}>إجمالي السيولة</h2><p className={`${mutedClass} mt-1`}>Total balance</p></div><button className="flex items-center gap-1 rounded-md px-3 py-2 text-xs font-medium text-dashboard-accent transition hover:bg-dashboard-soft" onClick={() => onOpen("settings")}><SlidersHorizontal size={14} />تعديل الرصيد</button></div>
        <strong className="block text-[30px] font-bold tracking-tight text-dashboard-ink">{currency(stats.liquidity)}</strong>
        <div className="mt-6 grid grid-cols-2 gap-3">
          <div className="rounded-lg bg-dashboard-soft p-3"><div className="mb-2 flex items-center gap-2 text-xs text-dashboard-muted"><Wallet size={15} /> كاش</div><strong className="text-sm font-semibold text-dashboard-ink">{currency(stats.cash)}</strong></div>
          <div className="rounded-lg bg-dashboard-soft p-3"><div className="mb-2 flex items-center gap-2 text-xs text-dashboard-muted"><CreditCard size={15} /> مصرف</div><strong className="text-sm font-semibold text-dashboard-ink">{currency(stats.bank)}</strong></div>
        </div>
      </article>

      <article className={`${cardClass} min-h-[228px]`}>
        <div className="mb-5 flex items-center justify-between"><div><h2 className={headingClass}>حالة الحجوزات</h2><p className={`${mutedClass} mt-1`}>Booking progress</p></div><button aria-label="فتح الحجوزات" className="grid size-9 place-items-center rounded-md bg-dashboard-soft text-dashboard-accent transition hover:bg-dashboard-accent/15" onClick={() => onOpen("bookings")}><CalendarDays size={17} /></button></div>
        <div className="flex items-center justify-between gap-5">
          <div><p className={mutedClass}>حجوزات مؤكدة</p><strong className="mt-1 block text-3xl font-bold text-dashboard-ink">{stats.confirmedCount}<span className="mr-2 text-sm font-normal text-dashboard-muted">/ {activeBookings}</span></strong><p className="mt-3 text-sm font-medium text-dashboard-ink">{currency(stats.remaining)} <span className="text-xs font-normal text-dashboard-muted">متبقي للتحصيل</span></p></div>
          <div className="grid size-24 shrink-0 place-items-center rounded-full p-2" style={{ background: `conic-gradient(#299d91 ${bookingProgress}%, #e8e8e8 ${bookingProgress}% 100%)` }}><div className="grid size-full place-items-center rounded-full bg-white"><strong className="text-lg font-semibold text-dashboard-accent">{bookingProgress}%</strong></div></div>
        </div>
        <p className="mt-4 border-t border-dashboard-line pt-3 text-xs text-dashboard-muted">{currency(stats.revenue)} إيرادات محصلة · {stats.bookingCount} حجز إجمالاً</p>
      </article>

      <article className={`${cardClass} min-h-[228px]`}>
        <div className="mb-4 flex items-center justify-between"><div><h2 className={headingClass}>الحجوزات القادمة</h2><p className={`${mutedClass} mt-1`}>Upcoming bookings</p></div><button className="text-xs font-medium text-dashboard-muted transition hover:text-dashboard-accent" onClick={() => onOpen("bookings")}>عرض الكل <ArrowLeft className="mr-1 inline" size={14} /></button></div>
        {upcoming.length ? <div className="divide-y divide-dashboard-line">{upcoming.map((booking) => <button key={booking.id} className="flex w-full items-center gap-3 py-3 text-right transition hover:bg-dashboard-soft/70" onClick={() => onOpen("bookings")}>
          <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-dashboard-soft text-center text-[10px] font-semibold leading-tight text-dashboard-accent">{new Intl.DateTimeFormat("ar-LY", { day: "numeric", month: "short" }).format(new Date(`${booking.event_date}T12:00:00`))}</span>
          <span className="min-w-0 flex-1"><strong className="block truncate text-sm font-semibold text-dashboard-ink">{booking.client_name}</strong><small className="mt-1 block truncate text-xs text-dashboard-muted">{booking.booking_items || "حجز جديد"} · {formatDate(booking.event_date)}</small></span>
          <span className="shrink-0 text-xs font-semibold text-dashboard-ink">{currency(number(booking.booking_value))}</span>
        </button>)}</div> : <div className="grid min-h-28 place-items-center text-center"><div><CalendarDays className="mx-auto mb-2 text-dashboard-muted" size={20} /><p className="text-sm font-medium text-dashboard-ink">لا توجد حجوزات قادمة</p><button className="mt-1 text-xs font-medium text-dashboard-accent" onClick={() => onOpen("bookings")}>أضف حجزاً جديداً</button></div></div>}
      </article>
    </section>

    <section className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(300px,352px)_minmax(0,1fr)]">
      <article className={cardClass}>
        <div className="mb-3 flex items-center justify-between"><div><h2 className={headingClass}>أحدث الحركات</h2><p className={`${mutedClass} mt-1`}>Recent transactions</p></div><button className="text-xs font-medium text-dashboard-muted transition hover:text-dashboard-accent" onClick={() => onOpen("reports")}>عرض الكل <ArrowLeft className="mr-1 inline" size={14} /></button></div>
        {recentActivity.length ? <div className="divide-y divide-dashboard-line">{recentActivity.map((item) => { const Icon = item.icon; const amountClass = item.kind === "income" ? "text-dashboard-success" : item.kind === "expense" ? "text-dashboard-danger" : "text-dashboard-ink"; const sign = item.kind === "income" ? "+" : item.kind === "expense" ? "−" : ""; return <button key={item.id} className="flex w-full items-center gap-3 py-4 text-right transition hover:bg-dashboard-soft/60" onClick={() => onOpen(item.module)}>
          <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${item.kind === "income" ? "bg-dashboard-accent/10 text-dashboard-accent" : item.kind === "expense" ? "bg-dashboard-soft text-dashboard-muted" : "bg-dashboard-soft text-dashboard-accent"}`}><Icon size={18} /></span>
          <span className="min-w-0 flex-1"><strong className="block truncate text-sm font-semibold text-dashboard-ink">{item.title}</strong><small className="mt-1 block truncate text-xs text-dashboard-muted">{item.detail} · {formatDate(item.date)}</small></span>
          <strong className={`shrink-0 text-xs font-semibold ${amountClass}`}>{sign}{currency(item.amount)}</strong>
        </button>; })}</div> : <div className="grid min-h-60 place-items-center text-center"><div><Activity className="mx-auto mb-2 text-dashboard-muted" size={22} /><p className="text-sm font-medium text-dashboard-ink">لا توجد حركات مسجلة</p><p className="mt-1 text-xs text-dashboard-muted">ستظهر الحجوزات والمصاريف هنا.</p></div></div>}
      </article>

      <div className="grid min-w-0 gap-5">
        <article className={cardClass}>
          <div className="mb-3 flex items-center justify-between gap-3"><div><h2 className={headingClass}>أداء النشاط</h2><p className={`${mutedClass} mt-1`}>الإيرادات والمصاريف · آخر 12 شهراً</p></div><button className="shrink-0 text-xs font-medium text-dashboard-accent transition hover:underline" onClick={() => onOpen("reports")}>التقارير <ArrowLeft className="mr-1 inline" size={14} /></button></div>
          <div className="mb-3 flex items-center gap-5 text-xs text-dashboard-muted"><span className="flex items-center gap-2"><i className="size-2 rounded-sm bg-dashboard-accent" /> الإيرادات</span><span className="flex items-center gap-2"><i className="size-2 rounded-sm bg-dashboard-gray" /> المصاريف</span></div>
          <div className="h-[245px] w-full" dir="ltr"><ResponsiveContainer width="100%" height="100%"><BarChart data={monthly} margin={{ top: 12, right: 0, left: 0, bottom: 0 }} barGap={5}><CartesianGrid stroke="#e8e8e8" vertical={false} /><XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "#878787", fontSize: 11 }} /><YAxis orientation="right" axisLine={false} tickLine={false} tick={{ fill: "#9f9f9f", fontSize: 10 }} tickFormatter={currencyTick} width={40} /><Tooltip formatter={(value) => currency(Number(value))} contentStyle={{ border: "1px solid #e8e8e8", borderRadius: 8, fontSize: 12 }} /><Bar dataKey="revenue" name="الإيرادات" fill="#299d91" radius={[4, 4, 0, 0]} /><Bar dataKey="expenses" name="المصاريف" fill="#d1d1d1" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>
        </article>

        <article className={cardClass}>
          <div className="mb-4 flex items-center justify-between"><div><h2 className={headingClass}>توزيع المصاريف</h2><p className={`${mutedClass} mt-1`}>Expense breakdown</p></div><button className="text-xs font-medium text-dashboard-accent transition hover:underline" onClick={() => onOpen("expenses")}>كل المصاريف <ArrowLeft className="mr-1 inline" size={14} /></button></div>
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

function transferLabel(value: Transfer["transfer_type"]) {
  const labels: Record<Transfer["transfer_type"], string> = {
    "Cash to Bank": "إيداع كاش في المصرف",
    "Bank to Cash": "سحب من المصرف للكاش",
    "Owner Withdrawal (Cash)": "سحب من المالك · كاش",
    "Capital Injection (Cash)": "إضافة رأس مال · كاش",
    "Owner Withdrawal (Bank)": "سحب من المالك · مصرف",
    "Capital Injection (Bank)": "إضافة رأس مال · مصرف",
  };
  return labels[value];
}

function Reports({ monthly, bookings, expenses }: { monthly: ReturnType<typeof monthlySeries>; bookings: Booking[]; expenses: Expense[] }) {
  const [period, setPeriod] = useState("12");
  const data = monthly.slice(-Number(period));
  const rows = [...data].reverse();
  const periodRevenue = data.reduce((sum, row) => sum + row.revenue, 0);
  const periodProfit = data.reduce((sum, row) => sum + row.profit, 0);
  return <>
    <div className="welcome-row report-heading"><div><p className="eyebrow">تحليل مالي</p><h1>التقارير الشهرية</h1><p className="muted">الإيرادات حسب موعد المناسبة، والمصاريف حسب تاريخ تسجيلها.</p></div><select className="period-select" value={period} onChange={(e) => setPeriod(e.target.value)}><option value="6">آخر 6 أشهر</option><option value="12">آخر 12 شهراً</option></select></div>
    <div className="summary-grid report-metrics"><Metric title="إيرادات الفترة" value={currency(periodRevenue)} icon={TrendingUp} tone="mint" /><Metric title="مصاريف الفترة" value={currency(data.reduce((s, r) => s + r.expenses, 0))} icon={ArrowDownLeft} tone="amber" /><Metric title="صافي الربح" value={currency(periodProfit)} icon={Activity} tone="blue" /><Metric title="هامش الربح" value={`${periodRevenue ? (periodProfit / periodRevenue * 100).toFixed(1) : "0.0"}%`} icon={FileChartColumnIncreasing} tone="rose" /></div>
    <article className="panel report-chart"><div className="panel-head"><div><h2>الإيرادات والمصاريف</h2><small>Monthly revenue and expenses · LYD</small></div><span className="report-info">{bookings.length} حجز · {expenses.length} مصروف</span></div><div className="chart-area tall"><ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{ top: 10, right: 0, left: 0, bottom: 0 }} barGap={5}><CartesianGrid stroke="#edf0ee" vertical={false} /><XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "#929a96", fontSize: 11 }} /><YAxis orientation="right" axisLine={false} tickLine={false} tick={{ fill: "#929a96", fontSize: 10 }} tickFormatter={currencyTick} width={36} /><Tooltip formatter={(value) => currency(Number(value))} contentStyle={{ border: "1px solid #e8ece9", borderRadius: 12, fontSize: 12 }} /><Bar dataKey="revenue" name="الإيرادات" fill="#267d72" radius={[5, 5, 0, 0]} /><Bar dataKey="expenses" name="المصاريف" fill="#edaa72" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div></article>
    <article className="panel table-panel report-table"><div className="panel-head"><div><h2>تفاصيل الشهور</h2><small>Monthly breakdown</small></div><button className="icon-button" title="تنزيل CSV" onClick={() => downloadCsv(rows)}><Download size={16} /></button></div><div className="table-scroll"><table><thead><tr><th>الشهر</th><th>الإيرادات</th><th>المصاريف</th><th>صافي الربح</th><th>الهامش</th></tr></thead><tbody>{rows.map((row) => <tr key={row.fullMonth}><td>{new Date(`${row.fullMonth}-01T12:00:00`).toLocaleDateString("ar-LY", { month: "long", year: "numeric" })}</td><td>{currency(row.revenue)}</td><td>{currency(row.expenses)}</td><td className={row.profit < 0 ? "negative" : "strong-cell"}>{currency(row.profit)}</td><td>{row.revenue ? `${(row.profit / row.revenue * 100).toFixed(1)}%` : "—"}</td></tr>)}</tbody></table></div></article>
  </>;
}

function Metric({ title, value, icon: Icon, tone }: { title: string; value: string; icon: typeof Wallet; tone: string }) {
  return <article className="summary-card report-metric-card"><div className={`metric-icon ${tone}`}><Icon size={19} /></div><p>{title}</p><strong className="metric-value">{value}</strong></article>;
}

function RecordsPage({ module, rows, query, setQuery, filter, setFilter, onAdd, onEdit, onDelete }: {
  module: "bookings" | "expenses" | "assets" | "transfers"; rows: RecordRow[]; query: string; setQuery: (value: string) => void;
  filter: string; setFilter: (value: string) => void; onAdd: () => void; onEdit: (row: RecordRow) => void; onDelete: (id: string) => void;
}) {
  const title: Record<string, string> = { bookings: "سجل الحجوزات", expenses: "سجل المصاريف", assets: "الأصول والمعدات", transfers: "سجل التحويلات" };
  const english: Record<string, string> = { bookings: "Bookings ledger", expenses: "Expense ledger", assets: "Assets register", transfers: "Transfers ledger" };
  const descriptions: Record<string, string> = { bookings: "تابع تفاصيل العملاء والمواعيد والدفعات والتكاليف.", expenses: "سجّل المصاريف العامة غير المرتبطة بتكلفة حجز.", assets: "تابع مشتريات النشاط والإيرادات الناتجة عن تأجيرها.", transfers: "سجّل حركة السيولة بين الصندوق والمصرف والسحوبات." };
  const statuses = module === "bookings" ? ["All", "Pending", "Confirmed", "Completed", "Cancelled"] : module === "assets" ? ["All", "Available", "Rented", "Maintenance", "Damaged", "Retired"] : [];
  const columns = columnsFor(module);
  return <>
    <div className="welcome-row records-heading"><div><p className="eyebrow">{english[module]}</p><h1>{title[module]}</h1><p className="muted">{descriptions[module]}</p></div><button className="primary-button" onClick={onAdd}><Plus size={18} /> {module === "bookings" ? "إضافة حجز" : module === "expenses" ? "تسجيل مصروف" : module === "assets" ? "إضافة أصل" : "تسجيل تحويل"}</button></div>
    <section className="panel records-panel"><div className="records-toolbar"><div className="search-box"><Search size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث في السجلات…" /></div><div className="toolbar-right">{statuses.length > 0 && <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="تصفية حسب الحالة">{statuses.map((value) => <option key={value} value={value}>{value === "All" ? "كل الحالات" : value}</option>)}</select>}<span className="rows-count">{rows.length} سجل</span></div></div>
      {rows.length ? <div className="table-scroll"><table className="records-table"><thead><tr>{columns.map((column) => <th key={column.key}>{column.label}</th>)}<th>إجراءات</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}>{columns.map((column) => <td key={column.key}>{renderCell(row, column.key)}</td>)}<td><div className="row-actions"><button onClick={() => onEdit(row)} title="تعديل"><SlidersHorizontal size={15} /></button><button onClick={() => onDelete(row.id)} title="حذف" className="delete-action"><X size={15} /></button></div></td></tr>)}</tbody></table></div> : <EmptyState title={query ? "لا توجد نتائج مطابقة" : "لا توجد سجلات بعد"} text={query ? "جرّب كلمة بحث أخرى." : "ابدأ بإضافة أول سجل إلى هذا القسم."} onClick={onAdd} button={module === "bookings" ? "إضافة حجز" : "إضافة سجل"} />}
      <div className="table-footer"><span>تعرض البيانات المحفوظة في مساحة عملك فقط.</span><span>{rows.length} من {rows.length} سجل</span></div>
    </section>
  </>;
}

type Column = { key: string; label: string };
function columnsFor(module: "bookings" | "expenses" | "assets" | "transfers"): Column[] {
  if (module === "bookings") return [{ key: "client_name", label: "العميل" }, { key: "event_date", label: "موعد المناسبة" }, { key: "booking_value", label: "قيمة الحجز" }, { key: "deposit_amount", label: "العربون" }, { key: "collected", label: "المحصّل" }, { key: "remaining", label: "المتبقي" }, { key: "status", label: "الحالة" }];
  if (module === "expenses") return [{ key: "expense_date", label: "التاريخ" }, { key: "expense_type", label: "التصنيف" }, { key: "description", label: "الوصف" }, { key: "amount", label: "المبلغ" }, { key: "payment_method", label: "طريقة الدفع" }];
  if (module === "assets") return [{ key: "name", label: "الأصل" }, { key: "category", label: "الفئة" }, { key: "quantity", label: "الكمية" }, { key: "unit_cost", label: "تكلفة الوحدة" }, { key: "total_cost", label: "إجمالي التكلفة" }, { key: "total_revenue", label: "إيرادات الأصل" }, { key: "status", label: "الحالة" }];
  return [{ key: "transfer_date", label: "التاريخ" }, { key: "transfer_type", label: "نوع الحركة" }, { key: "amount", label: "المبلغ" }, { key: "notes", label: "ملاحظات" }];
}

function renderCell(row: RecordRow, key: string) {
  const record = row as unknown as Record<string, unknown>;
  if (key === "status") return <StatusBadge value={String(record[key] || "Pending")} />;
  if (key.endsWith("date")) return <span className="date-cell">{formatDate(String(record[key] || ""))}</span>;
  if (key === "booking_value" || key === "deposit_amount" || key === "amount" || key === "unit_cost" || key === "total_revenue") return <span className="strong-cell">{currency(number(record[key]))}</span>;
  if (key === "collected") return <span className="strong-cell">{currency(bookingCollected(row as Booking))}</span>;
  if (key === "remaining") return currency(Math.max(0, number((row as Booking).booking_value) - bookingCollected(row as Booking)));
  if (key === "total_cost") return currency(assetCost(row as Asset));
  if (key === "client_name" || key === "name") return <b>{String(record[key] || "—")}</b>;
  return <span>{String(record[key] || "—")}</span>;
}

function StatusBadge({ value }: { value: string }) {
  const normalized = value.toLowerCase();
  const className = normalized === "completed" || normalized === "available" ? "complete" : normalized === "confirmed" || normalized === "rented" ? "confirmed" : normalized === "cancelled" || normalized === "damaged" || normalized === "retired" ? "cancelled" : normalized === "maintenance" ? "pending" : "pending";
  const translated: Record<string, string> = { Pending: "قيد الانتظار", Confirmed: "مؤكد", Completed: "مكتمل", Cancelled: "ملغي", Available: "متاح", Rented: "مؤجر", Maintenance: "صيانة", Damaged: "تالف", Retired: "مستبعد" };
  return <span className={`status-badge ${className}`}><i />{translated[value] || value}</span>;
}

function SettingsPage({ settings, onSave, saving }: { settings: Settings | null; onSave: (event: FormEvent<HTMLFormElement>) => void; saving: boolean }) {
  return <>
    <div className="welcome-row"><div><p className="eyebrow">Workspace configuration</p><h1>إعدادات النشاط</h1><p className="muted">أدخل أرصدة الكاش والمصرف كما كانت عند بدء استخدام النظام.</p></div></div>
    <section className="panel settings-panel"><div className="settings-icon"><BriefcaseBusiness size={22} /></div><h2>الأرصدة الافتتاحية</h2><p>تُستخدم مع الحركات المسجّلة لحساب الرصيد الحالي. لا تدخل الأرصدة الافتتاحية ضمن الأرباح.</p><form onSubmit={onSave} className="settings-form"><label>رصيد الكاش الافتتاحي <span>LYD</span><input name="opening_cash" type="number" step="0.01" min="0" defaultValue={settings?.opening_cash ?? 0} required /></label><label>رصيد المصرف الافتتاحي <span>LYD</span><input name="opening_bank" type="number" step="0.01" min="0" defaultValue={settings?.opening_bank ?? 0} required /></label><button className="primary-button" disabled={saving}>{saving ? <LoaderCircle className="spin" size={17} /> : <Check size={17} />} حفظ التغييرات</button></form><div className="settings-note"><Sparkles size={17} /><span>الأصول تُسجّل كمشتريات رأسمالية: تقلّل السيولة ولا تدخل ضمن مصاريف الربح.</span></div></section>
  </>;
}

function EmptyState({ title, text, onClick, button }: { title: string; text: string; onClick: () => void; button: string }) {
  return <div className="empty-state"><div className="empty-icon"><CalendarDays size={22} /></div><h3>{title}</h3><p>{text}</p><button className="secondary-button" onClick={onClick}><Plus size={16} />{button}</button></div>;
}

function fieldsFor(module: "bookings" | "expenses" | "assets" | "transfers", bookings: Booking[]): FieldSpec[] {
  const method = ["Cash", "Bank"];
  if (module === "bookings") return [
    { key: "client_name", label: "اسم العميل", type: "text", required: true }, { key: "phone", label: "رقم الهاتف", type: "text" },
    { key: "event_date", label: "تاريخ المناسبة", type: "date", required: true }, { key: "booking_value", label: "قيمة الحجز (LYD)", type: "number", required: true, min: 0, step: 0.01 },
    { key: "booking_items", label: "تفاصيل الحجز", type: "textarea" }, { key: "deposit_amount", label: "العربون (LYD)", type: "number", min: 0, step: 0.01 },
    { key: "deposit_date", label: "تاريخ دفع العربون", type: "date" }, { key: "deposit_payment_method", label: "طريقة دفع العربون", type: "select", options: ["Cash", "Bank"] },
    { key: "balance_payment_method", label: "طريقة دفع الباقي", type: "select", options: ["Cash", "Bank"] },
    { key: "status", label: "حالة الحجز", type: "select", required: true, options: ["Pending", "Confirmed", "Completed", "Cancelled"] },
    { key: "transport_cost", label: "تكلفة النقل (LYD)", type: "number", min: 0, step: 0.01 }, { key: "printing_cost", label: "تكلفة الطباعة (LYD)", type: "number", min: 0, step: 0.01 },
    { key: "additional_cost", label: "مصاريف إضافية (LYD)", type: "number", min: 0, step: 0.01 }, { key: "cost_payment_method", label: "طريقة دفع تكاليف الحجز", type: "select", options: method },
    { key: "notes", label: "ملاحظات", type: "textarea" },
  ];
  if (module === "expenses") return [
    { key: "expense_date", label: "التاريخ", type: "date", required: true }, { key: "expense_type", label: "نوع المصروف", type: "select", required: true, options: expenseTypes },
    { key: "description", label: "وصف المصروف", type: "text", required: true }, { key: "amount", label: "المبلغ (LYD)", type: "number", required: true, min: 0, step: 0.01 },
    { key: "payment_method", label: "طريقة الدفع", type: "select", required: true, options: method },
    { key: "linked_booking_id", label: "مرتبط بحجز (اختياري)", type: "select", options: ["", ...bookings.map((item) => `${item.id}::${item.client_name} · ${item.event_date}`)] },
    { key: "notes", label: "ملاحظات", type: "textarea" },
  ];
  if (module === "assets") return [
    { key: "name", label: "اسم الأصل", type: "text", required: true }, { key: "category", label: "الفئة", type: "select", required: true, options: assetCategories },
    { key: "quantity", label: "الكمية", type: "number", required: true, min: 1, step: 1 }, { key: "unit_cost", label: "تكلفة الوحدة (LYD)", type: "number", required: true, min: 0, step: 0.01 },
    { key: "purchase_date", label: "تاريخ الشراء", type: "date", required: true }, { key: "payment_method", label: "طريقة الدفع", type: "select", required: true, options: method },
    { key: "status", label: "الحالة", type: "select", required: true, options: ["Available", "Rented", "Maintenance", "Damaged", "Retired"] },
    { key: "rental_count", label: "عدد مرات التأجير", type: "number", min: 0, step: 1 }, { key: "total_revenue", label: "إيرادات الأصل (LYD)", type: "number", min: 0, step: 0.01 },
    { key: "notes", label: "ملاحظات", type: "textarea" },
  ];
  return [
    { key: "transfer_date", label: "تاريخ الحركة", type: "date", required: true }, { key: "transfer_type", label: "نوع الحركة", type: "select", required: true, options: transferTypes },
    { key: "amount", label: "المبلغ (LYD)", type: "number", required: true, min: 0, step: 0.01 }, { key: "notes", label: "ملاحظات", type: "textarea" },
  ];
}

function RecordModal({ module, row, bookings, saving, onClose, onSave }: {
  module: "bookings" | "expenses" | "assets" | "transfers"; row?: RecordRow; bookings: Booking[]; saving: boolean; onClose: () => void; onSave: (form: Record<string, string>) => Promise<boolean>;
}) {
  const fields = fieldsFor(module, bookings);
  const record = row as unknown as Record<string, unknown> | undefined;
  const defaultDate = new Date().toISOString().slice(0, 10);
  const initial = Object.fromEntries(fields.map((field) => {
    const value = record?.[field.key];
    if (field.type === "date") return [field.key, typeof value === "string" ? value.slice(0, 10) : defaultDate];
    if (field.key === "status" && value == null) return [field.key, module === "bookings" ? "Confirmed" : "Available"];
    if (field.key === "quantity" && value == null) return [field.key, "1"];
    if (field.type === "number") return [field.key, value == null ? "0" : String(value)];
    if (field.key === "linked_booking_id" && value) { const linked = bookings.find((item) => item.id === value); return [field.key, linked ? `${linked.id}::${linked.client_name} · ${linked.event_date}` : ""]; }
    return [field.key, typeof value === "string" ? value : ""];
  }));
  const [form, setForm] = useState<Record<string, string>>(initial);
  const [localError, setLocalError] = useState("");
  const title = row ? "تعديل السجل" : module === "bookings" ? "إضافة حجز جديد" : module === "expenses" ? "تسجيل مصروف" : module === "assets" ? "إضافة أصل للنشاط" : "تسجيل حركة مالية";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLocalError("");
    const outgoing = { ...form };
    if (module === "expenses" && outgoing.linked_booking_id) outgoing.linked_booking_id = outgoing.linked_booking_id.split("::")[0];
    if (module === "bookings" && Number(outgoing.deposit_amount) > 0 && !outgoing.deposit_payment_method) { setLocalError("حدد طريقة دفع العربون."); return; }
    if (module === "bookings" && Number(outgoing.booking_value) < Number(outgoing.deposit_amount)) { setLocalError("يجب أن يكون العربون أقل من قيمة الحجز أو مساوياً لها."); return; }
    if (module === "bookings" && Number(outgoing.transport_cost) + Number(outgoing.printing_cost) + Number(outgoing.additional_cost) > 0 && !outgoing.cost_payment_method) { setLocalError("حدد طريقة دفع تكاليف الحجز."); return; }
    if (module === "bookings" && outgoing.status === "Completed" && Number(outgoing.booking_value) > Number(outgoing.deposit_amount) && !outgoing.balance_payment_method) { setLocalError("حدد طريقة دفع المبلغ المتبقي للحجز المكتمل."); return; }
    await onSave(outgoing);
  }
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="record-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" dir="rtl">
    <div className="modal-head"><div><p className="eyebrow">{row ? "تعديل البيانات" : "سجل جديد"}</p><h2 id="modal-title">{title}</h2></div><button className="icon-button" onClick={onClose} aria-label="إغلاق"><X size={19} /></button></div>
    <form onSubmit={submit}><div className="modal-fields">{fields.map((field) => <label key={field.key} className={field.type === "textarea" ? "wide-field" : ""}>{field.label}{field.type === "select" ? <select required={field.required} value={form[field.key] || ""} onChange={(e) => setForm({ ...form, [field.key]: e.target.value })}><option value="">{field.required ? "اختر من القائمة" : "— اختياري —"}</option>{field.options?.filter((option) => option !== "").map((option) => <option key={option} value={option}>{field.key === "linked_booking_id" ? option.split("::")[1] : option}</option>)}</select> : field.type === "textarea" ? <textarea rows={3} value={form[field.key] || ""} onChange={(e) => setForm({ ...form, [field.key]: e.target.value })} /> : <input type={field.type} required={field.required} min={field.min} step={field.step} value={form[field.key] ?? ""} onChange={(e) => setForm({ ...form, [field.key]: e.target.value })} />}</label>)}</div>
      {localError && <p className="form-error">{localError}</p>}<div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>إلغاء</button><button className="primary-button" disabled={saving}>{saving ? <LoaderCircle className="spin" size={17} /> : <Check size={17} />}{row ? "حفظ التعديل" : "حفظ السجل"}</button></div></form>
  </section></div>;
}

function downloadCsv(rows: ReturnType<typeof monthlySeries>) {
  const content = ["Month,Revenue,Expenses,Profit", ...rows.map((row) => `${row.fullMonth},${row.revenue},${row.expenses},${row.profit}`)].join("\n");
  const blob = new Blob(["\ufeff", content], { type: "text/csv;charset=utf-8;" }); const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a"); anchor.href = href; anchor.download = "alhuda-monthly-report.csv"; anchor.click(); URL.revokeObjectURL(href);
}
