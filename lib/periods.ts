const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];

export function monthRange(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(last)}` };
}
export const monthLabel = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
};

// Financial year runs April to March: FY 2026-27 = 2026-04-01 to 2027-03-31
export const fyRange = (startYear: number) => ({ from: `${startYear}-04-01`, to: `${startYear + 1}-03-31` });
export const fyLabel = (startYear: number) => `FY ${startYear}-${pad((startYear + 1) % 100)}`;

export const yearRange = (y: number) => ({ from: `${y}-01-01`, to: `${y}-12-31` });
export const yearLabel = (y: number) => `YEAR ${y}`;

export const ddmmyyyy = (iso: string) => iso.split('-').reverse().join('-');

export function currentFyStart(today = new Date()) {
  const y = today.getFullYear();
  return today.getMonth() >= 3 ? y : y - 1; // month index 3 = April
}
