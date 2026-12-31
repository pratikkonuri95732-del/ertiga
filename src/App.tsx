import React, { useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from './db/useLiveQuery';
import {
  BarChart3,
  Cloud,
  Database,
  FileSpreadsheet,
  FileText,
  IndianRupee,
  LayoutDashboard,
  Lock,
  Menu,
  Moon,
  Package,
  PlusCircle,
  Receipt,
  Route,
  Settings,
  Sun,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { createDefaultSettings, db, initializeDatabase } from './db/database';
import { subscribeStore } from './db/localStore';
import { initGoogleAuth, isOwnerGoogleAccount, RETURN_TO_SHEETS_KEY } from './lib/googleAuth';
import { testFirestoreConnection } from './lib/firestoreClient';
import { getFirebaseAutoSync, pushAllLocalToFirestore } from './lib/firestoreSync';
import type { NavSection } from './types/models';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { BrandLogo } from './components/BrandLogo';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PinLockScreen } from './components/PinLockScreen';
import { ToastContainer, type ToastItem } from './components/UI';

import { DashboardPage } from './pages/DashboardPage';
import { CustomersPage } from './pages/CustomersPage';
import { NewBookingPage } from './pages/NewBookingPage';
import { TripsPage } from './pages/TripsPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { ReportsPage } from './pages/ReportsPage';
import { PackagesPage } from './pages/PackagesPage';
import { SettingsPage } from './pages/SettingsPage';
import { FirebaseCloudPage } from './pages/FirebaseCloudPage';
import { GoogleSheetsPage } from './pages/GoogleSheetsPage';
import { BackupPage } from './pages/BackupPage';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'new-booking', label: 'New Booking', icon: PlusCircle },
  { id: 'trips', label: 'Trips', icon: Route },
  { id: 'invoices', label: 'Billing & Invoices', icon: FileText },
  { id: 'payments', label: 'Payments', icon: IndianRupee },
  { id: 'expenses', label: 'Expenses', icon: Receipt },
  { id: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
  { id: 'packages', label: 'Rental Packages', icon: Package },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'firebase-cloud', label: 'Firebase Cloud', icon: Cloud },
  { id: 'google-sheets', label: 'Google Sheets', icon: FileSpreadsheet },
  { id: 'backup', label: 'Backup & Restore', icon: Database },
];

