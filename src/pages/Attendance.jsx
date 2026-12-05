/* eslint-disable react-hooks/rules-of-hooks */
/* eslint-disable no-unused-vars */
import React, { useState, useMemo, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import {
    Search,
    Church,
    BookOpen,
    CheckCheck,
    X,
    MessageCircleWarning,
    History,
    UserMinus,
    UserCheck,
    Calendar,
    Music,
    CheckCircle2,
    XCircle,
    Circle,
    User,
    FileSpreadsheet
} from 'lucide-react';
import useAutoSync from '../hooks/useAutoSync';
import BottomNav from '../components/BottomNav';
import EndOfDayAttendanceReport from '../components/EndOfDayAttendanceReport';
import { handleImageError, getAvatarUrl } from '../utils/imageUtils';
import { getAllConfiguredOsras } from '../utils/nameUtils';
import { getActiveValidChildren } from '../utils/activeChildrenFilter';
import {
    formatLocalDate,
    addDaysLocal,
    getServiceWeekRange,
    getServiceWeekFriday,
    isThursday,
    isFriday
} from '../utils/serviceWeekUtils';

const isRecordPresent = (rec) => {
    if (!rec || rec.isDeleted || rec.deleted) return false;
    const st = String(rec.status || 'present').trim().toLowerCase();
    if (st === 'absent' || st === 'excused' || st === 'unmarked') return false;
    if (rec.present === false || rec.attended === false) return false;
    return true;
};

const SESSION_OPTIONS = [
    { id: 'service', type: 'service', label: 'الحصة / الخدمة الرئيسية' },
    { id: 'service_midweek', type: 'service', label: 'حصة إضافية (منتصف الأسبوع)' },
    { id: 'liturgy', type: 'liturgy', label: 'القداس الإلهي' },
    { id: 'tasbeha', type: 'tasbeha', label: 'التسبحة' }
];

export default function Attendance() {
    const { triggerAutoSync } = useAutoSync();
    const location = useLocation();
    const passedDate = location.state?.preselectedDate;

    const [activeFilter, setActiveFilter] = useState(sessionStorage.getItem('attendance_filter') || 'all');
    const [searchQuery, setSearchQuery] = useState(sessionStorage.getItem('attendance_search') || '');
    const [selectedSessionId, setSelectedSessionId] = useState(sessionStorage.getItem('attendance_session_id') || 'service');
    const [modalState, setModalState] = useState({ isOpen: false, type: null });
    const [isEodReportOpen, setIsEodReportOpen] = useState(false);

    useEffect(() => sessionStorage.setItem('attendance_filter', activeFilter), [activeFilter]);
    useEffect(() => sessionStorage.setItem('attendance_search', searchQuery), [searchQuery]);
    useEffect(() => sessionStorage.setItem('attendance_session_id', selectedSessionId), [selectedSessionId]);

    const todayLocal = useMemo(() => formatLocalDate(new Date()), []);

    const [selectedDate, setSelectedDate] = useState(() => {
        if (passedDate) return passedDate;
        const saved = sessionStorage.getItem('attendance_date');
        return saved || todayLocal;
    });

    useEffect(() => sessionStorage.setItem('attendance_date', selectedDate), [selectedDate]);

    const weekRange = useMemo(() => getServiceWeekRange(selectedDate), [selectedDate]);

    const activeSession = useMemo(
        () => SESSION_OPTIONS.find(s => s.id === selectedSessionId) || SESSION_OPTIONS[0],
        [selectedSessionId]
    );

    const handleDateChange = (e) => {
        const val = e.target.value;
        if (!val) return;
        setSelectedDate(val);
    };

    const handlePreviousWeek = () => {
        const prev = addDaysLocal(selectedDate, -7);
        if (prev) setSelectedDate(prev);
    };

    // Class scoping (supports single servant, stage admin, and master)
    const currentSyncKey = String(localStorage.getItem('currentSyncKey') || '').trim();
    const currentServant = useMemo(() => {
        try { return JSON.parse(localStorage.getItem('currentServant') || '{}'); } catch { return {}; }
    }, []);
    const isMaster = currentSyncKey === 'MASTER_ACCESS' || currentSyncKey === 'ADMIN_MODE';
    const isStageAdmin = currentSyncKey === 'STAGE_ADMIN' || currentServant.role === 'أمين مرحلة';
    const allowedClasses = useMemo(
        () => (Array.isArray(currentServant.allowedClasses) ? currentServant.allowedClasses : []),
        [currentServant]
    );

    const [allConfiguredOsras, setAllConfiguredOsras] = useState(() => getAllConfiguredOsras());
    useEffect(() => {
        const refreshSettings = () => setAllConfiguredOsras(getAllConfiguredOsras());
        window.addEventListener('appSettings-updated', refreshSettings);
        window.addEventListener('storage', refreshSettings);
        return () => {
            window.removeEventListener('appSettings-updated', refreshSettings);
            window.removeEventListener('storage', refreshSettings);
        };
    }, []);

    const [selectedClassKey, setSelectedClassKey] = useState(() => {
        const saved = String(sessionStorage.getItem('attendance_class_key') || '').trim();
        if (saved) return saved;
        if (isStageAdmin && allowedClasses.length > 0) return allowedClasses[0];
        if (isMaster && allConfiguredOsras.length > 0) return allConfiguredOsras[0].syncKey;
        return currentSyncKey;
    });

    useEffect(() => {
        if (selectedClassKey) sessionStorage.setItem('attendance_class_key', selectedClassKey);
    }, [selectedClassKey]);

    const effectiveClassKey = useMemo(() => {
        if (isMaster) return selectedClassKey || (allConfiguredOsras[0]?.syncKey || '');
        if (isStageAdmin) {
            return selectedClassKey && allowedClasses.includes(selectedClassKey)
                ? selectedClassKey
                : (allowedClasses[0] || '');
        }
        return currentSyncKey;
    }, [isMaster, isStageAdmin, selectedClassKey, allowedClasses, allConfiguredOsras, currentSyncKey]);

    // Load attendance across the active Service Week range (Thursday .. Wednesday)
    // so Thursday evening Tasbeha maps seamlessly onto Friday without mutating record.date.
    const attendanceRecords = useLiveQuery(
        () => db.attendance
            .where('date')
            .between(weekRange.startDate, weekRange.endDate, true, true)
            .toArray(),
        [weekRange.startDate, weekRange.endDate]
    ) || [];

    const classChildren = useLiveQuery(async () => {
        let kids = [];
        if (isMaster) {
            kids = effectiveClassKey && effectiveClassKey !== 'ALL_CHURCH'
                ? await db.children.where('syncKey').equals(effectiveClassKey).toArray()
                : await db.children.toArray();
            return getActiveValidChildren(kids, allConfiguredOsras, {
                syncKey: effectiveClassKey && effectiveClassKey !== 'ALL_CHURCH' ? effectiveClassKey : ''
            });
        } else if (isStageAdmin) {
            kids = effectiveClassKey ? await db.children.where('syncKey').equals(effectiveClassKey).toArray() : [];
            return getActiveValidChildren(kids, allConfiguredOsras, { syncKey: effectiveClassKey || '' });
        } else if (currentSyncKey) {
            kids = await db.children.where('syncKey').equals(currentSyncKey).toArray();
            return getActiveValidChildren(kids, allConfiguredOsras, { syncKey: currentSyncKey });
        }
        return [];
    }, [currentSyncKey, isMaster, isStageAdmin, effectiveClassKey, allowedClasses.join(','), allConfiguredOsras]) || [];

    const filteredChildren = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return classChildren.filter((c) => {
            if (activeFilter === 'boys' && c.gender === 'بنت') return false;
            if (activeFilter === 'girls' && c.gender !== 'بنت') return false;
            if (q && !String(c.name || '').toLowerCase().includes(q)) return false;
            return true;
        });
    }, [classChildren, activeFilter, searchQuery]);

    // Resolve matched record and 3-state status ('unmarked' | 'present' | 'absent') for (childId, sessionId)
    const getSessionMeta = (childId, sessionId = activeSession.id) => {
        const cid = String(childId);
        const activeChildRecs = attendanceRecords.filter(
            a => !a.isDeleted && !a.deleted && String(a.childId) === cid && String(a.sessionId || a.sessionKey || a.type) === sessionId
        );

        let rec = null;
        if (sessionId === 'tasbeha' && isFriday(selectedDate)) {
            const tasCandidates = activeChildRecs
                .filter(a => a.date === selectedDate || a.date === weekRange.thursdayDate)
                .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
            rec = tasCandidates.find(a => a.date === selectedDate && isRecordPresent(a))
                || tasCandidates.find(a => a.date === weekRange.thursdayDate && isRecordPresent(a))
                || tasCandidates.find(a => a.date === selectedDate)
                || tasCandidates[0]
                || null;
        } else {
            const dayCandidates = activeChildRecs
                .filter(a => a.date === selectedDate)
                .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
            rec = dayCandidates[0] || null;
        }

        if (!rec) {
            return { status: 'unmarked', record: null, isThursdayCarryover: false };
        }
        const st = String(rec.status || 'present').trim().toLowerCase();
        if (st === 'absent' || st === 'excused' || rec.present === false || rec.attended === false) {
            return { status: 'absent', record: rec, isThursdayCarryover: false };
        }
        if (st === 'unmarked') {
            return { status: 'unmarked', record: rec, isThursdayCarryover: false };
        }
        return {
            status: 'present',
            record: rec,
            isThursdayCarryover: sessionId === 'tasbeha' && isThursday(rec.date)
        };
    };

    const getSessionStatus = (childId, sessionId = activeSession.id) => {
        return getSessionMeta(childId, sessionId).status;
    };

    const sessionCounts = useMemo(() => {
        let present = 0;
        let absent = 0;
        let unmarked = 0;
        for (const c of filteredChildren) {
            const st = getSessionStatus(c.id, activeSession.id);
            if (st === 'present') present++;
            else if (st === 'absent') absent++;
            else unmarked++;
        }
        return { present, absent, unmarked };
    }, [filteredChildren, attendanceRecords, activeSession.id]);

    // Accurate per-activity present counts (NEVER counts absent/excused as present!)
    const liturgyCount = useMemo(
        () => filteredChildren.filter(c => getSessionStatus(c.id, 'liturgy') === 'present').length,
        [filteredChildren, attendanceRecords]
    );
    const serviceCount = useMemo(
        () => filteredChildren.filter(c => getSessionStatus(c.id, activeSession.type === 'service' ? activeSession.id : 'service') === 'present').length,
        [filteredChildren, attendanceRecords, activeSession]
    );
    const tasbehaCount = useMemo(
        () => filteredChildren.filter(c => getSessionStatus(c.id, 'tasbeha') === 'present').length,
        [filteredChildren, attendanceRecords]
    );

    const getReportData = () => {
        let list = [];
        if (modalState.type === 'absent') {
            list = filteredChildren.filter(c => getSessionStatus(c.id, activeSession.id) === 'absent');
        } else if (modalState.type === 'unmarked') {
            list = filteredChildren.filter(c => getSessionStatus(c.id, activeSession.id) === 'unmarked');
        } else if (modalState.type === 'service') {
            list = filteredChildren.filter(c => getSessionStatus(c.id, activeSession.type === 'service' ? activeSession.id : 'service') === 'present');
        } else if (modalState.type === 'liturgy') {
            list = filteredChildren.filter(c => getSessionStatus(c.id, 'liturgy') === 'present');
        } else if (modalState.type === 'tasbeha') {
            list = filteredChildren.filter(c => getSessionStatus(c.id, 'tasbeha') === 'present');
        }
        return {
            boys: list.filter(c => c.gender !== 'بنت'),
            girls: list.filter(c => c.gender === 'بنت')
        };
    };

    const { boys: reportBoys, girls: reportGirls } = modalState.isOpen ? getReportData() : { boys: [], girls: [] };

    const setAttendanceStatus = async (child, targetSession, nextStatus) => {
        try {
            const now = new Date().toISOString();
            const sessionObj = typeof targetSession === 'string'
                ? (SESSION_OPTIONS.find(s => s.id === targetSession) || { id: targetSession, type: targetSession, label: targetSession })
                : targetSession;

            // Strictly use child's real class syncKey — NEVER 'MASTER_ACCESS' / 'STAGE_ADMIN'!
            const syncKeyToUse = String(
                child.syncKey || (!['MASTER_ACCESS', 'ADMIN_MODE', 'STAGE_ADMIN'].includes(currentSyncKey) ? currentSyncKey : '')
            ).trim();
            if (!syncKeyToUse || ['MASTER_ACCESS', 'ADMIN_MODE', 'STAGE_ADMIN'].includes(syncKeyToUse)) {
                alert('تعذر تحديد فصل المخدوم لتسجيل الحضور.');
                return;
            }

            const serviceWeekId = getServiceWeekFriday(selectedDate);
            const activeWeekRange = getServiceWeekRange(selectedDate);

            // Fetch all records in the active Service Week (Thu..Wed) for week-aware streak & Thursday Tasbeha mapping
            const weekRecords = await db.attendance
                .where('date')
                .between(activeWeekRange.startDate, activeWeekRange.endDate, true, true)
                .toArray();
            const activeWeekRecordsForChild = weekRecords.filter(
                a => String(a.childId) === String(child.id) && !a.isDeleted && !a.deleted && a.type !== 'visitation' && a.sessionId !== 'visitation'
            );

            let currentRecord = activeWeekRecordsForChild.find(
                r => r.date === selectedDate && String(r.sessionId || r.sessionKey || r.type) === sessionObj.id
            );

            // When viewing Friday, toggling Tasbeha matches Thursday evening Tasbeha carryover record cleanly
            if (!currentRecord && sessionObj.id === 'tasbeha' && isFriday(selectedDate)) {
                currentRecord = activeWeekRecordsForChild.find(
                    r => r.date === activeWeekRange.thursdayDate && String(r.sessionId || r.sessionKey || r.type) === 'tasbeha'
                );
            }

            const currentStatus = currentRecord
                ? (isRecordPresent(currentRecord) ? 'present' : (String(currentRecord.status || 'unmarked').trim().toLowerCase()))
                : 'unmarked';

            const updates = { isDirty: true, updatedAt: now };
            const field = sessionObj.type === 'liturgy'
                ? 'last_liturgy'
                : sessionObj.type === 'tasbeha'
                    ? 'last_tasbeha'
                    : 'last_service';

            const otherWeekPresents = activeWeekRecordsForChild.filter(
                r => (!currentRecord || r.id !== currentRecord.id) && isRecordPresent(r)
            );

            if (currentRecord) {
                if (nextStatus === 'unmarked' || currentStatus === nextStatus) {
                    // Toggle back to neutral 'unmarked' state (never mutates historical date)
                    await db.attendance.update(currentRecord.id, { isDeleted: true, isDirty: true, updatedAt: now });
                    if (currentStatus === 'present') {
                        const matchedDate = currentRecord.date || selectedDate;
                        if (child[field] === matchedDate || child[field] === selectedDate) {
                            const fallbackSameType = otherWeekPresents.find(r => r.type === sessionObj.type);
                            updates[field] = fallbackSameType ? fallbackSameType.date : null;
                        }
                        if (otherWeekPresents.length === 0) updates.streak = Math.max((child.streak || 0) - 1, 0);
                    }
                } else {
                    const recordDate = currentRecord.date || selectedDate;
                    await db.attendance.update(currentRecord.id, {
                        status: nextStatus,
                        sessionId: sessionObj.id,
                        sessionKey: sessionObj.id,
                        sessionLabel: sessionObj.label,
                        syncKey: syncKeyToUse,
                        serviceWeekId: currentRecord.serviceWeekId || getServiceWeekFriday(recordDate),
                        isDirty: true,
                        updatedAt: now
                    });
                    if (nextStatus === 'present') {
                        if (!child[field] || recordDate >= child[field]) updates[field] = recordDate;
                        if (currentStatus !== 'present' && otherWeekPresents.length === 0) {
                            updates.streak = (child.streak || 0) + 1;
                        }
                    } else if (currentStatus === 'present') {
                        if (child[field] === recordDate || child[field] === selectedDate) {
                            const fallbackSameType = otherWeekPresents.find(r => r.type === sessionObj.type);
                            updates[field] = fallbackSameType ? fallbackSameType.date : null;
                        }
                        if (otherWeekPresents.length === 0) updates.streak = Math.max((child.streak || 0) - 1, 0);
                    }
                }
            } else if (nextStatus !== 'unmarked') {
                await db.attendance.add({
                    date: selectedDate,
                    serviceWeekId,
                    childId: child.id,
                    type: sessionObj.type,
                    sessionId: sessionObj.id,
                    sessionKey: sessionObj.id,
                    sessionLabel: sessionObj.label,
                    status: nextStatus,
                    syncKey: syncKeyToUse,
                    isDirty: true,
                    updatedAt: now,
                    isDeleted: false
                });
                if (nextStatus === 'present') {
                    if (!child[field] || selectedDate >= child[field]) updates[field] = selectedDate;
                    if (otherWeekPresents.length === 0) updates.streak = (child.streak || 0) + 1;
                }
            }

            await db.children.update(child.id, updates);
            triggerAutoSync();
        } catch (err) {
            alert('عطل في قاعدة البيانات: ' + err.message);
        }
    };

    const handleMarkRemainingAbsent = async () => {
        const unmarkedKids = filteredChildren.filter(c => getSessionStatus(c.id, activeSession.id) === 'unmarked');
        if (unmarkedKids.length === 0) {
            alert('تم تسجيل حالة جميع المخدومين بالفعل لهذه الجلسة.');
            return;
        }
        if (!window.confirm(`هل تريد تحديد الـ ${unmarkedKids.length} مخدوم غير المسجلين بعد كـ "غائب" في (${activeSession.label}) بتاريخ ${selectedDate}؟`)) {
            return;
        }
        for (const child of unmarkedKids) {
            await setAttendanceStatus(child, activeSession, 'absent');
        }
    };

    const cleanPhoneNumber = (phone) => {
        let clean = String(phone || '').replace(/\D/g, '');
        if (clean.startsWith('0')) clean = '2' + clean;
        else if (!clean.startsWith('20') && clean.length > 0) clean = '20' + clean;
        return clean;
    };

    const getTargetPhone = (child) => {
        if (child.whatsappTarget === 'child' && child.childPhone) return child.childPhone;
        if (child.whatsappTarget === 'father' && child.fatherPhone) return child.fatherPhone;
        if (child.whatsappTarget === 'mother' && child.motherPhone) return child.motherPhone;
        return child.childPhone || child.fatherPhone || child.motherPhone || child.phone;
    };

    const generateMissedMsg = (child) => {
        const title = child.gender === 'بنت' ? 'مخدومتنا' : 'مخدومنا';
        const namePart = child.name ? child.name.split(' ')[0] : 'يا مخدوم';
        const msg = `وحشتنا يا ${title} (${namePart})! مفتقدينك جداً يوم ${selectedDate} في (${activeSession.label})، مستنيينك المرة الجاية!`;
        const phone = cleanPhoneNumber(getTargetPhone(child));
        return {
            whatsapp: `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`,
            sms: `sms:${phone}?body=${encodeURIComponent(msg)}`
        };
    };

    const getArabicDateText = (dateString) => {
        try {
            const d = new Date(`${dateString}T12:00:00`);
            const days = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
            const dayName = days[d.getDay()];
            const dd = String(d.getDate()).padStart(2, '0');
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const yyyy = d.getFullYear();
            return `${dayName}، ${dd}/${mm}/${yyyy}`;
        } catch {
            return dateString;
        }
    };

    const selectableClasses = isMaster
        ? allConfiguredOsras
        : (isStageAdmin ? allConfiguredOsras.filter(o => allowedClasses.includes(o.syncKey)) : []);

    return (
        <div className="min-h-screen coptic-cream-surface pb-32 font-sans" dir="rtl">
            <header className="bg-[#FFFDF9]/95 backdrop-blur-md p-4 shadow-sm border-b border-[#DFC48F]/60 mb-5 rounded-b-[2rem]">
                <div className="max-w-4xl mx-auto space-y-3">
                    <div
                        className="text-amber-100 p-3.5 rounded-2xl shadow-md font-black text-xs sm:text-sm flex items-center justify-center gap-2 text-center border border-amber-400/35"
                        style={{ background: 'linear-gradient(135deg, #162447 0%, #1F3463 72%, #8C621E 100%)' }}
                    >
                        <Calendar size={16} className="text-amber-300 shrink-0" />
                        <span>تسجيل الحضور — {getArabicDateText(selectedDate)} ({activeSession.label})</span>
                    </div>

                    {/* Class switcher for Master / Stage Admin */}
                    {selectableClasses.length > 0 && (
                        <select
                            value={selectedClassKey}
                            onChange={(e) => setSelectedClassKey(e.target.value)}
                            className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 font-black text-xs text-slate-800"
                        >
                            {selectableClasses.map(o => (
                                <option key={o.syncKey} value={o.syncKey}>{o.name}</option>
                            ))}
                        </select>
                    )}

                    {/* Multi-Session Selector + Date Picker */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="flex items-center gap-2 bg-white p-2 rounded-2xl shadow-xs border border-slate-200">
                            <Calendar className="text-blue-600 w-5 h-5 mr-1 shrink-0" />
                            <input
                                type="date"
                                value={selectedDate}
                                onChange={handleDateChange}
                                className="flex-1 bg-slate-50 text-slate-800 font-bold py-2 px-3 rounded-xl outline-none border border-slate-200 text-sm"
                            />
                            <button
                                onClick={handlePreviousWeek}
                                className="bg-blue-50 text-blue-700 px-3 py-2 rounded-xl text-xs font-black hover:bg-blue-100 shrink-0 border border-blue-200"
                            >
                                الأسبوع الماضي
                            </button>
                        </div>

                        <div className="flex items-center gap-2 bg-white p-2 rounded-2xl shadow-xs border border-slate-200">
                            <BookOpen className="text-indigo-600 w-5 h-5 mr-1 shrink-0" />
                            <select
                                value={selectedSessionId}
                                onChange={(e) => setSelectedSessionId(e.target.value)}
                                className="flex-1 bg-slate-50 text-slate-800 font-black py-2 px-3 rounded-xl outline-none border border-slate-200 text-xs sm:text-sm"
                            >
                                {SESSION_OPTIONS.map(s => (
                                    <option key={s.id} value={s.id}>{s.label}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    <div className="relative">
                        <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input
                            type="text"
                            placeholder="ابحث عن مخدوم..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pr-10 pl-4 py-2.5 rounded-full bg-slate-100 text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                        />
                    </div>

                    <div className="flex gap-2 justify-center">
                        {[
                            { id: 'all', label: 'الكل' },
                            { id: 'boys', label: 'الأولاد' },
                            { id: 'girls', label: 'البنات' }
                        ].map(f => (
                            <button
                                key={f.id}
                                onClick={() => setActiveFilter(f.id)}
                                className={`flex-1 px-4 py-2 rounded-full text-xs font-black transition-all ${
                                    activeFilter === f.id ? 'bg-blue-700 text-white shadow-sm' : 'bg-slate-100 text-slate-600'
                                }`}
                            >
                                {f.label}
                            </button>
                        ))}
                    </div>
                </div>
            </header>

            <main className="px-4 max-w-4xl mx-auto">
                {/* 3-State Live Session Summary */}
                <div className="grid grid-cols-3 gap-2.5 mb-4">
                    <button
                        onClick={() => setModalState({ isOpen: true, type: activeSession.type })}
                        className="bg-emerald-50 p-3 rounded-2xl border border-emerald-200 flex flex-col items-center justify-center"
                    >
                        <span className="text-[11px] font-black text-emerald-800 flex items-center gap-1"><CheckCircle2 size={14} /> حاضر</span>
                        <span className="text-lg font-black text-emerald-700 mt-0.5">{sessionCounts.present}</span>
                    </button>
                    <button
                        onClick={() => setModalState({ isOpen: true, type: 'absent' })}
                        className="bg-rose-50 p-3 rounded-2xl border border-rose-200 flex flex-col items-center justify-center"
                    >
                        <span className="text-[11px] font-black text-rose-800 flex items-center gap-1"><XCircle size={14} /> غائب</span>
                        <span className="text-lg font-black text-rose-700 mt-0.5">{sessionCounts.absent}</span>
                    </button>
                    <button
                        onClick={() => setModalState({ isOpen: true, type: 'unmarked' })}
                        className="bg-slate-100 p-3 rounded-2xl border border-slate-200 flex flex-col items-center justify-center"
                    >
                        <span className="text-[11px] font-black text-slate-700 flex items-center gap-1"><Circle size={13} /> لم يُسجل بعد</span>
                        <span className="text-lg font-black text-slate-700 mt-0.5">{sessionCounts.unmarked}</span>
                    </button>
                </div>

                {/* Activity Report Triggers + Mark Remaining Absent */}
                <div className="bg-white border border-slate-200 p-4 rounded-3xl mb-5 shadow-xs space-y-3">
                    <div className="flex flex-wrap justify-between items-center gap-2">
                        <h3 className="text-xs sm:text-sm font-black text-slate-800 flex items-center gap-1.5">
                            <History size={16} className="text-indigo-600" /> تقارير يوم ({selectedDate})
                        </h3>
                        <div className="flex flex-wrap items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => setIsEodReportOpen(true)}
                                className="px-3 py-1.5 rounded-xl bg-[#1B2A59] hover:bg-[#253875] text-amber-100 border border-[#C8942E]/40 text-[11px] font-black flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
                            >
                                <FileSpreadsheet size={14} className="text-amber-300" />
                                <span>تقرير نهاية اليوم الشامل (الحاضرون والغائبون)</span>
                            </button>
                            {sessionCounts.unmarked > 0 && (
                                <button
                                    onClick={handleMarkRemainingAbsent}
                                    className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-black flex items-center gap-1 transition-all"
                                >
                                    <UserMinus size={14} /> تحديد الباقي كغائب ({sessionCounts.unmarked})
                                </button>
                            )}
                        </div>
                    </div>
                    {isThursday(selectedDate) && activeSession.id === 'tasbeha' && (
                        <div className="px-3 py-2 rounded-2xl bg-purple-50 border border-purple-200 text-purple-900 text-[11px] font-black flex items-center gap-1.5">
                            <Calendar size={14} className="text-purple-700 shrink-0" />
                            <span>تسبحة الخميس — تُحتسب تلقائياً ضمن أسبوع جمعة {weekRange.fridayDate}</span>
                        </div>
                    )}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <button onClick={() => setModalState({ isOpen: true, type: 'absent' })} className="bg-rose-700 text-white py-2.5 rounded-xl text-[11px] font-black flex items-center justify-center gap-1">
                            <UserMinus size={14} /> الغائبون ({sessionCounts.absent})
                        </button>
                        <button onClick={() => setModalState({ isOpen: true, type: 'service' })} className="bg-emerald-700 text-white py-2.5 rounded-xl text-[11px] font-black flex items-center justify-center gap-1">
                            <UserCheck size={14} /> الخدمة ({serviceCount})
                        </button>
                        <button onClick={() => setModalState({ isOpen: true, type: 'liturgy' })} className="bg-blue-700 text-white py-2.5 rounded-xl text-[11px] font-black flex items-center justify-center gap-1">
                            <Church size={14} /> القداس ({liturgyCount})
                        </button>
                        <button onClick={() => setModalState({ isOpen: true, type: 'tasbeha' })} className="bg-purple-700 text-white py-2.5 rounded-xl text-[11px] font-black flex items-center justify-center gap-1">
                            <Music size={14} /> التسبحة ({tasbehaCount})
                        </button>
                    </div>
                </div>

                {/* Neutral 3-State Student Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {filteredChildren.map(child => {
                        const activeMeta = getSessionMeta(child.id, activeSession.id);
                        const status = activeMeta.status;
                        const litPresent = getSessionStatus(child.id, 'liturgy') === 'present';
                        const tasMeta = getSessionMeta(child.id, 'tasbeha');
                        const tasPresent = tasMeta.status === 'present';

                        return (
                            <div key={child.id} className="bg-white rounded-3xl p-4 shadow-xs border border-slate-200 flex flex-col gap-3">
                                <div className="flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center overflow-hidden border border-slate-200 shrink-0">
                                            {child.profilePic ? (
                                                <img src={getAvatarUrl(child.profilePic)} alt={child.name || ''} onError={handleImageError} className="object-cover w-full h-full" />
                                            ) : (
                                                <User size={20} className="text-slate-400" />
                                            )}
                                        </div>
                                        <div className="min-w-0">
                                            <h3 className="font-black text-slate-800 text-sm truncate">{child.name || 'بدون اسم'}</h3>
                                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                                <span className={`text-[10px] px-2 py-0.5 rounded-full font-black ${
                                                    status === 'present'
                                                        ? 'bg-emerald-100 text-emerald-800'
                                                        : status === 'absent'
                                                            ? 'bg-rose-100 text-rose-800'
                                                            : 'bg-slate-100 text-slate-500'
                                                }`}>
                                                    {status === 'present' ? 'حاضر' : status === 'absent' ? 'غائب' : 'لم يُسجل بعد'}
                                                </span>
                                                {activeMeta.isThursdayCarryover && (
                                                    <span className="text-[10px] px-2 py-0.5 rounded-full font-black bg-purple-100 text-purple-800 border border-purple-200">
                                                        (الخميس)
                                                    </span>
                                                )}
                                                <span className="text-[10px] font-bold text-slate-400">مواظبة: {child.streak || 0}</span>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* Neutral 3-State Controls for Selected Session */}
                                <div className="grid grid-cols-3 gap-2">
                                    <button
                                        onClick={() => setAttendanceStatus(child, activeSession, 'present')}
                                        className={`py-2.5 rounded-xl font-black text-xs flex items-center justify-center gap-1 transition-all ${
                                            status === 'present'
                                                ? 'bg-emerald-600 text-white shadow-sm'
                                                : 'bg-slate-50 text-slate-600 border border-slate-200 hover:bg-emerald-50'
                                        }`}
                                    >
                                        <CheckCircle2 size={14} /> حاضر
                                    </button>
                                    <button
                                        onClick={() => setAttendanceStatus(child, activeSession, 'absent')}
                                        className={`py-2.5 rounded-xl font-black text-xs flex items-center justify-center gap-1 transition-all ${
                                            status === 'absent'
                                                ? 'bg-rose-600 text-white shadow-sm'
                                                : 'bg-slate-50 text-slate-600 border border-slate-200 hover:bg-rose-50'
                                        }`}
                                    >
                                        <XCircle size={14} /> غائب
                                    </button>
                                    <button
                                        onClick={() => setAttendanceStatus(child, activeSession, 'unmarked')}
                                        className={`py-2.5 rounded-xl font-black text-[11px] flex items-center justify-center gap-1 transition-all ${
                                            status === 'unmarked'
                                                ? 'bg-slate-700 text-white shadow-sm'
                                                : 'bg-slate-50 text-slate-500 border border-slate-200 hover:bg-slate-100'
                                        }`}
                                    >
                                        <Circle size={12} /> لم يُسجل
                                    </button>
                                </div>

                                {/* Quick Liturgy & Tasbeha Toggles */}
                                {activeSession.type === 'service' && (
                                    <div className="flex gap-2 pt-1 border-t border-slate-100">
                                        <button
                                            onClick={() => setAttendanceStatus(child, 'liturgy', litPresent ? 'unmarked' : 'present')}
                                            className={`flex-1 py-2 rounded-xl font-black text-[11px] flex items-center justify-center gap-1 transition-colors ${
                                                litPresent ? 'bg-blue-600 text-white' : 'bg-slate-50 text-slate-500 hover:bg-slate-100'
                                            }`}
                                        >
                                            <Church size={13} /> القداس
                                        </button>
                                        <button
                                            onClick={() => setAttendanceStatus(child, 'tasbeha', tasPresent ? 'unmarked' : 'present')}
                                            className={`flex-1 py-2 rounded-xl font-black text-[11px] flex items-center justify-center gap-1 transition-colors ${
                                                tasPresent ? 'bg-purple-600 text-white' : 'bg-slate-50 text-slate-500 hover:bg-slate-100'
                                            }`}
                                        >
                                            <Music size={13} />
                                            <span>التسبحة{tasMeta.isThursdayCarryover ? ' (الخميس)' : ''}</span>
                                        </button>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>

                <button
                    type="button"
                    onClick={() => setIsEodReportOpen(true)}
                    className="w-full mt-8 py-4 rounded-full text-amber-100 font-black flex items-center justify-center gap-2 shadow-lg active:scale-95 transition-all border border-amber-400/40 cursor-pointer"
                    style={{ background: 'linear-gradient(135deg, #162447 0%, #1B2A59 72%, #8C621E 100%)' }}
                >
                    <CheckCheck size={20} className="text-amber-300" />
                    <span>تقرير نهاية اليوم الشامل (الحاضرون والغائبون)</span>
                </button>
            </main>

            {modalState.isOpen && (
                <div className="fixed inset-0 z-100 flex items-end md:items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
                    <div className="bg-white w-full max-w-md rounded-4xl p-6 shadow-2xl">
                        <div className="flex justify-between items-center mb-5 border-b border-slate-100 pb-4">
                            <h2 className="text-base font-black flex items-center gap-2 text-slate-800">
                                {modalState.type === 'absent' && <><UserMinus size={18} className="text-rose-600" /> الغائبون ({reportBoys.length + reportGirls.length})</>}
                                {modalState.type === 'unmarked' && <><Circle size={18} className="text-slate-600" /> لم يُسجل بعد ({reportBoys.length + reportGirls.length})</>}
                                {modalState.type === 'service' && <><BookOpen size={18} className="text-emerald-600" /> حضور الخدمة ({reportBoys.length + reportGirls.length})</>}
                                {modalState.type === 'liturgy' && <><Church size={18} className="text-blue-600" /> حضور القداس ({reportBoys.length + reportGirls.length})</>}
                                {modalState.type === 'tasbeha' && <><Music size={18} className="text-purple-600" /> حضور التسبحة ({reportBoys.length + reportGirls.length})</>}
                            </h2>
                            <button onClick={() => setModalState({ isOpen: false, type: null })} aria-label="إغلاق" className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:bg-slate-200">
                                <X size={16} />
                            </button>
                        </div>

                        <div className="max-h-[60vh] overflow-y-auto space-y-4">
                            {[
                                { label: 'الأولاد', list: reportBoys, badge: 'bg-blue-50 text-blue-700' },
                                { label: 'البنات', list: reportGirls, badge: 'bg-pink-50 text-pink-700' }
                            ].map(group => group.list.length > 0 && (
                                <div key={group.label}>
                                    <h3 className={`${group.badge} font-black text-xs py-1.5 px-3 rounded-lg mb-2 inline-block`}>
                                        {group.label} ({group.list.length})
                                    </h3>
                                    <div className="space-y-2">
                                        {group.list.map(child => (
                                            <div key={child.id} className="flex justify-between items-center bg-white p-3 rounded-2xl border border-slate-200">
                                                <span className="font-black text-xs text-slate-700">{child.name || 'بدون اسم'}</span>
                                                {(modalState.type === 'absent' || modalState.type === 'unmarked') && (
                                                    <div className="flex gap-1">
                                                        <a href={generateMissedMsg(child).whatsapp} target="_blank" rel="noreferrer" className="bg-emerald-700 text-white px-2.5 py-1.5 rounded-lg text-[10px] font-black flex items-center gap-1">
                                                            <MessageCircleWarning size={12} /> واتساب
                                                        </a>
                                                        <a href={generateMissedMsg(child).sms} className="bg-blue-600 text-white px-2.5 py-1.5 rounded-lg text-[10px] font-black">
                                                            رسالة
                                                        </a>
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))}

                            {reportBoys.length === 0 && reportGirls.length === 0 && (
                                <div className="text-center py-8 text-slate-400 font-bold text-sm">لا توجد بيانات في هذه القائمة.</div>
                            )}
                        </div>
                    </div>
                </div>
            )}
            <EndOfDayAttendanceReport
                isOpen={isEodReportOpen}
                onClose={() => setIsEodReportOpen(false)}
                selectedDate={selectedDate}
                onDateChange={setSelectedDate}
                classOptions={selectableClasses}
                selectedClassKey={effectiveClassKey}
                onClassChange={setSelectedClassKey}
                canSwitchClass={selectableClasses.length > 0}
                students={classChildren}
                attendanceRecords={attendanceRecords}
                servantName={currentServant?.name || ''}
            />
            <BottomNav />
        </div>
    );
}
