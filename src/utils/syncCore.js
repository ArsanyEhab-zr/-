// Pure, zero-Firebase, zero-Dexie sync reconciliation core utilities.
// Shared directly by src/db/sync.js (production) and tests/data-integrity.test.mjs (in-memory Node tests).

import { ensureCleanChildId } from './idGenerator.js';
import { normalizeArabicName, parseTimestampMs } from './nameUtils.js';
import { isValidProfilePic, resolveProtectedProfilePic } from './imageUtils.js';

/**
 * Merges two child records (primary taking precedence over secondary),
 * strictly protecting `profilePic` so a partial update or empty photo NEVER wipes an existing photo
 * unless `photoExplicitlyRemoved === true` and no valid new photo is present.
 * Also preserves attendance summary dates if missing on primary.
 *
 * @param {Object} primary - Newer or winning record
 * @param {Object} secondary - Older or existing record
 * @returns {Object} Merged child object
 */
export function mergeChildRecordsPreservingPhoto(primary, secondary) {
    if (!primary && !secondary) return {};
    if (!secondary) return { ...primary };
    if (!primary) return { ...secondary };

    const protectedPic = resolveProtectedProfilePic(primary, secondary);

    const pickLaterDateStr = (d1, d2) => {
        if (!d1) return d2 || null;
        if (!d2) return d1 || null;
        return String(d1) >= String(d2) ? d1 : d2;
    };

    return {
        ...secondary,
        ...primary,
        profilePic: protectedPic,
        photoExplicitlyRemoved: isValidProfilePic(protectedPic)
            ? false
            : (primary.photoExplicitlyRemoved === true ? true : false),
        fatherPhone: primary.fatherPhone || secondary.fatherPhone || '',
        motherPhone: primary.motherPhone || secondary.motherPhone || '',
        childPhone: primary.childPhone || secondary.childPhone || '',
        phone: primary.phone || secondary.phone || '',
        whatsapp: primary.whatsapp || secondary.whatsapp || '',
        address: primary.address || secondary.address || '',
        birthDate: primary.birthDate || secondary.birthDate || '',
        schoolGrade: primary.schoolGrade || secondary.schoolGrade || '',
        notes: primary.notes || secondary.notes || '',
        last_liturgy: pickLaterDateStr(primary.last_liturgy, secondary.last_liturgy),
        last_service: pickLaterDateStr(primary.last_service, secondary.last_service),
        last_tasbeha: pickLaterDateStr(primary.last_tasbeha, secondary.last_tasbeha),
        last_visited: pickLaterDateStr(primary.last_visited, secondary.last_visited),
        streak: Math.max(Number(primary.streak) || 0, Number(secondary.streak) || 0)
    };
}

/**
 * Determines whether two non-empty Arabic child names clearly belong to two different students
 * (e.g. an old numeric ID collision across students), preventing cross-student overwrites or merges.
 *
 * @param {string} nameA
 * @param {string} nameB
 * @returns {boolean}
 */
export function areChildNamesClearlyDifferent(nameA, nameB) {
    const normA = normalizeArabicName(nameA);
    const normB = normalizeArabicName(nameB);
    if (!normA || !normB) return false;
    if (normA === normB) return false;
    if (normA.includes(normB) || normB.includes(normA)) return false;

    const partsA = normA.split(' ').filter(Boolean);
    const partsB = normB.split(' ').filter(Boolean);
    if (partsA.length === 0 || partsB.length === 0) return false;

    const setB = new Set(partsB);
    const sharedCount = partsA.filter(token => setB.has(token)).length;
    if (sharedCount === 0) return true;
    if (partsA[0] !== partsB[0] && sharedCount < 2) return true;
    return false;
}

/**
 * Checks whether a deletion tombstone was created automatically by system reconciliation
 * rather than explicitly by a named servant or a genuine class transfer.
 *
 * @param {Object} child
 * @returns {boolean}
 */
export function isSystemOrAccidentalDelete(child) {
    if (!child) return false;
    const by = String(child.deletedBy || '').trim();
    if (!by) return true;
    return (
        by.includes('تلقائي') ||
        by.includes('SYSTEM') ||
        by.includes('Reconciliation')
    );
}

/**
 * Resolves cross-class duplicate child documents across classes deterministically.
 * - By default runs strictly read-only in memory (ZERO Firestore writes).
 * - Preserves distinct students who collided on an old numeric ID without merging or tombstoning.
 * - Ranks active copies by newest `updatedAt` BEFORE stale `pointedTargets` so a stale historical
 *   `movedTo` never reverses a newer class transfer.
 *
 * @param {Map<string, Array<object>>} classDocsBySyncKey
 * @param {Object} [options]
 * @param {boolean} [options.writeToCloud=false]
 * @param {(syncKey: string, childId: string, docObj: object) => Promise<void>} [options.onWriteCloudDoc]
 * @returns {Promise<{ resolvedClassDocsMap: Map<string, Array<object>>, authoritativeClassByChildId: Map<string, string>, crossClassResolvedCount: number }>}
 */
