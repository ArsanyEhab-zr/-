import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import useAutoSync from '../hooks/useAutoSync';
import {
    ArrowRight,
    Phone,
    MapPin,
    ClipboardList,
    Briefcase,
    Calendar,
    Info,
    Map,
    AlertTriangle,
    PartyPopper,
    MessageCircle,
    MessageSquare
} from 'lucide-react';
import { getAvatarUrl, isLikelyImageFile } from '../utils/imageUtils';
import { uploadImageToCloudinary } from '../utils/cloudinary';
import { saveAndSyncChildEdit, getCurrentServantModificationName } from '../db/sync';
import { beginActiveUpload, endActiveUpload, getSyncState } from '../db/syncState';
import { buildEgyptContactLinks } from '../utils/nameUtils';
import ChildPhotoPicker from '../components/ChildPhotoPicker';

export default function ChildInfo() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { triggerAutoSync } = useAutoSync();
    const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);

    // نستخرج ID من الـ URL فقط ليكون المصدر الوحيد للحقيقة
    const childId = String(id);

    // تحديث البيانات في الخلفية فور فتح البروفايل
    useEffect(() => {
        if (getSyncState().activeUploadCount > 0) return;
        triggerAutoSync();
    }, [triggerAutoSync]);

    const child = useLiveQuery(async () => {
        if (!childId) return null;
        let res = await db.children.get(childId);
        if (!res && /^\d+$/.test(childId)) {
            res = await db.children.get(Number(childId));
        }
        return res;
    }, [childId]);

    const handleProfilePhotoChange = async (file) => {
        if (!child || !file) return;
        if (!isLikelyImageFile(file)) {
            alert('يرجى اختيار ملف صورة صالح (JPG / PNG / WebP / HEIC).');
            return;
        }
        setIsUploadingPhoto(true);
        beginActiveUpload();
        try {
            const imageResult = await uploadImageToCloudinary(file, 'image');
            if (!imageResult) {
                alert('تعذر تجهيز الصورة المختارة، يرجى المحاولة مرة أخرى.');
                return;
            }
            const modifier = getCurrentServantModificationName();
            const saved = await saveAndSyncChildEdit(
                child.id,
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
                alert('تعذر حفظ الصورة في سجل المخدوم، يرجى المحاولة مرة أخرى.');
                return;
            }
            triggerAutoSync();
        } catch (err) {
            console.error('[ChildInfo] Photo update failed:', err);
            alert(err?.message || 'تعذر تحديث الصورة حالياً، يرجى المحاولة مرة أخرى.');
        } finally {
            endActiveUpload();
            setIsUploadingPhoto(false);
        }
    };

    const handleProfilePhotoClear = async () => {
        if (!child || !window.confirm('هل تريد حذف صورة المخدوم الحالية؟')) return;
        setIsUploadingPhoto(true);
        beginActiveUpload();
        try {
            const modifier = getCurrentServantModificationName();
            const saved = await saveAndSyncChildEdit(
                child.id,
                {
                    profilePic: '',
                    photoExplicitlyRemoved: true,
                    lastModifiedBy: modifier,
                    updatedAt: Date.now(),
                    isDirty: true
                },
                modifier
            );
            if (!saved) {
                alert('تعذر حذف الصورة من سجل المخدوم حالياً.');
                return;
            }
            triggerAutoSync();
        } catch (err) {
            console.error('[ChildInfo] Photo clear failed:', err);
            alert('تعذر حذف الصورة حالياً.');
        } finally {
            endActiveUpload();
            setIsUploadingPhoto(false);
        }
    };

    // لو مفيش ID مبعوت من الأساس
    if (!childId) {
        return (
            <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-10 font-bold text-slate-500 font-sans" dir="rtl">
                <AlertTriangle size={40} className="text-red-400 mb-4" />
                <p>بيانات المخدوم غير متوفرة أو المسار غير صحيح.</p>
                <button onClick={() => navigate(-1)} className="mt-6 bg-slate-200 px-6 py-2 rounded-xl text-sm hover:bg-slate-300 transition-colors">رجوع</button>
            </div>
        );
    }

    if (!child || child.isDeleted) return <div className="min-h-screen bg-slate-50 flex items-center justify-center text-center p-10 font-bold text-slate-500 font-sans">المخدوم غير موجود أو تم حذفه.</div>;

    const isGirl = child.gender === 'بنت';
    const contactLinks = buildEgyptContactLinks(child);

    // فحص عيد الميلاد جوه الملف
    const isBirthdayToday = (birthDateStr) => {
        if (!birthDateStr) return false;
        const str = String(birthDateStr);
        const today = new Date();
        const currentDay = today.getDate();
        const currentMonth = today.getMonth() + 1;

        const dayMatch = str.match(/\d+/);
        const day = dayMatch ? parseInt(dayMatch[0], 10) : null;

        const arabicMonths = { "يناير": 1, "فبراير": 2, "مارس": 3, "ابريل": 4, "إبريل": 4, "مايو": 5, "يونيو": 6, "يوليو": 7, "اغسطس": 8, "أغسطس": 8, "سبتمبر": 9, "اكتوبر": 10, "أكتوبر": 10, "نوفمبر": 11, "ديسمبر": 12 };
        let month = null;
        for (const [arMonth, num] of Object.entries(arabicMonths)) {
            if (str.includes(arMonth)) { month = num; break; }
        }

        if (!month) {
            const d = new Date(str);
            if (!isNaN(d.getTime())) {
                month = d.getMonth() + 1;
                if (!day) return d.getDate() === currentDay && month === currentMonth;
            }
        }
        return day === currentDay && month === currentMonth;
    };

    const isBday = isBirthdayToday(child.birthDate);

    return (
        <div className="min-h-screen bg-slate-50 relative pb-20 font-sans" dir="rtl">
            <div className="relative z-10 max-w-3xl mx-auto px-4 pt-6 animate-in fade-in duration-500">

                {/* يافطة الاحتفال لو عيد ميلاده النهارده */}
                {isBday && (
                    <div className="bg-linear-to-r from-pink-500 via-purple-500 to-yellow-500 p-1 rounded-3xl mb-4 shadow-lg animate-pulse">
                        <div className="bg-white/20 backdrop-blur-sm px-4 py-3 rounded-[1.3rem] flex items-center justify-center gap-2 text-white font-black text-sm">
                            <PartyPopper size={20} /> كل سنة وأنت طيب! النهارده عيد ميلاد المخدوم
                        </div>
                    </div>
                )}

                {/* Header */}
                <div className="flex items-center justify-between gap-3 mb-6 coptic-card p-5 rounded-[2.5rem]">
                    <div className="flex items-center gap-4 min-w-0">
                        <ChildPhotoPicker
                            variant="compact"
                            photoUrl={child.profilePic ? getAvatarUrl(child.profilePic) : ''}
                            altText={child.name}
                            isUploading={isUploadingPhoto}
                            onFileSelected={handleProfilePhotoChange}
                            onClear={child.profilePic ? handleProfilePhotoClear : null}
                            avatarBgClass={isGirl ? 'bg-pink-100 text-pink-600' : 'bg-[#EFF3FA] text-[#1B2A59]'}
                            avatarBorderClass={isBday ? 'border-yellow-400' : 'border-white'}
                        />
                        <div className="min-w-0">
                            <h1 className="text-xl md:text-2xl font-black text-[#1B2A59] break-words">{(!isGirl && child.isOrdained) ? (child.ordinationRank || 'شماس') + ' / ' : ''}{child.name}</h1>
                            <span className={`inline-block mt-1 px-3 py-1 rounded-full text-[11px] font-black border ${isGirl ? 'bg-pink-50 text-pink-700 border-pink-200' : 'bg-blue-50 text-[#1B2A59] border-blue-200'}`}>
                                مواظبة: {child.streak || 0}
                            </span>
                        </div>
                    </div>
                    <button onClick={() => navigate(-1)} aria-label="رجوع" className="w-11 h-11 bg-[#FAF5E8] text-[#1B2A59] border border-[#C8942E]/35 rounded-full hover:bg-[#EFE0C2] transition-all shadow-xs flex items-center justify-center shrink-0 cursor-pointer">
                        <ArrowRight size={20} />
                    </button>
                </div>

                {/* ─── بطاقة البيانات الشاملة ─── */}
                <section className="coptic-card p-5 sm:p-6 rounded-[2.5rem] mb-6">
                    <h3 className="text-lg font-black text-[#1B2A59] mb-5 flex items-center gap-2 border-b border-[#C8942E]/25 pb-3">
                        <Info className="text-[#C8942E]" size={20} /> بيانات المخدوم
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="bg-[#FAF5E8] p-4 rounded-2xl border border-[#C8942E]/20">
                            <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1 mb-1"><Phone size={12} /> تليفون الأم</span>
                            <p className="font-black text-[#1B2A59] text-sm" dir="ltr">{child.motherPhone || 'لا يوجد'}</p>
                        </div>
                        <div className="bg-[#FAF5E8] p-4 rounded-2xl border border-[#C8942E]/20">
                            <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1 mb-1"><Phone size={12} /> تليفون الأب</span>
                            <p className="font-black text-[#1B2A59] text-sm" dir="ltr">{child.fatherPhone || 'لا يوجد'}</p>
                        </div>
                        {child.childPhone && (
                            <div className="md:col-span-2 bg-[#FAF5E8] p-4 rounded-2xl border border-[#C8942E]/20">
                                <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1 mb-1"><Phone size={12} /> تليفون المخدوم</span>
                                <p className="font-black text-[#1B2A59] text-sm" dir="ltr">{child.childPhone}</p>
                            </div>
                        )}
                        {child.phone && !child.motherPhone && !child.fatherPhone && !child.childPhone && (
                            <div className="md:col-span-2 bg-amber-50 p-4 rounded-2xl border border-amber-200">
                                <span className="text-[11px] font-bold text-amber-700 flex items-center gap-1 mb-1"><Phone size={12} /> رقم مسجل سابقاً</span>
                                <p className="font-black text-amber-900 text-sm" dir="ltr">{child.phone}</p>
                            </div>
                        )}

                        <div className="md:col-span-2 bg-emerald-50/90 p-4 rounded-2xl border border-emerald-200 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
                            <div>
                                <span className="text-[11px] font-bold text-emerald-700 mb-1 block">التواصل السريع للافتقاد</span>
                                <p className="font-black text-emerald-900 text-sm tabular-nums" dir="ltr">{contactLinks.phone || 'غير محدد'}</p>
                            </div>
                            {contactLinks.phone && (
                                <div className="flex flex-wrap items-center gap-2">
                                    <a href={contactLinks.telHref} className="bg-[#1B2A59] hover:bg-[#142047] text-[#F4D078] px-3.5 py-2 rounded-xl text-xs font-black shadow-xs inline-flex items-center gap-1.5 transition-all">
                                        <Phone size={14} /> اتصال
                                    </a>
                                    <a href={contactLinks.whatsappHref} target="_blank" rel="noreferrer" className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 rounded-xl text-xs font-black shadow-xs inline-flex items-center gap-1.5 transition-all">
                                        <MessageCircle size={14} /> واتساب
                                    </a>
                                    <a href={contactLinks.smsHref} className="bg-amber-100 hover:bg-amber-200 text-[#1B2A59] border border-amber-300 px-3.5 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 transition-all">
                                        <MessageSquare size={14} /> رسالة SMS
                                    </a>
                                </div>
                            )}
                        </div>

                        <div className="bg-[#FAF5E8] p-4 rounded-2xl border border-[#C8942E]/20">
                            <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1 mb-1"><MapPin size={12} /> المنطقة</span>
                            <p className="font-black text-[#1B2A59] text-sm">{child.address || 'غير محددة'}</p>
                        </div>

                        <div className={`p-4 rounded-2xl border ${isBday ? 'bg-pink-50 border-pink-200' : 'bg-[#FAF5E8] border-[#C8942E]/20'}`}>
                            <span className={`text-[11px] font-bold flex items-center gap-1 mb-1 ${isBday ? 'text-pink-600' : 'text-slate-500'}`}><Calendar size={12} /> تاريخ الميلاد</span>
                            <p className={`font-black text-sm ${isBday ? 'text-pink-700' : 'text-[#1B2A59]'}`}>{child.birthDate || 'غير محدد'}</p>
                        </div>

                        <div className="md:col-span-2 bg-indigo-50/70 p-4 rounded-2xl border border-indigo-200/70">
                            <span className="text-[11px] font-bold text-indigo-700 flex items-center gap-1 mb-1"><MapPin size={12} /> العنوان التفصيلي (وصف البيت)</span>
                            <p className="font-black text-indigo-950 text-sm leading-relaxed">{child.detailedAddress || 'لا يوجد وصف للبيت'}</p>
                        </div>

                        <div className="md:col-span-2 bg-[#FAF5E8] p-4 rounded-2xl border border-[#C8942E]/20">
                            <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1 mb-1"><Briefcase size={12} /> وظيفة الأب</span>
                            <p className="font-black text-[#1B2A59] text-sm">{child.fatherJob || 'غير محددة'}</p>
                        </div>

                        <div className="bg-[#FAF5E8] p-4 rounded-2xl border border-[#C8942E]/20">
                            <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1 mb-1"><Info size={12} /> أب الاعتراف</span>
                            <p className="font-black text-[#1B2A59] text-sm">{child.fatherConfessor || 'غير مسجل'}</p>
                        </div>

                        {!isGirl && (
                            <div className="bg-[#FAF5E8] p-4 rounded-2xl border border-[#C8942E]/20">
                                <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1 mb-1"><Info size={12} /> الرتبة الشماسية</span>
                                <p className="font-black text-[#1B2A59] text-sm">{child.isOrdained ? (child.ordinationRank || 'شماس') : 'غير مرسوم'}</p>
                            </div>
                        )}

                        {child.gpsLink && (
                            <div className="md:col-span-2 bg-blue-50 p-4 rounded-2xl border border-blue-200 flex justify-between items-center gap-2">
                                <span className="text-xs font-black text-blue-900 flex items-center gap-1"><Map size={16} /> اللوكيشن</span>
                                <a href={child.gpsLink} target="_blank" rel="noreferrer" className="bg-[#1B2A59] text-[#F4D078] px-4 py-2 rounded-xl text-xs font-black shadow-xs">
                                    فتح الخريطة
                                </a>
                            </div>
                        )}

                        {child.specialNotes && (
                            <div className="md:col-span-2 bg-amber-50 p-4 rounded-2xl border border-amber-200">
                                <span className="text-[11px] font-bold text-amber-700 flex items-center gap-1 mb-1"><AlertTriangle size={12} /> ملاحظات هامة</span>
                                <p className="font-black text-amber-950 text-sm leading-relaxed whitespace-pre-wrap">{child.specialNotes}</p>
                            </div>
                        )}
                    </div>
                </section>

                {/* ─── سجل ملاحظات الافتقاد ─── */}
                <section className="coptic-card p-5 sm:p-6 rounded-[2.5rem]">
                    <h3 className="text-lg font-black text-[#1B2A59] mb-4 flex items-center gap-2 border-b border-[#C8942E]/25 pb-3">
                        <ClipboardList className="text-[#C8942E]" size={20} /> سجل الافتقاد السابق
                    </h3>
                    {child.notes && child.notes.length > 0 ? (
                        <div className="space-y-3">
                            {[...child.notes].reverse().map(note => (
                                <div key={note.id} className="bg-[#FAF5E8] p-4 rounded-2xl border border-[#C8942E]/20 relative">
                                    <span className="absolute top-4 left-4 w-2 h-2 rounded-full bg-[#C8942E]"></span>
                                    <p className="text-[11px] text-slate-500 font-bold mb-2">{new Date(note.date).toLocaleString('ar-EG')}</p>
                                    <p className="text-sm font-medium text-slate-700 whitespace-pre-wrap">{note.text}</p>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <p className="text-center text-sm font-bold text-slate-400 py-6 bg-[#FAF5E8] rounded-2xl border border-dashed border-[#C8942E]/30">مفيش ملاحظات افتقاد مسجلة.</p>
                    )}
                </section>

            </div>
        </div>
    );
}
