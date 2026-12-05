import React, { useState, useMemo } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
    ArrowRight,
    Users,
    UserCheck,
    TrendingUp,
    AlertCircle,
    Cake,
    Search,
    X,
    Phone,
    MessageCircle,
    MessageSquare,
    UserCircle,
    ClipboardCheck,
    BarChart3,
    Church,
    Crown,
    Award,
    ClipboardList,
    Shield,
    Lock,
    User,
    MapPin,
    Heart,
    Calendar,
    FileText,
    Clock,
    WifiOff,
    RefreshCw,
    SlidersHorizontal,
    BookOpen,
    Sparkles,
    CheckCircle2
} from 'lucide-react';
import { isStrictAdminSession } from '../utils/adminAuth';
import useServantsLiveHub from '../hooks/useServantsLiveHub';
import ServantProfile from '../components/ServantProfile';
import { handleImageError, getServantPhotoUrl } from '../utils/imageUtils';
import { matchesArabicSearchQuery, normalizePhoneNumber } from '../utils/nameUtils';

const ROLE_ORDER = ['كاهن', 'Super Admin', 'أدمن النظام', 'أدمن مساعد', 'أمين مرحلة', 'أمين خدمة', 'أمين أسرة', 'تاسوني', 'خادم'];

const ROLE_STYLES = {
    'كاهن': { bg: 'bg-purple-50', text: 'text-purple-800', border: 'border-purple-200', Icon: Church },
    'Super Admin': { bg: 'bg-rose-50', text: 'text-rose-800', border: 'border-rose-200', Icon: Lock },
    'أدمن النظام': { bg: 'bg-rose-50', text: 'text-rose-800', border: 'border-rose-200', Icon: Lock },
    'أدمن مساعد': { bg: 'bg-amber-50', text: 'text-amber-800', border: 'border-amber-200', Icon: Crown },
    'أمين مرحلة': { bg: 'bg-blue-50', text: 'text-blue-800', border: 'border-blue-200', Icon: Award },
    'أمين خدمة': { bg: 'bg-sky-50', text: 'text-sky-800', border: 'border-sky-200', Icon: ClipboardList },
    'أمين أسرة': { bg: 'bg-teal-50', text: 'text-teal-800', border: 'border-teal-200', Icon: ClipboardList },
    'تاسوني': { bg: 'bg-pink-50', text: 'text-pink-800', border: 'border-pink-200', Icon: Shield },
    'خادم': { bg: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-200', Icon: Shield }
};

const DEFAULT_ROLE_STYLE = { bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-200', Icon: User };

const TIMEFRAME_OPTIONS = [
    { id: 'month', label: 'هذا الشهر' },
    { id: '90d', label: 'آخر 90 يوم' },
    { id: 'all', label: 'الكل' }
];

const SORT_OPTIONS = [
    { id: 'name', label: 'الاسم' },
    { id: 'highest', label: 'أعلى حضور' },
    { id: 'lowest', label: 'الأقل حضوراً' },
    { id: 'updated', label: 'آخر تحديث' }
];

function formatArabicRelativeTime(isoOrMs) {
    if (!isoOrMs) return 'لم يُحدّث بعد';
    const ts = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
    if (!ts || Number.isNaN(ts)) return 'لم يُحدّث بعد';

    const diffSec = Math.floor((Date.now() - ts) / 1000);
    if (diffSec < 60) return 'الآن';

    const diffMin = Math.floor(diffSec / 60);
    if (diffMin === 1) return 'منذ دقيقة';
    if (diffMin === 2) return 'منذ دقيقتين';
    if (diffMin < 11) return `منذ ${diffMin} دقائق`;
    if (diffMin < 60) return `منذ ${diffMin} دقيقة`;

    const diffHr = Math.floor(diffMin / 60);
    if (diffHr === 1) return 'منذ ساعة';
    if (diffHr === 2) return 'منذ ساعتين';
    if (diffHr < 11) return `منذ ${diffHr} ساعات`;
    if (diffHr < 24) return `منذ ${diffHr} ساعة`;

    const diffDay = Math.floor(diffHr / 24);
    if (diffDay === 1) return 'منذ يوم';
    if (diffDay === 2) return 'منذ يومين';
    if (diffDay < 11) return `منذ ${diffDay} أيام`;
    if (diffDay < 30) return `منذ ${diffDay} يوماً`;

    const d = new Date(ts);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
}

function formatShortWeekLabel(weekDate) {
    if (!weekDate || typeof weekDate !== 'string') return '';
    const parts = weekDate.split('-');
    if (parts.length !== 3) return weekDate;
    return `${parts[2]}/${parts[1]}`;
}

function buildServantContactLinks(servant) {
    const normalized = normalizePhoneNumber(servant?.phone);
    if (!normalized) {
        return { phone: '', telHref: '', smsHref: '', whatsappHref: '' };
    }
    const waNumber = normalized.startsWith('0') ? `2${normalized}` : normalized;
    const firstName = String(servant?.name || '').trim().split(/\s+/)[0] || 'خادمنا المبارك';
    const greeting = `سلام ونعمة يا ${firstName}، بنطمن عليك وربنا يبارك تعب محبتك وخدمتك في مدرسة كينونيا للشمامسة والألحان.`;
    return {
        phone: normalized,
        telHref: `tel:${normalized}`,
        smsHref: `sms:${normalized}`,
        whatsappHref: `https://wa.me/${waNumber}?text=${encodeURIComponent(greeting)}`
    };
}

function getAttendanceTier(pct) {
    if (pct === null || pct === undefined) {
        return {
            pill: 'bg-slate-100 text-slate-600 border-slate-200',
            bar: 'bg-slate-300',
            label: 'بلا سجل'
        };
    }
    if (pct >= 80) {
        return {
            pill: 'bg-emerald-50 text-emerald-700 border-emerald-200',
            bar: 'bg-emerald-500',
            label: `${pct}%`
        };
    }
    if (pct >= 50) {
        return {
            pill: 'bg-amber-50 text-amber-800 border-amber-200',
            bar: 'bg-amber-500',
            label: `${pct}%`
        };
    }
    return {
        pill: 'bg-rose-50 text-rose-700 border-rose-200',
        bar: 'bg-rose-500',
        label: `${pct}%`
    };
}

function getCurrentWeekDot(status) {
    if (status === 'حضور') {
        return { bg: 'bg-emerald-500', title: 'حاضر هذا الأسبوع', label: 'حاضر' };
    }
    if (status === 'اعتذار') {
        return { bg: 'bg-amber-500', title: 'معتذر هذا الأسبوع', label: 'معتذر' };
    }
    if (status === 'غياب') {
        return { bg: 'bg-rose-500', title: 'غائب هذا الأسبوع', label: 'غائب' };
    }
    return { bg: 'bg-slate-300', title: 'لم يُسجل حضور هذا الأسبوع بعد', label: 'غير مسجل' };
}

function getWeekChipMeta(entry) {
    if (!entry) {
        return {
            letter: '-',
            cls: 'bg-[#FAF5E8] text-slate-400 border-[#C8942E]/25',
            title: 'لا يوجد سجل'
        };
    }
    const shortDate = formatShortWeekLabel(entry.weekDate);
    if (entry.attendance === 'حضور') {
        return {
            letter: 'ح',
            cls: 'bg-emerald-100 text-emerald-800 border-emerald-300',
            title: `${shortDate} • حضور`
        };
    }
    if (entry.attendance === 'اعتذار') {
        return {
            letter: 'ع',
            cls: 'bg-amber-100 text-amber-800 border-amber-300',
            title: `${shortDate} • اعتذار`
        };
    }
    if (entry.attendance === 'غياب') {
        return {
            letter: 'غ',
            cls: 'bg-rose-100 text-rose-800 border-rose-300',
            title: `${shortDate} • غياب`
        };
    }
    return {
        letter: '-',
        cls: 'bg-[#FAF5E8] text-slate-400 border-[#C8942E]/25',
        title: `${shortDate} • غير محدد`
    };
}

export default function ServantsClassHub() {
    const navigate = useNavigate();

    const [timeframe, setTimeframe] = useState('month');
    const [searchQuery, setSearchQuery] = useState('');
    const [roleFilter, setRoleFilter] = useState('all');
    const [classFilter, setClassFilter] = useState('all');
    const [sortBy, setSortBy] = useState('name');
    const [quickFilter, setQuickFilter] = useState('all'); // 'all' | 'low' | 'birthdays' | 'present_week'
    const [selectedServantId, setSelectedServantId] = useState(null);

    const {
        authorized,
        servants,
        classes,
        summary,
        isLoading,
        isLive,
        fromCache,
        lastRealtimeAt,
        error
    } = useServantsLiveHub(timeframe);

    // Dynamic role chips preserving canonical church leadership ordering
    const availableRoles = useMemo(() => {
        const present = new Set();
        servants.forEach((s) => {
            if (s.role) present.add(s.role);
        });
        const ordered = ROLE_ORDER.filter((r) => present.has(r));
        const extra = Array.from(present).filter((r) => !ROLE_ORDER.includes(r));
        return [...ordered, ...extra];
    }, [servants]);

    // Class dropdown options (configured osras + any distinct servant className)
    const classOptions = useMemo(() => {
        const map = new Map();
        classes.forEach((c) => {
            if (c.name) map.set(c.name, c.name);
        });
        servants.forEach((s) => {
            if (s.className && !map.has(s.className)) {
                map.set(s.className, s.className);
            }
        });
        return Array.from(map.values());
    }, [classes, servants]);

    const filteredServants = useMemo(() => {
        const list = servants.filter((s) => {
            if (roleFilter !== 'all' && s.role !== roleFilter) return false;
            if (classFilter !== 'all' && s.className !== classFilter) return false;

            if (quickFilter === 'low' && !(s.attendancePct !== null && s.attendancePct < 50)) return false;
            if (quickFilter === 'birthdays' && !s.isUpcomingBirthday) return false;
            if (quickFilter === 'present_week' && s.currentWeekStatus !== 'حضور') return false;

            if (searchQuery.trim()) {
                const haystack = [
                    s.name,
                    s.phone,
                    s.className,
                    s.assignedOsra,
                    s.role,
                    s.confessionFather,
                    s.notes,
                    s.address,
                    s.latestLeaderNotes,
                    s.latestTasks
                ].filter(Boolean).join(' ');
                if (!matchesArabicSearchQuery(haystack, searchQuery)) return false;
            }

            return true;
        });

        const sorted = [...list];
        if (sortBy === 'highest') {
            sorted.sort((a, b) => {
                const pa = a.attendancePct === null ? -1 : a.attendancePct;
                const pb = b.attendancePct === null ? -1 : b.attendancePct;
                if (pb !== pa) return pb - pa;
                return (b.presentCount || 0) - (a.presentCount || 0);
            });
        } else if (sortBy === 'lowest') {
            sorted.sort((a, b) => {
                const pa = a.attendancePct === null ? 999 : a.attendancePct;
                const pb = b.attendancePct === null ? 999 : b.attendancePct;
                if (pa !== pb) return pa - pb;
                return (b.absentCount || 0) - (a.absentCount || 0);
            });
        } else if (sortBy === 'updated') {
            sorted.sort((a, b) => (b.lastUpdatedMs || 0) - (a.lastUpdatedMs || 0));
        } else {
            sorted.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ar'));
        }

        return sorted;
    }, [servants, roleFilter, classFilter, quickFilter, searchQuery, sortBy]);

    // Live-bound modal servant (updates in real time while modal is open)
    const liveSelectedServant = useMemo(() => {
        if (!selectedServantId) return null;
        return servants.find((s) => s.canonicalId === selectedServantId) || null;
    }, [servants, selectedServantId]);

    // Defense-in-depth strict admin guard
    if (!isStrictAdminSession() || !authorized) {
        return <Navigate to="/" replace />;
    }

    const hasActiveFilters =
        Boolean(searchQuery.trim()) ||
        roleFilter !== 'all' ||
        classFilter !== 'all' ||
        quickFilter !== 'all';

    const resetAllFilters = () => {
        setSearchQuery('');
        setRoleFilter('all');
        setClassFilter('all');
        setQuickFilter('all');
    };

    return (
        <div className="min-h-screen coptic-cream-surface pb-10 font-sans" dir="rtl">
            {/* Sticky Royal Coptic Header */}
            <header
                className="text-white sticky top-0 z-40 shadow-lg rounded-b-[2rem] border-b border-amber-400/35 px-3.5 py-3.5 sm:px-6"
                style={{ background: 'linear-gradient(135deg, #162447 0%, #1F3463 72%, #8C621E 100%)' }}
            >
                <div className="max-w-6xl mx-auto flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                            <button
                                type="button"
                                onClick={() => navigate(-1)}
                                aria-label="الرجوع للخلف"
                                className="w-10 h-10 bg-white/15 border border-white/25 rounded-full flex items-center justify-center hover:bg-white/25 active:scale-95 transition-all shrink-0 cursor-pointer"
                            >
                                <ArrowRight size={20} />
                            </button>
                            <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <h1 className="font-calligraphic text-xl sm:text-2xl font-bold text-[#F9E7B6] leading-tight truncate">
                                        فصل الخدام
                                    </h1>
                                    {isLive ? (
                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 shrink-0">
                                            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                                            مباشر • لحظي
                                        </span>
                                    ) : isLoading ? (
                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-white/15 text-amber-100 border border-white/25 shrink-0">
                                            <RefreshCw size={10} className="animate-spin" />
                                            جاري الاتصال
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500/25 text-amber-100 border border-amber-300/40 shrink-0">
                                            <WifiOff size={10} />
                                            {fromCache ? 'ذاكرة محلية • أوفلاين' : 'تحديث مؤقت'}
                                        </span>
                                    )}
                                </div>
                                <p className="text-[11px] sm:text-xs font-bold text-amber-100/80 truncate mt-0.5">
                                    متابعة شاملة ولحظية لبيانات وحضور خدام الخدمة
                                    {lastRealtimeAt ? ` • آخر مزامنة ${formatArabicRelativeTime(lastRealtimeAt)}` : ''}
                                </p>
                            </div>
                        </div>

                        {/* Quick Links (Desktop) */}
                        <div className="hidden sm:flex items-center gap-2 shrink-0">
                            <Link
                                to="/admin/servants-followup"
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-xs font-black text-white transition-all"
                            >
                                <ClipboardCheck size={15} className="text-amber-300" />
                                <span>متابعة الأسبوع</span>
                            </Link>
                            <Link
                                to="/admin/servants-report"
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C8942E] hover:bg-[#B58322] text-[#111C3D] text-xs font-black shadow-md transition-all"
                            >
                                <BarChart3 size={15} />
                                <span>التقرير الشهري</span>
                            </Link>
                        </div>
                    </div>

                    {/* Quick Links (Mobile compact row) */}
                    <div className="grid grid-cols-2 gap-2 sm:hidden">
                        <Link
                            to="/admin/servants-followup"
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-[11px] font-black text-white transition-all"
                        >
                            <ClipboardCheck size={14} className="text-amber-300 shrink-0" />
                            <span className="truncate">متابعة الأسبوع</span>
                        </Link>
                        <Link
                            to="/admin/servants-report"
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#C8942E] hover:bg-[#B58322] text-[#111C3D] text-[11px] font-black shadow-sm transition-all"
                        >
                            <BarChart3 size={14} className="shrink-0" />
                            <span className="truncate">التقرير الشهري</span>
                        </Link>
                    </div>
                </div>
            </header>

            <main className="max-w-6xl mx-auto px-3.5 sm:px-6 pt-5 space-y-5">
                {/* Error Notice */}
                {error && error !== 'unauthorized' && (
                    <div className="coptic-card rounded-2xl p-3.5 border-rose-300 bg-rose-50/90 flex items-center gap-2.5 text-rose-800 text-xs font-bold">
                        <AlertCircle size={18} className="shrink-0 text-rose-600" />
                        <span>حدث خطأ أثناء الاتصال بالسحابة: {error}</span>
                    </div>
                )}

                {/* Top 4 KPI Summary Cards */}
                <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <button
                        type="button"
                        onClick={() => setQuickFilter('all')}
                        className={`coptic-card rounded-3xl p-4 text-right cursor-pointer tactile-press ${
                            quickFilter === 'all' ? 'ring-2 ring-[#C8942E]/70' : ''
                        }`}
                    >
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[11px] font-black text-[#6E5329]">إجمالي الخدام</span>
                            <div className="w-9 h-9 rounded-2xl bg-[#1B2A59]/10 text-[#1B2A59] flex items-center justify-center shrink-0">
                                <Users size={18} />
                            </div>
                        </div>
                        <p className="text-2xl sm:text-3xl font-black text-[#1B2A59] tabular-nums">
                            {isLoading ? '─' : summary.totalServants}
                        </p>
                        <p className="text-[10px] font-bold text-slate-500 mt-1">
                            مسجلين في الهيكل النشط
                        </p>
                    </button>

                    <button
                        type="button"
                        onClick={() => setQuickFilter(quickFilter === 'present_week' ? 'all' : 'present_week')}
                        className={`coptic-card rounded-3xl p-4 text-right cursor-pointer tactile-press ${
                            quickFilter === 'present_week' ? 'ring-2 ring-emerald-500' : ''
                        }`}
                    >
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[11px] font-black text-[#6E5329]">حضور هذا الأسبوع</span>
                            <div className="w-9 h-9 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                                <UserCheck size={18} />
                            </div>
                        </div>
                        <div className="flex items-baseline gap-1.5 tabular-nums">
                            <p className="text-2xl sm:text-3xl font-black text-emerald-700">
                                {isLoading ? '─' : summary.presentThisWeek}
                            </p>
                            <span className="text-xs font-bold text-slate-400">
                                / {summary.totalServants}
                            </span>
                        </div>
                        <p className="text-[10px] font-bold text-slate-500 mt-1">
                            أسبوع الخدمة الحالي
                        </p>
                    </button>

                    <div className="coptic-card rounded-3xl p-4 text-right">
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[11px] font-black text-[#6E5329]">متوسط نسبة الحضور</span>
                            <div className="w-9 h-9 rounded-2xl bg-amber-100 text-[#8C621E] flex items-center justify-center shrink-0">
                                <TrendingUp size={18} />
                            </div>
                        </div>
                        <p className="text-2xl sm:text-3xl font-black text-[#1B2A59] tabular-nums">
                            {isLoading ? '─' : summary.avgAttendancePct !== null ? `${summary.avgAttendancePct}%` : '─'}
                        </p>
                        <p className="text-[10px] font-bold text-slate-500 mt-1">
                            {TIMEFRAME_OPTIONS.find((t) => t.id === timeframe)?.label || 'هذا الشهر'}
                        </p>
                    </div>

                    <div className="coptic-card rounded-3xl p-4 text-right flex flex-col justify-between">
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[11px] font-black text-[#6E5329]">متابعة وأعياد ميلاد</span>
                            <div className="w-9 h-9 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                                <AlertCircle size={18} />
                            </div>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap mt-1">
                            <button
                                type="button"
                                onClick={() => setQuickFilter(quickFilter === 'low' ? 'all' : 'low')}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-black border transition-all cursor-pointer tabular-nums ${
                                    quickFilter === 'low'
                                        ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                                        : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                                }`}
                            >
                                <AlertCircle size={12} />
                                <span>{summary.lowAttendanceCount} متابعة</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setQuickFilter(quickFilter === 'birthdays' ? 'all' : 'birthdays')}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-black border transition-all cursor-pointer tabular-nums ${
                                    quickFilter === 'birthdays'
                                        ? 'bg-[#C8942E] text-white border-[#C8942E] shadow-sm'
                                        : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                                }`}
                            >
                                <Cake size={12} />
                                <span>{summary.upcomingBirthdaysCount} ميلاد</span>
                            </button>
                        </div>
                        <p className="text-[10px] font-bold text-slate-500 mt-1.5">
                            أقل من 50% • أعياد خلال 14 يوماً
                        </p>
                    </div>
                </section>

                {/* Search & Filter Toolbar */}
                <section className="coptic-card rounded-3xl p-4 space-y-3.5">
                    {/* Search Input */}
                    <div className="relative">
                        <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#8C621E]" size={18} />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="ابحث بالاسم، الهاتف، الفصل، الدور، أب الاعتراف، أو الملاحظات..."
                            className="w-full coptic-cream-input rounded-2xl pr-10 pl-10 py-2.5 text-sm font-bold placeholder:text-slate-400"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                aria-label="مسح البحث"
                                className="absolute left-3 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-slate-200/80 hover:bg-slate-300 text-slate-600 flex items-center justify-center cursor-pointer"
                            >
                                <X size={14} />
                            </button>
                        )}
                    </div>

                    {/* Role Filter Chips */}
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                        <button
                            type="button"
                            onClick={() => setRoleFilter('all')}
                            className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-black border transition-all cursor-pointer ${
                                roleFilter === 'all'
                                    ? 'bg-[#1B2A59] text-[#F9E7B6] border-[#1B2A59] shadow-sm'
                                    : 'bg-[#FAF5E8] text-[#1B2A59] border-[#C8942E]/30 hover:bg-[#EFE0C2]'
                            }`}
                        >
                            كل الأدوار ({servants.length})
                        </button>
                        {availableRoles.map((role) => {
                            const active = roleFilter === role;
                            return (
                                <button
                                    key={role}
                                    type="button"
                                    onClick={() => setRoleFilter(active ? 'all' : role)}
                                    className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-black border transition-all cursor-pointer ${
                                        active
                                            ? 'bg-[#C8942E] text-white border-[#C8942E] shadow-sm'
                                            : 'bg-[#FFFDF7] text-[#1B2A59] border-[#C8942E]/30 hover:bg-[#FAF5E8]'
                                    }`}
                                >
                                    {role}
                                </button>
                            );
                        })}
                    </div>

                    {/* Class Dropdown + Timeframe Toggle + Sort Selector */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {/* Class / Osra Dropdown */}
                        <div className="relative">
                            <select
                                value={classFilter}
                                onChange={(e) => setClassFilter(e.target.value)}
                                aria-label="تصفية حسب الفصل أو الأسرة"
                                className="w-full coptic-cream-input rounded-2xl px-3.5 py-2.5 text-xs font-black cursor-pointer"
                            >
                                <option value="all">كل الفصول والأسر</option>
                                {classOptions.map((cName) => (
                                    <option key={cName} value={cName}>
                                        {cName}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Timeframe Segmented Toggle */}
                        <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#FAF5E8] border border-[#C8942E]/30">
                            {TIMEFRAME_OPTIONS.map((opt) => {
                                const isActive = timeframe === opt.id;
                                return (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => setTimeframe(opt.id)}
                                        className={`py-1.5 px-1.5 rounded-xl text-[11px] font-black transition-all cursor-pointer truncate ${
                                            isActive
                                                ? 'bg-[#1B2A59] text-[#F9E7B6] shadow-sm'
                                                : 'text-[#6E5329] hover:text-[#1B2A59]'
                                        }`}
                                    >
                                        {opt.label}
                                    </button>
                                );
                            })}
                        </div>

                        {/* Sort Selector */}
                        <div className="relative flex items-center">
                            <SlidersHorizontal size={14} className="absolute right-3 text-[#8C621E] pointer-events-none" />
                            <select
                                value={sortBy}
                                onChange={(e) => setSortBy(e.target.value)}
                                aria-label="ترتيب الخدام"
                                className="w-full coptic-cream-input rounded-2xl pr-9 pl-3 py-2.5 text-xs font-black cursor-pointer"
                            >
                                {SORT_OPTIONS.map((opt) => (
                                    <option key={opt.id} value={opt.id}>
                                        ترتيب حسب: {opt.label}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {/* Results Count & Active Reset */}
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#C8942E]/20 text-[11px] font-bold text-[#6E5329]">
                        <span className="tabular-nums">
                            عرض {filteredServants.length} من {servants.length} خادم
                            {quickFilter === 'low' && ' • فلتر: أقل من 50%'}
                            {quickFilter === 'birthdays' && ' • فلتر: أعياد ميلاد قادمة'}
                            {quickFilter === 'present_week' && ' • فلتر: حضور هذا الأسبوع'}
                        </span>
                        {hasActiveFilters && (
                            <button
                                type="button"
                                onClick={resetAllFilters}
                                className="text-rose-700 hover:text-rose-800 font-black inline-flex items-center gap-1 cursor-pointer"
                            >
                                <X size={12} /> مسح الفلاتر
                            </button>
                        )}
                    </div>
                </section>

                {/* Loading State */}
                {isLoading ? (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {[1, 2, 3, 4].map((idx) => (
                            <div key={idx} className="coptic-card rounded-3xl p-5 animate-pulse space-y-4">
                                <div className="flex items-center gap-3.5">
                                    <div className="w-14 h-14 rounded-full bg-[#EFE0C2]" />
                                    <div className="flex-1 space-y-2">
                                        <div className="h-4 w-40 bg-[#EFE0C2] rounded-lg" />
                                        <div className="h-3 w-28 bg-[#FAF5E8] rounded-lg" />
                                    </div>
                                </div>
                                <div className="h-2 w-full bg-[#EFE0C2] rounded-full" />
                                <div className="grid grid-cols-4 gap-2">
                                    <div className="h-9 bg-[#FAF5E8] rounded-xl" />
                                    <div className="h-9 bg-[#FAF5E8] rounded-xl" />
                                    <div className="h-9 bg-[#FAF5E8] rounded-xl" />
                                    <div className="h-9 bg-[#FAF5E8] rounded-xl" />
                                </div>
                            </div>
                        ))}
                    </div>
                ) : filteredServants.length === 0 ? (
                    <div className="coptic-card rounded-3xl p-10 text-center space-y-3">
                        <div className="w-14 h-14 rounded-2xl bg-[#FAF5E8] border border-[#C8942E]/30 text-[#8C621E] flex items-center justify-center mx-auto">
                            <Users size={26} />
                        </div>
                        <h3 className="text-base font-black text-[#1B2A59]">لا يوجد خدام مطابقون للتصفية الحالية</h3>
                        <p className="text-xs font-bold text-slate-500">
                            جرّب تغيير كلمة البحث أو إعادة ضبط الفلاتر لعرض جميع خدام الخدمة.
                        </p>
                        {hasActiveFilters && (
                            <button
                                type="button"
                                onClick={resetAllFilters}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B2A59] text-[#F9E7B6] text-xs font-black cursor-pointer"
                            >
                                عرض جميع الخدام
                            </button>
                        )}
                    </div>
                ) : (
                    /* Rich Live Servant Profile Cards */
                    <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {filteredServants.map((servant) => {
                            const roleStyle = ROLE_STYLES[servant.role] || DEFAULT_ROLE_STYLE;
                            const RoleIcon = roleStyle.Icon;
                            const tier = getAttendanceTier(servant.attendancePct);
                            const weekDot = getCurrentWeekDot(servant.currentWeekStatus);
                            const contact = buildServantContactLinks(servant);
                            const initials = String(servant.name || 'خ').trim().slice(0, 2);

                            // Pad recent history to 6 uniform slots (newest first)
                            const sixWeekSlots = Array.from({ length: 6 }, (_, i) => servant.recentHistory?.[i] || null);

                            return (
                                <article
                                    key={servant.canonicalId}
                                    className="coptic-card rounded-3xl p-4 sm:p-5 flex flex-col gap-3.5 min-w-0 animate-fade-up"
                                >
                                    {/* Card Header: Avatar + Name/Role/Class + Attendance % Pill */}
                                    <div className="flex items-start justify-between gap-3 min-w-0">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="relative shrink-0">
                                                {servant.hasCustomPhoto ? (
                                                    <img
                                                        src={getServantPhotoUrl(servant)}
                                                        alt={servant.name}
                                                        loading="lazy"
                                                        onError={handleImageError}
                                                        className="w-14 h-14 sm:w-16 sm:h-16 rounded-full object-cover border-2 border-[#C8942E]/75 shadow-md bg-[#FAF5E8]"
                                                    />
                                                ) : (
                                                    <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-linear-to-br from-[#1B2A59] to-[#253875] border-2 border-[#C8942E]/75 shadow-md flex items-center justify-center text-[#F9E7B6] font-black text-lg">
                                                        {initials}
                                                    </div>
                                                )}
                                                <span
                                                    title={weekDot.title}
                                                    className={`absolute bottom-0 left-0 w-4 h-4 rounded-full border-2 border-[#FFFDF7] ${weekDot.bg} shadow-sm`}
                                                />
                                            </div>

                                            <div className="min-w-0">
                                                <h2 className="font-black text-[#1B2A59] text-base leading-snug truncate">
                                                    {servant.name || 'خادم بدون اسم'}
                                                </h2>

                                                <div className="flex items-center gap-1.5 flex-wrap mt-1">
                                                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black border ${roleStyle.bg} ${roleStyle.text} ${roleStyle.border}`}>
                                                        <RoleIcon size={11} />
                                                        {servant.role || 'خادم'}
                                                    </span>
                                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-[#FAF5E8] text-[#1B2A59] border border-[#C8942E]/35 max-w-full truncate">
                                                        <BookOpen size={10} className="text-[#8C621E] shrink-0" />
                                                        <span className="truncate">{servant.className || 'غير محدد'}</span>
                                                    </span>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Attendance % Pill */}
                                        <div className="flex flex-col items-end shrink-0 gap-1">
                                            <span className={`inline-flex items-center justify-center px-3 py-1 rounded-2xl text-xs font-black border tabular-nums ${tier.pill}`}>
                                                {tier.label}
                                            </span>
                                            <span className="text-[10px] font-bold text-slate-400">
                                                {weekDot.label}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Attendance Progress + Counts + Last 6 Weeks + Spiritual Breakdown */}
                                    <div className="rounded-2xl bg-[#FAF5E8]/85 border border-[#C8942E]/25 p-3 space-y-2.5">
                                        <div className="flex items-center justify-between gap-2 text-[11px] font-black tabular-nums">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="text-emerald-700">حضور: {servant.presentCount}</span>
                                                <span className="text-slate-300">•</span>
                                                <span className="text-amber-700">اعتذار: {servant.excusedCount}</span>
                                                <span className="text-slate-300">•</span>
                                                <span className="text-rose-700">غياب: {servant.absentCount}</span>
                                            </div>
                                            <span className="text-[10px] font-bold text-slate-500">
                                                {servant.totalTrackedWeeks} أسبوع
                                            </span>
                                        </div>

                                        {/* Progress Bar */}
                                        <div className="w-full h-2 rounded-full bg-[#EFE0C2] overflow-hidden">
                                            <div
                                                className={`h-full rounded-full transition-all duration-500 ${tier.bar}`}
                                                style={{ width: `${servant.attendancePct ?? 0}%` }}
                                            />
                                        </div>

                                        {/* Last 6 Service Weeks Chips */}
                                        <div className="flex items-center justify-between gap-2 pt-0.5">
                                            <span className="text-[10px] font-black text-[#6E5329] shrink-0">آخر 6 أسابيع:</span>
                                            <div className="flex items-center gap-1.5">
                                                {sixWeekSlots.map((entry, idx) => {
                                                    const chip = getWeekChipMeta(entry);
                                                    return (
                                                        <span
                                                            key={entry?.weekDate || `empty-${idx}`}
                                                            title={chip.title}
                                                            className={`w-6 h-6 rounded-lg border text-[10px] font-black flex items-center justify-center select-none ${chip.cls}`}
                                                        >
                                                            {chip.letter}
                                                        </span>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Spiritual Breakdown Pills */}
                                        <div className="flex items-center gap-1.5 flex-wrap pt-1.5 border-t border-[#C8942E]/20">
                                            <span className="px-2 py-0.5 rounded-lg bg-white/90 border border-[#C8942E]/25 text-[10px] font-black text-[#1B2A59] tabular-nums">
                                                قداس ({servant.liturgyCount})
                                            </span>
                                            <span className="px-2 py-0.5 rounded-lg bg-white/90 border border-[#C8942E]/25 text-[10px] font-black text-[#1B2A59] tabular-nums">
                                                تسبحة ({servant.tasbehaCount})
                                            </span>
                                            <span className="px-2 py-0.5 rounded-lg bg-white/90 border border-[#C8942E]/25 text-[10px] font-black text-[#1B2A59] tabular-nums">
                                                تحضير ({servant.preparationCount})
                                            </span>
                                            <span className="px-2 py-0.5 rounded-lg bg-white/90 border border-[#C8942E]/25 text-[10px] font-black text-[#1B2A59] tabular-nums">
                                                اجتماع ({servant.meetingCount})
                                            </span>
                                            <span className="px-2 py-0.5 rounded-lg bg-white/90 border border-[#C8942E]/25 text-[10px] font-black text-[#1B2A59] tabular-nums">
                                                افتقاد ({servant.visitationCount})
                                            </span>
                                        </div>
                                    </div>

                                    {/* Profile Details */}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs font-bold text-slate-600">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <Phone size={13} className="text-[#8C621E] shrink-0" />
                                            <span className="text-[11px] text-slate-400 shrink-0">الهاتف:</span>
                                            <span className="text-[#1B2A59] font-black tabular-nums truncate" dir="ltr">
                                                {servant.phone || 'غير مسجل'}
                                            </span>
                                        </div>

                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <Heart size={13} className="text-purple-600 shrink-0" />
                                            <span className="text-[11px] text-slate-400 shrink-0">أب الاعتراف:</span>
                                            <span className="text-slate-700 truncate">
                                                {servant.confessionFather || 'غير محدد'}
                                            </span>
                                        </div>

                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <MapPin size={13} className="text-emerald-600 shrink-0" />
                                            <span className="text-[11px] text-slate-400 shrink-0">العنوان:</span>
                                            <span className="text-slate-700 truncate">
                                                {servant.address || 'غير مسجل'}
                                            </span>
                                        </div>

                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <Calendar size={13} className="text-sky-600 shrink-0" />
                                            <span className="text-[11px] text-slate-400 shrink-0">الميلاد:</span>
                                            <span className="text-slate-700 truncate tabular-nums">
                                                {servant.birthDate || 'غير مسجل'}
                                            </span>
                                            {servant.isUpcomingBirthday && (
                                                <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-300 text-[9px] font-black">
                                                    <Cake size={10} />
                                                    {servant.daysUntilBirthday === 0
                                                        ? 'اليوم'
                                                        : `خلال ${servant.daysUntilBirthday} ي`}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {/* Personal Notes & Latest Leader/Attendance Notes */}
                                    {(servant.notes || servant.latestLeaderNotes || servant.latestTasks) && (
                                        <div className="space-y-1.5 text-[11px]">
                                            {servant.notes && (
                                                <div className="flex items-start gap-1.5 px-3 py-2 rounded-xl bg-amber-50/80 border border-amber-200/70 text-amber-900 font-bold">
                                                    <FileText size={13} className="text-amber-600 shrink-0 mt-0.5" />
                                                    <span className="line-clamp-2">
                                                        <strong className="font-black">ملاحظة شخصية: </strong>
                                                        {servant.notes}
                                                    </span>
                                                </div>
                                            )}
                                            {(servant.latestLeaderNotes || servant.latestTasks) && (
                                                <div className="flex items-start gap-1.5 px-3 py-2 rounded-xl bg-[#1B2A59]/5 border border-[#1B2A59]/15 text-[#1B2A59] font-bold">
                                                    <Sparkles size={13} className="text-[#C8942E] shrink-0 mt-0.5" />
                                                    <div className="space-y-0.5 min-w-0">
                                                        {servant.latestLeaderNotes && (
                                                            <p className="line-clamp-2">
                                                                <strong className="font-black">ملاحظات المتابعة: </strong>
                                                                {servant.latestLeaderNotes}
                                                            </p>
                                                        )}
                                                        {servant.latestTasks && (
                                                            <p className="line-clamp-2 text-slate-700">
                                                                <strong className="font-black">مهام: </strong>
                                                                {servant.latestTasks}
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Live Footer */}
                                    <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-slate-400 pt-1">
                                        <span className="inline-flex items-center gap-1">
                                            <Clock size={11} className="text-[#8C621E]" />
                                            آخر تحديث: {formatArabicRelativeTime(servant.lastUpdatedMs)}
                                        </span>
                                        {servant.currentWeekStatus === 'حضور' && (
                                            <span className="inline-flex items-center gap-1 text-emerald-700 font-black">
                                                <CheckCircle2 size={11} /> متواجد هذا الأسبوع
                                            </span>
                                        )}
                                    </div>

                                    {/* Action Strip */}
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2.5 border-t border-[#C8942E]/25">
                                        {contact.telHref ? (
                                            <a
                                                href={contact.telHref}
                                                className="py-2 px-2 rounded-xl bg-[#1B2A59] hover:bg-[#142047] text-[#F9E7B6] text-[11px] font-black flex items-center justify-center gap-1.5 transition-all tactile-press"
                                            >
                                                <Phone size={13} /> اتصال
                                            </a>
                                        ) : (
                                            <span className="py-2 px-2 rounded-xl bg-slate-100 text-slate-400 text-[11px] font-black flex items-center justify-center gap-1.5 cursor-not-allowed">
                                                <Phone size={13} /> اتصال
                                            </span>
                                        )}

                                        {contact.whatsappHref ? (
                                            <a
                                                href={contact.whatsappHref}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="py-2 px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black flex items-center justify-center gap-1.5 transition-all tactile-press"
                                            >
                                                <MessageCircle size={13} /> واتساب
                                            </a>
                                        ) : (
                                            <span className="py-2 px-2 rounded-xl bg-slate-100 text-slate-400 text-[11px] font-black flex items-center justify-center gap-1.5 cursor-not-allowed">
                                                <MessageCircle size={13} /> واتساب
                                            </span>
                                        )}

                                        {contact.smsHref ? (
                                            <a
                                                href={contact.smsHref}
                                                className="py-2 px-2 rounded-xl bg-[#FAF5E8] hover:bg-[#EFE0C2] text-[#1B2A59] border border-[#C8942E]/40 text-[11px] font-black flex items-center justify-center gap-1.5 transition-all tactile-press"
                                            >
                                                <MessageSquare size={13} /> رسالة
                                            </a>
                                        ) : (
                                            <span className="py-2 px-2 rounded-xl bg-slate-100 text-slate-400 text-[11px] font-black flex items-center justify-center gap-1.5 cursor-not-allowed">
                                                <MessageSquare size={13} /> رسالة
                                            </span>
                                        )}

                                        <button
                                            type="button"
                                            onClick={() => setSelectedServantId(servant.canonicalId)}
                                            className="py-2 px-2 rounded-xl bg-[#C8942E]/15 hover:bg-[#C8942E]/25 text-[#6E5329] border border-[#C8942E]/45 text-[11px] font-black flex items-center justify-center gap-1.5 transition-all tactile-press cursor-pointer"
                                        >
                                            <UserCircle size={14} /> عرض الملف
                                        </button>
                                    </div>
                                </article>
                            );
                        })}
                    </section>
                )}
            </main>

            {/* Live-bound ServantProfile Modal */}
            <ServantProfile
                servantData={liveSelectedServant}
                isOpen={Boolean(liveSelectedServant)}
                onClose={() => setSelectedServantId(null)}
                readOnly={true}
                liveAttendanceStats={liveSelectedServant?.stats || null}
            />
        </div>
    );
}
