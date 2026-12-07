import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import katex from "katex";
import "katex/dist/katex.min.css";

function renderKatexHtml(expr, displayMode) {
  const cleaned = expr
    .trim()
    .replace(/(?<!\\)\\\\([a-zA-Z]{2,})/g, "\\$1");

  return katex.renderToString(cleaned, {
    displayMode,
    throwOnError: false,
    strict: false,
  });
}

function extractMath(rawText) {
  const mathItems = [];
  const tokenRegex =
    /(```[\s\S]*?```|`[^`\n]+`|\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)(?<!\\)\$)/g;

  const processed = rawText.replace(tokenRegex, (match) => {
    if (match.startsWith("`")) return match;

    let expr = "";
    let display = false;

    if (match.startsWith("$$") && match.endsWith("$$")) {
      expr = match.slice(2, -2);
      display = true;
    } else if (match.startsWith("\\[") && match.endsWith("\\]")) {
      expr = match.slice(2, -2);
      display = true;
    } else if (match.startsWith("\\(") && match.endsWith("\\)")) {
      expr = match.slice(2, -2);
      display = false;
    } else if (match.startsWith("$") && match.endsWith("$")) {
      expr = match.slice(1, -1);
      display = false;
    } else {
      return match;
    }

    const idx = mathItems.length;
    mathItems.push({ expr, display });
    return display
      ? `\n\n\`KATEXMATH${idx}TOKEN\`\n\n`
      : `\`KATEXMATH${idx}TOKEN\``;
  });

  return { processed, mathItems };
}

export default function MathText({ content, children, isFormula = false }) {
  const raw = content ?? children;
  if (!raw) return null;

  let text = String(raw).trim();

  if (
    isFormula &&
    !text.includes("$") &&
    !text.includes("\\(") &&
    !text.includes("\\[") &&
    /\\[a-zA-Z]{2,}/.test(text)
  ) {
    text = `$$\n${text}\n$$`;
  }

  const { processed, mathItems } = extractMath(text);

  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        code({ children: codeChildren, className, ...props }) {
          const textValue = String(codeChildren).trim();
          const match = /^KATEXMATH(\d+)TOKEN$/.exec(textValue);

          if (match) {
            const item = mathItems[Number(match[1])];
            if (item) {
              const html = renderKatexHtml(item.expr, item.display);
              return (
                <span
                  className={item.display ? "math-display" : "math-inline"}
                  style={
                    item.display
                      ? {
                          display: "block",
                          overflowX: "auto",
                          overflowY: "hidden",
                          margin: "0.75em 0",
                          padding: "4px 0",
                        }
                      : undefined
                  }
                  dangerouslySetInnerHTML={{ __html: html }}
                />
              );
            }
          }

          return (
            <code className={className} {...props}>
              {codeChildren}
            </code>
          );
        },
      }}
    >
      {processed}
    </ReactMarkdown>
  );
}