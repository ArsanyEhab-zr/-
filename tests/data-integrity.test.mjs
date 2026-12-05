import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ensureCleanChildId, generateChildId } from '../src/utils/idGenerator.js';
import {
    getAllConfiguredOsras,
    resolveChildClassInfo,
    matchesArabicSearchQuery,
    buildEgyptContactLinks
} from '../src/utils/nameUtils.js';
import { getActiveValidChildren } from '../src/utils/activeChildrenFilter.js';
import {
    isLikelyImageFile,
    isHeicImageFile,
    resolveProtectedProfilePic,
    isValidPersistableImage
} from '../src/utils/imageUtils.js';
import {
    resetSyncState,
    setSyncState,
    computeIsUpToDate,
    getSyncBadgeSummary,
    beginActiveUpload,
    endActiveUpload
} from '../src/db/syncState.js';
import {
    mergeChildRecordsPreservingPhoto,
    isSystemOrAccidentalDelete,
    resolveCrossClassDuplicatesCore
} from '../src/utils/syncCore.js';
import { isStrictAdminSession } from '../src/utils/adminAuth.js';
import {
    getServiceWeekFriday,
    getAttendanceServiceWeekId
} from '../src/utils/serviceWeekUtils.js';
import {
    buildEndOfDayAttendanceReport,
    formatEndOfDayWhatsAppText
} from '../src/utils/attendanceReportUtils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function walkFiles(dir, exts, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walkFiles(full, exts, out);
        else if (exts.test(entry.name)) out.push(full);
    }
    return out;
}

test('Ghost Count Prevention (701 vs 216): getActiveValidChildren strictly excludes deleted, merged, orphan, and duplicate records', () => {
    const configuredClasses = [
        { name: 'فصل الانبا كاراس', syncKey: '3145' },
        { name: 'فصل المرتل داود', syncKey: '1066' }
    ];

    const dirtyDexieDump = [
        // 2 genuine active students
        { id: '2026-B-tfxj', name: 'جاستن كيرلس', syncKey: '3145', updatedAt: 1000, profilePic: 'https://res.cloudinary.com/demo/old.webp' },
        // Duplicate ID with newer updatedAt — MUST keep newest only
        { id: '2026-B-tfxj', name: 'جاستن كيرلس فوزي رفلة', syncKey: '3145', updatedAt: 5000, profilePic: 'https://res.cloudinary.com/demo/new.webp' },
        { id: '2026-B-dav1', name: 'مارك مينا', syncKey: '1066', updatedAt: 3000 },
        // Soft-deleted / archived / merged records — MUST be excluded
        { id: '2026-B-del1', name: 'محذوف 1', syncKey: '3145', isDeleted: true, updatedAt: 4000 },
        { id: '2026-B-del2', name: 'محذوف 2', syncKey: '3145', deleted: true, updatedAt: 4000 },
        { id: '2026-B-mrg1', name: 'مكرر مدمج 1', syncKey: '3145', mergedIntoCode: '2026-B-tfxj', updatedAt: 4000 },
        { id: '2026-B-mrg2', name: 'مكرر مدمج 2', syncKey: '3145', mergedInto: '2026-B-tfxj', updatedAt: 4000 },
        { id: '2026-B-stat', name: 'حالة محذوفة', syncKey: '3145', status: 'deleted', updatedAt: 4000 },
        // Orphaned ghost rows from legacy / dead / privileged syncKeys — MUST be excluded
        { id: 'legacy-701-1', name: 'شبح من فصل قديم', syncKey: 'DEAD_CLASS_2024', updatedAt: 9000 },
        { id: 'legacy-701-2', name: 'شبح أدمن', syncKey: 'MASTER_ACCESS', updatedAt: 9000 },
        { id: 'legacy-701-3', name: 'شبح بلا فصل', syncKey: '', updatedAt: 9000 },
        { id: '_placeholder', name: 'Placeholder', syncKey: '3145', isPlaceholder: true }
    ];

    const result = getActiveValidChildren(dirtyDexieDump, configuredClasses);
    assert.equal(result.length, 2, 'Only the 2 canonical active students in configured classes may be counted');
    const justin = result.find(c => c.id === '2026-B-tfxj');
    assert.equal(justin?.name, 'جاستن كيرلس فوزي رفلة', 'Newest updatedAt record must win ID deduplication');
    assert.equal(result.some(c => c.syncKey === 'DEAD_CLASS_2024'), false, 'Orphaned dead-class records must be excluded');
});

