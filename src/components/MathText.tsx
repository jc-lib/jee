import React from 'react';
import katex from 'katex';

interface MathTextProps {
  text: string;
  className?: string;
}

function balanceBraces(expr: string): string {
  let depth = 0;
  let out = '';
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    const prev = i > 0 ? expr[i - 1] : '';
    if (ch === '{' && prev !== '\\') {
      depth += 1;
      out += ch;
    } else if (ch === '}' && prev !== '\\') {
      if (depth > 0) {
        depth -= 1;
        out += ch;
      }
    } else {
      out += ch;
    }
  }
  if (depth > 0) out += '}'.repeat(depth);
  return out;
}

/**
 * Repairs common OCR / JEE CSV LaTeX syntax defects so KaTeX renders cleanly
 * instead of displaying red raw error text:
 * - \AA -> \text{\AA}
 * - OCR-scrambled integral limits like \int_{-log}^{log}^{e}_{e}^{2}_{2}
 * - OCR trig powers swallowing the angle like sin^{2\theta} -> \sin^{2}\theta
 * - Floating / argumentless \sqrt tokens like {\sqrt{1+5}}^{\sqrt} or trailing \sqrt
 * - Double superscripts/subscripts (^{a}^{b}, _{a}_{b}, X_{a}^{b}_{c})
 * - Bare trig/log operators in math mode (sin, cos, log -> \sin, \cos, \log)
 * - Unbalanced { } braces
 */
function extractBraceGroup(s: string, start: number): { content: string; end: number } | null {
  if (s[start] !== '{') return null;
  let depth = 0;
  for (let i = start; i < s.length; i++) {
    if (s[i] === '{' && s[i - 1] !== '\\') depth += 1;
    else if (s[i] === '}' && s[i - 1] !== '\\') {
      depth -= 1;
      if (depth === 0) return { content: s.slice(start + 1, i), end: i + 1 };
    }
  }
  return null;
}

function insertDisplacedSqrt(part: string, count: number): string {
  let p = part.trim();
  if (count <= 0) return p;
  if (count === 2 && /^(\d+)\s*([+\-])\s*(\d+)$/.test(p)) {
    return p.replace(/^(\d+)\s*([+\-])\s*(\d+)$/, '\\sqrt{$1} $2 \\sqrt{$3}');
  }
  for (let k = 0; k < count; k++) {
    if (/(^|[^\d\\^_{}])(\d+)\s+(\d+)(?![\d])/.test(p)) {
      p = p.replace(/(^|[^\d\\^_{}])(\d+)\s+(\d+)(?![\d])/, '$1$2\\sqrt{$3}');
    } else if (/i\s+(\d+)/.test(p)) {
      p = p.replace(/i\s+(\d+)/, 'i\\sqrt{$1}');
    } else if (/^(-?\s*)(\d+)$/.test(p)) {
      p = p.replace(/^(-?\s*)(\d+)$/, '$1\\sqrt{$2}');
    } else if (/^(-?\s*)(\d+)\s*([A-Za-z\\].*)$/.test(p) && !/[+\-]/.test(p.slice(1))) {
      p = p.replace(/^(-?\s*)(\d+)\s*([A-Za-z\\].*)$/, '$1\\sqrt{$2}$3');
    } else if (/^(\(?)\s*(-?\s*1)\s*([+\-])\s*(\d+)(\)?)$/.test(p)) {
      p = p.replace(/^(\(?)\s*(-?\s*1)\s*([+\-])\s*(\d+)(\)?)$/, '$1$2 $3 \\sqrt{$4}$5');
    } else if (/^(\(?)\s*(\d+)\s*([+\-])\s*1(\)?)$/.test(p)) {
      p = p.replace(/^(\(?)\s*(\d+)\s*([+\-])\s*1(\)?)$/, '$1\\sqrt{$2} $3 1$4');
    } else if (/^([a-zA-Z]|\\(?:alpha|beta|gamma|theta|lambda|mu|pi|omega))$/.test(p)) {
      p = `\\sqrt{${p}}`;
    } else if (/^(\d+)\s*([+\-])\s+(\d+)$/.test(p)) {
      p = p.replace(/^(\d+)\s*([+\-])\s+(\d+)$/, '$1 $2 \\sqrt{$3}');
    } else {
      p = p.replace(/(\d+)/, '\\sqrt{$1}');
    }
  }
  return p;
}

