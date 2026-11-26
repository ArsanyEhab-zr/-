# التقرير الجنائي الشامل وخطة التطوير المرحلية — تطبيق كينونيا (`Koinonia`)
> **المرحلة 1 (Read-Only Forensic Audit — ZERO writes to live Firestore or `src/`)**  
> **المرجع القياسي (Read-Only Benchmark):** `avabarsom` (`/home/arsany/Desktop/الانبا برسوم العريان/bobNarsom`)  
> **القاعدة الذهبية (Print-Shop Freeze):** ممنوع نهائياً إعادة توليد أو تعديل `id` / `code` / `qrCode` أو فصل أي مخدوم نشط تم إرساله للمطبعة داخل `print-reference/`.

---

## 📊 ملخص تنفيذي للأرقام الحقيقية من الفحص المباشر (Firestore + `print-reference/`)

| المؤشر | القيمة المقاسة (فحص مباشر Read-Only) |
|---|---|
| عدد ملفات المطبعة داخل `print-reference/` | **14 ملف إكسل** (`230` سجل مطبوع — `0` أكواد مكررة داخل ملفات المطبعة) |
| عدد الفصول المسجلة في `System/mainConfig` | **15 فصل** (`36` خادم/خادمة) — الفصل الـ15 غير الموجود له ملف مطبعة هو `1066` (`فصل المرتل داود`، به `3` مخدومين نشطين) |
| إجمالي مستندات المخدومين في Firestore | **280 مستند** (`235` نشط + `45` محذوف ناعم `isDeleted: true`، `0` فشل فك تشفير) |
| مطابقة أكواد المطبعة مع Firestore | **229** موجود ونشط في فصله الصحيح، **1** محذوف بالكامل عبر 8 فصول (`2026-B-0gr1` — جاستن كيرلس فوزي رفلة)، **0** أكواد مفقودة من السحابة |
| حالة الصور في Firestore (كل المستندات) | `207` رابط Cloudinary raw، `6` روابط `c_thumb` مشوهة، `2` Base64، **`65` فارغ** (منها `52` صفاً في ملفات المطبعة بدون صورة) |
| أزواج مكررة (كود بصورة + كود بدون صورة لنفس الطفل) | **6 أزواج مكتشفة بدقة** (5 داخل نفس الفصل + 1 بين فصلين) + **6 أكواد مكررة محذوفة** في `1066` |
| مخدومون نشطون في Firestore خارج ملفات المطبعة الـ14 | **6 مخدومين** (`3` في `1066` المرتل داود، `2` في `7985` الأنبا بيشوي، `1` في `8093` أناسيمون) |
| عدد الإيموجي داخل `src/` | **808 إيموجي** موزعة على **51 ملف** (المطلوب: `0` إيموجي واستبدالها بأيقونات `lucide-react`) |
| حجم أيقونات الـ PWA في `public/` | **5 نسخ متطابقة بحجم 1.71 MB لكل ملف** (`1271×1238` غير مربعة — إهدار ~8.55 MB في كل تثبيت PWA) |

---

## 🏛️ الركيزة 1: قفل مرجع المطبعة (`print-reference/`) وإنقاذ الصور عبر الأكواد

### الوضع الحالي المكتشف في `print-reference/`
- المجلد `print-reference/` موجود في جذر المشروع ومُضاف بالفعل في `.gitignore` (السطر 25).
- يحتوي على 14 ملف إكسل بصيغتين للأعمدة:
  - **6 ملفات كاملة (28 عموداً):** `الانبا شنودة.xlsx` (27)، `الست دميانة.xlsx` (2)، `الملاك ميخائيل.xlsx` (20)، `فصل الانبا باخوميوس.xlsx` (13)، `فيرينا.xlsx` (6)، `مارافيم السرياني.xlsx` (25). الكود فيها في عمودي `كود المخدوم` و`م`.
  - **8 ملفات مختصرة (4 أعمدة: `م`، `الاسم`، `رابط الصورة المرفوعة`، `بيانات الـ QR`):** `فصل اربسيما.xlsx` (12)، `فصل الام ساره.xlsx` (10)، `فصل الانبا بيشوي.xlsx` (28)، `فصل الانبا كاراس.xlsx` (28)، `فصل الشهيد زكريا.xlsx` (18)، `فصل الشهيدة رفقه.xlsx` (15)، `فصل الملاك غبريال (2).xlsx` (18)، `فصل اناسيمون.xlsx` (8). الكود الرسمي فيها في عمود `م` و`بيانات الـ QR` (`KHD:...`).

