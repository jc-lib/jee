import React, { useEffect, useState } from 'react';
import { apiRequest, getStoredStudentProfile, setStoredStudentProfile, setStudentToken } from './lib/api';
import type { StudentProfile } from './types';
import { Navbar, type NavSection } from './components/Navbar';
import { StudentPortal } from './components/StudentPortal';
import { AdminConsole } from './components/AdminConsole';
import { AuthModal } from './components/AuthModal';
import { AccountSecurityModal } from './components/AccountSecurityModal';

export default function App() {
  const [section, setSection] = useState<NavSection>('home');
  const [student, setStudent] = useState<StudentProfile | null>(() => getStoredStudentProfile<StudentProfile>());
  const [inActiveExam, setInActiveExam] = useState(false);

  const [cloudinaryCloudName, setCloudinaryCloudName] = useState('');
  const [googleClientId, setGoogleClientId] = useState('');

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');
  const [authModalReason, setAuthModalReason] = useState<string | null>(null);
  const [pendingAutoStart, setPendingAutoStart] = useState(false);

  const [securityModalOpen, setSecurityModalOpen] = useState(false);

  useEffect(() => {
    apiRequest<{ cloudinaryCloudName?: string; googleClientId?: string }>('/api/health')
      .then((res) => {
        if (res.cloudinaryCloudName) setCloudinaryCloudName(res.cloudinaryCloudName);
        if (res.googleClientId) setGoogleClientId(res.googleClientId);
      })
      .catch(() => {});
  }, []);

  const handleOpenAuth = (mode: 'signin' | 'signup', reason?: string) => {
    setAuthModalMode(mode);
    setAuthModalReason(reason || null);
    setAuthModalOpen(true);
  };

  const handleRequireAuthForTest = () => {
    setPendingAutoStart(true);
    handleOpenAuth('signin', 'Sign in with Google or your student account to start your mock test.');
  };

  const handleAuthenticated = (profile: StudentProfile) => {
    setStoredStudentProfile(profile);
    setStudent(profile);
    setAuthModalOpen(false);
    setAuthModalReason(null);
  };

  const handleLogout = () => {
    setStudentToken(null);
    setStoredStudentProfile(null);
    setStudent(null);
    setPendingAutoStart(false);
    if (section === 'history') setSection('home');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <Navbar
        activeSection={section}
        student={student}
        inActiveExam={inActiveExam}
        onNavigate={setSection}
        onOpenAuth={(mode) => {
          setPendingAutoStart(false);
          handleOpenAuth(mode);
        }}
        onOpenSecurity={() => setSecurityModalOpen(true)}
        onStudentLogout={handleLogout}
      />

      <main className="flex-1">
        {section === 'admin' ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7">
            <AdminConsole cloudinaryCloudName={cloudinaryCloudName} />
          </div>
        ) : (
          <StudentPortal
            student={student}
            activeView={section === 'history' ? 'history' : 'home'}
            cloudinaryCloudName={cloudinaryCloudName}
            pendingAutoStart={pendingAutoStart}
            onConsumeAutoStart={() => setPendingAutoStart(false)}
            onRequireAuthForTest={handleRequireAuthForTest}
            onExamStateChange={setInActiveExam}
          />
        )}
      </main>

      {!inActiveExam && (
        <footer className="border-t border-slate-200 bg-white py-5 text-center text-xs text-slate-500">
          <div className="max-w-6xl mx-auto px-4 flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-700">JEE Mock — Joint Entrance Mock Test</span>
            <span>Physics • Chemistry • Mathematics • NTA Paper 1 Pattern</span>
          </div>
        </footer>
      )}

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        reasonMessage={authModalReason}
        googleClientId={googleClientId}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingAutoStart(false);
        }}
        onAuthenticated={handleAuthenticated}
      />

      {student && (
        <AccountSecurityModal
          open={securityModalOpen}
          student={student}
          onClose={() => setSecurityModalOpen(false)}
          onUpdateStudent={setStudent}
        />
      )}
    </div>
  );
}
