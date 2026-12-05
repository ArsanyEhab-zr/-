/**
 * Clean, Non-Destructive Image Utility Pipeline for Koinonia
 *
 * Guarantees:
 * 1. NEVER overwrites `db.children` / `db.servants` as a side-effect during Excel export or rendering.
 * 2. NEVER over-compresses images to blurry 4KB thumbnails before Cloudinary upload.
 * 3. NEVER injects broken `c_thumb,g_face` transformations onto Cloudinary URLs.
 * 4. ALWAYS preserves valid non-empty `profilePic` during sync merges unless `photoExplicitlyRemoved === true`.
 * 5. Provides unified servant photo resolution (`getServantPhotoUrl`) across `profilePic` / `photoURL` / `profileImage`.
 */

/**
 * Clean SVG avatar fallback (for UI rendering fallback ONLY — never persisted to DB).
 */
export const DEFAULT_AVATAR_DATA_URI =
    'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMjggMTI4IiB3aWR0aD0iMTI4IiBoZWlnaHQ9IjEyOCI+PHJlY3Qgd2lkdGg9IjEyOCIgaGVpZ2h0PSIxMjgiIHJ4PSI2NCIgZmlsbD0iI2YxZjVmOSIvPjxjaXJjbGUgY3g9IjY0IiBjeT0iNTAiIHI9IjI0IiBmaWxsPSIjOTRhM2I4Ii8+PHBhdGggZD0iTTY0IDgyYy0yNCAwLTQyIDE2LTQyIDM0djEyaDg0di0xMmMwLTE4LTE4LTM0LTQyLTM0eiIgZmlsbD0iIzk0YTNiOCIvPjwvc3ZnPg==';

/**
 * Checks whether a value is a genuine, non-placeholder profile picture URL or Data URI.
 */
export function isValidProfilePic(val) {
    if (!val || typeof val !== 'string') return false;
    const trimmed = val.trim();
    if (!trimmed) return false;
    if (
        trimmed === DEFAULT_AVATAR_DATA_URI ||
        trimmed === 'لا توجد صورة' ||
        trimmed === 'غير متوفر' ||
        trimmed === 'لا يوجد' ||
        trimmed === 'null' ||
        trimmed === 'undefined'
    ) {
        return false;
    }
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        return trimmed.length > 15;
    }
    if (trimmed.startsWith('data:image/')) {
        return !trimmed.startsWith('data:image/svg+xml') && trimmed.length > 100;
    }
    return false;
}

/**
 * Strict validator before persisting an image string to Dexie or Firestore.
 */
export function isValidPersistableImage(val) {
    if (!isValidProfilePic(val)) return false;
    const trimmed = val.trim();
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        return trimmed.length > 15;
    }
    if (trimmed.startsWith('data:image/')) {
        return !trimmed.startsWith('data:image/svg+xml') && trimmed.length > 100;
    }
    return false;
}

/**
 * Protects `profilePic` when merging two child records (Cloud vs Local in Push/Pull/Realtime sync).
 * Always preserves a valid non-empty photo unless `photoExplicitlyRemoved === true` and no valid new photo is present.
 */
export function resolveProtectedProfilePic(primaryRecord, secondaryRecord) {
    const primaryPic = primaryRecord?.profilePic;
    const secondaryPic = secondaryRecord?.profilePic;

    if (isValidProfilePic(primaryPic)) {
        return getRawCloudinaryUrl(primaryPic.trim());
    }
    if (primaryRecord?.photoExplicitlyRemoved === true) {
        return '';
    }
    if (isValidProfilePic(secondaryPic) && secondaryRecord?.photoExplicitlyRemoved !== true) {
        return getRawCloudinaryUrl(secondaryPic.trim());
    }
    return '';
}

/**
 * Unified servant photo extractor across legacy fragmented fields (`profilePic` / `photoURL` / `profileImage`).
 */
export function getServantRawPhoto(servant) {
    if (!servant || typeof servant !== 'object') return '';
    const candidates = [servant.profilePic, servant.photoURL, servant.profileImage];
    for (const c of candidates) {
        if (isValidProfilePic(c)) return getRawCloudinaryUrl(c.trim());
    }
    return '';
}

/**
 * Returns a clean renderable URL for a servant avatar (falls back to DEFAULT_AVATAR_DATA_URI).
 */