export async function resolveCrossClassDuplicatesCore(classDocsBySyncKey, options = {}) {
    const writeToCloud = options?.writeToCloud === true;
    const onWriteCloudDoc = typeof options?.onWriteCloudDoc === 'function' ? options.onWriteCloudDoc : null;
    const copiesByChildId = new Map();

    for (const [syncKey, docsList] of classDocsBySyncKey.entries()) {
        for (const rawDoc of (docsList || [])) {
            if (!rawDoc || rawDoc.id === '_placeholder' || rawDoc.isPlaceholder) continue;
            const cleanId = String(ensureCleanChildId(rawDoc.id, rawDoc.gender));
            if (!copiesByChildId.has(cleanId)) {
                copiesByChildId.set(cleanId, []);
            }
            copiesByChildId.get(cleanId).push({
                syncKey: String(syncKey),
                docData: { ...rawDoc, id: cleanId }
            });
        }
    }

    const authoritativeClassByChildId = new Map();
    const resolvedClassDocsMap = new Map();
    for (const syncKey of classDocsBySyncKey.keys()) {
        resolvedClassDocsMap.set(String(syncKey), []);
    }

    let crossClassResolvedCount = 0;
    const now = Date.now();

    for (const [childId, entries] of copiesByChildId.entries()) {
        if (entries.length === 1) {
            const single = entries[0];
            if (!single.docData.isDeleted) {
                authoritativeClassByChildId.set(childId, single.syncKey);
            }
            resolvedClassDocsMap.get(single.syncKey)?.push(single.docData);
            continue;
        }

        // 1. Identity collision guard: if entries sharing this cleanId have clearly different
        //    normalized Arabic names (two distinct students who collided on an old numeric ID),
        //    DO NOT merge them or tombstone either class — keep ALL entries untouched!
        let hasDistinctStudents = false;
        for (let i = 0; i < entries.length && !hasDistinctStudents; i++) {
            for (let j = i + 1; j < entries.length; j++) {
                if (areChildNamesClearlyDifferent(entries[i].docData?.name, entries[j].docData?.name)) {
                    hasDistinctStudents = true;
                    break;
                }
            }
        }
        if (hasDistinctStudents) {
            for (const entry of entries) {
                resolvedClassDocsMap.get(entry.syncKey)?.push(entry.docData);
            }
            continue;
        }

        // 2. For genuine duplicate copies of the SAME student, sort deterministically:
        //    a) Active (!isDeleted && (!movedTo || movedTo === syncKey)) wins over deleted/moved-away
        //    b) updatedAt (newest wins) BEFORE pointedTargets so a stale historical movedTo never reverses a newer transfer
        //    c) pointedTargets as tie-breaker when timestamps are equal
        //    d) Deterministic fallback by syncKey
        const pointedTargets = new Set(
            entries
                .map(e => e.docData.movedTo)
                .filter(Boolean)
                .map(String)
        );

        const sorted = [...entries].sort((a, b) => {
            const aActive = !a.docData.isDeleted && !a.docData.deleted && (!a.docData.movedTo || a.docData.movedTo === a.syncKey);
            const bActive = !b.docData.isDeleted && !b.docData.deleted && (!b.docData.movedTo || b.docData.movedTo === b.syncKey);
            if (aActive !== bActive) return aActive ? -1 : 1;

            const aTime = parseTimestampMs(a.docData.updatedAt);
            const bTime = parseTimestampMs(b.docData.updatedAt);
            if (aTime !== bTime) return bTime - aTime;

            const aIsPointedTarget = pointedTargets.has(a.syncKey) && !a.docData.isDeleted && !a.docData.deleted;
            const bIsPointedTarget = pointedTargets.has(b.syncKey) && !b.docData.isDeleted && !b.docData.deleted;
            if (aIsPointedTarget !== bIsPointedTarget) return aIsPointedTarget ? -1 : 1;

            return String(b.syncKey).localeCompare(String(a.syncKey));
        });

        const winnerEntry = sorted[0];
        const winnerSyncKey = winnerEntry.syncKey;
        let mergedWinnerDoc = {
            ...winnerEntry.docData,
            id: childId,
            syncKey: winnerSyncKey
        };

        for (let i = 1; i < sorted.length; i++) {
            mergedWinnerDoc = mergeChildRecordsPreservingPhoto(mergedWinnerDoc, sorted[i].docData);
        }
        mergedWinnerDoc.syncKey = winnerSyncKey;

        if (!mergedWinnerDoc.isDeleted && !mergedWinnerDoc.deleted) {
            mergedWinnerDoc.isDeleted = false;
            mergedWinnerDoc.deleted = false;
            mergedWinnerDoc.movedTo = null;
            mergedWinnerDoc.mergedInto = null;
            mergedWinnerDoc.mergedIntoCode = null;
            authoritativeClassByChildId.set(childId, winnerSyncKey);
        }

        resolvedClassDocsMap.get(winnerSyncKey)?.push(mergedWinnerDoc);

        for (let i = 1; i < sorted.length; i++) {
            const staleEntry = sorted[i];
            if (staleEntry.syncKey === winnerSyncKey) continue;

            if (!staleEntry.docData.isDeleted || staleEntry.docData.movedTo !== winnerSyncKey) {
                crossClassResolvedCount++;
                const tombstoneDoc = {
                    ...staleEntry.docData,
                    id: childId,
                    syncKey: staleEntry.syncKey,
                    isDeleted: true,
                    movedTo: winnerSyncKey,
                    deletedAt: now,
                    deletedBy: 'نقل إلى فصل آخر',
                    updatedAt: now
                };

                if (writeToCloud && onWriteCloudDoc) {
                    await onWriteCloudDoc(staleEntry.syncKey, childId, tombstoneDoc);
                }
            }
        }

        if (
            writeToCloud &&
            onWriteCloudDoc &&
            isValidProfilePic(mergedWinnerDoc.profilePic) &&
            !isValidProfilePic(winnerEntry.docData.profilePic)
        ) {
            await onWriteCloudDoc(winnerSyncKey, childId, mergedWinnerDoc);
        }
    }

    return { resolvedClassDocsMap, authoritativeClassByChildId, crossClassResolvedCount };
}