test('Auto-Prune Safety: sync.js prunes non-dirty local Dexie ghosts without touching dirty records', () => {
    const syncSrc = fs.readFileSync(path.join(ROOT, 'src/db/sync.js'), 'utf8');
    assert.ok(syncSrc.includes('Auto-Prune Ghost Local Dexie Records'), 'sync.js must auto-prune stale local class ghosts');
    assert.ok(syncSrc.includes('Auto-Prune Orphaned Local Dexie Records'), 'sync.js must auto-prune unconfigured local orphans');
    assert.ok(syncSrc.includes('extractConfiguredSyncKeySet'), 'sync.js must validate against configured class syncKeys');
});

test('Print-Shop Freeze: ensureCleanChildId never alters any existing ID and migration.js is frozen', () => {
    const frozenCodes = [
        '2026-B-tfxj',
        '2026-G-pi3s',
        '2026-B-q034',
        '1066-legacy-1',
        '  2026-B-0042  ',
        '987654321'
    ];
    for (const code of frozenCodes) {
        assert.equal(ensureCleanChildId(code, 'ولد'), code.trim());
    }
    const generated = generateChildId('بنت');
    assert.match(generated, /^\d{4}-G-[a-z0-9]{4}$/);

    const migSrc = fs.readFileSync(path.join(ROOT, 'src/db/migration.js'), 'utf8');
    assert.ok(!migSrc.includes('db.children.delete('), 'migration.js must never delete children');
    assert.ok(!migSrc.includes('writeBatch('), 'migration.js must never batch-rewrite Firestore IDs');
});

test('QR Alias Redirect: useQrScanner resolves mergedIntoCode and aliasIds', () => {
    const scannerSrc = fs.readFileSync(path.join(ROOT, 'src/hooks/useQrScanner.js'), 'utf8');
    assert.ok(scannerSrc.includes('mergedIntoCode'), 'useQrScanner must support mergedIntoCode redirect');
    assert.ok(scannerSrc.includes('aliasIds'), 'useQrScanner must support aliasIds lookup');
});

test('3-State Neutral Attendance & Multi-Session Composite Keys', () => {
    const attSrc = fs.readFileSync(path.join(ROOT, 'src/pages/Attendance.jsx'), 'utf8');
    const dbSrc = fs.readFileSync(path.join(ROOT, 'src/db/database.js'), 'utf8');
    const syncSrc = fs.readFileSync(path.join(ROOT, 'src/db/sync.js'), 'utf8');

    assert.ok(attSrc.includes('تحديد الباقي كغائب'), 'Attendance must provide manual bulk absent button');
    assert.ok(attSrc.includes('sessionId'), 'Attendance must store sessionId for multi-session support');
    assert.ok(dbSrc.includes('version(15)'), 'Dexie schema must be upgraded to v15');
    assert.ok(dbSrc.includes('sessionId, sessionKey'), 'Dexie v15 attendance must index sessionId, sessionKey');
    assert.ok(syncSrc.includes('sessionId'), 'sync.js must persist multi-session composite keys');
});

test('Class Resolution & Priest Excel Exporter: reads settings.services, read-only, excludes deleted/merged, outputs اسم الفصل', () => {
    const mockSettings = {
        services: [
            {
                name: 'مدرسة كينونيا - أولاد',
                osras: [
                    { name: 'فصل الانبا كاراس', syncKey: '3145', amin: 'أستاذ مينا' },
                    { name: 'فصل المرتل داود', syncKey: '1066', amin: 'أستاذ بيشوي' }
                ]
            }
        ]
    };

    const osras = getAllConfiguredOsras(mockSettings);
    assert.equal(osras.length, 2);
    assert.equal(resolveChildClassInfo('3145', mockSettings).osraName, 'فصل الانبا كاراس');

    const expSrc = fs.readFileSync(path.join(ROOT, 'src/components/ExcelExporter.jsx'), 'utf8');
    assert.ok(expSrc.includes("'اسم الفصل'") || expSrc.includes('"اسم الفصل"'), 'ExcelExporter must include اسم الفصل column');
    assert.ok(expSrc.includes('getActiveValidChildren'), 'ExcelExporter must use canonical getActiveValidChildren');
    assert.ok(!expSrc.includes('db.children.update(') && !expSrc.includes('db.children.put('), 'ExcelExporter must never mutate Dexie');
});

test('Strict 0 Emojis across entire src/ directory', () => {
    const emojiRe = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u2600-\u27BF\uFE0F\u200D]/gu;
    const files = walkFiles(path.join(ROOT, 'src'), /\.(js|jsx|ts|tsx|css)$/);
    const violations = [];
    for (const f of files) {
        const txt = fs.readFileSync(f, 'utf8');
        const hits = txt.match(emojiRe);
        if (hits && hits.length > 0) {
            violations.push(`${path.relative(ROOT, f)}: ${hits.length}`);
        }
    }
    assert.deepEqual(violations, [], `Expected ZERO_EMOJI_HITS === 0, found: ${violations.join(', ')}`);
});