export function getServantPhotoUrl(servant) {
    const raw = getServantRawPhoto(servant);
    return raw ? getAvatarUrl(raw) : DEFAULT_AVATAR_DATA_URI;
}

/**
 * Handles image loading errors gracefully by performing 1 automatic cache-busted retry
 * for HTTP/HTTPS URLs before permanently substituting the default avatar without infinite loops.
 */
export function handleImageError(e, fallback = DEFAULT_AVATAR_DATA_URI) {
    const img = e?.target;
    if (!img) return;

    const replacement = fallback || DEFAULT_AVATAR_DATA_URI;
    const currentSrc = String(img.currentSrc || img.src || '').trim();

    if (
        img.dataset &&
        img.dataset.retried !== '1' &&
        (currentSrc.startsWith('http://') || currentSrc.startsWith('https://'))
    ) {
        img.dataset.retried = '1';
        const baseUrl = currentSrc
            .replace(/([?&])_imgRetry=\d+(&?)/, (_, sep, trailing) => (trailing ? sep : ''))
            .replace(/[?&]$/, '');
        const separator = baseUrl.includes('?') ? '&' : '?';
        const retrySrc = `${baseUrl}${separator}_imgRetry=${Date.now()}`;

        if (typeof setTimeout === 'function') {
            setTimeout(() => {
                try {
                    if (img.isConnected !== false) {
                        img.src = retrySrc;
                    }
                } catch {
                    // Ignore retry errors on detached image elements
                }
            }, 1200);
        } else {
            img.src = retrySrc;
        }
        return;
    }

    img.onerror = null;
    if (img.src !== replacement) {
        img.src = replacement;
    }
    if (img.style && img.style.display === 'none') {
        img.style.display = '';
    }
}

/**
 * Strips any transformation parameters (like `c_thumb,g_face,w_400,...`) from a Cloudinary URL,
 * returning the pristine original HTTPS asset URL.
 */
export function getRawCloudinaryUrl(url) {
    if (!url || typeof url !== 'string') return url || '';
    let trimmed = url.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('http://res.cloudinary.com')) {
        trimmed = trimmed.replace(/^http:\/\//i, 'https://');
    }
    if (!trimmed.includes('res.cloudinary.com')) return trimmed;

    const uploadMarker = '/image/upload/';
    const uploadIdx = trimmed.indexOf(uploadMarker);
    if (uploadIdx === -1) return trimmed;

    const baseUrl = trimmed.substring(0, uploadIdx + uploadMarker.length);
    const path = trimmed.substring(uploadIdx + uploadMarker.length);

    const vMatch = path.match(/(?:^|\/)(v\d+\/.*)$/);
    if (vMatch) {
        return `${baseUrl}${vMatch[1]}`;
    }

    const segments = path.split('/');
    while (segments.length > 1) {
        const seg = segments[0];
        if (/^v\d+$/.test(seg)) break;
        if (
            seg.includes('c_') ||
            seg.includes('w_') ||
            seg.includes('h_') ||
            seg.includes('g_') ||
            seg.includes('q_') ||
            seg.includes('f_') ||
            seg.includes('b_') ||
            seg.includes('e_')
        ) {
            segments.shift();
        } else {
            break;
        }
    }

    return `${baseUrl}${segments.join('/')}`;
}

/**
 * Returns a clean renderable image URL for avatars (never injects `c_thumb,g_face`).
 */
export function getAvatarUrl(urlOrDataUri) {
    if (!isValidProfilePic(urlOrDataUri)) {
        return DEFAULT_AVATAR_DATA_URI;
    }
    const trimmed = urlOrDataUri.trim();
    if (trimmed.includes('res.cloudinary.com')) {
        return getRawCloudinaryUrl(trimmed);
    }
    return trimmed;
}

/**
 * Creates and loads an HTML Image element safely.
 */
