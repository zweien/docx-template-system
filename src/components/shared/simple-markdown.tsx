import { cn } from "@/lib/utils";

/**
 * 轻量 Markdown 渲染（不引第三方依赖）。
 *
 * 面向占位符备注这类短提示文本，支持：
 *   - 段落与换行（单个换行渲染为 <br>）
 *   - **粗体**、*斜体*、`行内代码`
 *   - "- " 无序列表、"1. " 有序列表
 *   - "> " 引用
 *
 * 全部用 JSX 构建节点，不使用 dangerouslySetInnerHTML，无注入风险。
 */

// 行内语法：`code`、**bold**、*italic*
function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) {
      nodes.push(text.slice(last, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-i${i++}`;
    if (token.startsWith("`")) {
      nodes.push(
        <code key={key} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("**")) {
      nodes.push(<strong key={key} className="font-semibold">{token.slice(2, -2)}</strong>);
    } else {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    }
    last = match.index + token.length;
  }
  if (last < text.length) {
    nodes.push(text.slice(last));
  }
  return nodes;
}

function renderLines(lines: string[]): React.ReactNode[] {
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    // 无序列表
    if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^[-*]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={`b${key++}`} className="ml-4 list-disc space-y-0.5">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ul${key}-${idx}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // 有序列表
    if (/^\d+[.、]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.、]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\d+[.、]\s+/, ""));
        i++;
      }
      blocks.push(
        <ol key={`b${key++}`} className="ml-4 list-decimal space-y-0.5">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ol${key}-${idx}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // 引用
    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && (/^>\s?/.test(lines[i]) || (lines[i].trim() && quote.length > 0))) {
        if (/^>\s?/.test(lines[i])) {
          quote.push(lines[i].replace(/^>\s?/, ""));
        } else {
          quote.push(lines[i]);
        }
        i++;
      }
      blocks.push(
        <blockquote key={`b${key++}`} className="border-l-2 border-border pl-2 italic">
          {renderInline(quote.join(" "), `q${key}`)}
        </blockquote>
      );
      continue;
    }

    // 普通段落（连续非空行，单换行渲染为 <br>）。
    // 列表/引用的判定与上方分支严格一致（如 `**粗体**` 以 * 开头但不是列表行）。
    const isSpecial = (s: string) =>
      /^[-*]\s+/.test(s) || /^\d+[.、]\s+/.test(s) || /^>/.test(s);
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !isSpecial(lines[i])) {
      para.push(lines[i]);
      i++;
    }
    if (para.length === 0) {
      // 兜底：至少消费一行，避免外层循环停滞
      para.push(lines[i] ?? "");
      i++;
    }
    blocks.push(
      <p key={`b${key++}`} className="whitespace-pre-line">
        {renderInline(para.join("\n"), `p${key}`)}
      </p>
    );
  }

  return blocks;
}

export function SimpleMarkdown({
  source,
  className,
}: {
  source: string | null | undefined;
  className?: string;
}) {
  if (!source?.trim()) {
    return null;
  }
  return (
    <div className={cn("space-y-1 leading-relaxed", className)}>
      {renderLines(source.replace(/\r\n/g, "\n").split("\n"))}
    </div>
  );
}