### حالات التضارب وإنقاذ الصور عبر الأكواد المكتشفة (تحتاج موافقة صريحة في Dry-Run بالمرحلة 2)
1. **تكرار بين فصلين (`Cross-Class Duplicate` مع صورة جاهزة للإنقاذ):**
   - **`جاستن كيرلس فوزي رفلة`**:
     - الكود `2026-B-tfxj` في `3145` (`فصل الانبا كاراس`) نشط **بدون صورة**.
     - الكود `2026-B-0gr1` في `1425` (`فصل الشهيد زكريا`) محذوف ناعماً ومبعثر في 8 فصول (بسبب قفزات نقل `1425 -> 8495 -> 9005 -> 8495`) **ويمتلك صورة صالحة على Cloudinary (`HTTP 200`)**: `uucd4t5oivg8gp2tw9iz.webp`.
2. **أزواج مكررة داخل نفس ملف المطبعة (`Same-Class Pairs` — أحدهما بصورة والآخر بدون صورة):**
   - `فصل الانبا بيشوي (7985)`: `2026-B-2bac` ("مارك ميشيل" — بدون صورة) ⟷ `2026-B-B515` ("مارك ميشيل ماهر فهمي" — بصورة).
   - `فصل الانبا كاراس (3145)`: `2026-B-jc8b` ("مينا ماجد رافت" — بدون صورة) ⟷ `2026-B-6djj` ("مينا ماجد رافت حكيم" — بصورة).
   - `فصل الانبا كاراس (3145)`: `2026-B-ra73` ("يوسف مينا جبره عياد" — بدون صورة) ⟷ `2026-B-eka7` ("يوسف مينا جبره" — بصورة).
   - `فصل الانبا كاراس (3145)`: `2026-B-flzs` ("كارلوس ابانوب حليم صدقي" — بدون صورة) ⟷ `2026-B-ubmf` ("كارلوس ابانوب حليم صدقى شنودة" — بصورة).
   - `فصل الانبا كاراس (3145)`: `2026-B-ib3l` ("جاستن ماجد ماهر" — بدون صورة) ⟷ `2026-B-ivby` ("جاستن ماجد ماهر فوزي" — بصورة).
3. **أكواد مكررة محذوفة في `1066` (`فصل المرتل داود`) مقابل أكواد مطبعة نشطة:**
   - `2026-B-25hx` → `2026-B-5su5` (`2935`) | `2026-B-hkq7` → `2026-B-cp83` (`2935`) | `2026-B-2yh3` → `2026-B-511y` (`3145`) | `2026-B-qsqa` → `2026-B-6djj` (`3145`) | `2026-B-kvoz` → `2026-B-jlj7` (`6775`) | `2026-B-aiay` → `2026-B-41em` (`7985`).

### التصميم المستهدف للمرحلة 2
- كتابة سكربت `scripts/reconcile_print_reference.mjs` يدعم وضع `--dry-run` (افتراضي إلزامي) و`--apply` (فقط بعد مراجعة تقرير الـ Dry-Run):
  - يقفل `id` / `cloudId` / `qrId` / `syncKey` لكل مخدوم طبقاً لـ `print-reference/` بدون توليد أي كود جديد.
  - ينسخ `profilePic` الصالحة إلى السجل المطبوع (مع الحفاظ على الكودين في `aliasIds` إذا طُبع كلا الكارنيهين، أو أرشفة السجل الزائد بـ `isDeleted: true, deleted: true, mergedIntoCode: officialCode` حسب اعتمادك).
  - تعطيل `runLocalIdMigration()` و`runCloudIdMigration()` و`ensureCleanChildId()` عن تغيير أي `id` موجود إطلاقاً.

---

## 🏛️ الركيزة 2: التشخيص الجنائي لأسباب تلف/ضياع الصور ("الصور كلها بايظة")