test('Dual-Edition Split (staff & parent): scripts, 97% cutout icons, ?v=3, ZERO maskable', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    assert.ok(pkg.scripts['build:staff']?.includes('VITE_APP_EDITION=staff'));
    assert.ok(pkg.scripts['build:parent']?.includes('VITE_APP_EDITION=parent'));
    assert.ok(pkg.scripts['build:all-editions']);

    for (const ed of ['staff', 'parent']) {
        const p512 = fs.statSync(path.join(ROOT, `public/editions/${ed}/pwa-512x512.png`)).size;
        const p192 = fs.statSync(path.join(ROOT, `public/editions/${ed}/pwa-192x192.png`)).size;
        assert.ok(p512 < 150 * 1024, `${ed} pwa-512x512.png must be < 150 KB, got ${(p512 / 1024).toFixed(1)} KB`);
        assert.ok(p192 < 50 * 1024, `${ed} pwa-192x192.png must be < 50 KB, got ${(p192 / 1024).toFixed(1)} KB`);
        assert.ok(fs.existsSync(path.join(ROOT, `public/editions/${ed}/apple-touch-icon.png`)));
        assert.ok(fs.existsSync(path.join(ROOT, `public/editions/${ed}/favicon.ico`)));
        assert.ok(fs.existsSync(path.join(ROOT, `public/editions/${ed}/logo.png`)));
    }

    const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');
    assert.ok(viteCfg.includes('/pwa-512x512.png?v=3'));
    assert.ok(viteCfg.includes('/pwa-192x192.png?v=3'));
    assert.ok(!viteCfg.includes('maskable'), 'vite.config.js must have ZERO maskable icon entries');

    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');
    assert.ok(appSrc.includes('ParentEditionShell'), 'App.jsx must isolate Parent Edition routes');
    assert.ok(appSrc.includes('/privacy-policy'), 'App.jsx must expose /privacy-policy');
});

test('Mobile/HEIC Image Pipeline: isLikelyImageFile, isHeicImageFile, URL.createObjectURL, and ChildPhotoPicker sr-only inputs', () => {
    // Standard images
    assert.equal(isLikelyImageFile({ name: 'photo.jpg', type: 'image/jpeg' }), true);
    assert.equal(isLikelyImageFile({ name: 'avatar.webp', type: 'image/webp' }), true);
    // Android camera files often have empty file.type === ""
    assert.equal(isLikelyImageFile({ name: 'IMG_20261201_123456.jpg', type: '' }), true);
    assert.equal(isLikelyImageFile({ name: '', type: '' }), true);
    // Apple HEIC/HEIF photos
    assert.equal(isLikelyImageFile({ name: 'IMG_0012.HEIC', type: '' }), true);
    assert.equal(isLikelyImageFile({ name: 'IMG_0012.heif', type: 'image/heif' }), true);
    assert.equal(isHeicImageFile({ name: 'IMG_0012.HEIC', type: '' }), true);
    assert.equal(isHeicImageFile({ name: 'photo.heif', type: 'image/heif' }), true);
    assert.equal(isHeicImageFile({ name: 'photo.jpg', type: 'image/jpeg' }), false);
    // Non-image files must be rejected
    assert.equal(isLikelyImageFile({ name: 'lesson.pdf', type: 'application/pdf' }), false);
    assert.equal(isLikelyImageFile({ name: 'roster.xlsx', type: '' }), false);
    assert.equal(isLikelyImageFile({ name: 'video.mp4', type: '' }), false);

    // Memory-safe URL.createObjectURL + revokeObjectURL in imageUtils.js
    const imgUtilsSrc = fs.readFileSync(path.join(ROOT, 'src/utils/imageUtils.js'), 'utf8');
    assert.ok(imgUtilsSrc.includes('URL.createObjectURL'), 'imageUtils must use URL.createObjectURL');
    assert.ok(imgUtilsSrc.includes('URL.revokeObjectURL'), 'imageUtils must revoke object URLs');

    // ChildPhotoPicker sr-only inputs, capture="environment", reset value, track.stop()
    const pickerSrc = fs.readFileSync(path.join(ROOT, 'src/components/ChildPhotoPicker.jsx'), 'utf8');
    const srOnlyMatches = pickerSrc.match(/className="sr-only"/g) || [];
    assert.equal(srOnlyMatches.length, 2, 'ChildPhotoPicker must use sr-only on both camera and gallery inputs');
    assert.ok(!pickerSrc.includes('className="hidden"'), 'ChildPhotoPicker must not use display:none hidden class on file inputs');
    assert.ok(pickerSrc.includes('capture="environment"'), 'Camera input must set capture="environment"');
    assert.ok(pickerSrc.includes("e.target.value = ''"), 'Photo input must reset value after selection');
    assert.ok(pickerSrc.includes('track.stop()'), 'Webcam modal must release tracks via track.stop()');
    assert.ok(
        (pickerSrc.includes("key={photoUrl || 'placeholder'}") ||
            pickerSrc.includes("key={`${photoUrl || 'placeholder'}-${cacheBustToken}`}")) &&
            pickerSrc.includes('imgError'),
        'Avatar img must use React key + imgError state'
    );
});

