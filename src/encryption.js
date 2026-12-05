import CryptoJS from 'crypto-js';
import { setSyncState } from './db/syncState';

const FALLBACK_KEY = 'Fallback_Key_If_Env_Fails';

const getEnvSecretKey = () => {
    try {
        const val = import.meta?.env?.VITE_ENCRYPTION_SECRET;
        return typeof val === 'string' ? val.trim() : '';
    } catch {
        return '';
    }
};

// Persistent Offline Encryption Key Strategy
// 1. Prefer an existing key from localStorage to preserve offline decryption continuity.
// 2. If localStorage still holds the fallback key while VITE_ENCRYPTION_SECRET is now configured, upgrade it cleanly.
// 3. Otherwise initialize from VITE_ENCRYPTION_SECRET (or fallback) and persist in localStorage.
const initSecretKey = () => {
    const envKey = getEnvSecretKey();
    const hasStorage = typeof localStorage !== 'undefined';
    const savedKey = hasStorage ? localStorage.getItem('koinonia_sec_key') : null;

    if (savedKey) {
        if (savedKey === FALLBACK_KEY && envKey && envKey !== FALLBACK_KEY) {
            if (hasStorage) {
                localStorage.setItem('koinonia_sec_key', envKey);
            }
            return envKey;
        }
        return savedKey;
    }

    const newKey = envKey || FALLBACK_KEY;
    if (hasStorage) {
        localStorage.setItem('koinonia_sec_key', newKey);
    }
    return newKey;
};

const SECRET_KEY = initSecretKey();

const tryDecryptWithKey = (ciphertext, key) => {
    if (!key) return null;
    try {
        const bytes = CryptoJS.AES.decrypt(ciphertext, key);
        const decryptedStr = bytes.toString(CryptoJS.enc.Utf8);
        if (!decryptedStr) return null;
        return JSON.parse(decryptedStr);
    } catch {
        return null;
    }
};

const recordDecryptionFailure = () => {
    setSyncState((prev) => ({
        decryptionFailures: Number(prev.decryptionFailures || 0) + 1
    }));
};

export const encryptData = (data) => {
    try {
        const jsonStr = JSON.stringify(data);
        return CryptoJS.AES.encrypt(jsonStr, SECRET_KEY).toString();
    } catch (error) {
        console.error('Encryption Error:', error);
        return null;
    }
};

export const decryptData = (ciphertext) => {
    if (!ciphertext) return null;

    // Support plain unencrypted objects gracefully
    if (typeof ciphertext === 'object') return ciphertext;

    // Support unencrypted JSON strings
    if (typeof ciphertext === 'string' && (ciphertext.startsWith('{') || ciphertext.startsWith('['))) {
        try {
            return JSON.parse(ciphertext);
        } catch {
            recordDecryptionFailure();
            return null;
        }
    }

    const primaryResult = tryDecryptWithKey(ciphertext, SECRET_KEY);
    if (primaryResult !== null) {
        return primaryResult;
    }

    // Attempt legacy fallback key if primary key was upgraded from fallback
    if (SECRET_KEY !== FALLBACK_KEY) {
        const fallbackResult = tryDecryptWithKey(ciphertext, FALLBACK_KEY);
        if (fallbackResult !== null) {
            return fallbackResult;
        }
    }

    // Attempt env key if localStorage holds a different key
    const envKey = getEnvSecretKey();
    if (envKey && envKey !== SECRET_KEY && envKey !== FALLBACK_KEY) {
        const envResult = tryDecryptWithKey(ciphertext, envKey);
        if (envResult !== null) {
            return envResult;
        }
    }

    recordDecryptionFailure();
    return null;
};
