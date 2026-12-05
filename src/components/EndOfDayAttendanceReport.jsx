import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
    X,
    Calendar,
    Church,
    BookOpen,
    Music,
    Users,
    UserCheck,
    UserMinus,
    Copy,
    Check,
    Printer,
    MessageCircle,
    MessageSquare,
    Phone,
    FileSpreadsheet,
    ClipboardList,
    AlertTriangle,
    Clock,
    CheckCircle2
} from 'lucide-react';
import {
    buildEndOfDayAttendanceReport,
    formatEndOfDayWhatsAppText
} from '../utils/attendanceReportUtils';
import { buildEgyptContactLinks, resolveChildClassInfo } from '../utils/nameUtils';
import { formatLocalDate } from '../utils/serviceWeekUtils';

const SESSION_CARD_CONFIG = [
    {
        key: 'liturgy',
        label: 'القداس الإلهي',
        shortLabel: 'القداس',
        icon: Church,
        accentBg: 'bg-indigo-50/90',
        accentBorder: 'border-indigo-200',
        accentText: 'text-[#1B2A59]',
        barBg: 'bg-[#1B2A59]',
        pillBg: 'bg-[#1B2A59] text-amber-100'
    },
    {
        key: 'service',
        label: 'الخدمة',
        shortLabel: 'الخدمة',
        icon: BookOpen,
        accentBg: 'bg-emerald-50/90',
        accentBorder: 'border-emerald-200',
        accentText: 'text-emerald-800',
        barBg: 'bg-emerald-600',
        pillBg: 'bg-emerald-700 text-white'
    },
    {
        key: 'tasbeha',
        label: 'التسبحة',
        shortLabel: 'التسبحة',
        icon: Music,
        accentBg: 'bg-purple-50/90',
        accentBorder: 'border-purple-200',
        accentText: 'text-purple-800',
        barBg: 'bg-purple-700',
        pillBg: 'bg-purple-700 text-white'
    }
];

