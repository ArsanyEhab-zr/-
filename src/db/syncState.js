// Central reactive sync & upload state store (compatible with React useSyncExternalStore and Node tests)

const createInitialSyncState = () => ({
    isOnline: typeof navigator !== 'undefined' ? Boolean(navigator.onLine) : true,
    realtimeConnected: false,
    fromCache: false,
    listenerError: null,
    lastSyncError: null,
    isSyncing: false,
    dirtyCount: 0,
    activeUploadCount: 0,
    lastSyncedAt: null,
    decryptionFailures: 0
});

let currentState = createInitialSyncState();
const listeners = new Set();

function notifyListeners() {
    listeners.forEach((listener) => {
        try {
            listener();
        } catch (err) {
            console.error('[syncState] Listener error:', err);
        }
    });
}

export function getSyncState() {
    return currentState;
}

export function subscribeSyncState(listener) {
    if (typeof listener !== 'function') return () => {};
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function setSyncState(patch) {
    const partial = typeof patch === 'function' ? patch(currentState) : patch;
    if (!partial || typeof partial !== 'object') return currentState;

    let changed = false;
    const nextState = { ...currentState };
    for (const key of Object.keys(partial)) {
        if (Object.prototype.hasOwnProperty.call(nextState, key) && !Object.is(nextState[key], partial[key])) {
            nextState[key] = partial[key];
            changed = true;
        }
    }

    if (changed) {
        currentState = nextState;
        notifyListeners();
    }
    return currentState;
}

export function resetSyncState(overrides = {}) {
    currentState = {
        ...createInitialSyncState(),
        ...(overrides && typeof overrides === 'object' ? overrides : {})
    };
    notifyListeners();
    return currentState;
}

export function beginActiveUpload() {
    return setSyncState((prev) => ({
        activeUploadCount: Math.max(0, Number(prev.activeUploadCount || 0)) + 1
    }));
}

export function endActiveUpload() {
    return setSyncState((prev) => ({
        activeUploadCount: Math.max(0, Number(prev.activeUploadCount || 0) - 1)
    }));
}

export function computeIsUpToDate(state = currentState, dirtyCountOverride = null) {
    const s = state || currentState;
    const effectiveDirtyCount =
        typeof dirtyCountOverride === 'number' ? dirtyCountOverride : Number(s.dirtyCount || 0);

    return Boolean(
        s.isOnline &&
        effectiveDirtyCount === 0 &&
        s.realtimeConnected &&
        !s.fromCache &&
        !s.listenerError &&
        !s.lastSyncError &&
        !s.isSyncing &&
        Number(s.activeUploadCount || 0) === 0
    );
}

export function getSyncBadgeSummary(state = currentState, dirtyCountOverride = null) {
    const s = state || currentState;
    const effectiveDirtyCount =
        typeof dirtyCountOverride === 'number' ? dirtyCountOverride : Number(s.dirtyCount || 0);
    const upToDate = computeIsUpToDate(s, effectiveDirtyCount);

    if (upToDate) {
        return {
            isUpToDate: true,
            label: 'أنت على آخر تحديث',
            tone: 'synced',
            reason: ''
        };
    }

    if (!s.isOnline) {
        return {
            isUpToDate: false,
            label: 'خلي بالك: أنت مش على آخر تحديث',
            tone: 'offline',
            reason: effectiveDirtyCount > 0
                ? `أوفلاين • ${effectiveDirtyCount} تعديل محلي`
                : 'أوفلاين'
        };
    }

    if (Number(s.activeUploadCount || 0) > 0) {
        return {
            isUpToDate: false,
            label: 'خلي بالك: أنت مش على آخر تحديث',
            tone: 'warning',
            reason: 'جاري رفع صورة...'
        };
    }

    if (s.isSyncing) {
        return {
            isUpToDate: false,
            label: 'خلي بالك: أنت مش على آخر تحديث',
            tone: 'warning',
            reason: 'جاري المزامنة...'
        };
    }

    if (s.listenerError || s.lastSyncError) {
        return {
            isUpToDate: false,
            label: 'خلي بالك: أنت مش على آخر تحديث',
            tone: 'error',
            reason: effectiveDirtyCount > 0
                ? `تعثر الاتصال • ${effectiveDirtyCount} تعديل محلي`
                : 'تعثر الاتصال بالسحابة'
        };
    }

    if (effectiveDirtyCount > 0) {
        return {
            isUpToDate: false,
            label: 'خلي بالك: أنت مش على آخر تحديث',
            tone: 'warning',
            reason: `${effectiveDirtyCount} تعديل محلي في الانتظار`
        };
    }

    if (s.fromCache || !s.realtimeConnected) {
        return {
            isUpToDate: false,
            label: 'خلي بالك: أنت مش على آخر تحديث',
            tone: 'warning',
            reason: 'جاري التحقق من السيرفر'
        };
    }

    return {
        isUpToDate: false,
        label: 'خلي بالك: أنت مش على آخر تحديث',
        tone: 'warning',
        reason: ''
    };
}