test('Smart Arabic Search, Normalized Egypt Contact Links, New Typography & Auto-Refresh PWA', () => {
    assert.equal(matchesArabicSearchQuery('إبراهيم مينا فوزي 01234567890', 'ابراهيم فوزى ٠١٢٣'), true);
    assert.equal(matchesArabicSearchQuery('مارية عاطف', 'ماريه'), true);
    assert.equal(matchesArabicSearchQuery('جورج سامح', 'بيشوي'), false);

    const links = buildEgyptContactLinks({
        name: 'مارينا عاطف',
        gender: 'بنت',
        whatsappTarget: 'mother',
        motherPhone: '٠١٢-٣٤٥٦-٧٨٩٠'
    });
    assert.equal(links.phone, '01234567890');
    assert.equal(links.telHref, 'tel:01234567890');
    assert.equal(links.smsHref, 'sms:01234567890');
    assert.ok(links.whatsappHref.startsWith('https://wa.me/201234567890?text='));

    const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const indexCss = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
    assert.ok(indexHtml.includes('El+Messiri') && indexHtml.includes('Aref+Ruqaa') && indexHtml.includes('Reem+Kufi'));
    assert.ok(indexCss.includes("'El Messiri'") && indexCss.includes("'Aref Ruqaa'"));

    const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.jsx'), 'utf8');
    assert.ok(mainSrc.includes('controllerchange'), 'main.jsx must auto-reload on SW controllerchange');
    assert.ok(mainSrc.includes('visibilitychange'), 'main.jsx must check for SW updates on visibilitychange');
});

test('Test A (Real-Time Sync & Live Badge): syncState transitions + realtime listener & ghost-prune guarantees', () => {
    const syncedLabel = 'أنت على آخر تحديث';
    const staleLabel = 'خلي بالك: أنت مش على آخر تحديث';

    // Healthy live-synced state -> MUST show synced badge
    const syncedState = resetSyncState({
        isOnline: true,
        realtimeConnected: true,
        fromCache: false,
        listenerError: null,
        lastSyncError: null,
        isSyncing: false,
        dirtyCount: 0,
        activeUploadCount: 0
    });
    assert.equal(computeIsUpToDate(syncedState), true);
    assert.equal(getSyncBadgeSummary(syncedState).label, syncedLabel);
    assert.equal(getSyncBadgeSummary(syncedState).tone, 'synced');

    // Offline -> MUST show warning/offline label
    setSyncState({ isOnline: false });
    assert.equal(computeIsUpToDate(), false);
    assert.equal(getSyncBadgeSummary().label, staleLabel);
    assert.equal(getSyncBadgeSummary().tone, 'offline');

    // Back online, dirtyCount > 0 -> MUST NOT show up-to-date
    setSyncState({ isOnline: true, dirtyCount: 2 });
    assert.equal(computeIsUpToDate(), false);
    assert.equal(getSyncBadgeSummary().label, staleLabel);

    // fromCache === true -> MUST NOT show up-to-date
    setSyncState({ dirtyCount: 0, fromCache: true });
    assert.equal(computeIsUpToDate(), false);
    assert.equal(getSyncBadgeSummary().label, staleLabel);

    // listenerError -> MUST NOT show up-to-date
    setSyncState({ fromCache: false, listenerError: 'permission-denied' });
    assert.equal(computeIsUpToDate(), false);
    assert.equal(getSyncBadgeSummary().label, staleLabel);
    assert.equal(getSyncBadgeSummary().tone, 'error');

    // isSyncing === true -> MUST NOT show up-to-date
    setSyncState({ listenerError: null, isSyncing: true });
    assert.equal(computeIsUpToDate(), false);
    assert.equal(getSyncBadgeSummary().label, staleLabel);

    // beginActiveUpload / endActiveUpload lifecycle
    setSyncState({ isSyncing: false });
    assert.equal(computeIsUpToDate(), true);
    beginActiveUpload();
    assert.equal(computeIsUpToDate(), false);
    assert.equal(getSyncBadgeSummary().label, staleLabel);
    endActiveUpload();
    assert.equal(computeIsUpToDate(), true);
    assert.equal(getSyncBadgeSummary().label, syncedLabel);

    // Static/behavioral verification of sync.js & useChildrenRealtimeSync.js
    const syncSrc = fs.readFileSync(path.join(ROOT, 'src/db/sync.js'), 'utf8');
    const rtSrc = fs.readFileSync(path.join(ROOT, 'src/hooks/useChildrenRealtimeSync.js'), 'utf8');

    assert.ok(syncSrc.includes('deleted: false'), 'reconcileClassChildren must reset deleted: false on active records');
    assert.ok(syncSrc.includes('isDeleted: false'), 'reconcileClassChildren must reset isDeleted: false on active records');
    assert.ok(syncSrc.includes('mergedIntoCode: null'), 'reconcileClassChildren must clear mergedIntoCode on active records');

    assert.ok(rtSrc.includes('deleted: false'), 'useChildrenRealtimeSync must reset deleted: false');
    assert.ok(rtSrc.includes('isDeleted: false'), 'useChildrenRealtimeSync must reset isDeleted: false');
    assert.ok(rtSrc.includes('mergedIntoCode: null'), 'useChildrenRealtimeSync must clear mergedIntoCode');
    assert.ok(!rtSrc.includes('useLocation('), 'useChildrenRealtimeSync must be decoupled from useLocation/location.pathname');
    assert.ok(
        rtSrc.includes('row.isDirty === true || row.isDirty === 1') && rtSrc.includes('db.children.bulkDelete(ghostIds)'),
        'useChildrenRealtimeSync must safely prune only non-dirty server-deleted ghost rows'
    );
});

