import React, { useState, useEffect, useRef } from 'react';
import { ArrowRight, ClipboardList, Search, Save, CheckCircle2, Calendar } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { doc, getDoc, collection, getDocs, onSnapshot, query, where, setDoc } from 'firebase/firestore';
import { firestore } from '../db/firebase';
import { buildCanonicalServantIndex } from '../utils/servantUtils';
import { handleImageError } from '../utils/imageUtils';
import { formatLocalDate, parseLocalDateNoon } from '../utils/serviceWeekUtils';

export default function ServantsFollowUp() {
    const navigate = useNavigate();
    const [search, setSearch] = useState("");
    const [isSaving, setIsSaving] = useState(false);
    const dirtyIdsRef = useRef(new Set());
    const [dirtyCount, setDirtyCount] = useState(0);

    const getOsraName = (key) => {
        if (!key || key === 'الكل') return key || "غير محدد";
        try {
            const settings = JSON.parse(localStorage.getItem('appSettings')) || {};
            const services = settings.services || [];
            let foundName = key;
            services.forEach(service => {
                const foundOsra = (service.osras || []).find(o => String(o.syncKey).trim() === String(key).trim());
                if (foundOsra) foundName = foundOsra.name;
            });
            return foundName;
        } catch(e) {
            return key;
        }
    };

    const getArabicDateText = (dateString) => {
        try {
            const d = parseLocalDateNoon(dateString);
            if (!d) return dateString;
            const days = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
            const dayName = days[d.getDay()];
            const dd = String(d.getDate()).padStart(2, '0');
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const yyyy = d.getFullYear();
            return `${dayName}، ${dd}/${mm}/${yyyy}`;
        } catch(e) {
            return dateString;
        }
    };

    const getSelectedDate = (date = new Date()) => {
        if (typeof date === 'string') {
            const parsed = parseLocalDateNoon(date);
            return parsed ? formatLocalDate(parsed) : formatLocalDate(new Date());
        }
        return formatLocalDate(date);
    };

    const getAttendanceSelectClass = (attendance) => {
        if (attendance === 'حضور') return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30';
        if (attendance === 'غياب') return 'bg-red-500/10 text-red-400 border-red-500/30';
        if (attendance === 'اعتذار') return 'bg-amber-500/10 text-amber-400 border-amber-500/30';
        return 'bg-slate-800 text-slate-300 border-slate-600';
    };

    const [weekDate, setWeekDate] = useState(() => getSelectedDate());

    const handleDateChange = (val) => {
        if (!val) return;
        setWeekDate(getSelectedDate(val));
    };

    const [servantsData, setServantsData] = useState([]);
    const [refreshKey, setRefreshKey] = useState(0);

    useEffect(() => {
        const handleServantUpdate = () => setRefreshKey(k => k + 1);
        window.addEventListener('servant-updated', handleServantUpdate);
        window.addEventListener('storage', handleServantUpdate);
        return () => {
            window.removeEventListener('servant-updated', handleServantUpdate);
            window.removeEventListener('storage', handleServantUpdate);
        };
    }, []);
    
    // 1. Fetch Servants & Listen to Attendance in Real-Time
    useEffect(() => {
        let unsubscribe = () => {};

        const fetchAndListen = async () => {
            let baseServants = [];
            try {
                const configSnap = await getDoc(doc(firestore, 'System', 'mainConfig'));
                if (configSnap.exists()) {
                    baseServants = configSnap.data().servants || [];
                }
                const servantsSnap = await getDocs(collection(firestore, "servants"));
                servantsSnap.forEach(docSnap => {
                    if (docSnap.id !== '_placeholder' && !baseServants.find(s => s.phone === docSnap.data().phone)) {
                        baseServants.push({ ...docSnap.data(), uid: docSnap.id });
                    }
                });
            } catch (err) {
                console.error("Error fetching base servants:", err);
            }

            // Exclude deleted servants
            try {
                const appSettingsStr = localStorage.getItem('appSettings');
                if (appSettingsStr) {
                    const appSettings = JSON.parse(appSettingsStr);
                    const activeServants = appSettings.servants || [];
                    
                    if (activeServants.length > 0) {
                        baseServants = baseServants.filter(s => 
                            activeServants.some(active => active.id === s.id || active.phone === s.phone || active.name === s.name)
                        );
                    }
                }
            } catch (err) {
                console.error("Error filtering active servants:", err);
            }

            // Build canonical servant index to resolve any UID / Phone / Name variation
            const { canonicalList, resolveServant } = buildCanonicalServantIndex(baseServants);

            // Prepare a map with default values
            const servantsMap = {};
            canonicalList.forEach(s => {
                const sId = s.canonicalId;
                servantsMap[sId] = {
                    id: sId,
                    uid: sId,
                    canonicalId: sId,
                    phone: s.phone,
                    name: s.name,
                    osraName: s.osraName || s.assignedOsra || s.syncKey || "غير محدد",
                    weekDate,
                    month: weekDate.substring(0, 7),
                    attendance: "",
                    liturgy: false, tasbeha: false, preparation: false, meeting: false, visitation: false,
                    confessionDate: s.confessionFather || "", activitiesService: false, activitiesDiocese: "", tasks: "", leaderNotes: "",
                    profileImage: s.photoURL || s.profilePic || s.profileImage || ""
                };
            });

            // Reset dirty tracking when switching weekDate
            dirtyIdsRef.current.clear();
            setDirtyCount(0);

            // Listen to attendance data for the selected week
            const q = query(collection(firestore, "ServantAttendance"), where("weekDate", "==", weekDate));
            
            unsubscribe = onSnapshot(q, (snapshot) => {
                const currentData = { ...servantsMap }; // Reset to base map
                snapshot.forEach(docSnap => {
                    const data = docSnap.data();
                    const matchedServant = resolveServant(data);
                    if (matchedServant && currentData[matchedServant.canonicalId]) {
                        currentData[matchedServant.canonicalId] = { 
                            ...currentData[matchedServant.canonicalId], 
                            ...data,
                            attendance: data.attendance || "",
                            tasbeha: Boolean(data.tasbeha),
                            id: matchedServant.canonicalId,
                            uid: matchedServant.canonicalId
                        };
                    }
                });
                setServantsData(prev => {
                    if (dirtyIdsRef.current.size === 0) {
                        return Object.values(currentData);
                    }
                    const prevById = new Map(prev.map(s => [s.id, s]));
                    return Object.values(currentData).map(row =>
                        dirtyIdsRef.current.has(row.id) && prevById.has(row.id)
                            ? prevById.get(row.id)
                            : row
                    );
                });
            });
        };

        fetchAndListen();
        return () => unsubscribe();
    }, [weekDate, refreshKey]);

    const handleUpdate = (id, field, value) => {
        // Local state update only — zero per-keystroke Firestore writes
        setServantsData(prev => {
            const updatedServants = prev.map(s => {
                if (s.id === id) {
                    const updated = { ...s, [field]: value };
                    if (field === 'attendance' && value !== 'حضور') {
                        updated.liturgy = false;
                        updated.tasbeha = false;
                        updated.preparation = false;
                        updated.meeting = false;
                        updated.visitation = false;
                    }
                    return updated;
                }
                return s;
            });
            try {
                localStorage.setItem(`servantFollowUpDraft_${weekDate}`, JSON.stringify(updatedServants));
            } catch {
                // ignore storage quota warnings
            }
            return updatedServants;
        });
        dirtyIdsRef.current.add(id);
        setDirtyCount(dirtyIdsRef.current.size);
    };

    const handleSave = async () => {
        const dirtyIds = Array.from(dirtyIdsRef.current);
        if (dirtyIds.length === 0) {
            alert("لم تقم بتسجيل أي تغييرات بعد");
            return;
        }

        const rowsToSave = servantsData.filter(
            s => dirtyIds.includes(s.id) && s.id && s.id !== '_placeholder'
        );

        if (rowsToSave.length === 0) {
            alert("لم تقم بتسجيل أي تغييرات بعد");
            return;
        }

        if (!navigator.onLine) {
            try {
                localStorage.setItem(`servantFollowUpDraft_${weekDate}`, JSON.stringify(servantsData));
            } catch {
                // ignore
            }
            alert("أنت غير متصل بالإنترنت حالياً. تم حفظ المسودة محلياً، أعد الضغط على «حفظ التقييم» فور عودة الاتصال.");
            return;
        }

        setIsSaving(true);
        try {
            const nowIso = new Date().toISOString();
            await Promise.all(rowsToSave.map(target => {
                const docId = `${weekDate}_${target.uid}`;
                return setDoc(
                    doc(firestore, "ServantAttendance", docId),
                    {
                        ...target,
                        attendance: target.attendance || "",
                        weekDate,
                        month: weekDate.substring(0, 7),
                        updatedAt: nowIso
                    },
                    { merge: true }
                );
            }));
            dirtyIdsRef.current.clear();
            setDirtyCount(0);
            try {
                localStorage.removeItem(`servantFollowUpDraft_${weekDate}`);
            } catch {
                // ignore
            }
            alert(`تم حفظ تقييمات ${rowsToSave.length} خادم للسحابة بنجاح!`);
        } catch (err) {
            console.error("Error saving servant follow-up evaluations:", err);
            alert("فشل حفظ بعض التقييمات للسحابة: " + (err?.message || "يرجى المحاولة مرة أخرى"));
        } finally {
            setIsSaving(false);
        }
    };

    const filteredServants = servantsData.filter(s => s.id !== '_placeholder' && (s?.name || '').toLowerCase().includes((search || '').toLowerCase()));

    return (
        <div className="min-h-screen bg-slate-900 font-sans pb-20 text-slate-200" dir="rtl">
            <header
                className="p-4 sticky top-0 z-50 shadow-lg rounded-b-[2rem] border-b border-amber-400/30"
                style={{ background: 'linear-gradient(135deg, #162447 0%, #1F3463 72%, #8C621E 100%)' }}
            >
                <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                        <button onClick={() => navigate(-1)} className="w-10 h-10 bg-white/15 border border-white/20 text-white rounded-full flex items-center justify-center hover:bg-white/25 transition-all shrink-0 cursor-pointer">
                            <ArrowRight size={20} />
                        </button>
                        <div className="min-w-0">
                            <h1 className="text-base sm:text-lg font-black text-amber-100 flex items-center gap-2 truncate">
                                <ClipboardList size={19} className="text-amber-300 shrink-0" /> متابعة وتقييم الخدام
                            </h1>
                            <p className="text-xs font-bold text-indigo-100/90 truncate">
                                لوحة الإدارة المركزية
                            </p>
                        </div>
                    </div>
                    <button onClick={handleSave} disabled={isSaving} className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-colors flex items-center gap-2 shadow-md shrink-0 cursor-pointer">
                        {isSaving ? "جاري الحفظ..." : <><Save size={16} /> حفظ التقييم{dirtyCount > 0 ? ` (${dirtyCount})` : ''}</>}
                    </button>
                </div>
            </header>

            <main className="p-4 max-w-7xl mx-auto mt-6">
                <div className="bg-slate-800 p-6 rounded-[2.5rem] shadow-xl border border-slate-700 animate-in fade-in slide-in-from-bottom-4">
                    <div className="flex flex-col md:flex-row justify-between items-center gap-4 mb-6">
                        <div className="relative w-full md:w-1/3">
                            <Calendar className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                            <input 
                                type="date" 
                                value={weekDate}
                                onChange={e => handleDateChange(e.target.value)}
                                className="w-full pl-4 pr-12 py-3 bg-slate-900 border border-slate-700 rounded-xl font-bold text-sm focus:border-emerald-500 outline-none text-white transition-all"
                            />
                        </div>
                        <div className="relative w-full md:w-1/3">
                            <Search className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                            <input 
                                type="text" 
                                placeholder="ابحث باسم الخادم..." 
                                value={search}
                                onChange={e => setSearch(e.target.value)}
                                className="w-full pl-4 pr-12 py-3 bg-slate-900 border border-slate-700 rounded-xl font-bold text-sm focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 outline-none text-white placeholder-slate-500 transition-all"
                            />
                        </div>
                    </div>

                    <div className="mb-6 bg-amber-500/10 border-l-4 border-r-4 border-amber-500 text-amber-300 p-4 rounded-xl shadow-md font-black text-sm flex items-center justify-center text-center">
                         يتم الآن تسجيل الحضور لتاريخ: {getArabicDateText(weekDate)}
                    </div>

                    <div className="overflow-x-auto rounded-2xl border border-slate-700 bg-slate-900/50 hidden md:block">
                        <table className="w-full min-w-[1200px] text-sm text-right">
                            <thead className="bg-slate-900 text-slate-300 font-black border-b border-slate-700">
                                <tr>
                                    <th className="p-4 text-center border-r border-slate-700 w-12">الصورة</th>
                                    <th className="p-4 min-w-[150px]">اسم الخادم</th>
                                    <th className="p-4 min-w-[120px]">الأسرة</th>
                                    <th className="p-4 text-center min-w-[120px]">الحضور العام</th>
                                    <th className="p-4 text-center">قداس</th>
                                    <th className="p-4 text-center">تسبحة</th>
                                    <th className="p-4 text-center">التحضير</th>
                                    <th className="p-4 text-center">اجتماع الخدمة</th>
                                    <th className="p-4 text-center">مشارك بالافتقاد</th>
                                    <th className="p-4 text-center min-w-[140px]">تاريخ الاعتراف</th>
                                    <th className="p-4 text-center border-r border-slate-700" colSpan="2">مشارك بالانشطة</th>
                                    <th className="p-4 min-w-[200px]">المهام / الملاحظات</th>
                                    <th className="p-4 min-w-[200px]">ملاحظات أمين الخدمة</th>
                                </tr>
                                <tr className="bg-slate-800/50 text-[10px] text-slate-400 border-b border-slate-700">
                                    <th colSpan="10"></th>
                                    <th className="p-2 text-center border-r border-slate-700 min-w-[100px]">الخدمة</th>
                                    <th className="p-2 text-center border-l border-slate-700 min-w-[140px]">الايبارشية</th>
                                    <th></th>
                                    <th></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-700">
                                {filteredServants.map(s => (
                                    <tr key={s.id} className="hover:bg-slate-800/80 transition-colors">
                                        <td className="p-2 text-center border-r border-slate-700">
                                            {s.profileImage ? (
                                                <img src={s.profileImage} alt={s.name} onError={handleImageError} className="w-10 h-10 rounded-full mx-auto object-cover border-2 border-slate-600" />
                                            ) : (
                                                <div className="w-10 h-10 rounded-full mx-auto bg-slate-700 flex items-center justify-center text-slate-400">
                                                    <span className="text-xs">{s.name.substring(0, 2)}</span>
                                                </div>
                                            )}
                                        </td>
                                        <td className="p-4 font-black text-emerald-400">{s.name}</td>
                                        <td className="p-4 text-center">
                                            <span className="bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 px-2 py-1 rounded-lg text-xs font-bold whitespace-nowrap">
                                                {getOsraName(s.osraName)}
                                            </span>
                                        </td>
                                        <td className="p-4">
                                            <select 
                                                value={s.attendance || ''} 
                                                onChange={e => handleUpdate(s.id, 'attendance', e.target.value)}
                                                className={`w-full p-2 rounded-lg text-xs font-black text-center outline-none border ${getAttendanceSelectClass(s.attendance)}`}
                                            >
                                                <option value="" className="bg-slate-800 text-slate-300">غير مسجّل</option>
                                                <option value="حضور" className="bg-slate-800 text-emerald-400">حضور</option>
                                                <option value="غياب" className="bg-slate-800 text-red-400">غياب</option>
                                                <option value="اعتذار" className="bg-slate-800 text-amber-400">اعتذار</option>
                                            </select>
                                        </td>
                                        <td className="p-4 text-center">
                                            <input type="checkbox" disabled={s.attendance !== 'حضور'} checked={Boolean(s.liturgy)} onChange={e => handleUpdate(s.id, 'liturgy', e.target.checked)} className="w-5 h-5 rounded border-slate-600 bg-slate-800 text-emerald-500 focus:ring-emerald-500 cursor-pointer accent-emerald-500 disabled:opacity-30 disabled:cursor-not-allowed" />
                                        </td>
                                        <td className="p-4 text-center">
                                            <input type="checkbox" disabled={s.attendance !== 'حضور'} checked={Boolean(s.tasbeha)} onChange={e => handleUpdate(s.id, 'tasbeha', e.target.checked)} className="w-5 h-5 rounded border-slate-600 bg-slate-800 text-purple-500 focus:ring-purple-500 cursor-pointer accent-purple-500 disabled:opacity-30 disabled:cursor-not-allowed" />
                                        </td>
                                        <td className="p-4 text-center">
                                            <input type="checkbox" disabled={s.attendance !== 'حضور'} checked={Boolean(s.preparation)} onChange={e => handleUpdate(s.id, 'preparation', e.target.checked)} className="w-5 h-5 rounded border-slate-600 bg-slate-800 text-emerald-500 focus:ring-emerald-500 cursor-pointer accent-emerald-500 disabled:opacity-30 disabled:cursor-not-allowed" />
                                        </td>
                                        <td className="p-4 text-center">
                                            <input type="checkbox" disabled={s.attendance !== 'حضور'} checked={Boolean(s.meeting)} onChange={e => handleUpdate(s.id, 'meeting', e.target.checked)} className="w-5 h-5 rounded border-slate-600 bg-slate-800 text-emerald-500 focus:ring-emerald-500 cursor-pointer accent-emerald-500 disabled:opacity-30 disabled:cursor-not-allowed" />
                                        </td>
                                        <td className="p-4 text-center">
                                            <input type="checkbox" disabled={s.attendance !== 'حضور'} checked={Boolean(s.visitation)} onChange={e => handleUpdate(s.id, 'visitation', e.target.checked)} className="w-5 h-5 rounded border-slate-600 bg-slate-800 text-emerald-500 focus:ring-emerald-500 cursor-pointer accent-emerald-500 disabled:opacity-30 disabled:cursor-not-allowed" />
                                        </td>
                                        <td className="p-4 text-center">
                                            <input type="date" value={s.confessionDate || ''} onChange={e => handleUpdate(s.id, 'confessionDate', e.target.value)} className="bg-slate-800 border border-slate-600 text-slate-300 rounded-lg p-2 text-xs font-bold w-full outline-none focus:border-emerald-500" />
                                        </td>
                                        <td className="p-4 text-center border-r border-slate-700 bg-slate-800/30">
                                            <input type="checkbox" checked={s.activitiesService} onChange={e => handleUpdate(s.id, 'activitiesService', e.target.checked)} className="w-5 h-5 rounded border-slate-600 bg-slate-800 text-blue-500 focus:ring-blue-500 cursor-pointer accent-blue-500" />
                                        </td>
                                        <td className="p-4 text-center border-l border-slate-700 bg-slate-800/30">
                                            <textarea value={s.activitiesDiocese || ''} onChange={e => handleUpdate(s.id, 'activitiesDiocese', e.target.value)} placeholder="نشاط ايبارشية..." className="resize-y min-h-[60px] min-w-[120px] p-2 w-full rounded bg-slate-800 border border-slate-600 text-xs text-white placeholder-slate-500 outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500" />
                                        </td>
                                        <td className="p-4">
                                            <textarea value={s.tasks || ''} onChange={e => handleUpdate(s.id, 'tasks', e.target.value)} placeholder="ملاحظات الخادم..." className="resize-y min-h-[60px] min-w-[120px] p-2 w-full rounded bg-slate-800 border border-slate-600 text-xs text-white placeholder-slate-500 outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500" />
                                        </td>
                                        <td className="p-4">
                                            <textarea value={s.leaderNotes || ''} onChange={e => handleUpdate(s.id, 'leaderNotes', e.target.value)} placeholder="ملاحظات أمين الخدمة..." className="resize-y min-h-[60px] min-w-[120px] p-2 w-full rounded bg-slate-700 border border-amber-600/30 text-xs text-white placeholder-slate-400 outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500" />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        {filteredServants.length === 0 && (
                            <div className="text-center py-8 text-slate-500 font-bold">لا يوجد بيانات لعرضها.</div>
                        )}
                    </div>

                    {/* Mobile View Cards */}
                    <div className="md:hidden space-y-4 mt-4">
                        {filteredServants.map(s => (
                            <div key={s.id} className="bg-slate-900 border border-slate-700 p-4 rounded-2xl shadow-sm">
                                <div className="flex justify-between items-center mb-4 border-b border-slate-700 pb-3">
                                    <h3 className="font-black text-emerald-400 text-lg">{s.name}</h3>
                                    <select 
                                        value={s.attendance || ''} 
                                        onChange={e => handleUpdate(s.id, 'attendance', e.target.value)}
                                        className={`p-1.5 rounded-lg text-xs font-black text-center outline-none border ${getAttendanceSelectClass(s.attendance)}`}
                                    >
                                        <option value="" className="bg-slate-800 text-slate-300">غير مسجّل</option>
                                        <option value="حضور" className="bg-slate-800 text-emerald-400">حضور</option>
                                        <option value="غياب" className="bg-slate-800 text-red-400">غياب</option>
                                        <option value="اعتذار" className="bg-slate-800 text-amber-400">اعتذار</option>
                                    </select>
                                </div>
                                <div className="grid grid-cols-2 gap-3 mb-4 text-sm text-slate-300 font-bold">
                                    <label className={`flex items-center gap-2 justify-between p-2 rounded-lg ${s.attendance === 'حضور' ? 'bg-slate-800' : 'bg-slate-800/50 opacity-50'}`}>
                                        <span>قداس</span>
                                        <input type="checkbox" disabled={s.attendance !== 'حضور'} checked={Boolean(s.liturgy)} onChange={e => handleUpdate(s.id, 'liturgy', e.target.checked)} className="w-5 h-5 accent-emerald-500" />
                                    </label>
                                    <label className={`flex items-center gap-2 justify-between p-2 rounded-lg ${s.attendance === 'حضور' ? 'bg-slate-800' : 'bg-slate-800/50 opacity-50'}`}>
                                        <span>تسبحة</span>
                                        <input type="checkbox" disabled={s.attendance !== 'حضور'} checked={Boolean(s.tasbeha)} onChange={e => handleUpdate(s.id, 'tasbeha', e.target.checked)} className="w-5 h-5 accent-purple-500" />
                                    </label>
                                    <label className={`flex items-center gap-2 justify-between p-2 rounded-lg ${s.attendance === 'حضور' ? 'bg-slate-800' : 'bg-slate-800/50 opacity-50'}`}>
                                        <span>التحضير</span>
                                        <input type="checkbox" disabled={s.attendance !== 'حضور'} checked={Boolean(s.preparation)} onChange={e => handleUpdate(s.id, 'preparation', e.target.checked)} className="w-5 h-5 accent-emerald-500" />
                                    </label>
                                    <label className={`flex items-center gap-2 justify-between p-2 rounded-lg ${s.attendance === 'حضور' ? 'bg-slate-800' : 'bg-slate-800/50 opacity-50'}`}>
                                        <span>الاجتماع</span>
                                        <input type="checkbox" disabled={s.attendance !== 'حضور'} checked={Boolean(s.meeting)} onChange={e => handleUpdate(s.id, 'meeting', e.target.checked)} className="w-5 h-5 accent-emerald-500" />
                                    </label>
                                    <label className={`flex items-center gap-2 justify-between p-2 rounded-lg ${s.attendance === 'حضور' ? 'bg-slate-800' : 'bg-slate-800/50 opacity-50'}`}>
                                        <span>الافتقاد</span>
                                        <input type="checkbox" disabled={s.attendance !== 'حضور'} checked={Boolean(s.visitation)} onChange={e => handleUpdate(s.id, 'visitation', e.target.checked)} className="w-5 h-5 accent-emerald-500" />
                                    </label>
                                </div>
                                <div className="mb-4">
                                    <label className="block text-xs text-slate-400 mb-1">تاريخ الاعتراف</label>
                                    <input type="date" value={s.confessionDate || ''} onChange={e => handleUpdate(s.id, 'confessionDate', e.target.value)} className="w-full bg-slate-800 border border-slate-700 text-slate-300 rounded-lg p-2 text-sm outline-none" />
                                </div>
                                <div className="mb-4 bg-slate-800/50 p-3 rounded-xl border border-slate-700">
                                    <label className="block text-xs text-slate-400 mb-2 border-b border-slate-700 pb-1">مشارك بالأنشطة</label>
                                    <div className="flex flex-col gap-3 mt-2">
                                        <label className="flex items-center gap-2 text-sm text-slate-300 flex-1">
                                            <input type="checkbox" checked={s.activitiesService} onChange={e => handleUpdate(s.id, 'activitiesService', e.target.checked)} className="w-5 h-5 accent-blue-500" /> الخدمة
                                        </label>
                                        <div className="flex-1">
                                            <textarea value={s.activitiesDiocese || ''} onChange={e => handleUpdate(s.id, 'activitiesDiocese', e.target.value)} placeholder="نشاط الايبارشية..." className="resize-y min-h-[60px] p-2 w-full rounded bg-slate-800 border border-slate-700 text-sm text-white outline-none focus:border-purple-500" />
                                        </div>
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-xs text-slate-400 mb-1">المهام / ملاحظات الخادم</label>
                                    <textarea value={s.tasks || ''} onChange={e => handleUpdate(s.id, 'tasks', e.target.value)} placeholder="اكتب ملاحظة..." className="resize-y min-h-[60px] p-2 w-full rounded bg-slate-800 border border-slate-700 text-sm text-white outline-none mb-3" />
                                </div>
                                <div className="bg-slate-800/80 p-3 rounded-xl border border-amber-500/20">
                                    <label className="block text-xs text-amber-500/80 font-bold mb-1">ملاحظات أمين الخدمة</label>
                                    <textarea value={s.leaderNotes || ''} onChange={e => handleUpdate(s.id, 'leaderNotes', e.target.value)} placeholder="ملاحظات خاصة بك كأمين أسرة..." className="resize-y min-h-[60px] p-2 w-full rounded bg-slate-900 border border-amber-500/30 text-sm text-amber-100 placeholder-slate-500 outline-none focus:border-amber-500" />
                                </div>
                            </div>
                        ))}
                    </div>

                </div>
            </main>
        </div>
    );
}
