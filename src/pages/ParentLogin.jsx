import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { db } from '../db/database';
import { ShieldAlert, Phone, LogIn, Loader2, ArrowRight, ShieldCheck, Church, Download } from 'lucide-react';
import { firestore } from '../db/firebase';
import { collection, getDocs, getDoc, doc } from 'firebase/firestore';
import { decryptData } from '../encryption';
import { TENANT_CONFIG, getActiveLogoUrl, isParentEdition } from '../config/tenantConfig';
import { getAllConfiguredOsras } from '../utils/nameUtils';
import { isActiveChildRecord } from '../utils/activeChildrenFilter';
import { handleImageError } from '../utils/imageUtils';

function normalizePhoneDigits(val) {
    return String(val || '').replace(/\D/g, '');
}

function matchesChildIdentity(candidate, cleanInputUpper, cleanPhone) {
    if (!candidate) return false;

    const cleanCode = cleanInputUpper.replace(/^KHD:/, '').trim();
    const idStr = String(candidate.id || '').trim().toUpperCase();
    const codeStr = String(candidate.code || '').trim().toUpperCase();
    const qrStr = String(candidate.qrId || '').trim().toUpperCase();
    const aliases = Array.isArray(candidate.aliasIds)
        ? candidate.aliasIds.map(a => String(a || '').trim().toUpperCase())
        : [];

    const matchesId = cleanCode.length >= 3 && (
        idStr === cleanCode ||
        codeStr === cleanCode ||
        (qrStr && qrStr === cleanCode) ||
        aliases.includes(cleanCode) ||
        idStr.endsWith(cleanCode) ||
        codeStr.endsWith(cleanCode)
    );

    const phones = [candidate.phone, candidate.motherPhone, candidate.fatherPhone, candidate.childPhone]
        .map(normalizePhoneDigits)
        .filter(Boolean);

    const matchesPhone = cleanPhone.length >= 7 && phones.some(p => p.includes(cleanPhone) || cleanPhone.includes(p));
    return matchesId || matchesPhone;
}