export function createLoadedImage(src, timeoutMs = 12000) {
    return new Promise((resolve, reject) => {
        if (!src || typeof src !== 'string' || !src.trim()) {
            return reject(new Error('Invalid or empty image source'));
        }
        const cleanSrc = getRawCloudinaryUrl(src);
        const img = new Image();
        if (cleanSrc.startsWith('http')) {
            img.crossOrigin = 'anonymous';
        }
        let timer = null;

        const cleanup = () => {
            if (timer) clearTimeout(timer);
            img.onload = null;
            img.onerror = null;
        };

        timer = setTimeout(() => {
            cleanup();
            reject(new Error('Timeout loading image'));
        }, timeoutMs);

        img.onload = () => {
            cleanup();
            resolve(img);
        };

        img.onerror = (err) => {
            cleanup();
            if (img.crossOrigin) {
                const retryImg = new Image();
                const retryTimer = setTimeout(() => reject(new Error('Retry timeout')), 8000);
                retryImg.onload = () => {
                    clearTimeout(retryTimer);
                    resolve(retryImg);
                };
                retryImg.onerror = (e2) => {
                    clearTimeout(retryTimer);
                    reject(e2 || err || new Error('Failed to load image'));
                };
                retryImg.src = cleanSrc;
                return;
            }
            reject(err || new Error('Failed to load image'));
        };

        img.src = cleanSrc;
    });
}

/**
 * Clean, sharp, aspect-preserving image resizer (NO destructive skin-tone cropping, NO blurry 4KB crush!).
 * Fits inside `maxDim x maxDim` (default 800x800) at high visual quality (0.85).
 */
