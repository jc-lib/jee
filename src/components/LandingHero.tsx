import React from 'react';
import { ArrowRight, BookOpenCheck, CheckCircle2, Clock, FileText, Sparkles } from 'lucide-react';
import type { StudentProfile } from '../types';

interface LandingHeroProps {
  student: StudentProfile | null;
  quote: string;
  totalQuestionsCount: number;
  selectedQuestionTarget: number;
  onJumpToBuilder: () => void;
  onQuickStartFullMock: () => void;
}

const FEATURES = [
  {
    title: 'NTA-style distraction-free exam screen',
    body: 'Pure white reading surface, floating countdown timer (2 min per question), one question at a time, Previous / Skip / Next controls, and a toggleable Question Palette.',
  },
  {
    title: 'Crisp mathematical & chemical notation',
    body: 'Native KaTeX typesetting for fractions, square roots, integrals, Greek letters, matrices, inequalities, and high-resolution option diagrams.',
  },
  {
    title: 'Chapter-accurate question bank',
    body: 'Select exact chapters across Physics, Chemistry, and Mathematics with automatic balanced question distribution and silent difficulty calibration.',
  },
  {
    title: 'Instant Practice & Answer PDF booklets',
    body: 'Download a Blue Answer & Revision Booklet or a Warm Amber Practice Booklet (hiding answers for wrong and unattempted questions) right after every test.',
  },
];

export const LandingHero: React.FC<LandingHeroProps> = ({
  student,
  quote,
  totalQuestionsCount,
  selectedQuestionTarget,
  onJumpToBuilder,
  onQuickStartFullMock,
}) => {
  const displayQ = selectedQuestionTarget || 30;
  const displayMin = displayQ * 2;
  const displayMarks = displayQ * 4;

  return (
    <div className="space-y-7">
      {/* Option 2 Royal Blue Hero + Right-Hand Exam Structure Card */}
      <section className="rounded-2xl bg-gradient-to-br from-[#0D3B86] via-[#1351B4] to-[#1D67D8] text-white p-6 sm:p-9 lg:p-10 shadow-md">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left Hero Copy */}
          <div className="lg:col-span-7 space-y-5">
            <div className="text-[11px] font-bold tracking-widest uppercase text-blue-200">
              FOR CLASS 11, CLASS 12 AND JEE MAIN ASPIRANTS
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-extrabold tracking-tight leading-[1.12] text-white">
              {student
                ? `Welcome back, ${student.full_name}`
                : 'JEE Main Test Series and Online Mock Test Practice'}
            </h1>

            {student ? (
              <div className="rounded-xl bg-white/12 border border-white/20 px-4 py-3.5 backdrop-blur-[2px]">
                <div className="flex items-start gap-2.5">
                  <Sparkles className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <p className="text-sm sm:text-[15px] font-medium text-blue-50 leading-relaxed italic">
                    “{quote}”
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-sm sm:text-base text-blue-100 leading-relaxed max-w-2xl">
                Build speed and accuracy under real NTA exam timing. Pick individual chapters or
                full-subject combinations across Physics, Chemistry, and Mathematics, review every
                answer instantly, and export your own practice booklet.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onJumpToBuilder}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#F57C00] hover:bg-[#E65100] text-white text-sm font-bold shadow-sm transition-colors cursor-pointer"
              >
                <span>Choose Chapters &amp; Start Test</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onQuickStartFullMock}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white hover:bg-blue-50 text-[#0D3B86] text-sm font-bold shadow-sm transition-colors cursor-pointer"
              >
                <span>Quick Start All Chapters</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs font-semibold text-blue-100">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                NTA +4 / -1 Marking
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                Instant Answer Review
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                {totalQuestionsCount > 0 ? `${totalQuestionsCount} Verified MCQs` : 'Chapter-Wise Practice'}
              </span>
            </div>
          </div>

          {/* Right Exam Structure Card */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-white/10 border border-white/20 backdrop-blur-sm p-5 sm:p-6 space-y-4 shadow-lg">
              <div className="flex items-center justify-between border-b border-white/15 pb-3">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-widest text-blue-200">
                    // EXAM STRUCTURE
                  </div>
                  <div className="text-lg font-extrabold text-white mt-0.5">
                    JEE Main Paper 1 Mock
                  </div>
                </div>
                <img
                  src={`${import.meta.env.BASE_URL}jee-mock-emblem.png`}
                  alt="JEE Mock"
                  className="w-11 h-11 rounded-full bg-white p-0.5 object-contain shrink-0"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-white/10 border border-white/15 p-3">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-blue-200">
                    QUESTIONS
                  </div>
                  <div className="text-xl font-extrabold font-mono text-white mt-0.5">
                    {displayQ}
                  </div>
                </div>
                <div className="rounded-xl bg-white/10 border border-white/15 p-3">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-blue-200">
                    DURATION
                  </div>
                  <div className="text-xl font-extrabold font-mono text-white mt-0.5">
                    {displayMin} <span className="text-xs font-semibold text-blue-200">min</span>
                  </div>
                </div>
                <div className="rounded-xl bg-white/10 border border-white/15 p-3">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-blue-200">
                    MARKING
                  </div>
                  <div className="text-xl font-extrabold font-mono text-white mt-0.5">+4 / -1</div>
                </div>
                <div className="rounded-xl bg-white/10 border border-white/15 p-3">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-blue-200">
                    MAX MARKS
                  </div>
                  <div className="text-xl font-extrabold font-mono text-amber-300 mt-0.5">
                    {displayMarks}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onJumpToBuilder}
                className="w-full py-3 rounded-xl bg-white hover:bg-blue-50 text-[#0D3B86] text-sm font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>Configure &amp; Begin Test</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Option 2 Feature Grid — 4 Clean White Cards with Royal Blue Left Accent */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 space-y-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
            What JEE Mock gives you
          </h2>
          <div className="flex items-center gap-4 text-xs font-medium text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-blue-600" /> Auto-timed
            </span>
            <span className="inline-flex items-center gap-1">
              <BookOpenCheck className="w-3.5 h-3.5 text-blue-600" /> KaTeX Math
            </span>
            <span className="inline-flex items-center gap-1">
              <FileText className="w-3.5 h-3.5 text-blue-600" /> Dual PDF Booklets
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {FEATURES.map((f) => (
            <div
              key={f.title}
              className="rounded-xl border border-slate-200 border-l-4 border-l-[#1351B4] bg-slate-50/40 p-4 sm:p-5 space-y-1.5"
            >
              <h3 className="text-sm font-bold text-[#0D2754]">{f.title}</h3>
              <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed">{f.body}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
