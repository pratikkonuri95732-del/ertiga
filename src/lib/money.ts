import type { BillingCharges, BillingMethod, Payment, PaymentStatus } from '../types/models';

/**
 * Safe decimal arithmetic helpers using integer hundredths (paise / 0.01 km)
 * to eliminate IEEE-754 floating point drift in financial calculations.
 */
export function toUnits(value: number | string | undefined | null): number {
  const n = typeof value === 'string' ? parseFloat(value) : (value ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function fromUnits(units: number): number {
  return Math.round(units) / 100;
}

export function round2(value: number | string | undefined | null): number {
  return fromUnits(toUnits(value));
}

export function addMoney(...values: Array<number | undefined | null>): number {
  const sum = values.reduce<number>((acc, v) => acc + toUnits(v), 0);
  return fromUnits(sum);
}

export function subMoney(a: number | undefined | null, b: number | undefined | null): number {
  return fromUnits(toUnits(a) - toUnits(b));
}

export function mulMoney(a: number | undefined | null, b: number | undefined | null): number {
  const ua = toUnits(a);
  const ub = toUnits(b);
  return fromUnits(Math.round((ua * ub) / 100));
}

export function formatINR(amount: number | undefined | null): string {
  const val = round2(amount);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
}

export function formatNumber(num: number | undefined | null, decimals = 2): string {
  const val = Number.isFinite(Number(num)) ? Number(num) : 0;
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);
}

export function formatDateDDMMYYYY(dateStr: string | undefined | null): string {
  if (!dateStr) return '—';
  const clean = dateStr.split('T')[0];
  const parts = clean.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentMonthKey(): string {
  return todayISO().slice(0, 7);
}

export function toDateTimeLocalValue(value: string | undefined | null, fallbackDate?: string): string {
  const datePart = fallbackDate || todayISO();
  if (!value) return `${datePart}T09:00`;
  if (value.includes('T')) {
    return value.slice(0, 16);
  }
  // Legacy HH:mm format
  return `${datePart}T${value.slice(0, 5)}`;
}

export function formatDateTimeDisplay(value: string | undefined | null): string {
  if (!value) return '—';
  if (value.includes('T')) {
    const [d, t] = value.split('T');
    return `${formatDateDDMMYYYY(d)} ${t.slice(0, 5)}`;
  }
  return value;
}

export function isDateTimeRangeInvalid(startDateTime: string, endDateTime: string): boolean {
  if (!startDateTime || !endDateTime) return false;
  if (startDateTime.includes('T') && endDateTime.includes('T')) {
    const s = new Date(startDateTime).getTime();
    const e = new Date(endDateTime).getTime();
    if (!Number.isFinite(s) || !Number.isFinite(e)) return false;
    return e < s;
  }
  return false;
}

export function calculateDurationHours(startValue: string, endValue: string): number {
  if (!startValue || !endValue) return 0;
  // Full date-time calculation (multi-day aware)
  if (startValue.includes('T') && endValue.includes('T')) {
    const startMs = new Date(startValue).getTime();
    const endMs = new Date(endValue).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return 0;
    return round2((endMs - startMs) / (1000 * 60 * 60));
  }
  // Fallback for legacy HH:mm values
  const [sh, sm] = startValue.split(':').map(Number);
  const [eh, em] = endValue.split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => !Number.isFinite(n))) return 0;
  const startMins = sh * 60 + sm;
  let endMins = eh * 60 + em;
  if (endMins < startMins) {
    endMins += 24 * 60;
  }
  return round2((endMins - startMins) / 60);
}

export function calculateTotalKm(startingKm: number, endingKm: number): number {
  const s = toUnits(startingKm);
  const e = toUnits(endingKm);
  if (e < s) return 0;
  return fromUnits(e - s);
}

export interface BillingInput {
  billingMethod: BillingMethod;
  startingKm: number;
  endingKm: number;
  ratePerKm: number;
  packageId?: string;
  packageName?: string;
  packagePrice: number;
  includedKm: number;
  includedHours: number;
  actualHours: number;
  extraKmRate: number;
  extraHourRate: number;
  driverAllowance: number;
  nightCharges: number;
  fuelCharges: number;
  tollCharges: number;
  parkingCharges: number;
  extraCharges: number;
  discount: number;
  gstEnabled: boolean;
  gstRate: number;
}

