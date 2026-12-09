import React, { useState } from 'react';
import { ArrowLeft, BookOpen, Download, FileCheck2, Loader2, Sparkles } from 'lucide-react';
import type { ReviewRow, StudentProfile, TestAttempt } from '../types';
import { apiRequest, formatDuration, resolveOptionImageUrl } from '../lib/api';
import { downloadQuestionBookletPdf } from '../lib/pdfBooklet';
import { MathText } from './MathText';

interface ScoreViewProps {
  student: StudentProfile;
  attempt: TestAttempt;
  rows: ReviewRow[];
  flaggedCount: number;
  cloudinaryCloudName: string;
  onBackHome: () => void;
  onBookletStamped: () => void;
}

export const ScoreReviewView: React.FC<ScoreViewProps> = ({
  student,
  attempt,
  rows,
  flaggedCount,
  cloudinaryCloudName,
  onBackHome,
  onBookletStamped,
}) => {
  const [pdfBusy, setPdfBusy] = useState<'answer' | 'practice' | null>(null);
  const [explanations, setExplanations] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const r of rows) {
      if (r.question.explanation && r.question.explanation.trim()) {
        initial[r.question.id] = r.question.explanation.trim();
      }
    }
    return initial;
  });
  const [explainingId, setExplainingId] = useState<string | null>(null);
  const [explainErrors, setExplainErrors] = useState<Record<string, string>>({});

  const fullMarks = Math.max(1, Number(attempt.full_marks || 1));
  const obtained = Number(attempt.marks_obtained || 0);
  const pct = ((obtained / fullMarks) * 100).toFixed(1);

  const handleExplain = async (questionId: string) => {
    setExplainingId(questionId);
    setExplainErrors((prev) => {
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
    try {
      const res = await apiRequest<{ explanation: string; cached?: boolean }>(
        `/api/student/questions/${questionId}/explain`,
        { method: 'POST', auth: 'student' }
      );
      setExplanations((prev) => ({ ...prev, [questionId]: res.explanation }));
    } catch (err) {
      setExplainErrors((prev) => ({
        ...prev,
        [questionId]: err instanceof Error ? err.message : 'Unable to load solution right now.',
      }));
    } finally {
      setExplainingId(null);
    }
  };

  const handleDownloadPdf = async (practiceMode: boolean) => {
    setPdfBusy(practiceMode ? 'practice' : 'answer');
    try {
      const enrichedRows = rows.map((r) => ({
        ...r,
        question: {
          ...r.question,
          explanation: explanations[r.question.id] ?? r.question.explanation ?? '',
        },
      }));
      await downloadQuestionBookletPdf({
        studentName: student.full_name,
        attempt,
        reviewRows: enrichedRows,
        practiceMode,
        cloudinaryCloudName,
      });
      await apiRequest(`/api/student/attempts/${attempt.id}/booklet-downloaded`, {
        method: 'POST',
        auth: 'student',
      }).catch(() => {});
      onBookletStamped();
    } finally {
      setPdfBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Home</span>
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={pdfBusy !== null}
            onClick={() => handleDownloadPdf(false)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1351B4] hover:bg-[#0F3D8A] disabled:opacity-60 text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            <FileCheck2 className="w-4 h-4" />
            <span>{pdfBusy === 'answer' ? 'Building PDF…' : 'Answer & Revision PDF'}</span>
          </button>

          <button
            type="button"
            disabled={pdfBusy !== null}
            onClick={() => handleDownloadPdf(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            <BookOpen className="w-4 h-4" />
            <span>{pdfBusy === 'practice' ? 'Building PDF…' : 'Practice PDF (Answers Hidden)'}</span>
          </button>
        </div>
      </div>

      {/* Score Summary Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900">Mock Test Result Published</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Subjects: {attempt.subjects_covered} • Time Taken: {formatDuration(attempt.time_taken_sec)} /{' '}
              {formatDuration(attempt.total_allotted_sec)}
            </p>
          </div>
          {flaggedCount > 0 && (
            <span className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800">
              {flaggedCount} flagged question{flaggedCount > 1 ? 's' : ''} sent to Admin review
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="rounded-xl bg-blue-50 border border-blue-200 p-3.5">
            <div className="text-[11px] font-bold uppercase text-blue-700">Score</div>
            <div className="font-mono text-2xl font-extrabold text-[#0D2754] mt-0.5">
              {obtained}/{fullMarks}
            </div>
          </div>
          <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3.5">
            <div className="text-[11px] font-bold uppercase text-indigo-700">Score %</div>
            <div className="font-mono text-2xl font-extrabold text-indigo-900 mt-0.5">{pct}%</div>
          </div>
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5">
            <div className="text-[11px] font-bold uppercase text-emerald-700">Correct (+4)</div>
            <div className="font-mono text-2xl font-extrabold text-emerald-800 mt-0.5">
              {attempt.correct_count}
            </div>
          </div>
          <div className="rounded-xl bg-red-50 border border-red-200 p-3.5">
            <div className="text-[11px] font-bold uppercase text-red-700">Wrong (-1)</div>
            <div className="font-mono text-2xl font-extrabold text-red-700 mt-0.5">
              {attempt.wrong_count}
            </div>
          </div>
          <div className="rounded-xl bg-slate-100 border border-slate-200 p-3.5">
            <div className="text-[11px] font-bold uppercase text-slate-600">Skipped (0)</div>
            <div className="font-mono text-2xl font-extrabold text-slate-800 mt-0.5">
              {attempt.skipped_count}
            </div>
          </div>
        </div>
      </div>

      {/* Question-by-Question Answer Review */}
      <div className="space-y-4">
        <h3 className="text-base font-extrabold text-slate-900">Detailed Question Review</h3>
        {rows.map((r, i) => {
          const badgeStyle =
            r.status === 'correct'
              ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
              : r.status === 'wrong'
              ? 'bg-red-100 text-red-800 border-red-200'
              : 'bg-amber-100 text-amber-800 border-amber-200';
          return (
            <div key={r.question.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#1351B4]">
                  Q{i + 1} • {r.question.subject} — {r.question.unit}
                </span>
                <span className={`px-2.5 py-0.5 rounded-md border font-bold uppercase ${badgeStyle}`}>
                  {r.status} ({r.delta > 0 ? '+4' : r.delta})
                </span>
              </div>

              <div className="text-sm text-slate-900 leading-relaxed">
                <MathText text={r.question.question} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {(['1', '2', '3', '4'] as const).map((optNum) => {
                  const val = String(r.question[`option_${optNum}`] || '').trim();
                  const imgUrl = resolveOptionImageUrl(val, cloudinaryCloudName);
                  const isCorrect = r.correct === optNum;
                  const isSelected = r.selected === optNum;
                  return (
                    <div
                      key={optNum}
                      className={`p-3 rounded-lg border ${
                        isCorrect
                          ? 'border-emerald-400 bg-emerald-50/70'
                          : isSelected
                          ? 'border-red-300 bg-red-50/60'
                          : 'border-slate-200 bg-slate-50/40'
                      }`}
                    >
                      <span className="font-mono font-bold mr-1.5">({optNum})</span>
                      {imgUrl ? (
                        <img src={imgUrl} alt={`Option ${optNum}`} className="mt-1.5 max-h-24 object-contain" />
                      ) : (
                        <MathText text={val} />
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <div className="text-xs font-semibold text-slate-600">
                  Your Choice:{' '}
                  <span className="font-mono text-slate-900">{r.selected ? `(${r.selected})` : 'Unattempted'}</span>
                  {' • '}
                  Correct Answer: <span className="font-mono text-emerald-700">({r.correct})</span>
                </div>

                {r.status !== 'correct' && !explanations[r.question.id] && (
                  <button
                    type="button"
                    disabled={explainingId !== null}
                    onClick={() => handleExplain(r.question.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 disabled:opacity-60 text-[#1351B4] text-xs font-bold transition-colors cursor-pointer"
                  >
                    {explainingId === r.question.id ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Explaining…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Explain Solution</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {explainErrors[r.question.id] && (
                <div className="px-3.5 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
                  {explainErrors[r.question.id]}
                </div>
              )}

              {explanations[r.question.id] && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#1351B4]">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Step-by-Step Solution</span>
                  </div>
                  <div className="text-xs sm:text-sm text-slate-800 leading-relaxed space-y-1.5">
                    {explanations[r.question.id]
                      .split(/\n+/)
                      .map((line) => line.trim())
                      .filter(Boolean)
                      .map((line, lIdx) => (
                        <p key={lIdx}>
                          <MathText text={line} />
                        </p>
                      ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface PerformanceHistoryProps {
  student: StudentProfile;
  attempts: TestAttempt[];
  cloudinaryCloudName: string;
  onRefresh: () => void;
}

export const PerformanceHistoryTable: React.FC<PerformanceHistoryProps> = ({
  student,
  attempts,
  cloudinaryCloudName,
  onRefresh,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);

  const handlePastPdf = async (attempt: TestAttempt, practiceMode: boolean) => {
    setBusyId(`${attempt.id}:${practiceMode ? 'p' : 'a'}`);
    try {
      const detail = await apiRequest<{ attempt: TestAttempt; rows: ReviewRow[] }>(
        `/api/student/attempts/${attempt.id}`,
        { auth: 'student' }
      );
      await downloadQuestionBookletPdf({
        studentName: student.full_name,
        attempt: detail.attempt,
        reviewRows: detail.rows,
        practiceMode,
        cloudinaryCloudName,
      });
      await apiRequest(`/api/student/attempts/${attempt.id}/booklet-downloaded`, {
        method: 'POST',
        auth: 'student',
      }).catch(() => {});
      onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-xs">
      <div>
        <h2 className="text-lg font-extrabold text-slate-900">Your Performance Record</h2>
        <p className="text-xs text-slate-600 mt-0.5">
          All completed mock tests with Score %, booklet download status, and instant PDF re-downloads.
        </p>
      </div>

      {attempts.length === 0 ? (
        <div className="text-sm text-slate-500 py-8 text-center border border-dashed border-slate-200 rounded-xl">
          You have not completed any mock tests yet. Configure a test to see your performance record here.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase tracking-wider">
                <th className="py-2.5 pr-3">Date</th>
                <th className="py-2.5 px-3">Subjects</th>
                <th className="py-2.5 px-3">Score</th>
                <th className="py-2.5 px-3">Score %</th>
                <th className="py-2.5 px-3">C / W / S</th>
                <th className="py-2.5 px-3">Booklet Downloaded</th>
                <th className="py-2.5 pl-3 text-right">PDF Booklets</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {attempts.map((a) => {
                const full = Math.max(1, Number(a.full_marks || 1));
                const pct = ((Number(a.marks_obtained || 0) / full) * 100).toFixed(1);
                const dt = String(a.test_date || '').slice(0, 16).replace('T', ' ');
                const dlAt = a.booklet_downloaded_at
                  ? String(a.booklet_downloaded_at).slice(0, 16).replace('T', ' ')
                  : 'No';
                return (
                  <tr key={a.id} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-3 font-mono text-slate-700 whitespace-nowrap">{dt}</td>
                    <td className="py-3 px-3 text-slate-800 max-w-[200px] truncate">{a.subjects_covered}</td>
                    <td className="py-3 px-3 font-mono font-bold text-slate-900">
                      {a.marks_obtained}/{a.full_marks}
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-[#1351B4]">{pct}%</td>
                    <td className="py-3 px-3 font-mono text-slate-600">
                      {a.correct_count}/{a.wrong_count}/{a.skipped_count}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-600 whitespace-nowrap">{dlAt}</td>
                    <td className="py-3 pl-3 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => handlePastPdf(a, false)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#1351B4] font-semibold cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>{busyId === `${a.id}:a` ? '…' : 'Answer'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => handlePastPdf(a, true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 font-semibold cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>{busyId === `${a.id}:p` ? '…' : 'Practice'}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
