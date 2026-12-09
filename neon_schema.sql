-- ============================================================================
-- JEE Main Mock Test & Question Bank Platform — Neon PostgreSQL Schema
-- Run this entire script inside Neon Console -> SQL Editor
-- Keeps 100% column compatibility with your existing Supabase tables!
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. Students (Registration, Password Reset Security Question & Performance History)
create table if not exists public.students (
    id uuid primary key default gen_random_uuid(),
    full_name text not null,
    email text unique not null,
    password_hash text not null,
    security_question text,
    security_answer_hash text,
    created_at timestamptz not null default now()
);

-- 2. Syllabus Units (Parsed from Admin PDF/TXT upload)
create table if not exists public.syllabus_units (
    id uuid primary key default gen_random_uuid(),
    subject text not null check (subject in ('Physics', 'Chemistry', 'Mathematics')),
    unit_name text not null,
    keywords text[] not null default '{}',
    source_file text,
    created_at timestamptz not null default now(),
    unique (subject, unit_name)
);

-- 3. Questions Bank (Mapped to syllabus unit + silent difficulty tag)
create table if not exists public.questions (
    id uuid primary key default gen_random_uuid(),
    source_file text not null,
    subject text not null check (subject in ('Physics', 'Chemistry', 'Mathematics')),
    question_no text not null,
    question text not null,
    unit text not null default 'Unmapped',
    difficulty text not null default 'Medium' check (difficulty in ('Easy', 'Medium', 'Hard')),
    option_1 text not null default '',
    option_2 text not null default '',
    option_3 text not null default '',
    option_4 text not null default '',
    correct_answer text not null default 'Unknown',
    explanation text not null default '',
    is_mcq boolean not null default true,
    content_hash text unique not null,
    created_at timestamptz not null default now()
);

create index if not exists idx_questions_mcq_filter
    on public.questions (is_mcq, subject, unit, difficulty);

-- 4. Uploaded Raw CSV & Syllabus Archive Metadata
create table if not exists public.admin_uploads (
    id uuid primary key default gen_random_uuid(),
    upload_type text not null check (upload_type in ('questions_csv', 'syllabus', 'option_images')),
    file_name text not null,
    storage_path text not null,
    rows_processed integer not null default 0,
    uploaded_at timestamptz not null default now()
);

-- 5. Student Mock Test Attempts (Performance Record Table)
create table if not exists public.test_attempts (
    id uuid primary key default gen_random_uuid(),
    student_id uuid not null references public.students(id) on delete cascade,
    test_date timestamptz not null default now(),
    subjects_covered text not null,
    units_covered text not null,
    total_questions integer not null,
    full_marks integer not null,
    marks_obtained integer not null,
    correct_count integer not null,
    wrong_count integer not null,
    skipped_count integer not null,
    time_taken_sec integer not null,
    total_allotted_sec integer not null,
    booklet_downloaded_at timestamptz
);

create index if not exists idx_test_attempts_student
    on public.test_attempts (student_id, test_date desc);

-- 6. Per-Question Responses for Review & Past Booklet PDFs
create table if not exists public.attempt_answers (
    id uuid primary key default gen_random_uuid(),
    attempt_id uuid not null references public.test_attempts(id) on delete cascade,
    question_id uuid not null references public.questions(id) on delete cascade,
    selected_option text,
    correct_answer text not null,
    status text not null check (status in ('correct', 'wrong', 'skipped')),
    marks_awarded integer not null
);

-- 7. Student-Reported Question Flags (Wrong Subject/Unit/Symbols/Key/Beyond Syllabus)
create table if not exists public.question_flags (
    id uuid primary key default gen_random_uuid(),
    question_id uuid not null references public.questions(id) on delete cascade,
    student_id uuid references public.students(id) on delete set null,
    attempt_id uuid references public.test_attempts(id) on delete set null,
    reasons text not null,
    note text not null default '',
    status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
    created_at timestamptz not null default now()
);

create index if not exists idx_question_flags_status
    on public.question_flags (status, created_at desc);
