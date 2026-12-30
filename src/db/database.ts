import {
  LocalTable,
  migrateLegacyIndexedDBIfPresent,
  runLocalTransaction,
} from './localStore';
import type {
  AppSettings,
  AuditLog,
  Booking,
  Customer,
  Expense,
  Invoice,
  Payment,
  RentalPackage,
  Trip,
  Vehicle,
} from '../types/models';
import {
  addMoney,
  computeNetPayments,
  derivePaymentStatus,
  formatId,
  round2,
  subMoney,
  todayISO,
} from '../lib/money';

export const DB_SCHEMA_VERSION = 1;

export class ErtigaDatabase {
  customers = new LocalTable<Customer>('customers');
  vehicles = new LocalTable<Vehicle>('vehicles');
  bookings = new LocalTable<Booking>('bookings');
  trips = new LocalTable<Trip>('trips');
  invoices = new LocalTable<Invoice>('invoices');
  payments = new LocalTable<Payment>('payments');
  expenses = new LocalTable<Expense>('expenses');
  packages = new LocalTable<RentalPackage>('packages');
  settings = new LocalTable<AppSettings>('settings');
  auditLogs = new LocalTable<AuditLog>('auditLogs');

  transaction<R>(
    mode: 'r' | 'rw',
    tables: LocalTable<any> | Array<LocalTable<any>>,
    fn: () => Promise<R> | R
  ): Promise<R> {
    return runLocalTransaction(mode, tables, fn);
  }
}

export const db = new ErtigaDatabase();

