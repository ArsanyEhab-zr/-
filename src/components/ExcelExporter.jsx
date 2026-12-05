import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { db } from '../db/database';
import { Download, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { ensureExcelSafeImage, sanitizeExcelRow, isValidProfilePic } from '../utils/imageUtils';
import { getAllConfiguredOsras, resolveChildClassInfo } from '../utils/nameUtils';
import { getActiveValidChildren } from '../utils/activeChildrenFilter';
import { getAttendanceServiceWeekId } from '../utils/serviceWeekUtils';

/**
 * Strictly determines whether a child record is active and eligible for reports/exports.
 * Filters out `isDeleted`, `deleted`, archived duplicates (`mergedInto` / `mergedIntoCode`),
 * nameless rows, and orphans outside configured classes.
 */
export function isCanonicalExportChild(child, validSyncKeySet = null) {
    if (!child || typeof child !== 'object') return false;
    if (child.isDeleted === true || child.deleted === true) return false;
    if (child.mergedInto || child.mergedIntoCode) return false;
    const name = String(child.name || '').trim();
    if (!name) return false;
    const sKey = String(child.syncKey || '').trim();
    if (!sKey || ['MASTER_ACCESS', 'ADMIN_MODE', 'STAGE_ADMIN'].includes(sKey)) return false;
    if (validSyncKeySet && validSyncKeySet.size > 0 && !validSyncKeySet.has(sKey)) return false;
    return true;
}

/**
 * Strictly determines whether an attendance row represents an active "present" mark
 * (never counts `absent`, `excused`, `unmarked`, or deleted records as present).
 */
export function isPresentAttendanceRow(att) {
    if (!att || att.isDeleted === true || att.deleted === true) return false;
    const st = String(att.status || '').trim().toLowerCase();
    if (st === 'absent' || st === 'excused' || st === 'unmarked') return false;
    if (att.present === false || att.attended === false) return false;
    return true;
}

export default function ExcelExporter({
    syncKey: propSyncKey = '',
    genderFilter = 'all',
    label = '',
    className = ''
}) {
    const [isExporting, setIsExporting] = useState(false);
    const [statusNote, setStatusNote] = useState(null);

    const handleExport = async () => {
        setIsExporting(true);
        setStatusNote(null);
        try {
            const currentSyncKey = String(localStorage.getItem('currentSyncKey') || '').trim();
            const isMaster = currentSyncKey === 'MASTER_ACCESS' || currentSyncKey === 'ADMIN_MODE';
            const currentServantObj = JSON.parse(localStorage.getItem('currentServant') || '{}');
            const allowedClasses = Array.isArray(currentServantObj.allowedClasses) ? currentServantObj.allowedClasses : [];
            const isStageAdmin = currentSyncKey === 'STAGE_ADMIN' || currentServantObj.role === 'أمين مرحلة';

            const appSettings = JSON.parse(localStorage.getItem('appSettings') || '{}');
            const allConfiguredOsras = getAllConfiguredOsras(appSettings);
            const validSyncKeySet = new Set(allConfiguredOsras.map(o => String(o.syncKey).trim()).filter(Boolean));

            const explicitKey = String(propSyncKey || '').trim();
            const isExplicitClass = explicitKey && !['ALL_CHURCH', 'all', 'MASTER_ACCESS', 'ADMIN_MODE', 'STAGE_ADMIN'].includes(explicitKey);

            let rawKids = [];
            let rawAttendance = [];

            if (isExplicitClass) {
                [rawKids, rawAttendance] = await Promise.all([
                    db.children.where('syncKey').equals(explicitKey).toArray(),
                    db.attendance.where('syncKey').equals(explicitKey).toArray()
                ]);
            } else if (isMaster) {
                [rawKids, rawAttendance] = await Promise.all([
                    db.children.toArray(),
                    db.attendance.toArray()
                ]);
            } else if (isStageAdmin) {
                [rawKids, rawAttendance] = allowedClasses.length > 0
                    ? await Promise.all([
                        db.children.where('syncKey').anyOf(allowedClasses).toArray(),
                        db.attendance.where('syncKey').anyOf(allowedClasses).toArray()
                    ])
                    : [[], []];
            } else if (currentSyncKey) {
                [rawKids, rawAttendance] = await Promise.all([
                    db.children.where('syncKey').equals(currentSyncKey).toArray(),
                    db.attendance.where('syncKey').equals(currentSyncKey).toArray()
                ]);
            }

            // Strictly keep ONLY canonical active class students & deduplicate by exact ID via single source of truth
            let children = getActiveValidChildren(rawKids, allConfiguredOsras, {
                syncKey: isExplicitClass ? explicitKey : (!isMaster && !isStageAdmin ? currentSyncKey : ''),
                allowedSyncKeys: (!isExplicitClass && isStageAdmin) ? allowedClasses : undefined
            });

            if (genderFilter === 'boys') {
                children = children.filter(c => {
                    const g = String(c.gender || '').trim().toLowerCase();
                    return g === 'ولد' || g === 'ذكر' || g === 'boy' || g === 'male';
                });
            } else if (genderFilter === 'girls') {
                children = children.filter(c => {
                    const g = String(c.gender || '').trim().toLowerCase();
                    return g === 'بنت' || g === 'أنثى' || g === 'انثى' || g === 'girl' || g === 'female';
                });
            }

            if (children.length === 0) {
                setStatusNote({ type: 'error', text: 'لا توجد بيانات مخدومين نشطين لتصديرها.' });
                setIsExporting(false);
                return;
            }

            // Sort cleanly by Class Name then Student Name
            children.sort((a, b) => {
                const clsA = resolveChildClassInfo(a.syncKey, appSettings).osraName;
                const clsB = resolveChildClassInfo(b.syncKey, appSettings).osraName;
                const cmp = clsA.localeCompare(clsB, 'ar');
                if (cmp !== 0) return cmp;
                return String(a.name || '').localeCompare(String(b.name || ''), 'ar');
            });

            // Pre-index present attendance counts per child (strictly excluding absent/excused/deleted)
            const attStatsByChild = new Map();
            const childById = new Map(children.map(c => [String(c.id), c]));
            const detailedAttRows = [];

            for (const att of rawAttendance) {
                if (!att || att.isDeleted === true || att.deleted === true) continue;
                const cid = String(att.childId || '').trim();
                const owner = childById.get(cid);
                if (!owner) continue;

                const isPresent = isPresentAttendanceRow(att);
                const statusLabel = isPresent
                    ? 'حاضر'
                    : (att.status === 'excused' ? 'معتذر' : 'غائب');

                if (isPresent) {
                    if (!attStatsByChild.has(cid)) {
                        attStatsByChild.set(cid, { service: new Set(), liturgy: new Set(), tasbeha: new Set() });
                    }
                    const sessId = `${att.date}_${att.sessionId || att.sessionKey || att.type}`;
                    const bucket = attStatsByChild.get(cid);
                    if (att.type === 'liturgy') bucket.liturgy.add(sessId);
                    else if (att.type === 'tasbeha') bucket.tasbeha.add(sessId);
                    else if (att.type === 'service') bucket.service.add(sessId);
                }

                const ownerClass = resolveChildClassInfo(owner.syncKey, appSettings);
                const typeLabel = att.type === 'liturgy'
                    ? 'قداس'
                    : att.type === 'tasbeha'
                        ? 'تسبحة'
                        : att.type === 'visitation'
                            ? 'افتقاد'
                            : 'الخدمة / الحصة';

                detailedAttRows.push({
                    'التاريخ': att.date || '',
                    'أسبوع الخدمة (الجمعة)': getAttendanceServiceWeekId(att),
                    'الكود': owner.id,
                    'الاسم بالكامل': owner.name,
                    'اسم الفصل': ownerClass.osraName,
                    'النشاط / الجلسة': att.sessionLabel || typeLabel,
                    'الحالة': statusLabel
                });
            }

            // Build clean, print-ready RTL rows (strictly READ-ONLY — zero DB writes!)
            const rawExcelData = await Promise.all(children.map(async (child) => {
                const classInfo = resolveChildClassInfo(child.syncKey, appSettings);
                const stats = attStatsByChild.get(String(child.id));
                const primaryPhone = child.childPhone || child.motherPhone || child.fatherPhone || child.phone || '';
                const fullAddress = [child.address, child.detailedAddress].filter(Boolean).join(' - ');

                let safeProfilePic = 'لا توجد صورة';
                if (isValidProfilePic(child.profilePic)) {
                    const formatted = await ensureExcelSafeImage(child.profilePic);
                    safeProfilePic = formatted || 'لا توجد صورة';
                }

                return {
                    'الكود': child.id || '',
                    'الاسم بالكامل': child.name || '',
                    'اسم الفصل': classInfo.osraName,
                    'المرحلة/الخدمة': classInfo.serviceName,
                    'رقم التليفون': primaryPhone,
                    'العنوان': fullAddress,
                    'تاريخ الميلاد': child.birthDate || '',
                    'النوع': child.gender || '',
                    'كود الفصل': classInfo.syncKey || child.syncKey || '',
                    'تليفون الأم': child.motherPhone || '',
                    'تليفون الأب': child.fatherPhone || '',
                    'تليفون المخدوم': child.childPhone || '',
                    'حضور الخدمة': stats ? stats.service.size : 0,
                    'حضور القداس': stats ? stats.liturgy.size : 0,
                    'حضور التسبحة': stats ? stats.tasbeha.size : 0,
                    'أب الاعتراف': child.fatherConfessor || child.confessionFather || '',
                    'الرتبة الشماسية': ((child.gender === 'boy' || child.gender === 'ولد') && child.isOrdained) ? (child.ordinationRank || 'شماس') : '',
                    'ملاحظات هامة': child.specialNotes || (typeof child.notes === 'string' ? child.notes : '') || '',
                    'رابط الصورة المرفوعة': safeProfilePic,
                    'بيانات الـ QR': child.id ? `KHD:${child.id}` : ''
                };
            }));

            const excelData = rawExcelData.map(row => sanitizeExcelRow(row));

            const sheet1 = XLSX.utils.json_to_sheet(excelData);
            sheet1['!views'] = [{ rightToLeft: true }];
            sheet1['!cols'] = [
                { wch: 15 }, // الكود
                { wch: 30 }, // الاسم بالكامل
                { wch: 24 }, // اسم الفصل
                { wch: 28 }, // المرحلة/الخدمة
                { wch: 16 }, // رقم التليفون
                { wch: 36 }, // العنوان
                { wch: 15 }, // تاريخ الميلاد
                { wch: 10 }, // النوع
                { wch: 12 }, // كود الفصل
                { wch: 15 }, // تليفون الأم
                { wch: 15 }, // تليفون الأب
                { wch: 15 }, // تليفون المخدوم
                { wch: 14 }, // حضور الخدمة
                { wch: 14 }, // حضور القداس
                { wch: 14 }, // حضور التسبحة
                { wch: 22 }, // أب الاعتراف
                { wch: 18 }, // الرتبة الشماسية
                { wch: 32 }, // ملاحظات هامة
                { wch: 42 }, // رابط الصورة
                { wch: 20 }  // QR
            ];

            const workbook = XLSX.utils.book_new();
            workbook.Workbook = { Views: [{ RTL: true }] };
            XLSX.utils.book_append_sheet(workbook, sheet1, 'كشف المخدومين النشطين');

            if (detailedAttRows.length > 0) {
                detailedAttRows.sort((a, b) => String(b['التاريخ']).localeCompare(String(a['التاريخ'])));
                const sheet2 = XLSX.utils.json_to_sheet(detailedAttRows);
                sheet2['!views'] = [{ rightToLeft: true }];
                sheet2['!cols'] = [
                    { wch: 14 },
                    { wch: 18 },
                    { wch: 15 },
                    { wch: 28 },
                    { wch: 24 },
                    { wch: 20 },
                    { wch: 12 }
                ];
                XLSX.utils.book_append_sheet(workbook, sheet2, 'سجل الحضور التفصيلي');
            }

            const dateTag = new Date().toLocaleDateString('en-CA');
            const targetTitle = isExplicitClass
                ? resolveChildClassInfo(explicitKey, appSettings).osraName.replace(/\s+/g, '_')
                : 'كشف_البيانات_الشامل';
            const genderSuffix = genderFilter === 'boys' ? '_اولاد' : genderFilter === 'girls' ? '_بنات' : '';
            XLSX.writeFile(workbook, `${targetTitle}${genderSuffix}_${dateTag}.xlsx`);

            setStatusNote({ type: 'success', text: `تم تحميل الكشف بنجاح (${children.length} مخدوم نشط).` });
        } catch (err) {
            console.error('خطأ في تصدير الإكسيل:', err);
            setStatusNote({ type: 'error', text: 'حدث خطأ أثناء تجهيز كشف الإكسيل.' });
        } finally {
            setIsExporting(false);
        }
    };

    return (
        <div className={`space-y-1.5 ${className}`}>
            <button
                type="button"
                onClick={handleExport}
                disabled={isExporting}
                className="flex items-center justify-center gap-2 w-full py-3.5 px-4 rounded-2xl bg-emerald-50 border-2 border-emerald-200 text-emerald-800 font-black hover:bg-emerald-100 transition-all shadow-sm active:scale-95 disabled:opacity-60"
            >
                {isExporting ? <Loader2 className="animate-spin" size={18} /> : <Download size={18} />}
                <span>{isExporting ? 'جاري تجهيز الكشف...' : (label || 'تحميل كشف المخدومين النشطين (Excel)')}</span>
            </button>
            {statusNote && (
                <div className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border ${statusNote.type === 'error' ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-emerald-50 text-emerald-800 border-emerald-200'}`}>
                    {statusNote.type === 'error' ? <AlertCircle size={14} className="shrink-0" /> : <CheckCircle2 size={14} className="shrink-0" />}
                    <span>{statusNote.text}</span>
                </div>
            )}
        </div>
    );
}
