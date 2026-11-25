// Agent replies as Markdown (GitHub's flavour: tables, task lists, strikethrough, autolinks).
// Raw HTML in a reply stays text. Links open outside the office page. Code blocks are
// highlighted and have a copy button.

import { type ComponentProps, memo, type ReactNode, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";

export type { Components };
import remarkGfm from "remark-gfm";
import { highlight } from "./render/highlight";
import { canOpen, openLink } from "./render/links";

function Code({ className, children, ...rest }: ComponentProps<"code">) {
  const lang = /language-([\w+-]+)/.exec(className ?? "")?.[1];
  const text = String(children ?? "");
  const block = !!lang || text.includes("\n");
  if (!block) return <code {...rest}>{children}</code>;
  const html = highlight(text.replace(/\n$/, ""), lang);
  return html !== null ? <code className={`hljs language-${lang}`} dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text.replace(/\n$/, "")}</code>;
}

function Pre({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const text = textOf(children);
  return (
    <div className="md-pre">
      <pre>{children}</pre>
      <button
        type="button"
        className="md-copy"
        tabIndex={-1}
        aria-label={copied ? "Copied" : "Copy code"}
        onClick={() => {
          void navigator.clipboard?.writeText(text.replace(/\n$/, "")).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          });
        }}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

/** The plain text of rendered children (a code block's, for copying). */
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (typeof node === "object" && "props" in node) return textOf((node.props as { children?: ReactNode }).children);
  return "";
}

const COMPONENTS: Components = {
  a: ({ href, children }) =>
    canOpen(href) ? (
      <a
        className="md-link"
        href={href}
        title={href}
        onClick={(e) => {
          e.preventDefault();
          openLink(href);
        }}
      >
        {children}
      </a>
    ) : (
      <span className="md-link is-local" title={href}>
        {children}
      </span>
    ),
  code: Code,
  pre: Pre,
  table: ({ children }) => (
    <div className="md-table">
      <table>{children}</table>
    </div>
  ),
  img: ({ alt }) => <span className="ac-dim">{alt ? `[${alt}]` : "[image]"}</span>,
  input: ({ checked, type }) => (type === "checkbox" ? <input type="checkbox" checked={!!checked} readOnly tabIndex={-1} /> : null),
};

const PLUGINS = [remarkGfm];

/** `components` replaces some of the usual renderers (the team chat draws its tag links as chips). */
export const Markdown = memo(function Markdown({ text, components }: { text: string; components?: Components }) {
  return (
    <ReactMarkdown remarkPlugins={PLUGINS} components={components ? { ...COMPONENTS, ...components } : COMPONENTS} skipHtml>
      {text}
    </ReactMarkdown>
  );
});
