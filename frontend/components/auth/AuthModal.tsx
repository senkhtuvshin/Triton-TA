"use client";
import { useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { isSupabaseConfigured } from "@/lib/supabase";
import Logo from "@/components/brand/Logo";
import KingTriton from "@/components/home/KingTriton";

const field =
  "w-full border-2 border-[#182B49] bg-white px-3 py-2.5 text-[#182B49] placeholder:text-[#182B49]/40 focus:outline-none focus-visible:bg-[#FFFBEA]";
const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";

/** Full-screen sign-in / sign-up, shown whenever Supabase is configured and nobody is signed in. */
export default function AuthModal() {
  const { signIn, signUp } = useAuth();
  const [tab,      setTab]      = useState<"signin" | "signup">("signin");
  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [error,    setError]    = useState<string | null>(null);
  const [loading,  setLoading]  = useState(false);
  const [success,  setSuccess]  = useState(false);

  if (!isSupabaseConfigured) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const err = tab === "signin" ? await signIn(email, password) : await signUp(email, password);
    setLoading(false);
    if (err) setError(err);
    else if (tab === "signup") setSuccess(true);
  };

  const switchTo = (t: "signin" | "signup") => { setTab(t); setError(null); setSuccess(false); };

  return (
    <div
      className="fixed inset-0 z-[70] overflow-y-auto bg-[#F5F7FC] text-[#182B49]"
      style={{ fontFamily: "var(--font-reading), system-ui, sans-serif" }}
    >
      <div className="mx-auto flex min-h-full max-w-md flex-col justify-center px-5 py-12">
        <Logo size={40} />

        <div className="mt-8 flex items-end gap-3">
          <span className="shrink-0 border-2 border-[#182B49] bg-[#1F4FD1] shadow-[4px_4px_0_#FFCD00]" aria-hidden="true">
            <KingTriton bust size={64} />
          </span>
          <p className="mb-1 font-bold leading-snug">
            {tab === "signin" ? "Welcome back. Sign in to pick up where you left off." : "New here? Make an account and I'll be your TA."}
          </p>
        </div>

        <div className="mt-6 border-2 border-[#182B49] bg-white shadow-[8px_8px_0_#FFCD00]">
          {/* Sign in / create account */}
          <div className="flex border-b-2 border-[#182B49]" role="tablist" aria-label="Account">
            {(["signin", "signup"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => switchTo(t)}
                className={`flex-1 border-r-2 border-[#182B49] py-3 font-bold transition-colors last:border-r-0 ${focusRing}
                  ${tab === t ? "bg-[#FFCD00] text-[#182B49]" : "bg-white text-[#182B49]/60 hover:text-[#182B49]"}`}
              >
                {t === "signin" ? "Sign in" : "Create account"}
              </button>
            ))}
          </div>

          <div className="p-6">
            {success ? (
              <div role="status">
                <h1 className="text-xl font-bold" style={{ fontFamily: "var(--font-display)" }}>Check your email</h1>
                <p className="mt-2 text-[#182B49]/75">Confirm your address from the email we sent, then sign in.</p>
                <button type="button" onClick={() => switchTo("signin")}
                        className={`mt-5 font-bold text-[#1F4FD1] underline underline-offset-4 ${focusRing}`}>
                  Back to sign in
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <h1 className="sr-only">{tab === "signin" ? "Sign in to Triton TA" : "Create a Triton TA account"}</h1>
                <div>
                  <label htmlFor="auth-email" className="mb-1 block text-sm font-bold text-[#182B49]/75">Email</label>
                  <input id="auth-email" type="email" autoComplete="email" value={email} required
                         onChange={(e) => setEmail(e.target.value)} placeholder="you@ucsd.edu" className={field} />
                </div>
                <div>
                  <label htmlFor="auth-password" className="mb-1 block text-sm font-bold text-[#182B49]/75">Password</label>
                  <input id="auth-password" type="password" value={password} required minLength={6}
                         autoComplete={tab === "signin" ? "current-password" : "new-password"}
                         onChange={(e) => setPassword(e.target.value)} className={field} />
                  {tab === "signup" && <p className="mt-1 text-sm text-[#182B49]/60">At least 6 characters.</p>}
                </div>

                {error && <p role="alert" className="text-sm font-bold text-[#C8324F]">{error}</p>}

                <button
                  type="submit"
                  disabled={loading}
                  className={`w-full border-2 border-[#182B49] bg-[#1F4FD1] py-2.5 font-bold text-white transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] disabled:cursor-wait disabled:opacity-60 ${focusRing}`}
                >
                  {loading ? (tab === "signin" ? "Signing in…" : "Creating account…") : tab === "signin" ? "Sign in" : "Create account"}
                </button>

                <p className="text-sm text-[#182B49]/60">
                  Your courses, calendar and notes are saved to your account, and only you can see them.
                </p>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
