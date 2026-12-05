import { isParentEdition } from '../config/tenantConfig.js';

export const STRICT_ADMIN_SYNC_KEYS = ['MASTER_ACCESS', 'ADMIN_MODE'];
export const STRICT_ADMIN_ROLES = ['Super Admin', 'أدمن النظام', 'كاهن', 'أدمن مساعد'];

function readLocalStorageSafe(key) {
    if (typeof localStorage === 'undefined') return '';
    try {
        return localStorage.getItem(key) || '';
    } catch (_) {
        return '';
    }
}

/**
 * Strict Admin-only session guard used to isolate Admin-exclusive hubs (such as "فصل الخدام").
 * Rejects:
 *   - kenonia-parent edition (always false)
 *   - unauthenticated sessions
 *   - regular class servants (خادم / تاسوني / أمين أسرة / أمين خدمة)
 *   - STAGE_ADMIN (أمين مرحلة)
 *   - Super Admin impersonation sessions (unless allowDuringImpersonation is explicitly true)
 *
 * Accepts optional overrides for pure unit testing without touching browser storage.
 */
export function isStrictAdminSession(options = {}) {
    const {
        allowDuringImpersonation = false,
        editionOverride = null,
        syncKeyOverride = null,
        servantOverride = null,
        isImpersonatingOverride = null,
        masterSyncKeyOverride = null
    } = options || {};

    // Layer 1: Hard edition gate — NEVER available in kenonia-parent
    const isParent = editionOverride !== null
        ? String(editionOverride).trim().toLowerCase() === 'parent'
        : isParentEdition();
    if (isParent) return false;

    const rawSyncKey = syncKeyOverride !== null
        ? syncKeyOverride
        : readLocalStorageSafe('currentSyncKey');
    const syncKey = String(rawSyncKey || '').trim();
    if (!syncKey) return false;

    // Layer 2: Reject impersonated sessions (previewing a single class as servant)
    const isImpersonating = isImpersonatingOverride !== null
        ? Boolean(isImpersonatingOverride)
        : readLocalStorageSafe('isSuperAdminImpersonating') === 'true';
    if (isImpersonating && !allowDuringImpersonation) return false;

    let servant = servantOverride;
    if (servant === null || servant === undefined) {
        const rawServant = readLocalStorageSafe('currentServant');
        try {
            servant = rawServant ? JSON.parse(rawServant) : {};
        } catch (_) {
            servant = {};
        }
    }

    const role = String(servant?.role || '').trim();

    // Layer 3: Explicitly exclude STAGE_ADMIN / أمين مرحلة
    if (syncKey === 'STAGE_ADMIN' || role === 'أمين مرحلة') {
        return false;
    }

    const effectiveKey = isImpersonating
        ? String(
            masterSyncKeyOverride !== null
                ? masterSyncKeyOverride
                : readLocalStorageSafe('masterSyncKey')
        ).trim()
        : syncKey;

    if (effectiveKey === 'STAGE_ADMIN') return false;

    return STRICT_ADMIN_SYNC_KEYS.includes(effectiveKey) || STRICT_ADMIN_ROLES.includes(role);
}
