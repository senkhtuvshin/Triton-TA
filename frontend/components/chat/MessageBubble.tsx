"use client";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import { type ChatMessage } from "@/lib/types";
import SourceCitation from "./SourceCitation";

interface MessageBubbleProps {
  message: ChatMessage;
}

export default function MessageBubble({ message }: MessageBubbleProps) {
  const isUser = message.role === "user";

  if (isUser) {
    return (
      <div className="mb-6 flex justify-end">
        <div className="max-w-[80%] bg-[#182B49] px-4 py-3 text-white">
          <p className="whitespace-pre-wrap text-[0.95rem] leading-relaxed">{message.content}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mb-6 flex justify-start">
      {/* TA marker: a small gold block */}
      <div
        className="mr-3 mt-0.5 grid h-8 w-8 shrink-0 place-items-center bg-[#FFCD00] text-[11px] font-bold text-[#182B49]"
        style={{ fontFamily: "var(--font-display)" }}
        aria-hidden="true"
      >
        TA
      </div>

      <div className="min-w-0 max-w-[85%]">
        <div className="border-2 border-[#182B49] bg-white px-4 py-3 shadow-[4px_4px_0_#CFE0F7]">
          {message.streaming && !message.content ? (
            <div className="flex items-center gap-1.5 py-1.5" aria-label="The TA is typing">
              <span className="h-2.5 w-2.5 animate-bounce bg-[#182B49] [animation-delay:0ms]" />
              <span className="h-2.5 w-2.5 animate-bounce bg-[#1F4FD1] [animation-delay:150ms]" />
              <span className="h-2.5 w-2.5 animate-bounce bg-[#FFCD00] [animation-delay:300ms]" />
            </div>
          ) : (
            <div className="message-prose text-[0.95rem] leading-relaxed text-[#182B49]">
              <ReactMarkdown
                remarkPlugins={[remarkGfm, remarkMath]}
                rehypePlugins={[rehypeKatex]}
                components={{
                  code({ className, children, ...props }) {
                    const match = /language-(\w+)/.exec(className || "");
                    if (match) {
                      return (
                        <SyntaxHighlighter style={oneDark} language={match[1]} PreTag="div">
                          {String(children).replace(/\n$/, "")}
                        </SyntaxHighlighter>
                      );
                    }
                    return (
                      <code className={className} {...props}>{children}</code>
                    );
                  },
                }}
              >
                {message.content}
              </ReactMarkdown>
              {message.streaming && (
                <span className="ml-0.5 inline-block h-4 w-2 animate-blink bg-[#1F4FD1] align-text-bottom" />
              )}
            </div>
          )}

          {!message.streaming && message.sources && message.sources.length > 0 && (
            <SourceCitation sources={message.sources} />
          )}
        </div>
        {!message.streaming && message.content && !message.sources?.length && (
          <p className="ml-1 mt-1.5 text-xs font-bold text-[#182B49]/60">
            Not from your notes: no uploaded material matched this question.
          </p>
        )}
        <p className="ml-1 mt-1.5 text-xs text-[#182B49]/50">
          {message.timestamp.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </p>
      </div>
    </div>
  );
}