export default function App() {
  const [ready, setReady] = useState(false);
  const [section, setSection] = useState<NavSection>(() => {
    try {
      const target = sessionStorage.getItem(RETURN_TO_SHEETS_KEY);
      if (target === '1' || target === 'google-sheets') {
        sessionStorage.removeItem(RETURN_TO_SHEETS_KEY);
        return 'google-sheets';
      }
      if (target === 'firebase-cloud') {
        sessionStorage.removeItem(RETURN_TO_SHEETS_KEY);
        return 'firebase-cloud';
      }
    } catch {
      // Ignore storage access errors
    }
    return 'dashboard';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [editingBookingId, setEditingBookingId] = useState<string | null>(null);
  const [preselectedInvoiceId, setPreselectedInvoiceId] = useState<string | null>(null);
  const [preselectedPaymentMode, setPreselectedPaymentMode] = useState<'payment' | 'refund'>('payment');
  const [locked, setLocked] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const isOnline = useOnlineStatus();
  const settings = useLiveQuery(() => db.settings.get('app-settings'), []) ?? createDefaultSettings();

  useEffect(() => {
    initializeDatabase()
      .then(async () => {
        const s = await db.settings.get('app-settings');
        if (s?.pinEnabled && s.pinHash) {
          setLocked(true);
        }
        setReady(true);
      })
      .catch(() => {
        setReady(true);
      });
    void testFirestoreConnection();
  }, []);

  // Optional debounced auto-sync to Firebase Firestore when enabled by owner
  useEffect(() => {
    let ownerUid: string | null = null;
    let ownerEmail: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let syncing = false;

    const unsubscribeAuth = initGoogleAuth((user) => {
      if (user && isOwnerGoogleAccount(user.email)) {
        ownerUid = user.uid;
        ownerEmail = user.email;
      } else {
        ownerUid = null;
        ownerEmail = null;
      }
    });

    const unsubscribeStore = subscribeStore(() => {
      if (!ownerUid || !ownerEmail || !getFirebaseAutoSync() || syncing || !navigator.onLine) {
        return;
      }
      if (timer) clearTimeout(timer);
      const uid = ownerUid;
      const email = ownerEmail;
      timer = setTimeout(async () => {
        if (!getFirebaseAutoSync() || syncing || !navigator.onLine) return;
        syncing = true;
        try {
          await pushAllLocalToFirestore(uid, email);
        } catch {
          // Errors surface clearly on the Firebase Cloud page
        } finally {
          syncing = false;
        }
      }, 3000);
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsubscribeAuth();
      unsubscribeStore();
    };
  }, []);

  // Sync Tailwind v4 `.dark` class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'light') {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }
  }, [settings.theme]);

  const toast = useCallback((type: ToastItem['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const navigate = useCallback((target: NavSection) => {
    setSection(target);
    setMobileMenuOpen(false);
    if (target !== 'new-booking') {
      setEditingBookingId(null);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleEditBooking = useCallback((bookingId: string) => {
    setEditingBookingId(bookingId);
    setSection('new-booking');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleOpenPaymentForInvoice = useCallback((invoiceId: string) => {
    setPreselectedInvoiceId(invoiceId);
    setPreselectedPaymentMode('payment');
    setSection('payments');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleOpenRefundForInvoice = useCallback((invoiceId: string) => {
    setPreselectedInvoiceId(invoiceId);
    setPreselectedPaymentMode('refund');
    setSection('payments');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleThemeChange = useCallback(async (theme: 'dark' | 'light') => {
    const current = (await db.settings.get('app-settings')) ?? createDefaultSettings();
    await db.settings.put({ ...current, theme, updatedAt: new Date().toISOString() });
  }, []);

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#070B14] text-slate-300">
        <div className="flex flex-col items-center gap-4">
          <BrandLogo />
          <p className="text-xs text-slate-400">Loading local database...</p>
        </div>
      </div>
    );
  }

  const currentNav = NAV_ITEMS.find((i) => i.id === section);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0B1120] dark:text-slate-100 flex">
      {locked && settings.pinEnabled && (
        <PinLockScreen settings={settings} onUnlock={() => setLocked(false)} />
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-200 dark:border-white/8 bg-white dark:bg-[#070B14] sticky top-0 h-screen no-print">
        <div className="px-5 py-5 border-b border-slate-200 dark:border-white/8">
          <BrandLogo logoDataUrl={settings.logoDataUrl} businessName={settings.businessName} />
          <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
            Drive Smart. Rent Easy. Earn More.
          </p>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#F5B700] text-[#070B14] font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/6 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-white/8 space-y-2">
          <PWAInstallButton />
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
            <span>{isOnline ? 'Local DB Ready' : 'Offline Mode'}</span>
            {settings.pinEnabled && (
              <button
                type="button"
                onClick={() => setLocked(true)}
                className="inline-flex items-center gap-1 text-amber-700 dark:text-[#F5B700] hover:underline cursor-pointer"
              >
                <Lock className="h-3 w-3" /> Lock
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Full Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden no-print">
          <div
            className="absolute inset-0 bg-black/65 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-white dark:bg-[#070B14] border-r border-slate-200 dark:border-white/10 flex flex-col shadow-2xl">
            <div className="flex items-center justify-between px-4 py-4 border-b border-slate-200 dark:border-white/8">
              <BrandLogo logoDataUrl={settings.logoDataUrl} businessName={settings.businessName} />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center gap-3 rounded-lg px-3.5 py-3 text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#F5B700] text-[#070B14] font-semibold'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/6'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 dark:border-white/8 space-y-2">
              <PWAInstallButton />
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 border-b border-slate-200 dark:border-white/8 bg-white/90 dark:bg-[#0B1120]/90 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer shrink-0"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="font-display text-base font-bold text-slate-900 dark:text-white truncate">
              {currentNav?.label ?? 'ERTIGA TAXI RENTAL'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isOnline && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-[#F5B700] whitespace-nowrap">
                <WifiOff className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Offline</span>
              </span>
            )}
            <div className="lg:hidden">
              <PWAInstallButton compact />
            </div>
            {settings.pinEnabled && (
              <button
                type="button"
                onClick={() => setLocked(true)}
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                title="Lock app"
                aria-label="Lock app"
              >
                <Lock className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => handleThemeChange(settings.theme === 'dark' ? 'light' : 'dark')}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 dark:border-white/10 text-slate-600 dark:text-[#F5B700] hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
              title={`Switch to ${settings.theme === 'dark' ? 'light' : 'dark'} theme`}
              aria-label={`Switch to ${settings.theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {settings.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-8 max-w-[1400px] w-full mx-auto">
          {section === 'dashboard' && (
            <DashboardPage
              settings={settings}
              navigate={navigate}
              onOpenPaymentForInvoice={handleOpenPaymentForInvoice}
            />
          )}
          {section === 'customers' && <CustomersPage toast={toast} navigate={navigate} />}
          {section === 'new-booking' && (
            <NewBookingPage
              settings={settings}
              editingBookingId={editingBookingId}
              onClearEditing={() => setEditingBookingId(null)}
              navigate={navigate}
              toast={toast}
            />
          )}
          {section === 'trips' && (
            <TripsPage onEditBooking={handleEditBooking} navigate={navigate} toast={toast} />
          )}
          {section === 'invoices' && (
            <InvoicesPage
              settings={settings}
              onOpenPaymentForInvoice={handleOpenPaymentForInvoice}
              onOpenRefundForInvoice={handleOpenRefundForInvoice}
              navigate={navigate}
              toast={toast}
            />
          )}
          {section === 'payments' && (
            <PaymentsPage
              preselectedInvoiceId={preselectedInvoiceId}
              preselectedMode={preselectedPaymentMode}
              onClearPreselectedInvoice={() => {
                setPreselectedInvoiceId(null);
                setPreselectedPaymentMode('payment');
              }}
              navigate={navigate}
              toast={toast}
            />
          )}
          {section === 'expenses' && <ExpensesPage toast={toast} />}
          {section === 'reports' && <ReportsPage settings={settings} toast={toast} />}
          {section === 'packages' && <PackagesPage toast={toast} />}
          {section === 'settings' && (
            <SettingsPage
              settings={settings}
              onThemeChange={handleThemeChange}
              navigate={navigate}
              toast={toast}
            />
          )}
          {section === 'firebase-cloud' && (
            <ErrorBoundary>
              <FirebaseCloudPage toast={toast} />
            </ErrorBoundary>
          )}
          {section === 'google-sheets' && (
            <GoogleSheetsPage settings={settings} toast={toast} />
          )}
          {section === 'backup' && <BackupPage settings={settings} toast={toast} />}
        </main>
      </div>

      {/* Mobile Bottom Navigation (5 Thumb-Zone Actions) */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe border-t border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#070B14]/95 backdrop-blur-md grid grid-cols-5 items-center no-print"
        aria-label="Mobile navigation"
      >
        {(
          [
            ['dashboard', 'Home', LayoutDashboard],
            ['new-booking', 'Book', PlusCircle],
            ['trips', 'Trips', Route],
            ['invoices', 'Invoices', FileText],
          ] as const
        ).map(([id, label, Icon]) => {
          const active = section === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => navigate(id)}
              className={`flex flex-col items-center justify-center h-full gap-1 text-[10px] font-medium cursor-pointer ${
                active
                  ? 'text-amber-700 dark:text-[#F5B700]'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center h-full gap-1 text-[10px] font-medium text-slate-500 dark:text-slate-400 cursor-pointer"
        >
          <Menu className="h-5 w-5" />
          <span>More</span>
        </button>
      </nav>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
