"use client";

import { FormEvent, useState } from "react";
import { ArrowLeft, LoaderCircle, LockKeyhole, Mail, Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export function AuthScreen() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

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

  return (
    <main className="auth-screen" dir="rtl">
      <div className="auth-visual">
        <div className="auth-brand"><div className="brand-mark">ه</div><span>الهُدى <small>لإدارة الأعمال</small></span></div>
        <div className="auth-visual-copy"><div className="sparkle"><Sparkles size={18} /></div><p className="eyebrow light">إدارة أوضح. قرارات أفضل.</p><h1>خلّي تركيزك على<br /><em>شغلك القادم.</em></h1><p>نظّم الحجوزات والسيولة والمصاريف، وتابع أداء عملك من لوحة واحدة.</p></div>
        <div className="visual-bottom"><span>01 — BOOKINGS</span><span>02 — FINANCE</span><span>03 — GROWTH</span></div>
      </div>
      <section className="auth-panel">
        <div className="auth-mobile-brand"><div className="brand-mark">ه</div><span>الهُدى</span></div>
        <div className="auth-form-wrap">
          <p className="eyebrow">مساحة عملك</p>
          <h2>{mode === "signin" ? "مرحباً بعودتك" : "ابدأ مساحة عملك"}</h2>
          <p className="muted">{mode === "signin" ? "سجّل الدخول لمتابعة أعمالك." : "أنشئ حسابك لبدء إدارة الحجوزات والمدفوعات."}</p>
          <form className="auth-form" onSubmit={submit}>
            {mode === "signup" && <label>اسم النشاط<input autoComplete="organization" value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="مثال: الهُدى للتجهيزات" required /></label>}
            <label>البريد الإلكتروني<div className="input-icon"><Mail size={17} /><input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" required /></div></label>
            <label>كلمة المرور<div className="input-icon"><LockKeyhole size={17} /><input type="password" minLength={8} autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="8 أحرف على الأقل" required /></div></label>
            {message && <div className="notice" role="status">{message}</div>}
            <button className="primary-button full" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17} /> : <>{mode === "signin" ? "تسجيل الدخول" : "إنشاء الحساب"}<ArrowLeft size={17} /></>}</button>
          </form>
          <p className="auth-toggle">{mode === "signin" ? "ليس لديك حساب؟" : "لديك حساب بالفعل؟"} <button onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setMessage(""); }}>{mode === "signin" ? "أنشئ حساباً" : "سجّل الدخول"}</button></p>
          <p className="auth-privacy">تُحفظ بياناتك في مساحة عمل خاصة ومحمية.</p>
        </div>
      </section>
    </main>
  );
}
