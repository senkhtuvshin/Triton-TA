import type { HomeworkError } from "./types";

/** What Warren Bear says on the Progress page, from the course's logged mistakes. */
export function warrenBearLine(errors: HomeworkError[], courseCode: string): { text: string; urgent: boolean } {
  if (errors.length === 0) {
    return {
      text: `Nothing logged for ${courseCode} yet. When you get a homework problem wrong, log it here and I'll keep it in my paws until you've got it.`,
      urgent: false,
    };
  }
  const open = errors.filter((e) => e.status === "unresolved");
  const reviewing = errors.filter((e) => e.status === "reviewing");
  if (open.length === 0 && reviewing.length === 0) {
    return { text: "Everything's mastered. Solid as a boulder. Log the next one when it shows up.", urgent: false };
  }
  if (open.length === 0) {
    return {
      text: `Nothing unresolved. Finish reviewing ${reviewing[0].topic.replace(/_/g, " ")} and you're clear.`,
      urgent: false,
    };
  }
  const first = open[0].topic.replace(/_/g, " ");
  return open.length === 1
    ? { text: `One to clear: ${first}. Make a recovery plan and knock it out.`, urgent: false }
    : { text: `${open.length} to clear. Start with ${first}; a recovery plan breaks it into 3 steps.`, urgent: open.length >= 4 };
}
