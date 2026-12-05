import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CheckCheck, MapPin, Award, Info, Home } from 'lucide-react';

export default function BottomNav() {
    const location = useLocation();
    const currentPath = location.pathname;

    const currentSyncKey = String(localStorage.getItem('currentSyncKey') || '').trim();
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

    return (
        <div className="fixed bottom-[env(safe-area-inset-bottom,0.75rem)] left-0 right-0 z-[100] px-2 sm:px-4 flex justify-center pointer-events-none pb-2 sm:pb-4 print:hidden no-print">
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
            </nav>
        </div>
    );
}
