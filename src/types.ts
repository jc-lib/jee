export type SubjectName = 'Physics' | 'Chemistry' | 'Mathematics';

export const SUBJECTS: SubjectName[] = ['Physics', 'Chemistry', 'Mathematics'];

export const FLAG_REASON_OPTIONS = [
  'Wrong Subject (e.g. Math Q in Chemistry)',
  'Wrong Syllabus Unit / Beyond Syllabus',
  'Improper Symbols / Broken Math',
  'Incomplete Options / Missing Image',
  'Suspected Wrong Answer Key',
  'Other',
];

export const SECURITY_QUESTIONS = [
  'What was the name of your first school?',
  "What is your mother's maiden name?",
  'What city were you born in?',
  'What was the name of your first pet?',
  'Who was your favorite school teacher?',
  'What is your favorite childhood book or movie?',
];

export const MOTIVATIONAL_QUOTES = [
  'Yes, you can!',
  'Mistakes are proof that you are learning something new.',
  "Every question you solve today builds tomorrow's rank.",
  'Small daily progress adds up to big JEE results.',
  'Stay calm, read carefully, and trust your preparation.',
  'Focus on accuracy first — speed follows naturally.',
  'One tough problem cracked is confidence earned.',
  'Consistency beats intensity. Keep showing up!',
  "Your future self will thank you for today's practice.",
  "Don't fear hard questions — let them sharpen your mind.",
  'Believe in your preparation and give this test your best.',
  'Every mock test turns weak spots into strong topics.',
  'Stay curious, stay steady, and keep moving forward.',
  'Success is built one concept and one practice set at a time.',
  'Breathe deep, stay sharp, and solve with confidence.',
  'Progress, not perfection — learn something from every question.',
];

export interface StudentProfile {
  id: string;
  full_name: string;
  email: string;
  security_question?: string | null;
}

export interface TestQuestion {
  id: string;
  source_file: string;
  subject: SubjectName;
  question_no: string;
  question: string;
  unit: string;
  option_1: string;
  option_2: string;
  option_3: string;
  option_4: string;
  correct_answer?: string;
  explanation?: string;
  difficulty?: 'Easy' | 'Medium' | 'Hard';
  is_mcq?: boolean;
}

export type ExamQuestion = TestQuestion;

export interface ReviewRow {
  question: TestQuestion;
  selected: string | null;
  correct: string;
  status: 'correct' | 'wrong' | 'skipped';
  delta: number;
}

export interface TestAttempt {
  id: string;
  student_id: string;
  test_date: string;
  subjects_covered: string;
  units_covered: string;
  total_questions: number;
  full_marks: number;
  marks_obtained: number;
  correct_count: number;
  wrong_count: number;
  skipped_count: number;
  time_taken_sec: number;
  total_allotted_sec: number;
  booklet_downloaded_at?: string | null;
}

export interface SyllabusUnit {
  id?: string;
  subject: SubjectName;
  unit_name: string;
  keywords: string[];
  source_file?: string;
}

export interface FlaggedItem {
  flag_id: string;
  question_id: string;
  reasons: string;
  note: string;
  flag_status: 'open' | 'resolved' | 'dismissed';
  created_at: string;
  source_file: string;
  subject: SubjectName;
  question_no: string;
  question: string;
  unit: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  option_1: string;
  option_2: string;
  option_3: string;
  option_4: string;
  correct_answer: string;
  explanation?: string;
  is_mcq: boolean;
}
