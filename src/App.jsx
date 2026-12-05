import React, { useState, useEffect, Suspense, lazy, Component } from 'react';
import useNetworkStatus from './hooks/useNetworkStatus';
import useChildrenRealtimeSync from './hooks/useChildrenRealtimeSync';
import { Routes, Route, useLocation, Navigate } from 'react-router-dom';
import { isParentEdition, isStaffEdition } from './config/tenantConfig';
import { isStrictAdminSession } from './utils/adminAuth';

const IS_PARENT_BUILD = import.meta.env.VITE_APP_EDITION === 'parent';

const ParentLogin = lazy(() => import('./pages/ParentLogin'));
const ParentDashboard = lazy(() => import('./pages/ParentDashboard'));
const PrivacyPolicy = lazy(() => import('./pages/PrivacyPolicy'));

const Home = IS_PARENT_BUILD ? null : lazy(() => import('./pages/Home'));
const Dashboard = IS_PARENT_BUILD ? null : lazy(() => import('./pages/Dashboard'));
const ChildProfile = IS_PARENT_BUILD ? null : lazy(() => import('./pages/ChildProfile'));
const ChildInfo = IS_PARENT_BUILD ? null : lazy(() => import('./pages/ChildInfo'));
const Attendance = IS_PARENT_BUILD ? null : lazy(() => import('./pages/Attendance'));
const Visitation = IS_PARENT_BUILD ? null : lazy(() => import('./pages/Visitation'));
const ExamsManager = IS_PARENT_BUILD ? null : lazy(() => import('./pages/ExamsManager'));
const InfoDirectory = IS_PARENT_BUILD ? null : lazy(() => import('./pages/InfoDirectory'));
const ChurchHierarchy = IS_PARENT_BUILD ? null : lazy(() => import('./pages/ChurchHierarchy'));
const Login = IS_PARENT_BUILD ? null : lazy(() => import('./pages/Login'));
const SignUp = IS_PARENT_BUILD ? null : lazy(() => import('./pages/SignUp'));
const SystemAdmin = IS_PARENT_BUILD ? null : lazy(() => import('./pages/SystemAdmin'));
const PdfViewer = IS_PARENT_BUILD ? null : lazy(() => import('./pages/PdfViewer'));
const QrAttendance = IS_PARENT_BUILD ? null : lazy(() => import('./pages/QrAttendance'));
const QrCardGenerator = IS_PARENT_BUILD ? null : lazy(() => import('./pages/QrCardGenerator'));
const MasterDashboard = IS_PARENT_BUILD ? null : lazy(() => import('./pages/MasterDashboard'));
const ServantsFollowUp = IS_PARENT_BUILD ? null : lazy(() => import('./pages/ServantsFollowUp'));
const ServantsMonthlyReport = IS_PARENT_BUILD ? null : lazy(() => import('./pages/ServantsMonthlyReport'));
const ServantsClassHub = IS_PARENT_BUILD ? null : lazy(() => import('./pages/ServantsClassHub'));
const ServantSelfCheckIn = IS_PARENT_BUILD ? null : lazy(() => import('./pages/ServantSelfCheckIn'));

import BottomNav from './components/BottomNav';
import Footer from './components/Footer';
import ScrollToTop from './components/ScrollToTop';
import BackButtonHandler from './components/BackButtonHandler';
import NotificationManager from './components/NotificationManager';
import GlobalSyncBadge from './components/GlobalSyncBadge';
import { doc, getDoc, getDocFromServer } from 'firebase/firestore';
import { firestore } from './db/firebase';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';
import { Download, AlertTriangle, Rocket, ArrowRight, RotateCcw } from 'lucide-react';

const CalendarPage = IS_PARENT_BUILD ? null : lazy(() => import('./pages/CalendarPage'));
const AddEventPage = IS_PARENT_BUILD ? null : lazy(() => import('./pages/AddEventPage'));
const EventDetailsPage = IS_PARENT_BUILD ? null : lazy(() => import('./pages/EventDetailsPage'));