function getSubStatusMeta(subStatus) {
    if (subStatus === 'explicitAbsent') {
        return { label: 'غائب مسجل', cls: 'bg-rose-100 text-rose-800 border-rose-200' };
    }
    if (subStatus === 'excused') {
        return { label: 'معتذر', cls: 'bg-amber-100 text-amber-900 border-amber-200' };
    }
    return { label: 'لم يُسجل', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
}

async function copyTextWithFallback(text) {
    if (!text) return false;
    try {
        if (navigator?.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch {
        // Fall through to legacy textarea copy for Android WebView / insecure context
    }
    try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        textarea.style.left = '-9999px';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        textarea.setSelectionRange(0, text.length);
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        return Boolean(ok);
    } catch {
        return false;
    }
}

function StudentContactActions({ child }) {
    const links = buildEgyptContactLinks(child);
    if (!links.phone) {
        return (
            <span className="text-[10px] font-bold text-slate-400 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 shrink-0">
                بدون رقم
            </span>
        );
    }
    return (
        <div className="flex items-center gap-1.5 shrink-0">
            <a
                href={links.whatsappHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-black transition-colors"
                title="مراسلة عبر واتساب"
            >
                <MessageCircle size={12} />
                <span>واتساب</span>
            </a>
            <a
                href={links.smsHref}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#1B2A59] hover:bg-[#253875] text-amber-100 text-[11px] font-black transition-colors"
                title="إرسال رسالة نصية"
            >
                <MessageSquare size={12} />
                <span>رسالة</span>
            </a>
        </div>
    );
}

export default function EndOfDayAttendanceReport({
    isOpen,
    onClose,
    selectedDate,
    onDateChange,
    classOptions = [],
    selectedClassKey = '',
    onClassChange,
    canSwitchClass = false,
    students = [],
    attendanceRecords = [],
    servantName = ''
}) {
    const [modeChoice, setModeChoice] = useState('auto'); // 'auto' | 'service_week' | 'day'
    const [genderFilter, setGenderFilter] = useState('all'); // 'all' | 'boys' | 'girls'
    const [includeUnmarkedAsAbsent, setIncludeUnmarkedAsAbsent] = useState(true);
    const [activeTab, setActiveTab] = useState('summary'); // 'summary' | 'liturgy' | 'service' | 'tasbeha' | 'absentAll'
    const [copyState, setCopyState] = useState(''); // '' | 'full' | 'summary' | 'error'

    const handleClose = () => {
        setModeChoice('auto');
        setCopyState('');
        if (onClose) onClose();
    };

    // Toggle body print hook while report is open so window.print() isolates .eod-print-root cleanly
    useEffect(() => {
        if (typeof document === 'undefined') return undefined;
        if (isOpen) {
            document.body.classList.add('eod-print-active');
        } else {
            document.body.classList.remove('eod-print-active');
        }
        return () => {
            document.body.classList.remove('eod-print-active');
        };
    }, [isOpen]);

    const effectiveDate = selectedDate || formatLocalDate();

    const classNameLabel = useMemo(() => {
        const cleanKey = String(selectedClassKey || '').trim();
        if (!cleanKey || cleanKey === 'ALL_CHURCH') return 'كل الفصول';
        const match = (classOptions || []).find(o => String(o.syncKey).trim() === cleanKey);
        if (match?.name) return match.name;
        const resolved = resolveChildClassInfo(cleanKey);
        return resolved?.osraName || cleanKey;
    }, [classOptions, selectedClassKey]);

    const report = useMemo(() => {
        return buildEndOfDayAttendanceReport({
            students,
            attendanceRecords,
            selectedDate: effectiveDate,
            mode: modeChoice,
            genderFilter,
            includeUnmarkedAsAbsent
        });
    }, [students, attendanceRecords, effectiveDate, modeChoice, genderFilter, includeUnmarkedAsAbsent]);

    const handleCopy = async (includeNames) => {
        const text = formatEndOfDayWhatsAppText(report, {
            classNameLabel,
            includeNames
        });
        const ok = await copyTextWithFallback(text);
        setCopyState(ok ? (includeNames ? 'full' : 'summary') : 'error');
        window.setTimeout(() => {
            setCopyState('');
        }, 2500);
    };

    const handlePrint = () => {
        if (typeof window !== 'undefined' && typeof window.print === 'function') {
            window.print();
        }
    };

    if (!isOpen) return null;

    const currentSessionData = activeTab === 'liturgy' || activeTab === 'service' || activeTab === 'tasbeha'
        ? report.sessions[activeTab]
        : null;

    const printDocument = (
        <div className="eod-print-root" dir="rtl">
            <div className="eod-print-header">
                <div className="eod-print-title-block">
                    <h1 className="eod-print-title">تقرير حضور وغياب نهاية اليوم</h1>
                    <p className="eod-print-subtitle">
                        الفصل: {classNameLabel}
                        {report.genderFilter === 'boys' ? ' • الأولاد' : report.genderFilter === 'girls' ? ' • البنات' : ' • الكل'}
                    </p>
                </div>
                <div className="eod-print-meta">
                    <div>
                        {report.mode === 'service_week'
                            ? `أسبوع الخدمة: الخميس ${report.weekRange.thursdayDate} — الجمعة ${report.weekRange.fridayDate}`
                            : `تاريخ التقرير: ${report.selectedDate}`}
                    </div>
                    {servantName && <div>إعداد الخادم: {servantName}</div>}
                    <div>تاريخ الطباعة: {formatLocalDate()}</div>
                </div>
            </div>

            <div className="eod-print-kpi-grid">
                <div className="eod-print-kpi-box">
                    <div className="eod-print-kpi-label">إجمالي المقيدين</div>
                    <div className="eod-print-kpi-val">{report.overall.totalRegistered}</div>
                </div>
                <div className="eod-print-kpi-box">
                    <div className="eod-print-kpi-label">حضر نشاط واحد+</div>
                    <div className="eod-print-kpi-val">{report.overall.attendedAny}</div>
                </div>
                <div className="eod-print-kpi-box">
                    <div className="eod-print-kpi-label">حضر الأنشطة الثلاثة</div>
                    <div className="eod-print-kpi-val">{report.overall.attendedAll}</div>
                </div>
                <div className="eod-print-kpi-box">
                    <div className="eod-print-kpi-label">غاب عن الكل</div>
                    <div className="eod-print-kpi-val">{report.overall.absentFromAll}</div>
                </div>
            </div>

            <table className="eod-print-table">
                <thead>
                    <tr>
                        <th>النشاط</th>
                        <th>الحاضرون</th>
                        <th>النسبة</th>
                        <th>الغائبون</th>
                        <th>أولاد (حضر / غاب)</th>
                        <th>بنات (حضر / غاب)</th>
                    </tr>
                </thead>
                <tbody>
                    {SESSION_CARD_CONFIG.map(cfg => {
                        const s = report.sessions[cfg.key];
                        return (
                            <tr key={cfg.key}>
                                <td><strong>{cfg.label}</strong></td>
                                <td>{s.counts.present} / {s.counts.total}</td>
                                <td>{s.counts.pct}%</td>
                                <td>{s.counts.absent}</td>
                                <td>{s.counts.boysPresent} / {s.counts.boysAbsent}</td>
                                <td>{s.counts.girlsPresent} / {s.counts.girlsAbsent}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>

            {SESSION_CARD_CONFIG.map(cfg => {
                const s = report.sessions[cfg.key];
                return (
                    <section key={cfg.key} className="eod-print-section">
                        <h2 className="eod-print-section-title">
                            {cfg.label} — الحاضرون ({s.present.length}) | الغائبون ({s.absent.length})
                        </h2>
                        <div className="eod-print-two-col">
                            <div>
                                <h3 className="eod-print-col-title">الحاضرون ({s.present.length})</h3>
                                {s.present.length === 0 ? (
                                    <p className="eod-print-empty">لا يوجد حاضرون مسجلون.</p>
                                ) : (
                                    <ol className="eod-print-list">
                                        {s.present.map((item, idx) => (
                                            <li key={item.child.id}>
                                                {idx + 1}. {item.child.name || 'بدون اسم'}
                                                {item.isThursdayCarryover ? ' (الخميس)' : ''}
                                                {item.isLate ? ' (متأخر)' : ''}
                                            </li>
                                        ))}
                                    </ol>
                                )}
                            </div>
                            <div>
                                <h3 className="eod-print-col-title">الغائبون ({s.absent.length})</h3>
                                {s.absent.length === 0 ? (
                                    <p className="eod-print-empty">لا يوجد غائبون.</p>
                                ) : (
                                    <ol className="eod-print-list">
                                        {s.absent.map((item, idx) => {
                                            const meta = getSubStatusMeta(item.subStatus);
                                            return (
                                                <li key={item.child.id}>
                                                    {idx + 1}. {item.child.name || 'بدون اسم'} ({meta.label})
                                                </li>
                                            );
                                        })}
                                    </ol>
                                )}
                            </div>
                        </div>
                    </section>
                );
            })}

            <section className="eod-print-section">
                <h2 className="eod-print-section-title">
                    الغائبون عن جميع الأنشطة — أولوية الافتقاد ({report.overall.absentFromAll})
                </h2>
                {report.overall.absentFromAllList.length === 0 ? (
                    <p className="eod-print-empty">لا يوجد غائبون عن جميع الأنشطة.</p>
                ) : (
                    <ol className="eod-print-list eod-print-list-cols">
                        {report.overall.absentFromAllList.map((child, idx) => {
                            const links = buildEgyptContactLinks(child);
                            return (
                                <li key={child.id}>
                                    {idx + 1}. {child.name || 'بدون اسم'}
                                    {links.phone ? ` — ${links.phone}` : ''}
                                </li>
                            );
                        })}
                    </ol>
                )}
            </section>
        </div>
    );

    return (
        <>
            <div
                className="no-print fixed inset-0 z-[110] bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
                dir="rtl"
                role="dialog"
                aria-modal="true"
                aria-label="تقرير حضور وغياب نهاية اليوم"
            >
                <div className="w-full max-w-4xl h-[94vh] sm:h-[90vh] bg-[#FAF3E3] rounded-t-[2rem] sm:rounded-[2rem] shadow-2xl border border-[#DFC48F] flex flex-col overflow-hidden">
                    {/* Header */}
                    <div
                        className="px-4 py-3.5 sm:px-6 sm:py-4 text-white flex items-center justify-between gap-3 shrink-0 border-b border-amber-400/35"
                        style={{ background: 'linear-gradient(135deg, #162447 0%, #1B2A59 70%, #8C621E 100%)' }}
                    >
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-2xl bg-white/15 border border-amber-300/40 flex items-center justify-center text-amber-200 shrink-0">
                                <FileSpreadsheet size={20} />
                            </div>
                            <div className="min-w-0">
                                <h2 className="font-calligraphic text-base sm:text-lg font-black text-amber-100 truncate">
                                    تقرير نهاية اليوم الشامل (الحاضرون والغائبون)
                                </h2>
                                <p className="text-[11px] font-bold text-amber-100/80 truncate">
                                    {classNameLabel}
                                    {' • '}
                                    {report.mode === 'service_week'
                                        ? `أسبوع الخدمة: الخميس ${report.weekRange.thursdayDate} — الجمعة ${report.weekRange.fridayDate}`
                                        : `يوم محدد: ${report.selectedDate}`}
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={handleClose}
                            aria-label="إغلاق التقرير"
                            className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-amber-100 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                        >
                            <X size={18} />
                        </button>
                    </div>

                    {/* Scrollable Body */}
                    <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 space-y-4">
                        {/* Controls Panel */}
                        <div className="bg-[#FFFDF7] rounded-3xl p-3.5 sm:p-4 border border-[#DFC48F]/80 shadow-xs space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                {/* Class Selector or Locked Badge */}
                                {canSwitchClass && classOptions.length > 0 ? (
                                    <div className="flex items-center gap-2 bg-[#FAF5E8] px-3 py-2 rounded-2xl border border-[#DFC48F]">
                                        <Users size={16} className="text-[#8C621E] shrink-0" />
                                        <select
                                            value={selectedClassKey}
                                            onChange={(e) => onClassChange && onClassChange(e.target.value)}
                                            className="flex-1 bg-transparent text-[#1B2A59] font-black text-xs outline-none"
                                        >
                                            {classOptions.map(opt => (
                                                <option key={opt.syncKey} value={opt.syncKey}>
                                                    {opt.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-2 bg-[#FAF5E8] px-3 py-2.5 rounded-2xl border border-[#DFC48F]">
                                        <Users size={16} className="text-[#8C621E] shrink-0" />
                                        <span className="text-xs font-black text-[#1B2A59] truncate">
                                            الفصل: {classNameLabel}
                                        </span>
                                    </div>
                                )}

                                {/* Date Picker */}
                                <div className="flex items-center gap-2 bg-[#FAF5E8] px-3 py-2 rounded-2xl border border-[#DFC48F]">
                                    <Calendar size={16} className="text-[#1B2A59] shrink-0" />
                                    <input
                                        type="date"
                                        value={effectiveDate}
                                        onChange={(e) => {
                                            if (e.target.value && onDateChange) {
                                                onDateChange(e.target.value);
                                            }
                                        }}
                                        className="flex-1 bg-transparent text-[#1B2A59] font-black text-xs outline-none"
                                    />
                                </div>
                            </div>

                            {/* Mode Toggle + Gender Filter */}
                            <div className="flex flex-col sm:flex-row gap-2.5">
                                <div className="flex-1 grid grid-cols-2 gap-1.5 bg-[#FAF5E8] p-1 rounded-2xl border border-[#DFC48F]">
                                    <button
                                        type="button"
                                        onClick={() => setModeChoice('service_week')}
                                        className={`py-2 px-2 rounded-xl text-[11px] font-black transition-all cursor-pointer ${
                                            report.mode === 'service_week'
                                                ? 'bg-[#1B2A59] text-amber-100 shadow-xs'
                                                : 'text-[#1B2A59]/75 hover:bg-white/70'
                                        }`}
                                    >
                                        أسبوع الخدمة (الخميس + الجمعة)
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setModeChoice('day')}
                                        className={`py-2 px-2 rounded-xl text-[11px] font-black transition-all cursor-pointer ${
                                            report.mode === 'day'
                                                ? 'bg-[#1B2A59] text-amber-100 shadow-xs'
                                                : 'text-[#1B2A59]/75 hover:bg-white/70'
                                        }`}
                                    >
                                        يوم محدد
                                    </button>
                                </div>

                                <div className="grid grid-cols-3 gap-1.5 bg-[#FAF5E8] p-1 rounded-2xl border border-[#DFC48F] sm:w-56">
                                    {[
                                        { id: 'all', label: 'الكل' },
                                        { id: 'boys', label: 'الأولاد' },
                                        { id: 'girls', label: 'البنات' }
                                    ].map(g => (
                                        <button
                                            key={g.id}
                                            type="button"
                                            onClick={() => setGenderFilter(g.id)}
                                            className={`py-2 px-2 rounded-xl text-[11px] font-black transition-all cursor-pointer ${
                                                genderFilter === g.id
                                                    ? 'bg-[#C8942E] text-white shadow-xs'
                                                    : 'text-[#1B2A59]/75 hover:bg-white/70'
                                            }`}
                                        >
                                            {g.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Include Unmarked Toggle */}
                            <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer select-none">
                                <span className="text-xs font-black text-[#1B2A59]">
                                    اعتبار غير المسجلين ضمن الغائبين
                                </span>
                                <input
                                    type="checkbox"
                                    checked={includeUnmarkedAsAbsent}
                                    onChange={(e) => setIncludeUnmarkedAsAbsent(e.target.checked)}
                                    className="w-4 h-4 accent-[#1B2A59] rounded cursor-pointer"
                                />
                            </label>
                        </div>

                        {/* Executive Strip */}
                        <div className="grid grid-cols-3 gap-2.5">
                            <div className="bg-[#FFFDF7] rounded-2xl p-3 border border-[#DFC48F] text-center shadow-xs">
                                <p className="text-[11px] font-black text-slate-600">إجمالي المقيدين</p>
                                <p className="text-xl font-black text-[#1B2A59] tabular-nums mt-0.5">
                                    {report.overall.totalRegistered}
                                </p>
                            </div>
                            <div className="bg-emerald-50/90 rounded-2xl p-3 border border-emerald-200 text-center shadow-xs">
                                <p className="text-[11px] font-black text-emerald-800">حضر نشاط واحد+</p>
                                <p className="text-xl font-black text-emerald-700 tabular-nums mt-0.5">
                                    {report.overall.attendedAny}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setActiveTab('absentAll')}
                                className="bg-rose-50/90 hover:bg-rose-100/80 rounded-2xl p-3 border border-rose-200 text-center shadow-xs transition-colors cursor-pointer"
                            >
                                <p className="text-[11px] font-black text-rose-800">غاب عن الكل</p>
                                <p className="text-xl font-black text-rose-700 tabular-nums mt-0.5">
                                    {report.overall.absentFromAll}
                                </p>
                            </button>
                        </div>

                        {/* Top 3 KPI Summary Cards */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {SESSION_CARD_CONFIG.map(cfg => {
                                const Icon = cfg.icon;
                                const s = report.sessions[cfg.key];
                                const isSelected = activeTab === cfg.key;
                                return (
                                    <button
                                        key={cfg.key}
                                        type="button"
                                        onClick={() => setActiveTab(cfg.key)}
                                        className={`text-right rounded-3xl p-4 border transition-all cursor-pointer shadow-xs ${cfg.accentBg} ${
                                            isSelected ? 'ring-2 ring-[#C8942E] border-[#C8942E]' : cfg.accentBorder
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-2 mb-2.5">
                                            <span className={`text-sm font-black flex items-center gap-1.5 ${cfg.accentText}`}>
                                                <Icon size={16} />
                                                {cfg.label}
                                            </span>
                                            <span className={`text-[11px] font-black px-2 py-0.5 rounded-full tabular-nums ${cfg.pillBg}`}>
                                                {s.counts.pct}%
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between text-xs font-black mb-2 tabular-nums">
                                            <span className="text-emerald-800">حاضر: {s.counts.present}</span>
                                            <span className="text-rose-700">غائب: {s.counts.absent}</span>
                                        </div>
                                        <div className="w-full h-2 bg-white/80 rounded-full overflow-hidden border border-black/5">
                                            <div
                                                className={`h-full rounded-full transition-all duration-300 ${cfg.barBg}`}
                                                style={{ width: `${s.counts.pct}%` }}
                                            />
                                        </div>
                                    </button>
                                );
                            })}
                        </div>

                        {/* Navigation Tabs */}
                        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                            {[
                                { id: 'summary', label: 'ملخص شامل' },
                                { id: 'liturgy', label: `القداس (${report.sessions.liturgy.counts.present})` },
                                { id: 'service', label: `الخدمة (${report.sessions.service.counts.present})` },
                                { id: 'tasbeha', label: `التسبحة (${report.sessions.tasbeha.counts.present})` },
                                { id: 'absentAll', label: `غابوا عن الكل (${report.overall.absentFromAll})` }
                            ].map(tab => (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setActiveTab(tab.id)}
                                    className={`px-3.5 py-2 rounded-2xl text-xs font-black whitespace-nowrap transition-all cursor-pointer border ${
                                        activeTab === tab.id
                                            ? 'bg-[#1B2A59] text-amber-100 border-[#1B2A59] shadow-xs'
                                            : 'bg-[#FFFDF7] text-[#1B2A59] border-[#DFC48F] hover:bg-[#FAF5E8]'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>

                        {/* TAB: Summary */}
                        {activeTab === 'summary' && (
                            <div className="space-y-4">
                                <div className="bg-[#FFFDF7] rounded-3xl p-4 border border-[#DFC48F] shadow-xs">
                                    <h3 className="text-sm font-black text-[#1B2A59] mb-3 flex items-center gap-1.5">
                                        <ClipboardList size={16} className="text-[#C8942E]" />
                                        ملخص الأنشطة حسب النوع
                                    </h3>
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-xs">
                                            <thead>
                                                <tr className="border-b border-[#DFC48F] text-[#6E5329]">
                                                    <th className="py-2 px-2 text-right font-black">النشاط</th>
                                                    <th className="py-2 px-2 text-center font-black">حاضر</th>
                                                    <th className="py-2 px-2 text-center font-black">غائب</th>
                                                    <th className="py-2 px-2 text-center font-black">أولاد</th>
                                                    <th className="py-2 px-2 text-center font-black">بنات</th>
                                                    <th className="py-2 px-2 text-center font-black">النسبة</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-[#EFE0C2]">
                                                {SESSION_CARD_CONFIG.map(cfg => {
                                                    const c = report.sessions[cfg.key].counts;
                                                    return (
                                                        <tr key={cfg.key} className="hover:bg-[#FAF5E8]/60">
                                                            <td className="py-2.5 px-2 font-black text-[#1B2A59]">{cfg.label}</td>
                                                            <td className="py-2.5 px-2 text-center font-black text-emerald-700 tabular-nums">{c.present}</td>
                                                            <td className="py-2.5 px-2 text-center font-black text-rose-700 tabular-nums">{c.absent}</td>
                                                            <td className="py-2.5 px-2 text-center font-bold text-slate-700 tabular-nums">{c.boysPresent} / {c.boysPresent + c.boysAbsent}</td>
                                                            <td className="py-2.5 px-2 text-center font-bold text-slate-700 tabular-nums">{c.girlsPresent} / {c.girlsPresent + c.girlsAbsent}</td>
                                                            <td className="py-2.5 px-2 text-center font-black text-[#1B2A59] tabular-nums">{c.pct}%</td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>

                                {/* Top Pastoral Priority Preview */}
                                <div className="bg-[#FFFDF7] rounded-3xl p-4 border border-rose-200 shadow-xs space-y-3">
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 className="text-sm font-black text-rose-800 flex items-center gap-1.5">
                                            <AlertTriangle size={16} className="text-rose-600" />
                                            غابوا عن جميع الأنشطة ({report.overall.absentFromAll})
                                        </h3>
                                        {report.overall.absentFromAll > 5 && (
                                            <button
                                                type="button"
                                                onClick={() => setActiveTab('absentAll')}
                                                className="text-[11px] font-black text-[#1B2A59] underline cursor-pointer"
                                            >
                                                عرض القائمة كاملة
                                            </button>
                                        )}
                                    </div>
                                    {report.overall.absentFromAllList.length === 0 ? (
                                        <p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-2xl p-3 text-center">
                                            ممتاز — لا يوجد مخدومون غائبون عن جميع الأنشطة في هذا النطاق.
                                        </p>
                                    ) : (
                                        <div className="space-y-2">
                                            {report.overall.absentFromAllList.slice(0, 6).map((child, idx) => (
                                                <div
                                                    key={child.id}
                                                    className="flex items-center justify-between gap-2 bg-rose-50/60 border border-rose-100 rounded-2xl px-3 py-2.5"
                                                >
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        <span className="w-6 h-6 rounded-full bg-rose-200/80 text-rose-900 text-[11px] font-black flex items-center justify-center shrink-0 tabular-nums">
                                                            {idx + 1}
                                                        </span>
                                                        <span className="text-xs font-black text-slate-800 truncate">
                                                            {child.name || 'بدون اسم'}
                                                        </span>
                                                    </div>
                                                    <StudentContactActions child={child} />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* TAB: Single Session (Liturgy / Service / Tasbeha) */}
                        {currentSessionData && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {/* Present List */}
                                <div className="bg-[#FFFDF7] rounded-3xl p-4 border border-emerald-200 shadow-xs space-y-3">
                                    <div className="flex items-center justify-between border-b border-emerald-100 pb-2.5">
                                        <h3 className="text-sm font-black text-emerald-800 flex items-center gap-1.5">
                                            <UserCheck size={16} />
                                            الحاضرون (مين حضر) — {currentSessionData.present.length}
                                        </h3>
                                        <span className="text-[11px] font-black text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200 tabular-nums">
                                            {currentSessionData.counts.pct}%
                                        </span>
                                    </div>
                                    {currentSessionData.present.length === 0 ? (
                                        <p className="text-xs font-bold text-slate-400 text-center py-6">
                                            لا يوجد حاضرون مسجلون في {currentSessionData.label}.
                                        </p>
                                    ) : (
                                        <div className="space-y-2 max-h-[45vh] overflow-y-auto pl-1">
                                            {currentSessionData.present.map((item, idx) => (
                                                <div
                                                    key={item.child.id}
                                                    className="flex items-center justify-between gap-2 bg-emerald-50/50 border border-emerald-100 rounded-2xl px-3 py-2.5"
                                                >
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-[10px] font-black flex items-center justify-center shrink-0 tabular-nums">
                                                            {idx + 1}
                                                        </span>
                                                        <span className="text-xs font-black text-slate-800 truncate">
                                                            {item.child.name || 'بدون اسم'}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-1 shrink-0">
                                                        {item.isThursdayCarryover && (
                                                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200">
                                                                (الخميس)
                                                            </span>
                                                        )}
                                                        {item.isLate && (
                                                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 inline-flex items-center gap-0.5">
                                                                <Clock size={10} /> متأخر
                                                            </span>
                                                        )}
                                                        <CheckCircle2 size={14} className="text-emerald-600" />
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {/* Absent List */}
                                <div className="bg-[#FFFDF7] rounded-3xl p-4 border border-rose-200 shadow-xs space-y-3">
                                    <div className="flex items-center justify-between border-b border-rose-100 pb-2.5">
                                        <h3 className="text-sm font-black text-rose-800 flex items-center gap-1.5">
                                            <UserMinus size={16} />
                                            الغائبون (مين غاب) — {currentSessionData.absent.length}
                                        </h3>
                                        <span className="text-[10px] font-bold text-slate-500 tabular-nums">
                                            مسجل: {currentSessionData.counts.explicitAbsent} • معتذر: {currentSessionData.counts.excused} • لم يُسجل: {currentSessionData.counts.unmarked}
                                        </span>
                                    </div>
                                    {currentSessionData.absent.length === 0 ? (
                                        <p className="text-xs font-bold text-emerald-700 text-center py-6">
                                            لا يوجد غائبون في هذه القائمة.
                                        </p>
                                    ) : (
                                        <div className="space-y-2 max-h-[45vh] overflow-y-auto pl-1">
                                            {currentSessionData.absent.map((item, idx) => {
                                                const stMeta = getSubStatusMeta(item.subStatus);
                                                return (
                                                    <div
                                                        key={item.child.id}
                                                        className="flex flex-wrap items-center justify-between gap-2 bg-rose-50/40 border border-rose-100 rounded-2xl px-3 py-2.5"
                                                    >
                                                        <div className="flex items-center gap-2 min-w-0">
                                                            <span className="w-6 h-6 rounded-full bg-rose-100 text-rose-800 text-[10px] font-black flex items-center justify-center shrink-0 tabular-nums">
                                                                {idx + 1}
                                                            </span>
                                                            <div className="min-w-0">
                                                                <p className="text-xs font-black text-slate-800 truncate">
                                                                    {item.child.name || 'بدون اسم'}
                                                                </p>
                                                                <span className={`inline-block mt-0.5 text-[10px] font-black px-2 py-0.5 rounded-full border ${stMeta.cls}`}>
                                                                    {stMeta.label}
                                                                </span>
                                                            </div>
                                                        </div>
                                                        <StudentContactActions child={item.child} />
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}

                                    {/* When includeUnmarkedAsAbsent is false, still display unmarked count/list transparently */}
                                    {!includeUnmarkedAsAbsent && currentSessionData.unmarked.length > 0 && (
                                        <div className="pt-3 border-t border-slate-200 space-y-2">
                                            <p className="text-[11px] font-black text-slate-600">
                                                لم يُسجل بعد ({currentSessionData.unmarked.length}):
                                            </p>
                                            <div className="flex flex-wrap gap-1.5">
                                                {currentSessionData.unmarked.map(item => (
                                                    <span
                                                        key={item.child.id}
                                                        className="text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200 px-2.5 py-1 rounded-xl"
                                                    >
                                                        {item.child.name || 'بدون اسم'}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* TAB: Absent From All 3 Sessions */}
                        {activeTab === 'absentAll' && (
                            <div className="bg-[#FFFDF7] rounded-3xl p-4 border border-rose-200 shadow-xs space-y-3">
                                <div className="flex items-center justify-between border-b border-rose-100 pb-2.5">
                                    <h3 className="text-sm font-black text-rose-800 flex items-center gap-1.5">
                                        <AlertTriangle size={16} className="text-rose-600" />
                                        الغائبون عن جميع الأنشطة — أولوية الافتقاد ({report.overall.absentFromAll})
                                    </h3>
                                </div>
                                {report.overall.absentFromAllList.length === 0 ? (
                                    <p className="text-xs font-bold text-emerald-700 text-center py-8">
                                        جميع المخدومين حضروا نشاطاً واحداً على الأقل في هذا النطاق.
                                    </p>
                                ) : (
                                    <div className="space-y-2 max-h-[50vh] overflow-y-auto pl-1">
                                        {report.overall.absentFromAllList.map((child, idx) => {
                                            const links = buildEgyptContactLinks(child);
                                            return (
                                                <div
                                                    key={child.id}
                                                    className="flex flex-wrap items-center justify-between gap-2 bg-rose-50/50 border border-rose-100 rounded-2xl px-3.5 py-2.5"
                                                >
                                                    <div className="flex items-center gap-2.5 min-w-0">
                                                        <span className="w-6 h-6 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center shrink-0 tabular-nums">
                                                            {idx + 1}
                                                        </span>
                                                        <div className="min-w-0">
                                                            <p className="text-xs font-black text-slate-800 truncate">
                                                                {child.name || 'بدون اسم'}
                                                            </p>
                                                            {links.phone && (
                                                                <p className="text-[10px] font-bold text-slate-500 tabular-nums" dir="ltr">
                                                                    {links.phone}
                                                                </p>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        {links.telHref && (
                                                            <a
                                                                href={links.telHref}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black transition-colors"
                                                                title="اتصال هاتفي"
                                                            >
                                                                <Phone size={12} />
                                                                <span>اتصال</span>
                                                            </a>
                                                        )}
                                                        <StudentContactActions child={child} />
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Sticky Action Bar */}
                    <div className="px-4 py-3 sm:px-6 bg-[#FFFDF7] border-t border-[#DFC48F] shrink-0 space-y-2">
                        {copyState && (
                            <div className={`text-xs font-black px-3 py-1.5 rounded-xl text-center border ${
                                copyState === 'error'
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            }`}>
                                {copyState === 'full' && 'تم نسخ تقرير واتساب الشامل بالأسماء إلى الحافظة.'}
                                {copyState === 'summary' && 'تم نسخ ملخص الأرقام وقائمة الغائبين إلى الحافظة.'}
                                {copyState === 'error' && 'تعذر النسخ التلقائي — يرجى المحاولة مرة أخرى.'}
                            </div>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <button
                                type="button"
                                onClick={() => handleCopy(true)}
                                className="py-2.5 px-3 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                            >
                                {copyState === 'full' ? <Check size={15} /> : <Copy size={15} />}
                                <span>نسخ تقرير واتساب (شامل بالأسماء)</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => handleCopy(false)}
                                className="py-2.5 px-3 rounded-2xl bg-[#1B2A59] hover:bg-[#253875] text-amber-100 text-xs font-black flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                            >
                                {copyState === 'summary' ? <Check size={15} /> : <ClipboardList size={15} />}
                                <span>نسخ ملخص الأرقام + الغائبين</span>
                            </button>
                            <button
                                type="button"
                                onClick={handlePrint}
                                className="py-2.5 px-3 rounded-2xl bg-[#C8942E] hover:bg-[#b07f22] text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                            >
                                <Printer size={15} />
                                <span>طباعة التقرير (A4)</span>
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {typeof document !== 'undefined' ? createPortal(printDocument, document.body) : printDocument}
        </>
    );
}
