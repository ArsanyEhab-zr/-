// Pure, Node-testable End-of-Day & Service-Week Attendance Report utilities.
// Zero browser-only dependencies, zero emojis, zero historical data mutations.

import {
    getServiceWeekRange,
    getServiceWeekFriday,
    getAttendanceServiceWeekId,
    isThursday,
    isFriday,
    formatLocalDate
} from './serviceWeekUtils.js';

const SESSION_META = [
    { key: 'liturgy', label: 'القداس الإلهي' },
    { key: 'service', label: 'الخدمة' },
    { key: 'tasbeha', label: 'التسبحة' }
];

function toTimestampMs(val) {
    if (val === null || val === undefined || val === '') return 0;
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    if (typeof val === 'object') {
        if (typeof val.toMillis === 'function') return val.toMillis();
        if (typeof val.seconds === 'number') return val.seconds * 1000;
    }
    if (typeof val === 'string') {
        const trimmed = val.trim();
        if (!trimmed) return 0;
        if (/^\d+$/.test(trimmed)) {
            const num = Number(trimmed);
            return Number.isFinite(num) ? num : 0;
        }
        const parsed = Date.parse(trimmed);
        return Number.isNaN(parsed) ? 0 : parsed;
    }
    return 0;
}

function isGirlStudent(student) {
    const g = String(student?.gender || '').trim().toLowerCase();
    return g === 'بنت' || g === 'أنثى' || g === 'انثى' || g === 'girl' || g === 'female';
}

function isRecordPresent(rec) {
    if (!rec || rec.isDeleted === true || rec.deleted === true) return false;
    const st = String(rec.status || '').trim().toLowerCase();
    if (st === 'absent' || st === 'excused' || st === 'unmarked') return false;
    if (rec.present === false || rec.attended === false) return false;
    return true;
}

function getRecordSessionKey(rec) {
    if (!rec) return '';
    const type = String(rec.type || '').trim().toLowerCase();
    const sid = String(rec.sessionId || rec.sessionKey || '').trim().toLowerCase();
    if (type === 'visitation' || sid === 'visitation') return '';
    if (type === 'liturgy' || sid === 'liturgy') return 'liturgy';
    if (type === 'tasbeha' || sid === 'tasbeha') return 'tasbeha';
    if (type === 'service' || sid === 'service' || sid.startsWith('service')) return 'service';
    return '';
}

function sortByNewestUpdatedAt(a, b) {
    const diff = toTimestampMs(b?.updatedAt) - toTimestampMs(a?.updatedAt);
    if (diff !== 0) return diff;
    const dateDiff = String(b?.date || '').localeCompare(String(a?.date || ''));
    if (dateDiff !== 0) return dateDiff;
    return Number(b?.id || 0) - Number(a?.id || 0);
}

function sortStudentsArabic(a, b) {
    return String(a?.name || '').localeCompare(String(b?.name || ''), 'ar');
}

/**
 * Classifies a student's status for a single session given the session's records.
 *
 * Returns:
 * - bucket: 'present' | 'excused' | 'explicitAbsent' | 'unmarked'
 * - isLate: boolean
 * - attendedDate: string (YYYY-MM-DD when present, else '')
 * - isThursdayCarryover: boolean (true when present record date is Thursday)
 * - record: matched record or null
 */
export function classifyStudentForSession(childId, sessionRecords = []) {
    const targetId = String(childId ?? '').trim();
    if (!targetId || !Array.isArray(sessionRecords) || sessionRecords.length === 0) {
        return {
            bucket: 'unmarked',
            isLate: false,
            attendedDate: '',
            isThursdayCarryover: false,
            record: null
        };
    }

    const matching = sessionRecords
        .filter(r => r && r.isDeleted !== true && r.deleted !== true && String(r.childId ?? '').trim() === targetId)
        .sort(sortByNewestUpdatedAt);

    if (matching.length === 0) {
        return {
            bucket: 'unmarked',
            isLate: false,
            attendedDate: '',
            isThursdayCarryover: false,
            record: null
        };
    }

    const presentRec = matching.find(isRecordPresent);
    if (presentRec) {
        const st = String(presentRec.status || '').trim().toLowerCase();
        const recDate = String(presentRec.date || '').trim().slice(0, 10);
        return {
            bucket: 'present',
            isLate: st === 'late',
            attendedDate: recDate,
            isThursdayCarryover: isThursday(recDate),
            record: presentRec
        };
    }

    const latest = matching[0];
    const latestStatus = String(latest.status || '').trim().toLowerCase();
    if (latestStatus === 'excused') {
        return {
            bucket: 'excused',
            isLate: false,
            attendedDate: '',
            isThursdayCarryover: false,
            record: latest
        };
    }
    if (latestStatus === 'absent' || latest.present === false || latest.attended === false) {
        return {
            bucket: 'explicitAbsent',
            isLate: false,
            attendedDate: '',
            isThursdayCarryover: false,
            record: latest
        };
    }

    return {
        bucket: 'unmarked',
        isLate: false,
        attendedDate: '',
        isThursdayCarryover: false,
        record: latest
    };
}

