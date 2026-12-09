import React from 'react';
import katex from 'katex';

interface MathTextProps {
  text: string;
  className?: string;
}

/**
 * Normalizes JEE-specific LaTeX quirks before passing to KaTeX:
 * - Converts bare \AA (text-mode only in KaTeX) to \text{\AA}
 * - Normalizes \( ... \) and \[ ... \] to $ ... $ / $$ ... $$
 * - Preserves chemical arrows, Greek letters, matrices, fractions, roots, and inequalities
 */
function normalizeMathExpr(expr: string): string {
  return expr
    .trim()
    .replace(/(?<!\\text\{)\\AA\b/g, '\\text{\\AA}')
    .replace(/\\text\{\s*\\AA\s*\}/g, '\\text{\\AA}');
}

function renderLatexSegment(expr: string, displayMode: boolean): string | null {
  try {
    return katex.renderToString(normalizeMathExpr(expr), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return null;
  }
}

const RAW_LATEX_RE =
  /\\(?:frac|sqrt|sum|int|lim|sin|cos|tan|cot|sec|csc|log|ln|theta|alpha|beta|gamma|delta|Delta|Omega|omega|lambda|mu|rho|sigma|pi|varepsilon|epsilon|ell|in|notin|le|leq|ge|geq|ne|neq|ll|gg|pm|mp|times|cdot|div|mathbb|rightarrow|to|Rightarrow|rightleftharpoons|xrightarrow|overrightarrow|vec|hat|infty|cup|cap|lor|land|sim|circ|dots|begin|text|mathrm|operatorname|AA)\b/;

export const MathText: React.FC<MathTextProps> = ({ text, className = '' }) => {
  const raw = String(text || '')
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, inner: string) => `$$${inner}$$`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, inner: string) => `$${inner}$`);

  if (!raw.trim()) return null;

  const hasDelimiters = /\$/.test(raw);
  const looksLikeRawLatex = !hasDelimiters && RAW_LATEX_RE.test(raw);

  if (looksLikeRawLatex) {
    const html = renderLatexSegment(raw, false);
    if (!html) return <span className={className}>{raw}</span>;
    return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
  }

  if (!hasDelimiters) {
    return <span className={className}>{raw}</span>;
  }

  const parts: Array<{ type: 'text' | 'inline' | 'block'; value: string }> = [];
  const regex = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: 'text', value: raw.slice(lastIndex, match.index) });
    }
    if (match[1] !== undefined) {
      parts.push({ type: 'block', value: match[1] });
    } else if (match[2] !== undefined) {
      parts.push({ type: 'inline', value: match[2] });
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < raw.length) {
    parts.push({ type: 'text', value: raw.slice(lastIndex) });
  }

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (part.type === 'text') {
          return <React.Fragment key={idx}>{part.value}</React.Fragment>;
        }
        const html = renderLatexSegment(part.value, part.type === 'block');
        if (!html) {
          return <React.Fragment key={idx}>{part.value}</React.Fragment>;
        }
        return (
          <span
            key={idx}
            className={part.type === 'block' ? 'block my-1.5 overflow-x-auto' : 'inline'}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
};
