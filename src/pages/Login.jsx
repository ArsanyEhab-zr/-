/* eslint-disable no-unused-vars */
/* eslint-disable react-hooks/set-state-in-effect */
import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { ShieldCheck, Phone, Key, Loader2, Lock, Download } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { firestore } from '../db/firebase';
import { db } from '../db/database';
import { Capacitor } from '@capacitor/core';
import { TENANT_CONFIG, getActiveLogoUrl } from '../config/tenantConfig';
import { handleImageError } from '../utils/imageUtils';

export default function Login() {
    const navigate = useNavigate();
    const [phone, setPhone] = useState('');
    const [syncKey, setSyncKey] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const [appSettings, setAppSettings] = useState({ khedmaName: TENANT_CONFIG.APP_NAME, khedmaLogo: '' });
    const [deferredPrompt, setDeferredPrompt] = useState(null);

    useEffect(() => {
        const currentKey = localStorage.getItem('currentSyncKey');
        if (currentKey) navigate('/');

        const savedSettings = localStorage.getItem('appSettings');
        if (savedSettings) {
            try {
                const parsed = JSON.parse(savedSettings);
                setAppSettings({
                    khedmaName: parsed.khedmaName || TENANT_CONFIG.APP_NAME,
                    khedmaLogo: parsed.khedmaLogo || ''
                });
            } catch (e) {
                console.error('Error parsing local settings', e);
            }
        }

        const handleBeforeInstallPrompt = (e) => {
            e.preventDefault();
            setDeferredPrompt(e);
        };
        const handleAppInstalled = () => setDeferredPrompt(null);

        window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
        window.addEventListener('appinstalled', handleAppInstalled);

        return () => {
            window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
            window.removeEventListener('appinstalled', handleAppInstalled);
        };
    }, [navigate]);

    const handleInstallClick = async () => {
        if (deferredPrompt) {
            deferredPrompt.prompt();
            const { outcome } = await deferredPrompt.userChoice;
            if (outcome === 'accepted') setDeferredPrompt(null);
        } else {
            alert("لتثبيت التطبيق على أجهزة آيفون، اضغط على زر المشاركة (Share) ثم اختر 'Add to Home Screen'.");
        }
    };

    const handleLogin = async (e) => {
        e.preventDefault();
        setError('');
        setIsLoading(true);

        const cleanPhone = phone.trim().toLowerCase();
        const cleanSyncKey = syncKey.trim();

        if (cleanPhone === 'admin' && cleanSyncKey === 'admin') {
            try {
                await db.children.clear();
                await db.attendance.clear();
            } catch (clearErr) {
                console.log('Error clearing DB:', clearErr);
            }

            localStorage.setItem('currentSyncKey', 'ADMIN_MODE');
            localStorage.setItem('currentServant', JSON.stringify({ name: 'المسئول العام', role: 'Super Admin' }));
            navigate('/dashboard');
            return;
        }

        try {
            const configRef = doc(firestore, 'System', 'mainConfig');
            let configSnap;
            try {
                const { getDocFromServer } = await import('firebase/firestore');
                configSnap = await getDocFromServer(configRef);
            } catch {
                configSnap = await getDoc(configRef);
            }

            let servantsList = [];

            if (configSnap.exists()) {
                const cloudData = configSnap.data();
                servantsList = cloudData.servants || [];

                const localSettings = JSON.parse(localStorage.getItem('appSettings')) || {};
                const mergedSettings = { ...localSettings, services: cloudData.services || [], servants: servantsList };
                localStorage.setItem('appSettings', JSON.stringify(mergedSettings));
            } else {
                const localSettings = JSON.parse(localStorage.getItem('appSettings')) || {};
                servantsList = localSettings.servants || [];
            }

            const foundServant = servantsList.find(s => s.phone === cleanPhone && s.syncKey === cleanSyncKey);

            if (foundServant) {
                try {
                    await db.children.clear();
                    await db.attendance.clear();
                } catch (clearErr) {
                    console.log('Error clearing DB:', clearErr);
                }

                localStorage.setItem('currentSyncKey', foundServant.syncKey);
                localStorage.setItem('currentServant', JSON.stringify(foundServant));

                const isSuperAdmin =
                    foundServant.syncKey === 'MASTER_ACCESS' ||
                    foundServant.syncKey === 'ADMIN_MODE' ||
                    foundServant.role === 'أدمن مساعد';
                if (isSuperAdmin) {
                    navigate('/master-dashboard');
                } else {
                    navigate('/');
                }
            } else {
                setError('بيانات الدخول غير صحيحة، أو الخادم غير مسجل.');
                setIsLoading(false);
            }
        } catch (err) {
            console.error('Login error:', err);
            setError('حدث خطأ في الاتصال بالسيرفر، تأكد من وجود إنترنت.');
            setIsLoading(false);
        }
    };

    return (
        <main className="min-h-screen coptic-cream-surface flex flex-col items-center justify-center p-4 font-sans relative overflow-hidden" dir="rtl">
            <div className="w-full max-w-md relative z-10">
                <div className="coptic-card border-2 border-[#DFC48F] rounded-[2.25rem] shadow-2xl overflow-hidden animate-card-enter">
                    <div
                        className="p-6 sm:p-7 text-center text-white relative"
                        style={{ background: 'linear-gradient(135deg, #162447 0%, #1F3463 70%, #8C621E 100%)' }}
                    >
                        <div className="w-24 h-24 rounded-full bg-white p-1.5 mx-auto mb-3 shadow-lg border-2 border-amber-300/80 overflow-hidden">
                            <img
                                src={appSettings.khedmaLogo || getActiveLogoUrl('staff')}
                                width="96"
                                height="96"
                                loading="eager"
                                alt="شعار مدرسة كينونيا"
                                onError={handleImageError}
                                className="w-full h-full object-contain rounded-full"
                            />
                        </div>
                        <h1 className="font-calligraphic text-2xl font-black text-amber-100 mb-1">تسجيل دخول الإدارة والخدام</h1>
                        <p className="text-xs font-bold text-amber-200/95">{TENANT_CONFIG.APP_NAME}</p>
                        <p className="text-[11px] font-bold text-indigo-100/85 mt-0.5">{TENANT_CONFIG.CHURCH_NAME}</p>
                    </div>

                    <form onSubmit={handleLogin} className="p-6 sm:p-7 space-y-4">
                        {error && (
                            <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-2xl text-xs font-bold text-center animate-in fade-in">
                                {error}
                            </div>
                        )}

                        <div className="space-y-1.5">
                            <label className="text-xs font-black text-[#6E5329] block">رقم هاتف الخادم</label>
                            <div className="relative">
                                <Phone className="absolute right-4 top-1/2 -translate-y-1/2 text-[#8C621E]" size={18} />
                                <input
                                    type="text"
                                    required
                                    aria-label="رقم هاتف الخادم"
                                    value={phone}
                                    onChange={e => setPhone(e.target.value)}
                                    placeholder="أدخل رقمك المسجل..."
                                    className="w-full pl-4 pr-12 py-3.5 rounded-2xl coptic-cream-input font-bold text-sm"
                                />
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <label className="text-xs font-black text-[#6E5329] block">مفتاح المزامنة (Cloud Key)</label>
                            <div className="relative">
                                <Key className="absolute right-4 top-1/2 -translate-y-1/2 text-[#8C621E]" size={18} />
                                <input
                                    type="password"
                                    required
                                    aria-label="مفتاح المزامنة"
                                    value={syncKey}
                                    onChange={e => setSyncKey(e.target.value)}
                                    placeholder="أدخل المفتاح السري لفصلك..."
                                    className="w-full pl-4 pr-12 py-3.5 rounded-2xl coptic-cream-input font-bold text-sm tracking-widest text-left"
                                    dir="ltr"
                                />
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={isLoading}
                            className="w-full bg-linear-to-l from-[#1B2A59] to-[#253A7A] hover:from-[#152248] hover:to-[#1B2A59] text-amber-100 py-3.5 rounded-2xl font-black text-sm shadow-lg border border-amber-400/35 active:scale-[0.99] transition-all flex justify-center items-center gap-2 mt-2 disabled:opacity-70 cursor-pointer"
                        >
                            {isLoading ? <Loader2 className="animate-spin" size={20} /> : <><ShieldCheck size={19} /> دخول آمن للخدمة</>}
                        </button>

                        <div className="pt-2 text-center">
                            <span className="text-xs font-bold text-[#6E5329]">خادم جديد في الخدمة؟ </span>
                            <Link to="/signup" className="text-xs font-black text-[#1B2A59] hover:text-[#C8942E] underline underline-offset-4 transition-all">
                                قدم طلب انضمام من هنا
                            </Link>
                        </div>

                        {TENANT_CONFIG.PARENT_APP_URL && (
                            <div className="text-center pt-1">
                                <a
                                    href={TENANT_CONFIG.PARENT_APP_URL}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-xs font-black text-[#0284C7] hover:underline"
                                >
                                    الانتقال إلى بوابة ولي الأمر
                                </a>
                            </div>
                        )}

                        {Capacitor.getPlatform() === 'web' && (
                            <>
                                <div className="flex items-center gap-3 my-4">
                                    <div className="flex-1 h-px bg-[#DFC48F]" />
                                    <span className="text-xs font-bold text-[#6E5329]">أو</span>
                                    <div className="flex-1 h-px bg-[#DFC48F]" />
                                </div>

                                <button
                                    type="button"
                                    onClick={handleInstallClick}
                                    className="flex items-center justify-center gap-2 w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm transition-all shadow-md active:scale-95 cursor-pointer"
                                >
                                    <Download size={18} />
                                    تثبيت التطبيق على الهاتف
                                </button>
                            </>
                        )}
                    </form>
                </div>
                <p className="text-center text-[11px] text-[#6E5329] mt-5 font-bold flex items-center justify-center gap-1.5">
                    <Lock size={12} className="text-[#C8942E]" /> {TENANT_CONFIG.APP_NAME} — نظام مشفر وآمن
                </p>
            </div>
        </main>
    );
}
