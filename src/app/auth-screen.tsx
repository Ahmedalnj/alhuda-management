"use client";

import { FormEvent, useState } from "react";
import { ArrowLeft, Eye, EyeOff, LoaderCircle, LockKeyhole, Mail, Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export function AuthScreen() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const supabase = createClient();
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email, password, options: { data: { business_name: businessName.trim() || "Alhuda Workspace" } },
        });
        if (error) throw error;
        setMessage("تم إنشاء الحساب. تحقّق من بريدك الإلكتروني لتأكيده، ثم سجّل الدخول.");
        setMode("signin");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        window.location.reload();
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذّر إكمال الطلب. حاول مرة أخرى.");
    } finally { setBusy(false); }
  }

  async function resetPassword() {
    if (!email.trim()) {
      setMessage("أدخل بريدك الإلكتروني أولاً لإرسال رابط إعادة تعيين كلمة المرور.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { error } = await createClient().auth.resetPasswordForEmail(email.trim());
      if (error) throw error;
      setMessage("إذا كان البريد مسجلاً، فسيصلك رابط لإعادة تعيين كلمة المرور.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذّر إرسال رابط إعادة التعيين.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-screen" dir="rtl">
      <aside className="auth-visual" aria-label="مزايا نظام الهُدى">
        <div className="auth-support"><Sparkles size={17} /><span>مساحة عملك، في مكان واحد</span></div>
        <div className="auth-feature-stack" aria-hidden="true">
          <div className="auth-feature-card">
            <div className="feature-card-head"><span className="brand-mark">ه</span><span>الهُدى <small>إدارة الأعمال</small></span><span className="feature-card-dots">•••</span></div>
            <p className="feature-card-kicker">متابعة أوضح لأعمالك</p>
            <h2>كل تفاصيل عملك<br />أمامك بسهولة</h2>
            <p className="feature-card-copy">الحجوزات، المصاريف، والمدفوعات — منظمة في مساحة واحدة.</p>
            <div className="feature-card-action"><span>نظرة على الأداء</span><ArrowLeft size={16} /></div>
            <div className="feature-orbit"><i /><i /><i /></div>
          </div>
          <div className="auth-earnings-card"><span className="earnings-icon"><Sparkles size={19} /></span><span><small>مساحة عملك</small><strong>إدارة يومية أسهل</strong></span><span className="earnings-arrow">↗</span></div>
        </div>
        <div className="auth-visual-copy"><p className="eyebrow light">إدارة أوضح. قرارات أفضل.</p><h1>ركّز على<br /><em>نموّ عملك.</em></h1><p>تابع الحجوزات والسيولة والمصاريف من لوحة واحدة.</p></div>
        <div className="visual-bottom"><span>01 — BOOKINGS</span><span>02 — FINANCE</span><span>03 — GROWTH</span></div>
      </aside>
      <section className="auth-panel">
        <div className="auth-mobile-brand"><div className="brand-mark">ه</div><span>الهُدى</span></div>
        <div className="auth-form-wrap">
          <div className="auth-form-brand"><div className="brand-mark">ه</div><span>الهُدى <small>لإدارة الأعمال</small></span></div>
          <h2>{mode === "signin" ? "مرحباً بعودتك" : "ابدأ مساحة عملك"}</h2>
          <p className="muted">{mode === "signin" ? <>ليس لديك حساب؟ <button className="auth-inline-link" type="button" onClick={() => { setMode("signup"); setMessage(""); }}>أنشئ حساباً</button></> : <>لديك حساب بالفعل؟ <button className="auth-inline-link" type="button" onClick={() => { setMode("signin"); setMessage(""); }}>سجّل الدخول</button></>}</p>
          <form className="auth-form" onSubmit={submit}>
            {mode === "signup" && <label>اسم النشاط<input autoComplete="organization" value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="مثال: الهُدى للتجهيزات" required /></label>}
            <label>البريد الإلكتروني<div className="input-icon"><Mail size={17} /><input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" required /></div></label>
            <label>كلمة المرور<div className="input-icon"><LockKeyhole size={17} /><input type={showPassword ? "text" : "password"} minLength={8} autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="8 أحرف على الأقل" required /><button className="password-toggle" type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></label>
            {mode === "signin" && <div className="auth-options"><label className="remember-option"><input type="checkbox" defaultChecked /> <span>ابقني مسجلاً</span></label><button type="button" className="auth-inline-link" onClick={resetPassword} disabled={busy}>نسيت كلمة المرور؟</button></div>}
            {message && <div className="notice" role="status">{message}</div>}
            <button className="primary-button full" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17} /> : <>{mode === "signin" ? "تسجيل الدخول" : "إنشاء الحساب"}<ArrowLeft size={17} /></>}</button>
          </form>
          <p className="auth-privacy">تُحفظ بياناتك في مساحة عمل خاصة ومحمية.</p>
        </div>
      </section>
    </main>
  );
}
