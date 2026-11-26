import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CheckCheck, MapPin, Award, Info, Home } from 'lucide-react';
import useSyncStatus from '../hooks/useSyncStatus';

export default function BottomNav() {
    const location = useLocation();
    const currentPath = location.pathname;
    const { status, dirtyCount, label } = useSyncStatus();

    const currentSyncKey = localStorage.getItem('currentSyncKey');
    const isMaster = currentSyncKey === 'MASTER_ACCESS' || currentSyncKey === 'ADMIN_MODE';

    if (
        currentPath === '/' ||
        currentPath === '/dashboard' ||
        currentPath === '/master-dashboard' ||
        currentPath === '/parent-login' ||
        currentPath === '/parent-dashboard'
    ) {
        return null;
    }

    const allNavItems = [
        { path: '/attendance', label: 'الغياب', Icon: CheckCheck, activeBg: 'bg-[#1B2A59]', shadow: 'shadow-[#1B2A59]/35' },
        { path: '/visitation', label: 'الافتقاد', Icon: MapPin, activeBg: 'bg-[#1B2A59]', shadow: 'shadow-[#1B2A59]/35' },
        { path: '/exams', label: 'الامتحانات', Icon: Award, activeBg: 'bg-[#1B2A59]', shadow: 'shadow-[#1B2A59]/35' },
        { path: '/info-directory', label: 'الدليل', Icon: Info, activeBg: 'bg-[#1B2A59]', shadow: 'shadow-[#1B2A59]/35' },
    ];

    const navItems = isMaster
        ? allNavItems.filter(item => item.path === '/info-directory')
        : allNavItems;

    const indicatorConfig = {
        synced: {
            dotColor: 'bg-emerald-500',
            pingColor: 'bg-emerald-400',
            textColor: 'text-emerald-700',
            showPing: true,
            animateClass: 'animate-ping',
        },
        syncing: {
            dotColor: 'bg-amber-500',
            pingColor: 'bg-amber-400',
            textColor: 'text-amber-700',
            showPing: true,
            animateClass: 'animate-pulse',
        },
        offline: {
            dotColor: 'bg-rose-500',
            pingColor: '',
            textColor: 'text-rose-600',
            showPing: false,
            animateClass: '',
        },
    };

    const indicator = indicatorConfig[status] || indicatorConfig.synced;

    return (
        <div className="fixed bottom-[env(safe-area-inset-bottom,0.75rem)] left-0 right-0 z-[100] px-2 sm:px-4 flex justify-center pointer-events-none pb-2 sm:pb-4">
            <nav className="bg-[#FFFDF7]/95 backdrop-blur-xl rounded-[2rem] border border-[#C8942E]/30 shadow-2xl shadow-[#1B2A59]/15 p-1.5 sm:p-2 pointer-events-auto flex items-center gap-1 sm:gap-2 flex-nowrap shrink-0 max-w-full overflow-x-auto no-scrollbar">
                <Link
                    to="/"
                    className="w-10 h-11 sm:w-12 sm:h-12 rounded-full bg-[#FAF3E3] hover:bg-[#F3E7CE] text-[#1B2A59] border border-[#C8942E]/25 flex items-center justify-center transition-colors shrink-0 tactile-press"
                    title="الرئيسية"
                    aria-label="العودة للرئيسية"
                >
                    <Home size={18} className="sm:hidden" />
                    <Home size={20} className="hidden sm:block" />
                </Link>

                <div className="w-px h-6 sm:h-8 bg-[#C8942E]/25 shrink-0 mx-0.5" />

                <div className="flex items-center gap-1 sm:gap-2 flex-nowrap">
                    {navItems.map((tab) => {
                        const isActive = currentPath === tab.path;

                        return (
                            <Link
                                key={tab.path}
                                to={tab.path}
                                aria-label={tab.label}
                                className={`
                                    group flex items-center justify-center h-11 sm:h-12 rounded-full overflow-hidden transition-all duration-300 ease-out shrink-0 tactile-press
                                    ${isActive ? `${tab.activeBg} shadow-lg ${tab.shadow}` : 'bg-transparent hover:bg-[#FAF3E3] w-10 sm:w-12'}
                                `}
                            >
                                <div className={`flex items-center justify-center gap-1.5 whitespace-nowrap flex-nowrap ${isActive ? 'px-3 sm:px-4' : 'px-0'}`}>
                                    <tab.Icon size={18} className={`${isActive ? 'text-[#F7E8C1]' : 'text-slate-500 group-hover:text-[#1B2A59]'} transition-colors duration-200 shrink-0`} />
                                    <span className={`font-black text-[11px] sm:text-xs transition-all duration-300 overflow-hidden ${isActive ? 'text-white opacity-100 max-w-[100px]' : 'text-[#1B2A59] opacity-0 max-w-0'}`}>
                                        {tab.label}
                                    </span>
                                </div>
                            </Link>
                        );
                    })}
                </div>

                <div className="w-px h-6 sm:h-8 bg-[#C8942E]/25 shrink-0 mx-0.5" />

                <div
                    className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-full select-none shrink-0"
                    title={
                        status === 'synced'
                            ? 'متصل ومتزامن بالكامل'
                            : status === 'syncing'
                                ? `${dirtyCount} سجل بانتظار المزامنة`
                                : 'أوفلاين — يتم الحفظ محلياً'
                    }
                >
                    <span className="relative flex h-2.5 w-2.5 shrink-0">
                        {indicator.showPing && (
                            <span className={`${indicator.animateClass} absolute inline-flex h-full w-full rounded-full ${indicator.pingColor} opacity-75`} />
                        )}
                        <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${indicator.dotColor}`} />
                    </span>
                    <span className={`text-[10px] sm:text-xs font-black whitespace-nowrap ${indicator.textColor}`}>
                        {label}
                    </span>
                </div>
            </nav>
        </div>
    );
}
