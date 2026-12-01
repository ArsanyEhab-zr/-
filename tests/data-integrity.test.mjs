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
import { isLikelyImageFile, isHeicImageFile } from '../src/utils/imageUtils.js';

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
    assert.ok(pickerSrc.includes("key={photoUrl || 'placeholder'}"), 'Avatar img must use React key + imgError state');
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
