import React, { useCallback, useEffect, useState } from 'react';
import {
  MOTIVATIONAL_QUOTES,
  SUBJECTS,
  type ExamQuestion,
  type ReviewRow,
  type StudentProfile,
  type SubjectName,
  type TestAttempt,
  type UnitCount,
} from '../types';
import { apiRequest } from '../lib/api';
import { LandingHero } from './LandingHero';
import { TestBuilderSection } from './TestBuilderSection';
import { ExamArena } from './ExamArena';
import { PerformanceHistoryTable, ScoreReviewView } from './ScoreAndHistory';

interface StudentPortalProps {
  student: StudentProfile | null;
  activeView: 'home' | 'history';
  cloudinaryCloudName: string;
  pendingAutoStart: boolean;
  onConsumeAutoStart: () => void;
  onRequireAuthForTest: () => void;
  onExamStateChange: (inExam: boolean) => void;
}

export const StudentPortal: React.FC<StudentPortalProps> = ({
  student,
  activeView,
  cloudinaryCloudName,
  pendingAutoStart,
  onConsumeAutoStart,
  onRequireAuthForTest,
  onExamStateChange,
}) => {
  const [quote, setQuote] = useState(
    () => MOTIVATIONAL_QUOTES[Math.floor(Math.random() * MOTIVATIONAL_QUOTES.length)]
  );
  const [unitsBySubject, setUnitsBySubject] = useState<Record<SubjectName, UnitCount[]>>({
    Physics: [],
    Chemistry: [],
    Mathematics: [],
  });
  const [totalMcqs, setTotalMcqs] = useState(0);
  const [loadingUnits, setLoadingUnits] = useState(true);
  const [selectedUnits, setSelectedUnits] = useState<Record<SubjectName, string[]>>({
    Physics: [],
    Chemistry: [],
    Mathematics: [],
  });
  const [openDropdown, setOpenDropdown] = useState<SubjectName | null>(null);
  const [totalQuestions, setTotalQuestions] = useState(15);
  const [startingTest, setStartingTest] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);

  // Active exam state
  const [examQuestions, setExamQuestions] = useState<ExamQuestion[] | null>(null);
  const [examSubjects, setExamSubjects] = useState<string[]>([]);
  const [examUnits, setExamUnits] = useState<string[]>([]);
  const [examAllottedSec, setExamAllottedSec] = useState(1800);
  const [submitting, setSubmitting] = useState(false);

  // Result state
  const [latestResult, setLatestResult] = useState<{
    attempt: TestAttempt;
    rows: ReviewRow[];
    flaggedCount: number;
  } | null>(null);

  // Performance history
  const [attempts, setAttempts] = useState<TestAttempt[]>([]);

  // Refresh motivational quote on every new login
  useEffect(() => {
    if (student) {
      setQuote(MOTIVATIONAL_QUOTES[Math.floor(Math.random() * MOTIVATIONAL_QUOTES.length)]);
    }
  }, [student]);

  // Load public catalog of chapter units immediately (no login required to browse)
  useEffect(() => {
    let active = true;
    setLoadingUnits(true);
    apiRequest<{ unitsBySubject: Record<SubjectName, UnitCount[]>; totalMcqs?: number }>('/api/public/units')
      .then((res) => {
        if (!active) return;
        const map = res.unitsBySubject || { Physics: [], Chemistry: [], Mathematics: [] };
        setUnitsBySubject(map);
        const computedTotal = SUBJECTS.reduce(
          (acc, s) => acc + (map[s] || []).reduce((a, u) => a + u.count, 0),
          0
        );
        setTotalMcqs(res.totalMcqs ?? computedTotal);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingUnits(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadAttempts = useCallback(async () => {
    if (!student) {
      setAttempts([]);
      return;
    }
    try {
      const res = await apiRequest<{ attempts: TestAttempt[] }>('/api/student/attempts', {
        auth: 'student',
      });
      setAttempts(res.attempts || []);
    } catch {
      // ignore transient errors
    }
  }, [student]);

  useEffect(() => {
    loadAttempts();
  }, [loadAttempts]);

  useEffect(() => {
    onExamStateChange(Boolean(examQuestions));
  }, [examQuestions, onExamStateChange]);

  const launchTestWithSelection = useCallback(
    async (selection: Record<SubjectName, string[]>, count: number) => {
      setBuilderError(null);
      setOpenDropdown(null);
      const anySelected = SUBJECTS.some((s) => selection[s].length > 0);
      if (!anySelected) {
        setBuilderError('Please select at least one chapter unit before starting a mock test.');
        return;
      }

      if (!student) {
        onRequireAuthForTest();
        return;
      }

      setStartingTest(true);
      try {
        const res = await apiRequest<{
          questions: ExamQuestion[];
          subjects: string[];
          units: string[];
          totalAllottedSec: number;
        }>('/api/student/tests/start', {
          method: 'POST',
          auth: 'student',
          body: { selectedUnitsBySubject: selection, totalQuestions: count },
        });
        setLatestResult(null);
        setExamQuestions(res.questions);
        setExamSubjects(res.subjects);
        setExamUnits(res.units);
        setExamAllottedSec(res.totalAllottedSec);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) {
        setBuilderError(err instanceof Error ? err.message : 'Unable to start mock test.');
      } finally {
        setStartingTest(false);
      }
    },
    [student, onRequireAuthForTest]
  );

  // Resume test launch automatically right after the student signs in from Start Mock Test modal
  useEffect(() => {
    if (student && pendingAutoStart) {
      onConsumeAutoStart();
      launchTestWithSelection(selectedUnits, totalQuestions);
    }
  }, [student, pendingAutoStart, onConsumeAutoStart, launchTestWithSelection, selectedUnits, totalQuestions]);

  const handleToggleUnit = (sub: SubjectName, unit: string) => {
    setSelectedUnits((prev) => {
      const list = prev[sub] || [];
      return {
        ...prev,
        [sub]: list.includes(unit) ? list.filter((u) => u !== unit) : [...list, unit],
      };
    });
  };

  const handleToggleSelectAll = (sub: SubjectName) => {
    const allUnits = (unitsBySubject[sub] || []).map((u) => u.unit);
    setSelectedUnits((prev) => ({
      ...prev,
      [sub]: prev[sub].length === allUnits.length ? [] : allUnits,
    }));
  };

  const handleQuickStartAll = () => {
    const allSelection: Record<SubjectName, string[]> = {
      Physics: (unitsBySubject.Physics || []).map((u) => u.unit),
      Chemistry: (unitsBySubject.Chemistry || []).map((u) => u.unit),
      Mathematics: (unitsBySubject.Mathematics || []).map((u) => u.unit),
    };
    setSelectedUnits(allSelection);
    launchTestWithSelection(allSelection, totalQuestions);
  };

  const handleSubmitExam = useCallback(
    async (payload: {
      responses: Record<string, string | null>;
      flags: Record<string, string[]>;
      timeTakenSec: number;
    }) => {
      if (!examQuestions) return;
      setSubmitting(true);
      try {
        const res = await apiRequest<{
          attempt: TestAttempt;
          rows: ReviewRow[];
          flaggedCount: number;
        }>('/api/student/tests/submit', {
          method: 'POST',
          auth: 'student',
          body: {
            questionIds: examQuestions.map((q) => q.id),
            responses: payload.responses,
            flags: payload.flags,
            subjects: examSubjects,
            units: examUnits,
            timeTakenSec: payload.timeTakenSec,
            totalAllottedSec: examAllottedSec,
          },
        });
        setExamQuestions(null);
        setLatestResult(res);
        loadAttempts();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) {
        setBuilderError(err instanceof Error ? err.message : 'Failed to submit test.');
      } finally {
        setSubmitting(false);
      }
    },
    [examQuestions, examSubjects, examUnits, examAllottedSec, loadAttempts]
  );

  // 1. Active Mock Exam (Pure White Surface)
  if (examQuestions) {
    return (
      <ExamArena
        questions={examQuestions}
        totalAllottedSec={examAllottedSec}
        cloudinaryCloudName={cloudinaryCloudName}
        submitting={submitting}
        onSubmit={handleSubmitExam}
      />
    );
  }

  // 2. Score Publication & Answer Review
  if (latestResult && student) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-7">
        <ScoreReviewView
          student={student}
          attempt={latestResult.attempt}
          rows={latestResult.rows}
          flaggedCount={latestResult.flaggedCount}
          cloudinaryCloudName={cloudinaryCloudName}
          onBackHome={() => setLatestResult(null)}
          onBookletStamped={loadAttempts}
        />
      </div>
    );
  }

  // 3. Dedicated Performance History view
  if (activeView === 'history' && student) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-7 space-y-6">
        <PerformanceHistoryTable
          student={student}
          attempts={attempts}
          cloudinaryCloudName={cloudinaryCloudName}
          onRefresh={loadAttempts}
        />
      </div>
    );
  }

  // 4. Default Public Landing (Option 2) + Test Builder (+ Performance Table when signed in)
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-7 space-y-7">
      <LandingHero
        student={student}
        quote={quote}
        totalQuestionsCount={totalMcqs}
        selectedQuestionTarget={totalQuestions}
        onJumpToBuilder={() =>
          document.getElementById('test-builder')?.scrollIntoView({ behavior: 'smooth' })
        }
        onQuickStartFullMock={handleQuickStartAll}
      />

      <TestBuilderSection
        unitsBySubject={unitsBySubject}
        selectedUnits={selectedUnits}
        openDropdown={openDropdown}
        totalQuestions={totalQuestions}
        loadingUnits={loadingUnits}
        startingTest={startingTest}
        isSignedIn={Boolean(student)}
        error={builderError}
        onToggleDropdown={setOpenDropdown}
        onToggleUnit={handleToggleUnit}
        onToggleSelectAll={handleToggleSelectAll}
        onChangeTotalQuestions={setTotalQuestions}
        onStartTest={() => launchTestWithSelection(selectedUnits, totalQuestions)}
      />

      {student && (
        <PerformanceHistoryTable
          student={student}
          attempts={attempts}
          cloudinaryCloudName={cloudinaryCloudName}
          onRefresh={loadAttempts}
        />
      )}
    </div>
  );
};