تم تحديد **6 أسباب جذرية مترابطة** في الكود والبيانات الحية:

1. **خطأ الكتابة غير المشفرة في [`repairAllExistingImages`](file:///home/arsany/Desktop/kenonia/src/utils/imageUtils.js#L808-L811):**
   - عند ضغط زر `"🛠️ إصلاح وضبط جميع الصور الحالية (1:1)"`، كان الكود يكتب `{ profilePic: finalUrl, updatedAt: now }` كحقول علوية مكشوفة في Firestore **دون تحديث الحقل المشفر `payload`**.
   - وعند المزامنة، تقوم [`processCloudDoc`](file:///home/arsany/Desktop/kenonia/src/db/sync.js#L237-L259) بفك تشفير `rawData.payload` وتتجاهل `rawData.profilePic` العلوي، بينما تأخذ `rawData.updatedAt` الأحدث! النتيجة: الأجهزة تستقبل توقيتاً أحدث مع **الصورة القديمة أو الفارغة** وتعيد الكتابة فوق الصورة المصلحة!
2. **ضغط مفرط مدمّر للجودة قبل الرفع لـ Cloudinary ([`uploadImageToCloudinary`](file:///home/arsany/Desktop/kenonia/src/utils/cloudinary.js#L44) + [`cropAndNormalizeAvatar`](file:///home/arsany/Desktop/kenonia/src/utils/imageUtils.js#L294-L533)):**
   - كل صورة يرفعها الخادم يتم قصها وضغطها مسبقاً إلى `350×350` وبحد أقصى `<30,000` حرف (النتيجة الفعلية في Cloudinary: صور **4–6 KB فقط** شديدة البكسلة كما تأكدنا بفحص العينات المحمّلة!) قبل رفعها أصلاً إلى Cloudinary!
   - الأسوأ: `repairAllExistingImages` يعمل بـ `forceRepair = true` افتراضياً، فيعيد قص وضغط الصور السليمة مرة ثانية باستخدام ماسح لون بشرة بدائي (`imageUtils.js:375-466`) يقص الوجوه بشكل خاطئ.
3. **تسميم كاش الـ Service Worker في [`vite.config.js`](file:///home/arsany/Desktop/kenonia/vite.config.js#L46-L58):**
   - إعداد Workbox يستخدم `handler: 'CacheFirst'` مع `cacheableResponse: { statuses: [0, 200] }` لروابط `res.cloudinary.com` لمدة 30 يوماً. أي استجابة فاشلة أو `opaque` (كود `0`) أثناء ضعف الشبكة على الموبايل تُحفظ في الكاش 30 يوماً وتظهر مكسورة دائماً!
4. **وجود 6 مستندات في Firestore ما زالت تحتوي روابط `c_thumb,g_face,w_400,h_400`:**
   - (`2026-B-CED9` في `4095`/`7985`، `2026-B-43gj` و`2026-B-4iij` في `8495`/`1066`).
5. **تشتت أسماء حقول صور الخدام:**
   - `SignUp.jsx:60` و`SystemAdmin.jsx:401` و`ServantSelfCheckIn.jsx:164` تعتمد على `profileImage` فقط، بينما `ServantProfile.jsx:172-174` تكتب 3 حقول (`photoURL`, `profilePic`, `profileImage`)، و`imageUtils.js:818` تكتب `profilePic` فقط.
6. **تعديل الصور كأثر جانبي أثناء تصدير الإكسل (`ExcelExporter.jsx:51` و`Dashboard.jsx:584`):**
   - استدعاء `ensureExcelSafeImage(child.profilePic, { id, table: 'children' })` أثناء التصدير يعدل `db.children` ويرفع `isDirty: true`!
   - إضافة لوجود `<img src="/logo.png">` مكسور في `Home.jsx:366` (الملف غير موجود في `public/`).

### الحل المعتمد للمرحلة 2
- حذف `repairAllExistingImages` وتوقف الضغط التدميري قبل Cloudinary: الرفع إلى Cloudinary بدقة نظيفة (`800×800`, quality `0.85` JPEG/WebP) وتخزين الرابط المباشر النظيف `https://res.cloudinary.com/.../v.../id.webp`، مع الاحتفاظ بـ Base64 مضغوط فقط كـ Fallback مؤقت أوفلاين يُرقّى تلقائياً إلى Cloudinary عند عودة الاتصال (على غرار `upgradeDataUriToCloudinary` في `bobNarsom`).
- تعديل `vite.config.js` إلى `StaleWhileRevalidate` وحذف `0` من `cacheableResponse` (أو استخدام `statuses: [200]` مع `crossOrigin` نظيف) وتحديث اسم الكاش لإبطال أي صور فاسدة مخزنة مسبقاً.
- تنظيف روابط `c_thumb` الستة إلى الروابط الأصلية `getRawCloudinaryUrl`، وتوحيد عرض صور المخدومين والخدام بـ `onError={handleImageError}` ومكوّن `Avatar` موحد.

---

## 🏛️ الركيزة 3: التشخيص الجنائي للترحيل التلقائي للفصول ("مخدومين اترحلت من فصل لفصل")

تم رصد **6 مسارات برمجية** سببت الترحيل الصامت أو بعثرة المخدومين بين الفصول (وظهر أثرها الفعلي في Firestore: مثل الطفل `2026-B-0gr1` المبعثر بـ `movedTo` في 8 فصول، و19 سجل نقل في `1066`):

1. **[`useChildrenRealtimeSync.js:174-183`](file:///home/arsany/Desktop/kenonia/src/hooks/useChildrenRealtimeSync.js#L174-L183):** إذا استقبل مستمع الوقت الفعلي مستند Tombstone من فصل آخر يحمل `movedTo` بـ `updatedAt` أحدث، يقوم **بتعديل `localChild.syncKey` صامتاً**!
2. **[`MasterDashboard.jsx:466-470`](file:///home/arsany/Desktop/kenonia/src/pages/MasterDashboard.jsx#L466-L470) → [`restoreAllHiddenChildren`](file:///home/arsany/Desktop/kenonia/src/db/sync.js#L2746-L3014):** يعمل تلقائياً في بداية كل جلسة متصفح، يعيد إحياء جميع السجلات المحذوفة (حتى التي حذفها الخدام يدوياً مثل 12 سجل `"Arsany Zika"` في `1066` و2 سجل `"ابانوب ثروت بولص"` في `2935`)، ويجبر `syncKey: best.syncKey` حسب أحدث `updatedAt` عبر كل الفصول!
3. **[`officialBoysRosters.js:759-779, 974-1027`](file:///home/arsany/Desktop/kenonia/src/utils/officialBoysRosters.js#L759-L779):** مطابقة غامضة بأسماء ثنائية/أحادية (`شنودة جرجس`، `روفائيو`، `يوسف مينا`) عبر كل الفصول ثم استدعاء `moveChildBetweenClasses()` تلقائياً!
4. **[`sync.js:957-965, 1332-1348, 1729-1742`](file:///home/arsany/Desktop/kenonia/src/db/sync.js#L1332-L1348):** عند أي مزامنة، إذا كان `appSettings` غير مكتمل أو تغيرت `classesToSync`، يعيد الكود كتابة `c.syncKey` محلياً ويرفعها كـ `isDirty: true`.
5. **[`ExcelImporter.jsx:148, 232-242`](file:///home/arsany/Desktop/kenonia/src/components/ExcelImporter.jsx#L232-L242):** عند استيراد شيت بدون عمود فصل، يفرض `fallbackSyncKey` (فصل الخادم الحالي) فينقل الطفل من فصله الأصلي إلى فصل الخادم المستورد!
6. **[`migration.js:28-289`](file:///home/arsany/Desktop/kenonia/src/db/migration.js#L28-L289) + [`idGenerator.js:151`](file:///home/arsany/Desktop/kenonia/src/utils/idGenerator.js#L151):** تشغيل تلقائي عند كل إقلاع ومزامنة يغيّر أي كود غير مطابق للـ Regex ويحذف المستند القديم (مع خطأ `new Date().getFullYear()` الذي يغير الكود مع تغيّر السنة!).

### الحل المعتمد للمرحلة 2
- تعطيل الترحيل التلقائي بالكامل في `useChildrenRealtimeSync.js` و`sync.js` (لا يتغير `syncKey` أبداً إلا عبر أداة النقل الإدارية الصريحة لـ Super Admin / الكاهن).
- إزالة التشغيل التلقائي لـ `restoreAllHiddenChildren` عند فتح `MasterDashboard.jsx`، وحذف `officialBoysRosters.js` و`OfficialRosterReconcilerModal.jsx`.
- تجميد `migration.js` عن تعديل أي `id` موجود نهائياً.

---

## 🏛️ الركيزة 4: إصلاح تصدير إكسيل نافذة الأب الكاهن (`ExcelExporter`)

### الأسباب الجذرية المكتشفة (أثبتتها ملفات `print-reference/` نفسها!)
1. **السبب الجذري لظهور كود الفصل الرقمي (`2935`، `6842`، `8495`...) بدلاً من اسم الفصل الحقيقي في عمود `الأسرة التابع لها`:**
   - في [`src/utils/nameUtils.js:227-279`](file:///home/arsany/Desktop/kenonia/src/utils/nameUtils.js#L227-L279)، دالة `getAllConfiguredOsras()` تبحث فقط في `settings.khedmas` و`settings.osras` **ونسيت تماماً البحث في `settings.services`**!
   - بينما `System/mainConfig` في كينونيا يخزن الفصول داخل **`services[].osras[]`**!
   - النتيجة: `getAllConfiguredOsras()` تعيد مصفوفة فارغة `[]`، فتقع `resolveChildClassInfo()` في الـ fallback وتطبع الكود الرقمي `2935` بدلاً من `"فصل الانبا شنودة"` و`"خدمة مدارس الأحد"` بدلاً من `"مدرسة كينونيا للشمامسة والألحان"`!
2. **سبب ظهور مخدومين محذوفين أو مكررين أو يتامى في إكسيل الأب الكاهن:**
   - `ExcelExporter.jsx:30` يفحص `!c.isDeleted` فقط (لا يفحص `c.deleted === true`، ولا يستبعد الـ `mergedInto`/`mergedIntoCode`، ولا يستبعد الأيتام ذوي `syncKey` غير صالح أو خارج الفصول المعتمدة، ولا يطبق `getCanonicalActiveChildren` الموحد كما في `bobNarsom`).
   - كما أن `ExcelExporter.jsx` يتجاهل الفلتر المختار في `MasterDashboard` (`selectedOsraKey`) ويحفظ الملف بدون خاصية RTL للورقة (`worksheet['!views'] = [{ rightToLeft: true }]`).
3. **ازدواجية وتضارب مصدّرات الإكسل:**
   - وجود مصدّرين منفصلين بأعمدة متعارضة (`src/components/ExcelExporter.jsx` بـ 22 عموداً بدون حضور، و`src/pages/Dashboard.jsx:541-640` بـ 28 عموداً)، وكلاهما يعدل Dexie عبر `ensureExcelSafeImage` أثناء التصدير!

### الحل المعتمد (على معيار `bobNarsom`)
- إصلاح `getAllConfiguredOsras()` لدعم `settings.services` + `settings.khedmas` + `settings.osras` فوراً.
- توحيد التصدير في [`ExcelExporter.jsx`](file:///home/arsany/Desktop/kenonia/src/components/ExcelExporter.jsx) (بدون أي كتابة على Dexie أثناء التصدير!) ليشمل:
  1. **فقط المخدومين النشطين الفعليين** عبر `getCanonicalActiveChildren` (استبعاد صارم لـ `isDeleted === true`، `deleted === true`، `mergedInto`/`mergedIntoCode`، والأيتام خارج الفصول المعتمدة).
  2. عمود صريح وبارز **`اسم الفصل`** (محلول من `child.syncKey` مقابل `System/mainConfig`) مع الأعمدة القياسية النظيفة RTL (`الكود`، `الاسم بالكامل`، `اسم الفصل`، `المرحلة/الخدمة`، `رقم التليفون`، `العنوان`، `تاريخ الميلاد` + شيت ثانٍ تفصيلي للحضور والغياب مثل `bobNarsom` مع `rightToLeft: true`).

---

## 🏛️ الركيزة 5: فحص المزامنة الشامل بين Firebase Firestore وDexie (كل الصفحات)

### الثغرات المكتشفة عبر صفحات التطبيق الـ26
1. **مؤشر المزامنة معطل بالكامل (`src/hooks/useSyncStatus.js:43`):** يستعلم جدولاً غير موجود `db.hymns.where('isDirty').equals(1)` فيُرجع `0` دائماً ويُظهر `BottomNav` علامة `"مباشر"` الخضراء حتى عند وجود تعديلات غير مرفوعة!
2. **ازدواج تشغيل `useNetworkStatus()` (`src/App.jsx:205` + `src/components/GlobalSyncBadge.jsx:5`):** يطلق مزامنتين متوازيتين عند كل فتح أو عودة للشبكة.
3. **ضياع التعديلات قبل انتهاء الـ debounce (2.5 ثانية):**
   - `ExcelImporter.jsx:285-297` يستدعي `triggerAutoSync()` ثم ينفذ `window.location.reload()` فوراً قبل الرفع!
   - `AddEventPage.jsx:58` و`EventDetailsPage.jsx:100` يستدعيان `triggerAutoSync()` ثم `navigate()` فوراً فيتدمر مؤقت الـ `useRef`!
4. **تسرب مفاتيح الصلاحيات الإدارية كـ `syncKey`:**
   - `Attendance.jsx:120` و`QrAttendance.jsx:112` يكتبان `syncKey: 'STAGE_ADMIN'`, و`ExamsManager.jsx:99,113` و`AddEventPage.jsx:44` يكتبان `syncKey: 'MASTER_ACCESS'`, و`sync.js:1549,1579,1607` يتجاهلها صمتاً فلا تصل السحابة أبداً!
5. **ثغرات الحضور والغياب (لا تطابق معيار `avabarsom`):**
   - **ليست 3 حالات محايدة حقيقية:** `Attendance.jsx:90-92` يحسب سجلات `status: 'absent'` و`'excused'` ضمن عداد الحاضرين! و`QrAttendance.jsx:90-93` يتجاهل مسح QR إذا كان للطفل سجل `absent` سابق، ولا يكتب حقل `status: 'present'` أصلاً! و`Home.jsx:270-278` يقرأ `child.last_service` فقط متجاهلاً جدول `db.attendance`.
   - **لا يدعم تعدد الجلسات الأسبوعية (`${sessionDate}_${childId}_${sessionId}`):** يعتمد فقط على `${date}_${childId}_${type}` دون `sessionId`/`sessionKey`، و`Attendance.jsx` يستخدم `toISOString().split('T')[0]` (خطأ التوقيت العالمي UTC بعد منتصف الليل).
   - **خطأ في سحب الغياب (`sync.js:1796-1797`):** يحذف `_collectionSyncKey` بالتفكيك ثم يقرأه في السطر التالي (`undefined`) فيسجّل الغياب تحت `MASTER_ACCESS`!
   - **سباق لحظي في الغياب (`useChildrenRealtimeSync.js:332-345, 369`):** لا يمر عبر طابور `snapshotQueueRef` ولا يقارن `updatedAt` ويكتب أرقام `id` أجنبية داخل جدول `++id`.
6. **تعارضات أخرى في الصفحات:**
   - `SmartAlertsCard.jsx:214-279`: يكتب `last_visited` كرقم `Date.now()` بدلاً من `YYYY-MM-DD`، ويكتب `id` نصي في جدول `++id`، ويستخدم `status: 'attended'` بدلاً من `'present'`.
   - `SystemAdmin.jsx:181`: `setDoc(doc(firestore, 'System', 'mainConfig'), { services, servants })` **بدون `{ merge: true }`** مما يمسح أي حقول أخرى على `mainConfig`.
   - `ServantSelfCheckIn.jsx:53-57` و`ServantsFollowUp.jsx:177-190`: `onSnapshot` يكتب فوق التعديلات الجارية في النموذج (stale closure)، و`ServantsFollowUp` يضرب Firestore مع كل حرف يُكتب بينما زر `"حفظ التقييم"` وهمي (`setTimeout`)!
   - `ServantProfile.jsx`: التعديلات أوفلاين على `db.servants` تُمسح تماماً عند المزامنة لأن `sync.js:1497` ينفذ `db.servants.clear()`!
   - `CalendarPage.jsx:206`: يفحص `event.isSynced` غير الموجود في الـ schema فتظهر كل الأحداث كـ "غير متزامنة".

### الحل المعتمد (على معيار `bobNarsom` — `churchDataEngine.js` + `childSync.js`)
- بناء محرك موحد للحقيقة الواحدة (`src/utils/churchDataEngine.js` + `src/db/childSync.js`) متوافق مع كينونيا (يحترم القاعدة الذهبية لعدم تغيير أي `id` مطبوع!).
- ترقية الحضور والغياب في `Attendance.jsx` و`QrAttendance.jsx` و`database.js` و`sync.js` إلى:
  - **3 حالات محايدة صريحة:** `لم يُسجل بعد` (`unmarked` / بدون سجل) | `حاضر` (`present`) | `غائب` (`absent`) (+ إمكانية `معتذر` إن لزم بدون خلطه بالحاضرين أبداً).
  - **مفتاح جلسة أسبوعية متعدد الجلسات:** `${sessionDate}_${childId}_${sessionId}` (مع توافق خلفي كامل مع السجلات التاريخية `${date}_${childId}_${type}` حتى لا يُفقد سجل حضور قديم واحد!).
  - توقيت محلي `getLocalDateString()` بدلاً من UTC.
- إصلاح `useSyncStatus.js`، إزالة ازدواج `useNetworkStatus`، إجبار `{ merge: true }` في `SystemAdmin.jsx`، إصلاح سحب الغياب (`_collectionSyncKey`)، وتوحيد `last_visited` و`status` في `SmartAlertsCard.jsx`.

---

## 🏛️ الركيزة 6: ترقية الواجهة إلى معيار `avabarsom` + تنظيف الزراير والنوافذ الميتة

### أ. قائمة الملفات والزراير والنوافذ الميتة/المؤقتة المقرر حذفها
1. **سكربتات ترقيع قديمة (تُحذف نهائياً):**
   - `fix_inputs.js`، `fix_inputs.cjs`، `fix_sync.py`، `scratch/fix_sync.py`، `src/cleanup.cjs`، `src/cleanup.py`
2. **صفحات ومكونات وملفات ميتة غير مستخدمة (تُحذف وتُزال مساراتها من `App.jsx`):**
   - `src/pages/QrScannerPoC.jsx` (مسار `/qr-scan` التجريبي)
   - `src/pages/TrackingDashboards.jsx` (مسار `/tracking-dashboards` المهجور)
   - `src/components/AddStudent.jsx`، `src/components/AttendanceCard.jsx`، `src/components/DataGrid.jsx`
   - `src/App.css`، `src/assets/react.svg`، `src/hooks/useRealtimeChildren.js`
   - `src/components/OfficialRosterReconcilerModal.jsx` و`src/utils/officialBoysRosters.js` (أداة الكشوفات المؤقتة قبل المطبعة)
   - مجلد `icons/` غير المستخدم في جذر المشروع، وملف `public/manifest.json` المكرر
3. **زراير ونوافذ طوارئ مكررة/مؤقتة في الواجهة (تُحذف وتُنظف):**
   - **`MasterDashboard.jsx`:**
     - حذف التشغيل التلقائي لـ `handleEmergencyFullRestore(true)` على الـ mount (`L466-470`).
     - حذف زر الطوارئ الأحمر `"🚑 استرجاع كل المخدومين والبيانات فوراً (إلغاء الحذف الخاطئ)"` (`L834-850`).
     - حذف زر ونافذة `"📋 مطابقة وتثبيت الكشوفات المعتمدة (فصول الأولاد)"` (`L853-859, L1758-1763`).
     - حذف زر `"🛠️ إصلاح وضبط جميع الصور الحالية (1:1)"` (`L1039-1052`).
     - حذف تكرار زر `"فحص واستعادة الداتا"` في الهيدر + تبسيط/استبدال النافذة الطارئة الضخمة (`L1440-1755`) بنافذة إدارة بيانات نظيفة ومقيدة لصلاحيات الأدمن فقط.
   - **`Dashboard.jsx`:** حذف زر `"🛠️ إصلاح وضبط جميع الصور الحالية (1:1)"` المكرر (`L842-851`) + إزالة `targetChildrenForAlerts` غير المستخدمة.
   - **`ServantsFollowUp.jsx`:** حذف الزر الوهمي `"حفظ التقييم"` (`setTimeout` الوهمي) واستبداله بحفظ حقيقي مع Debounce وحالة حفظ فعلية.
   - **`SmartAlertsCard.jsx:458`:** إصلاح الرابط المكسور `/child/${child.id}` إلى المسار الفعلي `/child-profile/${child.id}`.
   - **`Home.jsx:366`:** إصلاح مسار الشعار المكسور `/logo.png` إلى شعار كينونيا الحقيقي `/icon.png`.

### ب. ترقية التصميم والهوية البصرية إلى معيار `avabarsom`
- **الخطوط والـ HTML (`index.html` + `src/index.css`):**
  - تعديل `<html lang="ar" dir="rtl">` و`theme-color: #1B2A59`.
  - اعتماد منظومة خطوط `avabarsom` العربية الراقية (`El Messiri`، `Amiri`، `Aref Ruqaa`، `Reem Kufi`) عبر `<link rel="preconnect">` في `index.html`.
  - اعتماد لوحة الألوان القبطية الفاخرة من `bobNarsom/src/index.css`: Coptic Navy `#1B2A59`، Coptic Gold `#C8942E`، Parchment/Alabaster `#FAF3E3` → `#F3E7CE`، Ivory Cards `#FFFDF7`، مع `.coptic-card` و`.coptic-cream-input` و`.tactile-press` وتجاوب مثالي على الموبايل `360px–430px` (`overflow-x: hidden`).
- **تطهير تام من الإيموجي (`0 Emojis`):**
  - استبدال جميع الإيموجي الـ **808** عبر الـ **51 ملفاً** داخل `src/` بأيقونات `lucide-react` احترافية ونصوص عربية نظيفة، مع سكربت تحقق آلي يضمن `0 Emojis`.
- **أيقونات الـ PWA النظيفة (97% Cutout RGBA PNG):**
  - توليد أيقونات مربعة حقيقية من `assets/logo.png` (`pwa-192x192.png`، `pwa-512x512.png`، `apple-touch-icon.png` 180×180، `favicon.ico` متعدد المقاسات، `icon.png` 512×512) بقص دائري شفاف 97% (بدون مربعات سوداء ولا `maskable` shrinking) وتقليل الحجم الإجمالي من **8.55 MB** إلى أقل من **250 KB**، مع تنظيف `vite.config.js` من الأصول غير الموجودة (`image/osra.png`, `image/khedma.png`).

---

## 🏛️ الركيزة 7: خطة التحقق والأمان للمرحلة 2

1. **التحقق الجاف أولاً (`Dry-Run Gate`):**
   - تشغيل `node scripts/reconcile_print_reference.mjs --dry-run` لإخراج جدول مفصل لكل عملية:
     - `Old Code -> Official Print-Shop Code` لإنقاذ الصور والأرشفة الآمنة.
     - لا يتم تنفيذ `--apply` إلا بعد مراجعتك واعتمادك للقائمة.
2. **اختبارات سلامة البيانات والانضباط (`Automated Verification Suite`):**
   - اختبار `tests/data-integrity.mjs`: يتحقق من تطابق 100% لأكواد وفصول `print-reference/`، واختبار 3-State Attendance + Multi-Session Keys، واختبار فلترة `ExcelExporter` من المحذوفين والأيتام ووجود عمود `اسم الفصل` بالاسم العربي الصحيح.
   - فحص `0 Emojis` عبر كامل `src/` (`0` تطابقات).
   - فحص `npm run build` بـ **0 أخطاء** و**0 تحذيرات مكسورة** + فحص مقاسات وشفافية أيقونات الـ PWA في `public/`.
