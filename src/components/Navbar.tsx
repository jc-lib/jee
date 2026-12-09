import React from 'react';
import { Award, Home, KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import type { StudentProfile } from '../types';

export type NavSection = 'home' | 'history' | 'admin';

interface NavbarProps {
  activeSection: NavSection;
  student: StudentProfile | null;
  inActiveExam: boolean;
  onNavigate: (section: NavSection) => void;
  onOpenAuth: (mode: 'signin' | 'signup') => void;
  onOpenSecurity: () => void;
  onStudentLogout: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeSection,
  student,
  inActiveExam,
  onNavigate,
  onOpenAuth,
  onOpenSecurity,
  onStudentLogout,
}) => {
  return (
    <header className="sticky top-0 z-30 bg-[#0D2754] text-white border-b border-blue-900/60 shadow-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-20 sm:h-24 flex items-center justify-between gap-4">
        {/* Emblem + Brand */}
        <button
          type="button"
          onClick={() => !inActiveExam && onNavigate('home')}
          className="flex items-center gap-3.5 text-left group cursor-pointer disabled:cursor-default"
          disabled={inActiveExam}
        >
          <img
            src={`${import.meta.env.BASE_URL}jee-mock-emblem.png?v=2`}
            alt="JEE Mock Emblem"
            className="w-14 h-14 sm:w-[76px] sm:h-[76px] rounded-full bg-white p-1 object-contain shadow-md ring-2 ring-white/25 shrink-0"
          />
          <div className="leading-tight">
            <div className="text-lg sm:text-2xl font-extrabold tracking-tight text-white">JEE Mock</div>
            <div className="text-xs sm:text-sm text-blue-200 font-medium">Joint Entrance Mock Test</div>
          </div>
        </button>

        {/* Center Navigation */}
        {!inActiveExam && (
          <nav className="hidden md:flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                activeSection === 'home'
                  ? 'bg-[#1D63CE] text-white shadow-xs'
                  : 'text-blue-100 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Home className="w-4 h-4" />
              <span>Mock Tests</span>
            </button>

            {student && (
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                  activeSection === 'history'
                    ? 'bg-[#1D63CE] text-white shadow-xs'
                    : 'text-blue-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Award className="w-4 h-4" />
                <span>Performance</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                activeSection === 'admin'
                  ? 'bg-[#1D63CE] text-white shadow-xs'
                  : 'text-blue-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Admin</span>
            </button>
          </nav>
        )}

        {/* Right Actions: Google Login / Sign Up OR Signed-in Student Controls */}
        <div className="flex items-center gap-2.5">
          {inActiveExam ? (
            <span className="text-xs font-semibold text-blue-100 bg-white/10 px-3 py-1.5 rounded-lg">
              Live Test in Progress
            </span>
          ) : student ? (
            <>
              <div className="hidden sm:flex flex-col items-end leading-tight mr-1">
                <span className="text-xs font-bold text-white">{student.full_name}</span>
                <span className="text-[11px] text-blue-200">{student.email}</span>
              </div>
              <button
                type="button"
                onClick={onOpenSecurity}
                title="Account Security"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Security</span>
              </button>
              <button
                type="button"
                onClick={onStudentLogout}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white text-[#0D2754] hover:bg-blue-50 text-xs font-bold transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onOpenAuth('signin')}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white hover:bg-blue-50 text-[#0D2754] text-xs sm:text-sm font-bold shadow-xs transition-colors cursor-pointer"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
                <span>Login</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('signup')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F57C00] hover:bg-[#E65100] text-white text-xs sm:text-sm font-bold shadow-xs transition-colors cursor-pointer"
              >
                <span>Sign Up</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mobile compact nav */}
      {!inActiveExam && (
        <div className="md:hidden border-t border-blue-900/60 px-4 py-1.5 flex items-center gap-2 bg-[#0B2046]">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className={`px-3 py-1 rounded text-xs font-semibold ${
              activeSection === 'home' ? 'bg-[#1D63CE] text-white' : 'text-blue-200'
            }`}
          >
            Mock Tests
          </button>
          {student && (
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className={`px-3 py-1 rounded text-xs font-semibold ${
                activeSection === 'history' ? 'bg-[#1D63CE] text-white' : 'text-blue-200'
              }`}
            >
              Performance
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className={`px-3 py-1 rounded text-xs font-semibold ${
              activeSection === 'admin' ? 'bg-[#1D63CE] text-white' : 'text-blue-200'
            }`}
          >
            Admin
          </button>
        </div>
      )}
    </header>
  );
};
