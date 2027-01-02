import { BookOpenCheck, LogOut, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import { INVALID_PHONE_ERROR, isValidPhoneNumber } from '../lib/phoneUtils';

export function OnboardingForm() {
  const { mode, user, data, saveBusinessProfile, signOutWorkspace } = useLedger();
  const isCloudEmailLocked = mode === 'cloud' && Boolean(user?.email);

  const [businessName, setBusinessName] = useState(
    data.businessProfile?.businessName || data.settings.businessName || ''
  );
  const [email, setEmail] = useState(
    (isCloudEmailLocked ? user?.email : data.businessProfile?.email || user?.email || data.settings.email) || ''
  );
  const [phone, setPhone] = useState(
    data.businessProfile?.phone || data.settings.phone || ''
  );
  const [address, setAddress] = useState(
    data.businessProfile?.address || data.settings.address || ''
  );
  const [isOnlineWholesaler, setIsOnlineWholesaler] = useState(
    Boolean(data.businessProfile?.isOnlineWholesaler)
  );
  const [isLicensedPharmacist, setIsLicensedPharmacist] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isCloudEmailLocked && user?.email) {
      setEmail(user.email);
    }
  }, [isCloudEmailLocked, user?.email]);

  const canSubmit =
    businessName.trim().length > 0 &&
    email.trim().length > 0 &&
    address.trim().length > 0 &&
    (!isOnlineWholesaler || phone.trim().length > 0) &&
    isLicensedPharmacist &&
    !submitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!businessName.trim() || !email.trim() || !address.trim()) {
      setError('Please enter your business name, email, and address.');
      return;
    }
    const trimmedPhone = phone.trim();
    if (isOnlineWholesaler && !trimmedPhone) {
      setError('Please enter your WhatsApp number so buyers can contact you for online orders.');
      return;
    }
    if (trimmedPhone && !isValidPhoneNumber(trimmedPhone)) {
      setError(INVALID_PHONE_ERROR);
      return;
    }
    if (!isLicensedPharmacist) {
      setError(
        'You must agree that you are a licensed pharmacist registered in category A/B to continue.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const result = await saveBusinessProfile({
        businessName,
        email: isCloudEmailLocked && user?.email ? user.email : email,
        phone,
        address,
        isOnlineWholesaler,
        isLicensedPharmacist,
      });
      if (!result.ok) {
        setError(result.error || 'Please review the required fields and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-8 py-4 sm:py-6 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <BookOpenCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display font-semibold text-lg text-slate-900 tracking-tight">
                Business Registration
              </h1>
              <p className="text-xs text-slate-500">
                Complete your medical business details to enter LedgerCore
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={signOutWorkspace}
            className="text-xs font-medium text-slate-500 hover:text-slate-900 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            {mode === 'cloud' ? 'Sign Out' : 'Back'}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-8 space-y-5">
          {error && (
            <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Business Name <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="e.g., Al-Shifa Medical Store"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Email <span className="text-red-600">*</span>
              </label>
              <input
                type="email"
                required
                readOnly={isCloudEmailLocked}
                disabled={isCloudEmailLocked}
                value={email}
                onChange={(e) => {
                  if (!isCloudEmailLocked) setEmail(e.target.value);
                }}
                placeholder="pharmacy@example.com"
                className={`w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600 ${
                  isCloudEmailLocked ? 'bg-slate-100 text-slate-600 cursor-not-allowed' : ''
                }`}
              />
              {isCloudEmailLocked && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Automatically set from your login email.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                WhatsApp Number {isOnlineWholesaler && <span className="text-red-600">*</span>}
              </label>
              <input
                type="tel"
                inputMode="numeric"
                required={isOnlineWholesaler}
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="03001234567"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Address <span className="text-red-600">*</span>
              </label>
              <textarea
                rows={2}
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, market, city"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>
          </div>

          <div className="pt-2 space-y-3.5 border-t border-slate-200">
            <div className="pt-2 space-y-1">
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isOnlineWholesaler}
                  onChange={(e) => setIsOnlineWholesaler(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span className="text-sm text-slate-900 font-medium leading-snug">
                  I am online/whole seller
                </span>
              </label>
              {isOnlineWholesaler && (
                <p className="pl-7 text-xs text-slate-500">
                  New wholesaler registrations remain pending until approved by the administrator.
                </p>
              )}
            </div>

            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                required
                checked={isLicensedPharmacist}
                onChange={(e) => setIsLicensedPharmacist(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span className="text-sm text-slate-800 leading-snug">
                I agree that I am a licensed pharmacist registered in category A/B and I will use
                this software solely for medical business.
                <span className="text-red-600"> *</span>
              </span>
            </label>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
              <span>Your business details can be updated anytime in Settings.</span>
            </div>
            <button
              type="submit"
              disabled={!canSubmit}
              className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              {submitting ? 'Saving…' : 'Continue to Workspace'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
