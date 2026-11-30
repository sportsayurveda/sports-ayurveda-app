import { TREATMENTS } from './constants';

export const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export function treatmentText(e: { treatments: number[] | null; treatment_other: string | null }) {
  return (e.treatments ?? [])
    .map((n) => (n === 20 && e.treatment_other ? `Other: ${e.treatment_other}` : TREATMENTS[n - 1]))
    .join('; ');
}

// Guard against spreadsheet formula injection in exported CSV.
export function csvCell(v: unknown) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

export function isNetworkError(err: { message?: string } | null | undefined) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  return !!err?.message && /fetch|network|load failed|timeout/i.test(err.message);
}

export function normalisePhone(raw: string) {
  let d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}

export const fmtDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : '';