/**
 * Builds a complete End-of-Day / Service-Week Attendance Report across
 * Liturgy, Service, and Tasbeha (including Thursday evening Tasbeha carryover).
 */
export function buildEndOfDayAttendanceReport({
    students = [],
    attendanceRecords = [],
    selectedDate,
    mode = 'auto',
    genderFilter = 'all',
    includeUnmarkedAsAbsent = true
} = {}) {
    const safeDate = String(selectedDate || formatLocalDate()).trim().slice(0, 10);
    const effectiveMode = mode === 'auto'
        ? ((isThursday(safeDate) || isFriday(safeDate)) ? 'service_week' : 'day')
        : (mode === 'service_week' ? 'service_week' : 'day');

    const weekRange = getServiceWeekRange(safeDate);
    const normalizedGender = genderFilter === 'boys' || genderFilter === 'girls' ? genderFilter : 'all';

    // Deduplicate and filter active students by gender, sorted alphabetically in Arabic
    const seenIds = new Set();
    const filteredStudents = [];
    for (const s of (students || [])) {
        if (!s || s.isDeleted === true || s.deleted === true) continue;
        if (s.mergedInto || s.mergedIntoCode) continue;
        const cid = String(s.id ?? '').trim();
        if (!cid || seenIds.has(cid)) continue;
        seenIds.add(cid);

        const girl = isGirlStudent(s);
        if (normalizedGender === 'boys' && girl) continue;
        if (normalizedGender === 'girls' && !girl) continue;

        filteredStudents.push(s);
    }
    filteredStudents.sort(sortStudentsArabic);

    // Bucket matching attendance records by session according to effectiveMode
    const recordsBySession = {
        liturgy: [],
        service: [],
        tasbeha: []
    };

    for (const rec of (attendanceRecords || [])) {
        if (!rec || rec.isDeleted === true || rec.deleted === true) continue;
        const sessionKey = getRecordSessionKey(rec);
        if (!sessionKey) continue;

        const recDate = String(rec.date || '').trim().slice(0, 10);
        if (!recDate) continue;

        if (effectiveMode === 'day') {
            if (recDate !== safeDate) continue;
        } else {
            const recWeekId = getAttendanceServiceWeekId(rec);
            const isTasbehaMatch = sessionKey === 'tasbeha'
                && (recDate === weekRange.thursdayDate || recDate === weekRange.fridayDate || recWeekId === weekRange.weekId);
            if (sessionKey === 'tasbeha') {
                if (!isTasbehaMatch) continue;
            } else if (recWeekId !== weekRange.weekId) {
                continue;
            }
        }

        recordsBySession[sessionKey].push(rec);
    }

    const sessions = {};
    const presentSetsBySession = {
        liturgy: new Set(),
        service: new Set(),
        tasbeha: new Set()
    };

    for (const meta of SESSION_META) {
        const sessionRecs = recordsBySession[meta.key];
        const present = [];
        const explicitAbsent = [];
        const excused = [];
        const unmarked = [];

        let boysPresent = 0;
        let girlsPresent = 0;

        for (const child of filteredStudents) {
            const cid = String(child.id).trim();
            const girl = isGirlStudent(child);
            const result = classifyStudentForSession(cid, sessionRecs);

            if (result.bucket === 'present') {
                presentSetsBySession[meta.key].add(cid);
                if (girl) girlsPresent++;
                else boysPresent++;
                present.push({
                    child,
                    attendedDate: result.attendedDate,
                    isThursdayCarryover: result.isThursdayCarryover,
                    isLate: result.isLate
                });
            } else if (result.bucket === 'explicitAbsent') {
                explicitAbsent.push({ child, subStatus: 'explicitAbsent' });
            } else if (result.bucket === 'excused') {
                excused.push({ child, subStatus: 'excused' });
            } else {
                unmarked.push({ child, subStatus: 'unmarked' });
            }
        }

        const absentCombined = includeUnmarkedAsAbsent
            ? [...explicitAbsent, ...excused, ...unmarked]
            : [...explicitAbsent, ...excused];
        absentCombined.sort((a, b) => sortStudentsArabic(a.child, b.child));

        let boysAbsent = 0;
        let girlsAbsent = 0;
        for (const entry of absentCombined) {
            if (isGirlStudent(entry.child)) girlsAbsent++;
            else boysAbsent++;
        }

        const total = filteredStudents.length;
        const pct = total > 0 ? Math.round((present.length / total) * 100) : 0;

        sessions[meta.key] = {
            key: meta.key,
            label: meta.label,
            present,
            absent: absentCombined,
            unmarked,
            counts: {
                total,
                present: present.length,
                absent: absentCombined.length,
                explicitAbsent: explicitAbsent.length,
                excused: excused.length,
                unmarked: unmarked.length,
                pct,
                boysPresent,
                girlsPresent,
                boysAbsent,
                girlsAbsent
            }
        };
    }

    // Cross-session overall summary
    let attendedAny = 0;
    let attendedAll = 0;
    const absentFromAllList = [];

    for (const child of filteredStudents) {
        const cid = String(child.id).trim();
        let attendedSessions = 0;
        if (presentSetsBySession.liturgy.has(cid)) attendedSessions++;
        if (presentSetsBySession.service.has(cid)) attendedSessions++;
        if (presentSetsBySession.tasbeha.has(cid)) attendedSessions++;

        if (attendedSessions >= 1) attendedAny++;
        if (attendedSessions === 3) attendedAll++;
        if (attendedSessions === 0) absentFromAllList.push(child);
    }

    return {
        selectedDate: safeDate,
        mode: effectiveMode,
        requestedMode: mode,
        genderFilter: normalizedGender,
        includeUnmarkedAsAbsent: Boolean(includeUnmarkedAsAbsent),
        weekRange,
        sessions,
        overall: {
            totalRegistered: filteredStudents.length,
            attendedAny,
            attendedAll,
            absentFromAll: absentFromAllList.length,
            absentFromAllList
        }
    };
}

