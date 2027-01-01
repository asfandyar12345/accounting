import JSZip from 'jszip';
import { CloudOff, Download, RefreshCw, ShieldAlert, Smartphone, Wifi } from 'lucide-react';
import { useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import { getDeviceId } from '../lib/offlineStore';

const DRIFT_TABLE_MAP = [
  { entity: 'Products', driftTable: 'products (PK id)', firestore: '/products/{id}', sync: 'Versioned LWW + manual conflict' },
  { entity: 'StockAdjustments', driftTable: 'stock_adjustments (append-only)', firestore: '/stockAdjustments/{id}', sync: 'Immutable append queue' },
  { entity: 'Contacts', driftTable: 'contacts (type, opening_bal)', firestore: '/contacts/{id}', sync: 'Versioned merge' },
  { entity: 'TradeDocuments', driftTable: 'documents + document_lines', firestore: '/documents/{id}', sync: 'Provisional ID -> atomic counter' },
  { entity: 'Payments', driftTable: 'payments (FK doc_id)', firestore: '/payments/{id}', sync: 'Immutable append + status roll-up' },
  { entity: 'Accounts (COA)', driftTable: 'accounts (UNIQUE code)', firestore: '/accounts/{id}', sync: 'Accountant/Admin controlled' },
  { entity: 'JournalEntries', driftTable: 'journal_entries + journal_lines', firestore: '/journalEntries/{id}', sync: 'Server-validated Dr == Cr' },
  { entity: 'OutboxQueue', driftTable: 'sync_outbox (local only)', firestore: '—', sync: 'FIFO replay with exponential backoff' },
];

export function SyncView() {
  const {
    mode,
    isOnline,
    simulatedOffline,
    setSimulatedOffline,
    isSyncing,
    outbox,
    conflicts,
    lastSyncedAt,
    triggerSync,
    resolveConflict,
    simulateTestConflict,
  } = useLedger();

  const deviceId = getDeviceId();
  const [downloadingRn, setDownloadingRn] = useState(false);
  const [rnStatus, setRnStatus] = useState('');

  const handleDownloadReactNativeZip = async () => {
    setDownloadingRn(true);
    setRnStatus('');
    try {
      const res = await fetch('/api/react-native/files');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load React Native files.');
      const zip = new JSZip();
      for (const f of data.files as Array<{ path: string; content: string }>) {
        zip.file(`ledgercore-react-native/${f.path}`, f.content);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ledgercore-react-native.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setRnStatus(`Downloaded ${data.files.length} files for Android, iOS, and Windows.`);
    } catch (err) {
      setRnStatus(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloadingRn(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Sync Center & Architecture</h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-500 font-mono break-words">
            Device {deviceId} · Mode {mode === 'cloud' ? 'Cloud Firestore' : 'Local IndexedDB Sandbox'} ·{' '}
            {outbox.length} queued · {conflicts.length} conflicts
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => setSimulatedOffline(!simulatedOffline)}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 ${
              simulatedOffline
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {simulatedOffline ? <CloudOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
            {simulatedOffline ? 'Simulated Offline: ON' : 'Test Offline Mode'}
          </button>
          <button
            onClick={simulateTestConflict}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            Simulate Conflict
          </button>
          <button
            onClick={triggerSync}
            disabled={isSyncing || !isOnline}
            className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            Sync Now
          </button>
        </div>
      </div>

      {/* Sync status strip */}
      <div className="grid grid-cols-1 sm:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Connectivity</p>
          <p className={`mt-1.5 text-lg font-semibold ${isOnline ? 'text-emerald-700' : 'text-amber-700'}`}>
            {isOnline ? 'Online' : 'Offline Queue'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Pending Outbox</p>
          <p className="mt-1.5 text-lg font-mono tabular-nums font-semibold text-slate-900">
            {outbox.filter((m) => m.status === 'pending').length}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Version Conflicts</p>
          <p className={`mt-1.5 text-lg font-mono tabular-nums font-semibold ${conflicts.length ? 'text-red-700' : 'text-slate-900'}`}>
            {conflicts.length}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Last Cloud Sync</p>
          <p className="mt-1.5 text-sm font-mono tabular-nums text-slate-700">
            {lastSyncedAt ? new Date(lastSyncedAt).toLocaleTimeString() : 'Local only'}
          </p>
        </div>
      </div>

      {/* Active Conflicts */}
      {conflicts.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-red-700" />
            Resolve Version Conflicts
          </h2>
          {conflicts.map((c) => (
            <div key={c.id} className="bg-white border border-red-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{c.label}</p>
                  <p className="text-xs text-slate-500 font-mono">
                    {c.collection}/{c.docId} · Detected {new Date(c.detectedAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => resolveConflict(c.id, 'remote')}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    Accept Remote
                  </button>
                  <button
                    onClick={() => resolveConflict(c.id, 'local')}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800"
                  >
                    Keep Local
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <p className="font-semibold text-slate-700 mb-2">Local Device Edit (v{String(c.localData.version || 1)})</p>
                  <pre className="font-mono text-[11px] text-slate-700 overflow-x-auto whitespace-pre-wrap break-words">
                    {JSON.stringify(
                      Object.fromEntries(
                        Object.entries(c.localData).filter(([k]) => !['updatedAt', 'createdAt', 'updatedBy'].includes(k))
                      ),
                      null,
                      2
                    )}
                  </pre>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <p className="font-semibold text-slate-700 mb-2">Remote Server Version (v{String(c.remoteData.version || 1)})</p>
                  <pre className="font-mono text-[11px] text-slate-700 overflow-x-auto whitespace-pre-wrap break-words">
                    {JSON.stringify(
                      Object.fromEntries(
                        Object.entries(c.remoteData).filter(([k]) => !['updatedAt', 'createdAt', 'updatedBy'].includes(k))
                      ),
                      null,
                      2
                    )}
                  </pre>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Outbox Queue */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Outbox Mutation Queue</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="py-2.5 px-5">Collection</th>
                <th className="py-2.5 px-4">Document</th>
                <th className="py-2.5 px-4">Operation</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-5">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {outbox.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-5 text-center text-slate-500">
                    Queue is empty — all local mutations are committed.
                  </td>
                </tr>
              ) : (
                outbox.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 px-5 font-mono text-xs text-slate-700">{m.collection}</td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-900">{m.docId}</td>
                    <td className="py-2.5 px-4 capitalize text-slate-600">{m.operation}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={
                          m.status === 'conflict' || m.status === 'failed'
                            ? 'text-xs font-medium text-red-700 capitalize'
                            : 'text-xs font-medium text-amber-700 capitalize'
                        }
                      >
                        {m.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-5 text-xs text-slate-500">{m.lastError || 'Awaiting sync replay'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* React Native Mobile & Windows Companion Export */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-teal-700" />
            React Native App (Android, iOS & Windows)
          </h2>
          <p className="text-xs text-slate-500 max-w-2xl">
            Download the native companion project using op-sqlite, NetInfo, React Native for Windows adaptive rail navigation, Firebase Google Sign-In, A4 PDF print, Excel export, and WhatsApp PDF sharing.
          </p>
          {rnStatus && <p className="text-xs font-medium text-teal-700 pt-1">{rnStatus}</p>}
        </div>
        <button
          onClick={handleDownloadReactNativeZip}
          disabled={downloadingRn}
          className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          {downloadingRn ? 'Bundling ZIP…' : 'Download RN Project (.zip)'}
        </button>
      </div>

      {/* Cross-Platform Architecture & Flutter/Drift Mapping Blueprint */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Data Model & Flutter / Drift Reference Mapping</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Every live module in this React/IndexedDB/Firestore app mirrors a 1:1 relational schema for Flutter + Drift (SQLite) + Firebase.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="py-2.5 px-5">Entity</th>
                <th className="py-2.5 px-4">Drift / SQLite Table</th>
                <th className="py-2.5 px-4">Firestore Path</th>
                <th className="py-2.5 px-5">Conflict & Sync Strategy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {DRIFT_TABLE_MAP.map((row) => (
                <tr key={row.entity}>
                  <td className="py-2.5 px-5 font-medium text-slate-900">{row.entity}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-600">{row.driftTable}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-600">{row.firestore}</td>
                  <td className="py-2.5 px-5 text-slate-600">{row.sync}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
