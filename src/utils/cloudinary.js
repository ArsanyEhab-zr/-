import {
    compressImageToBase64,
    cropAndNormalizeAvatar,
    getAvatarUrl,
    getRawCloudinaryUrl,
    getServantRawPhoto,
    getServantPhotoUrl,
    ensureExcelSafeImage,
    sanitizeExcelRow,
    repairAllExistingImages
} from './imageUtils';

export {
    compressImageToBase64,
    cropAndNormalizeAvatar,
    getAvatarUrl,
    getRawCloudinaryUrl,
    getServantRawPhoto,
    getServantPhotoUrl,
    ensureExcelSafeImage,
    sanitizeExcelRow,
    repairAllExistingImages
};

/**
 * Uploads a crisp, high-quality image (max 800x800 @ 0.85 quality) to Cloudinary,
 * returning the clean raw HTTPS Cloudinary URL (NO `c_thumb` distortion!).
 * Falls back cleanly to a compact offline Base64 Data URI if offline or on network failure,
 * which is later upgraded to Cloudinary automatically via `upgradeDataUriToCloudinary`.
 *
 * @param {File|Blob|string} file
 * @param {string} resourceType - 'auto' | 'image' | 'raw'
 * @returns {Promise<string>}
 */
export const uploadImageToCloudinary = async (file, resourceType = 'auto') => {
    const isRawFile = resourceType === 'raw' || (file instanceof File && !file.type?.startsWith('image/'));

    let preparedHighRes = null;
    let offlineFallback = null;
    let fileToUpload = file;

    if (!isRawFile) {
        try {
            // Crisp 800x800 @ 0.85 quality for Cloudinary storage (sharp faces, fast upload)
            preparedHighRes = await compressImageToBase64(file, 800, 800, 0.85, 'image/jpeg');
            fileToUpload = preparedHighRes;
        } catch (compErr) {
            console.warn('[Cloudinary] High-res prep warning:', compErr?.message);
        }
    }

    const buildOfflineFallback = async () => {
        if (offlineFallback) return offlineFallback;
        try {
            offlineFallback = await compressImageToBase64(preparedHighRes || file, 480, 480, 0.72, 'image/jpeg');
            return offlineFallback;
        } catch (_) {
            return preparedHighRes;
        }
    };

    if (!navigator.onLine) {
        if (!isRawFile) {
            const fb = await buildOfflineFallback();
            if (fb) return fb;
        }
        throw new Error('لا يوجد اتصال بالإنترنت');
    }

    const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
    const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;

    if (!cloudName || !uploadPreset) {
        if (!isRawFile) {
            const fb = await buildOfflineFallback();
            if (fb) return fb;
        }
        throw new Error('Cloudinary credentials are not configured in .env');
    }

    const formData = new FormData();
    formData.append('file', fileToUpload);
    formData.append('upload_preset', uploadPreset);

    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 15000);

        const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`, {
            method: 'POST',
            body: formData,
            signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (!response.ok) {
            throw new Error(`Cloudinary responded with status: ${response.status}`);
        }

        const data = await response.json();
        const rawUrl = data.secure_url || data.url;
        if (!rawUrl) throw new Error('Cloudinary response missing URL');

        const secureUrl = rawUrl.replace(/^http:\/\//i, 'https://');
        return isRawFile ? secureUrl : getRawCloudinaryUrl(secureUrl);
    } catch (error) {
        console.warn('[Cloudinary] Upload failed/timed out, using offline Base64 fallback:', error?.message);
        if (!isRawFile) {
            const fb = await buildOfflineFallback();
            if (fb) return fb;
        }
        throw error;
    }
};

/**
 * Upgrades an offline Base64 Data URI (`data:image/...`) to a persistent Cloudinary HTTPS URL
 * during background sync (matching `avabarsom`'s `upgradeDataUriToCloudinary` pattern).
 *
 * @param {string} dataUri
 * @returns {Promise<{ upgraded: boolean, url: string }>}
 */
export const upgradeDataUriToCloudinary = async (dataUri) => {
    const trimmed = String(dataUri || '').trim();
    if (!trimmed.startsWith('data:image/') || trimmed.startsWith('data:image/svg+xml') || !navigator.onLine) {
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
