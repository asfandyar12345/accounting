import { Download, Plus, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import {
  computeGeneralLedger,
  computeTrialBalance,
  formatCurrency,
  round2,
  todayIso,
  uid,
} from '../lib/accountingEngine';
import { exportLedgerToExcel } from '../lib/exportUtils';
import type { AccountType } from '../types/accounting';

export function AccountingView() {
  const { data, permissions, saveAccount, postManualJournal, voidJournalEntry } = useLedger();
  const currency = data.settings.currency || 'PKR';

  const [tab, setTab] = useState<'coa' | 'journals' | 'ledger' | 'trial'>('coa');
  const [selectedAccountId, setSelectedAccountId] = useState(data.accounts[0]?.id || 'acc-1020');
  const [showJournalModal, setShowJournalModal] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);

  // New account state
  const [accCode, setAccCode] = useState('');
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('expense');
  const [accSubType, setAccSubType] = useState('Operating Expense');
  const [accOpening, setAccOpening] = useState('0');

  // New journal state
  const [jeDate, setJeDate] = useState(todayIso());
  const [jeDesc, setJeDesc] = useState('');
  const [jeLines, setJeLines] = useState<Array<{ accountId: string; debit: string; credit: string; memo: string }>>([
    { accountId: 'acc-5200', debit: '0', credit: '0', memo: '' },
    { accountId: 'acc-1020', debit: '0', credit: '0', memo: '' },
  ]);

  const trial = useMemo(
    () => computeTrialBalance(data.accounts, data.journalEntries),
    [data.accounts, data.journalEntries]
  );

  const selectedAccount = data.accounts.find((a) => a.id === selectedAccountId) || data.accounts[0];
  const ledger = useMemo(
    () => (selectedAccount ? computeGeneralLedger(selectedAccount, data.journalEntries) : null),
    [selectedAccount, data.journalEntries]
  );

  const jeDebitSum = round2(jeLines.reduce((s, l) => s + (Number(l.debit) || 0), 0));
  const jeCreditSum = round2(jeLines.reduce((s, l) => s + (Number(l.credit) || 0), 0));
  const jeBalanced = jeDebitSum > 0 && Math.abs(jeDebitSum - jeCreditSum) <= 0.01;

  const handleSaveAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accCode.trim() || !accName.trim()) return;
    saveAccount({
      id: uid(`acc-${accCode.trim()}`),
      code: accCode.trim(),
      name: accName.trim(),
      type: accType,
      subType: accSubType.trim() || accType,
      isSystem: false,
      active: true,
      openingBalance: Number(accOpening) || 0,
    });
    setShowAccountModal(false);
    setAccCode('');
    setAccName('');
    setAccOpening('0');
  };

  const handlePostJournal = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = postManualJournal({
      entryDate: jeDate,
      description: jeDesc.trim(),
      lines: jeLines.map((l) => ({
        accountId: l.accountId,
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0,
        memo: l.memo,
      })),
    });
    if (ok) {
      setShowJournalModal(false);
      setJeDesc('');
      setJeLines([
        { accountId: 'acc-5200', debit: '0', credit: '0', memo: '' },
        { accountId: 'acc-1020', debit: '0', credit: '0', memo: '' },
      ]);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Double-Entry Accounting</h1>
          <p className="mt-1 text-sm text-slate-500">
            Chart of Accounts · {data.journalEntries.length} journals · Trial Balance{' '}
            <span className={trial.isBalanced ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
              {trial.isBalanced ? 'In Balance' : 'Imbalanced'}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => exportLedgerToExcel(data.accounts, data.journalEntries)}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
          {permissions.canPostManualJournal && (
            <>
              <button
                onClick={() => setShowAccountModal(true)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                New Account
              </button>
              <button
                onClick={() => setShowJournalModal(true)}
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Journal Entry
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit max-w-full overflow-x-auto">
        {[
          { id: 'coa', label: 'Chart of Accounts' },
          { id: 'journals', label: 'Journal Entries' },
          { id: 'ledger', label: 'General Ledger' },
          { id: 'trial', label: 'Trial Balance' },
        ].map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id as typeof tab)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === item.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Chart of Accounts */}
      {tab === 'coa' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="py-2.5 px-5">Code</th>
                <th className="py-2.5 px-4">Account Name</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Sub-type</th>
                <th className="py-2.5 px-4 text-right">Current Balance</th>
                <th className="py-2.5 px-5 text-right">Ledger</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trial.rows.map((row) => (
                <tr key={row.accountId} className="hover:bg-slate-50">
                  <td className="py-3 px-5 font-mono tabular-nums text-xs font-medium text-slate-700">{row.code}</td>
                  <td className="py-3 px-4 font-medium text-slate-900">{row.name}</td>
                  <td className="py-3 px-4 capitalize text-slate-600">{row.type}</td>
                  <td className="py-3 px-4 text-slate-500">{row.subType}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                    {formatCurrency(row.balance, currency)}
                  </td>
                  <td className="py-3 px-5 text-right">
                    <button
                      onClick={() => {
                        setSelectedAccountId(row.accountId);
                        setTab('ledger');
                      }}
                      className="text-xs font-medium text-teal-700 hover:text-teal-800"
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* Journal Entries */}
      {tab === 'journals' && (
        <div className="space-y-4">
          {data.journalEntries.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              No journal entries posted yet.
            </div>
          ) : (
            data.journalEntries.map((je) => (
              <div key={je.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm">
                    <span className="font-mono font-semibold text-slate-900">{je.entryNumber}</span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="font-mono tabular-nums text-xs text-slate-500">{je.entryDate}</span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="text-slate-700">{je.description}</span>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <span className="text-slate-500 capitalize">{je.referenceType.replace('_', ' ')}</span>
                    <span className={je.status === 'void' ? 'text-red-700 font-medium' : 'text-emerald-700 font-medium'}>
                      {je.status === 'void' ? 'Voided' : 'Posted'}
                    </span>
                    {permissions.canVoidDocuments && je.status === 'posted' && je.referenceType === 'manual' && (
                      <button onClick={() => voidJournalEntry(je.id)} className="text-red-700 hover:underline">
                        Void
                      </button>
                    )}
                  </div>
                </div>
                <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-100">
                    {je.lines.map((line, i) => (
                      <tr key={i}>
                        <td className="py-2 px-5 font-mono text-slate-500 w-24">{line.accountCode}</td>
                        <td className="py-2 px-4 text-slate-900">
                          {line.accountName}
                          {line.memo && <span className="ml-2 text-slate-400">({line.memo})</span>}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums w-32">
                          {line.debit > 0 ? formatCurrency(line.debit, currency) : ''}
                        </td>
                        <td className="py-2 px-5 text-right font-mono tabular-nums w-32">
                          {line.credit > 0 ? formatCurrency(line.credit, currency) : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t border-slate-200 bg-slate-50/50 font-mono tabular-nums font-semibold">
                    <tr>
                      <td colSpan={2} className="py-2 px-5 text-right text-slate-500">Totals</td>
                      <td className="py-2 px-4 text-right text-slate-900">{formatCurrency(je.totalDebit, currency)}</td>
                      <td className="py-2 px-5 text-right text-slate-900">{formatCurrency(je.totalCredit, currency)}</td>
                    </tr>
                  </tfoot>
                </table>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* General Ledger */}
      {tab === 'ledger' && selectedAccount && ledger && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
            <select
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-medium"
            >
              {data.accounts
                .slice()
                .sort((a, b) => a.code.localeCompare(b.code))
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.name} ({a.type})
                  </option>
                ))}
            </select>
            <div className="text-sm font-mono tabular-nums text-slate-700">
              Opening {formatCurrency(ledger.opening, currency)} · Closing{' '}
              <span className="font-semibold text-slate-900">{formatCurrency(ledger.closing, currency)}</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="py-2.5 px-5">Date</th>
                  <th className="py-2.5 px-4">Entry #</th>
                  <th className="py-2.5 px-4">Description</th>
                  <th className="py-2.5 px-4 text-right">Debit</th>
                  <th className="py-2.5 px-4 text-right">Credit</th>
                  <th className="py-2.5 px-5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ledger.lines.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-5 text-center text-slate-500">
                      No postings recorded for this account yet.
                    </td>
                  </tr>
                ) : (
                  ledger.lines.map((l, idx) => (
                    <tr key={idx}>
                      <td className="py-2.5 px-5 font-mono tabular-nums text-xs text-slate-500">{l.date}</td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-700">{l.entryNumber}</td>
                      <td className="py-2.5 px-4 text-slate-800">{l.description}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{l.debit > 0 ? formatCurrency(l.debit, currency) : '—'}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{l.credit > 0 ? formatCurrency(l.credit, currency) : '—'}</td>
                      <td className="py-2.5 px-5 text-right font-mono tabular-nums font-medium text-slate-900">{formatCurrency(l.runningBalance, currency)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      )}

      {/* Trial Balance */}
      {tab === 'trial' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="py-2.5 px-5">Code</th>
                <th className="py-2.5 px-4">Account</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4 text-right">Debit</th>
                <th className="py-2.5 px-5 text-right">Credit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trial.rows
                .filter((r) => r.debitBalance > 0 || r.creditBalance > 0)
                .map((r) => (
                  <tr key={r.accountId}>
                    <td className="py-2.5 px-5 font-mono text-xs text-slate-600">{r.code}</td>
                    <td className="py-2.5 px-4 text-slate-900">{r.name}</td>
                    <td className="py-2.5 px-4 capitalize text-slate-500">{r.type}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {r.debitBalance > 0 ? formatCurrency(r.debitBalance, currency) : '—'}
                    </td>
                    <td className="py-2.5 px-5 text-right font-mono tabular-nums">
                      {r.creditBalance > 0 ? formatCurrency(r.creditBalance, currency) : '—'}
                    </td>
                  </tr>
                ))}
            </tbody>
            <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold font-mono tabular-nums">
              <tr>
                <td colSpan={3} className="py-3 px-5 text-slate-900">
                  Trial Balance Totals ({trial.isBalanced ? 'Balanced' : 'Mismatch'})
                </td>
                <td className="py-3 px-4 text-right text-slate-900">{formatCurrency(trial.totalDebits, currency)}</td>
                <td className="py-3 px-5 text-right text-slate-900">{formatCurrency(trial.totalCredits, currency)}</td>
              </tr>
            </tfoot>
          </table>
          </div>
        </div>
      )}

      {/* New Manual Journal Modal */}
      {showJournalModal && (
        <div className="fixed inset-0 z-50 bg-white sm:bg-slate-900/40 flex items-stretch sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
          <form onSubmit={handlePostJournal} className="bg-white border-0 sm:border sm:border-slate-200 rounded-none sm:rounded-xl w-full max-w-3xl min-h-[100dvh] sm:min-h-0 p-4 sm:p-6 space-y-4 sm:my-6 sm:max-h-[94vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Post Manual Journal Entry</h2>
              <button type="button" onClick={() => setShowJournalModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Entry Date</label>
                <input required type="date" value={jeDate} onChange={(e) => setJeDate(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">Description</label>
                <input required value={jeDesc} onChange={(e) => setJeDesc(e.target.value)} placeholder="e.g. Monthly office rent accrual" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="sm:hidden divide-y divide-slate-100">
                {jeLines.map((line, i) => (
                  <div key={i} className="p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <select
                        value={line.accountId}
                        onChange={(e) =>
                          setJeLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, accountId: e.target.value } : l)))
                        }
                        className="flex-1 min-w-0 px-2 py-1.5 text-xs border border-slate-200 rounded bg-white"
                      >
                        {data.accounts.map((a) => (
                          <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
                        ))}
                      </select>
                      {jeLines.length > 2 && (
                        <button type="button" onClick={() => setJeLines((prev) => prev.filter((_, idx) => idx !== i))} className="text-slate-400 hover:text-red-600 p-1 shrink-0">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <input
                      value={line.memo}
                      onChange={(e) =>
                        setJeLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, memo: e.target.value } : l)))
                      }
                      placeholder="Memo (optional)"
                      className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded"
                    />
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Debit</label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.debit}
                          onChange={(e) =>
                            setJeLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, debit: e.target.value, credit: Number(e.target.value) > 0 ? '0' : l.credit } : l)))
                          }
                          className="w-full px-2 py-1.5 border border-slate-200 rounded text-right font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Credit</label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.credit}
                          onChange={(e) =>
                            setJeLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, credit: e.target.value, debit: Number(e.target.value) > 0 ? '0' : l.debit } : l)))
                          }
                          className="w-full px-2 py-1.5 border border-slate-200 rounded text-right font-mono tabular-nums"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 px-3 text-left">Account</th>
                      <th className="py-2 px-3 text-left">Memo</th>
                      <th className="py-2 px-3 text-right w-28">Debit</th>
                      <th className="py-2 px-3 text-right w-28">Credit</th>
                      <th className="py-2 px-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {jeLines.map((line, i) => (
                      <tr key={i}>
                        <td className="p-2">
                          <select
                            value={line.accountId}
                            onChange={(e) =>
                              setJeLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, accountId: e.target.value } : l)))
                            }
                            className="w-full px-2 py-1.5 border border-slate-200 rounded bg-white"
                          >
                            {data.accounts.map((a) => (
                              <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            value={line.memo}
                            onChange={(e) =>
                              setJeLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, memo: e.target.value } : l)))
                            }
                            placeholder="Optional"
                            className="w-full px-2 py-1.5 border border-slate-200 rounded"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={line.debit}
                            onChange={(e) =>
                              setJeLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, debit: e.target.value, credit: Number(e.target.value) > 0 ? '0' : l.credit } : l)))
                            }
                            className="w-full px-2 py-1.5 border border-slate-200 rounded text-right font-mono tabular-nums"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={line.credit}
                            onChange={(e) =>
                              setJeLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, credit: e.target.value, debit: Number(e.target.value) > 0 ? '0' : l.debit } : l)))
                            }
                            className="w-full px-2 py-1.5 border border-slate-200 rounded text-right font-mono tabular-nums"
                          />
                        </td>
                        <td className="p-2 text-center">
                          {jeLines.length > 2 && (
                            <button type="button" onClick={() => setJeLines((prev) => prev.filter((_, idx) => idx !== i))} className="text-slate-400 hover:text-red-600">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setJeLines((prev) => [...prev, { accountId: 'acc-1010', debit: '0', credit: '0', memo: '' }])}
                className="text-xs font-medium text-teal-700 hover:text-teal-800"
              >
                + Add Line
              </button>
              <div className="text-xs font-mono tabular-nums flex items-center gap-4">
                <span>Dr: {formatCurrency(jeDebitSum, currency)}</span>
                <span>Cr: {formatCurrency(jeCreditSum, currency)}</span>
                <span className={jeBalanced ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                  {jeBalanced ? 'Balanced' : `Diff: ${formatCurrency(Math.abs(jeDebitSum - jeCreditSum), currency)}`}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowJournalModal(false)} className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg">
                Cancel
              </button>
              <button type="submit" disabled={!jeBalanced} className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50">
                Post Entry
              </button>
            </div>
          </form>
        </div>
      )}

      {/* New Account Modal */}
      {showAccountModal && (
        <div className="fixed inset-0 z-50 bg-white sm:bg-slate-900/40 flex items-stretch sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
          <form onSubmit={handleSaveAccount} className="bg-white border-0 sm:border sm:border-slate-200 rounded-none sm:rounded-xl w-full max-w-md min-h-[100dvh] sm:min-h-0 p-4 sm:p-6 space-y-4 sm:max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">New Account</h2>
              <button type="button" onClick={() => setShowAccountModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Code</label>
                <input required value={accCode} onChange={(e) => setAccCode(e.target.value)} placeholder="5400" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Type</label>
                <select value={accType} onChange={(e) => setAccType(e.target.value as AccountType)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                  <option value="asset">Asset</option>
                  <option value="liability">Liability</option>
                  <option value="equity">Equity</option>
                  <option value="revenue">Revenue</option>
                  <option value="expense">Expense</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Account Name</label>
              <input required value={accName} onChange={(e) => setAccName(e.target.value)} placeholder="Shipping & Freight Expense" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Sub-type</label>
                <input value={accSubType} onChange={(e) => setAccSubType(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Opening Balance</label>
                <input type="number" step="0.01" value={accOpening} onChange={(e) => setAccOpening(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAccountModal(false)} className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800">
                Save Account
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
