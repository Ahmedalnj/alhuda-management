import { AppShell } from "./app-shell-loader";
import { AuthScreen } from "./auth-screen";
import { createClient } from "@/lib/supabase/server";

export default async function Home() {
  const configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  if (!configured) return <SetupScreen />;

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const email = typeof data?.claims?.email === "string" ? data.claims.email : "";
  return email ? <AppShell email={email} /> : <AuthScreen />;
}

function SetupScreen() {
  return (
    <main className="setup-screen" dir="rtl">
      <div className="setup-card">
        <div className="brand-mark">ه</div>
        <p className="eyebrow">ALHUDA BUSINESS MANAGEMENT</p>
        <h1>نظامك المالي، في مكان واحد</h1>
        <p className="setup-copy">تم تجهيز التطبيق. اربطه بمشروع Supabase لتسجيل الدخول وبدء حفظ الحجوزات والمصاريف والأصول.</p>
        <div className="setup-steps">
          <div><span>01</span><p><strong>أنشئ مشروع Supabase</strong><br />احتفظ برابط المشروع والمفتاح العام.</p></div>
          <div><span>02</span><p><strong>شغّل قاعدة البيانات</strong><br />انسخ ملف <code>supabase/migrations/001_initial_schema.sql</code> إلى SQL Editor وشغّله.</p></div>
          <div><span>03</span><p><strong>أضف بيانات الربط</strong><br />ضع الرابط والمفتاح في <code>.env.local</code> كما هو موضح في README.</p></div>
        </div>
        <div className="setup-footer"><span className="status-dot" /> جاهز للربط مع Supabase وVercel</div>
      </div>
    </main>
  );
}
