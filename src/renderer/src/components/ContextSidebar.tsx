// src/components/ContextSidebar.tsx
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  History,
  Layers,
  Pin,
  Scissors,
} from "lucide-react";
import React, { useMemo, useState } from "react";
import { useChatStore } from "../store";

export const ContextSidebar: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);

  const {
    messages,
    model,
    toggleMessagePin,
    toggleMessagePrune,
    getContextWindowLimit,
  } = useChatStore();

  // Pull the dynamic context window limit directly from our custom store state selector
  const contextWindowLimit = getContextWindowLimit
    ? getContextWindowLimit()
    : 4096;

  // Fast client-side character estimation utility (4 chars ~ 1 Token)
  const contextStats = useMemo(() => {
    let totalTokens = 0;
    let activeTokens = 0;

    // Track unique fingerprints matching store constraint layer checks
    const uniquePinSignatures = new Set<string>();
    let prunedCount = 0;

    messages.forEach((msg) => {
      const estimatedTokens = Math.ceil((msg.content || "").length / 4);
      totalTokens += estimatedTokens;

      if (msg.isPinned && !msg.isPruned) {
        const fingerprint = msg.content
          .slice(0, 50)
          .toLowerCase()
          .replace(/\s+/g, "")
          .trim();
        uniquePinSignatures.add(fingerprint);
      }

      if (msg.isPruned) {
        prunedCount++;
      } else {
        activeTokens += estimatedTokens;
      }
    });

    const pinnedCount = uniquePinSignatures.size;
    const loadPercentage = Math.min(
      Math.round((activeTokens / contextWindowLimit) * 100),
      100,
    );

    return {
      totalTokens,
      activeTokens,
      pinnedCount,
      prunedCount,
      loadPercentage,
    };
  }, [messages, contextWindowLimit]);

  // Sliding Window Diagnostics: Compute which items are inside the active rolling history payload
  const activeConversationalBuffer = useMemo(() => {
    const EXPLICIT_HISTORY_TURN_LIMIT = 8;
    // Filter down to match core telemetry pipeline conditions
    const fluidConversationalHistory = messages.filter(
      (m) => !m.isPinned && !m.isPruned,
    );
    // Slice the most recent 8 messages
    return fluidConversationalHistory.slice(-EXPLICIT_HISTORY_TURN_LIMIT);
  }, [messages]);

  // Clean layout state tracking for empty chat sessions (Enhanced with feature tips)
  const isPinLimitReached = contextStats.pinnedCount >= 5;
  const isHighLoad = contextStats.loadPercentage > 85;

  // Collapsed rail (default state)
  if (!isOpen) {
    return (
      <aside className="w-11 bg-theme-panel/25 border-l border-theme-border/70 h-full shrink-0 select-none hidden lg:flex lg:flex-col items-center justify-between py-3 transition-colors duration-200">
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          title="Expand Context Telemetry"
          aria-label="Expand Context Telemetry"
          className="p-1.5 rounded-md border border-theme-border/60 bg-theme-bg/50 text-theme-muted hover:text-theme-text hover:border-theme-accent/60 transition-colors cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setIsOpen(true)}
          title={`Context Telemetry (${contextStats.loadPercentage}%)`}
          className="flex flex-col items-center gap-2 py-2 cursor-pointer group"
        >
          <Activity
            className={`w-3.5 h-3.5 transition-colors ${
              isHighLoad
                ? "text-amber-400"
                : messages.length > 0
                  ? "text-theme-accent"
                  : "text-theme-muted group-hover:text-theme-accent"
            }`}
          />
          <span
            className="font-mono text-[10px] uppercase tracking-widest text-theme-muted group-hover:text-theme-accent transition-colors"
            style={{ writingMode: "vertical-rl" }}
          >
            Telemetry
          </span>
        </button>

        <div className="flex flex-col items-center gap-1.5 font-mono text-[10px] text-theme-muted">
          {messages.length > 0 && (
            <span
              className={`px-1 py-0.5 rounded ${
                isHighLoad ? "text-amber-400" : "text-theme-text/80"
              }`}
            >
              {contextStats.loadPercentage}%
            </span>
          )}
        </div>
      </aside>
    );
  }

  // Empty state (expanded)
  if (messages.length === 0) {
    return (
      <aside className="w-72 bg-theme-panel/25 border-l border-theme-border/70 hidden lg:flex lg:flex-col shrink-0 select-none h-full overflow-hidden transition-colors duration-200">
        <div className="px-4 py-3.5 border-b border-theme-border/60 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-theme-accent shrink-0" />
            <h4 className="text-theme-text font-semibold text-xs tracking-wide uppercase">
              Telemetry Guide
            </h4>
          </div>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            title="Collapse Context Sidebar"
            aria-label="Collapse Context Sidebar"
            className="p-1 rounded-md text-theme-muted hover:text-theme-text hover:bg-theme-bg/60 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <p className="text-[11px] text-theme-muted leading-relaxed">
            Live memory controls for what gets sent with each turn.
          </p>

          <div className="space-y-2.5">
            <div className="rounded-lg border border-theme-border/50 bg-theme-bg/40 p-3 space-y-1">
              <div className="flex items-center gap-2 text-xs font-medium text-theme-text">
                <Pin className="w-3.5 h-3.5 text-theme-accent shrink-0" />
                <span>Anchor Core Pins</span>
              </div>
              <p className="text-[11px] text-theme-muted leading-relaxed pl-5">
                Keep rules or ground truth in context (up to 5 unique pins).
              </p>
            </div>

            <div className="rounded-lg border border-theme-border/50 bg-theme-bg/40 p-3 space-y-1">
              <div className="flex items-center gap-2 text-xs font-medium text-theme-text">
                <Scissors className="w-3.5 h-3.5 text-red-400 shrink-0" />
                <span>Surgical Pruning</span>
              </div>
              <p className="text-[11px] text-theme-muted leading-relaxed pl-5">
                Exclude noisy turns without deleting them from the chat log.
              </p>
            </div>

            <div className="rounded-lg border border-theme-border/50 bg-theme-bg/40 p-3 space-y-1">
              <div className="flex items-center gap-2 text-xs font-medium text-theme-text">
                <History className="w-3.5 h-3.5 text-theme-muted shrink-0" />
                <span>Rolling Window Budget</span>
              </div>
              <p className="text-[11px] text-theme-muted leading-relaxed pl-5">
                Unpinned turns older than the last 8 age out automatically.
              </p>
            </div>
          </div>
        </div>

        <div className="px-4 py-2.5 border-t border-theme-border/60 bg-theme-bg/30 flex items-center justify-center gap-2 font-mono text-[10px] text-theme-muted shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-theme-accent/80" />
          <span>Ready to stream</span>
        </div>
      </aside>
    );
  }

  // Expanded active sidebar
  return (
    <aside className="w-72 bg-theme-panel/25 border-l border-theme-border/70 h-full overflow-hidden shrink-0 select-none transition-colors duration-200 hidden lg:flex lg:flex-col">
      {/* Telemetry Dock */}
      <div className="p-3.5 border-b border-theme-border/60 bg-theme-bg/40 space-y-3 shrink-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="w-3.5 h-3.5 text-theme-accent" />
            <h4 className="text-theme-text font-semibold text-xs uppercase tracking-wider">
              Context Telemetry
            </h4>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono text-theme-muted">
              {activeConversationalBuffer.length}/8 turns
            </span>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              title="Collapse Context Sidebar"
              aria-label="Collapse Context Sidebar"
              className="p-1 rounded-md text-theme-muted hover:text-theme-text hover:bg-theme-bg/60 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between text-[11px] font-mono">
            <span className="text-theme-muted">Allocation</span>
            <span
              className={
                isHighLoad
                  ? "text-amber-400 font-semibold"
                  : "text-theme-text font-medium"
              }
            >
              {contextStats.activeTokens.toLocaleString()} /{" "}
              {contextWindowLimit.toLocaleString()}{" "}
              <span className="text-theme-muted">
                ({contextStats.loadPercentage}%)
              </span>
            </span>
          </div>

          <div className="w-full h-2 bg-theme-bg/80 rounded-full overflow-hidden border border-theme-border/50">
            <div
              className={`h-full transition-all duration-300 ease-out rounded-full ${
                isHighLoad ? "bg-amber-400" : "bg-theme-accent"
              }`}
              style={{ width: `${contextStats.loadPercentage}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <div className="rounded-md border border-theme-border/50 bg-theme-panel/40 px-2.5 py-1.5 flex items-center justify-between text-[11px] font-mono">
            <span className="text-theme-muted flex items-center gap-1.5">
              <Layers className="w-3 h-3 text-theme-accent/80" />
              Pins
            </span>
            <span
              className={
                isPinLimitReached
                  ? "text-amber-400 font-semibold"
                  : "text-theme-text font-semibold"
              }
            >
              {contextStats.pinnedCount}/5
            </span>
          </div>

          <div className="rounded-md border border-theme-border/50 bg-theme-panel/40 px-2.5 py-1.5 flex items-center justify-between text-[11px] font-mono">
            <span className="text-theme-muted flex items-center gap-1.5">
              <Scissors className="w-3 h-3 text-theme-muted" />
              Pruned
            </span>
            <span className="text-theme-text font-semibold">
              {contextStats.prunedCount}
            </span>
          </div>
        </div>
      </div>

      {/* Payload Map */}
      <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
        <div className="flex items-center justify-between px-1 pb-1">
          <span className="text-[10px] font-semibold text-theme-muted uppercase tracking-wider">
            Payload Map
          </span>
          <span className="text-[10px] font-mono text-theme-muted/70">
            {messages.length} nodes
          </span>
        </div>

        {messages.map((msg, index) => {
          const estimatedTokens = Math.ceil((msg.content || "").length / 4);
          const isUser = msg.role === "user";

          // Evaluate if an unpinned/unpruned message has been pushed out of the 8-turn budget
          const isAgedOut =
            !msg.isPinned &&
            !msg.isPruned &&
            !activeConversationalBuffer.includes(msg);

          // Determine structural pinning blocks based on context states
          const canPinThisNode = msg.isPinned || !isPinLimitReached;

          const railClass = msg.isPruned
            ? "border-l-2 border-l-amber-500/50 bg-theme-panel/15 border-theme-border/30 opacity-55"
            : msg.isPinned
              ? "border-l-2 border-l-theme-accent bg-theme-panel/70 border-theme-accent/50"
              : isAgedOut
                ? "border-l-2 border-l-theme-border/40 bg-theme-bg/20 border-theme-border/30 opacity-45"
                : "border-l-2 border-l-theme-border bg-theme-panel/40 border-theme-border/50 hover:border-theme-border";

          return (
            <div
              key={index}
              className={`group rounded-lg border px-2.5 py-2 flex flex-col gap-1.5 transition-colors ${railClass}`}
            >
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`font-semibold truncate ${
                      msg.isPruned
                        ? "text-amber-400/90"
                        : isAgedOut
                          ? "text-theme-muted"
                          : isUser
                            ? "text-theme-accent"
                            : "text-theme-text/80"
                    }`}
                  >
                    {isUser ? "USER" : "REPLY"}
                  </span>
                  {msg.isPinned && (
                    <span className="px-1 py-0.5 rounded bg-theme-accent/15 text-theme-accent text-[9px] uppercase leading-none">
                      pinned
                    </span>
                  )}
                  {isAgedOut && !msg.isPruned && (
                    <span className="px-1 py-0.5 rounded bg-theme-bg/60 text-theme-muted text-[9px] uppercase leading-none">
                      aged
                    </span>
                  )}
                </div>

                <span className="text-theme-muted shrink-0">
                  ~{estimatedTokens}t
                </span>
              </div>

              <p
                className={`text-[11px] leading-snug line-clamp-2 wrap-break-words ${
                  msg.isPruned
                    ? "line-through text-theme-muted/70"
                    : "text-theme-text/90"
                }`}
              >
                {msg.content || (
                  <span className="italic text-theme-muted">Streaming…</span>
                )}
              </p>

              <div className="flex items-center justify-end gap-1 pt-0.5">
                <button
                  type="button"
                  disabled={!canPinThisNode}
                  onClick={() => toggleMessagePin(index)}
                  title={
                    msg.isPinned
                      ? "Unanchor from Core Context"
                      : !canPinThisNode
                        ? "Context Budget Full (Max 5 Unique Pins)"
                        : isAgedOut
                          ? "Rescue context back to Core Anchors"
                          : "Anchor to Permanent Context"
                  }
                  className={`p-1 rounded border transition-colors active:scale-95 ${
                    msg.isPinned
                      ? "bg-theme-accent border-theme-accent text-theme-bg cursor-pointer"
                      : !canPinThisNode
                        ? "bg-theme-bg/30 border-theme-border/30 text-theme-muted/30 cursor-not-allowed"
                        : "bg-theme-bg/50 border-theme-border/60 text-theme-muted hover:bg-theme-accent hover:border-theme-accent hover:text-theme-bg cursor-pointer"
                  }`}
                >
                  <Pin className="w-3 h-3" />
                </button>

                <button
                  type="button"
                  onClick={() => toggleMessagePrune(index)}
                  title={
                    msg.isPruned
                      ? "Restore Context Visibility"
                      : "Surgically Prune from Context Memory"
                  }
                  className={`p-1 rounded border transition-colors cursor-pointer active:scale-95 ${
                    msg.isPruned
                      ? "bg-amber-500/20 border-amber-500/50 text-amber-300"
                      : "bg-theme-bg/50 border-theme-border/60 text-theme-muted hover:text-red-400 hover:border-red-500/40"
                  }`}
                >
                  <Scissors className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div className="px-3.5 py-2.5 bg-theme-bg/40 border-t border-theme-border/60 flex items-center gap-2 font-mono text-[10px] text-theme-muted shrink-0">
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            model ? "bg-theme-accent" : "bg-theme-muted/40"
          }`}
        />
        <span className="truncate">{model || "No Target Connected"}</span>
      </div>
    </aside>
  );
};
