import { useState, useEffect, useMemo } from 'react';
import { doc, collection, onSnapshot } from 'firebase/firestore';
import { firestore } from '../db/firebase';
import { isStrictAdminSession } from '../utils/adminAuth';
import { buildCanonicalServantIndex } from '../utils/servantUtils';
import { getServantRawPhoto, getServantPhotoUrl, isValidProfilePic } from '../utils/imageUtils';
import {
    getAllConfiguredOsras,
    resolveChildClassInfo,
    parseTimestampMs
} from '../utils/nameUtils';
import {
    formatLocalDate,
    addDaysLocal,
    getServiceWeekFriday,
    getAttendanceServiceWeekId
} from '../utils/serviceWeekUtils';

const EMPTY_SUMMARY = {
    totalServants: 0,
    presentThisWeek: 0,
    avgAttendancePct: null,
    lowAttendanceCount: 0,
    upcomingBirthdaysCount: 0
};

const ARABIC_MONTH_MAP = {
    'يناير': 1,
    'فبراير': 2,
    'مارس': 3,
    'ابريل': 4,
    'إبريل': 4,
    'أبريل': 4,
    'مايو': 5,
    'يونيو': 6,
    'يوليو': 7,
    'اغسطس': 8,
    'أغسطس': 8,
    'سبتمبر': 9,
    'اكتوبر': 10,
    'أكتوبر': 10,
    'نوفمبر': 11,
    'ديسمبر': 12
};

const ADMIN_SPECIAL_KEYS = new Set(['MASTER_ACCESS', 'ADMIN_MODE', 'STAGE_ADMIN']);

/**
 * Computes days until next birthday (0..365) from common date formats.
 * Returns null if birthDate cannot be parsed.
 */
function computeDaysUntilBirthday(birthDateRaw, now = new Date()) {
    if (!birthDateRaw) return null;
    const str = String(birthDateRaw).trim();
    if (!str) return null;

    let month = null;
    let day = null;

    // 1. ISO YYYY-MM-DD
    const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (isoMatch) {
        month = Number(isoMatch[2]);
        day = Number(isoMatch[3]);
    } else {
        // 2. DD/MM/YYYY or DD-MM-YYYY
        const dmyMatch = str.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/);
        if (dmyMatch) {
            day = Number(dmyMatch[1]);
            month = Number(dmyMatch[2]);
        } else {
            // 3. Arabic month string e.g. "15 مارس"
            for (const [arName, mNum] of Object.entries(ARABIC_MONTH_MAP)) {
                if (str.includes(arName)) {
                    month = mNum;
                    const dMatch = str.match(/\d{1,2}/);
                    if (dMatch) day = Number(dMatch[0]);
                    break;
                }
            }
            // 4. Fallback native Date parse
            if (!month || !day) {
                const parsed = new Date(str);
                if (!Number.isNaN(parsed.getTime())) {
                    month = parsed.getMonth() + 1;
                    day = parsed.getDate();
                }
            }
        }
    }

    if (!month || !day || month < 1 || month > 12 || day < 1 || day > 31) {
        return null;
    }

    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
    let nextBday = new Date(now.getFullYear(), month - 1, day, 12, 0, 0, 0);
    if (Number.isNaN(nextBday.getTime())) return null;

    if (nextBday.getTime() < todayMidnight.getTime()) {
        nextBday = new Date(now.getFullYear() + 1, month - 1, day, 12, 0, 0, 0);
    }

    const diffMs = nextBday.getTime() - todayMidnight.getTime();
    return Math.round(diffMs / 86400000);
}

/**
 * Merges base servant record from System/mainConfig with secondary enrichment from servants/{docId}.
 * Prefers newer updatedAt for conflicting non-empty fields while preserving non-empty data from either source.
 */
