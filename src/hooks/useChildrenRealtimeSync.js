import { useEffect, useRef, useState } from 'react';
import { db } from '../db/database';
import { firestore } from '../db/firebase';
import { collection, collectionGroup, onSnapshot, doc } from 'firebase/firestore';
import { decryptData } from '../encryption';
import { ensureCleanChildId } from '../utils/idGenerator';
import {
    parseTimestampMs,
    getAllConfiguredOsras
} from '../utils/nameUtils';
import { isValidProfilePic, resolveProtectedProfilePic } from '../utils/imageUtils';
import {
    mergeChildRecordsPreservingPhoto,
    isSystemOrAccidentalDelete,
    getLocalChildById,
    pushDirtyRecordsOnly
} from '../db/sync';
import { setSyncState, getSyncState } from '../db/syncState';

const PRIVILEGED_KEYS = new Set(['MASTER_ACCESS', 'ADMIN_MODE', 'STAGE_ADMIN']);

function computeRealtimeSessionKey() {
    if (typeof localStorage === 'undefined') return '';
    const currentSyncKey = String(localStorage.getItem('currentSyncKey') || '').trim();
    if (!currentSyncKey) return '';
    const currentServantStr = localStorage.getItem('currentServant') || '{}';
    const configuredKeys = getAllConfiguredOsras()
        .map(o => String(o?.syncKey || '').trim())
        .filter(k => k && !PRIVILEGED_KEYS.has(k))
        .sort()
        .join(',');
    return `${currentSyncKey}::${currentServantStr}::${configuredKeys}`;
}

/**
 * Deterministically picks the winning child record when two Firestore docs within
 * the same class resolve to the same canonical ID.
 * Priority: !isDeleted > newest updatedAt > valid profilePic.
 */
function pickBetterCanonicalDoc(existing, candidate) {
    if (!existing) return candidate;
    if (!candidate) return existing;

    const existingDeleted = Boolean(existing.isDeleted || existing.deleted);
    const candidateDeleted = Boolean(candidate.isDeleted || candidate.deleted);
    if (existingDeleted !== candidateDeleted) {
        return candidateDeleted ? existing : candidate;
    }

    const existingTime = parseTimestampMs(existing.updatedAt);
    const candidateTime = parseTimestampMs(candidate.updatedAt);
    if (existingTime !== candidateTime) {
        return candidateTime > existingTime ? candidate : existing;
    }

    const existingPic = isValidProfilePic(existing.profilePic);
    const candidatePic = isValidProfilePic(candidate.profilePic);
    if (existingPic !== candidatePic) {
        return candidatePic ? candidate : existing;
    }

    return existing;
}

/**
 * useChildrenRealtimeSync — Global Real-time Firestore Listener
 *
 * Guarantees:
 * 1. Listener lifecycle is decoupled from route changes (`location.pathname`) and reacts to auth/settings changes.
 * 2. Live-subscribes to `System/mainConfig` to propagate class/church settings without reload.
 * 3. Tracks `snapshot.metadata.fromCache` and `hasPendingWrites` into central `syncState`.
 * 4. Protects `profilePic` and newer local `updatedAt` timestamps on every same-class & cross-class update.
 * 5. Safely prunes non-dirty local ghost rows on server-confirmed single-class snapshots (Dexie-only, zero Firestore writes).
 */