test('Test B (Photo Persistence): poisoned flag recovery, 85-char Cloudinary URL, merge protection & upload-safe SW reload', () => {
    const validCloudinary85 = 'https://res.cloudinary.com/kenonia-church/image/upload/v1733420000/students/ab123.jpg';
    assert.equal(validCloudinary85.length, 85, 'Test URL must be exactly 85 characters');

    // Poisoned record with photoExplicitlyRemoved: true AND a valid Cloudinary URL MUST return the valid URL
    const poisoned = {
        photoExplicitlyRemoved: true,
        profilePic: 'https://res.cloudinary.com/demo/image/upload/v1/new.jpg'
    };
    assert.equal(
        resolveProtectedProfilePic(poisoned, { profilePic: '' }),
        'https://res.cloudinary.com/demo/image/upload/v1/new.jpg',
        'Valid Cloudinary URL must beat stale photoExplicitlyRemoved poison flag'
    );

    // Explicit removal with empty primary MUST return ''
    assert.equal(
        resolveProtectedProfilePic({ photoExplicitlyRemoved: true, profilePic: '' }, { profilePic: validCloudinary85 }),
        ''
    );

    // Empty primary without explicit removal MUST preserve secondary photo
    assert.equal(
        resolveProtectedProfilePic({ profilePic: '' }, { profilePic: validCloudinary85 }),
        validCloudinary85
    );

    // 85-char Cloudinary URL MUST pass isValidPersistableImage
    assert.equal(isValidPersistableImage(validCloudinary85), true);
    assert.equal(isValidPersistableImage(''), false);
    assert.equal(isValidPersistableImage('لا توجد صورة'), false);

    // mergeChildRecordsPreservingPhoto preserves photo and clears stale poison flag when valid photo exists
    const merged = mergeChildRecordsPreservingPhoto(
        { id: '2026-B-1111', name: 'مينا جرجس', profilePic: '', updatedAt: 5000 },
        { id: '2026-B-1111', name: 'مينا جرجس', profilePic: validCloudinary85, updatedAt: 2000 }
    );
    assert.equal(merged.profilePic, validCloudinary85);
    assert.equal(merged.photoExplicitlyRemoved, false);

    const recoveredPoisoned = mergeChildRecordsPreservingPhoto(
        { id: '2026-B-1111', name: 'مينا جرجس', photoExplicitlyRemoved: true, profilePic: validCloudinary85, updatedAt: 6000 },
        { id: '2026-B-1111', name: 'مينا جرجس', profilePic: '', updatedAt: 1000 }
    );
    assert.equal(recoveredPoisoned.profilePic, validCloudinary85);
    assert.equal(recoveredPoisoned.photoExplicitlyRemoved, false);

    // Stale cloud snapshot guard & upload-safe SW reload checks
    const syncSrc = fs.readFileSync(path.join(ROOT, 'src/db/sync.js'), 'utf8');
    const rtSrc = fs.readFileSync(path.join(ROOT, 'src/hooks/useChildrenRealtimeSync.js'), 'utf8');
    const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.jsx'), 'utf8');

    assert.ok(syncSrc.includes('if (cloudTime < localTime)'), 'sync.js must guard against stale cloud snapshots (cloudTime < localTime)');
    assert.ok(rtSrc.includes('if (localTime > incomingTime)'), 'useChildrenRealtimeSync must guard against stale incoming snapshots');
    assert.ok(mainSrc.includes('activeUploadCount'), 'main.jsx must defer SW reload while activeUploadCount > 0');
});

