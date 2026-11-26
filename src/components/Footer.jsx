import React from 'react';
import { Heart, Sparkles, Star, BookOpen } from 'lucide-react';

export default function Footer() {
    return (
        <footer className="relative pb-28 pt-12 text-center flex flex-col items-center justify-center overflow-hidden animate-in fade-in duration-700" dir="rtl">
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-72 h-72 bg-[#1B2A59]/10 rounded-full blur-[80px] pointer-events-none" />
            <div className="absolute top-0 right-10 w-32 h-32 bg-[#C8942E]/15 rounded-full blur-[60px] pointer-events-none" />

            <div className="relative z-10 max-w-md mx-auto px-4 sm:px-6 flex flex-col items-center gap-6 w-full">
                {/* Coptic Royal Verse Card */}
                <div className="group relative w-full cursor-default">
                    <div className="relative bg-linear-to-br from-[#1B2A59] via-[#15224A] to-[#111C3D] p-6 md:p-7 rounded-3xl border border-[#C8942E]/40 shadow-2xl shadow-[#1B2A59]/25 flex flex-col items-center text-center transition-transform duration-300 group-hover:scale-[1.01]">
                        <Sparkles className="absolute top-4 right-4 text-[#F7E8C1] w-4 h-4 opacity-80" />
                        <Star className="absolute bottom-4 left-4 text-[#C8942E] w-4 h-4 opacity-80" />

                        <div className="bg-[#C8942E]/20 p-3 rounded-full mb-3 border border-[#C8942E]/40 text-[#F7E8C1]">
                            <BookOpen size={22} />
                        </div>

                        <p className="font-amiri font-bold text-base md:text-lg text-[#FFFDF7] leading-loose mt-1">
                            "فَلاَ نَفْشَلْ فِي عَمَلِ الْخَيْرِ لأَنَّنَا سَنَحْصُدُ فِي وَقْتِهِ إِنْ كُنَّا لاَ نَكِلُّ."
                        </p>

                        <div className="mt-4 px-4 py-1 bg-white/10 rounded-full border border-[#C8942E]/30">
                            <p className="text-[11px] font-bold text-[#F7E8C1] tracking-wider">(غلاطية 6: 9)</p>
                        </div>
                    </div>
                </div>

                {/* Credits Pill */}
                <div className="w-fit max-w-[95vw] mx-auto">
                    <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs font-bold text-[#F7E8C1] bg-[#1B2A59] px-5 py-3 rounded-full border border-[#C8942E]/35 shadow-lg">
                        <span>تم التطوير بكل حب</span>
                        <Heart size={14} className="text-rose-400 fill-rose-400 shrink-0" />
                        <span>بواسطة</span>
                        <span className="text-[#F7E8C1] font-black tracking-wide px-1">
                            أ. أرساني (Zika)
                        </span>
                        <span className="text-slate-300/80" dir="ltr">2026</span>
                    </div>
                </div>
            </div>
        </footer>
    );
}
