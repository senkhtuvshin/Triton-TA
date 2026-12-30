"use client";
import { useState } from "react";
import Link from "next/link";
import { LogOut } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { isSupabaseConfigured } from "@/lib/supabase";
import DeleteAccountModal from "@/components/layout/DeleteAccountModal";

const smallLink =
  "font-bold text-[#182B49]/60 underline-offset-4 hover:text-[#182B49] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";

export default function UserMenu() {
  const { user, signOut } = useAuth();
  const [deleting, setDeleting] = useState(false);

  if (!isSupabaseConfigured) {
    return <p className="text-sm text-[#182B49]/60">Local mode: no account, data stays on this computer.</p>;
  }
  if (!user) return null;

  const initials = user.email ? user.email.slice(0, 2).toUpperCase() : "?";

  return (
    <>
    <div className="flex items-center gap-2.5">
      <span
        className="grid h-9 w-9 shrink-0 place-items-center bg-[#1F4FD1] text-xs font-bold text-white"
        style={{ fontFamily: "var(--font-display)" }}
        aria-hidden="true"
      >
        {initials}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-bold" title={user.email ?? undefined}>
        {user.email}
      </span>
      <button
        type="button"
        onClick={signOut}
        className="flex shrink-0 items-center gap-1.5 border-2 border-transparent px-2 py-1 text-sm font-bold text-[#182B49]/70 transition hover:border-[#182B49] hover:bg-white hover:text-[#182B49] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]"
      >
        <LogOut size={14} strokeWidth={2.5} /> Sign out
      </button>
    </div>
    <div className="mt-2 flex gap-4 text-xs">
      <Link href="/privacy" target="_blank" className={smallLink}>Privacy</Link>
      <button type="button" onClick={() => setDeleting(true)} className={smallLink}>Delete my account</button>
    </div>
    {deleting && <DeleteAccountModal onClose={() => setDeleting(false)} />}
    </>
  );
}