export async function cropAndNormalizeAvatar(imgElement, maxDim = 800, format = 'image/jpeg', quality = 0.85) {
    if (!imgElement) {
        throw new Error('No image element provided');
    }

    const naturalW = imgElement.naturalWidth || imgElement.width || maxDim;
    const naturalH = imgElement.naturalHeight || imgElement.height || maxDim;

    let outW = naturalW;
    let outH = naturalH;
    if (naturalW > maxDim || naturalH > maxDim) {
        const scale = Math.min(maxDim / naturalW, maxDim / naturalH);
        outW = Math.max(1, Math.round(naturalW * scale));
        outH = Math.max(1, Math.round(naturalH * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(imgElement, 0, 0, outW, outH);

    try {
        const result = canvas.toDataURL(format, quality);
        if (result && result.startsWith('data:image/')) {
            return result;
        }
    } catch (_) {}

    return canvas.toDataURL('image/jpeg', 0.82);
}

const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i;
const NON_IMAGE_EXT_REGEX = /\.(pdf|xlsx?|csv|docx?|pptx?|mp4|mov|webm|mkv|mp3|wav|zip|rar)$/i;
const HEIC_EXT_REGEX = /\.(heic|heif)$/i;
export const OFFLINE_BASE64_SAFE_LIMIT = 70000;

/**
 * Recognizes valid image files including Android camera captures (where `file.type === ""`)
 * and iOS HEIC/HEIF photos, while rejecting known non-image document/video extensions.
 */
export function isLikelyImageFile(file) {
    if (!file || typeof file === 'string') return false;
    const type = String(file.type || '').trim().toLowerCase();
    const name = String(file.name || '').trim().toLowerCase();
    if (type.startsWith('image/')) return true;
    if (IMAGE_EXT_REGEX.test(name)) return true;
    if (type === '') return !name || !NON_IMAGE_EXT_REGEX.test(name);
    return false;
}

/**
 * Detects Apple HEIC/HEIF image files that some browser canvases cannot decode natively
 * (so we can pass them directly to Cloudinary for server-side transcoding).
 */
export function isHeicImageFile(file) {
    if (!file || typeof file === 'string') return false;
    const type = String(file.type || '').trim().toLowerCase();
    const name = String(file.name || '').trim().toLowerCase();
    return type.includes('heic') || type.includes('heif') || HEIC_EXT_REGEX.test(name);
}

/**
 * Prepares a clean, sharp Base64 image from a File, Blob, or Data URI.
 * Uses memory-safe `URL.createObjectURL` + guaranteed `URL.revokeObjectURL` cleanup
 * to prevent mobile RAM OOM crashes on high-megapixel camera photos.
 * - For Cloudinary uploads: crisp 800x800 @ 0.82 quality (~40-120KB).
 * - For offline fallback: stepped down safely below Firestore's field size limit.
 */
export async function compressImageToBase64(file, maxWidth = 800, maxHeight = 800, quality = 0.82, format = 'image/jpeg') {
    if (!file) {
        throw new Error('لم يتم تحديد ملف صورة');
    }

    if (typeof Image === 'undefined' || typeof document === 'undefined') {
        if (typeof file === 'string') return file;
        throw new Error('معالجة الصور غير متاحة في هذه البيئة');
    }

    const maxDim = Math.min(maxWidth, maxHeight, 960);

    let src = '';
    let revokeFn = null;

    if (typeof file === 'string') {
        src = file;
    } else if (file instanceof Blob || (typeof file === 'object' && typeof file.size === 'number')) {
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            try {
                const objectUrl = URL.createObjectURL(file);
                src = objectUrl;
                revokeFn = () => {
                    try {
                        URL.revokeObjectURL(objectUrl);
                    } catch (_) {}
                };
            } catch (_) {
                src = '';
            }
        }
        if (!src) {
            src = await new Promise((resolve, reject) => {
                if (typeof FileReader === 'undefined') {
                    return reject(new Error('FileReader غير متاح في هذه البيئة'));
                }
                const reader = new FileReader();
                reader.onerror = () => reject(new Error('فشل قراءة ملف الصورة'));
                reader.onload = (e) => resolve(e.target.result);
                reader.readAsDataURL(file);
            });
        }
    } else {
        throw new Error('نوع ملف الصورة غير مدعوم');
    }

    try {
        const img = await createLoadedImage(src);
        return await cropAndNormalizeAvatar(img, maxDim, format, quality);
    } finally {
        if (typeof revokeFn === 'function') {
            revokeFn();
        }
    }
}

/**
 * Steps down dimensions & JPEG quality safely below Firestore's safe field size limit
 * for resilient offline/fallback Base64 storage.
 */
export async function compressImageForOfflineStorage(file, opts = {}) {
    const baseMaxW = opts.maxWidth || 800;
    const baseMaxH = opts.maxHeight || baseMaxW;
    const baseQuality = opts.quality || 0.82;
    const steps = [
        { w: baseMaxW, h: baseMaxH, q: baseQuality },
        { w: Math.min(baseMaxW, 560), h: Math.min(baseMaxH, 560), q: Math.min(baseQuality, 0.72) },
        { w: Math.min(baseMaxW, 420), h: Math.min(baseMaxH, 420), q: Math.min(baseQuality, 0.65) },
        { w: Math.min(baseMaxW, 320), h: Math.min(baseMaxH, 320), q: Math.min(baseQuality, 0.55) }
    ];

    let lastResult = '';
    for (const step of steps) {
        lastResult = await compressImageToBase64(file, step.w, step.h, step.q, 'image/jpeg');
        if (lastResult && lastResult.length < OFFLINE_BASE64_SAFE_LIMIT) {
            return lastResult;
        }
    }
    return lastResult;
}

/**
 * Strictly READ-ONLY Excel image formatter.
 * NEVER mutates `db.children` or `db.servants` during an export!
 */
export async function ensureExcelSafeImage(dataUriOrUrl) {
    if (!dataUriOrUrl || typeof dataUriOrUrl !== 'string') {
        return '';
    }
    const trimmed = dataUriOrUrl.trim();
    if (!isValidProfilePic(trimmed)) {
        return '';
    }
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        return getRawCloudinaryUrl(trimmed);
    }
    // Data URI: do not truncate or destroy in DB; keep within Excel 32,767 cell limit if huge
    return trimmed.length <= 32000 ? trimmed : 'صورة محلية (مطلوب مزامنة السحابة)';
}

/**
 * Safely caps any string cell at 32,000 characters to comply with Excel cell limit (32,767 chars).
 */
export function sanitizeExcelRow(row) {
    const cleanRow = {};
    for (const [key, val] of Object.entries(row)) {
        if (typeof val === 'string' && val.length > 32000) {
            cleanRow[key] = val.slice(0, 32000);
        } else {
            cleanRow[key] = val;
        }
    }
    return cleanRow;
}

/**
 * Safe no-op replacement for the deprecated destructive bulk image repair utility.
 * Never force-crops healthy photos and never writes unencrypted top-level `profilePic` fields to Firestore.
 */
export async function repairAllExistingImages(onProgress = null) {
    if (typeof onProgress === 'function') {
        onProgress({ current: 0, total: 0, repairedCount: 0, currentName: '', status: 'done' });
    }
    return { total: 0, repairedCount: 0 };
}