export function useChildrenRealtimeSync() {
    const [sessionKey, setSessionKey] = useState(computeRealtimeSessionKey);
    const unsubsRef = useRef([]);
    const snapshotQueueRef = useRef(Promise.resolve());
    const dirtyFlushTimerRef = useRef(null);

    // Subscribe to auth/storage/settings changes instead of tearing down on every route change
    useEffect(() => {
        const refreshSessionKey = () => {
            const nextKey = computeRealtimeSessionKey();
            setSessionKey(prev => (prev === nextKey ? prev : nextKey));
        };

        const handleStorage = (e) => {
            if (!e || !e.key || e.key === 'currentSyncKey' || e.key === 'currentServant' || e.key === 'appSettings') {
                refreshSessionKey();
            }
        };

        window.addEventListener('storage', handleStorage);
        window.addEventListener('auth-changed', refreshSessionKey);
        window.addEventListener('appSettings-updated', refreshSessionKey);

        return () => {
            window.removeEventListener('storage', handleStorage);
            window.removeEventListener('auth-changed', refreshSessionKey);
            window.removeEventListener('appSettings-updated', refreshSessionKey);
        };
    }, []);

    useEffect(() => {
        unsubsRef.current.forEach(unsub => {
            try { unsub(); } catch { /* ignore */ }
        });
        unsubsRef.current = [];

        if (dirtyFlushTimerRef.current) {
            clearTimeout(dirtyFlushTimerRef.current);
            dirtyFlushTimerRef.current = null;
        }

        const currentSyncKey = String(localStorage.getItem('currentSyncKey') || '').trim();
        const currentServantStr = localStorage.getItem('currentServant') || '{}';

        if (!currentSyncKey) {
            setSyncState({
                realtimeConnected: false,
                fromCache: false,
                listenerError: null
            });
            return;
        }

        let parsedServant = {};
        try {
            parsedServant = JSON.parse(currentServantStr);
        } catch { /* ignore */ }

        const allowedClasses = (parsedServant.allowedClasses || [])
            .map(k => String(k || '').trim())
            .filter(Boolean);
        const isMaster =
            currentSyncKey === 'MASTER_ACCESS' ||
            currentSyncKey === 'ADMIN_MODE' ||
            parsedServant.role === 'كاهن' ||
            parsedServant.role === 'أدمن مساعد' ||
            parsedServant.role === 'Super Admin';
        const isStageAdmin = currentSyncKey === 'STAGE_ADMIN' || parsedServant.role === 'أمين مرحلة';

        const scheduleDirtyFlush = () => {
            if (typeof navigator !== 'undefined' && !navigator.onLine) return;
            if (dirtyFlushTimerRef.current) return;
            dirtyFlushTimerRef.current = setTimeout(() => {
                dirtyFlushTimerRef.current = null;
                pushDirtyRecordsOnly().catch(err => {
                    console.warn('[RealtimeSync] Dirty flush warning:', err?.message);
                });
            }, 600);
        };

        const reportSnapshotMetadata = (snapshot) => {
            const fromCache = Boolean(snapshot?.metadata?.fromCache);
            setSyncState({
                realtimeConnected: true,
                fromCache,
                listenerError: null,
                lastSyncedAt: !fromCache ? Date.now() : getSyncState().lastSyncedAt
            });
        };

        const reportListenerError = (label, err) => {
            console.warn(`[RealtimeSync] ${label}:`, err?.message || err);
            setSyncState({
                realtimeConnected: false,
                listenerError: err?.message || 'listener_error'
            });
        };

        /**
         * Processes a single Firestore children snapshot sequentially through a promise queue
         * so multi-class snapshots never race each other.
         */
        const processSnapshotInternal = async (snapshot, targetClassKey = null) => {
            if (!snapshot) return;

            reportSnapshotMetadata(snapshot);

            try {
                const changes = snapshot.docChanges();
                const toSoftDeleteRecords = [];
                const toPut = [];
                const now = Date.now();
                let encounteredDirtyBlocker = false;

                const normalizedTargetClassKey = targetClassKey ? String(targetClassKey).trim() : '';
                const effectiveClassKey = normalizedTargetClassKey || (
                    !isMaster && !isStageAdmin && !PRIVILEGED_KEYS.has(currentSyncKey)
                        ? currentSyncKey
                        : ''
                );

                // 1. Parse all valid docs in the snapshot and build deterministic canonical map keyed by `${syncKey}::${cleanId}`
                const cloudDocIds = new Set();
                const canonicalByKey = new Map();

                for (const docSnap of snapshot.docs) {
                    if (docSnap.id === '_placeholder') continue;
                    const rawData = docSnap.data();
                    if (!rawData || rawData.placeholder || rawData.isPlaceholder) continue;

                    const data = rawData.payload ? decryptData(rawData.payload) : { ...rawData };
                    if (!data || typeof data !== 'object') continue;

                    if (rawData.isDeleted === true || rawData.deleted === true) {
                        data.isDeleted = true;
                        data.deleted = true;
                    }
                    if (rawData.movedTo) data.movedTo = rawData.movedTo;
                    if (rawData.mergedInto && !data.mergedInto) data.mergedInto = rawData.mergedInto;
                    if (rawData.mergedIntoCode && !data.mergedIntoCode) data.mergedIntoCode = rawData.mergedIntoCode;
                    if (rawData.archiveReason && !data.archiveReason) data.archiveReason = rawData.archiveReason;
                    if (rawData.deletedAt && !data.deletedAt) data.deletedAt = rawData.deletedAt;
                    if (rawData.deletedBy && !data.deletedBy) data.deletedBy = rawData.deletedBy;
                    if (rawData.updatedAt && parseTimestampMs(rawData.updatedAt) > parseTimestampMs(data.updatedAt)) {
                        data.updatedAt = rawData.updatedAt;
                    }

                    const docParentKey = String(docSnap.ref?.parent?.parent?.id || effectiveClassKey || data.syncKey || '').trim();
                    const cleanId = String(ensureCleanChildId(data.id || docSnap.id, data.gender));
                    const normalizedDoc = {
                        ...data,
                        id: cleanId,
                        syncKey: docParentKey,
                        _rawId: docSnap.id,
                        _firestoreDocId: docSnap.id
                    };

                    cloudDocIds.add(cleanId);
                    cloudDocIds.add(String(docSnap.id));

                    const compositeKey = `${docParentKey}::${cleanId}`;
                    const prevWinner = canonicalByKey.get(compositeKey);
                    canonicalByKey.set(compositeKey, pickBetterCanonicalDoc(prevWinner, normalizedDoc));
                }

                // 2. Process incremental changes
                for (const change of changes) {
                    const docId = change.doc.id;
                    if (docId === '_placeholder') continue;

                    const docParentKey = String(change.doc.ref?.parent?.parent?.id || effectiveClassKey || '').trim();
                    const rawData = change.doc.data();
                    const data = rawData?.payload ? decryptData(rawData.payload) : (rawData ? { ...rawData } : null);
                    if (data && typeof data === 'object') {
                        if (rawData?.isDeleted === true || rawData?.deleted === true) {
                            data.isDeleted = true;
                            data.deleted = true;
                        }
                        if (rawData?.movedTo) data.movedTo = rawData.movedTo;
                        if (rawData?.mergedInto && !data.mergedInto) data.mergedInto = rawData.mergedInto;
                        if (rawData?.mergedIntoCode && !data.mergedIntoCode) data.mergedIntoCode = rawData.mergedIntoCode;
                        if (rawData?.archiveReason && !data.archiveReason) data.archiveReason = rawData.archiveReason;
                        if (rawData?.deletedAt && !data.deletedAt) data.deletedAt = rawData.deletedAt;
                        if (rawData?.deletedBy && !data.deletedBy) data.deletedBy = rawData.deletedBy;
                        if (rawData?.updatedAt && parseTimestampMs(rawData.updatedAt) > parseTimestampMs(data.updatedAt)) {
                            data.updatedAt = rawData.updatedAt;
                        }
                    }

                    const cleanId = String(ensureCleanChildId(data?.id || docId, data?.gender));
                    const localChild = await getLocalChildById(cleanId);

                    if (change.type === 'removed') {
                        if (localChild) {
                            if (localChild.isDirty) {
                                encounteredDirtyBlocker = true;
                            } else {
                                const localKey = String(localChild.syncKey || '').trim();
                                if (!docParentKey || !localKey || localKey === docParentKey) {
                                    toSoftDeleteRecords.push({
                                        ...localChild,
                                        id: cleanId,
                                        syncKey: localKey || docParentKey,
                                        isDeleted: true,
                                        deleted: true,
                                        deletedAt: localChild.deletedAt || now,
                                        deletedBy: localChild.deletedBy || 'حذف سحابي مباشر',
                                        isDirty: false
                                    });
                                }
                            }
                        }
                        continue;
                    }

                    if (change.type === 'added' || change.type === 'modified') {
                        if (!data || rawData?.placeholder || rawData?.isPlaceholder) continue;

                        const incomingSyncKey = String(docParentKey || data.syncKey || localChild?.syncKey || '').trim();
                        const canonicalSource = canonicalByKey.get(`${incomingSyncKey}::${cleanId}`) || data;
                        const localKey = String(localChild?.syncKey || '').trim();

                        // Cross-class guard: NEVER let another class's tombstone or older/tied copy overwrite an active local child
                        if (localChild && localKey && incomingSyncKey && localKey !== incomingSyncKey) {
                            const localTime = parseTimestampMs(localChild.updatedAt);
                            const incomingTime = parseTimestampMs(canonicalSource.updatedAt);

                            if (canonicalSource.isDeleted || canonicalSource.deleted || canonicalSource.movedTo) {
                                continue;
                            }

                            if (localChild.isDirty) {
                                encounteredDirtyBlocker = true;
                                continue;
                            }

                            if (!localChild.isDeleted && !localChild.deleted && localTime >= incomingTime) {
                                continue;
                            }
                        }

                        // Handle incoming soft-deletion (`isDeleted: true` or `deleted: true`)
                        if (canonicalSource.isDeleted || canonicalSource.deleted) {
                            if (
                                canonicalSource.movedTo &&
                                localChild &&
                                localKey === String(canonicalSource.movedTo).trim() &&
                                !localChild.isDeleted &&
                                !localChild.deleted
                            ) {
                                continue;
                            }

                            if (localChild && localChild.isDirty) {
                                encounteredDirtyBlocker = true;
                                continue;
                            }

                            const restoredAt = parseTimestampMs(localChild?.restoredAt);
                            const deletedAt = Math.max(
                                parseTimestampMs(canonicalSource.deletedAt),
                                parseTimestampMs(canonicalSource.updatedAt)
                            );
                            if (localChild && restoredAt > deletedAt) {
                                continue;
                            }

                            const mergedTombstone = mergeChildRecordsPreservingPhoto(canonicalSource, localChild);
                            const { _rawId, _docId, _collectionSyncKey, ...cleanTombstone } = mergedTombstone;
                            toSoftDeleteRecords.push({
                                ...cleanTombstone,
                                id: cleanId,
                                syncKey: incomingSyncKey,
                                isDeleted: true,
                                deleted: true,
                                deletedAt: canonicalSource.deletedAt || localChild?.deletedAt || now,
                                deletedBy: canonicalSource.deletedBy || localChild?.deletedBy || '',
                                movedTo: canonicalSource.movedTo || null,
                                mergedInto: canonicalSource.mergedInto || canonicalSource.mergedIntoCode || localChild?.mergedInto || null,
                                mergedIntoCode: canonicalSource.mergedIntoCode || canonicalSource.mergedInto || localChild?.mergedIntoCode || null,
                                isDirty: false
                            });
                            continue;
                        }

                        // Incoming record is active (`!canonicalSource.isDeleted`):
                        // 1. Preserve uncommitted offline changes on this device and schedule fast dirty push
                        if (localChild && localChild.isDirty && !localChild.isDeleted && !localChild.deleted) {
                            encounteredDirtyBlocker = true;
                            if (
                                !isValidProfilePic(localChild.profilePic) &&
                                isValidProfilePic(canonicalSource.profilePic) &&
                                localChild.photoExplicitlyRemoved !== true
                            ) {
                                await db.children.update(localChild.id, {
                                    profilePic: resolveProtectedProfilePic(localChild, canonicalSource),
                                    photoExplicitlyRemoved: false
                                });
                            }
                            continue;
                        }

                        // 2. Strict timestamp guard on SAME-CLASS updates: never overwrite a newer active local record with an older snapshot
                        if (localChild && !localChild.isDeleted && !localChild.deleted) {
                            const localTime = parseTimestampMs(localChild.updatedAt);
                            const incomingTime = parseTimestampMs(canonicalSource.updatedAt);
                            if (localTime > incomingTime) {
                                if (
                                    !isValidProfilePic(localChild.profilePic) &&
                                    isValidProfilePic(canonicalSource.profilePic) &&
                                    localChild.photoExplicitlyRemoved !== true
                                ) {
                                    await db.children.update(localChild.id, {
                                        profilePic: resolveProtectedProfilePic(localChild, canonicalSource),
                                        photoExplicitlyRemoved: false
                                    });
                                }
                                continue;
                            }
                        }

                        // 3. Respect explicit human servant soft-deletes unless restored more recently on cloud
                        if (
                            localChild &&
                            (localChild.isDeleted || localChild.deleted) &&
                            !isSystemOrAccidentalDelete(localChild) &&
                            !localChild.archiveReason &&
                            !localChild.mergedInto &&
                            !localChild.mergedIntoCode
                        ) {
                            if (localChild.isDirty) {
                                encounteredDirtyBlocker = true;
                            }
                            const cloudRestoredAt = parseTimestampMs(canonicalSource.restoredAt);
                            const localDeletedAt = Math.max(
                                parseTimestampMs(localChild.deletedAt),
                                parseTimestampMs(localChild.updatedAt)
                            );
                            if (cloudRestoredAt <= localDeletedAt) {
                                continue;
                            }
                        }

                        // 4. Merge cloud record with local record while ALWAYS protecting `profilePic`
                        const merged = mergeChildRecordsPreservingPhoto(canonicalSource, localChild);
                        const { _rawId, _docId, _collectionSyncKey, ...cleanRecord } = merged;

                        toPut.push({
                            ...cleanRecord,
                            id: cleanId,
                            syncKey: incomingSyncKey,
                            _firestoreDocId: canonicalSource._firestoreDocId || docId,
                            isDirty: false,
                            deleted: false,
                            isDeleted: false,
                            deletedAt: null,
                            deletedBy: null,
                            movedTo: null,
                            archiveReason: null,
                            mergedInto: null,
                            mergedIntoCode: null,
                            photoExplicitlyRemoved: isValidProfilePic(cleanRecord.profilePic)
                                ? false
                                : Boolean(cleanRecord.photoExplicitlyRemoved),
                            updatedAt: canonicalSource.updatedAt || now
                        });
                    }
                }

                // 3. Apply updates to local Dexie
                if (toSoftDeleteRecords.length > 0) {
                    await db.children.bulkPut(toSoftDeleteRecords);
                }

                if (toPut.length > 0) {
                    await db.children.bulkPut(toPut);
                }

                // 4. Safe ghost pruning (STRICTLY LOCAL DEXIE ONLY, ZERO FIRESTORE WRITES):
                // Only when snapshot is confirmed from server (not cache, no pending writes),
                // scoped to a single real class, and non-empty.
                const isServerConfirmed = !snapshot.metadata?.fromCache && !snapshot.metadata?.hasPendingWrites;
                const isScopedClass = Boolean(normalizedTargetClassKey && !PRIVILEGED_KEYS.has(normalizedTargetClassKey));
                if (isServerConfirmed && isScopedClass && snapshot.docs.length > 0 && cloudDocIds.size > 0) {
                    const localClassRows = await db.children.where('syncKey').equals(normalizedTargetClassKey).toArray();
                    const ghostIds = [];
                    for (const row of localClassRows) {
                        if (!row) continue;
                        if (row.isDirty === true || row.isDirty === 1) continue;
                        if (row.isDeleted === true || row.deleted === true) continue;
                        const rowId = String(row.id || '').trim();
                        if (!rowId) continue;
                        if (!cloudDocIds.has(rowId)) {
                            ghostIds.push(row.id);
                        }
                    }
                    if (ghostIds.length > 0) {
                        await db.children.bulkDelete(ghostIds);
                        console.log(`[RealtimeSync] Pruned ${ghostIds.length} ghost local Dexie rows in class ${normalizedTargetClassKey}.`);
                    }
                }

                if (encounteredDirtyBlocker) {
                    scheduleDirtyFlush();
                }
            } catch (err) {
                console.warn('[RealtimeSync] Snapshot processing warning:', err);
            }
        };

        const handleSnapshot = (snapshot, targetClassKey = null) => {
            snapshotQueueRef.current = snapshotQueueRef.current
                .then(() => processSnapshotInternal(snapshot, targetClassKey))
                .catch(err => console.warn('[RealtimeSync] Queue error:', err));
        };

        /**
         * Process Firestore snapshot changes for attendance in real time
         */
        const processAttendanceSnapshotInternal = async (snapshot, targetClassKey = null) => {
            if (!snapshot) return;
            reportSnapshotMetadata(snapshot);

            try {
                const changes = snapshot.docChanges();
                const now = new Date().toISOString();
                let encounteredDirtyBlocker = false;

                for (const change of changes) {
                    const docId = change.doc.id;
                    if (docId === '_placeholder') continue;
                    const rawData = change.doc.data();
                    if (!rawData || rawData.placeholder || rawData.isPlaceholder) continue;

                    const data = rawData.payload ? decryptData(rawData.payload) : rawData;
                    if (!data || !data.date || !data.childId || !data.type) continue;

                    const date = String(data.date);
                    const childId = String(data.childId);
                    const type = String(data.type);
                    const sessionToken = String(data.sessionId || data.sessionKey || type);

                    const existingRecords = await db.attendance
                        .where('date')
                        .equals(date)
                        .filter(a => String(a.childId) === childId && String(a.sessionId || a.sessionKey || a.type) === sessionToken)
                        .toArray();

                    if (change.type === 'removed' || data.isDeleted || data.deleted) {
                        for (const rec of existingRecords) {
                            if (rec.isDirty) {
                                encounteredDirtyBlocker = true;
                            } else {
                                try { await db.attendance.delete(rec.id); } catch { /* ignore */ }
                            }
                        }
                    } else if (change.type === 'added' || change.type === 'modified') {
                        const docParentKey = change.doc.ref?.parent?.parent?.id;
                        const effectiveSyncKey = String(targetClassKey || docParentKey || data.syncKey || '').trim();
                        if (!effectiveSyncKey || PRIVILEGED_KEYS.has(effectiveSyncKey)) continue;

                        const { id: _foreignId, ...cleanAttData } = data;
                        const attPayload = {
                            ...cleanAttData,
                            childId,
                            type,
                            sessionId: sessionToken,
                            sessionKey: sessionToken,
                            syncKey: effectiveSyncKey,
                            status: data.status || 'present',
                            isDirty: false,
                            isDeleted: false,
                            updatedAt: data.updatedAt || now
                        };

                        if (existingRecords.length > 0) {
                            const first = existingRecords[0];
                            const incomingTime = parseTimestampMs(attPayload.updatedAt);
                            const localTime = parseTimestampMs(first.updatedAt);
                            if (first.isDirty) {
                                encounteredDirtyBlocker = true;
                            } else if (incomingTime >= localTime) {
                                await db.attendance.put({ ...attPayload, id: first.id });
                            }
                            for (let i = 1; i < existingRecords.length; i++) {
                                try { await db.attendance.delete(existingRecords[i].id); } catch { /* ignore */ }
                            }
                        } else {
                            await db.attendance.add(attPayload);
                        }
                    }
                }

                if (encounteredDirtyBlocker) {
                    scheduleDirtyFlush();
                }
            } catch (err) {
                console.warn('[RealtimeSync] Attendance snapshot error:', err);
            }
        };

        const handleAttendanceSnapshot = (snapshot, targetClassKey = null) => {
            snapshotQueueRef.current = snapshotQueueRef.current
                .then(() => processAttendanceSnapshotInternal(snapshot, targetClassKey))
                .catch(err => console.warn('[RealtimeSync] Attendance queue error:', err));
        };

        const snapshotOpts = { includeMetadataChanges: true };

        try {
            // Live System/mainConfig listener: keeps appSettings synchronized in real time across devices
            const mainConfigRef = doc(firestore, 'System', 'mainConfig');
            unsubsRef.current.push(onSnapshot(
                mainConfigRef,
                (docSnap) => {
                    if (!docSnap.exists()) return;
                    if (localStorage.getItem('pendingStructureSync') === 'true') return;
                    const cloudSettings = docSnap.data();
                    if (!cloudSettings) return;
                    try {
                        const localRaw = localStorage.getItem('appSettings') || '{}';
                        const localParsed = JSON.parse(localRaw);
                        const merged = { ...localParsed, ...cloudSettings };
                        const mergedStr = JSON.stringify(merged);
                        if (mergedStr !== localRaw) {
                            localStorage.setItem('appSettings', mergedStr);
                            window.dispatchEvent(new Event('appSettings-updated'));
                        }
                    } catch (err) {
                        console.warn('[RealtimeSync] mainConfig merge warning:', err?.message);
                    }
                },
                (err) => {
                    console.warn('[RealtimeSync] mainConfig listener error:', err?.message);
                }
            ));

            if (isMaster && (currentSyncKey === 'MASTER_ACCESS' || currentSyncKey === 'ADMIN_MODE')) {
                const allConfiguredOsras = getAllConfiguredOsras();
                const activeOsraKeys = allConfiguredOsras
                    .map(o => String(o?.syncKey || '').trim())
                    .filter(k => k && !PRIVILEGED_KEYS.has(k));

                if (activeOsraKeys.length > 0) {
                    for (const classKey of activeOsraKeys) {
                        const childRef = collection(firestore, 'Osras', classKey, 'children');
                        const attRef = collection(firestore, 'Osras', classKey, 'attendance');

                        unsubsRef.current.push(onSnapshot(
                            childRef,
                            snapshotOpts,
                            snap => handleSnapshot(snap, classKey),
                            err => reportListenerError(`Class ${classKey} error`, err)
                        ));
                        unsubsRef.current.push(onSnapshot(
                            attRef,
                            snapshotOpts,
                            snap => handleAttendanceSnapshot(snap, classKey),
                            err => reportListenerError(`Class ${classKey} attendance error`, err)
                        ));
                    }
                } else {
                    const q = collectionGroup(firestore, 'children');
                    unsubsRef.current.push(onSnapshot(
                        q,
                        snapshotOpts,
                        snap => handleSnapshot(snap, null),
                        err => reportListenerError('Master query error', err)
                    ));
                    const attGroup = collectionGroup(firestore, 'attendance');
                    unsubsRef.current.push(onSnapshot(
                        attGroup,
                        snapshotOpts,
                        snap => handleAttendanceSnapshot(snap, null),
                        err => reportListenerError('Master attendance query error', err)
                    ));
                }
            } else if (isStageAdmin && currentSyncKey === 'STAGE_ADMIN') {
                for (const classKey of allowedClasses) {
                    const childRef = collection(firestore, 'Osras', classKey, 'children');
                    const attRef = collection(firestore, 'Osras', classKey, 'attendance');

                    unsubsRef.current.push(onSnapshot(
                        childRef,
                        snapshotOpts,
                        snap => handleSnapshot(snap, classKey),
                        err => reportListenerError(`Stage class ${classKey} error`, err)
                    ));
                    unsubsRef.current.push(onSnapshot(
                        attRef,
                        snapshotOpts,
                        snap => handleAttendanceSnapshot(snap, classKey),
                        err => reportListenerError(`Stage class ${classKey} attendance error`, err)
                    ));
                }
            } else {
                const childRef = collection(firestore, 'Osras', currentSyncKey, 'children');
                const attRef = collection(firestore, 'Osras', currentSyncKey, 'attendance');

                unsubsRef.current.push(onSnapshot(
                    childRef,
                    snapshotOpts,
                    snap => handleSnapshot(snap, currentSyncKey),
                    err => reportListenerError(`Class ${currentSyncKey} error`, err)
                ));
                unsubsRef.current.push(onSnapshot(
                    attRef,
                    snapshotOpts,
                    snap => handleAttendanceSnapshot(snap, currentSyncKey),
                    err => reportListenerError(`Class ${currentSyncKey} attendance error`, err)
                ));
            }
        } catch (setupErr) {
            reportListenerError('Failed to initialize Firestore listener', setupErr);
        }

        return () => {
            if (dirtyFlushTimerRef.current) {
                clearTimeout(dirtyFlushTimerRef.current);
                dirtyFlushTimerRef.current = null;
            }
            unsubsRef.current.forEach(unsub => {
                try { unsub(); } catch { /* ignore */ }
            });
            unsubsRef.current = [];
        };
    }, [sessionKey]);
}

export default useChildrenRealtimeSync;
export { useChildrenRealtimeSync as useRealtimeChildren };
