import { CodeBlockProps } from "@renderer/types";
import { Check, Copy } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";

export const CodeBlock: React.FC<CodeBlockProps> = ({
  className,
  children,
}) => {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<number | null>(null);

  const match = /language-([\w-]+)/i.exec(className || "");
  const language = match?.[1]?.toLowerCase() || "code";

  const rawText = Array.isArray(children)
    ? children.map((c) => (typeof c === "string" ? c : "")).join("")
    : String(children ?? "");
  const codeText = rawText.replace(/\n$/, "");

  useEffect(() => {
    return () => {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopied(true);
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
      }
      timeoutRef.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard permission failures in restricted contexts
    }
  };

  return (
    <div className="my-3 rounded-lg border border-theme-border/60 bg-theme-bg/90 overflow-hidden not-prose">
      <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-theme-border/50 bg-theme-panel/70 text-[10px] font-mono text-theme-muted">
        <span className="uppercase tracking-wider text-theme-accent/90">
          {language}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? "Copied code" : "Copy code"}
          className="inline-flex items-center justify-center p-1 rounded hover:bg-theme-bg/70 hover:text-theme-text transition cursor-pointer"
          title={copied ? "Copied" : "Copy code"}
        >
          {copied ? (
            <Check className="w-3 h-3 text-emerald-400" />
          ) : (
            <Copy className="w-3 h-3" />
          )}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-xs font-mono leading-relaxed text-theme-text">
        <code className={className}>{codeText}</code>
      </pre>
    </div>
  );
};
