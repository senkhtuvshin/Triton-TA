/** What King Triton says on the home page. Myth and astronomy facts are real; the rest is encouragement. */
/** What Triton says when you hover over him. The first line is about your next deadline, if there is one. */
export function tritonLines(next?: { courseCode: string; title: string; when: string }): string[] {
  const lines = [
    "I'm the son of Poseidon and Amphitrite. Big family, lots of water.",
    "In the old myths I blew a conch shell to call back a flood. A deep breath works on exam nerves too.",
    "Neptune has a moon named after me. It orbits backwards, which is how cramming feels.",
    "Three prongs on the trident, three steps to a good study session: read, practice, review.",
    "Week 10 is just a big set. Paddle out early and you'll ride it in.",
    "Log the mistake, then fix the mistake. That's the whole tide.",
    "Half human, half fish, fully on your side.",
  ];
  if (next) lines.unshift(`${next.courseCode} ${next.title} is due ${next.when}. You've got this.`);
  return lines;
}
