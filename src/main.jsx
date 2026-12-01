import React from 'react'
import ReactDOM from 'react-dom/client'
// استخدمنا HashRouter عشان زرار الرجوع في الموبايل ميعملش شاشة بيضا
import { HashRouter as Router } from 'react-router-dom'
import App from './App.jsx'
import './index.css'
import { registerSW } from 'virtual:pwa-register'

// تفعيل التحديث التلقائي الفوري لـ Service Worker لمنع تقديم نسخ JS كاش قديمة
registerSW({ immediate: true });

// Automatic PWA Service Worker update refresh for installed standalone mobile apps
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let swRefreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swRefreshing) return;
    swRefreshing = true;
    window.location.reload();
  });

  let lastUpdateCheckAt = 0;
  const checkForSwUpdate = () => {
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
