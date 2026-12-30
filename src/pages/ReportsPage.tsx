import React, { useMemo, useState } from 'react';
import { useLiveQuery } from '../db/useLiveQuery';
import { Download, Printer } from 'lucide-react';
import { db } from '../db/database';
import type { AppSettings } from '../types/models';
import { addMoney, formatDateDDMMYYYY, formatINR, formatNumber, subMoney, todayISO } from '../lib/money';
import { downloadCsv } from '../lib/export';
import { generateReportPdf } from '../lib/pdf';
import { cardClass, inputClass, PageHeader, primaryBtnClass, secondaryBtnClass } from '../components/UI';

type ReportType =
  | 'daily'
  | 'monthly'
  | 'yearly'
  | 'customer'
  | 'trip'
  | 'invoice'
  | 'payment'
  | 'pending'
  | 'expense'
  | 'pnl';

const REPORT_LIST: Array<{ id: ReportType; label: string }> = [
  { id: 'pnl', label: 'Profit & Loss' },
  { id: 'daily', label: 'Daily Revenue' },
  { id: 'monthly', label: 'Monthly Revenue' },
  { id: 'yearly', label: 'Yearly Revenue' },
  { id: 'customer', label: 'Customer-wise' },
  { id: 'trip', label: 'Trip-wise' },
  { id: 'invoice', label: 'Invoice Report' },
  { id: 'payment', label: 'Payment Report' },
  { id: 'pending', label: 'Pending Payments' },
  { id: 'expense', label: 'Expense Report' },
];

