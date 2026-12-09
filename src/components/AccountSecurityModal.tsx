import React, { useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import { SECURITY_QUESTIONS, type StudentProfile } from '../types';
import { apiRequest } from '../lib/api';

interface AccountSecurityModalProps {
  open: boolean;
  student: StudentProfile;
  onClose: () => void;
  onUpdateStudent: (updated: StudentProfile) => void;
}

export const AccountSecurityModal: React.FC<AccountSecurityModalProps> = ({
  open,
  student,
  onClose,
  onUpdateStudent,
}) => {
  const [secTab, setSecTab] = useState<'pwd' | 'secq'>('pwd');
  const [verifyMethod, setVerifyMethod] = useState<'password' | 'security_question'>('password');
  const [currentSecret, setCurrentSecret] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confPwd, setConfPwd] = useState('');

  const [updPwd, setUpdPwd] = useState('');
  const [updSecQ, setUpdSecQ] = useState(student.security_question || SECURITY_QUESTIONS[0]);
  const [updSecA, setUpdSecA] = useState('');

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (!open) return null;

  const handleChangePwd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPwd !== confPwd) {
      setMsg({ type: 'err', text: 'New password and confirmation do not match.' });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      await apiRequest('/api/auth/student/change-password', {
        method: 'POST',
        auth: 'student',
        body: { verify_method: verifyMethod, current_secret: currentSecret, new_password: newPwd },
      });
      setCurrentSecret('');
      setNewPwd('');
      setConfPwd('');
      setMsg({ type: 'ok', text: 'Password updated successfully.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update password.' });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateSecQ = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiRequest<{ ok: boolean; security_question: string }>(
        '/api/auth/student/update-security-question',
        {
          method: 'POST',
          auth: 'student',
          body: { current_password: updPwd, security_question: updSecQ, security_answer: updSecA },
        }
      );
      onUpdateStudent({ ...student, security_question: res.security_question });
      setUpdPwd('');
      setUpdSecA('');
      setMsg({ type: 'ok', text: 'Security question saved.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save security question.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <KeyRound className="w-4 h-4 text-[#1351B4]" />
            <span>Account Security</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-lg text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setSecTab('pwd');
                setMsg(null);
              }}
              className={`py-1.5 rounded-md cursor-pointer ${
                secTab === 'pwd' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              Change Password
            </button>
            <button
              type="button"
              onClick={() => {
                setSecTab('secq');
                setMsg(null);
              }}
              className={`py-1.5 rounded-md cursor-pointer ${
                secTab === 'secq' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              Security Question
            </button>
          </div>

          {msg && (
            <div
              className={`px-3.5 py-2.5 rounded-lg text-xs font-medium border ${
                msg.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {msg.text}
            </div>
          )}

          {secTab === 'pwd' ? (
            <form onSubmit={handleChangePwd} className="space-y-3">
              <div className="flex gap-3 text-xs font-medium text-slate-700">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={verifyMethod === 'password'}
                    onChange={() => setVerifyMethod('password')}
                  />
                  <span>Current Password</span>
                </label>
                {student.security_question && (
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      checked={verifyMethod === 'security_question'}
                      onChange={() => setVerifyMethod('security_question')}
                    />
                    <span>Security Question</span>
                  </label>
                )}
              </div>

              {verifyMethod === 'security_question' && student.security_question && (
                <div className="text-xs bg-blue-50 text-blue-900 px-3 py-2 rounded-lg">
                  {student.security_question}
                </div>
              )}

              <input
                type={verifyMethod === 'password' ? 'password' : 'text'}
                required
                value={currentSecret}
                onChange={(e) => setCurrentSecret(e.target.value)}
                placeholder={verifyMethod === 'password' ? 'Current password' : 'Your security answer'}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="password"
                required
                minLength={6}
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                placeholder="New password (min 6 chars)"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="password"
                required
                minLength={6}
                value={confPwd}
                onChange={(e) => setConfPwd(e.target.value)}
                placeholder="Confirm new password"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 bg-[#1351B4] hover:bg-[#0F3D8A] disabled:opacity-60 text-white text-sm font-bold rounded-lg cursor-pointer"
              >
                {busy ? 'Saving…' : 'Update Password'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleUpdateSecQ} className="space-y-3">
              <input
                type="password"
                required
                value={updPwd}
                onChange={(e) => setUpdPwd(e.target.value)}
                placeholder="Confirm current password"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <select
                value={updSecQ}
                onChange={(e) => setUpdSecQ(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {SECURITY_QUESTIONS.map((q) => (
                  <option key={q} value={q}>
                    {q}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={updSecA}
                onChange={(e) => setUpdSecA(e.target.value)}
                placeholder="New security answer"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 bg-[#1351B4] hover:bg-[#0F3D8A] disabled:opacity-60 text-white text-sm font-bold rounded-lg cursor-pointer"
              >
                {busy ? 'Saving…' : 'Save Security Question'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