const CURRENT_APP_VERSION = '1.4';

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    console.error('[AppErrorBoundary] UI render error caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen coptic-cream-surface flex items-center justify-center p-6 text-center" dir="rtl">
          <div className="coptic-card rounded-[2rem] max-w-md w-full p-7 shadow-xl border border-amber-300/60">
            <div className="w-16 h-16 rounded-2xl bg-amber-100/80 text-amber-800 border border-amber-300 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle size={32} />
            </div>
            <h2 className="text-xl font-black text-[#1B2A59] mb-2">تعذر عرض الصفحة مؤقتاً</h2>
            <p className="text-sm font-bold text-[#6E5329] leading-relaxed mb-5">
              يمكنك إعادة المحاولة أو العودة إلى الشاشة الرئيسية دون فقدان أي بيانات.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false });
                  window.location.hash = '#/';
                  window.location.reload();
                }}
                className="inline-flex items-center gap-2 bg-[#1B2A59] hover:bg-[#142047] text-[#F9E7B6] px-5 py-2.5 rounded-xl font-black text-xs shadow-md transition-all cursor-pointer"
              >
                <RotateCcw size={15} /> إعادة تحميل التطبيق
              </button>
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false });
                  window.location.hash = '#/';
                }}
                className="inline-flex items-center gap-2 bg-amber-50 hover:bg-amber-100 text-[#1B2A59] border border-amber-300 px-4 py-2.5 rounded-xl font-black text-xs transition-all cursor-pointer"
              >
                <ArrowRight size={15} /> الصفحة الرئيسية
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function UpdateChecker({ children }) {
  const [needsUpdate, setNeedsUpdate] = useState(false);
  const [downloadLink, setDownloadLink] = useState('');

  useEffect(() => {
    const checkVersionAndNotify = async () => {
      try {
        if (Capacitor.isNativePlatform()) {
          await LocalNotifications.requestPermissions();
        }

        const hasSeenWelcome = localStorage.getItem('hasSeenWelcome');
        const lastSavedVersion = localStorage.getItem('lastSavedVersion');

        if (!hasSeenWelcome) {
          if (Capacitor.isNativePlatform()) {
            await LocalNotifications.schedule({
              notifications: [{
                title: 'أهلاً بك في الخدمة',
                body: 'نورت التطبيق يا مخدوم، ربنا يبارك تعب محبتك.',
                id: 1,
                schedule: { at: new Date(Date.now() + 3000) },
                smallIcon: 'ic_launcher'
              }]
            });
          }
          localStorage.setItem('hasSeenWelcome', 'true');
        } else if (lastSavedVersion && lastSavedVersion !== CURRENT_APP_VERSION) {
          if (Capacitor.isNativePlatform()) {
            await LocalNotifications.schedule({
              notifications: [{
                title: 'تم التحديث بنجاح',
                body: `أنت الآن تعمل بأحدث نسخة من التطبيق (${CURRENT_APP_VERSION}).`,
                id: 2,
                schedule: { at: new Date(Date.now() + 2000) },
                smallIcon: 'ic_launcher'
              }]
            });
          }
        }

        localStorage.setItem('lastSavedVersion', CURRENT_APP_VERSION);

        const isNewVersionAvailable = (currentV, latestV) => {
          if (!latestV) return false;
          const currParts = currentV.split('.').map(Number);
          const latestParts = latestV.split('.').map(Number);
          for (let i = 0; i < Math.max(currParts.length, latestParts.length); i++) {
            const curr = currParts[i] || 0;
            const latest = latestParts[i] || 0;
            if (latest > curr) return true;
            if (latest < curr) return false;
          }
          return false;
        };

        const docRef = doc(firestore, 'System', 'AppConfig');
        let docSnap;
        try {
          docSnap = await getDocFromServer(docRef);
        } catch {
          docSnap = await getDoc(docRef);
        }

        if (docSnap.exists()) {
          const data = docSnap.data();
          if (isNewVersionAvailable(CURRENT_APP_VERSION, data.latestVersion)) {
            setDownloadLink(data.updateLink || '');
            setNeedsUpdate(true);

            if (Capacitor.isNativePlatform()) {
              await LocalNotifications.schedule({
                notifications: [{
                  title: 'تحديث جديد متاح',
                  body: 'تتوفر نسخة جديدة هامة، يرجى التحديث لمتابعة الخدمة.',
                  id: 3,
                  schedule: { at: new Date(Date.now() + 1000) },
                  smallIcon: 'ic_launcher'
                }]
              });
            }
          }
        }
      } catch (error) {
        console.log('Offline or error checking updates:', error);
      }
    };

    checkVersionAndNotify();
  }, []);

  if (needsUpdate) {
    return (
      <div className="fixed inset-0 z-[99999] bg-[#111C3D] flex items-center justify-center p-4 font-sans text-center" dir="rtl">
        <div className="coptic-card p-8 rounded-[2.5rem] shadow-2xl max-w-sm w-full relative z-[100000]">
          <div className="w-24 h-24 bg-rose-50 text-rose-600 rounded-full flex items-center justify-center mx-auto mb-6 relative">
            <div className="absolute inset-0 bg-rose-400 rounded-full animate-ping opacity-20" />
            <AlertTriangle size={48} strokeWidth={1.5} />
          </div>
          <h2 className="text-2xl font-black text-[#1B2A59] mb-3 flex justify-center items-center gap-2">
            تحديث هام جداً <Rocket className="text-[#C8942E]" size={24} />
          </h2>
          <p className="text-sm font-bold text-[#6E5329] mb-8 leading-relaxed">
            لضمان سرعة التطبيق وأمان بيانات المخدومين، يتوفر تحديث جديد. اضغط أدناه للتحميل والتثبيت (لن تُمسح بياناتك).
          </p>
          <a
            href={downloadLink}
            target="_blank"
            rel="noreferrer"
            className="w-full bg-linear-to-r from-[#1B2A59] to-[#253875] text-[#F7E8C1] py-4 rounded-xl font-black shadow-lg hover:scale-[1.02] active:scale-95 flex justify-center items-center gap-2 transition-all"
          >
            <Download size={20} /> تحميل التحديث الآن
          </a>
        </div>
      </div>
    );
  }

  return children;
}

