import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { QRCodeCanvas } from 'qrcode.react';
import {
    LogOut, Award, CheckCheck, Music, UserCircle, Crown, Church,
    Calendar, Trophy, Sparkles, ShieldCheck, CheckCircle2, XCircle
} from 'lucide-react';
import { firestore } from '../db/firebase';
import { doc, collection, onSnapshot } from 'firebase/firestore';
import { db } from '../db/database';
import { decryptData } from '../encryption';
import { TENANT_CONFIG, getActiveLogoUrl } from '../config/tenantConfig';
import { handleImageError, getAvatarUrl } from '../utils/imageUtils';
import { resolveChildClassInfo } from '../utils/nameUtils';
import { formatLocalDate } from '../utils/serviceWeekUtils';

function getDistinctionBadge(grade, maxGrade) {
    if (!maxGrade || grade === null || grade === undefined) {
        return { label: 'تم الرصد', cls: 'bg-amber-100 text-amber-800 border-amber-200', pct: 0 };
    }
    const pct = Math.min(100, Math.round((Number(grade) / Number(maxGrade)) * 100));
    if (pct >= 85) return { label: 'امتياز', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200', pct };
    if (pct >= 70) return { label: 'جيد جداً', cls: 'bg-indigo-100 text-[#1B2A59] border-indigo-200', pct };
    if (pct >= 50) return { label: 'جيد', cls: 'bg-amber-100 text-amber-800 border-amber-200', pct };
    if (pct >= 40) return { label: 'مقبول', cls: 'bg-sky-100 text-sky-800 border-sky-200', pct };
    return { label: 'يحتاج متابعة', cls: 'bg-rose-100 text-rose-700 border-rose-200', pct };
}

function isAttendancePresent(rec) {
    if (!rec || rec.isDeleted || rec.deleted) return false;
    const st = String(rec.status || '').trim().toLowerCase();
    if (st === 'absent' || st === 'excused' || st === 'unmarked') return false;
    if (rec.present === false || rec.attended === false) return false;
    return true;
}

function isAttendanceExplicitAbsent(rec) {
    if (!rec || rec.isDeleted || rec.deleted) return false;
    const st = String(rec.status || '').trim().toLowerCase();
    return st === 'absent';
}

function getSessionArabicLabel(rec) {
    const sid = String(rec.sessionId || rec.sessionKey || rec.type || '').trim().toLowerCase();
    if (sid === 'service_midweek') return 'حصة إضافية';
    if (sid === 'liturgy' || rec.type === 'liturgy') return 'القداس الإلهي';
    if (sid === 'tasbeha' || rec.type === 'tasbeha') return 'التسبحة';
    return 'الخدمة / الحصة';
}

export default function ParentDashboard() {
    const navigate = useNavigate();
    const childId = localStorage.getItem('parentChildId');
    const childName = localStorage.getItem('parentChildName');
    const syncKey = localStorage.getItem('parentSyncKey');
    const className = localStorage.getItem('parentClassName');

    const [childInfo, setChildInfo] = useState(null);
    const [attendance, setAttendance] = useState([]);
    const [grades, setGrades] = useState([]);
    const [events, setEvents] = useState([]);

    useEffect(() => {
        if (!childId) {
            navigate('/parent-login', { replace: true });
        }
    }, [childId, navigate]);

    // Instant Dexie fallback for offline rendering
    useEffect(() => {
        if (!childId) return;
        const loadLocal = async () => {
            try {
                const targetIdStr = String(childId).trim();
                const localChild = await db.children.get(targetIdStr);
                if (localChild) setChildInfo(prev => prev || localChild);

                const localAtt = await db.attendance.where('childId').equals(targetIdStr).toArray();
                if (localAtt?.length > 0) {
                    setAttendance(prev => (prev.length === 0 ? localAtt : prev));
                }

                const localGrades = await db.grades.where('childId').equals(targetIdStr).toArray();
                if (localGrades?.length > 0) {
                    setGrades(prev => (prev.length === 0
                        ? localGrades
                            .filter(g => !g.isDeleted)
                            .map(g => ({
                                examId: g.examId,
                                examName: g.examName || 'امتحان',
                                date: g.date || '',
                                grade: g.grade,
                                maxGrade: g.maxGrade || 10
                            }))
                        : prev));
                }

                const localEvents = await db.events.toArray();
                if (localEvents?.length > 0) {
                    const todayStr = formatLocalDate();
                    const relevant = localEvents
                        .filter(ev => !ev.isDeleted && (ev.isGlobal || ev.syncKey === 'global' || ev.syncKey === syncKey) && (!ev.date || ev.date >= todayStr))
                        .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
                    setEvents(prev => (prev.length === 0 ? relevant : prev));
                }
            } catch (err) {
                console.warn('[ParentDashboard] Local fallback warning:', err?.message);
            }
        };
        loadLocal();
    }, [childId, syncKey]);

    // Live Firestore listeners (read-only)
    useEffect(() => {
        if (!childId || !syncKey) return;

        const targetIdStr = String(childId).trim();

        const childRef = doc(firestore, 'Osras', syncKey, 'children', targetIdStr);
        const unsubscribeChild = onSnapshot(childRef, (docSnap) => {
            if (docSnap.exists()) {
                const data = docSnap.data();
                const decrypted = data?.payload ? decryptData(data.payload) : data;
                if (decrypted) setChildInfo(decrypted);
            }
        }, (err) => console.warn('[ParentDashboard] Child listener warning:', err?.message));

        const attendanceRef = collection(firestore, 'Osras', syncKey, 'attendance');
        const unsubscribeAttendance = onSnapshot(attendanceRef, (querySnapshot) => {
            const list = [];
            querySnapshot.forEach(docSnap => {
                const data = docSnap.data();
                if (!data) return;
                const decrypted = data.payload ? decryptData(data.payload) : data;
                if (!decrypted) return;
                const recChildId = String(decrypted.childId || '').trim();
                if (recChildId === targetIdStr) {
                    list.push({ id: docSnap.id, ...decrypted });
                }
            });
            setAttendance(list);
        }, (err) => console.warn('[ParentDashboard] Attendance listener warning:', err?.message));

        // Class + Global Events
        const classEventsRef = collection(firestore, 'Osras', syncKey, 'events');
        const globalEventsRef = collection(firestore, 'Events');
        let classEvs = [];
        let globalEvs = [];

        const mergeEvents = () => {
            const todayStr = formatLocalDate();
            const byId = new Map();
            for (const ev of [...globalEvs, ...classEvs]) {
                if (!ev || ev.isDeleted) continue;
                if (ev.date && String(ev.date) < todayStr) continue;
                byId.set(String(ev.id), ev);
            }
            setEvents(Array.from(byId.values()).sort((a, b) => String(a.date || '').localeCompare(String(b.date || ''))));
        };

        const unsubClassEvents = onSnapshot(classEventsRef, (snap) => {
            classEvs = [];
            snap.forEach(d => {
                const raw = d.data();
                const dec = raw?.payload ? decryptData(raw.payload) : raw;
                if (dec) classEvs.push({ id: d.id, ...dec });
            });
            mergeEvents();
        }, () => {});

        const unsubGlobalEvents = onSnapshot(globalEventsRef, (snap) => {
            globalEvs = [];
            snap.forEach(d => {
                const raw = d.data();
                const dec = raw?.payload ? decryptData(raw.payload) : raw;
                if (dec) globalEvs.push({ id: d.id, isGlobal: true, ...dec });
            });
            mergeEvents();
        }, () => {});

        return () => {
            unsubscribeChild();
            unsubscribeAttendance();
            unsubClassEvents();
            unsubGlobalEvents();
        };
    }, [childId, syncKey]);

    // Real-time listener for exams and grades
    useEffect(() => {
        if (!childId || !syncKey) return;

        const examsRef = collection(firestore, 'Osras', syncKey, 'exams');
        let activeGradeUnsubs = {};
        const gradesMap = {};

        const unsubscribeExams = onSnapshot(examsRef, (examsSnapshot) => {
            const examsList = [];
            const nextUnsubs = {};

            const updateGradesState = () => {
                const combined = examsList
                    .map(exam => {
                        const gradeObj = gradesMap[exam.id];
                        return {
                            examId: exam.id,
                            examName: exam.examName || 'امتحان',
                            date: exam.date || '',
                            grade: gradeObj ? gradeObj.grade : null,
                            maxGrade: exam.maxGrade || 10
                        };
                    })
                    .filter(g => g.grade !== null && g.grade !== '')
                    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
                setGrades(combined);
            };

            examsSnapshot.forEach(examDoc => {
                const examData = examDoc.data();
                const examId = examDoc.id;
                examsList.push({ id: examId, ...examData });

                if (activeGradeUnsubs[examId]) {
                    nextUnsubs[examId] = activeGradeUnsubs[examId];
                    delete activeGradeUnsubs[examId];
                } else {
                    const gradeDocRef = doc(firestore, 'Osras', syncKey, 'exams', examId, 'grades', String(childId));
                    nextUnsubs[examId] = onSnapshot(gradeDocRef, (gSnap) => {
                        if (gSnap.exists()) {
                            const gData = gSnap.data();
                            const dec = gData?.payload ? decryptData(gData.payload) : gData;
                            if (dec && !dec.isDeleted) gradesMap[examId] = dec;
                            else delete gradesMap[examId];
                        } else {
                            delete gradesMap[examId];
                        }
                        updateGradesState();
                    }, () => {});
                }
            });

            Object.values(activeGradeUnsubs).forEach(unsub => unsub());
            activeGradeUnsubs = nextUnsubs;

            if (examsSnapshot.empty) setGrades([]);
            else updateGradesState();
        }, () => {});

        return () => {
            unsubscribeExams();
            Object.values(activeGradeUnsubs).forEach(unsub => unsub());
        };
    }, [childId, syncKey]);

    const handleLogout = () => {
        localStorage.removeItem('parentChildId');
        localStorage.removeItem('parentChildName');
        localStorage.removeItem('parentSyncKey');
        localStorage.removeItem('parentClassName');
        navigate('/parent-login', { replace: true });
    };

    // Deduplicated multi-session attendance events (zero false absences, excludes unmarked & visitation)
    const dedupedAttendance = useMemo(() => {
        const bySession = new Map();
        for (const a of (attendance || [])) {
            if (!a || !a.date || a.type === 'visitation' || a.sessionId === 'visitation') continue;
            const dStr = String(a.date).split('T')[0];
            const sKey = String(a.sessionId || a.sessionKey || a.type || 'service').trim();
            const key = `${dStr}::${sKey}`;
            const prev = bySession.get(key);
            const tNew = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
            const tOld = prev?.updatedAt ? new Date(prev.updatedAt).getTime() : -1;
            if (!prev || tNew >= tOld) {
                bySession.set(key, { ...a, date: dStr, sessionKey: sKey });
            }
        }
        return Array.from(bySession.values())
            .filter(a => !a.isDeleted && !a.deleted && (isAttendancePresent(a) || isAttendanceExplicitAbsent(a)))
            .map(a => ({
                ...a,
                isPresent: isAttendancePresent(a),
                isAbsent: isAttendanceExplicitAbsent(a),
                label: getSessionArabicLabel(a)
            }))
            .sort((a, b) => String(b.date).localeCompare(String(a.date)));
    }, [attendance]);

    const totalServices = dedupedAttendance.filter(a => a.type === 'service' && a.isPresent).length;
    const totalServiceAbsences = dedupedAttendance.filter(a => a.type === 'service' && a.isAbsent).length;
    const totalLiturgies = dedupedAttendance.filter(a => a.type === 'liturgy' && a.isPresent).length;
    const totalTasbeha = dedupedAttendance.filter(a => a.type === 'tasbeha' && a.isPresent).length;
    const streakPoints = Number(childInfo?.points ?? childInfo?.streak ?? 0);

    const resolvedClass = resolveChildClassInfo(childInfo?.syncKey || syncKey);
    const displayName = childInfo?.name || childName || 'المخدوم';
    const displayClass = (resolvedClass?.isKnown ? resolvedClass.osraName : null) || childInfo?.className || childInfo?.osraName || className || TENANT_CONFIG.APP_NAME;
    const childImg = getAvatarUrl(childInfo?.profilePic || childInfo?.image || childInfo?.photo);

    return (
        <div className="min-h-screen coptic-cream-surface pb-16 font-sans" dir="rtl">
            {/* Warm Royal Coptic Header */}
            <header
                className="text-white p-4 sm:p-5 rounded-b-[2rem] shadow-lg sticky top-0 z-50 border-b border-amber-400/30"
                style={{ background: 'linear-gradient(135deg, #162447 0%, #0369A1 68%, #C8942E 100%)' }}
            >
                <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-full bg-white p-1 border border-amber-300/80 shadow-sm shrink-0 overflow-hidden">
                            <img src={getActiveLogoUrl('parent')} alt={TENANT_CONFIG.APP_NAME} onError={handleImageError} className="w-full h-full object-contain rounded-full" />
                        </div>
                        <div className="min-w-0">
                            <h1 className="font-calligraphic text-lg sm:text-xl font-black text-amber-100 truncate">
                                أهلاً بك يا {displayName}
                            </h1>
                            <p className="text-xs font-bold text-sky-100/95 truncate">
                                {displayClass} • {TENANT_CONFIG.APP_NAME}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={handleLogout}
                        className="bg-rose-500/85 hover:bg-rose-600 text-white px-3.5 py-2 rounded-full text-xs font-black transition-colors inline-flex items-center gap-1.5 shrink-0 shadow-sm cursor-pointer"
                    >
                        <LogOut size={15} />
                        <span className="hidden sm:inline">تسجيل الخروج</span>
                    </button>
                </div>
            </header>

            <main className="p-4 max-w-4xl mx-auto mt-5 space-y-5">
                {/* Hero Profile Card */}
                <section
                    className="rounded-3xl p-6 sm:p-7 shadow-xl relative overflow-hidden flex flex-col sm:flex-row items-center gap-5 text-center sm:text-right border border-amber-400/35 animate-card-enter"
                    style={{ background: 'linear-gradient(135deg, #162447 0%, #1F3463 72%, #5B4318 100%)' }}
                >
                    <div className="relative shrink-0">
                        <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden border-4 border-amber-400 shadow-lg flex items-center justify-center bg-[#111C3D]">
                            {childImg ? (
                                <img src={childImg} alt={displayName} onError={handleImageError} className="w-full h-full object-cover" />
                            ) : (
                                <UserCircle className="w-16 h-16 text-amber-300 stroke-[1.5]" />
                            )}
                        </div>
                    </div>

                    <div className="flex-1 space-y-2 text-white min-w-0">
                        <h2 className="font-calligraphic text-2xl sm:text-3xl font-black text-amber-100">
                            {displayName}
                        </h2>
                        <p className="text-sm sm:text-base font-black text-amber-300">
                            {displayClass}
                        </p>
                        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                            {childInfo?.gender !== 'بنت' && childInfo?.isOrdained && (
                                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black bg-amber-500/20 text-amber-200 border border-amber-400/30">
                                    <Crown size={13} /> {childInfo.ordinationRank || 'شماس'}
                                </span>
                            )}
                            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black bg-white/15 text-amber-100 border border-white/20">
                                <Trophy size={13} className="text-amber-300" /> المواظبة: {streakPoints}
                            </span>
                            {childInfo?.fatherConfessor && (
                                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black bg-emerald-400/20 text-emerald-200 border border-emerald-400/30">
                                    أب الاعتراف: {childInfo.fatherConfessor}
                                </span>
                            )}
                        </div>
                    </div>
                </section>

                {/* Attendance Summary KPI Grid */}
                <section className="coptic-card p-5 rounded-3xl border border-[#DFC48F] animate-card-enter">
                    <h2 className="font-calligraphic text-lg sm:text-xl font-black text-[#1B2A59] mb-4 flex items-center gap-2">
                        <CheckCheck className="text-emerald-700" size={20} /> ملخص الحضور والمواظبة
                    </h2>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="bg-emerald-50/90 p-3.5 rounded-2xl border border-emerald-200 flex flex-col items-center text-center">
                            <span className="text-xs font-black text-emerald-700 mb-1">حضور الخدمة</span>
                            <span className="text-2xl sm:text-3xl font-black text-emerald-800 tabular-nums">{totalServices}</span>
                        </div>
                        <div className="bg-indigo-50/90 p-3.5 rounded-2xl border border-indigo-200 flex flex-col items-center text-center">
                            <span className="text-xs font-black text-[#1B2A59] mb-1 inline-flex items-center gap-1">
                                <Church size={13} /> القداس
                            </span>
                            <span className="text-2xl sm:text-3xl font-black text-[#1B2A59] tabular-nums">{totalLiturgies}</span>
                        </div>
                        <div className="bg-purple-50/90 p-3.5 rounded-2xl border border-purple-200 flex flex-col items-center text-center">
                            <span className="text-xs font-black text-purple-800 mb-1 inline-flex items-center gap-1">
                                <Music size={13} /> التسبحة
                            </span>
                            <span className="text-2xl sm:text-3xl font-black text-purple-900 tabular-nums">{totalTasbeha}</span>
                        </div>
                        <div className="bg-rose-50/90 p-3.5 rounded-2xl border border-rose-200 flex flex-col items-center text-center">
                            <span className="text-xs font-black text-rose-700 mb-1">الغياب المسجل</span>
                            <span className="text-2xl sm:text-3xl font-black text-rose-800 tabular-nums">{totalServiceAbsences}</span>
                        </div>
                    </div>

                    {dedupedAttendance.length > 0 && (
                        <div className="mt-4 pt-3.5 border-t border-[#E5D3B3] space-y-2">
                            <p className="text-xs font-black text-[#6E5329]">آخر الجلسات المسجلة:</p>
                            <div className="flex flex-wrap gap-2">
                                {dedupedAttendance.slice(0, 10).map((ev) => (
                                    <span
                                        key={`${ev.date}_${ev.sessionKey}`}
                                        className={`inline-flex items-center gap-1.5 text-[11px] font-black px-2.5 py-1 rounded-xl border ${
                                            ev.isPresent
                                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                                : 'bg-rose-50 text-rose-700 border-rose-200'
                                        }`}
                                    >
                                        {ev.isPresent ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                                        <span>{ev.label} - {ev.isPresent ? 'حاضر' : 'غائب'}</span>
                                        <span className="opacity-70 tabular-nums" dir="ltr">({ev.date})</span>
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}
                </section>

                {/* Exams & Grades */}
                <section className="coptic-card p-5 rounded-3xl border border-[#DFC48F] animate-card-enter">
                    <h2 className="font-calligraphic text-lg sm:text-xl font-black text-[#1B2A59] mb-4 flex items-center gap-2">
                        <Award className="text-[#C8942E]" size={20} /> درجات الامتحانات والتقييمات ({grades.length})
                    </h2>
                    <div className="space-y-3">
                        {grades.length > 0 ? grades.map((g, idx) => {
                            const badge = getDistinctionBadge(g.grade, g.maxGrade);
                            return (
                                <div key={`${g.examId || g.examName}_${idx}`} className="p-4 bg-[#FAF3E3]/80 rounded-2xl border border-[#DFC48F] space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div>
                                            <h3 className="font-black text-[#1B2A59] text-sm sm:text-base">{g.examName}</h3>
                                            {g.date && <p className="text-xs font-bold text-[#6E5329] mt-0.5">{g.date}</p>}
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className={`text-[11px] font-black px-2.5 py-1 rounded-full border ${badge.cls}`}>
                                                {badge.label}
                                            </span>
                                            <div className="bg-[#1B2A59] text-amber-200 px-3 py-1.5 rounded-xl font-black text-sm tabular-nums">
                                                {g.grade} / {g.maxGrade}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="w-full h-2 bg-[#EFE0C2] rounded-full overflow-hidden">
                                        <div
                                            className="h-full bg-linear-to-l from-[#C8942E] to-[#1B2A59] rounded-full transition-all"
                                            style={{ width: `${badge.pct}%` }}
                                        />
                                    </div>
                                </div>
                            );
                        }) : (
                            <div className="text-center py-6 text-[#6E5329] font-bold text-sm">
                                لا توجد درجات امتحانات مسجلة لهذا المخدوم حتى الآن.
                            </div>
                        )}
                    </div>
                </section>

                {/* Church Announcements & Upcoming Events */}
                <section className="coptic-card p-5 rounded-3xl border border-[#DFC48F] animate-card-enter">
                    <h2 className="font-calligraphic text-lg sm:text-xl font-black text-[#1B2A59] mb-4 flex items-center gap-2">
                        <Calendar className="text-[#0284C7]" size={20} /> إعلانات ومناسبات المدرسة ({events.length})
                    </h2>
                    {events.length > 0 ? (
                        <div className="space-y-3">
                            {events.slice(0, 6).map((ev) => (
                                <div key={ev.id} className="p-4 bg-[#FAF3E3]/80 rounded-2xl border border-[#DFC48F] flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <h3 className="font-black text-[#1B2A59] text-sm">{ev.title}</h3>
                                        {ev.date && <p className="text-xs font-bold text-[#6E5329] mt-0.5">{ev.date}</p>}
                                    </div>
                                    <span className="inline-flex items-center gap-1 text-[11px] font-black bg-sky-50 text-sky-800 border border-sky-200 px-3 py-1 rounded-full">
                                        <Sparkles size={12} /> {ev.price || 'مجاناً'}
                                    </span>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="text-center py-5 text-[#6E5329] font-bold text-sm">
                            لا توجد مناسبات أو رحلات قادمة معلن عنها حالياً.
                        </div>
                    )}
                </section>

                {/* Official QR ID Card */}
                <section className="coptic-card p-6 rounded-3xl border border-[#DFC48F] flex flex-col items-center justify-center text-center">
                    <div className="bg-white p-4 rounded-3xl border-2 border-[#DFC48F] shadow-inner mb-3 inline-block">
                        <QRCodeCanvas value={`KHD:${childInfo?.id || childId}`} size={156} level="M" includeMargin={false} />
                    </div>
                    <p className="font-black text-[#1B2A59] font-mono text-sm tracking-wide" dir="ltr">
                        {childInfo?.id || childId}
                    </p>
                    <p className="text-xs font-bold text-[#6E5329] mt-1">
                        بطاقة الحضور السريع (QR) المعتمدة لمدرسة كينونيا
                    </p>
                </section>

                <div className="text-center pt-2">
                    <Link to="/privacy-policy" className="inline-flex items-center gap-1.5 text-xs font-bold text-[#6E5329] hover:text-[#1B2A59]">
                        <ShieldCheck size={14} className="text-[#C8942E]" /> سياسة الخصوصية وأمان البيانات
                    </Link>
                </div>
            </main>
        </div>
    );
}
