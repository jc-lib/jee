import { jsPDF } from 'jspdf';
import type { ReviewRow, TestAttempt } from '../types';
import { formatDuration, resolveOptionImageUrl } from './api';

const UNICODE_ASCII_MAP: Record<string, string> = {
  'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'Δ': 'Delta',
  'ε': 'epsilon', 'θ': 'theta', 'λ': 'lambda', 'μ': 'mu', 'ν': 'nu',
  'π': 'pi', 'ρ': 'rho', 'σ': 'sigma', 'τ': 'tau', 'φ': 'phi', 'ω': 'omega', 'Ω': 'Omega',
  '√': 'sqrt', '∫': 'integral', '∑': 'sum', '∏': 'prod', '∞': 'infinity',
  '≤': '<=', '≥': '>=', '≠': '!=', '≈': '~=', '±': '+/-', '×': 'x', '÷': '/',
  '·': '*', '→': '->', '⇒': '=>', '⇔': '<=>', '∈': 'in', '∉': 'not in',
  '∪': 'U', '∩': 'intersect', '⊂': 'subset', '°': ' deg', '²': '^2', '³': '^3',
  '¹': '^1', '⁰': '^0', '⁻¹': '^-1', '⁻': '^-', '⁺': '^+',
  '–': '-', '—': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '…': '...',
};

export function cleanLatexForPdf(input: string): string {
  let s = String(input || '')
    .replace(/\\\[/g, ' ')
    .replace(/\\\]/g, ' ')
    .replace(/\\\(/g, ' ')
    .replace(/\\\)/g, ' ');

  // Convert matrix/cases environments cleanly before stripping braces
  s = s.replace(/\\begin\{(?:[pbvBV]?matrix|cases)\}([\s\S]*?)\\end\{(?:[pbvBV]?matrix|cases)\}/g, (_m, inner: string) => {
    const rows = inner
      .split(/\\\\/)
      .map((r) => r.split('&').map((c) => c.trim()).join(', '))
      .filter(Boolean);
    return `[ ${rows.join(' ; ')} ]`;
  });

  // Unwrap text/operator/vector/hat/mathbb wrappers
  for (let pass = 0; pass < 3; pass++) {
    s = s.replace(/\\(?:text|mathrm|operatorname|mathbf|mathit|mathbb)\s*\{([^{}]*)\}/g, '$1');
    s = s.replace(/\\(?:vec|overrightarrow|overline)\s*\{([^{}]*)\}/g, '$1');
    s = s.replace(/\\hat\s*\{([^{}]*)\}/g, '$1^');
    s = s.replace(/\\xrightarrow\s*\{([^{}]*)\}/g, ' --($1)--> ');
    s = s.replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '($1)/($2)');
    s = s.replace(/\\sqrt\s*\{([^{}]+)\}/g, 'sqrt($1)');
    s = s.replace(/\^\{([^{}]+)\}/g, '^($1)');
    s = s.replace(/_\{([^{}]+)\}/g, '_($1)');
  }
  s = s.replace(/\\\\/g, '; ');
  s = s.replace(/\\sqrt/g, 'sqrt');
  s = s.replace(/\^\\circ/g, ' deg');

  const tokens: Array<[string, string]> = [
    ['\\rightleftharpoons', ' <=> '],
    ['\\Leftrightarrow', ' <=> '],
    ['\\Rightarrow', ' => '],
    ['\\rightarrow', ' -> '],
    ['\\notin', ' not in '],
    ['\\varepsilon', 'epsilon'],
    ['\\epsilon', 'epsilon'],
    ['\\mathbb{R}', 'R'],
    ['\\mathbb{N}', 'N'],
    ['\\mathbb{Z}', 'Z'],
    ['\\mathbb{Q}', 'Q'],
    ['\\approx', ' ~= '],
    ['\\infty', 'infinity'],
    ['\\subset', ' subset '],
    ['\\alpha', 'alpha'],
    ['\\beta', 'beta'],
    ['\\gamma', 'gamma'],
    ['\\delta', 'delta'],
    ['\\Delta', 'Delta'],
    ['\\theta', 'theta'],
    ['\\lambda', 'lambda'],
    ['\\Omega', 'Omega'],
    ['\\omega', 'omega'],
    ['\\sigma', 'sigma'],
    ['\\times', ' x '],
    ['\\cdot', '*'],
    ['\\dots', '...'],
    ['\\circ', ' deg'],
    ['\\left', ''],
    ['\\right', ''],
    ['\\leq', ' <= '],
    ['\\geq', ' >= '],
    ['\\neq', ' != '],
    ['\\cup', ' U '],
    ['\\cap', ' intersect '],
    ['\\lor', ' OR '],
    ['\\land', ' AND '],
    ['\\sim', '~'],
    ['\\sin', 'sin'],
    ['\\cos', 'cos'],
    ['\\tan', 'tan'],
    ['\\cot', 'cot'],
    ['\\sec', 'sec'],
    ['\\csc', 'csc'],
    ['\\log', 'log'],
    ['\\lim', 'lim'],
    ['\\int', 'integral '],
    ['\\sum', 'sum '],
    ['\\div', '/'],
    ['\\phi', 'phi'],
    ['\\rho', 'rho'],
    ['\\ell', 'l'],
    ['\\AA', 'A'],
    ['\\mu', 'mu'],
    ['\\pi', 'pi'],
    ['\\in', ' in '],
    ['\\le', ' <= '],
    ['\\ge', ' >= '],
    ['\\ne', ' != '],
    ['\\ll', ' << '],
    ['\\gg', ' >> '],
    ['\\pm', '+/-'],
    ['\\to', ' -> '],
    ['\\%', '%'],
    ['\\{', '{'],
    ['\\}', '}'],
    ['\\,', ' '],
    ['\\;', ' '],
    ['\\!', ''],
  ];
  for (const [k, v] of tokens) {
    s = s.split(k).join(v);
  }
  s = s.replace(/\$/g, '');
  for (const [k, v] of Object.entries(UNICODE_ASCII_MAP)) {
    s = s.split(k).join(v);
  }
  return s.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
}