function ServantProtectedRoute({ children }) {
  const isAuthenticated = !!localStorage.getItem('currentSyncKey');
  return isAuthenticated ? children : <Navigate to="/login" replace />;
}

function AdminOnlyRoute({ children }) {
  if (isParentEdition()) return <Navigate to="/" replace />;
  if (!localStorage.getItem('currentSyncKey')) return <Navigate to="/login" replace />;
  if (!isStrictAdminSession()) return <Navigate to="/" replace />;
  return children;
}

function ParentProtectedRoute({ children }) {
  const isParentAuthenticated = !!localStorage.getItem('parentChildId');
  return isParentAuthenticated ? children : <Navigate to="/parent-login" replace />;
}

function ParentEntryRedirect() {
  const isParentAuthenticated = !!localStorage.getItem('parentChildId');
  return isParentAuthenticated ? <Navigate to="/parent-dashboard" replace /> : <ParentLogin />;
}

function StaffAppShell() {
  const location = useLocation();
  const staffOnly = isStaffEdition();

  useNetworkStatus();
  useChildrenRealtimeSync();

  const isAuthenticated = !!localStorage.getItem('currentSyncKey');

  const hideBottomNavPages = [
    '/dashboard', '/login', '/signup', '/admin', '/admin/servants-hub', '/pdf-viewer', '/master-dashboard', '/info-directory',
    '/calendar', '/add-event', '/parent-login', '/parent-dashboard', '/privacy-policy', '/qr-attendance', '/generate-cards'
  ];
  const isEventDetailsPage = location.pathname.startsWith('/event/');

  const showBottomNav = isAuthenticated && !hideBottomNavPages.includes(location.pathname) && !isEventDetailsPage;
  const showFooter = isAuthenticated && location.pathname === '/';

  const isSuperAdminImpersonating = localStorage.getItem('isSuperAdminImpersonating') === 'true';
  const assignedOsra = localStorage.getItem('assignedOsra') || 'الأسرة المحددة';

  const handleExitImpersonation = () => {
    const masterKey = localStorage.getItem('masterSyncKey');
    if (masterKey) {
      localStorage.setItem('currentSyncKey', masterKey);
      localStorage.removeItem('isSuperAdminImpersonating');
      localStorage.removeItem('masterSyncKey');
      localStorage.removeItem('assignedOsra');
      window.location.href = '/';
    }
  };

  return (
    <UpdateChecker>
      <BackButtonHandler />
      <NotificationManager />
      <ScrollToTop />
      <GlobalSyncBadge />

      {isSuperAdminImpersonating && (
        <div className="bg-linear-to-r from-red-700 to-red-900 text-white p-3 shadow-lg flex flex-col sm:flex-row items-center justify-between gap-3 z-[9999] relative" dir="rtl">
          <div className="flex items-center gap-2 font-black text-sm text-center sm:text-right">
            <AlertTriangle size={18} className="text-amber-300 shrink-0" />
            <span>أنت الآن تتصفح بيانات ({assignedOsra}) بصلاحية خادم</span>
          </div>
          <button onClick={handleExitImpersonation} className="bg-white text-red-700 px-4 py-1.5 rounded-full text-xs font-black shadow-md hover:bg-red-50 transition-colors shrink-0 inline-flex items-center gap-1.5 cursor-pointer">
            <ArrowRight size={14} />
            <span>إنهاء التصفح والعودة للوحة الكاهن</span>
          </button>
        </div>
      )}

      <AppErrorBoundary key={location.pathname}>
        <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-[#FAF7F0]"><div className="w-10 h-10 border-4 border-[#1B2A59] border-t-[#C8942E] rounded-full animate-spin" /></div>}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<SignUp />} />
            <Route path="/privacy-policy" element={<PrivacyPolicy />} />

            {/* Staff & Leadership Protected Routes */}
            <Route path="/" element={<ServantProtectedRoute><Home /></ServantProtectedRoute>} />
            <Route path="/attendance" element={<ServantProtectedRoute><Attendance /></ServantProtectedRoute>} />
            <Route path="/visitation" element={<ServantProtectedRoute><Visitation /></ServantProtectedRoute>} />
            <Route path="/exams" element={<ServantProtectedRoute><ExamsManager /></ServantProtectedRoute>} />
            <Route path="/info-directory" element={<ServantProtectedRoute><InfoDirectory /></ServantProtectedRoute>} />

            <Route path="/dashboard" element={<ServantProtectedRoute><Dashboard /></ServantProtectedRoute>} />
            <Route path="/servant-checkin" element={<ServantProtectedRoute><ServantSelfCheckIn /></ServantProtectedRoute>} />
            <Route path="/profile/:id" element={<ServantProtectedRoute><ChildProfile /></ServantProtectedRoute>} />
            <Route path="/child-profile/:id" element={<ServantProtectedRoute><ChildProfile /></ServantProtectedRoute>} />
            <Route path="/info/:id" element={<ServantProtectedRoute><ChildInfo /></ServantProtectedRoute>} />

            <Route path="/hierarchy" element={<ServantProtectedRoute><ChurchHierarchy /></ServantProtectedRoute>} />
            <Route path="/admin" element={<ServantProtectedRoute><SystemAdmin /></ServantProtectedRoute>} />
            <Route path="/admin/servants-hub" element={<AdminOnlyRoute><ServantsClassHub /></AdminOnlyRoute>} />
            <Route path="/admin/servants-followup" element={<AdminOnlyRoute><ServantsFollowUp /></AdminOnlyRoute>} />
            <Route path="/admin/servants-report" element={<AdminOnlyRoute><ServantsMonthlyReport /></AdminOnlyRoute>} />

            <Route path="/calendar" element={<ServantProtectedRoute><CalendarPage /></ServantProtectedRoute>} />
            <Route path="/add-event" element={<ServantProtectedRoute><AddEventPage /></ServantProtectedRoute>} />
            <Route path="/event/:id" element={<ServantProtectedRoute><EventDetailsPage /></ServantProtectedRoute>} />

            <Route path="/qr-attendance" element={<ServantProtectedRoute><QrAttendance /></ServantProtectedRoute>} />
            <Route path="/generate-cards" element={<ServantProtectedRoute><QrCardGenerator /></ServantProtectedRoute>} />
            <Route path="/master-dashboard" element={<ServantProtectedRoute><MasterDashboard /></ServantProtectedRoute>} />
            <Route path="/pdf-viewer" element={<PdfViewer />} />

            {/* Parent routes: available in unified dev/all mode, cleanly redirected in standalone staff build */}
            <Route
              path="/parent-login"
              element={staffOnly ? <Navigate to={isAuthenticated ? '/' : '/login'} replace /> : <ParentLogin />}
            />
            <Route
              path="/parent-dashboard"
              element={staffOnly ? <Navigate to={isAuthenticated ? '/' : '/login'} replace /> : <ParentProtectedRoute><ParentDashboard /></ParentProtectedRoute>}
            />

            <Route path="*" element={<Navigate to={isAuthenticated ? '/' : '/login'} replace />} />
          </Routes>
        </Suspense>
      </AppErrorBoundary>

      {showFooter && <Footer />}
      {showBottomNav && <BottomNav />}
    </UpdateChecker>
  );
}

function ParentEditionShell() {
  const location = useLocation();

  return (
    <>
      <ScrollToTop />
      <AppErrorBoundary key={location.pathname}>
        <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-[#FAF7F0]"><div className="w-10 h-10 border-4 border-[#0284C7] border-t-[#C8942E] rounded-full animate-spin" /></div>}>
          <Routes>
            <Route path="/" element={<ParentEntryRedirect />} />
            <Route path="/parent-login" element={<ParentEntryRedirect />} />
            <Route path="/parent-dashboard" element={<ParentProtectedRoute><ParentDashboard /></ParentProtectedRoute>} />
            <Route path="/privacy-policy" element={<PrivacyPolicy />} />
            {/* Strictly block all staff/admin/master/attendance/dashboard routes in Parent Edition */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </AppErrorBoundary>
    </>
  );
}

function App() {
  if (IS_PARENT_BUILD || isParentEdition()) {
    return <ParentEditionShell />;
  }
  return <StaffAppShell />;
}

export default App;
