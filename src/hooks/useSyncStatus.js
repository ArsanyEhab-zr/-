import { useEffect, useCallback, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import {
    getSyncState,
    subscribeSyncState,
    setSyncState,
    getSyncBadgeSummary
} from '../db/syncState';
import { forceInstantSync } from '../db/sync';

/**
 * useSyncStatus — Unified reactive sync status hook combining central `syncState`
 * (network, Firestore realtime metadata, active uploads, sync lifecycle) with
 * Dexie `useLiveQuery` dirty record counts across all tables.
 */
export default function useSyncStatus() {
    const syncState = useSyncExternalStore(subscribeSyncState, getSyncState, getSyncState);

    // Keep online status reactive even if mounted independently of useNetworkStatus
    useEffect(() => {
        const handleOnline = () => setSyncState({ isOnline: true });
        const handleOffline = () => setSyncState({ isOnline: false });

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);

        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, []);

    // Reactive query: counts ALL dirty records across every synced table (including servants)
    const dirtyCount = useLiveQuery(async () => {
        try {
            const isDirtyRecord = (r) => r && (r.isDirty === true || r.isDirty === 1);
            const [children, attendance, events, grades, exams, servants] = await Promise.all([
                db.children.filter(isDirtyRecord).count(),
                db.attendance.filter(isDirtyRecord).count(),
                db.events.filter(isDirtyRecord).count(),
                db.grades.filter(isDirtyRecord).count(),
                db.exams.filter(isDirtyRecord).count(),
                db.servants ? db.servants.filter(isDirtyRecord).count() : 0
            ]);
            return children + attendance + events + grades + exams + servants;
        } catch {
            return 0;
        }
    }, [], 0);

    // Mirror reactive Dexie dirtyCount into central syncState
    useEffect(() => {
        setSyncState({ dirtyCount });
    }, [dirtyCount]);

    const triggerInstantSync = useCallback(() => {
        return forceInstantSync();
    }, []);

    const summary = getSyncBadgeSummary(syncState, dirtyCount);
    const legacyStatus = !syncState.isOnline
        ? 'offline'
        : summary.isUpToDate
            ? 'synced'
            : 'syncing';

    return {
        isUpToDate: summary.isUpToDate,
        label: summary.label,
        tone: summary.tone,
        reason: summary.reason,
        dirtyCount,
        pendingCount: dirtyCount,
        isOnline: syncState.isOnline,
        isSyncing: syncState.isSyncing,
        realtimeConnected: syncState.realtimeConnected,
        fromCache: syncState.fromCache,
        lastSyncedAt: syncState.lastSyncedAt,
        triggerInstantSync,
        // Backwards-compatible field
        status: legacyStatus
    };
}