function mergeServantProfile(baseServant, enrichDoc) {
    if (!enrichDoc) return { ...baseServant };

    const baseTs = parseTimestampMs(baseServant.updatedAt || baseServant.createdAt);
    const enrichTs = parseTimestampMs(enrichDoc.updatedAt || enrichDoc.createdAt);
    const enrichIsNewer = enrichTs > baseTs;

    const pickField = (baseVal, enrichVal) => {
        const b = typeof baseVal === 'string' ? baseVal.trim() : baseVal;
        const e = typeof enrichVal === 'string' ? enrichVal.trim() : enrichVal;
        if (enrichIsNewer) {
            return e ? enrichVal : (b ? baseVal : '');
        }
        return b ? baseVal : (e ? enrichVal : '');
    };

    const basePhoto = getServantRawPhoto(baseServant);
    const enrichPhoto = getServantRawPhoto(enrichDoc);
    let chosenPhoto = '';
    if (enrichIsNewer) {
        chosenPhoto = isValidProfilePic(enrichPhoto) ? enrichPhoto : basePhoto;
    } else {
        chosenPhoto = isValidProfilePic(basePhoto) ? basePhoto : enrichPhoto;
    }

    const mergedUpdatedMs = Math.max(baseTs, enrichTs);
    const mergedUpdatedAt = mergedUpdatedMs > 0
        ? (enrichIsNewer ? (enrichDoc.updatedAt || enrichDoc.createdAt) : (baseServant.updatedAt || baseServant.createdAt))
        : (baseServant.updatedAt || enrichDoc.updatedAt || '');

    return {
        ...enrichDoc,
        ...baseServant,
        canonicalId: baseServant.canonicalId,
        uid: baseServant.uid || enrichDoc.uid || enrichDoc._docId || baseServant.canonicalId,
        id: baseServant.id || enrichDoc.id || baseServant.canonicalId,
        name: pickField(baseServant.name, enrichDoc.name) || baseServant.name || '',
        phone: pickField(baseServant.phone, enrichDoc.phone) || baseServant.phone || '',
        role: baseServant.role || enrichDoc.role || 'خادم',
        syncKey: baseServant.syncKey || enrichDoc.syncKey || '',
        assignedOsra: baseServant.assignedOsra || enrichDoc.assignedOsra || '',
        email: pickField(baseServant.email, enrichDoc.email),
        address: pickField(baseServant.address, enrichDoc.address),
        confessionFather: pickField(
            baseServant.confessionFather || baseServant.fatherConfessor,
            enrichDoc.confessionFather || enrichDoc.fatherConfessor
        ),
        fatherConfessor: pickField(
            baseServant.confessionFather || baseServant.fatherConfessor,
            enrichDoc.confessionFather || enrichDoc.fatherConfessor
        ),
        birthDate: pickField(baseServant.birthDate, enrichDoc.birthDate),
        notes: pickField(
            baseServant.notes || baseServant.specialNotes,
            enrichDoc.notes || enrichDoc.specialNotes
        ),
        specialNotes: pickField(
            baseServant.notes || baseServant.specialNotes,
            enrichDoc.notes || enrichDoc.specialNotes
        ),
        photoURL: chosenPhoto,
        profilePic: chosenPhoto,
        profileImage: chosenPhoto,
        updatedAt: mergedUpdatedAt
    };
}

/**
 * Resolves the display class name for a servant using System/mainConfig classes via resolveChildClassInfo.
 */
function resolveServantClassMeta(servant, mainConfig) {
    const rawSyncKey = String(servant.syncKey || '').trim();
    const rawAssigned = String(servant.assignedOsra || servant.osraName || '').trim();

    if (rawSyncKey === 'MASTER_ACCESS' || rawSyncKey === 'ADMIN_MODE') {
        return {
            classKey: rawSyncKey,
            className: rawAssigned || 'كل الأسر (إدارة عليا)',
            serviceName: 'إدارة الخدمة'
        };
    }

    if (rawSyncKey === 'STAGE_ADMIN') {
        return {
            classKey: rawSyncKey,
            className: rawAssigned || 'قطاع مخصص',
            serviceName: 'إشراف المراحل'
        };
    }

    const bySync = rawSyncKey ? resolveChildClassInfo(rawSyncKey, mainConfig) : null;
    if (bySync && bySync.isKnown) {
        return {
            classKey: bySync.syncKey,
            className: bySync.osraName,
            serviceName: bySync.serviceName
        };
    }

    const byAssigned = rawAssigned && !ADMIN_SPECIAL_KEYS.has(rawAssigned)
        ? resolveChildClassInfo(rawAssigned, mainConfig)
        : null;
    if (byAssigned && byAssigned.isKnown) {
        return {
            classKey: byAssigned.syncKey,
            className: byAssigned.osraName,
            serviceName: byAssigned.serviceName
        };
    }

    return {
        classKey: rawSyncKey || rawAssigned || '',
        className: rawAssigned || (bySync?.osraName && bySync.osraName !== 'غير محدد' ? bySync.osraName : 'غير محدد'),
        serviceName: bySync?.serviceName || 'الخدمة'
    };
}