export function createDefaultSettings(): AppSettings {
  return {
    id: 'app-settings',
    businessName: 'ERTIGA TAXI RENTAL',
    ownerName: '',
    contactNumber: '',
    whatsappNumber: '',
    businessAddress: '',
    invoiceFooter: 'Thank you for riding with Ertiga Taxi Rental. Drive Smart. Rent Easy. Earn More.',
    defaultPerKmRate: 0,
    defaultDriverAllowance: 0,
    defaultFuelCharges: 0,
    defaultTollCharges: 0,
    defaultParkingCharges: 0,
    defaultExtraKmRate: 0,
    defaultExtraHourRate: 0,
    defaultNightCharges: 0,
    fuelBillingMethod: 'Included in Rate',
    gstEnabled: false,
    defaultGstRate: 5,
    gstNumber: '',
    currency: 'INR',
    dateFormat: 'DD-MM-YYYY',
    theme: 'dark',
    invoicePrefix: 'ETR',
    autoInvoiceNumbering: true,
    backupReminderDays: 7,
    pinEnabled: false,
    nextCustomerSeq: 1,
    nextVehicleSeq: 1,
    nextBookingSeq: 1,
    nextTripSeq: 1,
    nextInvoiceSeq: 1,
    nextPaymentSeq: 1,
    nextExpenseSeq: 1,
    nextPackageSeq: 4,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Editable package templates matching the prompt specifications.
 * Rates start at 0 so no pricing is hardcoded — owners configure rates in Rental Packages or Settings.
 */
export function createDefaultPackageTemplates(): RentalPackage[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'PKG-0001',
      name: 'Local Package',
      price: 0,
      includedKm: 80,
      includedHours: 8,
      extraKmRate: 0,
      extraHourRate: 0,
      driverAllowance: 0,
      nightCharges: 0,
      additionalCharges: 0,
      description: '8 Hours / 80 KM local rental template. Configure your rate before billing.',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'PKG-0002',
      name: 'Full Day',
      price: 0,
      includedKm: 120,
      includedHours: 12,
      extraKmRate: 0,
      extraHourRate: 0,
      driverAllowance: 0,
      nightCharges: 0,
      additionalCharges: 0,
      description: '12 Hours / 120 KM full-day rental template. Configure your rate before billing.',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'PKG-0003',
      name: 'Custom Package',
      price: 0,
      includedKm: 0,
      includedHours: 0,
      extraKmRate: 0,
      extraHourRate: 0,
      driverAllowance: 0,
      nightCharges: 0,
      additionalCharges: 0,
      description: 'Fully customizable duration, distance, and tariff template.',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export async function initializeDatabase(): Promise<void> {
  await migrateLegacyIndexedDBIfPresent([
    'customers',
    'vehicles',
    'bookings',
    'trips',
    'invoices',
    'payments',
    'expenses',
    'packages',
    'settings',
    'auditLogs',
  ]);
  const existingSettings = await db.settings.get('app-settings');
  if (!existingSettings) {
    await db.settings.put(createDefaultSettings());
  }
  const packageCount = await db.packages.count();
  if (packageCount === 0) {
    await db.packages.bulkPut(createDefaultPackageTemplates());
  }
}

export async function writeAuditLog(
  entityType: AuditLog['entityType'],
  entityId: string,
  action: string,
  summary: string,
  previousValue?: string,
  newValue?: string
): Promise<void> {
  const id = `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  await db.auditLogs.put({
    id,
    timestamp: new Date().toISOString(),
    entityType,
    entityId,
    action,
    summary,
    previousValue,
    newValue,
  });
}

export async function getSettingsSafe(): Promise<AppSettings> {
  const existing = await db.settings.get('app-settings');
  if (existing) return existing;
  const def = createDefaultSettings();
  await db.settings.put(def);
  return def;
}

export async function recalculateInvoiceBalanceInTx(invoiceId: string): Promise<Invoice | undefined> {
  const invoice = await db.invoices.get(invoiceId);
  if (!invoice) return undefined;
  const payments = await db.payments.where('invoiceId').equals(invoiceId).toArray();
  const amountReceived = computeNetPayments(payments);
  const { remainingBalance, excessAmount, paymentStatus } = derivePaymentStatus(invoice.totalBill, amountReceived);
  const updated: Invoice = {
    ...invoice,
    amountReceived,
    remainingBalance,
    excessAmount,
    paymentStatus,
    updatedAt: new Date().toISOString(),
  };
  await db.invoices.put(updated);
  return updated;
}

export async function generateNextId(
  key:
    | 'nextCustomerSeq'
    | 'nextVehicleSeq'
    | 'nextBookingSeq'
    | 'nextTripSeq'
    | 'nextInvoiceSeq'
    | 'nextPaymentSeq'
    | 'nextExpenseSeq'
    | 'nextPackageSeq',
  prefix: string,
  includeYear = false
): Promise<string> {
  return db.transaction('rw', db.settings, async () => {
    const s = (await db.settings.get('app-settings')) ?? createDefaultSettings();
    const seq = s[key] || 1;
    await db.settings.put({ ...s, [key]: seq + 1, updatedAt: new Date().toISOString() });
    return formatId(prefix, seq, includeYear);
  });
}

export async function createInvoiceFromBooking(
  bookingId: string,
  status: 'Draft' | 'Finalized',
  previousBalance = 0,
  notes = ''
): Promise<Invoice> {
  return db.transaction('rw', [db.bookings, db.customers, db.vehicles, db.invoices, db.payments, db.settings, db.auditLogs], async () => {
    const booking = await db.bookings.get(bookingId);
    if (!booking) throw new Error('Booking not found.');
    if (booking.status === 'Cancelled') {
      throw new Error('Cannot generate an invoice for a cancelled booking.');
    }

    const existingInv = booking.invoiceId ? await db.invoices.get(booking.invoiceId) : undefined;
    if (existingInv) {
      throw new Error(`An invoice (${existingInv.invoiceNumber}) already exists for this booking.`);
    }

    const customer = await db.customers.get(booking.customerId);
    const vehicle = await db.vehicles.get(booking.vehicleId);
    const settings = (await db.settings.get('app-settings')) ?? createDefaultSettings();

    const seq = settings.nextInvoiceSeq || 1;
    const prefix = (settings.invoicePrefix || 'ETR').trim().toUpperCase();
    const invoiceNumber = formatId(prefix, seq, true);
    const now = new Date().toISOString();

    const invoice: Invoice = {
      id: invoiceNumber,
      invoiceNumber,
      bookingId: booking.id,
      customerId: booking.customerId,
      customerSnapshot: {
        fullName: customer?.fullName ?? booking.customerNameSnapshot,
        mobile: customer?.mobile ?? booking.customerMobileSnapshot,
        address: customer?.address ?? '',
        city: customer?.city ?? '',
        state: customer?.state ?? '',
        pinCode: customer?.pinCode ?? '',
      },
      vehicleSnapshot: {
        name: vehicle?.name ?? booking.vehicleNameSnapshot,
        model: vehicle?.model ?? '',
        registrationNumber: vehicle?.registrationNumber ?? booking.vehicleRegSnapshot,
      },
      businessSnapshot: {
        businessName: settings.businessName || 'ERTIGA TAXI RENTAL',
        ownerName: settings.ownerName || '',
        contactNumber: settings.contactNumber || '',
        businessAddress: settings.businessAddress || '',
        invoiceFooter: settings.invoiceFooter || '',
        logoDataUrl: settings.logoDataUrl,
      },
      invoiceDate: todayISO(),
      journeyDate: booking.journeyDate,
      pickupLocation: booking.pickupLocation,
      dropLocation: booking.dropLocation,
      driverName: booking.driverName,
      billing: { ...booking.billing },
      previousBalance,
      totalBill: booking.billing.finalBill,
      amountReceived: 0,
      remainingBalance: booking.billing.finalBill,
      excessAmount: 0,
      status,
      paymentStatus: booking.billing.finalBill === 0 ? 'PAID' : 'UNPAID',
      notes,
      revision: 1,
      createdAt: now,
      updatedAt: now,
      finalizedAt: status === 'Finalized' ? now : undefined,
    };

    await db.invoices.put(invoice);
    await db.bookings.put({ ...booking, invoiceId: invoice.id, updatedAt: now });

    // Carry over booking advance payments (Cash and/or UPI) atomically,
    // or attach existing pre-invoice advance/refund rows if a partial refund already occurred.
    let paySeq = settings.nextPaymentSeq || 1;
    const preInvoiceRows = (await db.payments.where('invoiceId').equals('').toArray()).filter(
      (p) => p.invoiceNumber === booking.id
    );
    let createdInvoice = invoice;

    if (preInvoiceRows.length > 0) {
      for (const row of preInvoiceRows) {
        await db.payments.put({
          ...row,
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
        });
      }
      const recalculated = await recalculateInvoiceBalanceInTx(invoice.id);
      if (recalculated) createdInvoice = recalculated;
    } else {
      const advanceCash = Math.max(0, Math.round((booking.advanceCash || 0) * 100) / 100);
      const advanceUpi = Math.max(0, Math.round((booking.advanceUpi || 0) * 100) / 100);
      const paymentDate = booking.bookingDate || todayISO();

      const advanceEntries: Array<{ method: Payment['method']; amount: number; ref?: string }> = [];
      if (advanceCash > 0) advanceEntries.push({ method: 'Cash', amount: advanceCash });
      if (advanceUpi > 0) advanceEntries.push({ method: 'UPI', amount: advanceUpi, ref: booking.advanceReference });

      if (advanceEntries.length > 0) {
        for (const entry of advanceEntries) {
          const paymentId = formatId('PAY', paySeq, true);
          paySeq += 1;
          await db.payments.put({
            id: paymentId,
            invoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
            customerId: invoice.customerId,
            customerNameSnapshot: invoice.customerSnapshot.fullName,
            paymentDate,
            amount: entry.amount,
            method: entry.method,
            entryType: 'Advance',
            referenceNumber: entry.ref?.trim() || undefined,
            notes: `Advance received with booking ${booking.id}`,
            createdAt: now,
          });
          await db.auditLogs.put({
            id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
            timestamp: now,
            entityType: 'payment',
            entityId: paymentId,
            action: 'RECORD_PAYMENT',
            summary: `Advance of ₹${entry.amount.toFixed(2)} via ${entry.method} for ${invoice.invoiceNumber}`,
          });
        }
        const recalculated = await recalculateInvoiceBalanceInTx(invoice.id);
        if (recalculated) createdInvoice = recalculated;
      }
    }

    await db.settings.put({
      ...settings,
      nextInvoiceSeq: seq + 1,
      nextPaymentSeq: paySeq,
      updatedAt: now,
    });
    await db.auditLogs.put({
      id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      timestamp: now,
      entityType: 'invoice',
      entityId: invoice.id,
      action: status === 'Finalized' ? 'FINALIZE' : 'CREATE_DRAFT',
      summary: `Created ${status.toLowerCase()} invoice ${invoice.invoiceNumber} for ${invoice.customerSnapshot.fullName} (₹${invoice.totalBill.toFixed(2)})`,
    });

    return createdInvoice;
  });
}

export async function recordPaymentTransaction(input: {
  invoiceId: string;
  amount: number;
  paymentDate: string;
  method: Payment['method'];
  entryType: Payment['entryType'];
  referenceNumber?: string;
  notes?: string;
  allowExcess?: boolean;
}): Promise<{ payment: Payment; invoice: Invoice }> {
  return db.transaction('rw', [db.invoices, db.payments, db.settings, db.auditLogs], async () => {
    const invoice = await db.invoices.get(input.invoiceId);
    if (!invoice) throw new Error('Invoice not found.');
    if (invoice.status === 'Cancelled' && input.entryType !== 'Refund') {
      throw new Error('Cannot record a payment against a cancelled invoice. Only refunds are allowed.');
    }
    const existingPayments = await db.payments.where('invoiceId').equals(invoice.id).toArray();
    const currentReceived = computeNetPayments(existingPayments);
    const remaining = Math.max(0, Math.round((invoice.totalBill - currentReceived) * 100) / 100);

    if (input.amount <= 0) {
      throw new Error('Payment amount must be greater than zero.');
    }
    if (input.entryType === 'Refund') {
      if (input.amount > currentReceived + 0.001) {
        throw new Error(`Refund cannot exceed net amount received (₹${currentReceived.toFixed(2)}).`);
      }
    } else if (!input.allowExcess && input.amount > remaining + 0.001) {
      throw new Error(
        `Amount ₹${input.amount.toFixed(2)} exceeds remaining balance of ₹${remaining.toFixed(2)}. Enable the excess-payment option if recording an overpayment.`
      );
    }

    const settings = (await db.settings.get('app-settings')) ?? createDefaultSettings();
    const seq = settings.nextPaymentSeq || 1;
    const paymentId = formatId('PAY', seq, true);
    const now = new Date().toISOString();

    const payment: Payment = {
      id: paymentId,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      customerId: invoice.customerId,
      customerNameSnapshot: invoice.customerSnapshot.fullName,
      paymentDate: input.paymentDate,
      amount: Math.round(input.amount * 100) / 100,
      method: input.method,
      entryType: input.entryType,
      referenceNumber: input.referenceNumber?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      createdAt: now,
    };

    await db.payments.put(payment);
    await db.settings.put({ ...settings, nextPaymentSeq: seq + 1, updatedAt: now });
    const updatedInvoice = await recalculateInvoiceBalanceInTx(invoice.id);
    if (!updatedInvoice) throw new Error('Failed to update invoice balance.');

    await db.auditLogs.put({
      id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      timestamp: now,
      entityType: 'payment',
      entityId: payment.id,
      action: input.entryType === 'Refund' ? 'REFUND' : 'RECORD_PAYMENT',
      summary: `${input.entryType} of ₹${payment.amount.toFixed(2)} via ${payment.method} for ${invoice.invoiceNumber}`,
    });

    return { payment, invoice: updatedInvoice };
  });
}

export interface RefundableAdvanceSummary {
  total: number;
  cash: number;
  upi: number;
  other: number;
  alreadyRefunded: boolean;
  hasLinkedInvoice: boolean;
}

const REFUND_METHOD_ORDER: Payment['method'][] = ['Cash', 'UPI', 'Bank Transfer', 'Other'];

function computeInvoiceAdvanceRefundBreakdown(existingPayments: Payment[]): {
  cash: number;
  upi: number;
  other: number;
  total: number;
} {
  const netReceived = Math.max(0, computeNetPayments(existingPayments));
  const advByMethod = new Map<Payment['method'], number>();
  const refByMethod = new Map<Payment['method'], number>();

  for (const m of REFUND_METHOD_ORDER) {
    advByMethod.set(m, 0);
    refByMethod.set(m, 0);
  }
  for (const p of existingPayments) {
    if (p.entryType === 'Advance') {
      advByMethod.set(p.method, addMoney(advByMethod.get(p.method) || 0, p.amount));
    } else if (p.entryType === 'Refund') {
      refByMethod.set(p.method, addMoney(refByMethod.get(p.method) || 0, p.amount));
    }
  }

  // First offset matching method refunds against that method's advance
  const remByMethod = new Map<Payment['method'], number>();
  let unallocatedRefund = 0;
  for (const m of REFUND_METHOD_ORDER) {
    const adv = advByMethod.get(m) || 0;
    const ref = refByMethod.get(m) || 0;
    remByMethod.set(m, Math.max(0, subMoney(adv, ref)));
    if (ref > adv) {
      unallocatedRefund = addMoney(unallocatedRefund, subMoney(ref, adv));
    }
  }

  // Deduct any cross-method prior refunds so we never refund more advance than remains
  for (const m of REFUND_METHOD_ORDER) {
    if (unallocatedRefund <= 0) break;
    const avail = remByMethod.get(m) || 0;
    if (avail > 0) {
      const deduct = Math.min(avail, unallocatedRefund);
      remByMethod.set(m, subMoney(avail, deduct));
      unallocatedRefund = subMoney(unallocatedRefund, deduct);
    }
  }

  // Cap total advance refund at net amount actually received on the invoice
  let remainingCap = netReceived;
  let cash = 0;
  let upi = 0;
  let other = 0;
  for (const m of REFUND_METHOD_ORDER) {
    if (remainingCap <= 0) break;
    const amt = Math.min(remByMethod.get(m) || 0, remainingCap);
    if (amt > 0) {
      if (m === 'Cash') cash = addMoney(cash, amt);
      else if (m === 'UPI') upi = addMoney(upi, amt);
      else other = addMoney(other, amt);
      remainingCap = subMoney(remainingCap, amt);
    }
  }

  const total = addMoney(addMoney(cash, upi), other);
  return { cash, upi, other, total };
}

export async function getRefundableAdvanceForBooking(bookingId: string): Promise<RefundableAdvanceSummary> {
  const booking = await db.bookings.get(bookingId);
  if (!booking) {
    return { total: 0, cash: 0, upi: 0, other: 0, alreadyRefunded: false, hasLinkedInvoice: false };
  }
  if (booking.advanceRefunded) {
    return { total: 0, cash: 0, upi: 0, other: 0, alreadyRefunded: true, hasLinkedInvoice: Boolean(booking.invoiceId) };
  }
  if (booking.invoiceId) {
    const inv = await db.invoices.get(booking.invoiceId);
    if (inv) {
      const existingPayments = await db.payments.where('invoiceId').equals(inv.id).toArray();
      const b = computeInvoiceAdvanceRefundBreakdown(existingPayments);
      return {
        total: b.total,
        cash: b.cash,
        upi: b.upi,
        other: b.other,
        alreadyRefunded: false,
        hasLinkedInvoice: true,
      };
    }
  }
  const preInvoiceRows = (await db.payments.where('invoiceId').equals('').toArray()).filter(
    (p) => p.invoiceNumber === booking.id
  );
  if (preInvoiceRows.length > 0) {
    const b = computeInvoiceAdvanceRefundBreakdown(preInvoiceRows);
    return {
      total: b.total,
      cash: b.cash,
      upi: b.upi,
      other: b.other,
      alreadyRefunded: b.total <= 0,
      hasLinkedInvoice: false,
    };
  }
  const cash = Math.max(0, round2(booking.advanceCash || 0));
  const upi = Math.max(0, round2(booking.advanceUpi || 0));
  const total = addMoney(cash, upi);
  return { total, cash, upi, other: 0, alreadyRefunded: false, hasLinkedInvoice: false };
}

/**
 * Records a full or partial refund against an uninvoiced booking's advance amount.
 * Ensures the original advance entry is recorded once in db.payments before appending the refund.
 */
export async function recordBookingAdvanceRefund(input: {
  bookingId: string;
  amount: number;
  paymentDate: string;
  method: Payment['method'];
  referenceNumber?: string;
  notes?: string;
}): Promise<{ payment: Payment; booking: Booking; remainingAdvance: number }> {
  return db.transaction('rw', [db.bookings, db.payments, db.settings, db.auditLogs], async () => {
    const booking = await db.bookings.get(input.bookingId);
    if (!booking) throw new Error('Booking not found.');
    if (booking.invoiceId) {
      throw new Error('This booking has an invoice. Issue the refund against its invoice.');
    }

    const amount = round2(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Refund amount must be greater than zero.');
    }

    const now = new Date().toISOString();
    const settings = (await db.settings.get('app-settings')) ?? createDefaultSettings();
    let paySeq = settings.nextPaymentSeq || 1;

    const existingRows = (await db.payments.where('invoiceId').equals('').toArray()).filter(
      (p) => p.invoiceNumber === booking.id
    );

    const advCash = Math.max(0, round2(booking.advanceCash || 0));
    const advUpi = Math.max(0, round2(booking.advanceUpi || 0));
    const totalAdvance = addMoney(advCash, advUpi);

    let netAvailable = totalAdvance;
    if (existingRows.length > 0) {
      netAvailable = Math.max(0, computeNetPayments(existingRows));
    }

    if (amount > netAvailable + 0.001) {
      throw new Error(`Refund cannot exceed available advance balance (₹${netAvailable.toFixed(2)}).`);
    }

    // Seed the original advance payment rows once if not yet present
    if (existingRows.length === 0) {
      const advDate = booking.bookingDate || input.paymentDate;
      const seedEntries: Array<{ method: Payment['method']; amount: number; ref?: string }> = [];
      if (advCash > 0) seedEntries.push({ method: 'Cash', amount: advCash });
      if (advUpi > 0) seedEntries.push({ method: 'UPI', amount: advUpi, ref: booking.advanceReference });
      for (const entry of seedEntries) {
        const advId = formatId('PAY', paySeq, true);
        paySeq += 1;
        await db.payments.put({
          id: advId,
          invoiceId: '',
          invoiceNumber: booking.id,
          customerId: booking.customerId,
          customerNameSnapshot: booking.customerNameSnapshot,
          paymentDate: advDate,
          amount: entry.amount,
          method: entry.method,
          entryType: 'Advance',
          referenceNumber: entry.ref?.trim() || undefined,
          notes: `Advance received with booking ${booking.id}`,
          createdAt: now,
        });
      }
    }

    const refundId = formatId('PAY', paySeq, true);
    paySeq += 1;
    const refundPayment: Payment = {
      id: refundId,
      invoiceId: '',
      invoiceNumber: booking.id,
      customerId: booking.customerId,
      customerNameSnapshot: booking.customerNameSnapshot,
      paymentDate: input.paymentDate,
      amount,
      method: input.method,
      entryType: 'Refund',
      referenceNumber: input.referenceNumber?.trim() || undefined,
      notes: input.notes?.trim() || `Advance refund for booking ${booking.id}`,
      createdAt: new Date(Date.now() + 1).toISOString(),
    };
    await db.payments.put(refundPayment);

    // Compute updated cumulative refund totals for booking
    const allBookingRefunds = [
      ...existingRows.filter((r) => r.entryType === 'Refund'),
      refundPayment,
    ];
    const refundedCash = allBookingRefunds
      .filter((r) => r.method === 'Cash')
      .reduce((s, r) => addMoney(s, r.amount), 0);
    const refundedUpi = allBookingRefunds
      .filter((r) => r.method === 'UPI')
      .reduce((s, r) => addMoney(s, r.amount), 0);
    const refundedTotal = allBookingRefunds.reduce((s, r) => addMoney(s, r.amount), 0);
    const remainingAdvance = Math.max(0, subMoney(totalAdvance, refundedTotal));

    const updatedBooking: Booking = {
      ...booking,
      advanceRefunded: remainingAdvance <= 0.001,
      advanceRefundCash: refundedCash,
      advanceRefundUpi: refundedUpi,
      advanceRefundedAmount: refundedTotal,
      advanceRefundedAt: now,
      updatedAt: now,
    };
    await db.bookings.put(updatedBooking);
    await db.settings.put({ ...settings, nextPaymentSeq: paySeq, updatedAt: now });

    await db.auditLogs.put({
      id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      timestamp: now,
      entityType: 'payment',
      entityId: refundId,
      action: 'REFUND',
      summary: `Refund of ₹${amount.toFixed(2)} via ${input.method} for booking ${booking.id}`,
    });

    return { payment: refundPayment, booking: updatedBooking, remainingAdvance };
  });
}

export interface CancelTripResult {
  booking: Booking;
  refundedTotal: number;
  refundedCash: number;
  refundedUpi: number;
  refundedOther: number;
  refundPaymentIds: string[];
  alreadyRefunded: boolean;
  cancelledInvoiceId?: string;
}

/**
 * Atomically cancels a booking, its linked trip, and any linked invoice,
 * and records a full refund for all unrefunded advance amounts (Cash / UPI / Other).
 */
export async function cancelTripWithAdvanceRefund(
  bookingId: string,
  refundDate = todayISO()
): Promise<CancelTripResult> {
  return db.transaction(
    'rw',
    [db.bookings, db.trips, db.invoices, db.payments, db.settings, db.auditLogs],
    async () => {
      const booking = await db.bookings.get(bookingId);
      if (!booking) throw new Error('Booking not found.');

      const now = new Date().toISOString();
      const alreadyRefunded = Boolean(booking.advanceRefunded);
      const settings = (await db.settings.get('app-settings')) ?? createDefaultSettings();
      let paySeq = settings.nextPaymentSeq || 1;
      const startPaySeq = paySeq;

      let refundedCash = 0;
      let refundedUpi = 0;
      let refundedOther = 0;
      const refundPaymentIds: string[] = [];
      let cancelledInvoiceId: string | undefined;

      const linkedInvoice = booking.invoiceId ? await db.invoices.get(booking.invoiceId) : undefined;

      if (linkedInvoice) {
        const existingPayments = await db.payments.where('invoiceId').equals(linkedInvoice.id).toArray();
        if (!alreadyRefunded) {
          const breakdown = computeInvoiceAdvanceRefundBreakdown(existingPayments);
          const entries: Array<{ method: Payment['method']; amount: number }> = [];
          if (breakdown.cash > 0) entries.push({ method: 'Cash', amount: breakdown.cash });
          if (breakdown.upi > 0) entries.push({ method: 'UPI', amount: breakdown.upi });
          if (breakdown.other > 0) {
            // Preserve Bank Transfer vs Other accurately if present
            const advBank = existingPayments
              .filter((p) => p.entryType === 'Advance' && p.method === 'Bank Transfer')
              .reduce((s, p) => addMoney(s, p.amount), 0);
            const refBank = existingPayments
              .filter((p) => p.entryType === 'Refund' && p.method === 'Bank Transfer')
              .reduce((s, p) => addMoney(s, p.amount), 0);
            const remBank = Math.min(breakdown.other, Math.max(0, subMoney(advBank, refBank)));
            const remOther = subMoney(breakdown.other, remBank);
            if (remBank > 0) entries.push({ method: 'Bank Transfer', amount: remBank });
            if (remOther > 0) entries.push({ method: 'Other', amount: remOther });
          }

          for (const entry of entries) {
            const paymentId = formatId('PAY', paySeq, true);
            paySeq += 1;
            await db.payments.put({
              id: paymentId,
              invoiceId: linkedInvoice.id,
              invoiceNumber: linkedInvoice.invoiceNumber,
              customerId: linkedInvoice.customerId,
              customerNameSnapshot: linkedInvoice.customerSnapshot.fullName,
              paymentDate: refundDate,
              amount: entry.amount,
              method: entry.method,
              entryType: 'Refund',
              referenceNumber: entry.method === 'UPI' ? booking.advanceReference?.trim() || undefined : undefined,
              notes: `Full advance refund — trip cancelled (${booking.id})`,
              createdAt: now,
            });
            refundPaymentIds.push(paymentId);
            if (entry.method === 'Cash') refundedCash = addMoney(refundedCash, entry.amount);
            else if (entry.method === 'UPI') refundedUpi = addMoney(refundedUpi, entry.amount);
            else refundedOther = addMoney(refundedOther, entry.amount);

            await db.auditLogs.put({
              id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
              timestamp: now,
              entityType: 'payment',
              entityId: paymentId,
              action: 'REFUND',
              summary: `Full advance refund of ₹${entry.amount.toFixed(2)} via ${entry.method} (trip ${booking.id} cancelled)`,
            });
          }
        }

        await db.invoices.put({
          ...linkedInvoice,
          status: 'Cancelled',
          updatedAt: now,
        });
        await recalculateInvoiceBalanceInTx(linkedInvoice.id);
        cancelledInvoiceId = linkedInvoice.id;
      } else if (!alreadyRefunded) {
        // No invoice was created yet: respect any prior partial refunds so we never double-refund
        const preInvoiceRows = (await db.payments.where('invoiceId').equals('').toArray()).filter(
          (p) => p.invoiceNumber === booking.id
        );
        const advCash = Math.max(0, round2(booking.advanceCash || 0));
        const advUpi = Math.max(0, round2(booking.advanceUpi || 0));
        const advanceDate = booking.bookingDate || refundDate;

        const entries: Array<{ method: Payment['method']; amount: number; ref?: string }> = [];
        if (preInvoiceRows.length > 0) {
          const breakdown = computeInvoiceAdvanceRefundBreakdown(preInvoiceRows);
          if (breakdown.cash > 0) entries.push({ method: 'Cash', amount: breakdown.cash });
          if (breakdown.upi > 0) entries.push({ method: 'UPI', amount: breakdown.upi, ref: booking.advanceReference });
          for (const entry of entries) {
            const refundPayId = formatId('PAY', paySeq, true);
            paySeq += 1;
            await db.payments.put({
              id: refundPayId,
              invoiceId: '',
              invoiceNumber: booking.id,
              customerId: booking.customerId,
              customerNameSnapshot: booking.customerNameSnapshot,
              paymentDate: refundDate,
              amount: entry.amount,
              method: entry.method,
              entryType: 'Refund',
              referenceNumber: entry.ref?.trim() || undefined,
              notes: `Full remaining advance refund — trip cancelled (${booking.id})`,
              createdAt: new Date(Date.now() + 1).toISOString(),
            });
            refundPaymentIds.push(refundPayId);
            if (entry.method === 'Cash') refundedCash = addMoney(refundedCash, entry.amount);
            else if (entry.method === 'UPI') refundedUpi = addMoney(refundedUpi, entry.amount);
            await db.auditLogs.put({
              id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
              timestamp: now,
              entityType: 'payment',
              entityId: refundPayId,
              action: 'REFUND',
              summary: `Full advance refund of ₹${entry.amount.toFixed(2)} via ${entry.method} (trip ${booking.id} cancelled)`,
            });
          }
        } else {
          if (advCash > 0) entries.push({ method: 'Cash', amount: advCash });
          if (advUpi > 0) entries.push({ method: 'UPI', amount: advUpi, ref: booking.advanceReference });

          for (const entry of entries) {
            const advancePayId = formatId('PAY', paySeq, true);
            paySeq += 1;
            await db.payments.put({
              id: advancePayId,
              invoiceId: '',
              invoiceNumber: booking.id,
              customerId: booking.customerId,
              customerNameSnapshot: booking.customerNameSnapshot,
              paymentDate: advanceDate,
              amount: entry.amount,
              method: entry.method,
              entryType: 'Advance',
              referenceNumber: entry.ref?.trim() || undefined,
              notes: `Advance received with booking ${booking.id} (cancelled before invoice)`,
              createdAt: now,
            });

            const refundPayId = formatId('PAY', paySeq, true);
            paySeq += 1;
            await db.payments.put({
              id: refundPayId,
              invoiceId: '',
              invoiceNumber: booking.id,
              customerId: booking.customerId,
              customerNameSnapshot: booking.customerNameSnapshot,
              paymentDate: refundDate,
              amount: entry.amount,
              method: entry.method,
              entryType: 'Refund',
              referenceNumber: entry.ref?.trim() || undefined,
              notes: `Full advance refund — trip cancelled (${booking.id})`,
              createdAt: new Date(Date.now() + 1).toISOString(),
            });

            refundPaymentIds.push(refundPayId);
            if (entry.method === 'Cash') refundedCash = addMoney(refundedCash, entry.amount);
            else if (entry.method === 'UPI') refundedUpi = addMoney(refundedUpi, entry.amount);

            await db.auditLogs.put({
              id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
              timestamp: now,
              entityType: 'payment',
              entityId: refundPayId,
              action: 'REFUND',
              summary: `Full advance refund of ₹${entry.amount.toFixed(2)} via ${entry.method} (trip ${booking.id} cancelled)`,
            });
          }
        }
      }

      const refundedTotal = addMoney(addMoney(refundedCash, refundedUpi), refundedOther);
      const totalPriorRefund = round2(booking.advanceRefundedAmount || 0);
      const cumulativeRefunded = addMoney(totalPriorRefund, refundedTotal);
      const cumulativeCash = addMoney(round2(booking.advanceRefundCash || 0), refundedCash);
      const cumulativeUpi = addMoney(round2(booking.advanceRefundUpi || 0), refundedUpi);

      const updatedBooking: Booking = {
        ...booking,
        status: 'Cancelled',
        ...(refundedTotal > 0 && !alreadyRefunded
          ? {
              advanceRefunded: true,
              advanceRefundCash: cumulativeCash,
              advanceRefundUpi: cumulativeUpi,
              advanceRefundedAmount: cumulativeRefunded,
              advanceRefundedAt: now,
            }
          : {}),
        updatedAt: now,
      };
      await db.bookings.put(updatedBooking);

      const linkedTrip = await db.trips.where('bookingId').equals(booking.id).first();
      if (linkedTrip) {
        await db.trips.put({ ...linkedTrip, status: 'Cancelled', updatedAt: now });
      }

      if (paySeq !== startPaySeq) {
        await db.settings.put({ ...settings, nextPaymentSeq: paySeq, updatedAt: now });
      }

      await db.auditLogs.put({
        id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        timestamp: now,
        entityType: 'booking',
        entityId: booking.id,
        action: 'CANCEL_TRIP',
        summary:
          refundedTotal > 0
            ? `Cancelled ${booking.id} and refunded full advance of ₹${refundedTotal.toFixed(2)}`
            : `Cancelled ${booking.id}${alreadyRefunded ? ' (advance previously refunded)' : ''}`,
      });

      return {
        booking: updatedBooking,
        refundedTotal,
        refundedCash,
        refundedUpi,
        refundedOther,
        refundPaymentIds,
        alreadyRefunded,
        cancelledInvoiceId,
      };
    }
  );
}