export const ReportsPage: React.FC<{
  settings: AppSettings;
  toast: (type: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}> = ({ settings, toast }) => {
  const customers = useLiveQuery(() => db.customers.toArray(), []) ?? [];
  const bookings = useLiveQuery(() => db.bookings.toArray(), []) ?? [];
  const invoices = useLiveQuery(() => db.invoices.toArray(), []) ?? [];
  const payments = useLiveQuery(() => db.payments.toArray(), []) ?? [];
  const expenses = useLiveQuery(() => db.expenses.toArray(), []) ?? [];

  const [reportType, setReportType] = useState<ReportType>('pnl');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const inRange = (dateStr: string) => {
    if (!dateStr) return true;
    if (fromDate && dateStr < fromDate) return false;
    if (toDate && dateStr > toDate) return false;
    return true;
  };

  const activeInvoices = useMemo(
    () => invoices.filter((i) => i.status !== 'Cancelled' && inRange(i.invoiceDate)),
    [invoices, fromDate, toDate]
  );
  const activePayments = useMemo(() => payments.filter((p) => inRange(p.paymentDate)), [payments, fromDate, toDate]);
  const activeExpenses = useMemo(() => expenses.filter((e) => inRange(e.expenseDate)), [expenses, fromDate, toDate]);
  const activeBookings = useMemo(() => bookings.filter((b) => inRange(b.journeyDate)), [bookings, fromDate, toDate]);

  const metrics = useMemo(() => {
    const billedRevenue = activeInvoices.reduce((s, i) => addMoney(s, i.totalBill), 0);
    const collectedRevenue = activePayments.reduce(
      (s, p) => (p.entryType === 'Refund' ? subMoney(s, p.amount) : addMoney(s, p.amount)),
      0
    );
    const outstandingBalance = activeInvoices.reduce((s, i) => addMoney(s, i.remainingBalance), 0);
    const totalExpenses = activeExpenses.reduce((s, e) => addMoney(s, e.amount), 0);
    const netCashFlow = subMoney(collectedRevenue, totalExpenses);
    const netProfit = subMoney(billedRevenue, totalExpenses);
    return { billedRevenue, collectedRevenue, outstandingBalance, totalExpenses, netCashFlow, netProfit };
  }, [activeInvoices, activePayments, activeExpenses]);

  const tableData = useMemo((): {
    title: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  } => {
    const groupByPeriod = (sliceLen: number, label: string) => {
      const map = new Map<string, { billed: number; collected: number; expenses: number; trips: number }>();
      const touch = (k: string) => {
        if (!map.has(k)) map.set(k, { billed: 0, collected: 0, expenses: 0, trips: 0 });
        return map.get(k)!;
      };
      activeInvoices.forEach((i) => {
        const g = touch(i.invoiceDate.slice(0, sliceLen));
        g.billed = addMoney(g.billed, i.totalBill);
      });
      activePayments.forEach((p) => {
        const g = touch(p.paymentDate.slice(0, sliceLen));
        g.collected = p.entryType === 'Refund' ? subMoney(g.collected, p.amount) : addMoney(g.collected, p.amount);
      });
      activeExpenses.forEach((e) => {
        const g = touch(e.expenseDate.slice(0, sliceLen));
        g.expenses = addMoney(g.expenses, e.amount);
      });
      activeBookings.forEach((b) => {
        if (b.status !== 'Cancelled') touch(b.journeyDate.slice(0, sliceLen)).trips += 1;
      });
      const keys = Array.from(map.keys()).sort().reverse();
      return {
        title: `${label} Revenue Report`,
        headers: ['Period', 'Trips', 'Billed (₹)', 'Collected (₹)', 'Expenses (₹)', 'Cash Flow (₹)', 'Accrual Profit (₹)'],
        rows: keys.map((k) => {
          const g = map.get(k)!;
          return [
            sliceLen === 10 ? formatDateDDMMYYYY(k) : k,
            g.trips,
            formatINR(g.billed),
            formatINR(g.collected),
            formatINR(g.expenses),
            formatINR(subMoney(g.collected, g.expenses)),
            formatINR(subMoney(g.billed, g.expenses)),
          ];
        }),
      };
    };

    switch (reportType) {
      case 'daily':
        return groupByPeriod(10, 'Daily');
      case 'monthly':
        return groupByPeriod(7, 'Monthly');
      case 'yearly':
        return groupByPeriod(4, 'Yearly');
      case 'customer': {
        return {
          title: 'Customer-wise Report',
          headers: ['Customer', 'Mobile', 'Trips', 'Billed', 'Collected', 'Pending'],
          rows: customers.map((c) => {
            const cTrips = activeBookings.filter((b) => b.customerId === c.id && b.status !== 'Cancelled').length;
            const cInvs = activeInvoices.filter((i) => i.customerId === c.id);
            const billed = cInvs.reduce((s, i) => addMoney(s, i.totalBill), 0);
            const paid = cInvs.reduce((s, i) => addMoney(s, i.amountReceived), 0);
            const pending = cInvs.reduce((s, i) => addMoney(s, i.remainingBalance), 0);
            return [c.fullName, c.mobile, cTrips, formatINR(billed), formatINR(paid), formatINR(pending)];
          }),
        };
      }
      case 'trip':
        return {
          title: 'Trip-wise Report',
          headers: ['Booking ID', 'Date', 'Customer', 'Route', 'KM', 'Status', 'Bill'],
          rows: activeBookings.map((b) => [
            b.id,
            formatDateDDMMYYYY(b.journeyDate),
            b.customerNameSnapshot,
            `${b.pickupLocation} → ${b.dropLocation}`,
            formatNumber(b.totalKm, 2),
            b.status,
            formatINR(b.billing.finalBill),
          ]),
        };
      case 'invoice':
        return {
          title: 'Invoice Report',
          headers: ['Invoice No.', 'Date', 'Customer', 'Total Bill', 'Received', 'Balance', 'Status'],
          rows: activeInvoices.map((i) => [
            i.invoiceNumber,
            formatDateDDMMYYYY(i.invoiceDate),
            i.customerSnapshot.fullName,
            formatINR(i.totalBill),
            formatINR(i.amountReceived),
            formatINR(i.remainingBalance),
            i.paymentStatus,
          ]),
        };
      case 'payment':
        return {
          title: 'Payment Report',
          headers: ['Receipt ID', 'Date', 'Invoice', 'Customer', 'Type', 'Method', 'Amount'],
          rows: activePayments.map((p) => [
            p.id,
            formatDateDDMMYYYY(p.paymentDate),
            p.invoiceNumber,
            p.customerNameSnapshot,
            p.entryType,
            p.method,
            `${p.entryType === 'Refund' ? '-' : ''}${formatINR(p.amount)}`,
          ]),
        };
      case 'pending': {
        const pend = activeInvoices.filter((i) => i.remainingBalance > 0);
        return {
          title: 'Pending Payment Report',
          headers: ['Invoice No.', 'Date', 'Customer', 'Mobile', 'Total Bill', 'Paid', 'Pending'],
          rows: pend.map((i) => [
            i.invoiceNumber,
            formatDateDDMMYYYY(i.invoiceDate),
            i.customerSnapshot.fullName,
            i.customerSnapshot.mobile,
            formatINR(i.totalBill),
            formatINR(i.amountReceived),
            formatINR(i.remainingBalance),
          ]),
        };
      }
      case 'expense':
        return {
          title: 'Expense Report',
          headers: ['Expense ID', 'Date', 'Category', 'Description', 'Method', 'Amount'],
          rows: activeExpenses.map((e) => [
            e.id,
            formatDateDDMMYYYY(e.expenseDate),
            e.category,
            e.description,
            e.paymentMethod,
            formatINR(e.amount),
          ]),
        };
      case 'pnl':
      default: {
        const catMap = new Map<string, number>();
        for (const e of activeExpenses) {
          catMap.set(e.category, addMoney(catMap.get(e.category) || 0, e.amount));
        }
        const rows: Array<Array<string | number>> = [
          ['Revenue (Accrual)', 'Total Billed Invoices (Excl. Cancelled)', formatINR(metrics.billedRevenue)],
          ['Revenue (Cash Basis)', 'Total Collected Payments (Net of Refunds)', formatINR(metrics.collectedRevenue)],
          ['Receivables', 'Outstanding Unpaid Balance', formatINR(metrics.outstandingBalance)],
          ...Array.from(catMap.entries()).map(([cat, amt]) => ['Expense', cat, formatINR(amt)]),
          ['Summary', 'Total Business Expenses', formatINR(metrics.totalExpenses)],
          ['Summary', 'Net Cash Flow (Collected − Expenses)', formatINR(metrics.netCashFlow)],
          ['Summary', 'Net Profit (Billed − Expenses)', formatINR(metrics.netProfit)],
        ];
        return {
          title: 'Profit & Loss Statement',
          headers: ['Section', 'Particulars', 'Amount'],
          rows,
        };
      }
    }
  }, [reportType, activeInvoices, activePayments, activeExpenses, activeBookings, customers, metrics]);

  const dateLabel = fromDate || toDate ? `${fromDate || 'Start'} to ${toDate || 'Today'}` : 'All Time';

  const handleExportPdf = () => {
    const doc = generateReportPdf(
      tableData.title,
      `Period: ${dateLabel}`,
      tableData.headers,
      tableData.rows,
      settings.businessName,
      [
        ['Billed Revenue', formatINR(metrics.billedRevenue)],
        ['Collected Revenue', formatINR(metrics.collectedRevenue)],
        ['Expenses', formatINR(metrics.totalExpenses)],
        ['Net Profit', formatINR(metrics.netProfit)],
      ]
    );
    doc.save(`ertiga-report-${reportType}-${todayISO()}.pdf`);
    toast('success', `Downloaded ${tableData.title} PDF.`);
  };

  const handleExportCsv = () => {
    downloadCsv(`ertiga-report-${reportType}-${todayISO()}.csv`, tableData.headers, tableData.rows);
    toast('success', `Exported ${tableData.title} CSV.`);
  };

  return (
    <div className="animate-fade-in">
      <div className="no-print">
        <PageHeader
          title="Reports & Analytics"
          description="Generate financial statements distinguishing billed invoices from collected cash."
          actions={
            <>
              <button type="button" onClick={handleExportCsv} className={secondaryBtnClass}>
                <Download className="h-4 w-4" />
                <span>CSV</span>
              </button>
              <button type="button" onClick={() => window.print()} className={secondaryBtnClass}>
                <Printer className="h-4 w-4" />
                <span>Print</span>
              </button>
              <button type="button" onClick={handleExportPdf} className={primaryBtnClass}>
                <Download className="h-4 w-4" />
                <span>Export PDF</span>
              </button>
            </>
          }
        />

        {/* Key Accounting Figures */}
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
          <div className={`${cardClass} p-4`}>
            <div className="text-xs text-slate-500 dark:text-slate-400">Total Billed Revenue</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
              {formatINR(metrics.billedRevenue)}
            </div>
          </div>
          <div className={`${cardClass} p-4`}>
            <div className="text-xs text-slate-500 dark:text-slate-400">Total Collected Revenue</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatINR(metrics.collectedRevenue)}
            </div>
          </div>
          <div className={`${cardClass} p-4`}>
            <div className="text-xs text-slate-500 dark:text-slate-400">Outstanding Balance</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-red-700 dark:text-red-400">
              {formatINR(metrics.outstandingBalance)}
            </div>
          </div>
          <div className={`${cardClass} p-4`}>
            <div className="text-xs text-slate-500 dark:text-slate-400">Total Business Expenses</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-700 dark:text-[#F5B700]">
              {formatINR(metrics.totalExpenses)}
            </div>
          </div>
          <div className={`${cardClass} p-4`}>
            <div className="text-xs text-slate-500 dark:text-slate-400">Net Cash Flow (Collected − Exp.)</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
              {formatINR(metrics.netCashFlow)}
            </div>
          </div>
          <div className={`${cardClass} p-4`}>
            <div className="text-xs text-slate-500 dark:text-slate-400">Net Profit (Billed − Exp.)</div>
            <div
              className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                metrics.netProfit >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {formatINR(metrics.netProfit)}
            </div>
          </div>
        </div>

        {/* Accounting Method Note */}
        <p className="mb-6 text-xs text-slate-600 dark:text-slate-400 leading-relaxed border-b border-slate-200 dark:border-white/8 pb-4">
          <strong className="text-slate-800 dark:text-slate-200">Accounting method note:</strong> Billed Revenue counts
          all non-cancelled invoices on accrual basis (including unpaid receivables). Collected Revenue counts net actual
          payments received minus refunds. <strong>Net Profit</strong> = Billed Revenue − Expenses (accrual view),
          while <strong>Net Cash Flow</strong> = Collected Revenue − Expenses (actual money in hand).
        </p>

        {/* Report Selector & Date Range */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-5">
          <div className="flex flex-wrap gap-1.5">
            {REPORT_LIST.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setReportType(r.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  reportType === r.id
                    ? 'border-[#F5B700] bg-[#F5B700] text-[#070B14] font-semibold'
                    : 'border-slate-300 dark:border-white/12 bg-white dark:bg-[#101829] text-slate-700 dark:text-slate-300 hover:border-[#F5B700]/60'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={`${inputClass} w-36 py-1.5 text-xs`} aria-label="From date" />
            <span className="text-xs text-slate-500">to</span>
            <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={`${inputClass} w-36 py-1.5 text-xs`} aria-label="To date" />
            {(fromDate || toDate) && (
              <button
                type="button"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                }}
                className="text-xs text-amber-700 dark:text-[#F5B700] hover:underline cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Printable Report Sheet */}
      <div className={`${cardClass} overflow-hidden print-sheet`}>
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/8 px-5 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">{tableData.title}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {settings.businessName} · Period: {dateLabel} · {tableData.rows.length} row(s)
            </p>
          </div>
        </div>
        {tableData.rows.length === 0 ? (
          <div className="px-5 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            No records match this report and date range yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-white/8 text-xs font-medium text-slate-500 dark:text-slate-400">
                  {tableData.headers.map((h) => (
                    <th key={h} className="px-4 py-3 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-white/6">
                {tableData.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                    {row.map((cell, ci) => (
                      <td
                        key={ci}
                        className="px-4 py-3 whitespace-nowrap text-slate-800 dark:text-slate-200 font-mono text-xs tabular-nums first:font-sans first:font-medium first:text-sm"
                      >
                        {String(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