/**
 * Live Admin-only Firestore hub hook for "فصل الخدام".
 * Strict security: Opens ZERO Firestore listeners unless isStrictAdminSession() is true.
 *
 * @param {'month'|'90d'|'all'} timeframe
 */
export default function useServantsLiveHub(timeframe = 'month') {
    const authorized = isStrictAdminSession();

    const [mainConfig, setMainConfig] = useState(null);
    const [enrichmentDocs, setEnrichmentDocs] = useState([]);
    const [attendanceDocs, setAttendanceDocs] = useState([]);

    const [loadedFlags, setLoadedFlags] = useState({
        config: false,
        servants: false,
        attendance: false
    });
    const [cacheFlags, setCacheFlags] = useState({
        config: true,
        servants: true,
        attendance: true
    });
    const [lastRealtimeAt, setLastRealtimeAt] = useState(null);
    const [error, setError] = useState(null);
    const [isOnline, setIsOnline] = useState(
        typeof navigator !== 'undefined' ? navigator.onLine : true
    );

    useEffect(() => {
        if (!authorized) return undefined;

        const handleOnline = () => setIsOnline(true);
        const handleOffline = () => setIsOnline(false);
        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);

        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, [authorized]);

    useEffect(() => {
        if (!authorized) {
            return undefined;
        }

        let active = true;

        // 1. Authoritative roster + classes directory: System/mainConfig
        const unsubConfig = onSnapshot(
            doc(firestore, 'System', 'mainConfig'),
            { includeMetadataChanges: true },
            (snap) => {
                if (!active) return;
                setError(null);
                setMainConfig(snap.exists() ? snap.data() : { services: [], servants: [] });
                setLoadedFlags((prev) => ({ ...prev, config: true }));
                setCacheFlags((prev) => ({ ...prev, config: Boolean(snap.metadata?.fromCache) }));
                setLastRealtimeAt(new Date().toISOString());
            },
            (err) => {
                if (!active) return;
                console.error('[useServantsLiveHub] mainConfig snapshot error:', err);
                setError(err?.message || 'تعذر الاتصال بإعدادات الخدام');
                setLoadedFlags((prev) => ({ ...prev, config: true }));
            }
        );

        // 2. Secondary enrichment collection: servants/{uid}
        // NEVER resurrect deleted servants; used solely to enrich mainConfig.servants[]
        const unsubServants = onSnapshot(
            collection(firestore, 'servants'),
            { includeMetadataChanges: true },
            (snap) => {
                if (!active) return;
                const docs = [];
                snap.forEach((docSnap) => {
                    if (docSnap.id === '_placeholder') return;
                    docs.push({ ...docSnap.data(), _docId: docSnap.id, uid: docSnap.data()?.uid || docSnap.id });
                });
                setEnrichmentDocs(docs);
                setLoadedFlags((prev) => ({ ...prev, servants: true }));
                setCacheFlags((prev) => ({ ...prev, servants: Boolean(snap.metadata?.fromCache) }));
                setLastRealtimeAt(new Date().toISOString());
            },
            (err) => {
                if (!active) return;
                console.warn('[useServantsLiveHub] servants enrichment error:', err?.message || err);
                setLoadedFlags((prev) => ({ ...prev, servants: true }));
            }
        );

        // 3. Live attendance records: ServantAttendance
        const unsubAttendance = onSnapshot(
            collection(firestore, 'ServantAttendance'),
            { includeMetadataChanges: true },
            (snap) => {
                if (!active) return;
                const records = [];
                snap.forEach((docSnap) => {
                    if (docSnap.id === '_placeholder') return;
                    records.push({ ...docSnap.data(), _docId: docSnap.id });
                });
                setAttendanceDocs(records);
                setLoadedFlags((prev) => ({ ...prev, attendance: true }));
                setCacheFlags((prev) => ({ ...prev, attendance: Boolean(snap.metadata?.fromCache) }));
                setLastRealtimeAt(new Date().toISOString());
            },
            (err) => {
                if (!active) return;
                console.error('[useServantsLiveHub] ServantAttendance snapshot error:', err);
                setError(err?.message || 'تعذر تحميل سجلات حضور الخدام');
                setLoadedFlags((prev) => ({ ...prev, attendance: true }));
            }
        );

        return () => {
            active = false;
            unsubConfig();
            unsubServants();
            unsubAttendance();
        };
    }, [authorized]);

    const computed = useMemo(() => {
        if (!authorized) {
            return {
                servants: [],
                classes: [],
                summary: EMPTY_SUMMARY
            };
        }

        const rawRoster = Array.isArray(mainConfig?.servants)
            ? mainConfig.servants.filter((s) => s && s.id !== '_placeholder' && (s.name || s.phone || s.uid))
            : [];

        const classes = getAllConfiguredOsras(mainConfig || {});
        const { canonicalList, resolveServant } = buildCanonicalServantIndex(rawRoster);

        // Step A: Enrich ONLY active servants from mainConfig.servants[]
        const enrichedMap = new Map();
        canonicalList.forEach((s) => {
            enrichedMap.set(s.canonicalId, { ...s });
        });

        enrichmentDocs.forEach((eDoc) => {
            const matched = resolveServant({
                uid: eDoc.uid || eDoc._docId,
                id: eDoc.id || eDoc._docId,
                phone: eDoc.phone,
                name: eDoc.name
            });
            if (!matched) return; // Strictly skip deleted / non-roster servants
            const current = enrichedMap.get(matched.canonicalId);
            if (current) {
                enrichedMap.set(matched.canonicalId, mergeServantProfile(current, eDoc));
            }
        });

        // Step B: Deduplicate ServantAttendance per (canonicalId, weekFriday)
        // Keep newest updatedAt while OR-merging boolean sub-activities
        const dedupedByServant = new Map();
        canonicalList.forEach((s) => {
            dedupedByServant.set(s.canonicalId, new Map());
        });

        attendanceDocs.forEach((rec) => {
            if (!rec) return;
            const matched = resolveServant({
                uid: rec.uid,
                id: rec.id || rec.servantId,
                phone: rec.phone,
                name: rec.name
            });
            if (!matched) return;

            const rawDate = rec.weekDate || rec.date || '';
            const weekFriday = rawDate
                ? getServiceWeekFriday(rawDate)
                : getAttendanceServiceWeekId(rec);
            if (!weekFriday) return;

            const servantWeeks = dedupedByServant.get(matched.canonicalId);
            if (!servantWeeks) return;

            const recTs = parseTimestampMs(rec.updatedAt || rec.createdAt);
            const normalizedRec = {
                weekDate: weekFriday,
                rawWeekDate: rawDate || weekFriday,
                attendance: String(rec.attendance || '').trim(),
                liturgy: Boolean(rec.liturgy),
                tasbeha: Boolean(rec.tasbeha),
                preparation: Boolean(rec.preparation),
                meeting: Boolean(rec.meeting),
                visitation: Boolean(rec.visitation),
                leaderNotes: String(rec.leaderNotes || '').trim(),
                tasks: String(rec.tasks || '').trim(),
                updatedAt: rec.updatedAt || rec.createdAt || '',
                updatedAtMs: recTs
            };

            const existing = servantWeeks.get(weekFriday);
            if (!existing) {
                servantWeeks.set(weekFriday, normalizedRec);
            } else {
                const incomingIsNewer = normalizedRec.updatedAtMs >= existing.updatedAtMs;
                const primary = incomingIsNewer ? normalizedRec : existing;
                const secondary = incomingIsNewer ? existing : normalizedRec;
                servantWeeks.set(weekFriday, {
                    ...primary,
                    attendance: primary.attendance || secondary.attendance,
                    leaderNotes: primary.leaderNotes || secondary.leaderNotes,
                    tasks: primary.tasks || secondary.tasks,
                    liturgy: Boolean(existing.liturgy || normalizedRec.liturgy),
                    tasbeha: Boolean(existing.tasbeha || normalizedRec.tasbeha),
                    preparation: Boolean(existing.preparation || normalizedRec.preparation),
                    meeting: Boolean(existing.meeting || normalizedRec.meeting),
                    visitation: Boolean(existing.visitation || normalizedRec.visitation),
                    updatedAtMs: Math.max(existing.updatedAtMs, normalizedRec.updatedAtMs),
                    updatedAt: incomingIsNewer ? primary.updatedAt : existing.updatedAt
                });
            }
        });

        // Step C: Compute timeframe boundaries & per-servant metrics
        const todayStr = formatLocalDate();
        const currentWeekFriday = getServiceWeekFriday(todayStr);
        const currentMonthPrefix = currentWeekFriday.slice(0, 7);
        const cutoff90d = addDaysLocal(todayStr, -90);
        const nowDate = new Date();

        const isWeekInTimeframe = (weekFriday) => {
            if (timeframe === 'all') return true;
            if (timeframe === '90d') return weekFriday >= cutoff90d;
            // Default 'month'
            return weekFriday.slice(0, 7) === currentMonthPrefix;
        };

        let presentThisWeek = 0;
        let pctSum = 0;
        let pctCount = 0;
        let lowAttendanceCount = 0;
        let upcomingBirthdaysCount = 0;

        const servants = canonicalList.map((base) => {
            const merged = enrichedMap.get(base.canonicalId) || base;
            const weeksMap = dedupedByServant.get(base.canonicalId) || new Map();

            const allWeeksSorted = Array.from(weeksMap.values()).sort((a, b) => {
                if (a.weekDate !== b.weekDate) return b.weekDate.localeCompare(a.weekDate);
                return b.updatedAtMs - a.updatedAtMs;
            });

            const filteredWeeks = allWeeksSorted.filter((w) => isWeekInTimeframe(w.weekDate));

            let presentCount = 0;
            let excusedCount = 0;
            let absentCount = 0;
            let liturgyCount = 0;
            let tasbehaCount = 0;
            let preparationCount = 0;
            let meetingCount = 0;
            let visitationCount = 0;

            filteredWeeks.forEach((w) => {
                if (w.attendance === 'حضور') presentCount += 1;
                else if (w.attendance === 'اعتذار') excusedCount += 1;
                else if (w.attendance === 'غياب') absentCount += 1;

                if (w.liturgy) liturgyCount += 1;
                if (w.tasbeha) tasbehaCount += 1;
                if (w.preparation) preparationCount += 1;
                if (w.meeting) meetingCount += 1;
                if (w.visitation) visitationCount += 1;
            });

            const totalTrackedWeeks = presentCount + excusedCount + absentCount;
            const attendancePct = totalTrackedWeeks > 0
                ? Math.round((presentCount / totalTrackedWeeks) * 100)
                : null;

            let allTimePresentCount = 0;
            let allTimeTrackedWeeks = 0;
            allWeeksSorted.forEach((w) => {
                if (w.attendance === 'حضور') {
                    allTimePresentCount += 1;
                    allTimeTrackedWeeks += 1;
                } else if (w.attendance === 'اعتذار' || w.attendance === 'غياب') {
                    allTimeTrackedWeeks += 1;
                }
            });

            const currentWeekRecord = weeksMap.get(currentWeekFriday);
            const currentWeekStatus = currentWeekRecord?.attendance === 'حضور' ||
                currentWeekRecord?.attendance === 'غياب' ||
                currentWeekRecord?.attendance === 'اعتذار'
                ? currentWeekRecord.attendance
                : '';

            const newestAttendanceDoc = allWeeksSorted[0] || null;
            const latestLeaderNotes = newestAttendanceDoc?.leaderNotes || '';
            const latestTasks = newestAttendanceDoc?.tasks || '';

            const profileUpdatedMs = parseTimestampMs(merged.updatedAt || merged.createdAt);
            const attendanceUpdatedMs = allWeeksSorted.reduce(
                (maxMs, w) => Math.max(maxMs, w.updatedAtMs || 0),
                0
            );
            const lastUpdatedMs = Math.max(profileUpdatedMs, attendanceUpdatedMs);
            const lastUpdatedAt = lastUpdatedMs > 0 ? new Date(lastUpdatedMs).toISOString() : '';

            const recentHistory = allWeeksSorted.slice(0, 6);
            const rawPhoto = getServantRawPhoto(merged);
            const resolvedPhotoUrl = getServantPhotoUrl(merged);
            const classMeta = resolveServantClassMeta(merged, mainConfig);

            const daysUntilBirthday = computeDaysUntilBirthday(merged.birthDate, nowDate);
            const isUpcomingBirthday = daysUntilBirthday !== null && daysUntilBirthday <= 14;

            if (currentWeekStatus === 'حضور') presentThisWeek += 1;
            if (attendancePct !== null) {
                pctSum += attendancePct;
                pctCount += 1;
                if (attendancePct < 50) lowAttendanceCount += 1;
            }
            if (isUpcomingBirthday) upcomingBirthdaysCount += 1;

            const stats = {
                presentCount,
                excusedCount,
                absentCount,
                totalTrackedWeeks,
                attendancePct,
                allTimePresentCount,
                allTimeTrackedWeeks,
                liturgyCount,
                tasbehaCount,
                preparationCount,
                meetingCount,
                visitationCount,
                currentWeekStatus,
                recentHistory,
                timeframe
            };

            return {
                ...merged,
                canonicalId: base.canonicalId,
                assignedOsra: classMeta.className,
                classKey: classMeta.classKey,
                className: classMeta.className,
                serviceName: classMeta.serviceName,
                rawPhoto,
                resolvedPhotoUrl,
                hasCustomPhoto: Boolean(rawPhoto),
                presentCount,
                excusedCount,
                absentCount,
                totalTrackedWeeks,
                attendancePct,
                allTimePresentCount,
                liturgyCount,
                tasbehaCount,
                preparationCount,
                meetingCount,
                visitationCount,
                recentHistory,
                currentWeekStatus,
                lastUpdatedAt,
                lastUpdatedMs,
                latestLeaderNotes,
                latestTasks,
                daysUntilBirthday,
                isUpcomingBirthday,
                stats
            };
        });

        const summary = {
            totalServants: servants.length,
            presentThisWeek,
            avgAttendancePct: pctCount > 0 ? Math.round(pctSum / pctCount) : null,
            lowAttendanceCount,
            upcomingBirthdaysCount
        };

        return {
            servants,
            classes,
            summary
        };
    }, [authorized, mainConfig, enrichmentDocs, attendanceDocs, timeframe]);

    if (!authorized) {
        return {
            authorized: false,
            servants: [],
            classes: [],
            summary: EMPTY_SUMMARY,
            isLoading: false,
            isLive: false,
            fromCache: false,
            lastRealtimeAt: null,
            error: 'unauthorized'
        };
    }

    const isLoading = !loadedFlags.config || !loadedFlags.attendance;
    const fromCache = !isOnline || cacheFlags.config || cacheFlags.attendance;
    const isLive = !fromCache && !error && !isLoading;

    return {
        authorized: true,
        servants: computed.servants,
        classes: computed.classes,
        summary: computed.summary,
        isLoading,
        isLive,
        fromCache,
        lastRealtimeAt,
        error
    };
}