test('Test C (Safe Transfer — Zero Reverse Transfer): cross-student collision guard, newer updatedAt beats stale movedTo & MasterDashboard collision check', async () => {
    // Scenario 1: Two DIFFERENT students colliding on legacy numeric ID "12" in Class A and Class B
    const collisionMap = new Map([
        ['CLASS_A', [{ id: '12', name: 'كيرلس مينا', syncKey: 'CLASS_A', updatedAt: 3000, isDeleted: false }]],
        ['CLASS_B', [{ id: '12', name: 'مارينا جرجس', syncKey: 'CLASS_B', updatedAt: 4000, isDeleted: false }]]
    ]);
    const collisionRes = await resolveCrossClassDuplicatesCore(collisionMap, { writeToCloud: false });
    assert.equal(collisionRes.crossClassResolvedCount, 0, 'Distinct students sharing numeric ID must NEVER be tombstoned or merged');
    assert.equal(collisionRes.resolvedClassDocsMap.get('CLASS_A')?.length, 1);
    assert.equal(collisionRes.resolvedClassDocsMap.get('CLASS_B')?.length, 1);
    assert.equal(collisionRes.resolvedClassDocsMap.get('CLASS_A')[0].name, 'كيرلس مينا');
    assert.equal(collisionRes.resolvedClassDocsMap.get('CLASS_B')[0].name, 'مارينا جرجس');

    // Scenario 2: Same student moved C -> A (stale movedTo: 'CLASS_A'), then later A -> B (newer updatedAt in CLASS_B)
    const chainTransferMap = new Map([
        ['CLASS_C', [{ id: '2026-B-tr01', name: 'بيشوي سامح فوزي', syncKey: 'CLASS_C', isDeleted: true, movedTo: 'CLASS_A', updatedAt: 1000 }]],
        ['CLASS_A', [{ id: '2026-B-tr01', name: 'بيشوي سامح فوزي', syncKey: 'CLASS_A', isDeleted: false, updatedAt: 2000 }]],
        ['CLASS_B', [{ id: '2026-B-tr01', name: 'بيشوي سامح فوزي', syncKey: 'CLASS_B', isDeleted: false, updatedAt: 5000 }]]
    ]);
    const chainRes = await resolveCrossClassDuplicatesCore(chainTransferMap, { writeToCloud: false });
    assert.equal(
        chainRes.authoritativeClassByChildId.get('2026-B-tr01'),
        'CLASS_B',
        'Newer updatedAt in CLASS_B MUST beat stale pointedTargets (movedTo: CLASS_A) — zero reverse transfer'
    );
    assert.equal(chainRes.resolvedClassDocsMap.get('CLASS_B')?.length, 1);
    assert.equal(chainRes.resolvedClassDocsMap.get('CLASS_A')?.length, 0);

    // isSystemOrAccidentalDelete must NOT treat explicit class transfers as accidental deletes
    assert.equal(isSystemOrAccidentalDelete({ deletedBy: 'نقل إلى فصل آخر' }), false);
    assert.equal(isSystemOrAccidentalDelete({ deletedBy: 'تلقائي' }), true);
    assert.equal(isSystemOrAccidentalDelete({ deletedBy: 'SYSTEM' }), true);

    // Verify MasterDashboard.jsx collision check, clean tombstone reset, and collision-free ID allocation
    const masterSrc = fs.readFileSync(path.join(ROOT, 'src/pages/MasterDashboard.jsx'), 'utf8');
    assert.ok(masterSrc.includes('getDoc(candidateTargetRef)'), 'MasterDashboard must inspect target doc via getDoc before writing');
    assert.ok(masterSrc.includes('allocateCollisionFreeDestId'), 'MasterDashboard must allocate a collision-free ID on cross-student collision');
    assert.ok(masterSrc.includes('deleted: false') && masterSrc.includes('isDeleted: false') && masterSrc.includes('mergedIntoCode: null'), 'MasterDashboard transfer must reset deleted, isDeleted, and mergedIntoCode');
});

