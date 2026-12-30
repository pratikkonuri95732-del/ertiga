import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Monitor, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [installing, setInstalling] = useState(false);

  // Hide when already running as an installed standalone app
  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      setInstalling(true);
      try {
        const accepted = await install();
        if (!accepted) {
          // User dismissed the browser prompt; keep button available
        }
      } finally {
        setInstalling(false);
      }
      return;
    }
    setShowGuide(true);
  };

  const buttonLabel = installing
    ? 'Installing...'
    : compact
      ? 'Install'
      : 'Install App';

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={installing}
        className={`inline-flex items-center justify-center gap-2 rounded-lg border font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
          isInstallable
            ? 'border-[#F5B700] bg-[#F5B700] text-[#070B14] hover:bg-[#FACC15]'
            : 'border-amber-500/40 bg-amber-500/12 text-amber-800 dark:text-[#F5B700] hover:bg-amber-500/20'
        } ${compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2.5 text-xs w-full'}`}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>{buttonLabel}</span>
      </button>

      {showGuide &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            onClick={() => setShowGuide(false)}
          >
            <div
              className="w-full max-w-md rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#101829] p-6 shadow-2xl animate-modal-in"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-500/15 text-amber-700 dark:text-[#F5B700] shrink-0">
                    <Download className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Install ERTIGA TAXI RENTAL
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Add to your home screen for quick offline access
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  aria-label="Close install guide"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {isInstallable && (
                <button
                  type="button"
                  onClick={async () => {
                    await install();
                    setShowGuide(false);
                  }}
                  className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#F5B700] px-4 py-2.5 text-sm font-semibold text-[#070B14] hover:bg-[#FACC15] transition-colors cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  <span>Install Now</span>
                </button>
              )}

              {isInIframe && (
                <div className="mt-4 rounded-lg border border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-900 dark:text-amber-100">
                  <strong>Tip:</strong> Browsers do not allow one-tap install inside a preview frame. Open the
                  app URL directly in Chrome, Edge, or Safari on your phone/computer to install it.
                </div>
              )}

              <div className="mt-4 space-y-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {isIOS ? (
                  <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] p-3.5">
                    <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white mb-1.5">
                      <Share className="h-4 w-4 text-amber-600 dark:text-[#F5B700]" />
                      <span>iPhone / iPad (Safari)</span>
                    </div>
                    <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600 dark:text-slate-300">
                      <li>
                        Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                      </li>
                      <li>
                        Scroll down and tap <strong>Add to Home Screen</strong>.
                      </li>
                      <li>
                        Tap <strong>Add</strong> to launch it like a native app.
                      </li>
                    </ol>
                  </div>
                ) : (
                  <>
                    <div
                      className={`rounded-lg border p-3.5 ${
                        isAndroid
                          ? 'border-amber-400/60 dark:border-[#F5B700]/40 bg-amber-50/70 dark:bg-[#F5B700]/[0.06]'
                          : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03]'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white mb-1.5">
                        <Smartphone className="h-4 w-4 text-amber-600 dark:text-[#F5B700]" />
                        <span>Android (Chrome)</span>
                      </div>
                      <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600 dark:text-slate-300">
                        <li>
                          Tap the <strong>&#8942;</strong> menu button in the top-right corner of Chrome.
                        </li>
                        <li>
                          Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                        </li>
                        <li>
                          Confirm by tapping <strong>Install</strong>.
                        </li>
                      </ol>
                    </div>

                    <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] p-3.5">
                      <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white mb-1.5">
                        <Monitor className="h-4 w-4 text-amber-600 dark:text-[#F5B700]" />
                        <span>Computer (Chrome / Edge)</span>
                      </div>
                      <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600 dark:text-slate-300">
                        <li>
                          Click the <strong>Install icon</strong> on the right side of the browser address bar.
                        </li>
                        <li>
                          Or open the browser menu and select <strong>Install ERTIGA TAXI RENTAL</strong>.
                        </li>
                      </ol>
                    </div>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-5 w-full rounded-lg bg-[#F5B700] px-4 py-2.5 text-sm font-semibold text-[#070B14] hover:bg-[#FACC15] transition-colors cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
