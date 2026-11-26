import { getAllConfiguredOsras, parseTimestampMs } from './nameUtils.js';

const PRIVILEGED_KEYS = new Set([
    'MASTER_ACCESS',
    'ADMIN_MODE',
    'STAGE_ADMIN',
    'ALL_CHURCH',
    'ALL',
    'GLOBAL'
]);

export function isPrivilegedSyncKey(key) {
    const clean = String(key || '').trim();
    if (!clean) return true;
    return PRIVILEGED_KEYS.has(clean.toUpperCase());
}

/**
 * Strictly determines whether a child record is active (not soft-deleted, merged, or placeholder).
 */
export function isActiveChildRecord(child) {
    if (!child || typeof child !== 'object') return false;
    if (child.isPlaceholder === true || String(child.id || '').trim() === '_placeholder') return false;
    if (child.deleted === true || child.isDeleted === true) return false;
    if (Boolean(child.mergedIntoCode) || Boolean(child.mergedInto)) return false;
    if (String(child.status || '').trim().toLowerCase() === 'deleted') return false;

    const id = String(child.id || '').trim();
    const name = String(child.name || '').trim();
    if (!id || !name) return false;

    const sKey = String(child.syncKey || '').trim();
    if (isPrivilegedSyncKey(sKey)) return false;

    return true;
}

/**
 * Normalizes any configuredClasses input into a Set of valid class syncKeys:
 * - Set<string>
 * - Array<string | { syncKey }>
 * - appSettings object (with `services` / `khedmas` / `osras`)
 * - null / undefined -> reads from localStorage via getAllConfiguredOsras()
 */
export function extractConfiguredSyncKeySet(configuredClasses = null) {
    const keySet = new Set();

    const addKey = (raw) => {
        const clean = String(raw || '').trim();
        if (clean && !isPrivilegedSyncKey(clean)) {
            keySet.add(clean);
        }
    };

    if (configuredClasses instanceof Set) {
        for (const item of configuredClasses) addKey(item);
        return keySet;
    }

    if (Array.isArray(configuredClasses)) {
        for (const item of configuredClasses) {
            if (typeof item === 'string' || typeof item === 'number') {
                addKey(item);
            } else if (item && typeof item === 'object') {
                addKey(item.syncKey || item.id);
            }
        }
        return keySet;
    }

    if (configuredClasses && typeof configuredClasses === 'object') {
        const osras = getAllConfiguredOsras(configuredClasses);
        for (const o of osras) addKey(o.syncKey);
        return keySet;
    }

    // Fallback: read from localStorage (safe in Node tests where localStorage may not exist)
    if (typeof localStorage !== 'undefined') {
        const osras = getAllConfiguredOsras();
        for (const o of osras) addKey(o.syncKey);
    }

    return keySet;
}

/**
 * Single Source of Truth for counting and displaying active students across ALL pages.
 *
 * Strictly:
 * 1. Excludes `deleted === true`, `isDeleted === true`, `Boolean(mergedIntoCode)`, `Boolean(mergedInto)`,
 *    and `status === 'deleted'`.
 * 2. Excludes orphaned records whose `syncKey` is NOT in the active configured class keys.
 * 3. Deduplicates strictly by `id`, keeping the record with the newest `updatedAt` timestamp.
 *
 * @param {Array<Object>} allChildren
 * @param {Array|Set|Object|null} [configuredClasses]
 * @param {Object} [options]
 * @param {string} [options.syncKey] - Optional exact class filter
 * @param {Array<string>} [options.allowedSyncKeys] - Optional stage-admin class whitelist
 * @returns {Array<Object>}
 */
export function getActiveValidChildren(allChildren = [], configuredClasses = null, options = {}) {
    if (!Array.isArray(allChildren) || allChildren.length === 0) return [];

    const configuredSet = extractConfiguredSyncKeySet(configuredClasses);

    let allowedSet = null;
    if (Array.isArray(options.allowedSyncKeys)) {
        allowedSet = new Set(
            options.allowedSyncKeys
                .map(k => String(k || '').trim())
                .filter(k => k && !isPrivilegedSyncKey(k))
        );
    }

    const explicitKey = options.syncKey ? String(options.syncKey).trim() : '';
    const useExplicitKey = explicitKey && !isPrivilegedSyncKey(explicitKey);

    const bestById = new Map();

    for (const child of allChildren) {
        if (!isActiveChildRecord(child)) continue;

        const childSyncKey = String(child.syncKey || '').trim();

        if (configuredSet.size > 0 && !configuredSet.has(childSyncKey)) {
            continue;
        }
        if (allowedSet !== null && !allowedSet.has(childSyncKey)) {
            continue;
        }
        if (useExplicitKey && childSyncKey !== explicitKey) {
            continue;
        }

        const childId = String(child.id).trim();
        const existing = bestById.get(childId);
        if (!existing) {
            bestById.set(childId, child);
        } else {
            const newTs = parseTimestampMs(child.updatedAt);
            const oldTs = parseTimestampMs(existing.updatedAt);
            if (newTs > oldTs) {
                bestById.set(childId, child);
            } else if (newTs === oldTs) {
                const newHasPic = Boolean(child.profilePic && String(child.profilePic).trim().length > 10);
                const oldHasPic = Boolean(existing.profilePic && String(existing.profilePic).trim().length > 10);
                if (newHasPic && !oldHasPic) {
                    bestById.set(childId, child);
                }
            }
        }
    }

    return Array.from(bestById.values());
}

export default getActiveValidChildren;
