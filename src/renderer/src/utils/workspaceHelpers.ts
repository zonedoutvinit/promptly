//src/renderer/src/utils/workspaceHelpers.ts
import {
  ArtifactVersion,
  CitedRange,
  NumberedDiffLine,
  WorkspaceLanguage,
} from "@renderer/types";
import { computeLineDiff } from "./streamSanitizers";

export const WORKSPACE_SYSTEM_DIRECTIVE = `You are in Workspace Mode. Put file code/text inside XML tags, and put only a 1-sentence note outside.

To create a new file, follow this exact format:
<artifact_create title="example.py" language="python">
def greet(name: str) -> str:
    return f"Hello, {name}"
</artifact_create>
Created example.py with a greeting helper.

To edit the active file, output only exact search/replace patches:
<artifact_patch>
<search>
def greet(name: str) -> str:
    return f"Hello, {name}"
</search>
<replace>
def greet(name: str, excited: bool = False) -> str:
    suffix = "!" if excited else ""
    return f"Hello, {name}{suffix}"
</replace>
</artifact_patch>
Updated greet to support an optional exclamation mark.`;

// Helper: Match <search> block with exact match first, then whitespace-normalized fallback
export function applySearchReplacePatch(
  sourceContent: string,
  searchBlock: string,
  replaceBlock: string,
): { nextContent: string; matched: boolean } {
  const normalizedSearch = searchBlock.replace(/\r\n/g, "\n");
  const normalizedReplace = replaceBlock.replace(/\r\n/g, "\n");
  const normalizedSource = sourceContent.replace(/\r\n/g, "\n");

  // Pass 1: Exact match
  if (normalizedSource.includes(normalizedSearch)) {
    return {
      nextContent: normalizedSource.replace(
        normalizedSearch,
        normalizedReplace,
      ),
      matched: true,
    };
  }

  // Pass 2: Line-trimmed match (helps 2B models with minor indentation/trailing space drift)
  const searchLines = normalizedSearch.split("\n");
  const sourceLines = normalizedSource.split("\n");
  const replaceLines = normalizedReplace.split("\n");

  if (searchLines.length > 0 && searchLines.every((l) => l.trim() === "")) {
    return { nextContent: sourceContent, matched: false };
  }

  for (
    let startIdx = 0;
    startIdx <= sourceLines.length - searchLines.length;
    startIdx++
  ) {
    let allMatch = true;
    for (let offset = 0; offset < searchLines.length; offset++) {
      if (
        sourceLines[startIdx + offset].trim() !== searchLines[offset].trim()
      ) {
        allMatch = false;
        break;
      }
    }

    if (allMatch) {
      // Preserve base indentation of first matched line if replace starts cleanly
      const baseIndent = sourceLines[startIdx].match(/^\s*/)?.[0] || "";
      const adjustedReplace = replaceLines.map((line, idx) => {
        if (idx === 0 && !/^\s/.test(line) && baseIndent) {
          return baseIndent + line;
        }
        return line;
      });

      const updatedLines = [
        ...sourceLines.slice(0, startIdx),
        ...adjustedReplace,
        ...sourceLines.slice(startIdx + searchLines.length),
      ];

      return {
        nextContent: updatedLines.join("\n"),
        matched: true,
      };
    }
  }

  return { nextContent: sourceContent, matched: false };
}

export const normalizeWorkspaceLanguage = (
  lang?: string,
): WorkspaceLanguage => {
  switch ((lang || "").trim().toLowerCase()) {
    case "python":
    case "py":
      return "python";
    case "typescript":
    case "ts":
      return "typescript";
    case "tsx":
      return "tsx";
    case "javascript":
    case "js":
      return "javascript";
    case "jsx":
      return "jsx";
    case "html":
      return "html";
    case "css":
      return "css";
    case "json":
      return "json";
    case "sql":
      return "sql";
    case "bash":
    case "sh":
    case "shell":
      return "bash";
    case "rust":
    case "rs":
      return "rust";
    case "go":
      return "go";
    default:
      return "markdown";
  }
};

export const getExtensionForLanguage = (lang: string): string => {
  switch (lang.toLowerCase()) {
    case "python":
    case "py":
      return "py";
    case "typescript":
    case "ts":
      return "ts";
    case "tsx":
      return "tsx";
    case "javascript":
    case "js":
      return "js";
    case "jsx":
      return "jsx";
    case "html":
      return "html";
    case "css":
      return "css";
    case "json":
      return "json";
    case "sql":
      return "sql";
    case "bash":
    case "sh":
    case "shell":
      return "sh";
    case "rust":
    case "rs":
      return "rs";
    case "go":
      return "go";
    default:
      return "md";
  }
};

export const WORKSPACE_LANGUAGE_OPTIONS: [WorkspaceLanguage, string][] = [
  ["markdown", "Markdown (.md)"],
  ["python", "Python (.py)"],
  ["typescript", "TypeScript (.ts)"],
  ["tsx", "TSX (.tsx)"],
  ["javascript", "JavaScript (.js)"],
  ["jsx", "JSX (.jsx)"],
  ["html", "HTML (.html)"],
  ["css", "CSS (.css)"],
  ["json", "JSON (.json)"],
  ["sql", "SQL (.sql)"],
  ["bash", "Bash (.sh)"],
  ["rust", "Rust (.rs)"],
  ["go", "Go (.go)"],
];

export const PREVIEWABLE_WORKSPACE_LANGUAGES = new Set<WorkspaceLanguage>([
  "html",
  "css",
  "markdown",
]);

export function buildWorkspacePreviewSrcDoc(
  language: WorkspaceLanguage,
  content: string,
): string {
  if (language === "html") return content;
  if (language === "css") {
    return `<!doctype html><html><head><style>${content}</style></head><body><div class="preview-box">CSS Preview Surface</div></body></html>`;
  }
  const escaped = content
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<!doctype html><html><head><style>body{font-family:system-ui,sans-serif;padding:16px;line-height:1.5;color:#e5e7eb;background:#111827;}pre{white-space:pre-wrap;word-break:break-word;}</style></head><body><pre>${escaped}</pre></body></html>`;
}

export function computeCitedRange(
  content: string,
  highlightedCitation: { artifactId: string; text: string } | null,
  activeArtifactId: string | undefined,
): CitedRange | null {
  if (
    !highlightedCitation ||
    !activeArtifactId ||
    highlightedCitation.artifactId !== activeArtifactId ||
    !content
  ) {
    return null;
  }

  const needle = highlightedCitation.text.trim();
  if (!needle) return null;

  let idx = content.indexOf(needle);
  let matchLen = needle.length;

  if (idx === -1) {
    const firstLine = needle
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean);
    if (firstLine) {
      idx = content.indexOf(firstLine);
      matchLen = firstLine.length;
    }
  }

  if (idx === -1) return null;

  const startLine = content.slice(0, idx).split("\n").length;
  const endLine =
    startLine + content.slice(idx, idx + matchLen).split("\n").length - 1;

  return { startLine, endLine, startChar: idx, endChar: idx + matchLen };
}

export function buildNumberedDiffLines(
  versions: ArtifactVersion[],
  currentVersion: number,
  currentContent: string,
): NumberedDiffLine[] {
  if (versions.length < 2) return [];
  const idx = versions.findIndex((v) => v.version === currentVersion);
  const prev = versions[idx > 0 ? idx - 1 : 0];

  let oldLine = 1;
  let newLine = 1;
  return computeLineDiff(prev.content, currentContent).map((line) => ({
    ...line,
    oldNum: line.type === "added" ? null : oldLine++,
    newNum: line.type === "removed" ? null : newLine++,
  }));
}
