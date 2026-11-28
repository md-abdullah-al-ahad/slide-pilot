import { Fragment } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

const notation =
  /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([^\n]+?\\\)|(?<![\\\d])\$(?![\s\d$])[^$\n]+?(?<!\s)\$(?!\d))/g;

export function MathText({ text }: { text: string }) {
  if (!text.includes("$") && !text.includes("\\")) return text;
  return text.split(notation).map((part, index) => {
    if (index % 2 === 0) return <Fragment key={index}>{part}</Fragment>;
    const displayMode = part.startsWith("$$") || part.startsWith("\\[");
    const delimiter = part.startsWith("$$") || part.startsWith("\\") ? 2 : 1;
    try {
      const markup = katex.renderToString(part.slice(delimiter, -delimiter), {
        displayMode,
        throwOnError: true,
        trust: false,
        maxExpand: 100,
      });
      return (
        <span
          key={index}
          className={
            displayMode ? "my-2 block max-w-full overflow-x-auto" : undefined
          }
          dangerouslySetInnerHTML={{ __html: markup }}
        />
      );
    } catch {
      return <Fragment key={index}>{part}</Fragment>;
    }
  });
}
