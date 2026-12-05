// src/components/ChildPhotoPicker.jsx
// Dual-choice Student Photo Picker: Native Camera ("التقاط بالكاميرا") OR Photo Gallery ("اختيار من المعرض")
// Supports desktop live webcam modal fallback with guaranteed track.stop() cleanup (0 Emojis)

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Camera,
    ImagePlus,
    Loader2,
    RefreshCw,
    Trash2,
    User,
    X
} from 'lucide-react';
import { beginActiveUpload, endActiveUpload } from '../db/syncState';

function isTouchOrMobileDevice() {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    const ua = String(navigator.userAgent || '');
    const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
    const hasCoarsePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    return isMobileUa || (hasCoarsePointer && navigator.maxTouchPoints > 0);
}

export default function ChildPhotoPicker({
    photoUrl = '',
    altText = 'صورة المخدوم',
    isUploading = false,
    onFileSelected,
    onClear = null,
    variant = 'full', // 'full' | 'compact'
    avatarBorderClass = '',
    avatarBgClass = ''
}) {
    const cameraInputRef = useRef(null);
    const galleryInputRef = useRef(null);
    const videoRef = useRef(null);
    const streamRef = useRef(null);
    const retryTimerRef = useRef(null);

    const [showChoiceSheet, setShowChoiceSheet] = useState(false);
    const [showWebcamModal, setShowWebcamModal] = useState(false);
    const [webcamError, setWebcamError] = useState('');
    const [facingMode, setFacingMode] = useState('environment');
    const [isStartingCamera, setIsStartingCamera] = useState(false);
    const [imgLoadState, setImgLoadState] = useState(() => ({
        url: photoUrl,
        error: false,
        retryCount: 0,
        cacheBustToken: 0
    }));

    const isSamePhotoState = imgLoadState.url === photoUrl;
    const imgError = isSamePhotoState ? imgLoadState.error : false;
    const retryCount = isSamePhotoState ? imgLoadState.retryCount : 0;
    const cacheBustToken = isSamePhotoState ? imgLoadState.cacheBustToken : 0;

    const isHttpPhoto = typeof photoUrl === 'string' && /^https?:\/\//i.test(photoUrl.trim());
    const displayPhotoUrl = (() => {
        if (!photoUrl) return '';
        if (!isHttpPhoto || cacheBustToken === 0) return photoUrl;
        const cleanUrl = photoUrl.trim();
        const separator = cleanUrl.includes('?') ? '&' : '?';
        return `${cleanUrl}${separator}_retry=${cacheBustToken}`;
    })();

    useEffect(() => {
        if (retryTimerRef.current) {
            clearTimeout(retryTimerRef.current);
            retryTimerRef.current = null;
        }
        return () => {
            if (retryTimerRef.current) {
                clearTimeout(retryTimerRef.current);
                retryTimerRef.current = null;
            }
        };
    }, [photoUrl]);

    const handleImgError = useCallback(() => {
        if (isHttpPhoto && retryCount < 1) {
            if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
            retryTimerRef.current = setTimeout(() => {
                retryTimerRef.current = null;
                setImgLoadState((prev) => ({
                    url: photoUrl,
                    error: false,
                    retryCount: prev.url === photoUrl ? prev.retryCount + 1 : 1,
                    cacheBustToken: Date.now()
                }));
            }, 1500);
            return;
        }
        setImgLoadState((prev) => ({
            url: photoUrl,
            error: true,
            retryCount: prev.url === photoUrl ? prev.retryCount : 0,
            cacheBustToken: prev.url === photoUrl ? prev.cacheBustToken : 0
        }));
    }, [isHttpPhoto, photoUrl, retryCount]);

    const handleManualRetry = useCallback((e) => {
        if (e) e.stopPropagation();
        if (!photoUrl) return;
        if (retryTimerRef.current) {
            clearTimeout(retryTimerRef.current);
            retryTimerRef.current = null;
        }
        setImgLoadState({
            url: photoUrl,
            error: false,
            retryCount: 0,
            cacheBustToken: Date.now()
        });
    }, [photoUrl]);

    const stopWebcamStream = useCallback(() => {
        if (streamRef.current) {
            try {
                streamRef.current.getTracks().forEach((track) => {
                    try {
                        track.stop();
                    } catch (_e) {
                        // Ignore track stop errors
                    }
                });
            } catch (_e) {
                // Ignore stream cleanup errors
            }
            streamRef.current = null;
        }
        if (videoRef.current) {
            try {
                videoRef.current.srcObject = null;
            } catch (_e) {
                // Ignore video detach errors
            }
        }
    }, []);

    // Always release webcam hardware tracks on unmount
    useEffect(() => {
        return () => {
            stopWebcamStream();
        };
    }, [stopWebcamStream]);

    const startDesktopWebcam = useCallback(async (preferredFacing = 'environment') => {
        if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
            cameraInputRef.current?.click();
            return;
        }

        stopWebcamStream();
        setWebcamError('');
        setIsStartingCamera(true);
        setShowWebcamModal(true);

        const tryConstraints = [
            { video: { facingMode: { ideal: preferredFacing }, width: { ideal: 1080 }, height: { ideal: 1080 } }, audio: false },
            { video: { facingMode: 'user' }, audio: false },
            { video: true, audio: false }
        ];

        let acquiredStream = null;
        for (const constraints of tryConstraints) {
            try {
                acquiredStream = await navigator.mediaDevices.getUserMedia(constraints);
                if (acquiredStream) break;
            } catch (_err) {
                // Try next fallback constraint
            }
        }

        setIsStartingCamera(false);

        if (!acquiredStream) {
            setWebcamError('تعذر تشغيل الكاميرا على هذا الجهاز أو تم رفض الإذن. يمكنك الاختيار من المعرض بدلاً من ذلك.');
            return;
        }

        streamRef.current = acquiredStream;
        requestAnimationFrame(() => {
            if (videoRef.current && streamRef.current) {
                videoRef.current.srcObject = streamRef.current;
                videoRef.current.play().catch(() => {});
            }
        });
    }, [stopWebcamStream]);

    const closeWebcamModal = useCallback(() => {
        stopWebcamStream();
        setShowWebcamModal(false);
        setWebcamError('');
        setIsStartingCamera(false);
    }, [stopWebcamStream]);

    const handleFileInputChange = async (e) => {
        const file = e.target.files?.[0];
        // Reset input value so selecting or retaking back-to-back always triggers onChange
        e.target.value = '';
        setShowChoiceSheet(false);
        if (file && typeof onFileSelected === 'function') {
            beginActiveUpload();
            try {
                await onFileSelected(file);
            } finally {
                endActiveUpload();
            }
        }
    };

    const handleCameraAction = () => {
        if (isUploading) return;
        setShowChoiceSheet(false);
        if (isTouchOrMobileDevice()) {
            cameraInputRef.current?.click();
        } else {
            void startDesktopWebcam(facingMode);
        }
    };

    const handleGalleryAction = () => {
        if (isUploading) return;
        setShowChoiceSheet(false);
        galleryInputRef.current?.click();
    };

    const handleSwitchCamera = () => {
        const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
        setFacingMode(nextFacing);
        void startDesktopWebcam(nextFacing);
    };

    const handleCaptureFrame = () => {
        const video = videoRef.current;
        if (!video || !video.videoWidth || !video.videoHeight) return;

        const canvas = document.createElement('canvas');
        const size = Math.min(video.videoWidth, video.videoHeight);
        const sx = Math.floor((video.videoWidth - size) / 2);
        const sy = Math.floor((video.videoHeight - size) / 2);
        const outDim = Math.min(size, 1080);

        canvas.width = outDim;
        canvas.height = outDim;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.drawImage(video, sx, sy, size, size, 0, 0, outDim, outDim);
        beginActiveUpload();
        canvas.toBlob(
            async (blob) => {
                try {
                    closeWebcamModal();
                    if (!blob || typeof onFileSelected !== 'function') return;
                    const capturedFile = new File([blob], `student-photo-${Date.now()}.jpg`, {
                        type: 'image/jpeg'
                    });
                    await onFileSelected(capturedFile);
                } finally {
                    endActiveUpload();
                }
            },
            'image/jpeg',
            0.9
        );
    };

    const hiddenInputs = (
        <>
            {/* Dedicated Camera Input WITH capture="environment" for instant mobile camera */}
            <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={handleFileInputChange}
                disabled={isUploading}
                aria-hidden="true"
                tabIndex={-1}
            />
            {/* Dedicated Gallery Input STRICTLY WITHOUT capture attribute */}
            <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={handleFileInputChange}
                disabled={isUploading}
                aria-hidden="true"
                tabIndex={-1}
            />
        </>
    );

    const webcamModalPortal =
        showWebcamModal && typeof document !== 'undefined'
            ? createPortal(
                  <div
                      className="fixed inset-0 z-[10050] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
                      dir="rtl"
                      onClick={closeWebcamModal}
                  >
                      <div
                          className="w-full max-w-md rounded-3xl bg-[#FFFDF9] border-2 border-[#C8942E]/60 shadow-2xl overflow-hidden animate-card-enter"
                          onClick={(e) => e.stopPropagation()}
                      >
                          <div
                              className="px-5 py-4 text-white flex items-center justify-between gap-2"
                              style={{ background: 'linear-gradient(135deg, #162447 0%, #1F3463 70%, #8C621E 100%)' }}
                          >
                              <div className="flex items-center gap-2 min-w-0">
                                  <span className="w-8 h-8 rounded-xl bg-white/15 border border-amber-300/40 text-amber-200 flex items-center justify-center shrink-0">
                                      <Camera size={16} />
                                  </span>
                                  <h3 className="font-black text-sm text-[#FCE9B8] truncate">
                                      التقاط صورة المخدوم بالكاميرا
                                  </h3>
                              </div>
                              <button
                                  type="button"
                                  onClick={closeWebcamModal}
                                  aria-label="إغلاق الكاميرا"
                                  className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white cursor-pointer shrink-0"
                              >
                                  <X size={16} />
                              </button>
                          </div>

                          <div className="p-4 space-y-4">
                              <div className="relative aspect-square w-full max-w-xs mx-auto rounded-3xl overflow-hidden bg-[#162447] border-2 border-[#C8942E]/50 shadow-inner flex items-center justify-center">
                                  {isStartingCamera ? (
                                      <div className="flex flex-col items-center gap-2 text-amber-200">
                                          <Loader2 size={28} className="animate-spin" />
                                          <span className="text-xs font-black">جاري تشغيل الكاميرا...</span>
                                      </div>
                                  ) : webcamError ? (
                                      <div className="p-5 text-center space-y-3">
                                          <Camera size={32} className="text-amber-300 mx-auto opacity-80" />
                                          <p className="text-xs font-bold text-amber-100 leading-relaxed">
                                              {webcamError}
                                          </p>
                                          <button
                                              type="button"
                                              onClick={() => {
                                                  closeWebcamModal();
                                                  galleryInputRef.current?.click();
                                              }}
                                              className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#162447] text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                                          >
                                              <ImagePlus size={14} />
                                              <span>اختيار من المعرض</span>
                                          </button>
                                      </div>
                                  ) : (
                                      <>
                                          <video
                                              ref={videoRef}
                                              autoPlay
                                              playsInline
                                              muted
                                              className="w-full h-full object-cover"
                                          />
                                          <div className="pointer-events-none absolute inset-4 rounded-full border-2 border-dashed border-amber-300/70" />
                                      </>
                                  )}
                              </div>

                              <div className="flex items-center justify-center gap-2.5">
                                  {!webcamError && (
                                      <>
                                          <button
                                              type="button"
                                              disabled={isStartingCamera}
                                              onClick={handleCaptureFrame}
                                              className="flex-1 py-3 px-4 rounded-2xl bg-[#1B2A59] hover:bg-[#142047] text-[#F4D078] font-black text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-md cursor-pointer disabled:opacity-50"
                                          >
                                              <Camera size={16} />
                                              <span>التقاط الصورة</span>
                                          </button>
                                          <button
                                              type="button"
                                              disabled={isStartingCamera}
                                              onClick={handleSwitchCamera}
                                              title="تبديل الكاميرا"
                                              aria-label="تبديل الكاميرا"
                                              className="py-3 px-3.5 rounded-2xl bg-[#FAF4E8] hover:bg-[#EFE0C2] text-[#1B2A59] border border-[#DFC48F] inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                                          >
                                              <RefreshCw size={16} />
                                          </button>
                                      </>
                                  )}
                                  <button
                                      type="button"
                                      onClick={closeWebcamModal}
                                      className="py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs sm:text-sm cursor-pointer"
                                  >
                                      إلغاء
                                  </button>
                              </div>
                          </div>
                      </div>
                  </div>,
                  document.body
              )
            : null;

    const choiceSheetPortal =
        showChoiceSheet && typeof document !== 'undefined'
            ? createPortal(
                  <div
                      className="fixed inset-0 z-[10040] bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-3 sm:p-4"
                      dir="rtl"
                      onClick={() => setShowChoiceSheet(false)}
                  >
                      <div
                          className="w-full max-w-sm rounded-3xl bg-[#FFFDF9] border-2 border-[#C8942E]/50 shadow-2xl p-5 space-y-3.5 animate-card-enter"
                          onClick={(e) => e.stopPropagation()}
                      >
                          <div className="flex items-center justify-between gap-2">
                              <h3 className="font-black text-sm text-[#1B2A59]">
                                  تحديث صورة المخدوم
                              </h3>
                              <button
                                  type="button"
                                  onClick={() => setShowChoiceSheet(false)}
                                  aria-label="إغلاق"
                                  className="w-8 h-8 rounded-full bg-[#FAF4E8] text-[#5E5242] hover:bg-[#EFE0C2] flex items-center justify-center cursor-pointer"
                              >
                                  <X size={15} />
                              </button>
                          </div>

                          <div className="grid grid-cols-1 gap-2.5">
                              <button
                                  type="button"
                                  disabled={isUploading}
                                  onClick={handleCameraAction}
                                  className="w-full py-3.5 px-4 rounded-2xl bg-[#1B2A59] hover:bg-[#142047] text-[#F4D078] font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
                              >
                                  <Camera size={17} />
                                  <span>التقاط بالكاميرا</span>
                              </button>
                              <button
                                  type="button"
                                  disabled={isUploading}
                                  onClick={handleGalleryAction}
                                  className="w-full py-3.5 px-4 rounded-2xl bg-[#FAF4E8] hover:bg-[#EFE0C2] text-[#1B2A59] border border-[#C8942E]/60 font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                              >
                                  <ImagePlus size={17} className="text-[#9A6E1C]" />
                                  <span>اختيار من المعرض</span>
                              </button>
                              {photoUrl && imgError && (
                                  <button
                                      type="button"
                                      disabled={isUploading}
                                      onClick={() => {
                                          setShowChoiceSheet(false);
                                          handleManualRetry();
                                      }}
                                      className="w-full py-2.5 px-4 rounded-2xl bg-amber-50 hover:bg-amber-100 text-[#1B2A59] border border-amber-300 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                                  >
                                      <RefreshCw size={14} />
                                      <span>إعادة تحميل الصورة</span>
                                  </button>
                              )}
                              {photoUrl && typeof onClear === 'function' && (
                                  <button
                                      type="button"
                                      disabled={isUploading}
                                      onClick={() => {
                                          setShowChoiceSheet(false);
                                          onClear();
                                      }}
                                      className="w-full py-2.5 px-4 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                                  >
                                      <Trash2 size={14} />
                                      <span>حذف الصورة الحالية</span>
                                  </button>
                              )}
                          </div>
                      </div>
                  </div>,
                  document.body
              )
            : null;

    if (variant === 'compact') {
        return (
            <>
                {hiddenInputs}
                <div className="relative group shrink-0">
                    <button
                        type="button"
                        disabled={isUploading}
                        onClick={() => setShowChoiceSheet(true)}
                        title="تغيير صورة المخدوم (كاميرا أو معرض)"
                        aria-label="تغيير صورة المخدوم"
                        className="relative block cursor-pointer focus:outline-none disabled:cursor-wait"
                    >
                        <div
                            className={`w-20 h-20 rounded-full flex items-center justify-center shadow-inner overflow-hidden border-4 ${avatarBgClass || 'bg-[#EFF3FA] text-[#1B2A59]'} ${avatarBorderClass || 'border-white'}`}
                        >
                            {isUploading ? (
                                <Loader2 className="animate-spin text-[#1B2A59]" size={24} />
                            ) : displayPhotoUrl && !imgError ? (
                                <img
                                    key={`${photoUrl || 'placeholder'}-${cacheBustToken}`}
                                    src={displayPhotoUrl}
                                    className="w-full h-full object-cover"
                                    alt={altText}
                                    onError={handleImgError}
                                />
                            ) : (
                                <User size={34} />
                            )}
                        </div>
                        <span className="absolute bottom-0 right-0 bg-[#1B2A59] hover:bg-[#243875] text-[#F4D078] p-1.5 rounded-full shadow-md border-2 border-white transition-transform group-hover:scale-105">
                            <Camera size={14} />
                        </span>
                    </button>
                    {photoUrl && imgError && !isUploading && (
                        <button
                            type="button"
                            onClick={handleManualRetry}
                            title="إعادة تحميل الصورة"
                            aria-label="إعادة تحميل الصورة"
                            className="absolute -top-1 -left-1 bg-amber-500 hover:bg-amber-600 text-white p-1.5 rounded-full shadow-md border-2 border-white cursor-pointer"
                        >
                            <RefreshCw size={12} />
                        </button>
                    )}
                </div>
                {choiceSheetPortal}
                {webcamModalPortal}
            </>
        );
    }

    return (
        <div className="flex flex-col items-center gap-3 bg-[#FFFDF7] border border-[#C8942E]/35 rounded-3xl p-4 sm:p-5 shadow-xs">
            {hiddenInputs}

            <button
                type="button"
                disabled={isUploading}
                onClick={() => setShowChoiceSheet(true)}
                aria-label="خيارات صورة المخدوم"
                className="relative cursor-pointer group focus:outline-none disabled:cursor-wait"
            >
                <div className="w-28 h-28 rounded-full bg-[#FAF4E8] ring-4 ring-[#C8942E]/30 border-2 border-[#C8942E]/60 shadow-lg flex items-center justify-center overflow-hidden transition-transform group-hover:scale-[1.03]">
                    {isUploading ? (
                        <div className="flex flex-col items-center text-[#1B2A59]">
                            <Loader2 className="animate-spin mb-1" size={26} />
                            <span className="text-[10px] font-black">جاري الرفع</span>
                        </div>
                    ) : displayPhotoUrl && !imgError ? (
                        <img
                            key={`${photoUrl || 'placeholder'}-${cacheBustToken}`}
                            src={displayPhotoUrl}
                            alt={altText}
                            onError={handleImgError}
                            className="w-full h-full object-cover"
                        />
                    ) : (
                        <User className="text-[#9E7628]" size={40} />
                    )}
                </div>
                <span className="absolute -bottom-1 -left-1 w-9 h-9 rounded-full bg-[#1B2A59] text-[#F4D078] border-2 border-[#FFFDF7] shadow-md flex items-center justify-center group-hover:bg-[#8C621E] group-hover:text-white transition-colors">
                    <Camera size={16} />
                </span>
            </button>

            {photoUrl && imgError && !isUploading && (
                <button
                    type="button"
                    onClick={handleManualRetry}
                    className="text-[11px] font-black text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300 px-3 py-1.5 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                    <RefreshCw size={12} />
                    <span>تعذر تحميل الصورة — اضغط لإعادة المحاولة</span>
                </button>
            )}

            <p className="text-xs font-black text-[#5E5242] text-center leading-relaxed">
                صورة المخدوم — اختر من المعرض أو التقط صورة مباشرة
            </p>

            <div className="grid grid-cols-2 gap-2.5 w-full max-w-sm">
                <button
                    type="button"
                    disabled={isUploading}
                    onClick={handleCameraAction}
                    className="py-2.5 px-3 rounded-2xl bg-[#1B2A59] hover:bg-[#142047] text-[#F4D078] text-xs font-black inline-flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                    <Camera size={15} className="shrink-0" />
                    <span>التقاط بالكاميرا</span>
                </button>
                <button
                    type="button"
                    disabled={isUploading}
                    onClick={handleGalleryAction}
                    className="py-2.5 px-3 rounded-2xl bg-[#FAF4E8] hover:bg-[#EFE0C2] text-[#1B2A59] border border-[#C8942E]/65 text-xs font-black inline-flex items-center justify-center gap-1.5 shadow-2xs active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                    <ImagePlus size={15} className="shrink-0 text-[#9A6E1C]" />
                    <span>اختيار من المعرض</span>
                </button>
            </div>

            {photoUrl && typeof onClear === 'function' && (
                <button
                    type="button"
                    disabled={isUploading}
                    onClick={onClear}
                    className="text-[11px] font-black text-rose-700 hover:text-rose-800 hover:bg-rose-50 px-3 py-1 rounded-xl inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                >
                    <Trash2 size={12} />
                    <span>حذف الصورة</span>
                </button>
            )}

            {choiceSheetPortal}
            {webcamModalPortal}
        </div>
    );
}
