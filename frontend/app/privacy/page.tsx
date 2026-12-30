import type { Metadata } from "next";
import Link from "next/link";
import Logo from "@/components/brand/Logo";
import { display, reading } from "@/lib/fonts";

export const metadata: Metadata = {
  title: "Privacy · Triton TA",
  description: "What Triton TA stores, who can see it, and how to delete it.",
};

const h2 = "mt-10 text-xl font-bold";

/** Plain-language privacy notice for the pilot. Public: no sign-in needed. */
export default function PrivacyPage() {
  return (
    <div
      className={`${display.variable} ${reading.variable} h-screen overflow-y-auto bg-[#F5F7FC] text-[#182B49]`}
      style={{ fontFamily: "var(--font-reading), system-ui, sans-serif" }}
    >
      <main className="mx-auto max-w-2xl px-5 py-12 leading-relaxed [&_h2]:[font-family:var(--font-display)] [&_li]:mt-1.5">
        <Link href="/home" aria-label="Triton TA home"><Logo size={36} /></Link>

        <h1 className="mt-8 text-3xl font-bold" style={{ fontFamily: "var(--font-display)" }}>
          Your data in Triton TA
        </h1>
        <p className="mt-3 text-[#182B49]/80">
          Triton TA is a student project being tried out by a small group of UCSD students (a pilot). It is not an
          official UC San Diego service. This page says, in plain words, what it keeps and why.
        </p>

        <h2 className={h2}>What&apos;s saved to your account</h2>
        <ul className="mt-3 list-disc pl-6">
          <li>Your email address and password. The password is stored only as a scrambled hash by Supabase, the sign-in service; nobody can read it.</li>
          <li>The courses you add, and the calendar events you add or import: titles, dates and the other details you enter.</li>
          <li>Mistakes you log on the Progress page.</li>
          <li>The text of PDFs you upload, split into short passages so King Triton can search them, plus each file&apos;s name. The PDF file itself isn&apos;t kept.</li>
          <li>From Canvas (only when you use the Chrome extension): each assignment&apos;s name, its Canvas id and its dates. Never grades, submissions or anything else.</li>
        </ul>
        <p className="mt-3">Chat conversations are <strong>not</strong> saved. They disappear when you leave the page.</p>

        <h2 className={h2}>Usage counts</h2>
        <p className="mt-3">
          To keep the pilot affordable and to see whether it helps, Triton TA counts <em>how often</em> things happen:
          for example, that you asked a question or imported deadlines at a certain time. These counts never include
          what you asked, your file names, your notes or anything else you wrote. They also enforce daily limits, so
          one account can&apos;t use up the shared budget.
        </p>

        <h2 className={h2}>Who can see it</h2>
        <ul className="mt-3 list-disc pl-6">
          <li><strong>You.</strong> Other students can never see your data. Every request is checked against your sign-in, and this is covered by automated tests.</li>
          <li><strong>The person running the pilot</strong> has administrator access to the database to keep it working. They won&apos;t look at your content unless you ask for help with a problem.</li>
          <li><strong>The services Triton TA runs on</strong>, only to do their job: Supabase (database and sign-in), Render (the server), Vercel (this website), and Anthropic, whose Claude model writes King Triton&apos;s answers.</li>
        </ul>

        <h2 className={h2}>What&apos;s sent to the AI</h2>
        <p className="mt-3">
          When you ask King Triton something, your question goes to Anthropic&apos;s Claude model, together with the
          passages from your notes that match it, your upcoming deadlines and the mistakes you&apos;ve logged for that
          course, so the answer fits your class. Uploading a syllabus also sends its text, to find the dates in it.
          Under Anthropic&apos;s terms for its API, this isn&apos;t used to train its models.
        </p>

        <h2 className={h2}>Deleting your data</h2>
        <ul className="mt-3 list-disc pl-6">
          <li>Deleting a course removes everything saved for that course.</li>
          <li>
            <strong>Delete my account</strong> (in the menu, at the bottom) removes your login and everything saved for it,
            right away. Your usage counts stay in the totals but are re-labelled with a random id, so they can no
            longer be linked to you.
          </li>
        </ul>

        <h2 className={h2}>Questions</h2>
        <p className="mt-3">Ask in the GDG UCSD Discord, where the pilot was announced.</p>

        <p className="mt-10 text-sm text-[#182B49]/60">Last updated January 2027.</p>
      </main>
    </div>
  );
}
