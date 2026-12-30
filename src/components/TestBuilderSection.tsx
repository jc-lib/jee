import React from 'react';
import { ChevronDown, Play } from 'lucide-react';
import { SUBJECTS, type SubjectName, type UnitCount } from '../types';

interface TestBuilderSectionProps {
  unitsBySubject: Record<SubjectName, UnitCount[]>;
  selectedUnits: Record<SubjectName, string[]>;
  openDropdown: SubjectName | null;
  totalQuestions: number;
  loadingUnits: boolean;
  startingTest: boolean;
  isSignedIn: boolean;
  error: string | null;
  onToggleDropdown: (sub: SubjectName | null) => void;
  onToggleUnit: (sub: SubjectName, unit: string) => void;
  onToggleSelectAll: (sub: SubjectName) => void;
  onChangeTotalQuestions: (n: number) => void;
  onStartTest: () => void;
}

export const TestBuilderSection: React.FC<TestBuilderSectionProps> = ({
  unitsBySubject,
  selectedUnits,
  openDropdown,
  totalQuestions,
  loadingUnits,
  startingTest,
  isSignedIn,
  error,
  onToggleDropdown,
  onToggleUnit,
  onToggleSelectAll,
  onChangeTotalQuestions,
  onStartTest,
}) => {
  const activeSubjects = SUBJECTS.filter((s) => selectedUnits[s].length > 0);
  const availCounts: Record<string, number> = {};
  for (const sub of activeSubjects) {
    const selectedSet = new Set(selectedUnits[sub]);
    availCounts[sub] = (unitsBySubject[sub] || [])
      .filter((u) => selectedSet.has(u.unit))
      .reduce((acc, u) => acc + u.count, 0);
  }
  const totalAvailable = Object.values(availCounts).reduce((a, b) => a + b, 0);
  const effectiveN = Math.min(Math.max(1, totalQuestions), Math.max(1, totalAvailable));

  // Preview Physics -> Chemistry -> Mathematics remainder priority split
  const splitPreview: Record<string, number> = {};
  if (totalAvailable > 0 && activeSubjects.length > 0) {
    const prio: SubjectName[] = ['Physics', 'Chemistry', 'Mathematics'].filter((s) =>
      activeSubjects.includes(s as SubjectName)
    ) as SubjectName[];
    const base = Math.floor(effectiveN / prio.length);
    const rem = effectiveN % prio.length;
    prio.forEach((s, idx) => {
      splitPreview[s] = Math.min(availCounts[s], base + (idx < rem ? 1 : 0));
    });
    let assigned = Object.values(splitPreview).reduce((a, b) => a + b, 0);
    while (assigned < effectiveN) {
      let progressed = false;
      for (const s of prio) {
        if ((splitPreview[s] || 0) < availCounts[s]) {
          splitPreview[s] = (splitPreview[s] || 0) + 1;
          assigned += 1;
          progressed = true;
          if (assigned >= effectiveN) break;
        }
      }
      if (!progressed) break;
    }
  }

  return (
    <section
      id="test-builder"
      className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 space-y-6 shadow-xs scroll-mt-20"
    >
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
            Configure Your Mock Test
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Select chapters in one, two, or all three subjects. Unselected subjects are automatically excluded.
          </p>
        </div>
        {!isSignedIn && (
          <span className="text-xs font-semibold text-[#1351B4] bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-lg">
            Sign-in prompt appears only when you click Start Mock Test
          </span>
        )}
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      {/* 3 Subject Multi-Select Unit Dropdowns */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {SUBJECTS.map((sub) => {
          const unitList = unitsBySubject[sub] || [];
          const picked = selectedUnits[sub] || [];
          const allSelected = unitList.length > 0 && picked.length === unitList.length;
          const isOpen = openDropdown === sub;

          return (
            <div key={sub} className="relative">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                {sub}
              </label>
              <button
                type="button"
                onClick={() => onToggleDropdown(isOpen ? null : sub)}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-sm font-semibold text-left transition-colors cursor-pointer ${
                  picked.length > 0
                    ? 'border-[#1351B4] bg-blue-50/50 text-[#0D2754]'
                    : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400'
                }`}
              >
                <span className="truncate">
                  {loadingUnits
                    ? 'Loading chapters…'
                    : picked.length === 0
                    ? `Select ${sub} units…`
                    : allSelected
                    ? `All ${sub} (${unitList.length} units)`
                    : `${picked.length} unit${picked.length > 1 ? 's' : ''} selected`}
                </span>
                <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
              </button>

              {isOpen && (
                <div className="absolute left-0 right-0 mt-1.5 z-20 bg-white border border-slate-200 rounded-xl shadow-xl max-h-72 overflow-y-auto p-2 space-y-1">
                  {unitList.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-slate-500">
                      No verified MCQs uploaded for {sub} yet.
                    </div>
                  ) : (
                    <>
                      <label className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg bg-blue-50/70 hover:bg-blue-100/70 text-xs font-bold text-[#0D2754] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allSelected}
                          onChange={() => onToggleSelectAll(sub)}
                          className="w-4 h-4 accent-[#1351B4] rounded"
                        />
                        <span>Select All ({unitList.length} units)</span>
                      </label>
                      <div className="border-t border-slate-100 my-1" />
                      {unitList.map((u) => {
                        const checked = picked.includes(u.unit);
                        return (
                          <label
                            key={u.unit}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-50 text-xs text-slate-800 cursor-pointer"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => onToggleUnit(sub, u.unit)}
                                className="w-4 h-4 accent-[#1351B4] rounded shrink-0"
                              />
                              <span className="truncate">{u.unit}</span>
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 shrink-0">
                              {u.count}
                            </span>
                          </label>
                        );
                      })}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Question Count + Pre-Test Summary & Process */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch pt-1">
        <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between space-y-3">
          <div>
            <label htmlFor="total-questions-input" className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
              Total Questions
            </label>
            <input
              id="total-questions-input"
              type="number"
              min={1}
              max={Math.min(180, Math.max(1, totalAvailable || 90))}
              value={totalQuestions}
              onChange={(e) => onChangeTotalQuestions(Math.max(1, Math.min(180, Number(e.target.value) || 1)))}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-mono text-base font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <div className="flex flex-wrap gap-1.5 mt-2.5">
              {[10, 15, 25, 30, 75].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChangeTotalQuestions(preset)}
                  className={`px-2.5 py-1 rounded-md text-xs font-mono font-bold border cursor-pointer transition-colors ${
                    totalQuestions === preset
                      ? 'bg-[#1351B4] text-white border-[#1351B4]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {preset} Q
                </button>
              ))}
            </div>
          </div>
          <p className="text-xs text-slate-500">
            Available matching MCQs:{' '}
            <strong className="font-mono text-slate-900">{totalAvailable}</strong>
          </p>
        </div>

        <div className="lg:col-span-8 rounded-xl border border-blue-200 bg-blue-50/40 p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-[#1351B4]">
              Test Details &amp; Marking Rules
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="bg-white rounded-lg border border-blue-100 p-2.5">
                <div className="text-slate-500">Questions</div>
                <div className="font-mono font-bold text-slate-900 text-sm mt-0.5">
                  {totalAvailable > 0 ? effectiveN : 0}
                </div>
              </div>
              <div className="bg-white rounded-lg border border-blue-100 p-2.5">
                <div className="text-slate-500">Duration</div>
                <div className="font-mono font-bold text-slate-900 text-sm mt-0.5">
                  {totalAvailable > 0 ? `${effectiveN * 2} min` : '0 min'}
                </div>
              </div>
              <div className="bg-white rounded-lg border border-blue-100 p-2.5">
                <div className="text-slate-500">Max Marks</div>
                <div className="font-mono font-bold text-slate-900 text-sm mt-0.5">
                  {totalAvailable > 0 ? effectiveN * 4 : 0}
                </div>
              </div>
              <div className="bg-white rounded-lg border border-blue-100 p-2.5">
                <div className="text-slate-500">Marking</div>
                <div className="font-mono font-bold text-slate-900 text-sm mt-0.5">+4 / -1 / 0</div>
              </div>
            </div>

            {activeSubjects.length > 0 && totalAvailable > 0 && (
              <div className="text-xs text-slate-700 pt-1">
                <span className="font-semibold">Subject Split:</span>{' '}
                {SUBJECTS.filter((s) => (splitPreview[s] || 0) > 0)
                  .map((s) => `${s} (${splitPreview[s]})`)
                  .join(' • ')}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-600">
              Auto-submits when the timer reaches 00:00. Instant score &amp; PDF booklets on submit.
            </span>
            <button
              type="button"
              disabled={totalAvailable === 0 || startingTest}
              onClick={onStartTest}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#F57C00] hover:bg-[#E65100] disabled:opacity-50 text-white text-sm font-extrabold shadow-sm transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>{startingTest ? 'Starting Test…' : 'Start Mock Test'}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
