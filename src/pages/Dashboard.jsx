/* eslint-disable no-unused-vars */
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { uploadImageToCloudinary } from '../utils/cloudinary';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { Link, useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { collection, getDocs, onSnapshot, collectionGroup, setDoc, doc, addDoc, deleteDoc } from 'firebase/firestore';
import { firestore } from '../db/firebase';
import { encryptData, decryptData } from '../encryption';
import {
    BarChart3, Users, User, ArrowRight, TrendingUp, TrendingDown,
    ImagePlus, Loader2, Sparkles, BookOpen, UserPlus, Edit3, Trash2,
    Lock, Shirt, MapPin, DatabaseBackup, Save, FileSpreadsheet, ChevronRight, Phone, Search, Map as MapIcon, Calendar, Briefcase, StickyNote, Camera,
    LogOut, ShieldAlert, Download, AlertTriangle, RefreshCw, Music, CloudUpload, UserCheck, ClipboardList, Printer, Upload
} from 'lucide-react';
import useAutoSync from '../hooks/useAutoSync';
import { calculateExactAge } from '../utils/dateUtils';
import ExcelImporter from '../components/ExcelImporter';
import { generateChildId } from '../utils/idGenerator';
import {
    safePurgeLocalChild,
    saveAndSyncChildEdit,
    softDeleteChildWithSync,
    getCurrentServantModificationName,
    pushSingleDirtyChildToCloud
} from '../db/sync';
import { beginActiveUpload, endActiveUpload } from '../db/syncState';
import { isStrictAdminSession } from '../utils/adminAuth';
import {
    formatLocalDate,
    getAttendanceServiceWeekId,
    getFridaysOfMonth
} from '../utils/serviceWeekUtils';
import {
    normalizeArabicName,
    matchesArabicSearchQuery,
    buildStrictDuplicateKey,
    getAllConfiguredOsras,
    resolveChildClassInfo,
    normalizeToValidSyncKey,
    parseTimestampMs
} from '../utils/nameUtils';
import { getActiveValidChildren } from '../utils/activeChildrenFilter';
import {
    compressImageToBase64,
    handleImageError,
    ensureExcelSafeImage,
    sanitizeExcelRow,
    getAvatarUrl,
    isValidProfilePic,
    isLikelyImageFile
} from '../utils/imageUtils';
import SmartAlertsCard from '../components/SmartAlertsCard';
import ChildPhotoPicker from '../components/ChildPhotoPicker';

const getSettings = () => {
    const defaults = {
        khedmaName: "خدمة ابتدائي",
        osraLogo: "",
        aiPrompt: "خادم بمدارس الأحد 10 سنوات. حضر درس بعنوان: '[اسم_الدرس]'. مقسم لـ: 1. قصة مشوقة 2. أسئلة تفاعلية 3. لعبة حركية. باللغة العربية.",
        secretPass: "1234",
        deletePass: "مسح",
        adminPass: "admin"
    };
    const saved = localStorage.getItem('appSettings');
    if (saved) {
        try { return { ...defaults, ...JSON.parse(saved) }; }
        catch (e) { return defaults; }
    }
    return defaults;
};

export default function Dashboard() {
    const [currentView, setCurrentView] = useState('menu');
    const [appSettings, setAppSettings] = useState(getSettings());
    const currentSyncKey = (localStorage.getItem('currentSyncKey') || '').trim();
    const canAccessServantsHub = isStrictAdminSession();
    const currentServantObj = useMemo(() => {
        try {
            return JSON.parse(localStorage.getItem('currentServant') || '{}');
        } catch (e) {
            return {};
        }
    }, []);

    useEffect(() => {
        const handleAppSettingsUpdated = () => {
            setAppSettings(getSettings());
        };
        window.addEventListener('appSettings-updated', handleAppSettingsUpdated);
        return () => {
            window.removeEventListener('appSettings-updated', handleAppSettingsUpdated);
        };
    }, []);
    const isMaster = currentSyncKey === 'MASTER_ACCESS' || 
                     currentSyncKey === 'ADMIN_MODE' || 
                     currentSyncKey === 'STAGE_ADMIN' ||
                     currentServantObj.role === 'أدمن مساعد' ||
                     currentServantObj.role === 'كاهن' ||
                     currentServantObj.role === 'Super Admin';
    
    const allowedClasses = currentServantObj.allowedClasses || [];

    // All Osras from appSettings (supports khedmas, osras, and legacy services)
    const allOsras = useMemo(() => {
        const configured = getAllConfiguredOsras(appSettings);
        if (configured.length > 0) {
            return configured.map(o => ({
                name: o.name,
                syncKey: String(o.syncKey).trim(),
                stage: o.serviceName || ''
            }));
        }
        const list = [];
        (appSettings.services || []).forEach(srv => {
            (srv.osras || []).forEach(osra => {
                if (osra.syncKey) {
                    list.push({
                        name: osra.name,
                        syncKey: String(osra.syncKey).trim(),
                        stage: srv.name
                    });
                }
            });
        });
        return list;
    }, [appSettings]);

    // Active class filter state for Admins (determines activeClassKey)
    const [selectedAdminClass, setSelectedAdminClass] = useState(() => {
        return sessionStorage.getItem('dashboard_admin_class_filter') ||
               sessionStorage.getItem('master_osraKey') ||
               localStorage.getItem('selectedOsraSyncKey') ||
               localStorage.getItem('impersonatedOsra') ||
               localStorage.getItem('selectedOsra') ||
               '';
    });

    const handleAdminClassChange = (newKey) => {
        setSelectedAdminClass(newKey);
        if (newKey) {
            sessionStorage.setItem('dashboard_admin_class_filter', newKey);
            localStorage.setItem('selectedOsraSyncKey', newKey);
        } else {
            sessionStorage.removeItem('dashboard_admin_class_filter');
            localStorage.removeItem('selectedOsraSyncKey');
        }
    };

    const activeClassKey = useMemo(() => {
        if (!isMaster || (currentSyncKey && currentSyncKey !== 'MASTER_ACCESS' && currentSyncKey !== 'ADMIN_MODE' && currentSyncKey !== 'STAGE_ADMIN')) {
            return String(currentSyncKey || '').trim();
        }
        if (selectedAdminClass && selectedAdminClass !== 'ALL_CHURCH') {
            return String(selectedAdminClass).trim();
        }
        const fallback = sessionStorage.getItem('master_osraKey') || localStorage.getItem('selectedOsraSyncKey') || '';
        if (fallback && fallback !== 'ALL_CHURCH') return String(fallback).trim();
        return '';
    }, [isMaster, currentSyncKey, selectedAdminClass]);

    // Physical purge of any duplicate attendance rows in db.attendance on mount
    useEffect(() => {
        const purgeDuplicateAttendance = async () => {
            try {
                if (!db || !db.attendance) return;
                const allRecords = await db.attendance.toArray();
                if (!allRecords || allRecords.length === 0) return;

                const groups = new Map();
                for (const rec of allRecords) {
                    if (!rec || !rec.date || !rec.childId) continue;
                    const cleanDate = String(rec.date).trim();
                    const cleanChildId = String(rec.childId).trim();
                    const sessionToken = String(rec.sessionId || rec.sessionKey || rec.type || 'service').trim().toLowerCase();
                    const key = `${cleanDate}_${cleanChildId}_${sessionToken}`;

                    if (!groups.has(key)) {
                        groups.set(key, []);
                    }
                    groups.get(key).push(rec);
                }

                const idsToDelete = [];
                for (const [, records] of groups.entries()) {
                    if (records.length > 1) {
                        records.sort((a, b) => {
                            const timeA = parseTimestampMs(a.updatedAt);
                            const timeB = parseTimestampMs(b.updatedAt);
                            if (timeB !== timeA) return timeB - timeA;
                            return String(b.id || '').localeCompare(String(a.id || ''));
                        });
                        for (let i = 1; i < records.length; i++) {
                            idsToDelete.push(records[i].id);
                        }
                    }
                }

                if (idsToDelete.length > 0) {
                    console.log(`[Dashboard] Purged ${idsToDelete.length} duplicate attendance rows from Dexie.`);
                    await db.attendance.bulkDelete(idsToDelete);
                }
            } catch (err) {
                console.warn("[Dashboard] Error purging duplicate attendance:", err);
            }
        };

        try {
            purgeDuplicateAttendance().catch(err => {
                console.warn("[Dashboard] Error purging duplicate attendance:", err);
            });
        } catch (err) {
            console.warn("[Dashboard] Error initiating attendance purge:", err);
        }
    }, []);

    const rawChildren = useLiveQuery(async () => {
        let rawKids = [];
        if (currentSyncKey === 'MASTER_ACCESS' || currentSyncKey === 'ADMIN_MODE') {
            rawKids = await db.children.toArray();
            return getActiveValidChildren(rawKids, allOsras);
        } else if (currentSyncKey === 'STAGE_ADMIN') {
            if (allowedClasses.length === 0) return [];
            rawKids = await db.children.where('syncKey').anyOf(allowedClasses).toArray();
            return getActiveValidChildren(rawKids, allOsras, { allowedSyncKeys: allowedClasses });
        } else if (currentSyncKey) {
            rawKids = await db.children.where('syncKey').equals(currentSyncKey).toArray();
            return getActiveValidChildren(rawKids, allOsras, { syncKey: currentSyncKey });
        }
        return [];
    }, [currentSyncKey, allowedClasses.join(','), allOsras]);

    const scopedChildren = useMemo(() => {
        if (!rawChildren) return [];
        if (!activeClassKey || activeClassKey === 'ALL_CHURCH') {
            return rawChildren;
        }
        return rawChildren.filter(c => String(c.syncKey || '').trim() === activeClassKey);
    }, [rawChildren, activeClassKey]);

    const targetChildrenForAlerts = useMemo(() => {
        if (isMaster) {
            return (rawChildren || []).filter(c => !c.isDeleted);
        }
        return (scopedChildren || []).filter(c => !c.isDeleted);
    }, [isMaster, rawChildren, scopedChildren]);

    // فحص صلاحية الأسرة للخادم العادي
    useEffect(() => {
        const verifyServantAccess = async () => {
            try {
                const servantData = localStorage.getItem('currentServant');
                if (!servantData) return;

                const currentServant = JSON.parse(servantData);
                if (!currentServant.osraName) return;

                const querySnapshot = await getDocs(collection(firestore, "System"));
                let isOsraStillExists = false;

                querySnapshot.forEach((docSnap) => {
                    const data = docSnap.data();
                    const configured = getAllConfiguredOsras(data);
                    if (configured.some(o => o.name === currentServant.osraName || o.syncKey === currentServant.osraKey)) {
                        isOsraStillExists = true;
                    }
                    if (data.services) {
                        data.services.forEach(service => {
                            if (service.osras) {
                                service.osras.forEach(osra => {
                                    if (osra.name === currentServant.osraName) {
                                        isOsraStillExists = true;
                                    }
                                });
                            }
                        });
                    }
                });

                if (!isOsraStillExists) {
                    alert(" جالك قرار إزالة! تم إغلاق أسرتك أو إزالتك من النظام المركزي بواسطة الإدارة. جاري مسح بياناتك وتسجيل الخروج فوراً.");

                    db.children.clear();
                    db.attendance.clear();

                    localStorage.removeItem('currentServant');
                    localStorage.removeItem('currentSyncKey');
                    window.location.href = '/login';
                }
            } catch (error) {
                console.error("النت فاصل أو فيه مشكلة في فحص الصلاحيات:", error);
            }
        };

        verifyServantAccess();
    }, []);

    if (!rawChildren) return (
        <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center font-bold text-slate-400 gap-3">
            <Loader2 className="animate-spin text-indigo-500 w-10 h-10" /> جاري تحميل غرفة الإدارة...
        </div>
    );

    const handleLogout = async () => {
        if (window.confirm("متأكد إنك عايز تسجل خروج؟ (سيتم مسح البيانات المحلية من الجهاز للأمان)")) {
            await db.children.clear();
            await db.attendance.clear();

            localStorage.removeItem('currentSyncKey');
            localStorage.removeItem('currentServant');
            window.location.href = '/login';
        }
    };

    const activeClassInfo = activeClassKey ? resolveChildClassInfo(activeClassKey, appSettings) : null;
    const dynamicTitle = (activeClassInfo?.isKnown ? activeClassInfo.osraName : null) || currentServantObj.stageName || currentServantObj.serviceName || currentServantObj.osraName || currentServantObj.role || appSettings.khedmaName || 'الخدمة';

    return (
        <div className="min-h-screen coptic-cream-surface font-sans pb-20 overflow-x-hidden" dir="rtl">
            <header
                className="text-white p-4 sticky top-0 z-50 shadow-lg rounded-b-[2rem] sm:rounded-b-[2.5rem] border-b border-amber-400/35"
                style={{ background: 'linear-gradient(135deg, #162447 0%, #1F3463 72%, #8C621E 100%)' }}
            >
                <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                        {currentView === 'menu' ? (
                            <Link to="/" aria-label="العودة للرئيسية" className="w-10 h-10 bg-white/15 border border-white/20 rounded-full flex items-center justify-center hover:bg-white/25 transition-all shrink-0">
                                <ArrowRight size={20} />
                            </Link>
                        ) : (
                            <button onClick={() => setCurrentView('menu')} aria-label="الرجوع للقائمة" className="w-10 h-10 bg-white/15 border border-white/20 rounded-full flex items-center justify-center hover:bg-white/25 transition-all shrink-0">
                                <ChevronRight size={24} />
                            </button>
                        )}
                        <div className="flex items-center gap-3 min-w-0">
                            <img
                                src={appSettings.osraLogo || '/editions/staff/logo.png?v=3'}
                                width="40"
                                height="40"
                                loading="eager"
                                onError={handleImageError}
                                className="w-10 h-10 rounded-full object-contain p-0.5 border-2 border-amber-300/70 bg-white shrink-0"
                                alt="شعار الفصل"
                            />
                            <div className="min-w-0">
                                <h1 className="text-sm sm:text-base font-black text-amber-100 truncate">
                                    {(currentSyncKey === 'MASTER_ACCESS' || currentSyncKey === 'ADMIN_MODE') ? 'لوحة الإدارة المركزية' : dynamicTitle}
                                </h1>
                                <p className="text-xs font-bold text-indigo-100/90 truncate">
                                    {(currentSyncKey === 'MASTER_ACCESS' || currentSyncKey === 'ADMIN_MODE') ? (activeClassKey ? `${activeClassInfo?.osraName || activeClassKey} (${scopedChildren.length} مخدوم)` : `كل الفصول (${scopedChildren.length} مخدوم)`) : currentView === 'menu' ? 'إدارة الفصل والبيانات' :
                                        currentView === 'stats' ? 'الإحصائيات والداتا' :
                                            currentView === 'kids' ? 'مرايا المخدومين' : 'إدارة الخدمة'}
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </header>

            <main className="p-4 max-w-4xl mx-auto mt-4">
                {(currentSyncKey === 'MASTER_ACCESS' || currentSyncKey === 'ADMIN_MODE' || currentSyncKey === 'STAGE_ADMIN') && allOsras.length > 0 && (
                    <div className="coptic-card p-4 rounded-2xl mb-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs font-black text-[#1B2A59]">
                            <Users className="text-[#C8942E] w-4 h-4 shrink-0" />
                            <span>تحديد الفصل / الأسرة:</span>
                            <span className="bg-[#FAF3E3] text-[#1B2A59] border border-[#DFC48F] px-2.5 py-0.5 rounded-lg text-[11px] font-black tabular-nums">
                                {scopedChildren.length} مخدوم نشط
                            </span>
                        </div>
                        <select
                            value={selectedAdminClass || ''}
                            onChange={(e) => handleAdminClassChange(e.target.value)}
                            className="w-full sm:w-auto px-4 py-2.5 coptic-cream-input rounded-xl text-xs font-black"
                        >
                            <option value="">جميع الفصول (عام)</option>
                            {allOsras.map((osra) => (
                                <option key={osra.syncKey} value={osra.syncKey}>
                                    {osra.stage ? `${osra.stage} - ` : ''}{osra.name}
                                </option>
                            ))}
                        </select>
                    </div>
                )}

                {currentView === 'menu' && (
                    <div className="animate-card-enter">
                        <SmartAlertsCard
                            isMaster={isMaster}
                            allOsras={allOsras}
                            activeClassKey={activeClassKey}
                        />

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <button onClick={() => setCurrentView('stats')} className="coptic-card p-6 rounded-[2rem] flex flex-col items-center text-center group cursor-pointer">
                                <div className="w-16 h-16 bg-[#1B2A59] text-[#F7E8C1] rounded-2xl flex items-center justify-center mb-3 group-hover:scale-105 transition-transform shadow-md"><BarChart3 size={30} /></div>
                                <h2 className="text-lg sm:text-xl font-black text-[#1B2A59]">الإحصائيات والداتا</h2>
                                <p className="text-xs font-bold text-[#6E5329] mt-1">التقارير، كشوفات الإكسيل، ومؤشرات الحضور</p>
                            </button>

                            {isMaster && (
                                <>
                                    <Link to="/admin/servants-followup" className="coptic-card p-6 rounded-[2rem] flex flex-col items-center text-center group">
                                        <div className="w-16 h-16 bg-emerald-700 text-white rounded-2xl flex items-center justify-center mb-3 group-hover:scale-105 transition-transform shadow-md"><ClipboardList size={30} /></div>
                                        <h2 className="text-lg sm:text-xl font-black text-[#1B2A59]">متابعة وتقييم الخدام</h2>
                                        <p className="text-xs font-bold text-[#6E5329] mt-1">حضور، تحضير، قداسات، وافتقاد</p>
                                    </Link>

                                    <Link to="/admin/servants-report" className="coptic-card p-6 rounded-[2rem] flex flex-col items-center text-center group">
                                        <div className="w-16 h-16 bg-[#C8942E] text-white rounded-2xl flex items-center justify-center mb-3 group-hover:scale-105 transition-transform shadow-md"><Printer size={30} /></div>
                                        <h2 className="text-lg sm:text-xl font-black text-[#1B2A59]">التقرير الشهري للخدام</h2>
                                        <p className="text-xs font-bold text-[#6E5329] mt-1">تجميع وطباعة التقرير الشامل</p>
                                    </Link>
                                </>
                            )}

                            {canAccessServantsHub && (
                                <Link to="/admin/servants-hub" className="coptic-card p-6 rounded-[2rem] flex flex-col items-center text-center group">
                                    <div className="w-16 h-16 bg-[#162447] text-[#F4D078] rounded-2xl flex items-center justify-center mb-3 group-hover:scale-105 transition-transform shadow-md border border-[#C8942E]/40"><UserCheck size={30} /></div>
                                    <h2 className="text-lg sm:text-xl font-black text-[#1B2A59]">فصل الخدام</h2>
                                    <p className="text-xs font-bold text-[#6E5329] mt-1">سجلات الخدام، الحضور، والبيانات الخاصة</p>
                                </Link>
                            )}

                            <button onClick={() => setCurrentView('kids')} className="coptic-card p-6 rounded-[2rem] flex flex-col items-center text-center group cursor-pointer">
                                <div className="w-16 h-16 bg-[#0284C7] text-white rounded-2xl flex items-center justify-center mb-3 group-hover:scale-105 transition-transform shadow-md"><Users size={30} /></div>
                                <h2 className="text-lg sm:text-xl font-black text-[#1B2A59]">مرايا المخدومين</h2>
                                <p className="text-xs font-bold text-[#6E5329] mt-1">إضافة مخدومين، وتعديل البيانات الشاملة</p>
                            </button>
                        </div>

                        <div className="mt-8 text-center">
                            <Link to="/admin" className="text-xs text-[#6E5329] hover:text-[#1B2A59] font-black underline flex items-center justify-center gap-1.5 mx-auto">
                                <ShieldAlert size={14} className="text-[#C8942E]" /> الانتقال لإعدادات الهيكل والخدام (Super Admin)
                            </Link>
                        </div>

                        <button onClick={handleLogout} className="mt-5 w-full bg-rose-50 text-rose-700 border border-rose-200 py-3.5 rounded-2xl font-black text-sm hover:bg-rose-600 hover:text-white transition-all flex justify-center items-center gap-2 shadow-sm cursor-pointer">
                            <LogOut size={18} /> تسجيل الخروج من الحساب
                        </button>
                    </div>
                )}

                {currentView === 'stats' && <StatsView childrenData={scopedChildren} appSettings={appSettings} activeClassKey={activeClassKey} />}
                {currentView === 'kids' && <KidsManagerView childrenData={scopedChildren} activeClassKey={activeClassKey} allOsras={allOsras} appSettings={appSettings} />}
            </main>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════════════
// 1 الإحصائيات (Advanced Analytics Dashboard)
// ══════════════════════════════════════════════════════════════════════════════════════
function StatsView({ childrenData, appSettings, activeClassKey }) {
    const { triggerAutoSync } = useAutoSync();
    const [isExporting, setIsExporting] = useState(false);

    const total = childrenData.length;
    const boys = childrenData.filter(c => c.gender !== 'بنت').length;
    const girls = childrenData.filter(c => c.gender === 'بنت').length;
    const today = formatLocalDate();

    const nowDate = new Date();
    const currentYear = nowDate.getFullYear();
    
    const validChildIds = useMemo(() => 
        new Set((childrenData || []).filter(c => !c.isDeleted).map(c => String(c.id).trim())),
        [childrenData]
    );

    const attendanceData = useLiveQuery(async () => {
        const yearPrefix = String(currentYear);
        const rawAtt = await db.attendance
            .filter((a) => {
                if (!a || a.isDeleted) return false;
                const weekId = getAttendanceServiceWeekId(a);
                const rawDate = String(a.date || '').trim();
                return (weekId && weekId.startsWith(yearPrefix)) || rawDate.startsWith(yearPrefix);
            })
            .toArray();
        
        const scopedRaw = rawAtt.filter(rec => {
            if (!rec || rec.isDeleted || rec.status === 'absent') return false;
            const recChildId = String(rec.childId || '').trim();
            if (!validChildIds.has(recChildId)) return false;
            if (activeClassKey && rec.syncKey && String(rec.syncKey).trim() !== activeClassKey) {
                return false;
            }
            return true;
        });

        const bestByKey = new Map();
        for (const record of scopedRaw) {
            const cleanDate = String(record.date || '').trim();
            const cleanChildId = String(record.childId || '').trim();
            const sessionToken = String(record.sessionId || record.sessionKey || record.type || 'service').trim().toLowerCase();
            const compositeKey = `${cleanDate}_${cleanChildId}_${sessionToken}`;
            const existing = bestByKey.get(compositeKey);
            if (!existing || parseTimestampMs(record.updatedAt) > parseTimestampMs(existing.updatedAt)) {
                bestByKey.set(compositeKey, record);
            }
        }
        return Array.from(bestByKey.values());
    }, [currentYear, validChildIds, activeClassKey]) || [];

    const monthFridays = getFridaysOfMonth(nowDate.getFullYear(), nowDate.getMonth());

    const getUniqueAttendanceCount = (fridayWeekId, typeStr) => {
        const matched = new Set();
        const targetType = String(typeStr || 'service').trim().toLowerCase();
        for (const rec of attendanceData) {
            if (rec.isDeleted || rec.status === 'absent') continue;
            const recType = String(rec.type || 'service').trim().toLowerCase();
            const recChildId = String(rec.childId || '').trim();
            if (getAttendanceServiceWeekId(rec) === fridayWeekId && recType === targetType && validChildIds.has(recChildId)) {
                matched.add(recChildId);
            }
        }
        return matched.size;
    };

    const attendanceStats = monthFridays.map((friday, index) => {
        const serviceCount = getUniqueAttendanceCount(friday, 'service');
        const liturgyCount = getUniqueAttendanceCount(friday, 'liturgy');
        const tasbehaCount = getUniqueAttendanceCount(friday, 'tasbeha');
        return {
            date: friday,
            label: `الجمعة ${index + 1}`,
            service: serviceCount,
            liturgy: liturgyCount,
            tasbeha: tasbehaCount
        };
    });

    const visitationsByDate = childrenData.reduce((acc, child) => {
        if (child.last_visited) {
            if (!acc[child.last_visited]) acc[child.last_visited] = [];
            acc[child.last_visited].push(child.name.split(' ')[0] + ' ' + (child.name.split(' ')[1] || ''));
        }
        return acc;
    }, {});

    const sortedVisitDates = Object.keys(visitationsByDate).sort((a, b) => new Date(b) - new Date(a));

    // الشيت الإكسيل الموحد (قراءة فقط، بدون أي تعديل على Dexie، مع عمود اسم الفصل الدقيق وRTL)
    const handleExport = async (filterType) => {
        if (isExporting) return;

        const allConfigured = getAllConfiguredOsras(appSettings);
        const validKeySet = new Set(allConfigured.map(o => String(o.syncKey).trim()).filter(Boolean));
        let dataToExport = (childrenData || []).filter(c => {
            if (!c || c.isDeleted || c.deleted || c.mergedInto || c.mergedIntoCode) return false;
            if (!String(c.name || '').trim()) return false;
            const sk = String(c.syncKey || '').trim();
            if (!sk || ['MASTER_ACCESS', 'ADMIN_MODE', 'STAGE_ADMIN'].includes(sk)) return false;
            if (validKeySet.size > 0 && !validKeySet.has(sk)) return false;
            return true;
        });

        let fileName = "كشف_المخدومين_النشطين";
        let sheetName = "كشف المخدومين النشطين";

        if (filterType === 'boys') {
            dataToExport = dataToExport.filter(c => c.gender !== 'بنت');
            fileName = "كشف_المخدومين_اولاد";
            sheetName = "كشف الأولاد";
        } else if (filterType === 'girls') {
            dataToExport = dataToExport.filter(c => c.gender === 'بنت');
            fileName = "كشف_المخدومين_بنات";
            sheetName = "كشف البنات";
        }

        if (dataToExport.length === 0) {
            alert("لا يوجد مخدومين نشطين في هذه الفئة لتصديرهم.");
            return;
        }

        setIsExporting(true);
        try {
            const rawExcelData = await Promise.all(dataToExport.map(async (c) => {
                const calculatedAge = calculateExactAge(c.birthDate);
                const classInfo = resolveChildClassInfo(c.syncKey, appSettings);
                const primaryPhone = c.childPhone || c.motherPhone || c.fatherPhone || c.phone || '';
                const fullAddress = [c.address, c.detailedAddress].filter(Boolean).join(' - ');

                const strId = String(c.id).trim();
                const childRecords = attendanceData.filter(a => {
                    if (!a || String(a.childId).trim() !== strId || a.isDeleted || a.deleted) return false;
                    const st = String(a.status || '').toLowerCase();
                    return st !== 'absent' && st !== 'excused' && st !== 'unmarked' && a.present !== false && a.attended !== false;
                });

                const serviceSessions = new Set(childRecords.filter(a => String(a.type || 'service').toLowerCase() === 'service').map(a => `${a.date}_${a.sessionId || a.sessionKey || a.type}`));
                const liturgySessions = new Set(childRecords.filter(a => String(a.type || '').toLowerCase() === 'liturgy').map(a => `${a.date}_${a.sessionId || a.sessionKey || a.type}`));
                const tasbehaSessions = new Set(childRecords.filter(a => String(a.type || '').toLowerCase() === 'tasbeha').map(a => `${a.date}_${a.sessionId || a.sessionKey || a.type}`));

                let safeProfilePic = "لا توجد صورة";
                if (isValidProfilePic(c.profilePic)) {
                    const formatted = await ensureExcelSafeImage(c.profilePic);
                    safeProfilePic = formatted || "لا توجد صورة";
                }

                return {
                    "الكود": c.id || "",
                    "الاسم بالكامل": c.name || "",
                    "اسم الفصل": classInfo.osraName,
                    "المرحلة/الخدمة": classInfo.serviceName,
                    "رقم التليفون": primaryPhone,
                    "العنوان": fullAddress,
                    "تاريخ الميلاد": c.birthDate || "",
                    "العمر التقريبي": calculatedAge,
                    "النوع": c.gender || "",
                    "كود الفصل": classInfo.syncKey || c.syncKey || "",
                    "تليفون الأم": c.motherPhone || "",
                    "تليفون الأب": c.fatherPhone || "",
                    "تليفون المخدوم": c.childPhone || "",
                    "حضور الخدمة": serviceSessions.size,
                    "حضور القداس": liturgySessions.size,
                    "حضور التسبحة": tasbehaSessions.size,
                    "أب الاعتراف": c.fatherConfessor || "",
                    "الرتبة الشماسية": c.gender === 'ولد' ? (c.isOrdained ? c.ordinationRank || 'شماس' : 'غير مرسوم') : '',
                    "ملاحظات هامة": c.specialNotes || "",
                    "رابط الصورة المرفوعة": safeProfilePic,
                    "بيانات الـ QR": c.id ? `KHD:${c.id}` : ""
                };
            }));

            const dataForExcel = rawExcelData.map(row => sanitizeExcelRow(row));
            const worksheet = XLSX.utils.json_to_sheet(dataForExcel);
            worksheet['!views'] = [{ rightToLeft: true }];
            worksheet['!cols'] = [
                { wch: 15 }, { wch: 30 }, { wch: 24 }, { wch: 28 }, { wch: 16 }, { wch: 36 },
                { wch: 15 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 15 }, { wch: 15 },
                { wch: 15 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 20 }, { wch: 18 },
                { wch: 32 }, { wch: 42 }, { wch: 20 }
            ];

            const workbook = XLSX.utils.book_new();
            workbook.Workbook = { Views: [{ RTL: true }] };
            XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
            XLSX.writeFile(workbook, `${fileName}_${today}.xlsx`);
        } catch (err) {
            console.error("خطأ في تصدير الإكسيل:", err);
            alert("حدث خطأ أثناء استخراج البيانات!");
        } finally {
            setIsExporting(false);
        }
    };

    const currentSyncKey = (localStorage.getItem('currentSyncKey') || '').trim();
    const isMaster = currentSyncKey === 'MASTER_ACCESS' || currentSyncKey === 'ADMIN_MODE' || currentSyncKey === 'STAGE_ADMIN';
    const currentServantObj = JSON.parse(localStorage.getItem('currentServant') || '{}');
    const resolvedClass = activeClassKey ? resolveChildClassInfo(activeClassKey, appSettings) : null;
    const className = (resolvedClass?.isKnown ? resolvedClass.osraName : null) || currentServantObj.stageName || currentServantObj.serviceName || currentServantObj.osraName || appSettings.khedmaName || 'الخدمة المركزية';

    const handleGlobalReset = async () => {
        if (window.confirm(`هل أنت متأكد من تصفير/مسح بيانات فصل ${className} فقط؟ لن تؤثر هذه العملية على بقية الفصول.`)) {
            if (window.confirm("تأكيد أخير: الداتا هتتمسح ومش هترجع، كمل؟")) {
                try {
                    const now = Date.now();
                    const modifier = getCurrentServantModificationName();
                    const updates = childrenData.map(c => db.children.update(c.id, {
                        streak: 0,
                        last_liturgy: null,
                        last_service: null,
                        last_tasbeha: null,
                        last_visited: null,
                        lastModifiedBy: modifier,
                        isDirty: true,
                        updatedAt: now
                    }));
                    await Promise.all(updates);
                    triggerAutoSync();
                    alert(`تم تصفير العدادات بنجاح لفصل ${className}! `);
                } catch (error) {
                    console.error(error);
                    alert("عطل في قاعدة البيانات: " + error.message);
                }
            }
        }
    };

    const handleNuclearDelete = async () => {
        if (window.confirm(`هل أنت متأكد من تصفير/مسح بيانات فصل ${className} فقط؟ لن تؤثر هذه العملية على بقية الفصول.`)) {
            const pass = prompt(`اكتب كلمة (${appSettings.deletePass}) للتأكيد النهائي:`);
            if (pass === appSettings.deletePass) {
                try {
                    const now = Date.now();
                    const modifier = getCurrentServantModificationName();
                    const updates = childrenData.map(c => db.children.update(c.id, {
                        isDeleted: true,
                        deletedAt: now,
                        deletedBy: modifier,
                        isDirty: true,
                        updatedAt: now
                    }));
                    await Promise.all(updates);
                    
                    const childIds = new Set(childrenData.map(c => String(c.id).trim()));
                    const allAtt = await db.attendance.toArray();
                    const scopedAtt = allAtt.filter(a => childIds.has(String(a.childId).trim()));
                    const attUpdates = scopedAtt.map(a => db.attendance.update(a.id, { isDeleted: true, isDirty: true, updatedAt: now }));
                    await Promise.all(attUpdates);
                    
                    triggerAutoSync();
                    alert(`تم تنظيف قاعدة بيانات ${className} بالكامل! الأرض فاضية. `);
                } catch (error) {
                    console.error(error);
                    alert("عطل في قاعدة البيانات: " + error.message);
                }
            } else {
                alert("تم إلغاء العملية، كلمة المرور خاطئة، الداتا في أمان.");
            }
        }
    };

    const calcPercent = (count) => total === 0 ? 0 : Math.round((count / total) * 100);

    return (
        <div className="animate-in slide-in-from-right-8 duration-300 space-y-6">
            <div className="grid grid-cols-2 gap-4">
                <div className="coptic-card p-5 rounded-3xl flex flex-col items-center col-span-2">
                    <Users className="text-[#C8942E] mb-1 w-8 h-8" />
                    <h3 className="text-slate-500 font-black text-xs">إجمالي المخدومين المقيدين</h3>
                    <p className="text-3xl font-black text-slate-800">{total}</p>
                    <div className="flex gap-4 mt-2 text-[11px] font-bold text-slate-600 bg-slate-50 px-4 py-1.5 rounded-full">
                        <span className="inline-flex items-center gap-1"><User size={12} className="text-[#1B2A59]" /> {boys} ولاد</span>
                        <span className="inline-flex items-center gap-1"><User size={12} className="text-pink-500" /> {girls} بنات</span>
                    </div>
                </div>
            </div>

            <div className="bg-white p-5 rounded-3xl shadow-sm border border-blue-100">
                <div className="flex items-center justify-between mb-4 border-b border-slate-50 pb-3">
                    <h3 className="text-sm font-black text-slate-800 flex items-center gap-2">
                        <BarChart3 className="text-blue-500 w-5 h-5" /> مؤشر حضور الشهر الحالي
                    </h3>
                </div>

                <div className="space-y-5">
                    {attendanceStats.map((stat, i) => {
                        const prevStat = i > 0 ? attendanceStats[i - 1] : null;
                        const trendUp = prevStat ? stat.service >= prevStat.service : null;

                        return (
                            <div key={stat.date} className="space-y-2">
                                <div className="flex justify-between text-[10px] font-black text-slate-600">
                                    <span>{stat.label} ({stat.date.slice(5)})</span>
                                </div>

                                <div className="flex items-center gap-2">
                                    <div className="w-10 text-[9px] font-bold text-indigo-500 text-right">الخدمة:</div>
                                    <div className="flex-1 bg-slate-100 rounded-full h-2.5 overflow-hidden flex">
                                        <div className="bg-indigo-500 h-full rounded-full transition-all duration-1000" style={{ width: `${calcPercent(stat.service)}%` }}></div>
                                    </div>
                                    <div className="w-12 text-[10px] font-black text-slate-700 text-left flex items-center justify-end gap-1">
                                        <span>{stat.service}</span>
                                        {trendUp === true ? <TrendingUp size={12} className="text-emerald-500" /> : trendUp === false ? <TrendingDown size={12} className="text-rose-500" /> : <BarChart3 size={12} className="text-slate-400" />}
                                    </div>
                                </div>

                                <div className="flex items-center gap-2">
                                    <div className="w-10 text-[9px] font-bold text-amber-500 text-right">القداس:</div>
                                    <div className="flex-1 bg-slate-100 rounded-full h-2.5 overflow-hidden flex">
                                        <div className="bg-amber-400 h-full rounded-full transition-all duration-1000" style={{ width: `${calcPercent(stat.liturgy)}%` }}></div>
                                    </div>
                                    <div className="w-12 text-[10px] font-black text-slate-700 text-left flex items-center justify-end gap-1">
                                        {stat.liturgy}
                                    </div>
                                </div>

                                <div className="flex items-center gap-2">
                                    <div className="w-10 text-[9px] font-bold text-purple-500 text-right">التسبحة:</div>
                                    <div className="flex-1 bg-slate-100 rounded-full h-2.5 overflow-hidden flex">
                                        <div className="bg-purple-400 h-full rounded-full transition-all duration-1000" style={{ width: `${calcPercent(stat.tasbeha)}%` }}></div>
                                    </div>
                                    <div className="w-12 text-[10px] font-black text-slate-700 text-left flex items-center justify-end gap-1">
                                        {stat.tasbeha}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                    {attendanceStats.length === 0 && <p className="text-xs text-center text-slate-400 font-bold py-4">لا توجد جُمع في هذا الشهر بعد.</p>}
                </div>
            </div>

            <div className="bg-white p-5 rounded-3xl shadow-sm border border-emerald-100">
                <h3 className="text-sm font-black text-slate-800 mb-4 border-b border-slate-50 pb-3 flex items-center gap-2">
                    <MapPin className="text-emerald-500 w-5 h-5" /> سجل الافتقاد السريع
                </h3>

                <div className="space-y-4 max-h-60 overflow-y-auto pr-1">
                    {sortedVisitDates.length === 0 ? (
                        <p className="text-[10px] font-bold text-slate-400 text-center py-2">لم يتم تسجيل أي افتقاد مؤخراً.</p>
                    ) : (
                        sortedVisitDates.map(date => (
                            <div key={date} className="relative pl-4 border-r-2 border-emerald-200">
                                <div className="absolute w-3 h-3 bg-emerald-500 rounded-full -right-1.75 top-1 border-2 border-white shadow-sm"></div>
                                <h3 className="text-[11px] font-black text-emerald-800 mb-1 flex items-center gap-1.5">
                                    <Calendar size={12} className="text-emerald-600" /> {date} <span className="bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-md text-[9px]">({visitationsByDate[date].length} مخدومين)</span>
                                </h3>
                                <p className="text-[10px] font-bold text-slate-500 leading-6">
                                    {visitationsByDate[date].join('، ')}
                                </p>
                            </div>
                        ))
                    )}
                </div>
            </div>

            <div className="bg-linear-to-br from-green-50 to-emerald-50 p-6 rounded-3xl shadow-sm border border-green-200">
                <h3 className="text-sm font-black text-green-800 mb-2 flex items-center gap-2"><FileSpreadsheet className="text-green-600 w-5 h-5" /> تصدير الداتا (Excel)</h3>
                <p className="text-[10px] font-bold text-green-700/80 mb-5">اختر الفئة اللي عايز تطبعها أو تبعتها لخدامها (الفصل والخدمة مرتبطان مباشرة بكود فصل كل طفل).</p>

                <div className="flex flex-col gap-3">
                    <button onClick={() => handleExport('all')} disabled={isExporting} className="w-full bg-green-600 text-white py-3.5 rounded-xl font-black text-sm hover:bg-green-700 active:scale-95 transition-all shadow-md flex items-center justify-center gap-2 disabled:opacity-60">
                        {isExporting ? <Loader2 className="animate-spin" size={18} /> : <Download size={18} />}
                        {isExporting ? 'جاري تجهيز الكشف وضغط الصور...' : 'تحميل الكشف الشامل (الكل)'}
                    </button>

                    <div className="flex gap-3">
                        <button onClick={() => handleExport('boys')} disabled={isExporting} className="flex-1 bg-blue-600 text-white py-3 rounded-xl font-black text-xs hover:bg-blue-700 active:scale-95 transition-all shadow-md flex items-center justify-center gap-1.5 disabled:opacity-60">
                            <Users size={15} /> كشف الولاد
                        </button>
                        <button onClick={() => handleExport('girls')} disabled={isExporting} className="flex-1 bg-pink-600 text-white py-3 rounded-xl font-black text-xs hover:bg-pink-700 active:scale-95 transition-all shadow-md flex items-center justify-center gap-1.5 disabled:opacity-60">
                            <Users size={15} /> كشف البنات
                        </button>
                    </div>
                </div>
            </div>

            {isMaster && (
                <div className="bg-red-50 p-6 rounded-3xl border border-red-100 mt-10">
                    <h3 className="text-sm font-black text-red-800 mb-1 flex items-center gap-2">
                        <AlertTriangle className="text-red-500" size={16} /> منطقة تنظيف البيانات للفصل
                    </h3>
                    <p className="text-[10px] font-bold text-red-600/80 mb-4">احذر: استخدام هذه الأزرار سيؤدي لمسح البيانات من جهازك.</p>

                    <div className="flex flex-col gap-2">
                        <button onClick={handleGlobalReset} className="w-full bg-amber-500 text-white py-3 rounded-xl font-black text-xs hover:bg-amber-600 transition-all flex items-center justify-center gap-2 shadow-sm">
                            <RefreshCw size={16} /> تصفير العدادات للفصل (لبداية شهر جديد)
                        </button>

                        <button onClick={handleNuclearDelete} className="w-full bg-red-600 text-white py-3 rounded-xl font-black text-xs hover:bg-red-700 transition-all flex items-center justify-center gap-2 shadow-sm">
                            <Trash2 size={16} /> مسح المخدومين والغياب للفصل
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

function KidsManagerView({ childrenData, activeClassKey, allOsras = [], appSettings = {} }) {
    const { triggerAutoSync } = useAutoSync();
    const [search, setSearch] = useState("");
    const [genderFilter, setGenderFilter] = useState("all");
    const [editingChild, setEditingChild] = useState(null);
    const [isAdding, setIsAdding] = useState(false);
    const [isCompressingImage, setIsCompressingImage] = useState(false);

    const emptyChild = {
        name: "", motherPhone: "", fatherPhone: "", childPhone: "", whatsappTarget: "mother",
        gender: "ولد", address: "", detailedAddress: "", gpsLink: "", birthDate: "", fatherJob: "", specialNotes: "", profilePic: "", fatherConfessor: "", isOrdained: false, ordinationRank: "", syncKey: activeClassKey || ""
    };
    const [formChild, setFormChild] = useState(emptyChild);

    const filtered = (childrenData || []).filter(c => {
        const searchHaystack = `${c.name || ''} ${c.fatherPhone || ''} ${c.motherPhone || ''} ${c.childPhone || ''} ${c.phone || ''} ${c.id || ''}`;
        const matchesSearch = matchesArabicSearchQuery(searchHaystack, search);
        const matchesGender = genderFilter === "all" ? true : c.gender === (genderFilter === "boys" ? "ولد" : "بنت");
        return matchesSearch && matchesGender;
    });

    const duplicateNameMatches = useMemo(() => {
        if (editingChild) return [];
        const normInput = normalizeArabicName(formChild.name);
        if (!normInput || normInput.length < 4) return [];
        return (childrenData || []).filter(c => {
            if (!c || c.isDeleted) return false;
            const normExisting = normalizeArabicName(c.name);
            return normExisting && normExisting === normInput;
        });
    }, [editingChild, formChild.name, childrenData]);

    const getDisplayPhone = (c) => {
        if (c.whatsappTarget === 'child' && c.childPhone) return ` ${c.childPhone}`;
        if (c.whatsappTarget === 'father' && c.fatherPhone) return ` ${c.fatherPhone}`;
        if (c.whatsappTarget === 'mother' && c.motherPhone) return ` ${c.motherPhone}`;
        
        if (c.childPhone) return ` ${c.childPhone}`;
        if (c.fatherPhone) return ` ${c.fatherPhone}`;
        if (c.motherPhone) return ` ${c.motherPhone}`;
        if (c.phone) return ` ${c.phone}`;
        return 'لا يوجد تليفون';
    };

    const handleImageUpload = async (fileOrEvent) => {
        const file = fileOrEvent?.target?.files?.[0] || fileOrEvent;
        if (!file) return;
        if (!isLikelyImageFile(file)) {
            alert("يرجى اختيار ملف صورة صالح (JPG / PNG / WebP / HEIC).");
            return;
        }
        setIsCompressingImage(true);
        beginActiveUpload();
        try {
            const imageResult = await uploadImageToCloudinary(file, 'image');
            if (imageResult) {
                setFormChild(prev => ({ ...prev, profilePic: imageResult, photoExplicitlyRemoved: false }));
                if (editingChild && editingChild.id) {
                    const modifier = getCurrentServantModificationName();
                    const saved = await saveAndSyncChildEdit(
                        editingChild.id,
                        {
                            profilePic: imageResult,
                            photoExplicitlyRemoved: false,
                            lastModifiedBy: modifier,
                            updatedAt: Date.now(),
                            isDirty: true
                        },
                        modifier
                    );
                    if (!saved) {
                        alert("تم رفع الصورة ولكن تعذر حفظها مباشرة في سجل المخدوم، اضغط حفظ المخدوم لتأكيد الحفظ.");
                    } else {
                        setEditingChild(prev => prev ? { ...prev, profilePic: imageResult, photoExplicitlyRemoved: false } : prev);
                        triggerAutoSync();
                    }
                }
            }
        } catch (err) {
            console.error("Image upload error:", err);
            alert(err?.message || "تعذر رفع الصورة حالياً، يرجى التأكد من الاتصال والمحاولة مرة أخرى.");
        } finally {
            endActiveUpload();
            setIsCompressingImage(false);
        }
    };

    const handleSave = async (e) => {
        e.preventDefault();
        if (isCompressingImage) {
            alert('انتظر انتهاء رفع الصورة أولاً...');
            return;
        }
        if (!formChild.name) return alert("اكتب اسم المخدوم الأول!");

        if (!editingChild && duplicateNameMatches.length > 0) {
            const proceed = window.confirm(
                `تنبيه: يوجد مخدوم مسجّل بنفس الاسم ("${formChild.name.trim()}") بالفعل (${duplicateNameMatches.length} سجل).\nهل أنت متأكد أنك تريد إضافته كمخدوم جديد؟`
            );
            if (!proceed) return;
        }

        let bMonth = null;
        if (formChild.birthDate) {
            const arabicMonths = { "يناير": 1, "فبراير": 2, "مارس": 3, "ابريل": 4, "إبريل": 4, "مايو": 5, "يونيو": 6, "يوليو": 7, "اغسطس": 8, "أغسطس": 8, "سبتمبر": 9, "اكتوبر": 10, "أكتوبر": 10, "نوفمبر": 11, "ديسمبر": 12 };
            let foundMonth = false;
            for (const [arMonth, num] of Object.entries(arabicMonths)) {
                if (formChild.birthDate.includes(arMonth)) {
                    bMonth = num;
                    foundMonth = true;
                    break;
                }
            }
            if (!foundMonth) {
                const dateObj = new Date(formChild.birthDate);
                if (!isNaN(dateObj.getTime())) bMonth = dateObj.getMonth() + 1;
            }
        }

        const now = Date.now();
        const modifier = getCurrentServantModificationName();
        const currentSyncKey = (localStorage.getItem('currentSyncKey') || '').trim();
        const rawTargetKey = formChild.syncKey || editingChild?.syncKey || activeClassKey || (
            (currentSyncKey && currentSyncKey !== 'MASTER_ACCESS' && currentSyncKey !== 'ADMIN_MODE' && currentSyncKey !== 'STAGE_ADMIN')
                ? currentSyncKey
                : ''
        );
        const targetSyncKey = normalizeToValidSyncKey(rawTargetKey, appSettings, rawTargetKey);

        if (!targetSyncKey) {
            return alert("يرجى اختيار الفصل / الأسرة التابع لها المخدوم أولاً!");
        }

        const explicitPhotoRemoved = isValidProfilePic(formChild.profilePic)
            ? false
            : Boolean(formChild.photoExplicitlyRemoved);

        const childDataToSave = {
            ...formChild,
            birthMonth: bMonth,
            syncKey: targetSyncKey,
            photoExplicitlyRemoved: explicitPhotoRemoved,
            deleted: false,
            isDeleted: false,
            mergedIntoCode: null,
            lastModifiedBy: modifier,
            updatedAt: now,
            isDirty: true
        };

        if (editingChild) {
            delete childDataToSave.id;
            const saved = await saveAndSyncChildEdit(editingChild.id, childDataToSave, modifier);
            if (!saved) {
                alert('تعذر حفظ التعديلات على سجل المخدوم، يرجى المحاولة مرة أخرى.');
                return;
            }
            setEditingChild(null);
            setFormChild(emptyChild);
            triggerAutoSync();
            alert(
                typeof navigator !== 'undefined' && navigator.onLine
                    ? 'تم حفظ المخدوم ومزامنته مع السحابة بنجاح'
                    : 'تم الحفظ محلياً — سيتم الرفع تلقائياً عند توفر الاتصال'
            );
            return;
        }

        const existingIdsSet = new Set((childrenData || []).map(c => String(c.id)));
        try {
            const dbKeys = await db.children.toCollection().primaryKeys();
            for (const key of dbKeys) {
                existingIdsSet.add(String(key));
            }
        } catch {
            // Fall back to in-memory childrenData IDs
        }

        const newId = generateChildId(formChild.gender, new Date().getFullYear(), existingIdsSet);
        const newChildRecord = {
            ...childDataToSave,
            id: newId,
            streak: 0,
            gotClothes: false,
            photoExplicitlyRemoved: explicitPhotoRemoved,
            deleted: false,
            isDeleted: false,
            mergedIntoCode: null,
            lastModifiedBy: modifier,
            updatedAt: now,
            isDirty: true
        };
        await db.children.put(newChildRecord);

        let pushedToCloud = false;
        if (typeof navigator !== 'undefined' && navigator.onLine) {
            try {
                const pushRes = await pushSingleDirtyChildToCloud(newChildRecord, targetSyncKey);
                pushedToCloud = Boolean(pushRes?.pushed);
            } catch (pushErr) {
                console.warn('[Dashboard] Immediate cloud push for new child deferred:', pushErr?.message);
                pushedToCloud = false;
            }
        }

        setIsAdding(false);
        setFormChild(emptyChild);
        triggerAutoSync();
        alert(
            pushedToCloud
                ? 'تم حفظ المخدوم ومزامنته مع السحابة بنجاح'
                : 'تم الحفظ محلياً — سيتم الرفع تلقائياً عند توفر الاتصال'
        );
    };

    const handleDelete = async (id) => {
        if (!window.confirm("متأكد إنك عايز تمسح المخدوم ده؟")) return;

        try {
            const modifier = getCurrentServantModificationName();
            await softDeleteChildWithSync(id, modifier);
            triggerAutoSync();
        } catch (error) {
            console.error(" [handleDelete] Error during deletion:", error);
            triggerAutoSync();
        }
    };

    if (isAdding || editingChild) {
        return (
            <div className="bg-white p-6 rounded-[2.5rem] shadow-sm border border-slate-100 animate-in slide-in-from-bottom-4 mb-6">
                <h3 className="font-black text-xl mb-6 flex items-center gap-2 text-indigo-700">
                    {editingChild ? <><Edit3 size={24} /> تعديل بيانات المخدوم</> : <><UserPlus size={24} /> استمارة مخدوم جديد</>}
                </h3>

                <form onSubmit={handleSave} className="space-y-6">
                    <ChildPhotoPicker
                        photoUrl={formChild.profilePic ? getAvatarUrl(formChild.profilePic) : ''}
                        altText={formChild.name || 'صورة المخدوم'}
                        isUploading={isCompressingImage}
                        onFileSelected={handleImageUpload}
                        onClear={() => setFormChild(prev => ({ ...prev, profilePic: '', photoExplicitlyRemoved: true }))}
                        variant="full"
                    />

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-1 md:col-span-2">
                            <label className="text-xs font-bold text-slate-500 ml-1">الاسم رباعي *</label>
                            <input type="text" value={formChild.name || ''} onChange={e => setFormChild(prev => ({ ...prev, name: e.target.value }))} className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl font-bold focus:ring-2 focus:ring-indigo-400" required />
                            {!editingChild && duplicateNameMatches.length > 0 && (
                                <div className="mt-2 p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold flex items-start gap-2">
                                    <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                                    <span>تنبيه: يوجد مخدوم مسجل بنفس الاسم بالفعل في السجلات ({duplicateNameMatches.length}). راجع القائمة قبل الحفظ لتجنب التكرار.</span>
                                </div>
                            )}
                        </div>

                        {allOsras.length > 0 && (
                            <div className="space-y-1 md:col-span-2">
                                <label className="text-xs font-bold text-indigo-600 ml-1">الفصل / الأسرة التابع لها *</label>
                                <select
                                    value={formChild.syncKey || editingChild?.syncKey || activeClassKey || ''}
                                    onChange={e => setFormChild(prev => ({ ...prev, syncKey: e.target.value }))}
                                    className="w-full p-4 bg-indigo-50 border border-indigo-200 rounded-xl font-black text-indigo-900 focus:ring-2 focus:ring-indigo-500"
                                    required
                                >
                                    <option value="">-- اختر الفصل / الأسرة --</option>
                                    {allOsras.map(osra => (
                                        <option key={osra.syncKey} value={osra.syncKey}>
                                            {osra.stage ? `${osra.stage} - ` : ''}{osra.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}

                        <div className="space-y-1">
                            <label className="text-xs font-bold text-slate-500 ml-1">النوع</label>
                            <div className="flex gap-2 h-13.5">
                                {["ولد", "بنت"].map(g => (
                                    <button type="button" key={g} onClick={() => setFormChild(prev => ({ ...prev, gender: g }))} className={`flex-1 rounded-xl font-black transition-all ${formChild.gender === g ? 'bg-indigo-600 text-white shadow-md' : 'bg-slate-100 text-slate-500'}`}>{g}</button>
                                ))}
                            </div>
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-bold text-slate-500 ml-1 flex items-center gap-1"><Calendar size={12} /> تاريخ الميلاد</label>
                            <input type="text" placeholder="مثال: 15 اغسطس 2016" value={formChild.birthDate || ''} onChange={e => setFormChild(prev => ({ ...prev, birthDate: e.target.value }))} className="w-full h-13.5 px-4 bg-slate-50 border border-slate-200 rounded-xl font-bold" />
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-bold text-slate-500 ml-1 flex items-center gap-1"><Phone size={12} /> تليفون الأم</label>
                            <input type="tel" value={formChild.motherPhone || ''} onChange={e => setFormChild(prev => ({ ...prev, motherPhone: e.target.value }))} className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl font-bold text-left" dir="ltr" />
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-bold text-slate-500 ml-1 flex items-center gap-1"><Phone size={12} /> تليفون الأب</label>
                            <input type="tel" value={formChild.fatherPhone || ''} onChange={e => setFormChild(prev => ({ ...prev, fatherPhone: e.target.value }))} className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl font-bold text-left" dir="ltr" />
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-bold text-slate-500 ml-1 flex items-center gap-1"><Phone size={12} /> تليفون المخدوم (شخصي)</label>
                            <input type="tel" value={formChild.childPhone || ''} onChange={e => setFormChild(prev => ({ ...prev, childPhone: e.target.value }))} className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl font-bold text-left" dir="ltr" />
                        </div>

                        <div className="space-y-1 md:col-span-2 bg-green-50 p-3 rounded-xl border border-green-100">
                            <label className="text-xs font-black text-green-800 ml-1 mb-2 block">رقم الواتساب الأساسي للافتقاد؟</label>
                            <div className="flex gap-4">
                                <label className="flex items-center gap-2 text-sm font-bold text-green-700 cursor-pointer">
                                    <input type="radio" name="whatsappTarget" checked={formChild.whatsappTarget === 'mother'} onChange={() => setFormChild(prev => ({ ...prev, whatsappTarget: 'mother' }))} className="accent-green-600 w-4 h-4" /> رقم الأم
                                </label>
                                <label className="flex items-center gap-2 text-sm font-bold text-green-700 cursor-pointer">
                                    <input type="radio" name="whatsappTarget" checked={formChild.whatsappTarget === 'father'} onChange={() => setFormChild(prev => ({ ...prev, whatsappTarget: 'father' }))} className="accent-green-600 w-4 h-4" /> رقم الأب
                                </label>
                                <label className="flex items-center gap-2 text-sm font-bold text-green-700 cursor-pointer">
                                    <input type="radio" name="whatsappTarget" checked={formChild.whatsappTarget === 'child'} onChange={() => setFormChild(prev => ({ ...prev, whatsappTarget: 'child' }))} className="accent-green-600 w-4 h-4" /> رقم المخدوم
                                </label>
                            </div>
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-bold text-indigo-600 ml-1 flex items-center gap-1"><MapPin size={12} /> المنطقة (مثال: العصافرة)</label>
                            <input type="text" value={formChild.address || ''} onChange={e => setFormChild(prev => ({ ...prev, address: e.target.value }))} className="w-full p-4 bg-indigo-50 border border-indigo-100 rounded-xl font-bold focus:ring-2 focus:ring-indigo-400" />
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-bold text-blue-600 ml-1 flex items-center gap-1"><MapIcon size={12} /> لوكيشن البيت (GPS Link)</label>
                            <input type="url" value={formChild.gpsLink || ''} onChange={e => setFormChild(prev => ({ ...prev, gpsLink: e.target.value }))} className="w-full p-4 bg-blue-50 border border-blue-100 rounded-xl font-bold text-left" dir="ltr" />
                        </div>

                        <div className="space-y-1 md:col-span-2">
                            <label className="text-xs font-bold text-indigo-600 ml-1 flex items-center gap-1"><MapPin size={12} /> العنوان التفصيلي (وصف البيت)</label>
                            <textarea value={formChild.detailedAddress || ''} onChange={e => setFormChild(prev => ({ ...prev, detailedAddress: e.target.value }))} className="w-full p-4 bg-indigo-50 border border-indigo-100 rounded-xl font-bold min-h-20" placeholder="مثال: شارع صيدلية ملكه عمارة 38 الدور الرابع..."></textarea>
                        </div>

                        <div className="space-y-1 md:col-span-2">
                            <label className="text-xs font-bold text-slate-500 ml-1 flex items-center gap-1"><Briefcase size={12} /> وظيفة الأب</label>
                            <input type="text" value={formChild.fatherJob || ''} onChange={e => setFormChild(prev => ({ ...prev, fatherJob: e.target.value }))} className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl font-bold" />
                        </div>

                        <div className="space-y-1 md:col-span-2">
                            <label className="text-xs font-bold text-slate-500 ml-1 flex items-center gap-1"><UserPlus size={12} /> أب الاعتراف</label>
                            <input type="text" value={formChild.fatherConfessor || ''} onChange={e => setFormChild(prev => ({ ...prev, fatherConfessor: e.target.value }))} className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl font-bold focus:ring-2 focus:ring-indigo-400" placeholder="مثال: أبونا..." />
                        </div>

                        {formChild.gender === 'ولد' && (
                            <div className="space-y-3 md:col-span-2 bg-indigo-50 p-4 rounded-2xl border border-indigo-100 mt-2">
                                <label className="flex items-center gap-2 text-sm font-black text-indigo-800 cursor-pointer">
                                    <input type="checkbox" checked={formChild.isOrdained || false} onChange={e => setFormChild(prev => ({ ...prev, isOrdained: e.target.checked }))} className="accent-indigo-600 w-5 h-5 rounded-md" />
                                    مرسوم شماس؟
                                </label>
                                
                                {formChild.isOrdained && (
                                    <div className="pt-2 border-t border-indigo-200/50">
                                        <label className="text-xs font-bold text-indigo-600 ml-1 mb-2 block">الرتبة الشماسية</label>
                                        <div className="flex flex-wrap gap-2">
                                            {['إبصالتس (مرتل)', 'أغناسطس (قارئ)', 'إيبودياكون (مساعد شماس)'].map(rank => (
                                                <button type="button" key={rank} onClick={() => setFormChild(prev => ({ ...prev, ordinationRank: rank }))} className={`px-4 py-2 rounded-xl text-xs font-black transition-all ${formChild.ordinationRank === rank ? 'bg-indigo-600 text-white shadow-md' : 'bg-white text-indigo-700 border border-indigo-200 hover:bg-indigo-100'}`}>
                                                    {rank}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="space-y-1 md:col-span-2">
                            <label className="text-xs font-bold text-amber-600 ml-1 flex items-center gap-1"><StickyNote size={12} /> ملاحظات هامة</label>
                            <textarea value={formChild.specialNotes || ''} onChange={e => setFormChild(prev => ({ ...prev, specialNotes: e.target.value }))} className="w-full p-4 bg-amber-50 border border-amber-100 rounded-xl font-bold min-h-25"></textarea>
                        </div>
                    </div>

                    <div className="flex gap-2 pt-4 border-t border-slate-100">
                        <button type="button" onClick={() => { setIsAdding(false); setEditingChild(null); setFormChild(emptyChild); }} className="flex-1 py-4 rounded-xl font-black bg-slate-100 text-slate-600 hover:bg-slate-200 transition-colors">إلغاء</button>
                        <button
                            type="submit"
                            disabled={isCompressingImage}
                            className="flex-2 py-4 rounded-xl font-black bg-indigo-600 text-white shadow-md hover:bg-indigo-700 transition-colors flex justify-center items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                            {isCompressingImage ? (
                                <>
                                    <Loader2 size={20} className="animate-spin" /> جاري رفع الصورة...
                                </>
                            ) : (
                                <>
                                    <Save size={20} /> حفظ المخدوم
                                </>
                            )}
                        </button>
                    </div>
                </form>
            </div>
        );
    }

    return (
        <div className="animate-in slide-in-from-right-8 duration-300">
            <div className="bg-white p-4 rounded-3xl shadow-sm border border-slate-100 mb-6">
                <ExcelImporter />
            </div>

            <div className="space-y-4 mb-6">
                <div className="flex gap-2">
                    <div className="relative flex-1">
                        <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input type="text" placeholder="ابحث لتعديل البيانات..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-full pr-10 pl-4 py-3 rounded-2xl bg-white border border-slate-200 font-bold focus:ring-2 focus:ring-indigo-500 shadow-sm" />
                    </div>
                    <button onClick={() => { setFormChild({ ...emptyChild, syncKey: activeClassKey || '' }); setIsAdding(true); }} aria-label="إضافة مخدوم جديد" className="bg-indigo-600 text-white w-12 h-12 rounded-2xl flex items-center justify-center shadow-md shrink-0 hover:bg-indigo-700 transition-colors">
                        <UserPlus size={20} />
                    </button>
                </div>

                <div className="flex gap-2 justify-center">
                    {[{ id: "all", label: "الكل " }, { id: "boys", label: "ولاد " }, { id: "girls", label: "بنات " }].map(f => (
                        <button key={f.id} onClick={() => setGenderFilter(f.id)} className={`flex-1 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${genderFilter === f.id ? "bg-indigo-600 text-white shadow-md" : "bg-white text-slate-500 border border-slate-100"}`}>{f.label}</button>
                    ))}
                </div>
            </div>

            <div className="space-y-3">
                {filtered.length === 0 ? (
                    <div className="text-center py-10 text-slate-400 font-bold bg-white rounded-3xl border border-dashed border-slate-200">لا يوجد مخدومين بهذا الاسم.</div>
                ) : (
                    filtered.map(child => {
                        const cInfo = resolveChildClassInfo(child.syncKey, appSettings);
                        return (
                            <div key={child.id} className="bg-white p-4 rounded-2xl shadow-sm border border-slate-100 flex flex-col gap-3">
                                <div className="flex justify-between items-start">
                                    <div className="flex items-center gap-3">
                                        <div className="relative w-12 h-12 bg-slate-100 rounded-full flex items-center justify-center overflow-hidden shadow-inner">
                                            {child.profilePic ? <img src={getAvatarUrl(child.profilePic)} width="48" height="48" loading="lazy" onError={handleImageError} className="w-full h-full object-cover" alt={child.name} /> : <User size={22} className={child.gender === 'بنت' ? 'text-pink-500' : 'text-[#1B2A59]'} />}
                                        </div>
                                        <div>
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <h3 className="font-black text-sm text-slate-800">{child.name}</h3>
                                                <span className="bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-md text-[10px] font-black">
                                                    {cInfo.osraName}
                                                </span>
                                            </div>
                                            <p className="text-[10px] font-bold text-slate-500 mt-0.5 flex gap-2 flex-wrap">
                                                <span className="flex items-center gap-0.5"><MapPin size={10} /> {child.address || 'بدون منطقة'}</span>
                                                <span className="flex items-center gap-0.5"><Phone size={10} /> {getDisplayPhone(child)}</span>
                                            </p>
                                        </div>
                                    </div>
                                </div>
                                <div className="flex gap-2 border-t border-slate-50 pt-3 mt-1">
                                    <button onClick={() => { setEditingChild(child); setFormChild(child); }} className="flex-1 bg-slate-50 text-indigo-600 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1 hover:bg-indigo-50"><Edit3 size={14} /> تعديل شامل</button>
                                    <button onClick={() => handleDelete(child.id)} className="flex-1 bg-slate-50 text-red-600 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1 hover:bg-red-50"><Trash2 size={14} /> مسح</button>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );
}
