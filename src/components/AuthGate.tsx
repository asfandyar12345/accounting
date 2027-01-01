import { BookOpenCheck, Cloud, HardDrive, ShieldCheck } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';

export function AuthGate() {
  const { signInGoogle, enterSandboxMode } = useLedger();

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch">
        <div className="md:col-span-7 p-5 sm:p-8 md:p-10 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5 text-slate-900">
              <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center">
                <BookOpenCheck className="w-5 h-5" />
              </div>
              <span className="font-display font-bold text-xl tracking-tight">LedgerCore</span>
            </div>

            <h1 className="mt-8 text-3xl font-semibold tracking-tight text-slate-900 leading-tight">
              Double-entry accounting, inventory, invoicing, and online wholesale orders.
            </h1>
            <p className="mt-3 text-sm text-slate-600 leading-relaxed max-w-md">
              Manage stock alerts, purchase price profit tracking, online orders with registered
              wholesalers, balanced journals, financial statements, PDF and Excel exports, and
              WhatsApp sharing from one workspace.
            </p>
          </div>

          <div className="mt-10 space-y-3">
            <button
              onClick={signInGoogle}
              className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2.5"
            >
              <Cloud className="w-4 h-4" />
              Sign in with Google (Cloud Sync)
            </button>
            <button
              onClick={() => enterSandboxMode(true)}
              className="w-full py-2.5 px-4 bg-white hover:bg-slate-50 text-slate-900 border border-slate-300 text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2.5"
            >
              <HardDrive className="w-4 h-4" />
              Open Offline Sandbox with Sample Books
            </button>
            <p className="text-xs text-slate-500 pt-1">
              Sandbox runs 100% locally in IndexedDB. Google Sign-In enables Cloud Firestore sync
              and online ordering with registered wholesalers.
            </p>
          </div>
        </div>

        <div className="md:col-span-5 bg-slate-900 text-slate-100 p-8 flex flex-col justify-between">
          <div className="space-y-6">
            <div>
              <p className="text-xs font-medium text-teal-400">Core Accounting Engine</p>
              <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">
                Every invoice, bill, payment, return, and stock adjustment automatically posts
                balanced debit and credit journal entries.
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-teal-400">Offline Conflict Safety</p>
              <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">
                Provisional offline invoice IDs reconcile atomically to gapless server sequences on
                reconnect with side-by-side conflict resolution.
              </p>
            </div>
            <div className="flex items-start gap-2.5 pt-2">
              <ShieldCheck className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
              <p className="text-xs text-slate-400 leading-relaxed">
                Built for licensed pharmacists (category A/B) managing medical inventory and online
                wholesale orders.
              </p>
            </div>
          </div>

          <div className="pt-8 border-t border-slate-800 text-xs text-slate-400 flex items-center justify-between">
            <span>Balanced Trial Engine</span>
            <span className="font-mono tabular-nums text-slate-300">Dr = Cr</span>
          </div>
        </div>
      </div>
    </div>
  );
}