test('Test D (Servant Default Unrecorded): neutral empty defaults and dirty-only saves across Servant follow-up & reports', () => {
    const followUpSrc = fs.readFileSync(path.join(ROOT, 'src/pages/ServantsFollowUp.jsx'), 'utf8');
    const selfCheckInSrc = fs.readFileSync(path.join(ROOT, 'src/pages/ServantSelfCheckIn.jsx'), 'utf8');
    const monthlySrc = fs.readFileSync(path.join(ROOT, 'src/pages/ServantsMonthlyReport.jsx'), 'utf8');

    // ServantsFollowUp.jsx
    assert.ok(followUpSrc.includes('attendance: ""'), 'ServantsFollowUp must initialize attendance to empty string ""');
    assert.ok(!followUpSrc.includes('attendance: "حضور"') && !followUpSrc.includes("attendance: 'حضور'"), 'ServantsFollowUp must NEVER default attendance to حضور');
    assert.ok(followUpSrc.includes('<option value=""') && followUpSrc.includes('غير مسجّل'), 'ServantsFollowUp must expose neutral <option value="">غير مسجّل</option>');
    assert.ok(followUpSrc.includes('if (dirtyIds.length === 0)'), 'ServantsFollowUp handleSave must abort without writing when dirtyIds.length === 0');

    // ServantSelfCheckIn.jsx
    assert.ok(selfCheckInSrc.includes('attendance: ""'), 'ServantSelfCheckIn must initialize attendance to ""');
    assert.ok(selfCheckInSrc.includes("!['حضور', 'غياب', 'اعتذار'].includes(record.attendance)"), 'ServantSelfCheckIn must require explicit selection before saving');

    // ServantsMonthlyReport.jsx
    assert.ok(
        monthlySrc.includes("r.attendance === 'حضور'") &&
            monthlySrc.includes("r.attendance === 'اعتذار'") &&
            monthlySrc.includes("'غير مسجّل'"),
        'ServantsMonthlyReport must preserve historical حضور, match explicit اعتذار, and map unrecorded to غير مسجّل'
    );
});

test('Test E (Admin-Only Guard for «فصل الخدام»): isStrictAdminSession RBAC & App.jsx route isolation', () => {
    // Strict Admins in staff edition -> true
    assert.equal(isStrictAdminSession({ editionOverride: 'staff', syncKeyOverride: 'MASTER_ACCESS', servantOverride: { role: 'كاهن' }, isImpersonatingOverride: false }), true);
    assert.equal(isStrictAdminSession({ editionOverride: 'staff', syncKeyOverride: 'ADMIN_MODE', servantOverride: { role: 'Super Admin' }, isImpersonatingOverride: false }), true);
    assert.equal(isStrictAdminSession({ editionOverride: 'staff', syncKeyOverride: '3145', servantOverride: { role: 'كاهن' }, isImpersonatingOverride: false }), true);
    assert.equal(isStrictAdminSession({ editionOverride: 'staff', syncKeyOverride: '3145', servantOverride: { role: 'أدمن مساعد' }, isImpersonatingOverride: false }), true);
    assert.equal(isStrictAdminSession({ editionOverride: 'staff', syncKeyOverride: '3145', servantOverride: { role: 'Super Admin' }, isImpersonatingOverride: false }), true);

    // Regular servants -> false
    for (const role of ['خادم', 'تاسوني', 'أمين أسرة', 'أمين خدمة']) {
        assert.equal(
            isStrictAdminSession({ editionOverride: 'staff', syncKeyOverride: '3145', servantOverride: { role }, isImpersonatingOverride: false }),
            false,
            `Regular role ${role} must be denied Admin-only hub`
        );
    }

    // STAGE_ADMIN / أمين مرحلة -> false
    assert.equal(isStrictAdminSession({ editionOverride: 'staff', syncKeyOverride: 'STAGE_ADMIN', servantOverride: { role: 'أمين مرحلة' }, isImpersonatingOverride: false }), false);
    assert.equal(isStrictAdminSession({ editionOverride: 'staff', syncKeyOverride: 'MASTER_ACCESS', servantOverride: { role: 'أمين مرحلة' }, isImpersonatingOverride: false }), false);

    // Impersonation mode -> false
    assert.equal(isStrictAdminSession({ editionOverride: 'staff', syncKeyOverride: '3145', servantOverride: { role: 'Super Admin' }, isImpersonatingOverride: true, masterSyncKeyOverride: 'MASTER_ACCESS' }), false);

    // Parent edition -> ALWAYS false even with MASTER_ACCESS + Super Admin
    assert.equal(isStrictAdminSession({ editionOverride: 'parent', syncKeyOverride: 'MASTER_ACCESS', servantOverride: { role: 'Super Admin' }, isImpersonatingOverride: false }), false);

    // Verify App.jsx wraps all 3 servant admin routes in <AdminOnlyRoute> inside StaffAppShell ONLY
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');
    assert.ok(appSrc.includes('<Route path="/admin/servants-hub" element={<AdminOnlyRoute><ServantsClassHub /></AdminOnlyRoute>} />'));
    assert.ok(appSrc.includes('<Route path="/admin/servants-followup" element={<AdminOnlyRoute><ServantsFollowUp /></AdminOnlyRoute>} />'));
    assert.ok(appSrc.includes('<Route path="/admin/servants-report" element={<AdminOnlyRoute><ServantsMonthlyReport /></AdminOnlyRoute>} />'));

    const parentShellStart = appSrc.indexOf('function ParentEditionShell()');
    const parentShellSrc = appSrc.slice(parentShellStart);
    assert.ok(!parentShellSrc.includes('/admin/servants-hub'), 'ParentEditionShell must NOT expose /admin/servants-hub');
    assert.ok(!parentShellSrc.includes('ServantsClassHub'), 'ParentEditionShell must NOT reference ServantsClassHub');
});

