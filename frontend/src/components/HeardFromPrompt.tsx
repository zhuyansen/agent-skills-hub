import { useState } from "react";
import { trackEvent } from "../lib/analytics";

const STORAGE_KEY = "ash_heard_from";

export const HEARD_FROM_SOURCES = [
  "ChatGPT",
  "Claude",
  "Perplexity",
  "Google AI",
  "X / Twitter",
  "Google Search",
  "Friend / Community",
] as const;

export type HeardFromSource = (typeof HEARD_FROM_SOURCES)[number];

function readSavedSource(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveSource(source: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, source);
  } catch {
    // Private browsing or blocked storage — analytics event was already sent.
  }
}

interface HeardFromPromptProps {
  surface: string;
  zh: boolean;
}

/** Non-intrusive 1-click attribution prompt wired to GA4 + PostHog (sendBeacon). */
export function HeardFromPrompt({ surface, zh }: HeardFromPromptProps) {
  const [selected, setSelected] = useState<string>(readSavedSource);

  const handleSelect = (source: HeardFromSource) => {
    setSelected(source);
    saveSource(source);
    trackEvent("heard_from_selected", { source, surface });
  };

  if (selected) {
    return (
      <p className="mt-8 text-xs text-gray-500 dark:text-gray-400">
        {zh ? `谢谢反馈（${selected}）。` : `Thanks for sharing (${selected}).`}
      </p>
    );
  }

  return (
    <section
      aria-label={zh ? "你是从哪里知道我们的" : "How did you hear about us"}
      className="mt-8 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4"
    >
      <p className="text-sm font-medium text-gray-800 dark:text-gray-200 mb-3">
        {zh ? "顺便问一句：你是从哪里知道我们的？" : "Quick question: how did you hear about us?"}
      </p>
      <div className="flex flex-wrap gap-2">
        {HEARD_FROM_SOURCES.map((source) => (
          <button
            key={source}
            type="button"
            onClick={() => handleSelect(source)}
            className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-xs font-medium text-gray-700 dark:text-gray-200 hover:border-indigo-500 hover:text-indigo-600 dark:hover:border-indigo-400 dark:hover:text-indigo-300 transition-colors cursor-pointer"
          >
            {source}
          </button>
        ))}
      </div>
    </section>
  );
}
