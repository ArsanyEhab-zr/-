import { useState, useEffect, useRef, useCallback } from 'react';
import { syncDataWithCloud } from '../db/sync';
import { setSyncState } from '../db/syncState';

/**
 * useNetworkStatus — Global hook for online/offline detection + auto-sync on reconnect, auth sign-in & visibility.
 * Mount once at App level. Automatically triggers silent background sync:
 * 1. Immediately when the browser fires the 'online' event.
 * 2. On app mount when internet connectivity is active and user is signed in.
 * 3. Immediately when 'auth-changed' or auth 'storage' events fire after sign-in.
 * 4. When the tab or app regains focus or visibility ('visibilitychange' to 'visible').
 * 5. Periodically every 90 seconds while online and visible.
 */
export default function useNetworkStatus() {
    const [isOnline, setIsOnline] = useState(navigator.onLine);
    const isSyncingRef = useRef(false);

    const runBackgroundSync = useCallback(async () => {
        if (!navigator.onLine) return;
        const currentSyncKey = String(localStorage.getItem('currentSyncKey') || '').trim();
        if (!currentSyncKey) return;
        if (isSyncingRef.current) return; // Prevent concurrent syncs
        isSyncingRef.current = true;
        try {
            const result = await syncDataWithCloud();
            console.log('[AutoSync] Background sync completed:', result.success ? 'OK' : 'ERR', result.message?.slice(0, 80));
        } catch (err) {
            console.warn('[AutoSync] Background sync failed silently:', err?.message);
        } finally {
            isSyncingRef.current = false;
        }
    }, []);

    useEffect(() => {
        setSyncState({ isOnline: navigator.onLine });

        const handleOnline = () => {
            setIsOnline(true);
            setSyncState({ isOnline: true });
            console.log('[Network] Back online — triggering background sync...');
            runBackgroundSync();
        };

        const handleOffline = () => {
            setIsOnline(false);
            setSyncState({ isOnline: false });
            console.log('[Network] Gone offline — working locally.');
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible' && navigator.onLine) {
                console.log('[Network] App tab became visible — triggering background sync...');
                runBackgroundSync();
            }
        };

        const handleFocus = () => {
            if (navigator.onLine) {
                runBackgroundSync();
            }
        };

        const handleAuthChanged = () => {
            if (navigator.onLine && String(localStorage.getItem('currentSyncKey') || '').trim()) {
                runBackgroundSync();
            }
        };

        const handleStorage = (e) => {
            if (!e || e.key === 'currentSyncKey' || e.key === 'currentServant') {
                if (navigator.onLine && String(localStorage.getItem('currentSyncKey') || '').trim()) {
                    runBackgroundSync();
                }
            }
        };

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('focus', handleFocus);
        window.addEventListener('auth-changed', handleAuthChanged);
        window.addEventListener('storage', handleStorage);

        // Initial sync on mount if online
        if (navigator.onLine) {
            runBackgroundSync();
        }

        // Periodic background sync interval (every 90s)
        const intervalId = setInterval(() => {
            if (navigator.onLine && document.visibilityState === 'visible') {
                runBackgroundSync();
            }
        }, 90000);

        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('focus', handleFocus);
            window.removeEventListener('auth-changed', handleAuthChanged);
            window.removeEventListener('storage', handleStorage);
            clearInterval(intervalId);
        };
    }, [runBackgroundSync]);

    return { isOnline, triggerSyncNow: runBackgroundSync };
}
