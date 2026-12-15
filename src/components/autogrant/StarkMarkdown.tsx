import { Fragment, type ReactNode } from "react";
import { cn } from "@/lib/utils";

// Stark answers in light markdown. Rendering it keeps ** and - out of the chat
// instead of showing the raw characters.
const INLINE_TOKEN =
  /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|\*[^*\n]+\*|https?:\/\/[^\s<>"']+)/g;

function renderInline(source: string): ReactNode[] {
  return source
    .split(INLINE_TOKEN)
    .filter((part) => part !== "")
    .map((part, index) => {
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        return (
          <strong key={index} className="font-semibold text-foreground">
            {part.slice(2, -2)}
          </strong>
        );
      }
      if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
        return (
          <code
            key={index}
            className="rounded bg-background/70 px-1 py-0.5 font-mono text-[11px] text-primary"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
      if (link) {
        return (
          <a
            key={index}
            href={link[2]}
            target="_blank"
            rel="noreferrer"
            className="break-words underline decoration-primary/60 underline-offset-2 hover:text-primary"
          >
            {link[1]}
          </a>
        );
      }
      if (/^https?:\/\//u.test(part)) {
        const bare = /^(https?:\/\/[^\s<>"']+?)([.,;:!?)]*)$/u.exec(part);
        const url = bare?.[1] ?? part;
        const trailing = bare?.[2] ?? "";
        return (
          <Fragment key={index}>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="break-words underline decoration-primary/60 underline-offset-2 hover:text-primary"
            >
              {url}
            </a>
            {trailing}
          </Fragment>
        );
      }
      if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
        return (
          <em key={index} className="italic">
            {part.slice(1, -1)}
          </em>
        );
      }
      return <Fragment key={index}>{part}</Fragment>;
    });
}

export function StarkMarkdown({ text, className }: { text: string; className?: string }) {
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push(<p key={`p-${blocks.length}`}>{renderInline(paragraph.join(" "))}</p>);
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    const items = list.items.map((item, index) => (
      <li key={index} className="pl-0.5">
        {renderInline(item)}
      </li>
    ));
    blocks.push(
      list.ordered ? (
        <ol key={`ol-${blocks.length}`} className="list-decimal space-y-1 pl-4">
          {items}
        </ol>
      ) : (
        <ul key={`ul-${blocks.length}`} className="list-disc space-y-1 pl-4 marker:text-primary/70">
          {items}
        </ul>
      ),
    );
    list = null;
  };

  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }
    if (/^(-{3,}|_{3,}|\*{3,})$/.test(line)) {
      flushParagraph();
      flushList();
      blocks.push(<hr key={`hr-${blocks.length}`} className="border-border" />);
      continue;
    }
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const numbered = /^(\d+)[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      flushParagraph();
      const ordered = Boolean(numbered);
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push(bullet ? (bullet[1] ?? "") : (numbered?.[2] ?? ""));
      continue;
    }
    if (line.startsWith("#")) {
      flushParagraph();
      flushList();
      blocks.push(
        <p key={`h-${blocks.length}`} className="font-semibold text-foreground">
          {renderInline(line.replace(/^#+\s*/u, ""))}
        </p>,
      );
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushParagraph();
  flushList();

  return <div className={cn("space-y-2", className)}>{blocks}</div>;
}
