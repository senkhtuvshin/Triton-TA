"use client";
import { useState } from "react";
import AskBox from "@/components/ui/AskBox";

interface ChatInputProps {
  onSend: (message: string) => void;
  disabled?: boolean;
  placeholder?: string;
}

export default function ChatInput({ onSend, disabled, placeholder }: ChatInputProps) {
  const [text, setText] = useState("");
  return (
    <div className="relative shrink-0 border-t-2 border-[#182B49] bg-[var(--page)] px-5 pb-5 pt-6">
      <div className="mx-auto max-w-3xl">
        <AskBox
          value={text}
          onChange={setText}
          disabled={disabled}
          autoFocus
          onSubmit={(msg) => {
            onSend(msg);
            setText("");
          }}
          placeholder={placeholder ?? "Ask the TA a question"}
        />
        <p className="mt-2 text-xs text-[#182B49]/60">
          Your TA answers with guiding questions instead of handing you the answer, and cites your uploaded notes.
        </p>
      </div>
    </div>
  );
}
