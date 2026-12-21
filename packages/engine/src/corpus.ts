import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import type { Chunk, Document, Issue, Mode } from "./domain";

type Node = DefaultTreeAdapterTypes.Node;

export function tokenize(value: string): string[] {
  return (
    value
      .normalize("NFKC")
      .toLowerCase()
      .match(
        /--?[\p{L}\p{N}][\p{L}\p{N}_-]*|[\p{L}\p{N}_]+(?:[./:@-][\p{L}\p{N}_]+)*/gu,
      ) ?? []
  );
}

function sections(html: string, fallback: string) {
  const blocks = [{ heading: fallback, text: "" }];
  const skip = new Set(["script", "style", "template"]);
  function text(node: Node): string {
    if (node.nodeName === "#text" && "value" in node) return node.value;
    if (skip.has(node.nodeName)) return "";
    return "childNodes" in node ? node.childNodes.map(text).join("") : "";
  }
  function walk(node: Node) {
    if (skip.has(node.nodeName)) return;
    if (/^h[1-6]$/.test(node.nodeName)) {
      blocks.push({ heading: text(node).trim() || fallback, text: "" });
      return;
    }
    if (node.nodeName === "#text" && "value" in node)
      blocks[blocks.length - 1].text += node.value;
    if ("childNodes" in node) node.childNodes.forEach(walk);
    if (/^(p|div|li|pre|br|tr|table|section)$/.test(node.nodeName))
      blocks[blocks.length - 1].text += "\n";
  }
  walk(parseFragment(html));
  return blocks.filter((block) => block.text.trim());
}

export function confluenceText(html: string, title: string): string {
  return sections(html, title)
    .map(({ heading, text }) => `${heading}\n${text.trim()}`)
    .join("\n\n");
}

function splitWindow(text: string): string[] {
  const clean = text.trim();
  if (!clean) return [];
  // Keep code spans and whitespace intact so displayed quotes match the stored chunk.
  const words = [...clean.matchAll(/\S+/g)];
  const result: string[] = [];
  for (let start = 0; start < words.length;) {
    const end = Math.min(start + 650, words.length);
    result.push(
      clean
        .slice(
          words[start].index,
          end === words.length ? clean.length : words[end].index,
        )
        .trim(),
    );
    if (end === words.length) break;
    start = end - 50;
  }
  return result;
}

export function snapshot(
  records: readonly Document[],
  issue: Issue,
  mode: Mode,
  countExpert = true,
): { chunks: Chunk[]; exclusions: string[] } {
  const cutoff = Date.parse(issue.at);
  const escaped = issue.key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const directLink = new RegExp(
    `(?:/browse/|issuekey=|ri:content-title=["'])${escaped}(?![0-9a-z-])`,
    "i",
  );
  const excludedKeys = new Set(
    [issue.key, ...issue.relatedKeys].map((key) => key.toUpperCase()),
  );
  const answerPages = new Set(issue.answerPageIds);
  const eligible = records.filter(
    (record) => mode === "today" || Date.parse(record.at) <= cutoff,
  );
  const newest = new Map<string, Document>();
  for (const record of eligible) {
    if (record.source !== "confluence") continue;
    const prior = newest.get(record.ref);
    if (!prior || (record.version ?? 0) > (prior.version ?? 0))
      newest.set(record.ref, record);
  }
  const exclusions: string[] = [];
  const chunks = eligible.flatMap((record) => {
    if (record.source === "confluence" && newest.get(record.ref) !== record)
      return [];
    if (
      (record.issueKey && excludedKeys.has(record.issueKey.toUpperCase())) ||
      directLink.test(record.text) ||
      (record.source === "confluence" && answerPages.has(record.ref)) ||
      (!countExpert && record.author === issue.resolver)
    ) {
      exclusions.push(record.id);
      return [];
    }
    const blocks =
      record.source === "confluence"
        ? sections(record.text, record.title)
        : [{ heading: record.title, text: record.text }];
    return blocks.flatMap(({ heading, text }, section) =>
      splitWindow(text).map((value, index) => ({
        ...record,
        id: `${record.id}:${section}:${index}`,
        heading,
        text: value,
      })),
    );
  });
  return { chunks, exclusions };
}

export class BM25 {
  private readonly rows: {
    chunk: Chunk;
    counts: Map<string, number>;
    length: number;
    heading: Set<string>;
  }[];
  private readonly df = new Map<string, number>();
  private readonly average: number;

  constructor(
    chunks: readonly Chunk[],
    private readonly k1 = 1.2,
    private readonly b = 0.75,
  ) {
    this.rows = chunks.map((chunk) => {
      const words = tokenize(chunk.text);
      const counts = new Map<string, number>();
      const heading = new Set(tokenize(chunk.heading));
      for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
      for (const word of new Set([...counts.keys(), ...heading])) {
        this.df.set(word, (this.df.get(word) ?? 0) + 1);
      }
      return { chunk, counts, heading, length: words.length };
    });
    this.average =
      this.rows.reduce((sum, row) => sum + row.length, 0) /
        (this.rows.length || 1) || 1;
  }

  search(query: string, limit = 8): { chunk: Chunk; score: number }[] {
    const words = [...new Set(tokenize(query))];
    return this.rows
      .map(({ chunk, counts, heading, length }) => {
        const norm = this.k1 * (1 - this.b + (this.b * length) / this.average);
        const score = words.reduce((sum, word) => {
          const frequency =
            (counts.get(word) ?? 0) + (heading.has(word) ? 2 : 0);
          const df = this.df.get(word) ?? 0;
          const idf = Math.log1p((this.rows.length - df + 0.5) / (df + 0.5));
          return sum + (idf * (frequency * (this.k1 + 1))) / (frequency + norm);
        }, 0);
        return { chunk, score };
      })
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || a.chunk.id.localeCompare(b.chunk.id))
      .slice(0, limit);
  }
}
