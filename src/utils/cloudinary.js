import {
    compressImageToBase64,
    compressImageForOfflineStorage,
    cropAndNormalizeAvatar,
    getAvatarUrl,
    getRawCloudinaryUrl,
    getServantRawPhoto,
    getServantPhotoUrl,
    ensureExcelSafeImage,
    sanitizeExcelRow,
    repairAllExistingImages,
    isLikelyImageFile,
    isHeicImageFile
} from './imageUtils';
import { beginActiveUpload, endActiveUpload } from '../db/syncState';

export {
    compressImageToBase64,
    compressImageForOfflineStorage,
    cropAndNormalizeAvatar,
    getAvatarUrl,
    getRawCloudinaryUrl,
    getServantRawPhoto,
    getServantPhotoUrl,
    ensureExcelSafeImage,
    sanitizeExcelRow,
    repairAllExistingImages,
    isLikelyImageFile,
    isHeicImageFile
};

/**
 * Hardened Mobile & HEIC-Safe Image Uploader:
 * - Recognizes Android camera files with empty `file.type` via `isLikelyImageFile`.
 * - Compresses standard images memory-safely via `URL.createObjectURL` + `URL.revokeObjectURL`.
 * - Handles Apple HEIC/HEIF gracefully: if browser canvas cannot decode HEIC, uploads the
 *   original File directly so Cloudinary transcodes it natively server-side.
 * - Falls back cleanly to a compact offline Base64 Data URI (<70KB) if offline or on network failure,
 *   which is later upgraded to Cloudinary automatically via `upgradeDataUriToCloudinary`.
 *
 * @param {File|Blob|string} file
 * @param {string|Object} resourceTypeOrOptions - 'auto' | 'image' | 'raw' | { resourceType, maxWidth, maxHeight, quality }
 * @returns {Promise<string>}
 */
export const uploadImageToCloudinary = async (file, resourceTypeOrOptions = 'auto') => {
    beginActiveUpload();
    try {
        const opts = typeof resourceTypeOrOptions === 'string'
            ? { resourceType: resourceTypeOrOptions }
            : (resourceTypeOrOptions || {});

        const resourceType = opts.resourceType || 'auto';
        const maxWidth = opts.maxWidth || 800;
        const maxHeight = opts.maxHeight || maxWidth;
        const quality = opts.quality || 0.82;

        const isImageDataUrl = typeof file === 'string' && file.startsWith('data:image/');
        const isImageFile = isLikelyImageFile(file);
        const isRawFile = resourceType === 'raw' || (!isImageDataUrl && !isImageFile);

        let preparedHighRes = null;
        let offlineFallback = null;
        let fileToUpload = file;

        if (!isRawFile && typeof Image !== 'undefined' && typeof document !== 'undefined') {
            try {
                // Memory-safe 800x800 @ 0.82 quality for fast mobile upload & crisp faces
                preparedHighRes = await compressImageToBase64(file, maxWidth, maxHeight, quality, 'image/jpeg');
                fileToUpload = preparedHighRes;
            } catch (compErr) {
                // For HEIC/HEIF or formats the browser canvas cannot decode, upload original file directly so Cloudinary transcodes it server-side
                console.warn('[Cloudinary] Image compression skipped, uploading original:', compErr?.message);
                fileToUpload = file;
            }
        }

        const buildOfflineFallback = async () => {
            if (offlineFallback) return offlineFallback;
            try {
                offlineFallback = await compressImageForOfflineStorage(preparedHighRes || file, {
                    maxWidth,
                    maxHeight,
                    quality
                });
                return offlineFallback;
            } catch (fallbackErr) {
                if (preparedHighRes) return preparedHighRes;
                if (isHeicImageFile(file)) {
                    throw new Error('تعذر معالجة صورة HEIC بدون إنترنت؛ يرجى التحقق من الاتصال والمحاولة مرة أخرى.');
                }
                throw fallbackErr;
            }
        };

        if (typeof navigator !== 'undefined' && !navigator.onLine) {
            console.warn('[Cloudinary] Device is offline; falling back to compressed Base64 for deferred cloud upgrade.');
            if (!isRawFile) {
                const fb = await buildOfflineFallback();
                if (fb) return fb;
            }
            throw new Error('لا يوجد اتصال بالإنترنت');
        }

        const cloudName = String(import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
        const uploadPreset = String(import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || '').trim();

        if (!cloudName || !uploadPreset) {
            console.warn('[Cloudinary] Cloud upload preset or cloud name is unavailable; falling back to compressed Base64.');
            if (!isRawFile) {
                const fb = await buildOfflineFallback();
                if (fb) return fb;
            }
            throw new Error('تعذر رفع الصورة للسحابة حالياً');
        }

        const formData = new FormData();
        formData.append('file', fileToUpload);
        formData.append('upload_preset', uploadPreset);

        let timeoutId = null;
        try {
            const controller = new AbortController();
            timeoutId = setTimeout(() => controller.abort(), 30000);

            const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`, {
                method: 'POST',
                body: formData,
                signal: controller.signal
            });
            clearTimeout(timeoutId);
            timeoutId = null;

            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                const apiMsg = errData?.error?.message || `status ${response.status}`;
                throw new Error(`فشل الرفع للسحابة (${apiMsg})`);
            }

            const data = await response.json();
            const rawUrl = data.secure_url || data.url;
            if (!rawUrl) throw new Error('استجابة السحابة لا تحتوي على رابط الصورة');

            const secureUrl = rawUrl.replace(/^http:\/\//i, 'https://');
            return isRawFile ? secureUrl : getRawCloudinaryUrl(secureUrl);
        } catch (error) {
            if (timeoutId) {
                clearTimeout(timeoutId);
                timeoutId = null;
            }
            const reason = error?.name === 'AbortError'
                ? 'Request timed out after 30s'
                : (error?.message || 'Unknown network or upload error');
            console.warn('[Cloudinary] Upload failed/timed out; falling back to offline compressed Base64:', reason);
            if (!isRawFile) {
                const fb = await buildOfflineFallback();
                if (fb) return fb;
            }
            throw error;
        }
    } finally {
        endActiveUpload();
    }
};

export const uploadImageWithFallback = (file, optionsOrResourceType = 'image') =>
    uploadImageToCloudinary(file, optionsOrResourceType);

/**
 * Upgrades an offline Base64 Data URI (`data:image/...`) to a persistent Cloudinary HTTPS URL
 * during background sync (matching `avabarsom`'s `upgradeDataUriToCloudinary` pattern).
 *
 * @param {string} dataUri
 * @returns {Promise<{ upgraded: boolean, url: string }>}
 */
export const upgradeDataUriToCloudinary = async (dataUri) => {
    const trimmed = String(dataUri || '').trim();
    if (!trimmed.startsWith('data:image/') || trimmed.startsWith('data:image/svg+xml') || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        return { upgraded: false, url: trimmed };
    }
    try {
        const uploaded = await uploadImageToCloudinary(trimmed, 'image');
        if (uploaded && uploaded.startsWith('https://')) {
            return { upgraded: true, url: getRawCloudinaryUrl(uploaded) };
        }
    } catch (_) {}
    return { upgraded: false, url: trimmed };
};