function restoreFractionDisplacedSqrts(expr: string): string {
  let s = expr;
  let pos = 0;
  while (pos < s.length) {
    const idx = s.indexOf('\\frac', pos);
    if (idx === -1) break;
    const g1 = extractBraceGroup(s, idx + 5);
    if (!g1) {
      pos = idx + 5;
      continue;
    }
    const g2 = extractBraceGroup(s, g1.end);
    if (!g2) {
      pos = g1.end;
      continue;
    }
    const rest = s.slice(g2.end);
    const sqMatch = rest.match(/^((?:\s*[\^_]\{\s*\\sqrt(?:\s*\\sqrt)*\s*\})+)/);
    if (sqMatch) {
      let nCount = 0;
      let dCount = 0;
      const tokenRe = /([\^_])\{([^}]+)\}/g;
      let tm: RegExpExecArray | null;
      while ((tm = tokenRe.exec(sqMatch[1])) !== null) {
        const cnt = (tm[2].match(/\\sqrt/g) || []).length;
        if (tm[1] === '^') nCount += cnt;
        else dCount += cnt;
      }
      const replacement = `\\frac{${insertDisplacedSqrt(g1.content, nCount)}}{${insertDisplacedSqrt(g2.content, dCount)}}`;
      s = s.slice(0, idx) + replacement + s.slice(g2.end + sqMatch[1].length);
      pos = idx + replacement.length;
    } else {
      pos = g2.end;
    }
  }
  return s;
}

