import React, { useCallback, useEffect, useState } from 'react';
import JSZip from 'jszip';
import Papa from 'papaparse';
import {
  CheckCircle2,
  Download,
  Flag,
  Image as ImageIcon,
  Lock,
  RefreshCw,
  Save,
  Upload,
} from 'lucide-react';
import {
  SUBJECTS,
  type FlaggedItem,
  type SubjectName,
  type SyllabusUnit,
  type TestQuestion,
} from '../types';
import { apiRequest, getStoredAdminEmail, setAdminToken, setStoredAdminEmail } from '../lib/api';
import {
  classifyQuestionsWithSubject,
  estimateDifficulty,
  extractSyllabusText,
  isValidMcq,
  normalizeSubject,
  parseSyllabusDocument,
  stripUnitNumber,
} from '../lib/syllabusMapper';
import { MathText } from './MathText';

type AdminTab = 'syllabus' | 'upload' | 'bank' | 'flags';

function downloadTextFile(content: string, filename: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const AdminConsole: React.FC = () => {
  const [adminEmail, setAdminEmail] = useState<string | null>(() => getStoredAdminEmail());
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPwd, setLoginPwd] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  const [tab, setTab] = useState<AdminTab>('syllabus');
  const [statusBanner, setStatusBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Tab 1: Syllabus
  const [syllabusUnits, setSyllabusUnits] = useState<SyllabusUnit[]>([]);
  const [sylFile, setSylFile] = useState<File | null>(null);
  const [replaceExistingSyl, setReplaceExistingSyl] = useState(true);
  const [sylBusy, setSylBusy] = useState(false);

  // Tab 2: CSV & Cloudinary Image Upload
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [imgFiles, setImgFiles] = useState<FileList | null>(null);
  const [skipExistingImgs, setSkipExistingImgs] = useState(true);
  const [imgProgress, setImgProgress] = useState<{ done: number; total: number; text: string } | null>(null);
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const [csvProgress, setCsvProgress] = useState<{ done: number; total: number; text: string } | null>(null);

  // Tab 3: Question Bank
  const [bankStats, setBankStats] = useState<{ total: number; mcq_count: number; non_mcq_count: number }>({
    total: 0,
    mcq_count: 0,
    non_mcq_count: 0,
  });
  const [bankRows, setBankRows] = useState<TestQuestion[]>([]);
  const [filterSub, setFilterSub] = useState('All');
  const [filterType, setFilterType] = useState('All');
  const [filterLimit, setFilterLimit] = useState(100);
  const [filterSearch, setFilterSearch] = useState('');
  const [bankEdits, setBankEdits] = useState<Record<string, Partial<TestQuestion>>>({});
  const [bankBusy, setBankBusy] = useState(false);

  // Tab 4: Flagged Questions
  const [flagStatusFilter, setFlagStatusFilter] = useState('open');
  const [flags, setFlags] = useState<FlaggedItem[]>([]);
  const [flagDrafts, setFlagDrafts] = useState<Record<string, FlaggedItem>>({});

  const loadSyllabus = useCallback(async () => {
    try {
      const data = await apiRequest<{ units: SyllabusUnit[] }>('/api/admin/syllabus', { auth: 'admin' });
      setSyllabusUnits(data.units);
    } catch {
      // Handled inline
    }
  }, []);

  const loadBank = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        subject: filterSub,
        type: filterType,
        limit: String(filterLimit),
        search: filterSearch,
      });
      const data = await apiRequest<{
        stats: { total: number; mcq_count: number; non_mcq_count: number };
        questions: TestQuestion[];
      }>(`/api/admin/questions?${params.toString()}`, { auth: 'admin' });
      setBankStats(data.stats);
      setBankRows(data.questions);
      setBankEdits({});
    } catch {
      // Handled inline
    }
  }, [filterSub, filterType, filterLimit, filterSearch]);

  const loadFlags = useCallback(async () => {
    try {
      const data = await apiRequest<{ flags: FlaggedItem[] }>(
        `/api/admin/flags?status=${encodeURIComponent(flagStatusFilter)}`,
        { auth: 'admin' }
      );
      setFlags(data.flags);
      const drafts: Record<string, FlaggedItem> = {};
      for (const f of data.flags) drafts[f.flag_id] = { ...f };
      setFlagDrafts(drafts);
    } catch {
      // Handled inline
    }
  }, [flagStatusFilter]);

  useEffect(() => {
    if (!adminEmail) return;
    loadSyllabus();
    if (tab === 'bank') loadBank();
    if (tab === 'flags') loadFlags();
  }, [adminEmail, tab, loadSyllabus, loadBank, loadFlags]);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setLoginBusy(true);
    try {
      const res = await apiRequest<{ token: string; admin: { email: string } }>('/api/auth/admin/login', {
        method: 'POST',
        body: { email: loginEmail, password: loginPwd },
      });
      setAdminToken(res.token);
      setStoredAdminEmail(res.admin.email);
      setAdminEmail(res.admin.email);
      setLoginPwd('');
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Admin login failed');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleUploadSyllabus = async () => {
    if (!sylFile) return;
    setSylBusy(true);
    setStatusBanner(null);
    try {
      const rawText = await extractSyllabusText(sylFile);
      const parsed = parseSyllabusDocument(rawText);
      if (parsed.length === 0) {
        throw new Error('No syllabus units detected. Ensure headings follow UNIT 1: ... format.');
      }
      await apiRequest('/api/admin/syllabus', {
        method: 'POST',
        auth: 'admin',
        body: {
          units: parsed,
          sourceFile: sylFile.name,
          replaceExisting: replaceExistingSyl,
        },
      });
      await loadSyllabus();
      setStatusBanner({
        type: 'ok',
        text: `Saved ${parsed.length} clean syllabus units across Physics, Chemistry, and Mathematics.`,
      });
    } catch (err) {
      setStatusBanner({ type: 'err', text: err instanceof Error ? err.message : 'Syllabus upload failed' });
    } finally {
      setSylBusy(false);
    }
  };

  const handleUploadImagesToCloudinary = async () => {
    if (!imgFiles || imgFiles.length === 0) return;
    setStatusBanner(null);
    setFailedImages([]);
    setImgProgress({ done: 0, total: 1, text: 'Extracting files…' });

    try {
      const items: Array<{ name: string; stem: string; blob: Blob }> = [];
      for (const file of Array.from(imgFiles)) {
        if (file.name.toLowerCase().endsWith('.zip')) {
          const zip = await JSZip.loadAsync(await file.arrayBuffer());
          for (const [entryPath, rawEntry] of Object.entries(zip.files)) {
            const entry = rawEntry as JSZip.JSZipObject;
            if (entry.dir || entryPath.includes('__MACOSX')) continue;
            const base = entryPath.split('/').pop() || '';
            if (!base || base.startsWith('.')) continue;
            if (!/\.(png|jpg|jpeg)$/i.test(base)) continue;
            const blob = await entry.async('blob');
            const stem = base.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_');
            items.push({ name: base, stem, blob });
          }
        } else if (/\.(png|jpg|jpeg)$/i.test(file.name)) {
          const stem = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_');
          items.push({ name: file.name, stem, blob: file });
        }
      }

      if (items.length === 0) {
        setImgProgress(null);
        setStatusBanner({ type: 'err', text: 'No PNG/JPG images found in selection.' });
        return;
      }

      const existingSet = new Set<string>();
      if (skipExistingImgs) {
        setImgProgress({ done: 0, total: items.length, text: 'Checking existing Cloudinary images…' });
        try {
          const ex = await apiRequest<{ existing: string[] }>('/api/admin/cloudinary/existing', { auth: 'admin' });
          for (const n of ex.existing) existingSet.add(n);
        } catch {
          // Proceed without skip list if listing fails
        }
      }

      let uploaded = 0;
      let skipped = 0;
      const failed: string[] = [];

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (skipExistingImgs && (existingSet.has(item.stem) || existingSet.has(item.name))) {
          skipped += 1;
        } else {
          let ok = false;
          let lastErr = '';
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              const sig = await apiRequest<{
                cloudName: string;
                apiKey: string;
                timestamp: number;
                folder: string;
                overwrite: string;
                publicId: string;
                signature: string;
              }>('/api/admin/cloudinary/sign', {
                method: 'POST',
                auth: 'admin',
                body: { publicId: item.stem },
              });
              const fd = new FormData();
              fd.append('file', item.blob, item.name);
              fd.append('api_key', sig.apiKey);
              fd.append('timestamp', String(sig.timestamp));
              fd.append('folder', sig.folder);
              fd.append('overwrite', sig.overwrite);
              fd.append('public_id', sig.publicId);
              fd.append('signature', sig.signature);

              const upRes = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`, {
                method: 'POST',
                body: fd,
              });
              if (!upRes.ok) {
                const txt = await upRes.text();
                throw new Error(txt.slice(0, 120));
              }
              ok = true;
              break;
            } catch (err) {
              lastErr = err instanceof Error ? err.message : 'upload error';
              await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
            }
          }
          if (ok) {
            uploaded += 1;
            existingSet.add(item.stem);
          } else {
            failed.push(`${item.name} (${lastErr})`);
          }
        }

        if ((i + 1) % 5 === 0 || i + 1 === items.length) {
          setImgProgress({
            done: i + 1,
            total: items.length,
            text: `Processed ${i + 1}/${items.length} — Uploaded: ${uploaded}, Skipped: ${skipped}, Failed: ${failed.length}`,
          });
        }
      }

      await apiRequest('/api/admin/uploads/log', {
        method: 'POST',
        auth: 'admin',
        body: {
          uploadType: 'option_images',
          fileName: `${uploaded} uploaded (${skipped} skipped)`,
          storagePath: 'cloudinary:jee_option_images',
          rowsProcessed: uploaded,
        },
      });

      setFailedImages(failed);
      setStatusBanner({
        type: failed.length ? 'err' : 'ok',
        text: `Uploaded ${uploaded} new option image(s) to Cloudinary (${skipped} skipped, ${failed.length} failed).`,
      });
    } catch (err) {
      setStatusBanner({ type: 'err', text: err instanceof Error ? err.message : 'Image upload failed' });
    }
  };

  const handleUploadCsv = async () => {
    if (!csvFile) return;
    setStatusBanner(null);
    setCsvProgress({ done: 0, total: 1, text: 'Parsing CSV & mapping syllabus units…' });
    try {
      const text = (await csvFile.text()).replace(/^\uFEFF/, '');
      const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
      const rawRows: Array<Record<string, string>> = parsed.data || [];
      if (rawRows.length === 0) throw new Error('CSV file has no data rows.');

      const prepped = rawRows.map((r: Record<string, string>) => {
        const subRaw = (r.subject || r.Subject || '').trim();
        const normalizedSub = normalizeSubject(subRaw);
        return {
          source_file: (r.source_file || csvFile.name).trim(),
          subject: normalizedSub || '',
          hadValidSubject: Boolean(normalizedSub),
          question_no: String(r['Question no.'] || r.question_no || '').trim(),
          question: String(r.Question || r.question || '').trim(),
          option_1: String(r['option 1'] || r.option_1 || '').trim(),
          option_2: String(r['option 2'] || r.option_2 || '').trim(),
          option_3: String(r['option 3'] || r.option_3 || '').trim(),
          option_4: String(r['option 4'] || r.option_4 || '').trim(),
          correct_answer: String(r.correct_answer || '').trim() || 'Unknown',
          explanation: String(r.explanation || r.Explanation || r.solution || r.Solution || '').trim(),
          csv_difficulty: String(r.difficulty || '').trim(),
          csv_unit: String(r.unit || '').trim(),
        };
      });

      const classified = classifyQuestionsWithSubject(prepped, syllabusUnits);
      let subjectFixedCount = 0;
      const payloadRows = prepped.map((r, idx) => {
        const cls = classified[idx];
        const finalSubject: SubjectName = cls.subject;
        if (!r.hadValidSubject || cls.subjectChanged) subjectFixedCount += 1;
        const difficulty =
          r.csv_difficulty === 'Easy' || r.csv_difficulty === 'Medium' || r.csv_difficulty === 'Hard'
            ? r.csv_difficulty
            : estimateDifficulty(r.question, [r.option_1, r.option_2, r.option_3, r.option_4]);
        const useCsvUnit = r.csv_unit && !cls.subjectChanged;
        return {
          source_file: r.source_file,
          subject: finalSubject,
          question_no: r.question_no,
          question: r.question,
          unit: stripUnitNumber(useCsvUnit ? r.csv_unit : cls.unit) || 'Unmapped',
          difficulty,
          option_1: r.option_1,
          option_2: r.option_2,
          option_3: r.option_3,
          option_4: r.option_4,
          correct_answer: r.correct_answer,
          explanation: r.explanation,
          is_mcq: isValidMcq(r),
        };
      });

      const mcqCount = payloadRows.filter((r) => r.is_mcq).length;
      const chunkSize = 100;
      for (let start = 0; start < payloadRows.length; start += chunkSize) {
        const batch = payloadRows.slice(start, start + chunkSize);
        await apiRequest('/api/admin/questions/upsert', {
          method: 'POST',
          auth: 'admin',
          body: { rows: batch },
        });
        const done = Math.min(start + batch.length, payloadRows.length);
        setCsvProgress({
          done,
          total: payloadRows.length,
          text: `Saved ${done}/${payloadRows.length} questions to Neon…`,
        });
      }

      await apiRequest('/api/admin/uploads/log', {
        method: 'POST',
        auth: 'admin',
        body: {
          uploadType: 'questions_csv',
          fileName: csvFile.name,
          storagePath: 'neon:questions',
          rowsProcessed: payloadRows.length,
        },
      });

      setStatusBanner({
        type: 'ok',
        text: `Stored & mapped ${payloadRows.length} questions in Neon (${mcqCount} active 1–4 MCQs · ${payloadRows.length - mcqCount} archived with is_mcq=False${subjectFixedCount > 0 ? ` · ${subjectFixedCount} subject(s) normalized/auto-corrected` : ''}).`,
      });
    } catch (err) {
      setStatusBanner({ type: 'err', text: err instanceof Error ? err.message : 'CSV upload failed' });
    }
  };

  const handleExportMappedCsv = async () => {
    setBankBusy(true);
    try {
      const all: TestQuestion[] = [];
      for (let offset = 0; ; offset += 1500) {
        const res = await apiRequest<{ questions: TestQuestion[] }>(
          `/api/admin/questions/export?offset=${offset}&limit=1500`,
          { auth: 'admin' }
        );
        all.push(...res.questions);
        if (res.questions.length < 1500) break;
      }
      const csvStr = Papa.unparse(
        all.map((q) => ({
          source_file: q.source_file,
          subject: q.subject,
          'Question no.': q.question_no,
          Question: q.question,
          unit: q.unit,
          difficulty: q.difficulty || 'Medium',
          'option 1': q.option_1,
          'option 2': q.option_2,
          'option 3': q.option_3,
          'option 4': q.option_4,
          correct_answer: q.correct_answer || 'Unknown',
          explanation: q.explanation || '',
          is_mcq: q.is_mcq ? 'true' : 'false',
        }))
      );
      downloadTextFile('\uFEFF' + csvStr, 'mapped_questions_with_units.csv', 'text/csv;charset=utf-8');
    } catch (err) {
      setStatusBanner({ type: 'err', text: err instanceof Error ? err.message : 'Export failed' });
    } finally {
      setBankBusy(false);
    }
  };

  const handleRemapAll = async () => {
    setBankBusy(true);
    setStatusBanner(null);
    try {
      const all: TestQuestion[] = [];
      for (let offset = 0; ; offset += 1500) {
        const res = await apiRequest<{ questions: TestQuestion[] }>(
          `/api/admin/questions/export?offset=${offset}&limit=1500`,
          { auth: 'admin' }
        );
        all.push(...res.questions);
        if (res.questions.length < 1500) break;
      }
      const classified = classifyQuestionsWithSubject(all, syllabusUnits);
      const changed = all
        .map((q, i) => ({
          id: q.id,
          oldSubject: q.subject,
          oldUnit: q.unit,
          subject: classified[i].subject,
          unit: classified[i].unit,
        }))
        .filter((x) => (x.unit && x.unit !== x.oldUnit) || x.subject !== x.oldSubject);

      const subjectUpdates = changed.filter((c) => c.subject !== c.oldSubject).length;
      for (let start = 0; start < changed.length; start += 100) {
        await apiRequest('/api/admin/questions/remap', {
          method: 'POST',
          auth: 'admin',
          body: {
            updates: changed.slice(start, start + 100).map((c) => ({
              id: c.id,
              subject: c.subject,
              unit: c.unit,
            })),
          },
        });
      }
      await loadBank();
      setStatusBanner({
        type: 'ok',
        text: `Re-mapped all ${all.length} questions against current syllabus (${changed.length} updated, including ${subjectUpdates} subject correction(s)).`,
      });
    } catch (err) {
      setStatusBanner({ type: 'err', text: err instanceof Error ? err.message : 'Remap failed' });
    } finally {
      setBankBusy(false);
    }
  };

  const handleSaveBankEdits = async () => {
    const entries = Object.entries(bankEdits);
    if (entries.length === 0) return;
    setBankBusy(true);
    setStatusBanner(null);
    try {
      for (const [id, patch] of entries) {
        await apiRequest(`/api/admin/questions/${id}`, {
          method: 'PATCH',
          auth: 'admin',
          body: patch,
        });
      }
      await loadBank();
      setStatusBanner({ type: 'ok', text: `Saved edits to ${entries.length} question(s) in Neon.` });
    } catch (err) {
      setStatusBanner({ type: 'err', text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setBankBusy(false);
    }
  };

  const unitOptions = Array.from(new Set([...syllabusUnits.map((u) => u.unit_name), 'Unmapped'])).sort();

  // =========================================================================
  // ADMIN LOGIN FORM (Email + Password)
  // =========================================================================
  if (!adminEmail) {
    return (
      <div className="space-y-6 max-w-xl">
        <div className="rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50 via-white to-amber-50/60 p-6">
          <h1 className="text-2xl font-extrabold text-blue-950">Admin Question Bank &amp; Syllabus Manager</h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Upload JEE syllabus, question CSVs, Cloudinary option diagrams, and review student-flagged questions.
          </p>
        </div>

        <form onSubmit={handleAdminLogin} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-xs">
          {loginError && (
            <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
              {loginError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Email Address</label>
            <input
              type="email"
              required
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Password</label>
            <input
              type="password"
              required
              value={loginPwd}
              onChange={(e) => setLoginPwd(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>
          <button
            type="submit"
            disabled={loginBusy}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
          >
            {loginBusy ? 'Signing In…' : 'Sign In as Admin'}
          </button>
        </form>
      </div>
    );
  }

  // =========================================================================
  // ADMIN 4-TAB CONSOLE
  // =========================================================================
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-blue-950">Admin Question Bank &amp; Syllabus Manager</h1>
          <p className="text-xs text-slate-500">Signed in as Admin ({adminEmail})</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setAdminToken(null);
            setAdminEmail(null);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
        >
          <Lock className="w-3.5 h-3.5" />
          <span>Lock Admin Session</span>
        </button>
      </div>

      {statusBanner && (
        <div
          className={`px-4 py-3 rounded-xl text-xs font-medium border ${
            statusBanner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {statusBanner.text}
        </div>
      )}

      {/* 4 Admin Tabs matching original structure */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-indigo-50/80 border border-blue-100 rounded-xl w-fit">
        {(
          [
            ['syllabus', '1. Upload JEE Syllabus'],
            ['upload', '2. Upload CSV & Option Images'],
            ['bank', '3. Question Bank & Overrides'],
            ['flags', '4. Flagged Questions Review'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              setStatusBanner(null);
            }}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              tab === id ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: SYLLABUS */}
      {tab === 'syllabus' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">Upload JEE Main Syllabus (PDF or TXT)</h2>
            <p className="text-xs text-slate-600">
              Automatically excludes Paper 2A/2B, strips unit numbers, and saves clean Physics/Chemistry/Mathematics units to Neon.
            </p>
            <input
              type="file"
              accept=".pdf,.txt"
              onChange={(e) => setSylFile(e.target.files?.[0] || null)}
              className="block w-full max-w-md text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border file:border-blue-300 file:bg-blue-50 file:text-blue-700 file:font-semibold hover:file:bg-blue-100 file:cursor-pointer cursor-pointer"
            />
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-blue-50 border border-blue-400 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={replaceExistingSyl}
                onChange={(e) => setReplaceExistingSyl(e.target.checked)}
                className="w-4 h-4 accent-blue-600 rounded"
              />
              <span>Replace existing syllabus units before saving (clears old/wrong units)</span>
            </label>
            <div>
              <button
                type="button"
                disabled={!sylFile || sylBusy}
                onClick={handleUploadSyllabus}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>{sylBusy ? 'Parsing & Saving…' : 'Parse & Save Syllabus to Neon'}</span>
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 text-xs font-bold text-slate-900">
              Stored Syllabus Units ({syllabusUnits.length})
            </div>
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2 px-4">Subject</th>
                    <th className="py-2 px-4">Unit Name</th>
                    <th className="py-2 px-4">Keywords (sample)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {syllabusUnits.map((u, idx) => (
                    <tr key={`${u.subject}-${u.unit_name}-${idx}`}>
                      <td className="py-2 px-4 font-semibold text-slate-800">{u.subject}</td>
                      <td className="py-2 px-4 text-slate-900">{u.unit_name}</td>
                      <td className="py-2 px-4 text-slate-500">{(u.keywords || []).slice(0, 10).join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CSV & CLOUDINARY OPTION IMAGES */}
      {tab === 'upload' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <ImageIcon className="w-4 h-4 text-blue-600" />
              <span>Option Diagrams → Cloudinary (Free, No Card)</span>
            </div>
            <p className="text-xs text-slate-600">
              Upload your <code>option_images.zip</code> (recommended for 100+ files) or individual PNG/JPG files. Uploads directly to Cloudinary with 3x retry.
            </p>
            <input
              type="file"
              multiple
              accept=".zip,.png,.jpg,.jpeg"
              onChange={(e) => setImgFiles(e.target.files)}
              className="block w-full max-w-md text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border file:border-blue-300 file:bg-blue-50 file:text-blue-700 file:font-semibold hover:file:bg-blue-100 file:cursor-pointer cursor-pointer"
            />
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-blue-50 border border-blue-400 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={skipExistingImgs}
                onChange={(e) => setSkipExistingImgs(e.target.checked)}
                className="w-4 h-4 accent-blue-600 rounded"
              />
              <span>Skip images already uploaded to Cloudinary (fast resume)</span>
            </label>
            <div>
              <button
                type="button"
                disabled={!imgFiles || imgFiles.length === 0}
                onClick={handleUploadImagesToCloudinary}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Upload Option Images to Cloudinary</span>
              </button>
            </div>
            {imgProgress && (
              <div className="space-y-1.5">
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all"
                    style={{ width: `${Math.round((imgProgress.done / Math.max(1, imgProgress.total)) * 100)}%` }}
                  />
                </div>
                <div className="text-xs text-slate-600">{imgProgress.text}</div>
              </div>
            )}
            {failedImages.length > 0 && (
              <button
                type="button"
                onClick={() => downloadTextFile(failedImages.join('\n'), 'failed_images.txt')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-400 bg-amber-50 text-xs font-semibold text-amber-900 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Failed Image List ({failedImages.length})</span>
              </button>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Upload className="w-4 h-4 text-blue-600" />
              <span>Extracted Question CSV → Neon PostgreSQL</span>
            </div>
            <p className="text-xs text-slate-600">
              Upload <code>consolidated_questions_fixed.csv</code>. Auto-maps units, silently tags difficulty, marks valid 1–4 MCQs, and upserts in chunks without duplicates.
            </p>
            <input
              type="file"
              accept=".csv"
              onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
              className="block w-full max-w-md text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border file:border-blue-300 file:bg-blue-50 file:text-blue-700 file:font-semibold hover:file:bg-blue-100 file:cursor-pointer cursor-pointer"
            />
            <div>
              <button
                type="button"
                disabled={!csvFile}
                onClick={handleUploadCsv}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Map Units &amp; Store CSV in Neon</span>
              </button>
            </div>
            {csvProgress && (
              <div className="space-y-1.5">
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all"
                    style={{ width: `${Math.round((csvProgress.done / Math.max(1, csvProgress.total)) * 100)}%` }}
                  />
                </div>
                <div className="text-xs text-slate-600">{csvProgress.text}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: QUESTION BANK & OVERRIDES */}
      {tab === 'bank' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-700">
              Total in Neon: <strong className="font-mono tabular-nums">{bankStats.total}</strong> · Valid MCQs (1–4):{' '}
              <strong className="font-mono text-emerald-700 tabular-nums">{bankStats.mcq_count}</strong> · Non-MCQ/Unknown:{' '}
              <strong className="font-mono text-slate-500 tabular-nums">{bankStats.non_mcq_count}</strong>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={bankBusy}
                onClick={handleRemapAll}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Re-run Syllabus Mapping</span>
              </button>
              <button
                type="button"
                disabled={bankBusy}
                onClick={handleExportMappedCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Mapped CSV</span>
              </button>
              <button
                type="button"
                disabled={bankBusy || Object.keys(bankEdits).length === 0}
                onClick={handleSaveBankEdits}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Edits ({Object.keys(bankEdits).length})</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={filterSub}
              onChange={(e) => setFilterSub(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="All">All Subjects</option>
              {SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="All">All Types</option>
              <option value="MCQs Only">MCQs Only</option>
              <option value="Non-MCQ / Unknown">Non-MCQ / Unknown</option>
            </select>
            <select
              value={filterLimit}
              onChange={(e) => setFilterLimit(Number(e.target.value))}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value={100}>Max 100 rows</option>
              <option value={250}>Max 250 rows</option>
              <option value={500}>Max 500 rows</option>
            </select>
            <input
              type="text"
              placeholder="Search question, unit, Q#…"
              value={filterSearch}
              onChange={(e) => setFilterSearch(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-3">Subject / Q#</th>
                  <th className="py-2.5 px-3 min-w-[260px]">Question</th>
                  <th className="py-2.5 px-3 min-w-[190px]">Unit</th>
                  <th className="py-2.5 px-3">Difficulty</th>
                  <th className="py-2.5 px-3 w-20">Key</th>
                  <th className="py-2.5 px-3 w-16 text-center">MCQ?</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {bankRows.map((row) => {
                  const patch = bankEdits[row.id] || {};
                  const curUnit = patch.unit ?? row.unit;
                  const curDiff = patch.difficulty ?? row.difficulty ?? 'Medium';
                  const curKey = patch.correct_answer ?? row.correct_answer ?? '';
                  const curMcq = patch.is_mcq ?? Boolean(row.is_mcq);
                  const updateField = (delta: Partial<TestQuestion>) =>
                    setBankEdits((prev) => ({ ...prev, [row.id]: { ...(prev[row.id] || {}), ...delta } }));

                  return (
                    <tr key={row.id} className="align-top hover:bg-slate-50/50">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-800">{row.subject}</div>
                        <div className="font-mono text-[11px] text-slate-500">{row.question_no}</div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 max-w-md">
                        <div className="line-clamp-3">
                          <MathText text={row.question} />
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={curUnit}
                          onChange={(e) => updateField({ unit: e.target.value })}
                          className="w-full px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                        >
                          {!unitOptions.includes(curUnit) && <option value={curUnit}>{curUnit}</option>}
                          {unitOptions.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={curDiff}
                          onChange={(e) => updateField({ difficulty: e.target.value as 'Easy' | 'Medium' | 'Hard' })}
                          className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                        >
                          <option value="Easy">Easy</option>
                          <option value="Medium">Medium</option>
                          <option value="Hard">Hard</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="text"
                          value={curKey}
                          onChange={(e) => updateField({ correct_answer: e.target.value })}
                          className="w-16 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={curMcq}
                          onChange={(e) => updateField({ is_mcq: e.target.checked })}
                          className="w-4 h-4 accent-blue-600"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: FLAGGED QUESTIONS REVIEW (With Live KaTeX Formula Preview + Option Editors) */}
      {tab === 'flags' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <label className="text-xs font-semibold text-slate-700">Flag Status:</label>
            <select
              value={flagStatusFilter}
              onChange={(e) => setFlagStatusFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="open">open</option>
              <option value="resolved">resolved</option>
              <option value="dismissed">dismissed</option>
              <option value="All">All</option>
            </select>
          </div>

          {flags.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              No {flagStatusFilter} flagged questions found.
            </div>
          ) : (
            <div className="space-y-4">
              {flags.map((f) => {
                const draft = flagDrafts[f.flag_id] || f;
                const setField = <K extends keyof FlaggedItem>(key: K, val: FlaggedItem[K]) =>
                  setFlagDrafts((prev) => ({ ...prev, [f.flag_id]: { ...(prev[f.flag_id] || f), [key]: val } }));

                return (
                  <div key={f.flag_id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 font-semibold text-amber-900">
                        <Flag className="w-3.5 h-3.5 text-amber-600" />
                        <span>{f.flag_status.toUpperCase()}</span>
                        <span>·</span>
                        <span>Reported: {f.reasons}</span>
                      </div>
                      <span className="font-mono text-slate-500">
                        {f.source_file} ({f.question_no})
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Subject</label>
                        <select
                          value={draft.subject}
                          onChange={(e) => setField('subject', e.target.value as SubjectName)}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        >
                          {SUBJECTS.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Unit</label>
                        <select
                          value={draft.unit}
                          onChange={(e) => setField('unit', e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        >
                          {!unitOptions.includes(draft.unit) && <option value={draft.unit}>{draft.unit}</option>}
                          {unitOptions.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Answer Key</label>
                        <input
                          type="text"
                          value={draft.correct_answer}
                          onChange={(e) => setField('correct_answer', e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="flex items-end pb-1">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draft.is_mcq}
                            onChange={(e) => setField('is_mcq', e.target.checked)}
                            className="w-4 h-4 accent-blue-600"
                          />
                          <span>Active MCQ?</span>
                        </label>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Question Text (edit to fix symbols/formulas)
                      </label>
                      <textarea
                        rows={3}
                        value={draft.question}
                        onChange={(e) => setField('question', e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                      />
                      <div className="mt-2 p-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900">
                        <div className="text-[11px] font-semibold text-slate-500 mb-1">Live KaTeX Formula Preview:</div>
                        <MathText text={draft.question} />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {(['1', '2', '3', '4'] as const).map((n) => {
                        const key = `option_${n}` as 'option_1' | 'option_2' | 'option_3' | 'option_4';
                        return (
                          <div key={n}>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Option ({n})</label>
                            <input
                              type="text"
                              value={draft[key]}
                              onChange={(e) => setField(key, e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                            />
                          </div>
                        );
                      })}
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Explanation / Step-by-Step Solution (optional — supports $...$ LaTeX)
                      </label>
                      <textarea
                        rows={3}
                        value={draft.explanation || ''}
                        onChange={(e) => setField('explanation', e.target.value)}
                        placeholder="Add or edit the step-by-step explanation shown to students after submission…"
                        className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                      />
                      {draft.explanation && (
                        <div className="mt-2 p-3 rounded-lg bg-blue-50/50 border border-blue-200 text-xs text-slate-800">
                          <div className="text-[11px] font-semibold text-blue-700 mb-1">Explanation Preview:</div>
                          <MathText text={draft.explanation} />
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/flags/${f.flag_id}`, {
                            method: 'PATCH',
                            auth: 'admin',
                            body: {
                              action: 'resolve',
                              questionFix: {
                                question_id: draft.question_id,
                                subject: draft.subject,
                                unit: draft.unit,
                                question: draft.question,
                                option_1: draft.option_1,
                                option_2: draft.option_2,
                                option_3: draft.option_3,
                                option_4: draft.option_4,
                                correct_answer: draft.correct_answer,
                                explanation: draft.explanation || '',
                                is_mcq: draft.is_mcq,
                              },
                            },
                          });
                          setStatusBanner({ type: 'ok', text: 'Question updated and flag marked resolved.' });
                          loadFlags();
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Save Fix &amp; Resolve</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/flags/${f.flag_id}`, {
                            method: 'PATCH',
                            auth: 'admin',
                            body: { action: 'dismiss' },
                          });
                          loadFlags();
                        }}
                        className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        Dismiss Flag
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
