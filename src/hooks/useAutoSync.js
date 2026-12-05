import { useRef, useCallback, useEffect } from 'react';
import { pushDirtyRecordsOnly } from '../db/sync';

/**
 * useAutoSync — Smart write trigger hook.
 * After any local Dexie write, call triggerAutoSync() to schedule a fast debounced dirty-only push.
 * Also provides triggerAutoSyncImmediate() to push immediately without debounce.
 * If another edit arrives mid-push, queues a follow-up pass so no edit is silently dropped.
 */
export default function useAutoSync(debounceMs = 1500) {
    const timerRef = useRef(null);
    const isSyncingRef = useRef(false);
    const pendingRetryRef = useRef(false);

    const performSync = useCallback(async () => {
        if (!navigator.onLine) return;
        if (isSyncingRef.current) {
            pendingRetryRef.current = true;
            return;
        }
        isSyncingRef.current = true;
        try {
            do {
                pendingRetryRef.current = false;
                try {
                    const result = await pushDirtyRecordsOnly();
                    console.log('[SmartSync] Background dirty push completed:', result.success ? 'OK' : 'WARN');
                } catch (err) {
                    console.warn('[SmartSync] Background dirty push failed silently:', err?.message);
                }
            } while (pendingRetryRef.current && navigator.onLine);
        } finally {
            isSyncingRef.current = false;
        }
    }, []);

    const triggerAutoSync = useCallback(() => {
        if (!navigator.onLine) return;

        if (isSyncingRef.current) {
            pendingRetryRef.current = true;
            return;
        }

        if (timerRef.current) {
            clearTimeout(timerRef.current);
        }

        timerRef.current = setTimeout(() => {
            timerRef.current = null;
            performSync();
        }, debounceMs);
    }, [debounceMs, performSync]);

    const triggerAutoSyncImmediate = useCallback(() => {
        if (timerRef.current) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
        }
        performSync();
    }, [performSync]);

    useEffect(() => {
        return () => {
            if (timerRef.current) clearTimeout(timerRef.current);
        };
    }, []);

    return { triggerAutoSync, triggerAutoSyncImmediate };
}
