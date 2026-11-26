# خطة الترقية الشاملة لتطبيق كينونيا (`Koinonia`) — معيار `avabarsom`

> **القاعدة الذهبية:** صفر كتابات على بيانات المخدومين الحية في Firestore، وتجميد كامل لأكواد المطبعة داخل `print-reference/`.

---

## المرحلة 1: إنهاء خطأ عدّ الأشباح (`701` مقابل العدد الحقيقي) — ✅ مكتملة
- [x] إنشاء الفلتر الموحّد `src/utils/activeChildrenFilter.js` (`getActiveValidChildren` و`isActiveChildRecord` و`extractConfiguredSyncKeySet`) لاستبعاد `deleted` و`isDeleted` و`mergedIntoCode` و`mergedInto` و`status === 'deleted'` والسجلات اليتيمة خارج الفصول المعتمدة مع إزالة التكرار حسب `id` بالأحدث `updatedAt`.
- [x] تعميم `getActiveValidChildren` على كافة الصفحات والمكونات: `Dashboard.jsx`، `MasterDashboard.jsx`، `Home.jsx`، `ExcelExporter.jsx`، `Attendance.jsx`، `Visitation.jsx`، `SmartAlertsCard.jsx`، `InfoDirectory.jsx`، `ExamsManager.jsx`، `QrCardGenerator.jsx`.
- [x] إضافة التنظيف التلقائي المحلي (`Auto-Prune`) داخل `src/db/sync.js` لمسح السجلات الشبحية واليتيمة غير المعدَّلة (`!isDirty`) من كاش Dexie المحلي تلقائياً أثناء المزامنة دون المساس بأي سجل محلي غير مرفوع أو كتابة أي شيء في Firestore.

---

## المرحلة 2: تقسيم التطبيق إلى نسختين مستقلتين (`staff` + `parent`) — ✅ مكتملة
- [x] **النسخة 1 (`staff` — `dist-staff`)**: `npm run build:staff` (`VITE_APP_EDITION=staff`) — تطبيق الإدارة والأب الكاهن وأمين الخدمة والخدام (`مدرسة كينونيا • الإدارة والخدام` / `كينونيا - الخدام`).
- [x] **النسخة 2 (`parent` — `dist-parent`)**: `npm run build:parent` (`VITE_APP_EDITION=parent`) — بوابة ولي الأمر المستقلة (`مدرسة كينونيا • ولي الأمر` / `كينونيا - ولي الأمر`) مع عزل تام للمسارات (`/`، `/parent-login`، `/parent-dashboard`، `/privacy-policy`) وتحويل أي محاولة دخول لمسار إداري إلى `/`.
- [x] ترقية `ParentLogin.jsx` (دعم التحويل التلقائي لـ `mergedIntoCode` + رقم الهاتف أو كود الكارنيه) و`ParentDashboard.jsx` (الحضور متعدد الجلسات بلا غيابات وهمية، درجات الامتحانات، إعلانات المدرسة، وكارت QR) وإضافة `PrivacyPolicy.jsx`.
- [x] إعداد `package.json` (`build:staff`، `build:parent`، `build:all-editions`)، `vite.config.js`، `src/config/tenantConfig.js`، و`vercel.json`.

---

## المرحلة 3: الترقية البصرية الكاملة بمعيار `avabarsom` + `0 Emojis` + أيقونات 97% للنسختين — ✅ مكتملة
- [x] إزالة كافة الأزرار والنوافذ المؤقتة والملفات الميتة بالكامل.
- [x] توحيد الأسطح العاجية الدافئة (`#FAF7F0` / `#FFFDF9`) والهوية القبطية الملكية (`#1B2A59` كحلي ملكي + `#C8942E`/`#D97706` ذهبي دافئ) عبر `index.html`، `src/index.css`، `Login.jsx`، `Home.jsx`، `Dashboard.jsx`، `MasterDashboard.jsx`، `Attendance.jsx`، `Visitation.jsx`، `ExamsManager.jsx`، `ServantsFollowUp.jsx`، `SystemAdmin.jsx`، `ParentLogin.jsx`، `ParentDashboard.jsx`، `BottomNav.jsx`، و`Footer.jsx`.
- [x] التأكد الآلي من **`ZERO_EMOJI_HITS === 0`** عبر كامل `src/`.
- [x] بناء وتشغيل `scripts/generate_koinonia_assets.py` لتوليد أيقونات 97% مقصوصة بشفافية زوايا كاملة (`Alpha = 0`) لكل من `public/editions/staff/` (`74.1 KB` / `17.6 KB`) و`public/editions/parent/` (`73.2 KB` / `17.5 KB`) بوسم `?v=3` و`"purpose": "any"` فقط (صفر `maskable`).

---

## المرحلة 4: الاختبارات والبناء المزدوج والتحقق عبر Chrome — ✅ مكتملة
- [x] تشغيل `npm run test:data-integrity`: نجاح **8 / 8 اختبارات** (`0 fail`) شاملةً اختبار منع تضخم الأشباح (`701` -> العدد الحقيقي) وتجميد المطبعة و`0 Emojis` والنسختين.
- [x] تشغيل `npm run build:all-editions`: بناء **`dist-staff`** (`3.19s`) و**`dist-parent`** (`3.11s`) بـ **0 أخطاء و0 تحذيرات**.
- [x] التحقق الفعلي عبر Headless Chrome (`390×844` موبايل):
  - حقن `701` سجل مختلط (`200` نشط + `501` شبح/محذوف/مكرر) -> أظهر كل من `#/dashboard` و`#/master-dashboard` الرقم الدقيق **`200`** (`120` ولاد، `80` بنات) مع **`overflowX: false`** وصفر أخطاء.
  - فحص `dist-parent` -> فتح مباشرةً على `بوابة ولي الأمر والمخدوم` وحظر جميع مسارات الإدارة (`#/admin`، `#/dashboard`، `#/master-dashboard`، `#/attendance`، `#/login`) وأعاد توجيهها إلى `#/`.
- [ ] انتظار معاينتك المحلية وموافقتك قبل `git push` / النشر على Vercel.