function getSubStatusArabicTag(subStatus) {
    if (subStatus === 'excused') return ' (معتذر)';
    if (subStatus === 'unmarked') return ' (لم يُسجل)';
    return '';
}

/**
 * Formats an End-of-Day Attendance Report into clean Arabic WhatsApp text.
 * Strictly zero emojis — uses bold (*...*), bullets (•), dividers (─), and numbered lists.
 */
export function formatEndOfDayWhatsAppText(report, { classNameLabel = '', includeNames = true } = {}) {
    if (!report || !report.sessions || !report.overall) return '';

    const divider = '────────────────────';
    const lines = [];

    lines.push('*تقرير حضور وغياب نهاية اليوم*');
    if (classNameLabel) {
        lines.push(`• الفصل: *${String(classNameLabel).trim()}*`);
    }
    if (report.mode === 'service_week' && report.weekRange) {
        lines.push(`• النطاق: أسبوع الخدمة (الخميس ${report.weekRange.thursdayDate} - الجمعة ${report.weekRange.fridayDate})`);
    } else {
        lines.push(`• التاريخ: ${report.selectedDate}`);
    }
    if (report.genderFilter === 'boys') {
        lines.push('• الفئة: الأولاد');
    } else if (report.genderFilter === 'girls') {
        lines.push('• الفئة: البنات');
    }

    lines.push(divider);
    lines.push('*الملخص العام*');
    lines.push(`• إجمالي المقيدين: ${report.overall.totalRegistered}`);
    lines.push(`• حضروا نشاط واحد على الأقل: ${report.overall.attendedAny}`);
    lines.push(`• حضروا الأنشطة الثلاثة: ${report.overall.attendedAll}`);
    lines.push(`• غابوا عن جميع الأنشطة: ${report.overall.absentFromAll}`);

    for (const meta of SESSION_META) {
        const s = report.sessions[meta.key];
        if (!s) continue;

        lines.push(divider);
        lines.push(`*${meta.label}* — حضور: ${s.counts.present}/${s.counts.total} (${s.counts.pct}%) | غياب: ${s.counts.absent}`);

        if (includeNames) {
            lines.push(`• الحاضرون (${s.present.length}):`);
            if (s.present.length === 0) {
                lines.push('  لا يوجد');
            } else {
                s.present.forEach((item, idx) => {
                    const tags = [];
                    if (item.isThursdayCarryover) tags.push('(الخميس)');
                    if (item.isLate) tags.push('(متأخر)');
                    const suffix = tags.length > 0 ? ` ${tags.join(' ')}` : '';
                    lines.push(`${idx + 1}. ${item.child?.name || 'بدون اسم'}${suffix}`);
                });
            }

            lines.push(`• الغائبون (${s.absent.length}):`);
            if (s.absent.length === 0) {
                lines.push('  لا يوجد');
            } else {
                s.absent.forEach((item, idx) => {
                    const tag = getSubStatusArabicTag(item.subStatus);
                    lines.push(`${idx + 1}. ${item.child?.name || 'بدون اسم'}${tag}`);
                });
            }
        }
    }

    lines.push(divider);
    lines.push(`*الغائبون عن جميع الأنشطة — أولوية الافتقاد (${report.overall.absentFromAll}):*`);
    if (report.overall.absentFromAllList.length === 0) {
        lines.push('• لا يوجد غائبون عن جميع الأنشطة.');
    } else {
        report.overall.absentFromAllList.forEach((child, idx) => {
            lines.push(`${idx + 1}. ${child?.name || 'بدون اسم'}`);
        });
    }

    return lines.join('\n');
}

export { getServiceWeekRange, getServiceWeekFriday, getAttendanceServiceWeekId };
