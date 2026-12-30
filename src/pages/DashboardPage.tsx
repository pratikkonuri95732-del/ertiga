import React, { useMemo } from 'react';
import { useLiveQuery } from '../db/useLiveQuery';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { Bar, Line } from 'react-chartjs-2';
import {
  ArrowRight,
  CalendarClock,
  FileText,
  IndianRupee,
  Plus,
  Receipt,
  UserPlus,
} from 'lucide-react';
import { db } from '../db/database';
import type { AppSettings, NavSection } from '../types/models';
import {
  addMoney,
  currentMonthKey,
  formatDateDDMMYYYY,
  formatINR,
  subMoney,
  todayISO,
} from '../lib/money';
import { cardClass, PageHeader, primaryBtnClass, secondaryBtnClass, statusTextColor } from '../components/UI';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Tooltip,
  Legend,
  Filler
);

interface Props {
  settings: AppSettings;
  navigate: (section: NavSection) => void;
  onOpenPaymentForInvoice: (invoiceId: string) => void;
}

export const DashboardPage: React.FC<Props> = ({ settings, navigate, onOpenPaymentForInvoice }) => {
  const customers = useLiveQuery(() => db.customers.toArray(), []) ?? [];
  const bookings = useLiveQuery(() => db.bookings.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const invoices = useLiveQuery(() => db.invoices.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const payments = useLiveQuery(() => db.payments.toArray(), []) ?? [];
  const expenses = useLiveQuery(() => db.expenses.toArray(), []) ?? [];

  const today = todayISO();
  const thisMonth = currentMonthKey();

  const { cancelledBookingIds, activeInvoices, activePayments } = useMemo(() => {
    const cBookings = new Set(bookings.filter((b) => b.status === 'Cancelled').map((b) => b.id));
    const cInvoices = new Set(
      invoices
        .filter((i) => i.status === 'Cancelled' || cBookings.has(i.bookingId))
        .map((i) => i.id)
    );
    const aInvoices = invoices.filter((i) => !cInvoices.has(i.id));
    const aPayments = payments.filter((p) =>
      p.invoiceId ? !cInvoices.has(p.invoiceId) : !cBookings.has(p.invoiceNumber)
    );
    return {
      cancelledBookingIds: cBookings,
      activeInvoices: aInvoices,
      activePayments: aPayments,
    };
  }, [bookings, invoices, payments]);

  const stats = useMemo(() => {
    const activeCustomers = customers.filter((c) => !c.archived).length;
    const validBookings = bookings.filter((b) => b.status !== 'Cancelled');
    const todaysTrips = validBookings.filter((b) => b.journeyDate === today).length;
    const monthlyTrips = validBookings.filter((b) => b.journeyDate.startsWith(thisMonth)).length;
    const totalRevenue = activeInvoices.reduce((s, i) => addMoney(s, i.totalBill), 0);
    const receivedPayments = activePayments.reduce(
      (s, p) => (p.entryType === 'Refund' ? subMoney(s, p.amount) : addMoney(s, p.amount)),
      0
    );
    const pendingPayments = activeInvoices.reduce((s, i) => addMoney(s, i.remainingBalance), 0);
    const totalExpenses = expenses.reduce((s, e) => addMoney(s, e.amount), 0);
    const netProfit = subMoney(totalRevenue, totalExpenses);

    return {
      totalCustomers: activeCustomers,
      totalTrips: validBookings.length,
      todaysTrips,
      monthlyTrips,
      totalRevenue,
      receivedPayments,
      pendingPayments,
      totalExpenses,
      netProfit,
    };
  }, [customers, bookings, activeInvoices, activePayments, expenses, today, thisMonth]);

  // Last 6 months series from real non-cancelled data only
  const chartSeries = useMemo(() => {
    const months: string[] = [];
    const labels: string[] = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      months.push(key);
      labels.push(d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }));
    }

    const income = months.map((m) =>
      activePayments
        .filter((p) => p.paymentDate.startsWith(m))
        .reduce((s, p) => (p.entryType === 'Refund' ? subMoney(s, p.amount) : addMoney(s, p.amount)), 0)
    );
    const expense = months.map((m) =>
      expenses.filter((e) => e.expenseDate.startsWith(m)).reduce((s, e) => addMoney(s, e.amount), 0)
    );
    return { labels, income, expense };
  }, [activePayments, expenses]);

  const isDark = settings.theme === 'dark';
  const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.07)';
  const tickColor = isDark ? '#94a3b8' : '#475569';

  const baseOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        labels: { color: tickColor, boxWidth: 12, font: { family: 'DM Sans, sans-serif', size: 11 } },
      },
      tooltip: {
        backgroundColor: '#070B14',
        titleColor: '#F5B700',
        bodyColor: '#F8FAFC',
        borderColor: 'rgba(245,183,0,0.35)',
        borderWidth: 1,
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: tickColor, font: { size: 11 } } },
      y: {
        grid: { color: gridColor },
        ticks: { color: tickColor, font: { size: 11 } },
        beginAtZero: true,
      },
    },
  };

  const recentBookings = bookings.slice(0, 5);
  const recentCustomers = [...customers].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
  const recentInvoices = activeInvoices.slice(0, 5);
  const pendingList = activeInvoices.filter((i) => i.remainingBalance > 0).slice(0, 5);
  const upcomingTrips = bookings
    .filter((b) => !cancelledBookingIds.has(b.id) && (b.status === 'Upcoming' || b.status === 'Ongoing'))
    .sort((a, b) => a.journeyDate.localeCompare(b.journeyDate))
    .slice(0, 5);

  const hasFinancialActivity = activePayments.length > 0 || expenses.length > 0;

  return (
    <div className="animate-fade-in space-y-6">
      <PageHeader
        title="Dashboard"
        description="Real-time business overview calculated directly from your local database."
        actions={
          <button type="button" onClick={() => navigate('new-booking')} className={primaryBtnClass}>
            <Plus className="h-4 w-4" />
            <span>Create Booking</span>
          </button>
        }
      />

      {/* Quick Actions */}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => navigate('customers')} className={secondaryBtnClass}>
          <UserPlus className="h-4 w-4 text-amber-700 dark:text-[#F5B700]" />
          <span>Add Customer</span>
        </button>
        <button type="button" onClick={() => navigate('new-booking')} className={secondaryBtnClass}>
          <Plus className="h-4 w-4 text-amber-700 dark:text-[#F5B700]" />
          <span>Create Booking</span>
        </button>
        <button type="button" onClick={() => navigate('invoices')} className={secondaryBtnClass}>
          <FileText className="h-4 w-4 text-amber-700 dark:text-[#F5B700]" />
          <span>Generate Invoice</span>
        </button>
        <button type="button" onClick={() => navigate('payments')} className={secondaryBtnClass}>
          <IndianRupee className="h-4 w-4 text-amber-700 dark:text-[#F5B700]" />
          <span>Record Payment</span>
        </button>
        <button type="button" onClick={() => navigate('expenses')} className={secondaryBtnClass}>
          <Receipt className="h-4 w-4 text-amber-700 dark:text-[#F5B700]" />
          <span>Add Expense</span>
        </button>
      </div>

      {/* Primary KPI Grid (9 exact metrics from prompt) */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Revenue</div>
          <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-amber-700 dark:text-[#F5B700]">
            {formatINR(stats.totalRevenue)}
          </div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500 dark:text-slate-400">Received Payments</div>
          <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatINR(stats.receivedPayments)}
          </div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500 dark:text-slate-400">Pending Payments</div>
          <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-red-700 dark:text-red-400">
            {formatINR(stats.pendingPayments)}
          </div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Expenses</div>
          <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
            {formatINR(stats.totalExpenses)}
          </div>
        </div>
        <div className={`${cardClass} p-4 col-span-2 md:col-span-1`}>
          <div className="text-xs text-slate-500 dark:text-slate-400">Net Profit</div>
          <div
            className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${
              stats.netProfit >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-red-700 dark:text-red-400'
            }`}
          >
            {formatINR(stats.netProfit)}
          </div>
        </div>
      </div>

      {/* Operational Counters */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className={`${cardClass} p-4 flex items-baseline justify-between gap-2`}>
          <span className="text-xs text-slate-500 dark:text-slate-400">Total Customers</span>
          <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {stats.totalCustomers}
          </span>
        </div>
        <div className={`${cardClass} p-4 flex items-baseline justify-between gap-2`}>
          <span className="text-xs text-slate-500 dark:text-slate-400">Total Trips</span>
          <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {stats.totalTrips}
          </span>
        </div>
        <div className={`${cardClass} p-4 flex items-baseline justify-between gap-2`}>
          <span className="text-xs text-slate-500 dark:text-slate-400">Today&apos;s Trips</span>
          <span className="font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-[#F5B700]">
            {stats.todaysTrips}
          </span>
        </div>
        <div className={`${cardClass} p-4 flex items-baseline justify-between gap-2`}>
          <span className="text-xs text-slate-500 dark:text-slate-400">Monthly Trips</span>
          <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {stats.monthlyTrips}
          </span>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className={`${cardClass} p-5`}>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">Monthly Income</h2>
          <div className="h-52">
            {hasFinancialActivity ? (
              <Line
                data={{
                  labels: chartSeries.labels,
                  datasets: [
                    {
                      label: 'Collected (₹)',
                      data: chartSeries.income,
                      borderColor: '#F5B700',
                      backgroundColor: 'rgba(245, 183, 0, 0.14)',
                      fill: true,
                      tension: 0.3,
                      pointRadius: 3,
                    },
                  ],
                }}
                options={baseOptions}
              />
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 text-center px-4">
                Record payments to populate your monthly income trend.
              </div>
            )}
          </div>
        </div>

        <div className={`${cardClass} p-5`}>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">Monthly Expenses</h2>
          <div className="h-52">
            {hasFinancialActivity ? (
              <Bar
                data={{
                  labels: chartSeries.labels,
                  datasets: [
                    {
                      label: 'Expenses (₹)',
                      data: chartSeries.expense,
                      backgroundColor: 'rgba(239, 68, 68, 0.72)',
                      borderRadius: 6,
                    },
                  ],
                }}
                options={baseOptions}
              />
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 text-center px-4">
                Add expenses to track monthly fuel and maintenance spend.
              </div>
            )}
          </div>
        </div>

        <div className={`${cardClass} p-5`}>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">Income vs Expenses</h2>
          <div className="h-52">
            {hasFinancialActivity ? (
              <Bar
                data={{
                  labels: chartSeries.labels,
                  datasets: [
                    {
                      label: 'Income (₹)',
                      data: chartSeries.income,
                      backgroundColor: '#F5B700',
                      borderRadius: 4,
                    },
                    {
                      label: 'Expenses (₹)',
                      data: chartSeries.expense,
                      backgroundColor: isDark ? '#475569' : '#94a3b8',
                      borderRadius: 4,
                    },
                  ],
                }}
                options={baseOptions}
              />
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 text-center px-4">
                Real comparisons appear automatically after saving records.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Lists Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Upcoming Trips */}
        <div className={`${cardClass} p-5`}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-amber-700 dark:text-[#F5B700]" />
              <span>Upcoming &amp; Ongoing Trips</span>
            </h2>
            <button
              type="button"
              onClick={() => navigate('trips')}
              className="text-xs font-medium text-amber-700 dark:text-[#F5B700] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              View all <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          {upcomingTrips.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">No upcoming trips scheduled.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-white/6 text-sm">
              {upcomingTrips.map((b) => (
                <div key={b.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {b.pickupLocation} → {b.dropLocation}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {b.customerNameSnapshot} · {formatDateDDMMYYYY(b.journeyDate)} ·{' '}
                      <span className={statusTextColor(b.status)}>{b.status}</span>
                    </div>
                  </div>
                  <div className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                    {formatINR(b.billing.finalBill)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Pending Payments */}
        <div className={`${cardClass} p-5`}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Pending Payments</h2>
            <button
              type="button"
              onClick={() => navigate('payments')}
              className="text-xs font-medium text-amber-700 dark:text-[#F5B700] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              Payments <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          {pendingList.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">No pending balances right now.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-white/6 text-sm">
              {pendingList.map((inv) => (
                <div key={inv.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {inv.customerSnapshot.fullName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      {inv.invoiceNumber} · {inv.paymentStatus}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-xs font-semibold tabular-nums text-red-700 dark:text-red-400">
                      {formatINR(inv.remainingBalance)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenPaymentForInvoice(inv.id)}
                      className="rounded-md border border-[#F5B700]/40 bg-[#F5B700]/10 px-2 py-1 text-[11px] font-semibold text-amber-700 dark:text-[#F5B700] hover:bg-[#F5B700]/20 cursor-pointer"
                    >
                      Collect
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Bookings */}
        <div className={`${cardClass} p-5`}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Recent Bookings</h2>
            <button
              type="button"
              onClick={() => navigate('trips')}
              className="text-xs font-medium text-amber-700 dark:text-[#F5B700] hover:underline cursor-pointer"
            >
              All trips
            </button>
          </div>
          {recentBookings.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">No bookings yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-white/6 text-sm">
              {recentBookings.map((b) => (
                <div key={b.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{b.customerNameSnapshot}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{b.id}</span> · {formatDateDDMMYYYY(b.bookingDate)}
                    </div>
                  </div>
                  <span className={`text-xs font-medium shrink-0 ${statusTextColor(b.status)}`}>{b.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Customers & Invoices split */}
        <div className={`${cardClass} p-5`}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Recent Customers &amp; Invoices</h2>
            <button
              type="button"
              onClick={() => navigate('invoices')}
              className="text-xs font-medium text-amber-700 dark:text-[#F5B700] hover:underline cursor-pointer"
            >
              Invoices
            </button>
          </div>
          {recentCustomers.length === 0 && recentInvoices.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">No customers or invoices yet.</p>
          ) : (
            <div className="space-y-4">
              {recentInvoices.slice(0, 3).map((inv) => (
                <div key={inv.id} className="flex items-center justify-between gap-3 text-sm border-b border-slate-200 dark:border-white/6 pb-2">
                  <div>
                    <div className="font-mono text-xs font-semibold text-slate-900 dark:text-white">{inv.invoiceNumber}</div>
                    <div className="text-xs text-slate-500">{inv.customerSnapshot.fullName}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100">{formatINR(inv.totalBill)}</div>
                    <div className={`text-[11px] font-medium ${statusTextColor(inv.paymentStatus)}`}>{inv.paymentStatus}</div>
                  </div>
                </div>
              ))}
              {recentCustomers.slice(0, 3).map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-medium text-slate-800 dark:text-slate-200">{c.fullName}</span>
                  <span className="font-mono text-slate-500">{c.mobile}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
