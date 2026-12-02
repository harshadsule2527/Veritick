import React from "react";

/**
 * Renders the small Markdown subset the AI writes (paragraphs, "*"/"-"/"1." lists, **bold**, *italic*, `code`)
 * as React elements. No HTML is ever injected, so model output can't add markup or scripts.
 */
export const RichText: React.FC<{ text: string; className?: string }> = ({ text, className = "" }) => {
  const blocks: React.ReactNode[] = [];
  let list: { ordered: boolean; start: number; items: string[] } | null = null;
  let para: string[] = [];

  const flushPara = () => {
    if (para.length) blocks.push(<p key={blocks.length}>{inline(para.join(" "))}</p>);
    para = [];
  };
  const flushList = () => {
    if (!list) return;
    const items = list.items.map((it, i) => <li key={i}>{inline(it)}</li>);
    blocks.push(
      list.ordered ? (
        <ol key={blocks.length} start={list.start} className="list-decimal space-y-1 pl-5">
          {items}
        </ol>
      ) : (
        <ul key={blocks.length} className="list-disc space-y-1 pl-5 marker:text-ink-3">
          {items}
        </ul>
      )
    );
    list = null;
  };

  // Models sometimes slip in inline LaTeX ("$2 \times \text{ATR}$"); show it as plain text.
  const clean = text
    .replace(/\r\n/g, "\n")
    .replace(/\$([^$\n]*\\[^$\n]*)\$/g, (_, m: string) =>
      m
        .replace(/\\times/g, "×")
        .replace(/\\cdot/g, "·")
        .replace(/\\(?:text|mathrm)\{([^}]*)\}/g, "$1")
        .replace(/\\%/g, "%")
        .replace(/\s+/g, " ")
        .trim()
    );

  for (const raw of clean.split("\n")) {
    const line = raw.trim();
    const bullet = /^[*\-•]\s+(.*)$/.exec(line);
    const numbered = /^(\d+)[.)]\s+(.*)$/.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (!line) {
      flushPara();
      flushList();
    } else if (bullet || numbered) {
      flushPara();
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flushList();
      if (!list) list = { ordered, start: numbered ? Number(numbered[1]) : 1, items: [] };
      list.items.push(bullet ? bullet[1] : numbered![2]);
    } else if (heading) {
      flushPara();
      flushList();
      blocks.push(
        <p key={blocks.length} className="font-semibold text-ink">
          {inline(heading[1])}
        </p>
      );
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara();
  flushList();

  return <div className={`space-y-3 ${className}`}>{blocks}</div>;
};

function inline(s: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`|\*([^*\s][^*]*)\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const k = out.length;
    if (m[2] ?? m[3]) out.push(<strong key={k} className="font-semibold text-ink">{m[2] ?? m[3]}</strong>);
    else if (m[4]) out.push(<code key={k} className="rounded-sm bg-hover px-1 font-mono text-[0.92em]">{m[4]}</code>);
    else out.push(<em key={k}>{m[5]}</em>);
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}
