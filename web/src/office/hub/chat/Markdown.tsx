// A small Markdown reader for agent replies: paragraphs, headings, bullet and numbered lists,
// fenced code blocks, quotes, inline code, bold, italic and links (shown, not followed: the
// office page must not navigate). Builds React elements only, never HTML strings.

import { Fragment, type ReactNode } from "react";

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  // Code first (its insides are literal), then links, bold, italic.
  const re = /(`[^`]+`)|(\[[^\]]+\]\([^)\s]+\))|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    const k = `${key}-${i++}`;
    if (m[1]) out.push(<code key={k}>{t.slice(1, -1)}</code>);
    else if (m[2]) {
      const label = t.slice(1, t.indexOf("]("));
      const href = t.slice(t.indexOf("](") + 2, -1);
      out.push(
        <span key={k} className="md-link" title={href}>
          {label}
        </span>,
      );
    } else if (m[3]) out.push(<strong key={k}>{inline(t.slice(2, -2), k)}</strong>);
    else out.push(<em key={k}>{inline(t.slice(1, -1), k)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

type Node =
  | { kind: "p"; text: string }
  | { kind: "h"; level: number; text: string }
  | { kind: "code"; lang: string; text: string }
  | { kind: "quote"; text: string }
  | { kind: "ul" | "ol"; items: string[] };

function parse(src: string): Node[] {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const out: Node[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: "p", text: para.join("\n") });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^\s*```(\S*)/.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++]);
      out.push({ kind: "code", lang: fence[1], text: body.join("\n") });
      continue;
    }
    const head = /^(#{1,4})\s+(.*)$/.exec(line);
    if (head) {
      flush();
      out.push({ kind: "h", level: head[1].length, text: head[2] });
      continue;
    }
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const number = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || number) {
      flush();
      const kind = bullet ? "ul" : "ol";
      const prev = out[out.length - 1];
      const text = (bullet ?? number)![1];
      if (prev && prev.kind === kind) prev.items.push(text);
      else out.push({ kind, items: [text] });
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      flush();
      const text = line.replace(/^\s*>\s?/, "");
      const prev = out[out.length - 1];
      if (prev && prev.kind === "quote") prev.text += `\n${text}`;
      else out.push({ kind: "quote", text });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    para.push(line);
  }
  flush();
  return out;
}

export function Markdown({ text }: { text: string }) {
  return (
    <>
      {parse(text).map((n, i) => {
        const k = `b${i}`;
        switch (n.kind) {
          case "p":
            return (
              <p key={k}>
                {n.text.split("\n").map((l, j) => (
                  <Fragment key={j}>
                    {j > 0 && <br />}
                    {inline(l, `${k}-${j}`)}
                  </Fragment>
                ))}
              </p>
            );
          case "h":
            return n.level <= 2 ? <h3 key={k}>{inline(n.text, k)}</h3> : <h4 key={k}>{inline(n.text, k)}</h4>;
          case "code":
            return (
              <pre key={k} data-lang={n.lang || undefined}>
                <code>{n.text}</code>
              </pre>
            );
          case "quote":
            return <blockquote key={k}>{inline(n.text, k)}</blockquote>;
          default: {
            const List = n.kind;
            return (
              <List key={k}>
                {n.items.map((it, j) => (
                  <li key={j}>{inline(it, `${k}-${j}`)}</li>
                ))}
              </List>
            );
          }
        }
      })}
    </>
  );
}
