import React from 'react'
import ReactDOM from 'react-dom/client'
// استخدمنا HashRouter عشان زرار الرجوع في الموبايل ميعملش شاشة بيضا
import { HashRouter as Router } from 'react-router-dom'
import App from './App.jsx'
import './index.css'
import { registerSW } from 'virtual:pwa-register'
import { getSyncState, subscribeSyncState } from './db/syncState'

// تفعيل التحديث التلقائي الفوري لـ Service Worker لمنع تقديم نسخ JS كاش قديمة
registerSW({ immediate: true });

// Automatic PWA Service Worker update refresh for installed standalone mobile apps
// Upload-safe: delays reload until all active photo uploads/saves finish
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let swRefreshing = false;
  let pendingSwReload = false;
  let unsubscribePendingReload = null;
  let settleTimer = null;

  const executeSwReload = () => {
    if (swRefreshing) return;
    if (getSyncState().activeUploadCount > 0) return;
    swRefreshing = true;
    pendingSwReload = false;
    if (unsubscribePendingReload) {
      unsubscribePendingReload();
      unsubscribePendingReload = null;
    }
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
    window.location.reload();
  };

  const scheduleUploadSafeReload = () => {
    if (swRefreshing) return;
    if (getSyncState().activeUploadCount <= 0) {
      executeSwReload();
      return;
    }

    pendingSwReload = true;
    if (!unsubscribePendingReload) {
      unsubscribePendingReload = subscribeSyncState(() => {
        if (!pendingSwReload || swRefreshing) return;
        if (getSyncState().activeUploadCount === 0) {
          if (settleTimer) clearTimeout(settleTimer);
          settleTimer = setTimeout(() => {
            settleTimer = null;
            if (pendingSwReload && !swRefreshing && getSyncState().activeUploadCount === 0) {
              executeSwReload();
            }
          }, 500);
        } else if (settleTimer) {
          clearTimeout(settleTimer);
          settleTimer = null;
        }
      });
    }
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    scheduleUploadSafeReload();
  });

  let lastUpdateCheckAt = 0;
  const checkForSwUpdate = () => {
    if (getSyncState().activeUploadCount > 0) return;
    const now = Date.now();
    if (now - lastUpdateCheckAt < 60_000) return;
    lastUpdateCheckAt = now;
    navigator.serviceWorker.getRegistration().then((reg) => {
      if (reg && typeof reg.update === 'function') {
        reg.update().catch(() => {});
      }
    }).catch(() => {});
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkForSwUpdate();
    }
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Router>
      <App />
    </Router>
  </React.StrictMode>,
)