async function fetchImageDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('read failed'));
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function downloadQuestionBookletPdf(options: {
  studentName: string;
  attempt: TestAttempt;
  reviewRows: ReviewRow[];
  practiceMode: boolean;
  cloudinaryCloudName: string;
}): Promise<void> {
  const { studentName, attempt, reviewRows, practiceMode, cloudinaryCloudName } = options;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const margin = 13;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const usableW = pageWidth - margin * 2;

  const fullMarks = Math.max(1, Number(attempt.full_marks || 1));
  const obtained = Number(attempt.marks_obtained || 0);
  const pct = ((obtained / fullMarks) * 100).toFixed(1);
  const dtStr = String(attempt.test_date || '').slice(0, 16).replace('T', ' ');
  const dateOnly = String(attempt.test_date || '').slice(0, 10) || 'test';

  // Visually distinct header block for Practice Mode vs Answer & Revision Mode
  if (practiceMode) {
    doc.setFillColor(254, 243, 199); // Soft Warm Amber
    doc.rect(margin, 10, usableW, 33, 'F');
    doc.setTextColor(180, 83, 9); // Deep Amber
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.text('JEE Main Mock Test - Practice Booklet (Answers Hidden)', margin + 4, 17);
    doc.setFontSize(9);
    doc.text('Mode: Practice Booklet - Correct answers hidden for wrong & unattempted questions', margin + 4, 23);
  } else {
    doc.setFillColor(239, 246, 255); // Soft Royal Blue
    doc.rect(margin, 10, usableW, 33, 'F');
    doc.setTextColor(30, 58, 138); // Deep Blue
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.text('JEE Main Mock Test - Answer & Revision Booklet', margin + 4, 17);
    doc.setFontSize(9);
    doc.text('Mode: Answer & Revision Booklet - Complete answer keys shown', margin + 4, 23);
  }

  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    cleanLatexForPdf(`Student: ${studentName}  |  Date: ${dtStr}  |  Subjects: ${attempt.subjects_covered}`),
    margin + 4,
    30
  );
  doc.text(
    cleanLatexForPdf(
      `Score: ${obtained}/${fullMarks} (${pct}%)  |  Correct: ${attempt.correct_count}  |  Wrong: ${attempt.wrong_count}  |  Skipped: ${attempt.skipped_count}  |  Time: ${formatDuration(attempt.time_taken_sec)} / ${formatDuration(attempt.total_allotted_sec)}`
    ),
    margin + 4,
    36.5
  );

  let y = 50;
  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 15) {
      doc.addPage();
      y = 15;
    }
  };

  for (let i = 0; i < reviewRows.length; i++) {
    const item = reviewRows[i];
    const q = item.question;
    const sel = item.selected;
    const status = String(item.status || (!sel ? 'skipped' : 'wrong')).toLowerCase();
    const corr = String(item.correct || q.correct_answer || '').trim();

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    const qLines = doc.splitTextToSize(
      cleanLatexForPdf(`Q${i + 1}. [${q.subject} - ${q.unit}] ${q.question}`),
      usableW
    );
    ensureSpace(qLines.length * 5.5 + 10);
    doc.text(qLines, margin, y);
    y += qLines.length * 5.2 + 2;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(51, 65, 85);

    for (const optNum of ['1', '2', '3', '4'] as const) {
      const optVal = String(q[`option_${optNum}`] || '').trim();
      const imgUrl = resolveOptionImageUrl(optVal, cloudinaryCloudName);
      if (imgUrl) {
        const dataUrl = await fetchImageDataUrl(imgUrl);
        if (dataUrl) {
          ensureSpace(26);
          doc.text(`  (${optNum})`, margin, y + 4);
          try {
            const fmt = dataUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
            doc.addImage(dataUrl, fmt, margin + 14, y, 42, 22);
            y += 24;
            continue;
          } catch {
            // Fallback to text label below
          }
        }
        ensureSpace(6);
        doc.text(`  (${optNum}) [Option Diagram]`, margin, y);
        y += 5.5;
      } else {
        const optLines = doc.splitTextToSize(cleanLatexForPdf(`  (${optNum}) ${optVal}`), usableW);
        ensureSpace(optLines.length * 5 + 2);
        doc.text(optLines, margin, y);
        y += optLines.length * 4.8 + 1;
      }
    }

    // Outcome line: Practice Mode hides correct answer for BOTH wrong & unattempted
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    let verdict = '';
    if (status === 'correct') {
      doc.setTextColor(5, 150, 105);
      verdict = `Result: CORRECT (+4)  |  Your Attempted Option: (${sel})`;
    } else if (status === 'wrong') {
      doc.setTextColor(220, 38, 38);
      verdict = practiceMode
        ? `Result: WRONG (-1)  |  Your Attempted Option: (${sel})  |  Correct answer hidden for re-practice`
        : `Result: WRONG (-1)  |  Your Attempted Option: (${sel})  |  Correct Answer: (${corr})`;
    } else {
      doc.setTextColor(217, 119, 6);
      verdict = practiceMode
        ? 'Result: UNATTEMPTED (0)  |  Correct answer hidden for re-practice'
        : `Result: SKIPPED (0)  |  Correct Answer: (${corr})`;
    }

    const vLines = doc.splitTextToSize(verdict, usableW);
    ensureSpace(vLines.length * 5.2 + 6);
    doc.text(vLines, margin, y + 1);
    y += vLines.length * 5 + 2;

    const explText = !practiceMode ? String(q.explanation || '').trim() : '';
    if (explText) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(30, 58, 138);
      const explLines = doc.splitTextToSize(cleanLatexForPdf(`Solution: ${explText}`), usableW);
      ensureSpace(explLines.length * 4.6 + 4);
      doc.text(explLines, margin, y + 0.5);
      y += explLines.length * 4.5 + 2;
    }

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, pageWidth - margin, y);
    y += 5.5;
  }

  const filename = practiceMode
    ? `JEE_Practice_Booklet_${dateOnly}.pdf`
    : `JEE_Answer_Revision_Booklet_${dateOnly}.pdf`;
  doc.save(filename);
}