export function computeBilling(input: BillingInput): BillingCharges {
  const totalKm = calculateTotalKm(input.startingKm, input.endingKm);
  const driverAllowance = Math.max(0, round2(input.driverAllowance));
  const nightCharges = Math.max(0, round2(input.nightCharges));
  const fuelCharges = Math.max(0, round2(input.fuelCharges));
  const tollCharges = Math.max(0, round2(input.tollCharges));
  const parkingCharges = Math.max(0, round2(input.parkingCharges));
  const extraCharges = Math.max(0, round2(input.extraCharges));
  const discount = Math.max(0, round2(input.discount));
  const gstRate = input.gstEnabled ? Math.max(0, round2(input.gstRate)) : 0;

  let basicRent = 0;
  let extraKm = 0;
  let extraKmCharge = 0;
  let extraHours = 0;
  let extraHourCharge = 0;

  if (input.billingMethod === 'per_km') {
    basicRent = mulMoney(totalKm, Math.max(0, input.ratePerKm));
  } else {
    basicRent = Math.max(0, round2(input.packagePrice));
    extraKm = Math.max(0, subMoney(totalKm, Math.max(0, input.includedKm)));
    extraKmCharge = mulMoney(extraKm, Math.max(0, input.extraKmRate));
    extraHours = Math.max(0, subMoney(Math.max(0, input.actualHours), Math.max(0, input.includedHours)));
    extraHourCharge = mulMoney(extraHours, Math.max(0, input.extraHourRate));
  }

  const additionalTotal = addMoney(
    extraKmCharge,
    extraHourCharge,
    driverAllowance,
    nightCharges,
    fuelCharges,
    tollCharges,
    parkingCharges,
    extraCharges
  );

  const subtotal = addMoney(basicRent, additionalTotal);
  const taxableBase = Math.max(0, subMoney(subtotal, discount));
  const gstAmount = input.gstEnabled ? fromUnits(Math.round((toUnits(taxableBase) * toUnits(gstRate)) / 10000)) : 0;
  const finalBill = addMoney(taxableBase, gstAmount);

  return {
    billingMethod: input.billingMethod,
    startingKm: Math.max(0, round2(input.startingKm)),
    endingKm: Math.max(0, round2(input.endingKm)),
    totalKm,
    ratePerKm: Math.max(0, round2(input.ratePerKm)),
    packageId: input.packageId,
    packageName: input.packageName,
    packagePrice: Math.max(0, round2(input.packagePrice)),
    includedKm: Math.max(0, round2(input.includedKm)),
    includedHours: Math.max(0, round2(input.includedHours)),
    actualHours: Math.max(0, round2(input.actualHours)),
    extraKm,
    extraKmRate: Math.max(0, round2(input.extraKmRate)),
    extraKmCharge,
    extraHours,
    extraHourRate: Math.max(0, round2(input.extraHourRate)),
    extraHourCharge,
    driverAllowance,
    nightCharges,
    fuelCharges,
    tollCharges,
    parkingCharges,
    extraCharges,
    discount,
    gstEnabled: Boolean(input.gstEnabled),
    gstRate,
    gstAmount,
    basicRent,
    additionalTotal,
    subtotal,
    finalBill,
  };
}

export function computeNetPayments(payments: Payment[]): number {
  let units = 0;
  for (const p of payments) {
    if (p.entryType === 'Refund') {
      units -= toUnits(p.amount);
    } else {
      units += toUnits(p.amount);
    }
  }
  return fromUnits(Math.max(0, units));
}

export function derivePaymentStatus(totalBill: number, amountReceived: number): {
  remainingBalance: number;
  excessAmount: number;
  paymentStatus: PaymentStatus;
} {
  const billUnits = toUnits(totalBill);
  const recUnits = toUnits(amountReceived);
  const diff = billUnits - recUnits;
  if (diff <= 0) {
    return {
      remainingBalance: 0,
      excessAmount: fromUnits(Math.abs(diff)),
      paymentStatus: 'PAID',
    };
  }
  return {
    remainingBalance: fromUnits(diff),
    excessAmount: 0,
    paymentStatus: recUnits > 0 ? 'PARTIALLY PAID' : 'UNPAID',
  };
}

export function formatId(prefix: string, seq: number, includeYear = false): string {
  const padded = String(seq).padStart(4, '0');
  if (includeYear) {
    const year = new Date().getFullYear();
    return `${prefix}-${year}-${padded}`;
  }
  return `${prefix}-${padded}`;
}

export function normalizeMobile(mobile: string): string {
  return mobile.replace(/[^\d]/g, '');
}