export default function ParentLogin() {
    const navigate = useNavigate();
    const standaloneParent = isParentEdition();
    const [classes, setClasses] = useState([]);
    const [selectedClassKey, setSelectedClassKey] = useState('');
    const [credential, setCredential] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');
    const [deferredPrompt, setDeferredPrompt] = useState(null);

    useEffect(() => {
        if (localStorage.getItem('parentChildId')) {
            navigate('/parent-dashboard', { replace: true });
            return;
        }

        const onBeforeInstall = (e) => {
            e.preventDefault();
            setDeferredPrompt(e);
        };
        const onInstalled = () => setDeferredPrompt(null);
        window.addEventListener('beforeinstallprompt', onBeforeInstall);
        window.addEventListener('appinstalled', onInstalled);

        const fetchClasses = async () => {
            let loaded = [];

            if (navigator.onLine) {
                try {
                    const mainSnap = await getDoc(doc(firestore, 'System', 'mainConfig'));
                    if (mainSnap.exists()) {
                        const data = mainSnap.data() || {};
                        const osras = getAllConfiguredOsras(data);
                        loaded = osras.map(o => ({
                            name: o.name,
                            syncKey: String(o.syncKey).trim(),
                            serviceName: o.serviceName || ''
                        }));
                        try {
                            const localSaved = JSON.parse(localStorage.getItem('appSettings') || '{}');
                            localStorage.setItem('appSettings', JSON.stringify({
                                ...localSaved,
                                services: data.services || localSaved.services || []
                            }));
                        } catch {
                            // ignore storage write failures
                        }
                    }
                } catch (err) {
                    console.warn('[ParentLogin] Firestore mainConfig fallback:', err?.message);
                }
            }

            if (loaded.length === 0) {
                const localOsras = getAllConfiguredOsras();
                loaded = localOsras.map(o => ({
                    name: o.name,
                    syncKey: String(o.syncKey).trim(),
                    serviceName: o.serviceName || ''
                }));
            }

            const uniqueByKey = [];
            const seen = new Set();
            for (const c of loaded) {
                if (!c.syncKey || seen.has(c.syncKey)) continue;
                seen.add(c.syncKey);
                uniqueByKey.push(c);
            }
            setClasses(uniqueByKey);
        };

        fetchClasses();

        return () => {
            window.removeEventListener('beforeinstallprompt', onBeforeInstall);
            window.removeEventListener('appinstalled', onInstalled);
        };
    }, [navigate]);

    const handleInstallClick = async () => {
        if (deferredPrompt) {
            deferredPrompt.prompt();
            const { outcome } = await deferredPrompt.userChoice;
            if (outcome === 'accepted') setDeferredPrompt(null);
        }
    };

    const handleLogin = async (e) => {
        e.preventDefault();
        setErrorMsg('');

        const rawInput = credential.trim();
        if (!selectedClassKey) {
            setErrorMsg('يرجى اختيار الفصل أولاً.');
            return;
        }
        if (!rawInput) {
            setErrorMsg('يرجى إدخال رقم الهاتف المسجل أو كود الكارنيه.');
            return;
        }

        setIsLoading(true);
        const cleanPhone = normalizePhoneDigits(rawInput);
        const cleanUpper = rawInput.toUpperCase();
        const targetClass = classes.find(c => c.syncKey === selectedClassKey) || { name: selectedClassKey, syncKey: selectedClassKey };

        try {
            let match = null;
            let allClassDocs = [];

            // 1. Online Firestore query for the chosen class (source of truth)
            if (navigator.onLine) {
                try {
                    const snap = await getDocs(collection(firestore, 'Osras', targetClass.syncKey, 'children'));
                    for (const docSnap of snap.docs) {
                        if (docSnap.id === '_placeholder') continue;
                        const data = docSnap.data();
                        if (!data) continue;
                        const decrypted = data.payload ? decryptData(data.payload) : data;
                        if (!decrypted) continue;
                        allClassDocs.push({
                            ...decrypted,
                            id: String(decrypted.id || docSnap.id).trim(),
                            syncKey: String(decrypted.syncKey || targetClass.syncKey).trim()
                        });
                    }
                } catch (err) {
                    console.warn('[ParentLogin] Online query failed, checking offline cache:', err?.message);
                }
            }

            // 2. Fallback to local Dexie if offline or empty
            if (allClassDocs.length === 0) {
                const localKids = await db.children.where('syncKey').equals(targetClass.syncKey).toArray();
                allClassDocs = localKids;
            }

            // Prefer active records first
            const activeDocs = allClassDocs.filter(isActiveChildRecord);
            match = activeDocs.find(c => matchesChildIdentity(c, cleanUpper, cleanPhone)) || null;

            // If parent entered an archived duplicate code (mergedIntoCode), redirect cleanly to official active record!
            if (!match) {
                const archivedHit = allClassDocs.find(c => c && c.mergedIntoCode && matchesChildIdentity(c, cleanUpper, cleanPhone));
                if (archivedHit && archivedHit.mergedIntoCode) {
                    const officialId = String(archivedHit.mergedIntoCode).trim().toUpperCase();
                    match = activeDocs.find(c => String(c.id || '').trim().toUpperCase() === officialId) || null;
                }
            }

            if (!match) {
                setErrorMsg('لم يتم العثور على مخدوم مسجل بهذا الرقم أو الكود في هذا الفصل.');
                setIsLoading(false);
                return;
            }

            const resolvedSyncKey = String(match.syncKey || targetClass.syncKey).trim();
            const resolvedClassName = targetClass.name || match.osraName || resolvedSyncKey;

            localStorage.setItem('parentChildId', String(match.id));
            localStorage.setItem('parentChildName', match.name || 'المخدوم');
            localStorage.setItem('parentSyncKey', resolvedSyncKey);
            localStorage.setItem('parentClassName', resolvedClassName);

            // Cache child locally in Dexie for instant offline loading
            try {
                await db.children.put({
                    ...match,
                    id: String(match.id),
                    syncKey: resolvedSyncKey,
                    className: resolvedClassName,
                    isDeleted: false,
                    deleted: false,
                    isDirty: false
                });
            } catch {
                // non-fatal
            }

            navigate('/parent-dashboard', { replace: true });
        } catch (err) {
            console.error('[ParentLogin] Login error:', err);
            setErrorMsg('حدث خطأ أثناء التحقق من البيانات، يرجى المحاولة مرة أخرى.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <main className="min-h-screen coptic-cream-surface flex flex-col items-center justify-center p-4 gap-4 font-sans" dir="rtl">
            <div className="coptic-card rounded-[2rem] shadow-2xl border-2 border-[#DFC48F] max-w-md w-full overflow-hidden animate-card-enter">
                {/* Warm Royal Header Banner */}
                <div
                    className="p-6 text-center text-white relative"
                    style={{ background: 'linear-gradient(135deg, #162447 0%, #0369A1 68%, #C8942E 100%)' }}
                >
                    {!standaloneParent && (
                        <button
                            type="button"
                            onClick={() => navigate('/login')}
                            aria-label="العودة"
                            className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/15 border border-white/25 flex items-center justify-center hover:bg-white/25 transition-colors cursor-pointer"
                        >
                            <ArrowRight size={18} />
                        </button>
                    )}

                    <div className="w-24 h-24 rounded-full bg-white p-1.5 mx-auto mb-3 shadow-lg border-2 border-amber-300/85 overflow-hidden">
                        <img
                            src={getActiveLogoUrl('parent')}
                            alt={TENANT_CONFIG.APP_NAME}
                            onError={handleImageError}
                            className="w-full h-full object-contain rounded-full"
                        />
                    </div>
                    <h1 className="font-calligraphic text-2xl font-black text-amber-100">بوابة ولي الأمر والمخدوم</h1>
                    <p className="text-xs font-bold text-sky-100 mt-1">{TENANT_CONFIG.APP_NAME}</p>
                    <p className="text-[11px] font-bold text-amber-200/95 mt-1">{TENANT_CONFIG.CHURCH_NAME}</p>
                </div>

                <div className="p-6 sm:p-7">
                    {errorMsg && (
                        <div className="bg-rose-50 text-rose-700 p-3.5 rounded-2xl text-xs sm:text-sm font-bold mb-4 flex items-center gap-2 border border-rose-200">
                            <ShieldAlert size={17} className="shrink-0" />
                            <span>{errorMsg}</span>
                        </div>
                    )}

                    <form onSubmit={handleLogin} className="space-y-4">
                        <div className="space-y-1.5">
                            <label className="block text-xs font-black text-[#6E5329]">اختر الفصل / الأسرة</label>
                            <select
                                value={selectedClassKey}
                                onChange={(e) => setSelectedClassKey(e.target.value)}
                                className="w-full p-3.5 coptic-cream-input rounded-2xl font-bold text-sm"
                                required
                            >
                                <option value="" disabled>-- اختر الفصل --</option>
                                {classes.map((c) => (
                                    <option key={c.syncKey} value={c.syncKey}>
                                        {c.name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="space-y-1.5">
                            <label className="block text-xs font-black text-[#6E5329]">رقم الهاتف المسجل أو كود الكارنيه</label>
                            <div className="relative">
                                <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8C621E]" size={18} />
                                <input
                                    type="text"
                                    value={credential}
                                    onChange={(e) => setCredential(e.target.value)}
                                    placeholder="01xxxxxxxxx أو 2026-B-xxxx"
                                    className="w-full pl-10 pr-4 py-3.5 coptic-cream-input rounded-2xl font-bold text-sm"
                                    dir="auto"
                                    required
                                />
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={isLoading}
                            className="w-full bg-linear-to-l from-[#1B2A59] via-[#0369A1] to-[#1B2A59] hover:opacity-95 text-amber-100 py-3.5 rounded-2xl font-black text-sm sm:text-base shadow-lg border border-amber-400/35 active:scale-[0.99] transition-all flex justify-center items-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                            {isLoading ? (
                                <Loader2 className="animate-spin" size={20} />
                            ) : (
                                <>
                                    <LogIn size={18} />
                                    <span>عرض سجل الحضور والنتائج</span>
                                </>
                            )}
                        </button>
                    </form>

                    {deferredPrompt && (
                        <button
                            type="button"
                            onClick={handleInstallClick}
                            className="mt-4 w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-md flex items-center justify-center gap-2 transition-all cursor-pointer"
                        >
                            <Download size={16} />
                            <span>تثبيت بوابة ولي الأمر على الهاتف</span>
                        </button>
                    )}

                    <div className="mt-5 pt-4 border-t border-[#E5D3B3] flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-[#6E5329]">
                        <Link to="/privacy-policy" className="inline-flex items-center gap-1 hover:text-[#1B2A59] transition-colors">
                            <ShieldCheck size={13} className="text-[#C8942E]" /> سياسة الخصوصية
                        </Link>
                        {!standaloneParent && (
                            <button
                                type="button"
                                onClick={() => navigate('/login', { replace: true })}
                                className="text-[#1B2A59] hover:text-[#C8942E] underline font-black cursor-pointer"
                            >
                                دخول الخدام والإدارة
                            </button>
                        )}
                    </div>
                </div>
            </div>

            <p className="text-center text-[11px] font-bold text-[#6E5329] flex items-center gap-1.5">
                <Church size={13} className="text-[#C8942E]" />
                <span>{TENANT_CONFIG.APP_NAME}</span>
            </p>
        </main>
    );
}