test('Test F (Thursday Tasbeha Weekly Mapping & End-of-Day Report): calendar edge cases, carryover, absentFromAll & 0-emoji WhatsApp', () => {
    // Calendar mapping edge cases
    assert.equal(getServiceWeekFriday('2026-12-03'), '2026-12-04', 'Regular Thursday maps to next-day Friday');
    assert.equal(getServiceWeekFriday('2026-12-04'), '2026-12-04', 'Friday anchors to itself');
    assert.equal(getServiceWeekFriday('2026-04-30'), '2026-05-01', 'Month-end Thursday maps into next month Friday');
    assert.equal(getServiceWeekFriday('2026-12-31'), '2027-01-01', 'Year-end Thursday maps into next year Friday');
    assert.equal(getServiceWeekFriday('2024-02-29'), '2024-03-01', 'Leap-year Thursday maps to March 1 Friday');
    assert.equal(getServiceWeekFriday('2026-12-09'), '2026-12-04', 'Wednesday belongs to previous Friday service week');
    assert.equal(getServiceWeekFriday('2026-12-10'), '2026-12-11', 'Next Thursday starts the next service week');

    // Retroactive resolution on legacy record without serviceWeekId
    assert.equal(
        getAttendanceServiceWeekId({ childId: '2026-B-0001', date: '2026-12-03', type: 'tasbeha', status: 'present' }),
        '2026-12-04'
    );

    // End-of-Day / Service-Week Attendance Report
    const students = [
        { id: '2026-B-0001', name: 'كيرلس مينا', gender: 'ولد' },
        { id: '2026-G-0002', name: 'مارينا جرجس', gender: 'بنت' },
        { id: '2026-B-0003', name: 'أبانوب سمير', gender: 'ولد' }
    ];
    const attendanceRecords = [
        // Student 1 attended Thursday Tasbeha (carryover!) + Friday Liturgy + Friday Service
        { childId: '2026-B-0001', date: '2026-12-03', type: 'tasbeha', status: 'present', updatedAt: 1000 },
        { childId: '2026-B-0001', date: '2026-12-04', type: 'liturgy', status: 'present', updatedAt: 2000 },
        { childId: '2026-B-0001', date: '2026-12-04', type: 'service', status: 'present', updatedAt: 3000 },
        // Student 2 attended Friday Service only
        { childId: '2026-G-0002', date: '2026-12-04', type: 'service', status: 'present', updatedAt: 3100 }
        // Student 3 attended NOTHING -> absentFromAll
    ];

    const report = buildEndOfDayAttendanceReport({
        students,
        attendanceRecords,
        selectedDate: '2026-12-04',
        mode: 'auto'
    });

    assert.equal(report.mode, 'service_week');
    assert.equal(report.sessions.liturgy.counts.present, 1);
    assert.equal(report.sessions.liturgy.counts.absent, 2);
    assert.equal(report.sessions.service.counts.present, 2);
    assert.equal(report.sessions.service.counts.absent, 1);
    assert.equal(report.sessions.tasbeha.counts.present, 1);
    assert.equal(report.sessions.tasbeha.counts.absent, 2);

    const tasbehaEntry = report.sessions.tasbeha.present[0];
    assert.equal(tasbehaEntry.child.id, '2026-B-0001');
    assert.equal(tasbehaEntry.isThursdayCarryover, true, 'Thursday Tasbeha attendance must be tagged as carryover');

    assert.equal(report.overall.totalRegistered, 3);
    assert.equal(report.overall.attendedAny, 2);
    assert.equal(report.overall.attendedAll, 1);
    assert.equal(report.overall.absentFromAll, 1);
    assert.equal(report.overall.absentFromAllList[0].id, '2026-B-0003');

    const waText = formatEndOfDayWhatsAppText(report, { classNameLabel: 'فصل الأنبا كاراس', includeNames: true });
    assert.ok(waText.includes('الحاضرون'), 'WhatsApp text must include الحاضرون');
    assert.ok(waText.includes('الغائبون'), 'WhatsApp text must include الغائبون');
    assert.ok(waText.includes('(الخميس)'), 'WhatsApp text must tag Thursday Tasbeha carryover with (الخميس)');
    assert.ok(waText.includes('أبانوب سمير'), 'WhatsApp text must list absentFromAll student');

    const emojiRe = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u2600-\u27BF\uFE0F\u200D]/gu;
    assert.equal(waText.match(emojiRe), null, 'WhatsApp formatted output must contain ZERO Unicode emojis');
});
