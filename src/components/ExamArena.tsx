import React, { useEffect, useRef, useState } from 'react';
import { CheckSquare, ChevronLeft, ChevronRight, Clock, Flag, Grid, Send, SkipForward } from 'lucide-react';
import { FLAG_REASON_OPTIONS, type ExamQuestion } from '../types';
import { formatDuration, resolveOptionImageUrl } from '../lib/api';
import { MathText } from './MathText';

interface ExamArenaProps {
  questions: ExamQuestion[];
  totalAllottedSec: number;
  cloudinaryCloudName: string;
  submitting: boolean;
  onSubmit: (payload: {
    responses: Record<string, string | null>;
    flags: Record<string, string[]>;
    timeTakenSec: number;
  }) => void;
}

export const ExamArena: React.FC<ExamArenaProps> = ({
  questions,
  totalAllottedSec,
  cloudinaryCloudName,
  submitting,
  onSubmit,
}) => {
  const [idx, setIdx] = useState(0);
  const [responses, setResponses] = useState<Record<string, string | null>>({});
  const [flags, setFlags] = useState<Record<string, string[]>>({});
  const [showPalette, setShowPalette] = useState(false);
  const [showFlagBox, setShowFlagBox] = useState(false);
  const [remainingSec, setRemainingSec] = useState(totalAllottedSec);
  const startedAtRef = useRef(Date.now());
  const autoSubmittedRef = useRef(false);

  const responsesRef = useRef(responses);
  const flagsRef = useRef(flags);
  responsesRef.current = responses;
  flagsRef.current = flags;

  useEffect(() => {
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
      const rem = Math.max(0, totalAllottedSec - elapsed);
      setRemainingSec(rem);
      if (rem <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        window.clearInterval(timer);
        onSubmit({
          responses: responsesRef.current,
          flags: flagsRef.current,
          timeTakenSec: totalAllottedSec,
        });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [totalAllottedSec, onSubmit]);

  const currentQ = questions[idx];
  if (!currentQ) return null;

  const currentSel = responses[currentQ.id] || null;
  const currentFlags = flags[currentQ.id] || [];
  const answeredCount = questions.filter((q) => Boolean(responses[q.id])).length;
  const isUrgent = remainingSec <= 120;

  // Group question indices by subject for section jump tabs & palette headers
  const subjectGroups: Array<{ subject: string; indices: number[] }> = [];
  const seenSubjects = new Map<string, number>();
  questions.forEach((q, qIdx) => {
    const s = q.subject || 'Other';
    let grpIdx = seenSubjects.get(s);
    if (grpIdx === undefined) {
      grpIdx = subjectGroups.length;
      seenSubjects.set(s, grpIdx);
      subjectGroups.push({ subject: s, indices: [] });
    }
    subjectGroups[grpIdx].indices.push(qIdx);
  });

  const toggleOption = (optNum: '1' | '2' | '3' | '4') => {
    setResponses((prev) => ({
      ...prev,
      [currentQ.id]: prev[currentQ.id] === optNum ? null : optNum,
    }));
  };

  const toggleFlagReason = (reason: string) => {
    setFlags((prev) => {
      const existing = prev[currentQ.id] || [];
      const next = existing.includes(reason)
        ? existing.filter((r) => r !== reason)
        : [...existing, reason];
      return { ...prev, [currentQ.id]: next };
    });
  };

  const handleFinalSubmit = () => {
    const elapsed = Math.max(1, Math.min(totalAllottedSec, Math.floor((Date.now() - startedAtRef.current) / 1000)));
    onSubmit({ responses, flags, timeTakenSec: elapsed });
  };

  return (
    <div className="min-h-[calc(100vh-6rem)] bg-white text-slate-900">
      {/* Fixed Floating Countdown Clock */}
      <div
        className={`fixed top-24 sm:top-28 right-4 sm:right-6 z-40 flex items-center gap-2 px-4 py-2 rounded-xl border shadow-md font-mono text-sm font-bold ${
          isUrgent
            ? 'bg-red-50 border-red-300 text-red-700 animate-pulse'
            : 'bg-white border-blue-200 text-[#0D2754]'
        }`}
      >
        <Clock className="w-4 h-4 shrink-0" />
        <span>{formatDuration(remainingSec)}</span>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Top Control Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 pr-28 sm:pr-32">
          <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold">
            <span className="px-2.5 py-1 rounded-md bg-blue-50 text-[#1351B4] border border-blue-200">
              {currentQ.subject}
            </span>
            <span className="text-slate-600">{currentQ.unit}</span>
            <span className="text-slate-300">•</span>
            <span className="font-mono text-slate-800">
              Question {idx + 1} of {questions.length}
            </span>
            <span className="text-slate-300">•</span>
            <span className="text-emerald-700">Answered: {answeredCount}/{questions.length}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPalette((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <Grid className="w-3.5 h-3.5" />
              <span>{showPalette ? 'Hide Palette' : 'Question Palette'}</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowFlagBox((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                  currentFlags.length > 0
                    ? 'border-amber-400 bg-amber-50 text-amber-800'
                    : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
                }`}
              >
                <Flag className="w-3.5 h-3.5" />
                <span>{currentFlags.length > 0 ? `Flagged (${currentFlags.length})` : 'Flag Issue'}</span>
              </button>

              {showFlagBox && (
                <div className="absolute right-0 mt-2 w-72 bg-white border border-slate-200 rounded-xl shadow-xl p-3.5 z-30 space-y-2">
                  <div className="text-xs font-bold text-slate-900">Report issue with this question</div>
                  <p className="text-[11px] text-slate-500">
                    Tick one or more reasons. Flags are saved automatically when you submit.
                  </p>
                  <div className="space-y-1.5 pt-1">
                    {FLAG_REASON_OPTIONS.map((reason) => (
                      <label
                        key={reason}
                        className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer hover:text-slate-900"
                      >
                        <input
                          type="checkbox"
                          checked={currentFlags.includes(reason)}
                          onChange={() => toggleFlagReason(reason)}
                          className="w-4 h-4 accent-amber-600 rounded"
                        />
                        <span>{reason}</span>
                      </label>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowFlagBox(false)}
                    className="w-full mt-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Subject Section Jump Tabs (shown when multiple subjects are active) */}
        {subjectGroups.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            {subjectGroups.map((grp) => {
              const isActiveSub = currentQ.subject === grp.subject;
              const grpAnswered = grp.indices.filter((i) => Boolean(responses[questions[i].id])).length;
              return (
                <button
                  key={grp.subject}
                  type="button"
                  onClick={() => {
                    setIdx(grp.indices[0]);
                    setShowFlagBox(false);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                    isActiveSub
                      ? 'bg-[#1351B4] text-white border-[#1351B4]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {grp.subject} ({grpAnswered}/{grp.indices.length})
                </button>
              );
            })}
          </div>
        )}

        {/* Optional Toggleable Question Palette */}
        {showPalette && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Jump to Question</span>
              <span>Blue = Answered • Slate = Unanswered • Amber dot = Flagged</span>
            </div>
            <div className="space-y-3">
              {subjectGroups.map((grp) => (
                <div key={grp.subject} className="space-y-1.5">
                  {subjectGroups.length > 1 && (
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      {grp.subject} ({grp.indices.length})
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {grp.indices.map((qIdx) => {
                      const q = questions[qIdx];
                      const isCurr = qIdx === idx;
                      const isAns = Boolean(responses[q.id]);
                      const isFlagged = (flags[q.id] || []).length > 0;
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => {
                            setIdx(qIdx);
                            setShowFlagBox(false);
                          }}
                          className={`relative w-9 h-9 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
                            isCurr
                              ? 'bg-[#0D2754] text-white border-[#0D2754]'
                              : isAns
                              ? 'bg-blue-100 text-[#1351B4] border-blue-300'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          {qIdx + 1}
                          {isFlagged && (
                            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 border border-white" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Question Stem (Pure White Canvas) */}
        <div className="bg-white rounded-xl py-2 space-y-5">
          <div className="text-base sm:text-[17px] leading-relaxed font-medium text-slate-900">
            <span className="font-mono font-bold text-[#1351B4] mr-2">Q{idx + 1}.</span>
            <MathText text={currentQ.question} />
          </div>

          {/* Single-Select Checkboxes with Visible Blue-Bordered Surroundings */}
          <div className="space-y-3 pt-1">
            {(['1', '2', '3', '4'] as const).map((optNum) => {
              const optVal = String(currentQ[`option_${optNum}`] || '').trim();
              const imgUrl = resolveOptionImageUrl(optVal, cloudinaryCloudName);
              const selected = currentSel === optNum;

              return (
                <label
                  key={optNum}
                  onClick={() => toggleOption(optNum)}
                  className={`flex items-start gap-3.5 p-4 rounded-xl border-2 transition-colors cursor-pointer ${
                    selected
                      ? 'border-[#1351B4] bg-blue-50/70'
                      : 'border-blue-200 bg-white hover:border-blue-400 hover:bg-blue-50/20'
                  }`}
                >
                  <span
                    className={`mt-0.5 w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 ${
                      selected
                        ? 'border-[#1351B4] bg-[#1351B4] text-white'
                        : 'border-blue-500 bg-white'
                    }`}
                  >
                    {selected && <CheckSquare className="w-3.5 h-3.5" />}
                  </span>

                  <div className="flex-1 min-w-0">
                    <span className="font-mono font-bold text-sm text-[#0D2754] mr-2">({optNum})</span>
                    {imgUrl ? (
                      <img
                        src={imgUrl}
                        alt={`Option ${optNum}`}
                        className="mt-2 max-h-40 rounded-lg border border-slate-200 bg-white object-contain"
                      />
                    ) : (
                      <MathText text={optVal} className="text-[15px] text-slate-900" />
                    )}
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {/* Footer Navigation Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => {
                setIdx((v) => Math.max(0, v - 1));
                setShowFlagBox(false);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-sm font-semibold text-slate-700 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setResponses((prev) => ({ ...prev, [currentQ.id]: null }));
                if (idx < questions.length - 1) setIdx((v) => v + 1);
                setShowFlagBox(false);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 cursor-pointer"
            >
              <SkipForward className="w-4 h-4" />
              <span>Skip</span>
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            {idx < questions.length - 1 && (
              <button
                type="button"
                onClick={() => {
                  setIdx((v) => Math.min(questions.length - 1, v + 1));
                  setShowFlagBox(false);
                }}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#1351B4] hover:bg-[#0F3D8A] text-white text-sm font-bold cursor-pointer"
              >
                <span>Save &amp; Next</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              disabled={submitting}
              onClick={handleFinalSubmit}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'Submitting…' : 'Submit Test'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
