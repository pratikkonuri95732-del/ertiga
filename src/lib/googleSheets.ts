import { db } from '../db/database';
import { formatDateDDMMYYYY, formatDateTimeDisplay } from './money';

export const SHEET_TABS = [
  'Customers',
  'Bookings',
  'Trips',
  'Invoices',
  'Payments',
  'Expenses',
  'Packages',
  'Settings',
  'AuditLogs',
] as const;

export type SheetTabName = (typeof SHEET_TABS)[number];

export interface SpreadsheetMeta {
  spreadsheetId: string;
  title: string;
  url: string;
  tabs: Array<{ sheetId: number; title: string }>;
}

export class SheetsAuthError extends Error {
  constructor(message = 'Your Google session has expired. Please sign in again.') {
    super(message);
    this.name = 'SheetsAuthError';
  }
}

export function parseSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

async function sheetsFetch<T>(url: string, accessToken: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new SheetsAuthError();
  }

  if (!res.ok) {
    let errMsg = `Google Sheets request failed (${res.status}).`;
    try {
      const body = await res.json();
      if (body?.error?.message) errMsg = body.error.message;
    } catch {
      // ignore JSON parse failure
    }
    throw new Error(errMsg);
  }

  return res.json() as Promise<T>;
}

export async function fetchSpreadsheetMeta(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMeta> {
  const data = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties: { title: string };
    sheets: Array<{ properties: { sheetId: number; title: string } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
    accessToken
  );

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Untitled Spreadsheet',
    url: data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}`,
    tabs: (data.sheets || []).map((s) => ({
      sheetId: s.properties.sheetId,
      title: s.properties.title,
    })),
  };
}

export async function createBackupSpreadsheet(
  accessToken: string,
  title: string
): Promise<SpreadsheetMeta> {
  const cleanTitle = title.trim() || 'ERTIGA TAXI RENTAL - Data';
  const body = {
    properties: { title: cleanTitle },
    sheets: SHEET_TABS.map((tab, idx) => ({
      properties: {
        title: tab,
        index: idx,
        gridProperties: { frozenRowCount: 1 },
      },
    })),
  };

  const created = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties: { title: string };
    sheets: Array<{ properties: { sheetId: number; title: string } }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify(body),
  });

  // Format header rows with dark navy background and gold bold text
  const formatRequests = created.sheets.map((s) => ({
    repeatCell: {
      range: {
        sheetId: s.properties.sheetId,
        startRowIndex: 0,
        endRowIndex: 1,
      },
      cell: {
        userEnteredFormat: {
          backgroundColor: { red: 0.04, green: 0.07, blue: 0.13 },
          textFormat: {
            foregroundColor: { red: 0.96, green: 0.72, blue: 0.0 },
            bold: true,
          },
        },
      },
      fields: 'userEnteredFormat(backgroundColor,textFormat)',
    },
  }));

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(created.spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ requests: formatRequests }),
    }
  );

  return {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || cleanTitle,
    url: created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}`,
    tabs: created.sheets.map((s) => ({
      sheetId: s.properties.sheetId,
      title: s.properties.title,
    })),
  };
}

async function ensureRequiredTabs(
  accessToken: string,
  spreadsheetId: string,
  existingTabs: Array<{ sheetId: number; title: string }>
): Promise<Array<{ sheetId: number; title: string }>> {
  const existingNames = new Set(existingTabs.map((t) => t.title));
  const missing = SHEET_TABS.filter((tab) => !existingNames.has(tab));
  if (missing.length === 0) return existingTabs;

  const res = await sheetsFetch<{
    replies: Array<{ addSheet?: { properties: { sheetId: number; title: string } } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: missing.map((title) => ({
          addSheet: {
            properties: {
              title,
              gridProperties: { frozenRowCount: 1 },
            },
          },
        })),
      }),
    }
  );

  const addedTabs = (res.replies || [])
    .map((r) => r.addSheet?.properties)
    .filter((p): p is { sheetId: number; title: string } => Boolean(p));

  // Style header row on newly added tabs
  if (addedTabs.length > 0) {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: addedTabs.map((t) => ({
            repeatCell: {
              range: { sheetId: t.sheetId, startRowIndex: 0, endRowIndex: 1 },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.04, green: 0.07, blue: 0.13 },
                  textFormat: {
                    foregroundColor: { red: 0.96, green: 0.72, blue: 0.0 },
                    bold: true,
                  },
                },
              },
              fields: 'userEnteredFormat(backgroundColor,textFormat)',
            },
          })),
        }),
      }
    );
  }

  return [...existingTabs, ...addedTabs];
}

export interface SyncCounts {
  customers: number;
  bookings: number;
  trips: number;
  invoices: number;
  payments: number;
  expenses: number;
  packages: number;
  auditLogs: number;
}

