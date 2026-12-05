import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { CheckCircle2, AlertTriangle, WifiOff, RefreshCw } from 'lucide-react';
import useSyncStatus from '../hooks/useSyncStatus';

const HIDDEN_ROUTES = new Set([
    '/login',
    '/signup',
    '/privacy-policy',
    '/pdf-viewer',
    '/parent-login',
    '/parent-dashboard'
]);

export default function GlobalSyncBadge() {
    const location = useLocation();
    const [hasAuth, setHasAuth] = useState(() => Boolean(String(localStorage.getItem('currentSyncKey') || '').trim()));
    const {
        isUpToDate,
        label,
        tone,
        reason,
        isOnline,
        isSyncing,
        triggerInstantSync
    } = useSyncStatus();

    useEffect(() => {
        const refreshAuth = () => {
            setHasAuth(Boolean(String(localStorage.getItem('currentSyncKey') || '').trim()));
        };

        refreshAuth();
        window.addEventListener('auth-changed', refreshAuth);
        window.addEventListener('storage', refreshAuth);

        const handleManualTrigger = () => {
            triggerInstantSync();
        };
        window.addEventListener('trigger-manual-sync', handleManualTrigger);

        return () => {
            window.removeEventListener('auth-changed', refreshAuth);
            window.removeEventListener('storage', refreshAuth);
            window.removeEventListener('trigger-manual-sync', handleManualTrigger);
        };
    }, [location.pathname, triggerInstantSync]);

    if (!hasAuth || HIDDEN_ROUTES.has(location.pathname)) {
        return null;
    }

    if (isUpToDate) {
        return (
            <div
                className="sticky top-0 z-[80] w-full bg-[#FAF7F0]/85 backdrop-blur-md border-b border-[#C8942E]/20 px-3 py-1.5 flex items-center justify-center print:hidden no-print"
                dir="rtl"
                role="status"
                aria-live="polite"
            >
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50/90 border border-emerald-200/80 shadow-xs text-emerald-800 select-none">
                    <span className="relative flex h-2 w-2 shrink-0">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                    </span>
                    <CheckCircle2 size={13} className="text-emerald-600 shrink-0" />
                    <span className="text-[11px] sm:text-xs font-black leading-none">
                        {label}
                    </span>
                </div>
            </div>
        );
    }

    const isCritical = tone === 'offline' || tone === 'error';
    const stripBg = isCritical
        ? 'bg-rose-50/95 border-rose-200'
        : 'bg-amber-50/95 border-amber-200';
    const pillTone = isCritical
        ? 'bg-white/90 border-rose-300 text-rose-800'
        : 'bg-white/90 border-amber-300 text-amber-900';
    const iconColor = isCritical ? 'text-rose-600' : 'text-amber-600';
    const btnTone = isCritical
        ? 'bg-rose-600 hover:bg-rose-700 text-white'
        : 'bg-[#1B2A59] hover:bg-[#142047] text-[#F7E8C1]';

    const StatusIcon = !isOnline ? WifiOff : AlertTriangle;

    return (
        <div
            className={`sticky top-0 z-[80] w-full ${stripBg} backdrop-blur-md border-b px-2.5 sm:px-4 py-1.5 flex items-center justify-center print:hidden no-print`}
            dir="rtl"
            role="status"
            aria-live="polite"
        >
            <div className={`inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-3 py-1 rounded-2xl sm:rounded-full border shadow-xs max-w-full ${pillTone}`}>
                <div className="inline-flex items-center gap-1.5 min-w-0">
                    <StatusIcon size={14} className={`${iconColor} shrink-0`} />
                    <span className="text-[11px] sm:text-xs font-black leading-tight">
                        {label}
                    </span>
                    {reason && (
                        <span className="text-[10px] sm:text-[11px] font-bold opacity-85 leading-tight">
                            • {reason}
                        </span>
                    )}
                </div>

                <button
                    type="button"
                    onClick={() => triggerInstantSync()}
                    disabled={isSyncing || !isOnline}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] sm:text-[11px] font-black transition-all shadow-xs shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${btnTone}`}
                >
                    <RefreshCw size={11} className={isSyncing ? 'animate-spin' : ''} />
                    <span>تحديث الآن</span>
                </button>
            </div>
        </div>
    );
}