export function normalizeMathExpr(expr: string): string {
  let s = String(expr || '').trim();

  // 1. \AA text-mode macro and OCR double-superscript degree symbol
  s = s
    .replace(/(?<!\\text\{)\\AA\b/g, '\\text{\\AA}')
    .replace(/\\text\{\s*\\AA\s*\}/g, '\\text{\\AA}')
    .replace(/\^\{\s*\^\s*\\circ\s*\}/g, '^{\\circ}');

  // 2. OCR scrambled integral limits: \int_{-log}^{log}^{e}_{e}^{2}_{2} -> \int_{-\log_{e} 2}^{\log_{e} 2}
  s = s.replace(
    /\\int_\{\s*(-?)\s*\\?log\s*\}\^\{\s*\\?log\s*\}\^\{\s*([a-zA-Z0-9]+)\s*\}_\{\s*([a-zA-Z0-9]+)\s*\}\^\{\s*([^}]+)\s*\}_\{\s*([^}]+)\s*\}/gi,
    (_, sign: string, upBase: string, lowBase: string, upArg: string, lowArg: string) =>
      `\\int_{${sign}\\log_{${lowBase}} ${lowArg.trim()}}^{\\log_{${upBase}} ${upArg.trim()}}`
  );

  // 3. OCR floating \sqrt after fraction denominator: \frac{...}{\sqrt{1 + 5}}^{\sqrt} -> \frac{...}{\sqrt{1 + \sqrt{5}}}
  s = s.replace(
    /\\sqrt\{([^{}]+?)\s*([+\-])\s*(\d+)\}\}\^\{\s*\\sqrt\s*\}/g,
    '\\sqrt{$1 $2 \\sqrt{$3}}}'
  );

  // 3b. Restore OCR-displaced \frac{NUM}{DEN}^{\sqrt} and _{\sqrt} into numerator / denominator
  s = restoreFractionDisplacedSqrts(s);

  // 4. Remove any residual invalid argumentless ^{\sqrt}, _{\sqrt}, or dangling bare \sqrt with no operand
  s = s
    .replace(/[\^_]\{\s*\\sqrt(?:\s*\\sqrt)*\s*\}/g, '')
    .replace(/\\sqrt\s+(\d+)(?!\s*\})/g, '\\sqrt{$1}')
    .replace(/\\sqrt(?=\s*(?:$|[}\)\],;+\-=]))/g, '');

  // 5. Fix OCR trig powers that swallowed the angle: 18sin^{2\theta} -> 18\sin^{2}\theta
  s = s.replace(
    /(?<![a-zA-Z\\])(sin|cos|tan|cot|sec|csc)\^\{(\d+)\s*\\?(theta|alpha|beta|gamma|phi|omega)\}/gi,
    (_, fn: string, pow: string, ang: string) => `\\${fn.toLowerCase()}^{${pow}}\\${ang.toLowerCase()}`
  );
  s = s.replace(
    /\\(sin|cos|tan|cot|sec|csc)\^\{(\d+)\s*\\?(theta|alpha|beta|gamma|phi|omega)\}/gi,
    (_, fn: string, pow: string, ang: string) => `\\${fn.toLowerCase()}^{${pow}}\\${ang.toLowerCase()}`
  );

  // 6. Upright math operators when written without backslash inside math mode (e.g. log_{e}, sin\theta)
  s = s.replace(/(?<![a-zA-Z\\])(sin|cos|tan|cot|sec|csc|log|ln)(?=[\^_(\[\s\\]|$)/g, '\\$1');

  // 7. Merge consecutive double superscripts or double subscripts (^{a}^{b} -> ^{a\,b})
  for (let pass = 0; pass < 4; pass++) {
    const prev = s;
    s = s
      .replace(/\^\{([^{}]*)\}\s*\^\{([^{}]*)\}/g, '^{$1\\,$2}')
      .replace(/_\{([^{}]*)\}\s*_\{([^{}]*)\}/g, '_{$1\\,$2}')
      .replace(
        /(\\[a-zA-Z]+|[A-Za-z0-9\)\]}])(\^\{[^{}]*\})(_\{[^{}]*\})(\^\{[^{}]*\})/g,
        '{$1$2$3}$4'
      )
      .replace(
        /(\\[a-zA-Z]+|[A-Za-z0-9\)\]}])(_\{[^{}]*\})(\^\{[^{}]*\})(_\{[^{}]*\})/g,
        '{$1$2$3}$4'
      );
    if (s === prev) break;
  }

  // 8. Balance any unmatched braces
  s = balanceBraces(s);

  return s.trim();
}

function aggressiveFallbackRepair(expr: string): string {
  let s = expr;
  // Strip unmatched \left / \right delimiters
  const leftCount = (s.match(/\\left\b/g) || []).length;
  const rightCount = (s.match(/\\right\b/g) || []).length;
  if (leftCount !== rightCount) {
    s = s.replace(/\\left\s*/g, '').replace(/\\right\s*/g, '');
  }
  // Remove trailing dangling ^ or _
  s = s.replace(/[\^_]\s*$/g, '');
  // Wrap bare tokens after ^ or _ if chained (e.g. a^b^c -> {a^b}^c)
  s = s.replace(/([A-Za-z0-9}])(\^[A-Za-z0-9])(\^[A-Za-z0-9{])/g, '{$1$2}$3');
  s = s.replace(/([A-Za-z0-9}])(_[A-Za-z0-9])(_[A-Za-z0-9{])/g, '{$1$2}$3');
  return balanceBraces(s);
}

function renderLatexSegment(expr: string, displayMode: boolean): string | null {
  const cleaned = normalizeMathExpr(expr);
  if (!cleaned) return null;
  try {
    return katex.renderToString(cleaned, {
      displayMode,
      throwOnError: true,
      strict: false,
      trust: false,
    });
  } catch {
    try {
      return katex.renderToString(aggressiveFallbackRepair(cleaned), {
        displayMode,
        throwOnError: false,
        strict: false,
        trust: false,
      });
    } catch {
      return null;
    }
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
