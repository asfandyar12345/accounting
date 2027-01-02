/**
 * Normalizes phone numbers for reliable uniqueness comparisons across the app.
 * Strips all non-digits and normalizes Pakistani country prefixes (+92 / 0092) to local 0-prefixed format.
 */
export function normalizePhoneNumber(raw?: string | null): string {
  if (!raw) return '';
  const digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0092') && digits.length === 14) {
    return `0${digits.slice(4)}`;
  }
  if (digits.startsWith('92') && digits.length === 12) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

export const DUPLICATE_ACCOUNT_PHONE_ERROR =
  'This phone number is already linked to an existing account.';

export const DUPLICATE_CONTACT_PHONE_ERROR =
  'A customer or vendor with this phone number already exists.';
