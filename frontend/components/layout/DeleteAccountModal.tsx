"use client";
import { useState } from "react";
import AppPortal from "@/components/ui/AppPortal";
import { deleteAccount } from "@/lib/api";
import { useAuth } from "@/lib/AuthContext";
import { activeCourseKey, coursesKey } from "@/lib/courseRegistry";

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";

/** Confirm, then delete the account and everything saved for it, then sign out. */
export default function DeleteAccountModal({ onClose }: { onClose: () => void }) {
  const { user, signOut } = useAuth();
  const [typed,   setTyped]   = useState("");
  const [busy,    setBusy]    = useState(false);
  const [error,   setError]   = useState<string | null>(null);
  const confirmed = typed.trim().toUpperCase() === "DELETE";

  const handleDelete = async () => {
    if (!confirmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAccount();
      // Forget this account's cached course list in this browser too
      if (user) {
        try {
          window.localStorage.removeItem(coursesKey(user.id));
          window.localStorage.removeItem(activeCourseKey(user.id));
        } catch {/* storage blocked: nothing to clear */}
      }
      await signOut();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Your account couldn't be deleted. Try again.");
      setBusy(false);
    }
  };

  return (
    <AppPortal>
      <div
        className="fixed inset-0 z-[80] flex items-center justify-center bg-[#182B49]/40 p-4"
        onClick={(e) => e.target === e.currentTarget && !busy && onClose()}
        onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}
      >
        <form
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-title"
          onSubmit={(e) => { e.preventDefault(); handleDelete(); }}
          className="w-full max-w-sm border-2 border-[#182B49] bg-white p-6 text-[#182B49] shadow-[8px_8px_0_#C8324F]"
          style={{ fontFamily: "var(--font-reading), system-ui, sans-serif" }}
        >
          <h3 id="delete-account-title" className="text-xl font-bold" style={{ fontFamily: "var(--font-display)" }}>
            Delete your account?
          </h3>
          <p className="mt-3 text-sm leading-relaxed text-[#182B49]/80">
            This permanently deletes your login and everything saved for it: every course, calendar event,
            logged mistake and uploaded note. It can&apos;t be undone.
          </p>
          <label htmlFor="delete-confirm" className="mt-4 block text-sm font-bold text-[#182B49]/75">
            Type DELETE to confirm
          </label>
          <input
            id="delete-confirm"
            autoFocus
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className="mt-1 w-full border-2 border-[#182B49] bg-white px-3 py-2 text-[#182B49] focus:outline-none focus-visible:bg-[#FFFBEA]"
          />
          {error && <p role="alert" className="mt-3 text-sm font-bold text-[#C8324F]">{error}</p>}
          <div className="mt-6 flex items-center justify-end gap-3">
            <button type="button" onClick={onClose} disabled={busy}
                    className={`px-3 py-2 font-bold text-[#182B49]/70 underline-offset-4 hover:underline ${focusRing}`}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={!confirmed || busy}
              className={`border-2 border-[#182B49] bg-[#C8324F] px-4 py-2 font-bold text-white transition disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`}
            >
              {busy ? "Deleting…" : "Delete my account"}
            </button>
          </div>
        </form>
      </div>
    </AppPortal>
  );
}
