/* eslint-disable react-hooks/rules-of-hooks */
/* eslint-disable no-unused-vars */
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import SmartAlerts from '../components/SmartAlerts';
import ServantProfile from '../components/ServantProfile';
import { Settings, Users, MapPin, Gift, BookOpen, CalendarDays, Church, UserMinus, UserCheck, X, MessageCircleWarning, FileText, Crown, ArrowRight, Bell, Star, PhoneCall, Award, ChevronRight, QrCode, CreditCard, Target, CheckCircle, UserCircle, Music, Trophy, Flame, User, ShieldCheck } from 'lucide-react';
import { doc, onSnapshot } from 'firebase/firestore';
import { firestore } from '../db/firebase';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Network } from '@capacitor/network';
import { calculateExactAge } from '../utils/dateUtils';
import { TENANT_CONFIG } from '../config/tenantConfig';
import { handleImageError } from '../utils/imageUtils';
import { getActiveValidChildren } from '../utils/activeChildrenFilter';
import { formatLocalDate, isFriday, getServiceWeekRange } from '../utils/serviceWeekUtils';
import { isStrictAdminSession } from '../utils/adminAuth';

export default function Home() {
    const navigate = useNavigate();
    const [gregorianDate, setGregorianDate] = useState("");
    const [copticDate, setCopticDate] = useState("");
    const [modalState, setModalState] = useState({ isOpen: false, type: null });
    const [showPastDatePicker, setShowPastDatePicker] = useState(false);
    const [pastDate, setPastDate] = useState('');
    const [activities, setActivities] = useState({ targeted: [], executed: [] });

    // My Profile Modal State
    const [isMyProfileOpen, setIsMyProfileOpen] = useState(false);

    useEffect(() => {
        const activitiesRef = doc(firestore, 'System', 'serviceActivities');
        const unsubscribe = onSnapshot(activitiesRef, (docSnap) => {
            if (docSnap.exists()) {
                setActivities(docSnap.data());
            } else {
                setActivities({ targeted: [], executed: [] });
            }
        });
        return () => unsubscribe();
    }, []);

    // Hydration state for Auth/Local Data
    const [isHydrating, setIsHydrating] = useState(true);

    const readAuthState = () => {
        const syncKey = String(localStorage.getItem('currentSyncKey') || '').trim();
        let servant = {};
        try { servant = JSON.parse(localStorage.getItem('currentServant') || '{}'); } catch (e) {}
        
        const master = syncKey === 'MASTER_ACCESS' || syncKey === 'ADMIN_MODE' || syncKey === 'STAGE_ADMIN';
        const leadership = master || servant.role === 'كاهن' || servant.role === 'أمين أسرة' || servant.role === 'أدمن مساعد' || servant.role === 'أمين مرحلة';
        
        return { currentSyncKey: syncKey, currentServant: servant, isMaster: master, isLeadership: leadership };
    };

    const [authState, setAuthState] = useState(readAuthState);
    const { currentSyncKey, currentServant, isMaster, isLeadership } = authState;
    const canAccessServantsHub = isStrictAdminSession();

    // جلب إعدادات الكنيسة والخدمة
    const [appSettings, setAppSettings] = useState({ khedmaName: "الخدمة", osraName: "الأسرة", osraLogo: "", khedmaLogo: "" });
    const [todaysLesson, setTodaysLesson] = useState(null);
    const [curriculumPdfUrl, setCurriculumPdfUrl] = useState("");

    const [activeWidget, setActiveWidget] = useState(() => localStorage.getItem('preferredWidget') || 'BIRTHDAYS');

    const targetDate = useMemo(() => formatLocalDate(new Date()), []);

    // عزل البيانات: كل أسرة تشوف أطفالها النشطين فقط عبر المصدر الموحد
    const children = useLiveQuery(async () => {
        let kids = [];
        if (isMaster) {
            kids = await db.children.toArray();
            const allowed = currentServant?.role === 'أمين مرحلة' ? (currentServant.allowedClasses || []) : undefined;
            return getActiveValidChildren(kids, null, { allowedSyncKeys: allowed });
        } else if (currentSyncKey) {
            kids = await db.children.where('syncKey').equals(currentSyncKey).toArray();
            return getActiveValidChildren(kids, null, { syncKey: currentSyncKey });
        }
        return [];
    }, [currentSyncKey, isMaster, currentServant?.role, (currentServant?.allowedClasses || []).join(',')]);

    // عدد الأحداث العامة الغير مقروءة
    const unseenGlobalEventsCount = useLiveQuery(() => {
        const lastViewed = parseInt(localStorage.getItem('lastSeenGlobalEventTime') || '0', 10);
        const todayStr = formatLocalDate(new Date());
        return db.events.filter(e => {
            const isGlobal = e.isGlobal === true || e.syncKey === 'global';
            return isGlobal && (e.date >= todayStr) && ((e.createdAt || 0) > lastViewed);
        }).count();
    }, []);

    const loadSettings = useCallback((auth) => {
        const currentKey = auth?.currentSyncKey ?? currentSyncKey;
        const masterMode = auth?.isMaster ?? isMaster;

        const savedSettings = localStorage.getItem('appSettings');
        if (savedSettings) {
            try {
                const parsed = JSON.parse(savedSettings);
                let finalKhedmaName = parsed.khedmaName || "الخدمة";
                let finalKhedmaLogo = parsed.khedmaLogo || "";
                let finalOsraName = parsed.osraName || "الأسرة";
                let finalOsraLogo = parsed.osraLogo || "";

                let matchedPdf = "";
                let matchedLessons = [];

                if (masterMode) {
                    finalKhedmaName = parsed.services?.[0]?.name || parsed.khedmaName || "الخدمة المركزية";
                    finalKhedmaLogo = parsed.services?.[0]?.logo || parsed.khedmaLogo || "";
                    finalOsraName = "كل الأسر (صلاحية كاملة)";
                } else if (parsed.services && Array.isArray(parsed.services)) {
                    for (const service of parsed.services) {
                        const foundOsra = (service.osras || []).find(o => String(o.syncKey).trim() === String(currentKey).trim());
                        if (foundOsra) {
                            finalKhedmaName = service.name;
                            finalKhedmaLogo = service.logo;
                            finalOsraName = foundOsra.name;
                            finalOsraLogo = foundOsra.logo;

                            matchedPdf = foundOsra.pdfUrl || "";
                            matchedLessons = foundOsra.lessons || [];
                            break;
                        }
                    }
                }

                setAppSettings({ khedmaName: finalKhedmaName, khedmaLogo: finalKhedmaLogo, osraName: finalOsraName, osraLogo: finalOsraLogo });

                setCurriculumPdfUrl(matchedPdf);
                if (matchedPdf) {
                    localStorage.setItem('curriculumPdfUrl', matchedPdf);
                } else {
                    localStorage.removeItem('curriculumPdfUrl');
                }

                if (matchedLessons.length > 0) {
                    const today = new Date();
                    today.setHours(0, 0, 0, 0);

                    const validLessons = matchedLessons.filter(l => {
                        if (!l.date) return true;
                        const parsedDate = new Date(l.date);
                        if (!isNaN(parsedDate.getTime())) {
                            parsedDate.setHours(0, 0, 0, 0);
                            return parsedDate >= today;
                        }
                        return true;
                    });
                    const lesson = validLessons.find(l => l.date === targetDate) || validLessons[0];
                    setTodaysLesson(lesson || null);
                } else {
                    setTodaysLesson(null);
                }
            } catch (e) { console.error("Error reading settings", e); }
        }
    }, [currentSyncKey, isMaster, targetDate]);

    useEffect(() => {
        const date = new Date();
        setGregorianDate(date.toLocaleDateString('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }));
        try {
            setCopticDate(new Intl.DateTimeFormat('ar-EG-u-ca-coptic', { day: 'numeric', month: 'long', year: 'numeric' }).format(date));
        } catch (e) {
            setCopticDate("التقويم القبطي");
        }

        const freshAuth = readAuthState();
        setAuthState(freshAuth);
        loadSettings(freshAuth);
        setIsHydrating(false);

        const handleRealtimeUpdate = () => {
            const updatedAuth = readAuthState();
            setAuthState(updatedAuth);
            loadSettings(updatedAuth);
        };

        window.addEventListener('servant-updated', handleRealtimeUpdate);
        window.addEventListener('storage', handleRealtimeUpdate);
        window.addEventListener('focus', handleRealtimeUpdate);

        return () => {
            window.removeEventListener('servant-updated', handleRealtimeUpdate);
            window.removeEventListener('storage', handleRealtimeUpdate);
            window.removeEventListener('focus', handleRealtimeUpdate);
        };
    }, [loadSettings]);


    useEffect(() => {
        localStorage.setItem('preferredWidget', activeWidget);
    }, [activeWidget]);

    const widgetData = useMemo(() => {
        if (!children || isLeadership) return { birthdays: [], topStreaks: [], needsVisitation: [] };

        const now = new Date();
        const currentMonth = now.getMonth() + 1;

        const birthdays = children.filter(c => c.birthMonth === currentMonth).map(c => {
            const age = calculateExactAge(c.birthDate);
            return { ...c, calculatedAge: age === 'غير محدد' ? '' : `${age} سنة` };
        });

        const topStreaks = [...children]
            .sort((a, b) => (b.streak || 0) - (a.streak || 0))
            .filter(c => (c.streak || 0) > 0)
            .slice(0, 15);

        const needsVisitation = children.filter(c => {
            if (!c.last_service && !c.last_liturgy && !c.last_tasbeha) return true;
            const lastAttended = new Date(Math.max(
                c.last_service ? new Date(c.last_service).getTime() : 0,
                c.last_liturgy ? new Date(c.last_liturgy).getTime() : 0,
                c.last_tasbeha ? new Date(c.last_tasbeha).getTime() : 0
            ));
            const diffDays = Math.floor((now - lastAttended) / (1000 * 60 * 60 * 24));
            return diffDays >= 21 || c.streak === 0;
        }).slice(0, 5);

        return { birthdays, topStreaks, needsVisitation };
    }, [children, isLeadership]);

    // نظام الإشعارات الذكي (مراقبة النت وأعياد الميلاد)
    useEffect(() => {
        const setupNotifications = async () => {
            try {
                const permStatus = await LocalNotifications.requestPermissions();

                Network.addListener('networkStatusChange', async status => {
                    if (status.connected) {
                        const hasUnsyncedNotes = Object.keys(localStorage).some(key => key.startsWith('draft_note_'));
                        const dirtyChildren = await db.children.filter(c => c.isDirty === true || c.synced === 0).count();
                        const dirtyAttendance = await db.attendance.filter(a => a.isDirty === true || a.synced === 0).count();

                        if (hasUnsyncedNotes || dirtyChildren > 0 || dirtyAttendance > 0) {
                            await LocalNotifications.schedule({
                                notifications: [
                                    {
                                        title: "النت رجع يا هندسة! ",
                                        body: "عندك داتا وملاحظات متسجلة أوفلاين، افتح الأبلكيشن واعمل مزامنة عشان متضيعش.",
                                        id: 100,
                                        schedule: { at: new Date(Date.now() + 1000) },
                                        sound: null,
                                        smallIcon: "ic_launcher"
                                    }
                                ]
                            });
                        }
                    }
                });

            } catch (error) {
                console.log("مشكلة في تشغيل الإشعارات:", error);
            }
        };

        setupNotifications();

        return () => {
            Network.removeAllListeners();
        };
    }, []);



    const getReportData = () => {
        let list = [];
        const isTargetFriday = isFriday(targetDate);
        const thursdayDate = isTargetFriday ? getServiceWeekRange(targetDate).thursdayDate : '';
        const attendedTasbeha = (c) => isTargetFriday
            ? (c.last_tasbeha === targetDate || c.last_tasbeha === thursdayDate)
            : (c.last_tasbeha === targetDate);

        if (modalState.type === 'absent') {
            list = (children || []).filter(c => c.last_service !== targetDate && c.last_liturgy !== targetDate && !attendedTasbeha(c));
        } else if (modalState.type === 'service') {
            list = (children || []).filter(c => c.last_service === targetDate);
        } else if (modalState.type === 'liturgy') {
            list = (children || []).filter(c => c.last_liturgy === targetDate);
        } else if (modalState.type === 'tasbeha') {
            list = (children || []).filter(attendedTasbeha);
        }

        return {
            boys: list.filter(c => c.gender !== 'بنت'),
            girls: list.filter(c => c.gender === 'بنت')
        };
    };

    const { boys: reportBoys, girls: reportGirls } = modalState.isOpen ? getReportData() : { boys: [], girls: [] };

    const cleanPhoneNumber = (phone) => {
        let clean = String(phone || "").replace(/\D/g, '');
        if (clean.startsWith('0')) clean = '2' + clean;
        else if (!clean.startsWith('20') && clean.length > 0) clean = '20' + clean;
        return clean;
    };

    const getTargetPhone = (child) => {
        if (child.whatsappTarget === 'child' && child.childPhone) return child.childPhone;
        if (child.whatsappTarget === 'child' && !child.childPhone) return child.motherPhone || child.fatherPhone || child.phone;
        if (child.whatsappTarget === 'father' && child.fatherPhone) return child.fatherPhone;
        if (child.whatsappTarget === 'mother' && child.motherPhone) return child.motherPhone;
        return child.motherPhone || child.fatherPhone || child.childPhone || child.phone;
    };

    const generateMissedFridayMsg = (child, specificTarget = null) => {
        const title = child.gender === 'بنت' ? 'مخدومتنا' : 'مخدومنا';
        const namePart = child.name ? child.name.split(' ')[0] : '';
        let msg = `وحشتنا يا ${title} ${namePart ? `(${namePart})` : ''}! \nمجتش ليه الجمعة اللي فاتت؟ مكانك كان فاضي، مستنيينك الجمعة الجاية ضروري!`;

        let phoneStr = '';
        if (specificTarget === 'father' && child.fatherPhone) phoneStr = child.fatherPhone;
        else if (specificTarget === 'mother' && child.motherPhone) phoneStr = child.motherPhone;
        else if (specificTarget === 'child' && child.childPhone) phoneStr = child.childPhone;
        else phoneStr = getTargetPhone(child);

        return `https://api.whatsapp.com/send?phone=${cleanPhoneNumber(phoneStr)}&text=${encodeURIComponent(msg)}`;
    };

    const masterOsras = useMemo(() => {
        if (!isMaster) return [];
        const savedSettings = localStorage.getItem('appSettings');
        if (savedSettings) {
            try {
                const parsed = JSON.parse(savedSettings);
                let list = [];
                if (parsed.services && Array.isArray(parsed.services)) {
                    parsed.services.forEach(s => {
                        if (s.osras) list = [...list, ...s.osras];
                    });
                }
                
                if (currentServant.role === 'أمين مرحلة') {
                    const allowed = currentServant.allowedClasses || [];
                    list = list.filter(osra => allowed.includes(osra.syncKey));
                }
                
                return list;
            } catch (e) { return []; }
        }
        return [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isMaster, currentServant, currentServant?.role, currentServant?.allowedClasses, isHydrating]);

    const handleEnterOsra = (osra) => {
        localStorage.setItem('masterSyncKey', currentSyncKey);
        localStorage.setItem('currentSyncKey', osra.syncKey);
        localStorage.setItem('assignedOsra', osra.name);
        localStorage.setItem('isSuperAdminImpersonating', 'true');
        window.location.reload();
    };

    const handleCurriculumClick = () => {
        if (curriculumPdfUrl) {
            navigate('/pdf-viewer', { state: { pdfUrl: curriculumPdfUrl } });
        } else {
            alert(" لم يتم رفع منهج (ملف PDF) لهذه الأسرة بعد. يمكنك رفعه من صفحة الإعدادات أو لوحة الإدارة.");
        }
    };

    // SmartRadar & SmartWidget logic refactored into main render return

    if (isHydrating) {
        return (
            <div className="fixed inset-0 z-50 bg-gradient-to-br from-indigo-900 via-indigo-950 to-slate-900 flex flex-col items-center justify-center min-h-screen p-4" dir="rtl">
                <div className="relative flex flex-col items-center animate-in fade-in zoom-in duration-700">
                    <div className="w-32 h-32 mb-8 relative">
                        <div className="absolute inset-0 bg-amber-400 rounded-full blur-2xl opacity-20 animate-pulse"></div>
                        <img src="/logo.png?v=3" alt="شعار مدرسة كينونيا" className="w-full h-full object-contain relative z-10 drop-shadow-2xl" onError={handleImageError} />
                    </div>
                    <h1 className="text-3xl font-black text-white mb-2 tracking-wide">كينـونـيـا</h1>
                    <p className="text-indigo-200/80 font-medium text-sm mb-8 animate-pulse">جاري تحميل البيانات...</p>
                    
                    <div className="w-48 h-1.5 bg-indigo-950/50 rounded-full overflow-hidden border border-indigo-500/20 shadow-inner">
                        <div className="h-full bg-gradient-to-r from-amber-400 to-amber-500 w-1/2 animate-[progress_1.5s_ease-in-out_infinite] rounded-full"></div>
                    </div>
                </div>
                <style>{`
                    @keyframes progress {
                        0% { transform: translateX(200%); }
                        100% { transform: translateX(-100%); }
                    }
                `}</style>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-slate-50 relative overflow-x-hidden font-sans pb-10" dir="rtl">
            <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
                <div className="absolute -top-40 -right-40 w-125 h-125 rounded-full bg-indigo-600/5 blur-[100px]" />
                <div className="absolute bottom-10 -left-20 w-100 h-100 rounded-full bg-amber-500/5 blur-[80px]" />
            </div>

            <main className="relative z-10 max-w-4xl mx-auto px-4 pt-6">

                <header className="coptic-card rounded-[2rem] sm:rounded-[2.5rem] p-4 sm:p-6 mb-6">
                    <div className="flex justify-between items-start gap-3">
                        <div className="flex gap-3 sm:gap-4 items-center min-w-0">

                            <div className="relative flex shrink-0">
                                {!isMaster && (
                                    appSettings.osraLogo || TENANT_CONFIG.DEFAULT_OSRA_LOGO ? (
                                        <img src={appSettings.osraLogo || TENANT_CONFIG.DEFAULT_OSRA_LOGO} alt="لوجو الأسرة" width="64" height="64" loading="lazy" decoding="async" onError={handleImageError} className="w-13 h-13 sm:w-16 sm:h-16 rounded-full border-3 sm:border-4 border-white shadow-md z-10 bg-slate-100 object-cover" />
                                    ) : (
                                        <div className="w-13 h-13 sm:w-16 sm:h-16 rounded-full border-3 sm:border-4 border-white shadow-md z-10 bg-[#FAF3E3] flex items-center justify-center text-lg sm:text-xl font-black text-[#1B2A59]">
                                            {appSettings.osraName ? appSettings.osraName.charAt(0) : "أ"}
                                        </div>
                                    )
                                )}
                                <img src={appSettings.khedmaLogo || TENANT_CONFIG.DEFAULT_KHEDMA_LOGO || '/logo.png?v=3'} alt="شعار مدرسة كينونيا" width="64" height="64" loading="lazy" decoding="async" onError={handleImageError} className={`w-13 h-13 sm:w-16 sm:h-16 rounded-full border-3 sm:border-4 border-white shadow-md bg-white object-contain ${!isMaster ? '-mr-5 sm:-mr-6' : ''}`} />
                            </div>

                            <div className="min-w-0">
                                <h2 className="text-xs md:text-sm font-black text-[#C8942E] mb-0.5 truncate">{appSettings.osraName}</h2>
                                <h1 className="text-lg sm:text-2xl lg:text-3xl font-black text-[#1B2A59] mb-1 leading-snug">{appSettings.khedmaName}</h1>

                                {/* زرار الكلندر موجود للكل يقدر يدوس عليه */}
                                <div
                                    onClick={() => {
                                        localStorage.setItem('lastSeenGlobalEventTime', Date.now().toString());
                                        navigate('/calendar');
                                    }}
                                    className="flex flex-col gap-1 mt-3 cursor-pointer hover:scale-[1.02] active:scale-95 transition-all group select-none relative"
                                    title="افتح أجندة الخدمة والمهام"
                                >
                                    {unseenGlobalEventsCount > 0 && (
                                        <div className="absolute -top-3 -right-2 z-10 flex items-center gap-1 bg-white px-1.5 py-0.5 rounded-full border border-red-200 shadow-sm">
                                            <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500">
                                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                                            </span>
                                            <span className="text-[9px] font-black text-red-600">حدث جديد</span>
                                        </div>
                                    )}
                                    <div className="inline-flex items-center gap-1.5 text-[11px] md:text-xs font-bold text-slate-600 bg-slate-100 px-3 py-1 rounded-lg w-fit group-hover:bg-blue-50 group-hover:text-blue-700 border border-transparent group-hover:border-blue-200 transition-colors shadow-sm">
                                        <CalendarDays size={14} className="text-blue-500 group-hover:scale-110 transition-transform" /> {gregorianDate}
                                    </div>

                                    <div className="inline-flex items-center gap-1.5 text-[11px] md:text-xs font-bold text-amber-700 bg-amber-50 px-3 py-1 rounded-lg border border-amber-100 w-fit group-hover:bg-amber-100 transition-colors shadow-sm">
                                        <Church size={14} className="text-amber-500 group-hover:scale-110 transition-transform" /> {copticDate}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="flex flex-col gap-3">
                            <button
                                onClick={() => setIsMyProfileOpen(true)}
                                aria-label="الملف الشخصي"
                                className="w-12 h-12 rounded-full bg-indigo-50 text-indigo-600 flex justify-center items-center hover:bg-indigo-600 hover:text-white transition-all shadow-sm"
                            >
                                <UserCircle size={24} />
                            </button>
                            <Link to="/dashboard" aria-label="لوحة التحكم والإعدادات" className="w-12 h-12 rounded-full bg-slate-100 text-slate-600 flex justify-center items-center hover:bg-indigo-600 hover:text-white transition-all shadow-sm">
                                <Settings size={24} />
                            </Link>
                        </div>
                    </div>
                </header>



                {/* Smart Alerts (Phase 6) */}
                <SmartAlerts />

                {/* التطبيقات الذكية المتغيرة (تم إزالتها وتحويلها لبطاقات رئيسية بناءً على طلب المستخدم) */}



                {/* لوحة الكاهن الشاملة + فصل الخدام (تظهر فقط للأدمن/الكاهن) */}
                {((isMaster && currentServant.role !== 'أمين مرحلة') || canAccessServantsHub) && (
                    <div className="mb-8 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        {isMaster && currentServant.role !== 'أمين مرحلة' && (
                            <Link to="/master-dashboard" className={`flex items-center justify-between bg-linear-to-r from-amber-500 to-yellow-500 p-4 rounded-3xl shadow-lg shadow-amber-500/20 active:scale-95 transition-transform border border-amber-300 ${!canAccessServantsHub ? 'sm:col-span-2' : ''}`}>
                                <div className="flex items-center gap-3 text-white">
                                    <div className="bg-white/20 p-2 rounded-xl backdrop-blur-sm">
                                        <Crown size={24} />
                                    </div>
                                    <div>
                                        <h2 className="font-black text-lg">لوحة الكاهن الشاملة</h2>
                                        <p className="text-[10px] font-bold text-amber-50">مراقبة جميع الأسر والمخدومين</p>
                                    </div>
                                </div>
                                <ArrowRight size={20} className="text-white opacity-80" />
                            </Link>
                        )}
                        {canAccessServantsHub && (
                            <Link
                                to="/admin/servants-hub"
                                className={`flex items-center justify-between p-4 rounded-3xl shadow-lg active:scale-95 transition-transform border border-amber-400/50 text-amber-100 ${!(isMaster && currentServant.role !== 'أمين مرحلة') ? 'sm:col-span-2' : ''}`}
                                style={{ background: 'linear-gradient(135deg, #111C3D 0%, #1B2A59 62%, #8C621E 100%)' }}
                            >
                                <div className="flex items-center gap-3">
                                    <div className="bg-amber-400/20 border border-amber-300/40 p-2 rounded-xl backdrop-blur-sm text-amber-200">
                                        <ShieldCheck size={24} />
                                    </div>
                                    <div>
                                        <h2 className="font-black text-lg text-amber-100">فصل الخدام</h2>
                                        <p className="text-[10px] font-bold text-amber-200/85">متابعة حضور وخدمة الخدام — خاص بالأدمن فقط</p>
                                    </div>
                                </div>
                                <ArrowRight size={20} className="text-amber-200 opacity-85" />
                            </Link>
                        )}
                    </div>
                )}

                {/* Classes Dashboard (Central Control Room) */}
                {isMaster && (
                    <div className="mb-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
                        <h2 className="text-xl font-black text-indigo-900 mb-4 flex items-center gap-2">
                            <Church className="text-amber-500" /> لوحة الفصول والأسر
                        </h2>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {masterOsras.length > 0 ? masterOsras.map((osra, i) => (
                                <div key={i} className="bg-gradient-to-br from-indigo-900 to-indigo-950 p-5 rounded-3xl shadow-xl shadow-indigo-900/20 border border-amber-500/20 flex flex-col justify-between hover:scale-[1.02] transition-transform">
                                    <div className="flex items-center gap-4 mb-5">
                                        {osra.logo || TENANT_CONFIG.DEFAULT_OSRA_LOGO ? (
                                            <img src={osra.logo || TENANT_CONFIG.DEFAULT_OSRA_LOGO} alt={osra.name} onError={handleImageError} className="w-14 h-14 rounded-2xl object-cover bg-white p-1 shadow-sm" />
                                        ) : (
                                            <div className="w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center text-xl font-black text-white p-1 shadow-sm border border-white/30">
                                                {osra.name ? osra.name.charAt(0) : "ف"}
                                            </div>
                                        )}
                                        <div>
                                            <h3 className="text-white font-black text-lg">{osra.name}</h3>
                                        </div>
                                    </div>
                                    <button
                                        onClick={() => handleEnterOsra(osra)}
                                        className="w-full bg-amber-500 hover:bg-amber-400 text-indigo-950 py-3 rounded-2xl text-sm font-black shadow-md transition-colors flex items-center justify-center gap-2"
                                    >
                                        <Award size={18} /> الدخول كخادم للأسرة
                                    </button>
                                </div>
                            )) : (
                                <div className="col-span-full text-center p-8 bg-white rounded-3xl shadow-sm border border-slate-100 text-slate-500 font-bold">
                                    لا توجد أسر مخصصة لك.
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* 3 Primary Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
                    {/* 1. سجل الغياب */}
                    {!isMaster && (
                        <div className="relative overflow-hidden p-6 rounded-3xl border border-indigo-100 shadow-xl bg-white hover:border-indigo-300 transition-all duration-300 flex flex-col items-center text-center">
                            <Link to="/attendance" className="flex flex-col items-center w-full pb-4">
                                <div className="w-16 h-16 rounded-full bg-indigo-900 text-white flex items-center justify-center mb-3 transition-transform hover:scale-110">
                                    <Users size={32} strokeWidth={2} />
                                </div>
                                <h2 className="text-xl font-black mb-1 text-indigo-900">سجل الغياب</h2>
                                <p className="text-[11px] font-bold text-slate-500">تسجيل ومتابعة حضور اليوم</p>
                            </Link>

                            <div className="w-full pt-4 border-t border-slate-100 grid grid-cols-1 gap-2 mt-auto">
                                <button onClick={() => setModalState({ isOpen: true, type: 'absent' })} className="bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl text-xs font-black shadow-md transition-all flex items-center justify-center gap-1.5 w-full">
                                    <UserMinus size={14} /> مين غاب؟
                                </button>
                                <div className="grid grid-cols-3 gap-1.5 w-full">
                                    <button onClick={() => setModalState({ isOpen: true, type: 'service' })} className="bg-emerald-600 hover:bg-emerald-700 text-white py-2 px-1 rounded-xl text-[11px] font-black shadow-md transition-all flex items-center justify-center gap-1">
                                        <UserCheck size={13} className="shrink-0" /> <span>الخدمة</span>
                                    </button>
                                    <button onClick={() => setModalState({ isOpen: true, type: 'liturgy' })} className="bg-[#1B2A59] hover:bg-[#253875] text-white py-2 px-1 rounded-xl text-[11px] font-black shadow-md transition-all flex items-center justify-center gap-1">
                                        <Church size={13} className="shrink-0" /> <span>القداس</span>
                                    </button>
                                    <button onClick={() => setModalState({ isOpen: true, type: 'tasbeha' })} className="bg-purple-700 hover:bg-purple-800 text-white py-2 px-1 rounded-xl text-[11px] font-black shadow-md transition-all flex items-center justify-center gap-1">
                                        <Music size={13} className="shrink-0" /> <span>التسبحة</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* 2. أعياد الميلاد والمواظبة */}
                    {!isMaster && (
                        <div className="relative overflow-hidden p-6 rounded-3xl bg-white border border-indigo-100 shadow-xl transition-all duration-300 flex flex-col">
                            <div className="flex items-center gap-3 mb-4 border-b border-slate-100 pb-3">
                                <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center">
                                    <Gift size={20} />
                                </div>
                                <div>
                                    <h2 className="text-lg font-black text-indigo-900">أعياد الميلاد</h2>
                                </div>
                            </div>

                            <div className="flex flex-col gap-3 flex-1 overflow-y-auto max-h-40 pr-1 mb-4">
                                {widgetData?.birthdays?.length > 0 ? widgetData.birthdays.map(c => (
                                    <div key={c.id} className="flex justify-between items-center bg-slate-50 p-3 rounded-2xl">
                                        <span className="text-xs font-black text-indigo-900">{c.name}</span>
                                        <Gift className="text-amber-500" size={16} />
                                    </div>
                                )) : <p className="text-xs font-bold text-slate-400 text-center py-2">لا يوجد أعياد ميلاد هذا الشهر</p>}
                            </div>

                            <div className="w-full pt-4 border-t border-slate-100 mt-auto">
                                <button onClick={() => setModalState({ isOpen: true, type: 'champions' })} className="w-full bg-[#C8942E] hover:bg-amber-700 text-white py-2.5 rounded-xl text-xs font-black shadow-md transition-all flex items-center justify-center gap-1.5">
                                    <Trophy size={15} /> عرض مخدومين المواظبة
                                </button>
                            </div>
                        </div>
                    )}

                    {/* 3. الافتقاد */}
                    {!isMaster && (
                        <Link to="/visitation" className="group p-6 rounded-3xl bg-white border border-indigo-100 hover:border-indigo-300 shadow-xl hover:shadow-indigo-900/20 transition-all duration-300 flex flex-col items-center justify-center text-center cursor-pointer">
                            <div className="w-16 h-16 rounded-full bg-indigo-900 text-amber-500 flex items-center justify-center mb-3 transition-transform group-hover:scale-110">
                                <MapPin size={32} strokeWidth={2} />
                            </div>
                            <h2 className="text-xl font-black text-indigo-900 mb-1">خريطة الافتقاد</h2>
                            <p className="text-[11px] font-bold text-slate-500">متابعة الغياب وزيارات البيوت</p>
                        </Link>
                    )}
                </div>

                {/* تسجيل حضور الخادم الذاتي (Self Check-in) */}
                {!isMaster && (
                    <div className="mb-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
                        <button
                            onClick={() => navigate('/servant-checkin')}
                            className="w-full bg-gradient-to-l from-emerald-600 to-emerald-800 hover:from-emerald-700 hover:to-emerald-900 p-6 rounded-[2.5rem] shadow-xl shadow-emerald-900/20 hover:shadow-2xl transition-all duration-300 flex items-center justify-between group border border-emerald-500/30 text-right cursor-pointer transform active:scale-95"
                        >
                            <div className="flex items-center gap-4">
                                <div className="w-14 h-14 bg-white/20 text-white rounded-2xl flex items-center justify-center group-hover:scale-105 transition-all backdrop-blur-sm">
                                    <UserCheck size={28} />
                                </div>
                                <div>
                                    <h2 className="text-lg font-black text-white">تسجيل حضوري اليوم</h2>
                                    <p className="text-xs text-emerald-100 mt-1 font-bold">
                                        سجل حضورك، القداس، والافتقاد بضغطة واحدة
                                    </p>
                                </div>
                            </div>
                            <div className="w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center group-hover:-translate-x-1 transition-all">
                                <ChevronRight size={20} className="rotate-180" />
                            </div>
                        </button>
                    </div>
                )}

                {/* دليل الأبطال (Deacons Directory) */}
                {!isMaster && (
                    <div className="mb-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
                        <button
                            onClick={() => navigate('/info-directory')}
                            className="w-full bg-indigo-900 hover:bg-indigo-950 p-6 rounded-[2.5rem] shadow-md hover:shadow-lg transition-all duration-300 flex items-center justify-between group border border-indigo-800 text-right cursor-pointer"
                        >
                            <div className="flex items-center gap-4">
                                <div className="w-14 h-14 bg-amber-500/10 text-amber-500 rounded-2xl flex items-center justify-center group-hover:scale-105 transition-all">
                                    <BookOpen size={28} />
                                </div>
                                <div>
                                    <h2 className="text-lg font-black text-white">دليل المخدومين</h2>
                                    <p className="text-xs text-indigo-200 mt-1 font-bold">
                                        عرض وتعديل بيانات المخدومين، المجموعات، والملفات الشخصية بالكامل
                                    </p>
                                </div>
                            </div>
                            <div className="w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center group-hover:translate-x-[-4px] transition-all">
                                <ChevronRight size={20} className="rotate-180" />
                            </div>
                        </button>
                    </div>
                )}

                {/* Sections for Exams and Curriculum */}
                {!isMaster && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
                        <Link to="/exams" className="bg-white p-5 rounded-2xl shadow-md border border-slate-100 flex items-center gap-4 hover:bg-slate-50 transition-all duration-300">
                            <div className="w-12 h-12 rounded-full bg-indigo-100 text-indigo-900 flex items-center justify-center">
                                <Award size={24} />
                            </div>
                            <div>
                                <h3 className="font-black text-indigo-900">الامتحانات والدرجات</h3>
                                <p className="text-xs text-slate-500 font-bold">رصد وتقييم أداء المخدومين</p>
                            </div>
                        </Link>

                        <div
                            onClick={handleCurriculumClick}
                            className="bg-white p-5 rounded-2xl shadow-md border border-slate-100 flex items-center gap-4 hover:bg-slate-50 transition-all duration-300 cursor-pointer"
                        >
                            <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center">
                                <FileText size={24} />
                            </div>
                            <div>
                                <h3 className="font-black text-indigo-900">منهج الفصل الدراسي</h3>
                                <p className="text-xs text-slate-500 font-bold">تصفح وقراءة المذكرة</p>
                            </div>
                        </div>
                    </div>
                )}

                {/* أدوات QR — تسجيل حضور وطباعة كارنيهات */}
                {!isMaster && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
                        <Link to="/qr-attendance" className="bg-white p-5 rounded-2xl shadow-md border border-slate-100 flex items-center gap-4 hover:bg-slate-50 transition-all duration-300">
                            <div className="w-12 h-12 rounded-full bg-violet-100 text-violet-700 flex items-center justify-center">
                                <QrCode size={24} />
                            </div>
                            <div>
                                <h3 className="font-black text-indigo-900">حضور QR سريع</h3>
                                <p className="text-xs text-slate-500 font-bold">مسح بطاقات المخدومين وتسجيل الحضور</p>
                            </div>
                        </Link>

                        <Link to="/generate-cards" className="bg-white p-5 rounded-2xl shadow-md border border-slate-100 flex items-center gap-4 hover:bg-slate-50 transition-all duration-300">
                            <div className="w-12 h-12 rounded-full bg-cyan-100 text-cyan-700 flex items-center justify-center">
                                <CreditCard size={24} />
                            </div>
                            <div>
                                <h3 className="font-black text-indigo-900">طباعة كارنيهات QR</h3>
                                <p className="text-xs text-slate-500 font-bold">إنشاء وطباعة بطاقات QR للمخدومين</p>
                            </div>
                        </Link>
                    </div>
                )}

                {/* متابعة أنشطة الخدمة (Read-Only) */}
                {!isMaster && (
                    <div className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-100 mb-8">
                        <h3 className="text-lg font-black text-slate-800 mb-6 flex items-center gap-2">
                            <Target className="text-indigo-500" size={24} /> متابعة أنشطة الخدمة
                        </h3>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            {/* Targeted */}
                            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                                <h4 className="font-black text-slate-700 mb-4 flex items-center gap-2">
                                    <Target size={18} className="text-blue-500" /> مستهدف
                                </h4>
                                <div className="space-y-3">
                                    {(activities.targeted || []).length === 0 ? (
                                        <p className="text-xs text-slate-400 font-bold text-center">لا توجد أنشطة مستهدفة.</p>
                                    ) : (
                                        (activities.targeted || []).map(act => (
                                            <div key={act.id} className="bg-white p-3 rounded-xl shadow-sm border border-slate-200">
                                                <p className="text-sm font-bold text-slate-700">{act.text}</p>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>

                            {/* Executed */}
                            <div className="bg-green-50/30 p-4 rounded-2xl border border-green-100">
                                <h4 className="font-black text-slate-700 mb-4 flex items-center gap-2">
                                    <CheckCircle size={18} className="text-green-500" /> تم تنفيذه
                                </h4>
                                <div className="space-y-3">
                                    {(activities.executed || []).length === 0 ? (
                                        <p className="text-xs text-slate-400 font-bold text-center">لا توجد أنشطة منفذة.</p>
                                    ) : (
                                        (activities.executed || []).map(act => (
                                            <div key={act.id} className="bg-white p-3 rounded-xl shadow-sm border border-green-200 flex items-center gap-2">
                                                <CheckCircle size={20} className="text-green-600 shrink-0" />
                                                <p className="text-sm font-bold text-slate-800">{act.text}</p>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                )}

            </main>

            {/* المودال بتاع تقرير الغياب السريع */}
            {modalState.isOpen && (
                <div className="fixed inset-0 z-[100] flex items-end md:items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in">
                    <div className="bg-white w-full max-w-md rounded-[2.5rem] p-6 shadow-2xl animate-in slide-in-from-bottom-8">
                        <div className="flex justify-between items-center mb-6 border-b border-slate-100 pb-4">
                            <h2 className={`text-lg font-black flex items-center gap-2 
                                ${modalState.type === 'absent' ? 'text-red-600' : modalState.type === 'champions' ? 'text-amber-500' : modalState.type === 'service' ? 'text-green-600' : modalState.type === 'tasbeha' ? 'text-purple-600' : 'text-blue-600'}`}>
                                {modalState.type === 'absent' && <><UserMinus size={20} /> مين غاب؟</>}
                                {modalState.type === 'service' && <><BookOpen size={20} /> حضروا الخدمة</>}
                                {modalState.type === 'liturgy' && <><Church size={20} /> حضروا القداس</>}
                                {modalState.type === 'tasbeha' && <><Music size={20} /> حضروا التسبحة</>}
                                {modalState.type === 'champions' && <><Award size={20} className="text-[#C8942E]" /> مخدومين المواظبة</>}
                            </h2>
                            <button onClick={() => setModalState({ isOpen: false, type: null })} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:bg-slate-200 transition-colors"><X size={16} /></button>
                        </div>

                        <div className="max-h-[60vh] overflow-y-auto pr-1">
                            {modalState.type === 'champions' ? (
                                <div className="space-y-2.5">
                                    {widgetData.topStreaks.length > 0 ? (
                                        widgetData.topStreaks.map((child, index) => (
                                            <div key={child.id} className="flex justify-between items-center bg-amber-50/50 p-3.5 rounded-2xl border border-amber-100 shadow-sm">
                                                <div className="flex items-center gap-2.5">
                                                    <span className="w-6 h-6 rounded-full bg-[#C8942E] text-white font-black text-xs flex items-center justify-center">
                                                        {index + 1}
                                                    </span>
                                                    <span className="font-black text-xs text-slate-800">{child.name}</span>
                                                </div>
                                                <span className="text-xs font-black text-amber-800 bg-amber-100 px-3 py-1 rounded-xl flex items-center gap-1">
                                                    <Flame size={13} className="text-amber-600" /> {child.streak} مواظبة
                                                </span>
                                            </div>
                                        ))
                                    ) : (
                                        <p className="text-xs font-bold text-slate-400 text-center py-4">لا يوجد مخدومين مواظبة حالياً</p>
                                    )}
                                </div>
                            ) : (
                                <>
                                    {reportBoys.length > 0 && (
                                        <div className="mb-6">
                                            <h3 className="bg-blue-50 text-blue-700 font-black text-xs py-2 px-3 rounded-lg mb-3 inline-flex items-center gap-1.5">
                                                <User size={13} /> ولاد ({reportBoys.length})
                                            </h3>
                                            <div className="space-y-2">
                                                {reportBoys.map(child => (
                                                    <div key={child.id} className="flex justify-between items-center gap-2 bg-white p-3 rounded-2xl border border-slate-200 shadow-sm">
                                                        <span className="font-black text-xs text-slate-700">{child.name || 'بدون اسم'}</span>
                                                        {modalState.type === 'absent' && (
                                                            <div className="flex gap-1 flex-wrap justify-end">
                                                                {child.fatherPhone && <a href={generateMissedFridayMsg(child, 'father')} target="_blank" rel="noreferrer" className="bg-blue-600 text-blue-50 px-2 py-1 rounded-lg text-[10px] font-black flex items-center gap-1 hover:bg-blue-700"><PhoneCall size={10} /> أب</a>}
                                                                {child.motherPhone && <a href={generateMissedFridayMsg(child, 'mother')} target="_blank" rel="noreferrer" className="bg-pink-600 text-pink-50 px-2 py-1 rounded-lg text-[10px] font-black flex items-center gap-1 hover:bg-pink-700"><PhoneCall size={10} /> أم</a>}
                                                                {child.childPhone && <a href={generateMissedFridayMsg(child, 'child')} target="_blank" rel="noreferrer" className="bg-green-600 text-green-50 px-2 py-1 rounded-lg text-[10px] font-black flex items-center gap-1 hover:bg-green-700"><PhoneCall size={10} /> مخدوم</a>}
                                                                {(!child.fatherPhone && !child.motherPhone && !child.childPhone) && <a href={generateMissedFridayMsg(child)} target="_blank" rel="noreferrer" className="bg-slate-600 text-slate-50 px-2 py-1 rounded-lg text-[10px] font-black flex items-center gap-1 hover:bg-slate-700"><MessageCircleWarning size={12} /> رسالة</a>}
                                                            </div>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {reportGirls.length > 0 && (
                                        <div>
                                            <h3 className="bg-pink-50 text-pink-700 font-black text-xs py-2 px-3 rounded-lg mb-3 inline-flex items-center gap-1.5">
                                                <User size={13} /> بنات ({reportGirls.length})
                                            </h3>
                                            <div className="space-y-2">
                                                {reportGirls.map(child => (
                                                    <div key={child.id} className="flex justify-between items-center gap-2 bg-white p-3 rounded-2xl border border-slate-200 shadow-sm">
                                                        <span className="font-black text-xs text-slate-700">{child.name || 'بدون اسم'}</span>
                                                        {modalState.type === 'absent' && (
                                                            <div className="flex gap-1 flex-wrap justify-end">
                                                                {child.fatherPhone && <a href={generateMissedFridayMsg(child, 'father')} target="_blank" rel="noreferrer" className="bg-blue-600 text-blue-50 px-2 py-1 rounded-lg text-[10px] font-black flex items-center gap-1 hover:bg-blue-700"><PhoneCall size={10} /> أب</a>}
                                                                {child.motherPhone && <a href={generateMissedFridayMsg(child, 'mother')} target="_blank" rel="noreferrer" className="bg-pink-600 text-pink-50 px-2 py-1 rounded-lg text-[10px] font-black flex items-center gap-1 hover:bg-pink-700"><PhoneCall size={10} /> أم</a>}
                                                                {child.childPhone && <a href={generateMissedFridayMsg(child, 'child')} target="_blank" rel="noreferrer" className="bg-green-600 text-green-50 px-2 py-1 rounded-lg text-[10px] font-black flex items-center gap-1 hover:bg-green-700"><PhoneCall size={10} /> مخدوم</a>}
                                                                {(!child.fatherPhone && !child.motherPhone && !child.childPhone) && <a href={generateMissedFridayMsg(child)} target="_blank" rel="noreferrer" className="bg-slate-600 text-slate-50 px-2 py-1 rounded-lg text-[10px] font-black flex items-center gap-1 hover:bg-slate-700"><MessageCircleWarning size={12} /> رسالة</a>}
                                                            </div>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {reportBoys.length === 0 && reportGirls.length === 0 && (
                                        <div className="text-center py-8 text-slate-400 font-bold text-sm">مفيش بيانات للتقرير ده.</div>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* My Profile Modal (Self View - Editable) */}
            <ServantProfile
                servantData={null}
                isOpen={isMyProfileOpen}
                onClose={() => setIsMyProfileOpen(false)}
                readOnly={false}
            />
        </div>
    );
}