export async function getLocalSyncCounts(): Promise<SyncCounts> {
  const [customers, bookings, trips, invoices, payments, expenses, packages, auditLogs] =
    await Promise.all([
      db.customers.count(),
      db.bookings.count(),
      db.trips.count(),
      db.invoices.count(),
      db.payments.count(),
      db.expenses.count(),
      db.packages.count(),
      db.auditLogs.count(),
    ]);
  return { customers, bookings, trips, invoices, payments, expenses, packages, auditLogs };
}

export async function syncAllLocalDataToSheet(
  accessToken: string,
  spreadsheetId: string
): Promise<{ counts: SyncCounts; syncedAt: string; meta: SpreadsheetMeta }> {
  const initialMeta = await fetchSpreadsheetMeta(accessToken, spreadsheetId);
  const tabs = await ensureRequiredTabs(accessToken, spreadsheetId, initialMeta.tabs);
  const meta: SpreadsheetMeta = { ...initialMeta, tabs };

  const [customers, bookings, trips, invoices, payments, expenses, packages, settingsList, auditLogs] =
    await Promise.all([
      db.customers.toArray(),
      db.bookings.toArray(),
      db.trips.toArray(),
      db.invoices.toArray(),
      db.payments.toArray(),
      db.expenses.toArray(),
      db.packages.toArray(),
      db.settings.toArray(),
      db.auditLogs.orderBy('timestamp').reverse().toArray(),
    ]);

  const tabData: Record<SheetTabName, Array<Array<string | number>>> = {
    Customers: [
      ['Customer ID', 'Full Name', 'Mobile', 'Alternate Mobile', 'Email', 'Address', 'City', 'State', 'PIN Code', 'Registration Date', 'Status', 'Notes'],
      ...customers.map((c) => [
        c.id,
        c.fullName,
        c.mobile,
        c.alternateMobile || '',
        c.email || '',
        c.address,
        c.city,
        c.state,
        c.pinCode,
        formatDateDDMMYYYY(c.registrationDate),
        c.archived ? 'Archived' : 'Active',
        c.notes || '',
      ]),
    ],
    Bookings: [
      [
        'Booking ID', 'Booking Date', 'Journey Date', 'Customer', 'Mobile', 'Vehicle Reg',
        'Pickup', 'Drop', 'Trip Type', 'Starting KM', 'Ending KM', 'Total KM',
        'Starting Date & Time', 'Ending Date & Time', 'Duration (hrs)', 'Driver',
        'Billing Method', 'Basic Rent', 'Additional Total', 'Discount', 'GST',
        'Final Bill', 'Advance Cash', 'Advance UPI', 'Total Advance', 'UPI Ref',
        'Advance Refunded', 'Refund Date',
        'Status', 'Invoice ID', 'Notes',
      ],
      ...bookings.map((b) => [
        b.id,
        formatDateDDMMYYYY(b.bookingDate),
        formatDateDDMMYYYY(b.journeyDate),
        b.customerNameSnapshot,
        b.customerMobileSnapshot,
        b.vehicleRegSnapshot || '',
        b.pickupLocation,
        b.dropLocation,
        b.tripType,
        b.startingKm,
        b.endingKm,
        b.totalKm,
        formatDateTimeDisplay(b.startingTime),
        formatDateTimeDisplay(b.endingTime),
        b.tripDurationHours,
        b.driverName || '',
        b.billing.billingMethod === 'per_km' ? 'Per KM' : b.billing.packageName || 'Package',
        b.billing.basicRent,
        b.billing.additionalTotal,
        b.billing.discount,
        b.billing.gstAmount,
        b.billing.finalBill,
        b.advanceCash || 0,
        b.advanceUpi || 0,
        b.advancePaid || 0,
        b.advanceReference || '',
        b.advanceRefunded ? b.advanceRefundedAmount || 0 : 0,
        b.advanceRefundedAt ? formatDateDDMMYYYY(b.advanceRefundedAt) : '',
        b.status,
        b.invoiceId || '',
        b.notes || '',
      ]),
    ],
    Trips: [
      ['Trip ID', 'Booking ID', 'Journey Date', 'Pickup', 'Drop', 'Start KM', 'End KM', 'Total KM', 'Starting Date & Time', 'Ending Date & Time', 'Duration (hrs)', 'Driver', 'Status', 'Notes'],
      ...trips.map((t) => [
        t.id,
        t.bookingId,
        formatDateDDMMYYYY(t.journeyDate),
        t.pickupLocation,
        t.dropLocation,
        t.startingKm,
        t.endingKm,
        t.totalKm,
        formatDateTimeDisplay(t.startingTime),
        formatDateTimeDisplay(t.endingTime),
        t.tripDurationHours,
        t.driverName || '',
        t.status,
        t.notes || '',
      ]),
    ],
    Invoices: [
      ['Invoice No.', 'Booking ID', 'Invoice Date', 'Journey Date', 'Customer', 'Mobile', 'Route', 'Total KM', 'Billing Type', 'Subtotal', 'Discount', 'GST', 'Total Bill', 'Amount Received', 'Remaining Balance', 'Excess Credit', 'Invoice Status', 'Payment Status', 'Revision', 'Notes'],
      ...invoices.map((i) => [
        i.invoiceNumber,
        i.bookingId,
        formatDateDDMMYYYY(i.invoiceDate),
        formatDateDDMMYYYY(i.journeyDate),
        i.customerSnapshot.fullName,
        i.customerSnapshot.mobile,
        `${i.pickupLocation} -> ${i.dropLocation}`,
        i.billing.totalKm,
        i.billing.billingMethod === 'per_km' ? 'Per KM' : i.billing.packageName || 'Package',
        i.billing.subtotal,
        i.billing.discount,
        i.billing.gstAmount,
        i.totalBill,
        i.amountReceived,
        i.remainingBalance,
        i.excessAmount,
        i.status,
        i.paymentStatus,
        i.revision,
        i.notes || '',
      ]),
    ],
    Payments: [
      ['Receipt ID', 'Payment Date', 'Invoice No.', 'Customer', 'Entry Type', 'Method', 'Amount', 'Reference', 'Notes'],
      ...payments.map((p) => [
        p.id,
        formatDateDDMMYYYY(p.paymentDate),
        p.invoiceNumber,
        p.customerNameSnapshot,
        p.entryType,
        p.method,
        p.entryType === 'Refund' ? -p.amount : p.amount,
        p.referenceNumber || '',
        p.notes || '',
      ]),
    ],
    Expenses: [
      ['Expense ID', 'Date', 'Category', 'Description', 'Method', 'Amount', 'Receipt File', 'Notes'],
      ...expenses.map((e) => [
        e.id,
        formatDateDDMMYYYY(e.expenseDate),
        e.category,
        e.description,
        e.paymentMethod,
        e.amount,
        e.receiptName || '',
        e.notes || '',
      ]),
    ],
    Packages: [
      ['Package ID', 'Name', 'Price', 'Included KM', 'Included Hours', 'Extra KM Rate', 'Extra Hour Rate', 'Driver Allowance', 'Night Charges', 'Additional Charges', 'Active', 'Description'],
      ...packages.map((p) => [
        p.id,
        p.name,
        p.price,
        p.includedKm,
        p.includedHours,
        p.extraKmRate,
        p.extraHourRate,
        p.driverAllowance,
        p.nightCharges,
        p.additionalCharges,
        p.isActive ? 'Yes' : 'No',
        p.description || '',
      ]),
    ],
    Settings: [
      ['Setting', 'Value'],
      ...(settingsList[0]
        ? [
            ['Business Name', settingsList[0].businessName],
            ['Owner Name', settingsList[0].ownerName],
            ['Contact Number', settingsList[0].contactNumber],
            ['WhatsApp Number', settingsList[0].whatsappNumber],
            ['Business Address', settingsList[0].businessAddress],
            ['Default Per KM Rate', settingsList[0].defaultPerKmRate],
            ['Default Driver Allowance', settingsList[0].defaultDriverAllowance],
            ['GST Enabled', settingsList[0].gstEnabled ? 'Yes' : 'No'],
            ['GST Rate (%)', settingsList[0].defaultGstRate],
            ['GSTIN', settingsList[0].gstNumber || ''],
            ['Invoice Prefix', settingsList[0].invoicePrefix],
            ['Fuel Billing Method', settingsList[0].fuelBillingMethod],
            ['Last Synced At', new Date().toISOString()],
          ]
        : []),
    ],
    AuditLogs: [
      ['Log ID', 'Timestamp', 'Entity Type', 'Entity ID', 'Action', 'Summary', 'Previous Value', 'New Value'],
      ...auditLogs.map((l) => [
        l.id,
        l.timestamp,
        l.entityType,
        l.entityId,
        l.action,
        l.summary,
        l.previousValue || '',
        l.newValue || '',
      ]),
    ],
  };

  // Clear existing data in all target tabs first so deleted/archived edits stay clean
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: SHEET_TABS.map((t) => `'${t}'!A:ZZ`),
      }),
    }
  );

  // Batch write all 9 tabs
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: SHEET_TABS.map((tab) => ({
          range: `'${tab}'!A1`,
          values: tabData[tab],
        })),
      }),
    }
  );

  return {
    counts: {
      customers: customers.length,
      bookings: bookings.length,
      trips: trips.length,
      invoices: invoices.length,
      payments: payments.length,
      expenses: expenses.length,
      packages: packages.length,
      auditLogs: auditLogs.length,
    },
    syncedAt: new Date().toISOString(),
    meta,
  };
}
