import { ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import { INVALID_PHONE_ERROR, isValidPhoneNumber } from '../lib/phoneUtils';

export function SettingsView() {
  const {
    mode,
    user,
    permissions,
    data,
    isPlatformAdmin,
    myWholesalerStatus,
    saveBusinessProfile,
  } = useLedger();
  const isCloudEmailLocked = mode === 'cloud' && Boolean(user?.email);

  const [businessName, setBusinessName] = useState(
    data.businessProfile?.businessName || data.settings.businessName
  );
  const [address, setAddress] = useState(
    data.businessProfile?.address || data.settings.address || ''
  );
  const [phone, setPhone] = useState(
    data.businessProfile?.phone || data.settings.phone || ''
  );
  const [email, setEmail] = useState(
    (isCloudEmailLocked ? user?.email : data.businessProfile?.email || data.settings.email) || ''
  );
  const [isOnlineWholesaler, setIsOnlineWholesaler] = useState(
    Boolean(data.businessProfile?.isOnlineWholesaler)
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    if (isCloudEmailLocked && user?.email) {
      setEmail(user.email);
    }
  }, [isCloudEmailLocked, user?.email]);

  const handleSaveRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    const trimmedPhone = phone.trim();
    if (isOnlineWholesaler && !trimmedPhone) {
      setProfileError('WhatsApp number is required for online/wholesaler listings.');
      return;
    }
    if (trimmedPhone && !isValidPhoneNumber(trimmedPhone)) {
      setProfileError(INVALID_PHONE_ERROR);
      return;
    }
    setSavingProfile(true);
    try {
      const result = await saveBusinessProfile({
        businessName,
        email: isCloudEmailLocked && user?.email ? user.email : email,
        phone: trimmedPhone,
        address,
        isOnlineWholesaler,
        isLicensedPharmacist: true,
      });
      if (!result.ok) {
        setProfileError(result.error || 'Could not save business profile.');
      }
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Settings</h1>
        <p className="mt-1 text-sm text-slate-500">
          Business profile and online wholesaler listing
        </p>
      </div>

      <div className="space-y-6">
        {/* Business Registration & Wholesaler Opt-in */}
        <form
          onSubmit={handleSaveRegistration}
          className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4 max-w-3xl"
        >
          <h2 className="text-base font-semibold text-slate-900">
            Business & Wholesaler Profile
          </h2>
          {profileError && (
            <div className="px-3 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {profileError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">Business Name</label>
              <input
                required
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Email</label>
              <input
                type="email"
                required
                readOnly={isCloudEmailLocked}
                disabled={isCloudEmailLocked}
                value={email}
                onChange={(e) => {
                  if (!isCloudEmailLocked) setEmail(e.target.value);
                }}
                className={`w-full px-3 py-2 text-sm border border-slate-300 rounded-lg ${
                  isCloudEmailLocked ? 'bg-slate-100 text-slate-600 cursor-not-allowed' : ''
                }`}
              />
              {isCloudEmailLocked && (
                <p className="mt-1 text-[11px] text-slate-500">Locked to your login email.</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                WhatsApp Number {isOnlineWholesaler && <span className="text-red-600">*</span>}
              </label>
              <input
                type="tel"
                inputMode="numeric"
                required={isOnlineWholesaler}
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (profileError) setProfileError(null);
                }}
                placeholder="03001234567"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">Address</label>
              <input
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <label className="flex items-start gap-3 pt-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isOnlineWholesaler}
              onChange={(e) => setIsOnlineWholesaler(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span className="text-sm text-slate-800">
              I am online/whole seller (lists my business name, WhatsApp number, address, and inventory in Online Order)
            </span>
          </label>

          {isOnlineWholesaler && !isPlatformAdmin && (() => {
            const status = myWholesalerStatus?.approvalStatus || (myWholesalerStatus?.active ? 'approved' : 'pending');
            if (status === 'approved') {
              return (
                <div className="px-3 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                  Wholesaler listing is <strong>approved and active</strong> in Online Order.
                </div>
              );
            }
            if (status === 'rejected') {
              return (
                <div className="px-3 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  Wholesaler registration was <strong>rejected</strong>. Update your details and save to resubmit for administrator approval.
                </div>
              );
            }
            return (
              <div className="px-3 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                <strong>Pending administrator approval.</strong> Your business will appear in Online Order once authorized by the administrator.
              </div>
            );
          })()}

          {data.businessProfile?.isLicensedPharmacist && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
              <span>
                Licensed pharmacist (category A/B) medical-business-only agreement confirmed.
              </span>
            </div>
          )}

          <button
            type="submit"
            disabled={savingProfile}
            className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:bg-slate-300"
          >
            {savingProfile ? 'Saving…' : 'Save Registration Profile'}
          </button>
        </form>
      </div>

      {/* Audit Log */}
      {permissions.canViewAuditLogs && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">Recent Activity</h2>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {data.auditLogs.length === 0 ? (
              <p className="p-6 text-center text-slate-500">No activity recorded yet.</p>
            ) : (
              data.auditLogs.slice(0, 15).map((log) => (
                <div
                  key={log.id}
                  className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="text-slate-800">{log.summary}</span>
                  <span className="font-mono text-slate-400">
                    {log.createdAt.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
