import { Ban, LogOut } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';

export function SuspendedScreen() {
  const { user, signOutWorkspace } = useLedger();

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-red-200 rounded-xl p-6 sm:p-8 text-center space-y-5 shadow-sm">
        <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
          <Ban className="w-6 h-6" />
        </div>
        <div className="space-y-2">
          <h1 className="text-lg font-semibold text-slate-900">Account Suspended</h1>
          <p className="text-sm text-slate-700 leading-relaxed">
            Sorry for the inconvenience. Your account is suspended due to violation of terms and conditions.
          </p>
          {user?.email && (
            <p className="text-xs font-mono text-slate-500 pt-1">{user.email}</p>
          )}
        </div>
        <button
          type="button"
          onClick={signOutWorkspace}
          className="w-full py-2.5 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center justify-center gap-2 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>
    </div>
  );
}
