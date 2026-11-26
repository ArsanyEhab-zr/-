import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck, Lock, Eye, ArrowRight, Church } from 'lucide-react';
import { TENANT_CONFIG, getActiveLogoUrl } from '../config/tenantConfig';

export default function PrivacyPolicy() {
    const navigate = useNavigate();

    return (
        <div className="min-h-screen coptic-cream-surface pb-16 font-sans" dir="rtl">
            <header
                className="text-white p-5 rounded-b-[2rem] shadow-lg sticky top-0 z-40 border-b border-amber-400/30"
                style={{ background: 'linear-gradient(135deg, #162447 0%, #1F3463 72%, #8C621E 100%)' }}
            >
                <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-full bg-white p-1 border border-amber-300/80 shadow-sm shrink-0 overflow-hidden">
                            <img src={getActiveLogoUrl()} alt={TENANT_CONFIG.APP_NAME} className="w-full h-full object-contain rounded-full" />
                        </div>
                        <div className="min-w-0">
                            <h1 className="text-lg sm:text-xl font-black text-amber-100 truncate">سياسة الخصوصية وأمان البيانات</h1>
                            <p className="text-xs font-bold text-indigo-100/90 truncate">{TENANT_CONFIG.APP_NAME}</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate(-1)}
                        className="bg-white/15 hover:bg-white/25 px-3.5 py-2 rounded-full text-xs font-black transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                        <ArrowRight size={15} /> عودة
                    </button>
                </div>
            </header>

            <main className="max-w-3xl mx-auto px-4 mt-6 space-y-5">
                <section className="coptic-card rounded-3xl p-6 space-y-4">
                    <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-2xl bg-[#1B2A59] text-[#F7E8C1] flex items-center justify-center shrink-0">
                            <ShieldCheck size={22} />
                        </div>
                        <div>
                            <h2 className="text-base sm:text-lg font-black text-[#1B2A59]">حماية بيانات المخدومين والأسر</h2>
                            <p className="text-xs font-bold text-[#6E5329]">{TENANT_CONFIG.CHURCH_NAME}</p>
                        </div>
                    </div>
                    <p className="text-sm font-semibold text-slate-700 leading-relaxed">
                        يهدف تطبيق {TENANT_CONFIG.APP_NAME} إلى خدمة أبناء الكنيسة ومتابعة حضورهم وافتقادهم ودرجاتهم بأعلى درجات الأمان والسرية الكنسية.
                    </p>
                </section>

                <section className="coptic-card rounded-3xl p-6 space-y-3">
                    <h3 className="text-base font-black text-[#1B2A59] flex items-center gap-2">
                        <Lock size={18} className="text-[#C8942E]" /> التشفير وحفظ المعلومات
                    </h3>
                    <ul className="space-y-2 text-sm font-semibold text-slate-700 list-disc pr-5 leading-relaxed">
                        <li>يتم تشفير بيانات المخدومين الشخصية وأرقام الهواتف وسجلات الحضور قبل حفظها في السحابة.</li>
                        <li>لا يتم مشاركة أي بيانات مع جهات خارجية أو لأغراض تجارية أو إعلانية نهائياً.</li>
                        <li>تقتصر صلاحية عرض بيانات كل فصل على خدام الفصل المسجلين والآباء الكهنة وأمناء الخدمة.</li>
                    </ul>
                </section>

                <section className="coptic-card rounded-3xl p-6 space-y-3">
                    <h3 className="text-base font-black text-[#1B2A59] flex items-center gap-2">
                        <Eye size={18} className="text-[#0284C7]" /> صلاحية بوابة ولي الأمر
                    </h3>
                    <p className="text-sm font-semibold text-slate-700 leading-relaxed">
                        تتيح بوابة ولي الأمر متابعة سجل حضور الابن، درجات الامتحانات، ومناسبات الكنيسة للقراءة فقط باستخدام الفصل ورقم الهاتف أو كود الكارنيه المعتمد من المدرسة.
                    </p>
                </section>

                <div className="text-center text-xs font-bold text-[#6E5329] pt-2 flex items-center justify-center gap-1.5">
                    <Church size={14} className="text-[#C8942E]" />
                    <span>{TENANT_CONFIG.APP_NAME} — {TENANT_CONFIG.CHURCH_NAME}</span>
                </div>
            </main>
        </div>
    );
}
