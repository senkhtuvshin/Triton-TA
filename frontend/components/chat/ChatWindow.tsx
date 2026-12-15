"use client";
import { useEffect, useRef } from "react";
import { type ChatMessage } from "@/lib/types";
import StackedLetters from "@/components/ui/StackedLetters";
import MessageBubble from "./MessageBubble";
import KingTriton from "@/components/home/KingTriton";
import MascotSays from "@/components/brand/MascotSays";

/** King Triton's welcome: why he asks questions instead of handing over answers. */
const TRITON_GREETING =
  "The strongest swimmers in my sea were made by the roughest waves. So I won't just hand you the answer: " +
  "I'll ask the questions that get you there, and point you to the notes you've uploaded. Ready? Make some waves.";

interface ChatWindowProps {
  messages: ChatMessage[];
  /** Display code of the active course, e.g. "HIUS 146". */
  courseCode?: string;
  /** Called when a starter prompt is clicked. */
  onPrompt?: (prompt: string) => void;
}

function starterPrompts(courseCode?: string): string[] {
  const course = courseCode ?? "this course";
  return [
    `When is my next exam in ${course}, and what does it cover?`,
    `What are the main topics of ${course}?`,
    "What should I focus on this week to stay on track?",
  ];
}

// Flat colour chips, like brik's tags. Each colour pair keeps the text readable.
const CHIP_COLOURS = [
  "bg-[#FFCD00] text-[#182B49]",
  "bg-[#CFE0F7] text-[#182B49]",
  "bg-[#F9CBD5] text-[#182B49]",
];

export default function ChatWindow({ messages, courseCode, onPrompt }: ChatWindowProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  if (messages.length === 0) {
    return (
      <div className="relative flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-5 py-16">
          <h1
            className="text-[clamp(2rem,5vw,3.5rem)] font-bold leading-[1.1] tracking-tight"
            style={{ fontFamily: "var(--font-display)" }}
          >
            <StackedLetters text={`Ask about ${courseCode ?? "your course"}.`} />
          </h1>
          <div className="mt-6">
            <MascotSays
              mascot={
                <span className="block border-2 border-[#182B49] bg-[#1F4FD1] shadow-[4px_4px_0_#FFCD00]">
                  <KingTriton bust size={88} />
                </span>
              }
              name="King Triton"
              text={TRITON_GREETING}
            />
          </div>

          <p className="mt-10 text-sm font-bold text-[#182B49]/60">Try one of these</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {starterPrompts(courseCode).map((prompt, i) => (
              <button
                key={prompt}
                type="button"
                onClick={() => onPrompt?.(prompt)}
                className={`${CHIP_COLOURS[i % CHIP_COLOURS.length]} px-3 py-2 text-left text-sm font-bold transition duration-150
                  hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49]
                  focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]`}
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl px-5 pb-6 pt-20">
        {messages.map((msg) => (
          <MessageBubble key={msg.id} message={msg} />
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
