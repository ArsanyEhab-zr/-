#!/usr/bin/env node
/**
 * Print-Shop Reference Lock & Cross-Code Photo Rescue Reconciler
 *
 * GOLDEN RULE (PRINT-SHOP FREEZE):
 * - NEVER regenerate, alter, re-index, or change ANY active student's code/id or official class!
 * - `print-reference/*.xlsx` is the 100% Immutable Source of Truth for the 14 printed classes.
 * - `1066` (فصل المرتل داود) is strictly protected and left untouched unless explicitly included in print-reference/.
 *
 * USAGE:
 *   node scripts/reconcile_print_reference.mjs --dry-run   (DEFAULT — ZERO Firestore writes!)
 *   node scripts/reconcile_print_reference.mjs --apply     (ONLY after explicit user approval of dry-run report!)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import XLSX from 'xlsx';
import CryptoJS from 'crypto-js';
import { initializeApp } from 'firebase/app';
import { getFirestore, doc, getDoc, collection, getDocs, setDoc } from 'firebase/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const PRINT_DIR = path.join(ROOT, 'print-reference');
const BACKUP_FILE = path.join(PRINT_DIR, 'firestore-backup-before-reconcile.json');

const ARGS = new Set(process.argv.slice(2));
const IS_APPLY = ARGS.has('--apply');
const IS_DRY_RUN = !IS_APPLY;

const PROTECTED_UNPRINTED_CLASSES = new Set(['1066']); // فصل المرتل داود

function loadEnv(rootDir) {
  const envRaw = fs.readFileSync(path.join(rootDir, '.env'), 'utf8');
  const env = {};
  for (const line of envRaw.split(/\r?\n/)) {
    const m = line.match(/^\s*([^#=]+?)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return env;
}

const env = loadEnv(ROOT);
const SECRET_KEY = env.VITE_ENCRYPTION_SECRET || 'Fallback_Key_If_Env_Fails';

function encryptData(data) {
  return CryptoJS.AES.encrypt(JSON.stringify(data), SECRET_KEY).toString();
}

function decryptData(ciphertext) {
  if (!ciphertext) return null;
  if (typeof ciphertext === 'object') return ciphertext;
  if (typeof ciphertext === 'string' && (ciphertext.startsWith('{') || ciphertext.startsWith('['))) {
    try { return JSON.parse(ciphertext); } catch { return null; }
  }
  try {
    const bytes = CryptoJS.AES.decrypt(ciphertext, SECRET_KEY);
    const str = bytes.toString(CryptoJS.enc.Utf8);
    return str ? JSON.parse(str) : null;
  } catch {
    return null;
  }
}

function normAr(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/\s+/g, ' ');
}

function getRawCloudinaryUrl(url) {
  if (!url || typeof url !== 'string') return url || '';
  const trimmed = url.trim();
  if (!trimmed || !trimmed.includes('res.cloudinary.com')) return trimmed;
  const marker = '/image/upload/';
  const idx = trimmed.indexOf(marker);
  if (idx === -1) return trimmed;
  const base = trimmed.slice(0, idx + marker.length);
  const rest = trimmed.slice(idx + marker.length);
  const vMatch = rest.match(/(?:^|\/)(v\d+\/.*)$/);
  if (vMatch) return `${base}${vMatch[1]}`;
  return trimmed;
}

function isValidPhoto(val) {
  if (!val || typeof val !== 'string') return false;
  const s = val.trim();
  if (!s || s === 'لا توجد صورة' || s === 'غير متوفر' || s === 'لا يوجد' || s.startsWith('data:image/svg+xml')) {
    return false;
  }
  return s.startsWith('http://') || s.startsWith('https://') || (s.startsWith('data:image/') && s.length > 150);
}

function hasCThumbOrTransform(val) {
  if (!val || typeof val !== 'string') return false;
  const s = val.trim();
  if (!s.includes('res.cloudinary.com/')) return false;
  return getRawCloudinaryUrl(s) !== s;
}

function getAllOsrasFromConfig(cfg) {
  const list = [];
  const seen = new Set();
  for (const k of (cfg?.services || cfg?.khedmas || [])) {
    for (const o of (k?.osras || [])) {
      if (o?.syncKey && !seen.has(String(o.syncKey))) {
        seen.add(String(o.syncKey));
        list.push({ syncKey: String(o.syncKey), name: o.name || String(o.syncKey), serviceName: k.name || '' });
      }
    }
  }
  for (const o of (cfg?.osras || [])) {
    if (o?.syncKey && !seen.has(String(o.syncKey))) {
      seen.add(String(o.syncKey));
      list.push({ syncKey: String(o.syncKey), name: o.name || String(o.syncKey), serviceName: o.serviceName || '' });
    }
  }
  return list;
}

const FILE_HINTS = {
  'الانبا شنودة': '2935',
  'الست دميانة': '6842',
  'الملاك ميخائيل': '8495',
  'اربسيما': '8899',
  'الام ساره': '7803',
  'الانبا باخوميوس': '4095',
  'الانبا بيشوي': '7985',
  'الانبا كاراس': '3145',
  'الشهيدة رفقه': '6523',
  'الشهيد زكريا': '1425',
  'الملاك غبريال': '6775',
  'اناسيمون': '8093',
  'فيرينا': '6723',
  'مارافيم السرياني': '9005',
  'المرتل داود': '1066'
};

function parsePrintReferenceFiles(osras) {
  const files = fs.readdirSync(PRINT_DIR).filter(f => /\.(xlsx|xls|csv)$/i.test(f)).sort();
  const records = [];
  const coveredSyncKeys = new Set();

  for (const file of files) {
    const wb = XLSX.readFile(path.join(PRINT_DIR, file));
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
    let fileSyncKey = '';
    for (const [hint, key] of Object.entries(FILE_HINTS)) {
      if (file.includes(hint)) { fileSyncKey = key; break; }
    }
    if (!fileSyncKey) {
      const base = normAr(file.replace(/\.(xlsx|xls|csv)$/i, '').replace(/\(\d+\)/g, '').replace(/^فصل\s+/, ''));
      const matched = osras.find(o => normAr(o.name).includes(base) || base.includes(normAr(o.name)));
      if (matched) fileSyncKey = matched.syncKey;
    }
    if (fileSyncKey) coveredSyncKeys.add(fileSyncKey);

    for (const r of rows) {
      const qrRaw = String(r['بيانات الـ QR'] || '').trim();
      const codeFromQr = qrRaw.replace(/^KHD:/i, '').trim();
      const code = String(r['كود المخدوم'] || r['م'] || codeFromQr || '').trim();
      const name = String(r['الاسم'] || '').trim();
      const syncKey = String(r['كود الفصل'] || fileSyncKey || '').trim();
      const photo = String(r['رابط الصورة المرفوعة'] || '').trim();
      const phone = String(r['تليفون الأم'] || r['تليفون الأب'] || r['تليفون المخدوم'] || '').trim();
      if (!code && !name) continue;
      records.push({
        file,
        code,
        name,
        normName: normAr(name),
        tokens: normAr(name).split(' ').filter(Boolean),
        officialSyncKey: syncKey,
        sheetPhoto: isValidPhoto(photo) ? getRawCloudinaryUrl(photo) : '',
        sheetPhone: phone
      });
    }
  }
  return { files, records, coveredSyncKeys };
}

function buildCloudDoc(payloadObj) {
  const cleaned = { ...payloadObj };
  for (const k of Object.keys(cleaned)) {
    if (cleaned[k] === undefined) delete cleaned[k];
  }
  return {
    payload: encryptData(cleaned),
    syncKey: cleaned.syncKey || '',
    isDeleted: Boolean(cleaned.isDeleted),
    deleted: Boolean(cleaned.deleted || cleaned.isDeleted),
    updatedAt: cleaned.updatedAt || Date.now(),
    movedTo: cleaned.movedTo || null,
    mergedInto: cleaned.mergedInto || null,
    mergedIntoCode: cleaned.mergedIntoCode || null,
    archiveReason: cleaned.archiveReason || null,
    deletedAt: cleaned.isDeleted ? (cleaned.deletedAt || Date.now()) : null,
    deletedBy: cleaned.isDeleted ? (cleaned.deletedBy || 'print-reference-reconciler') : null,
    profilePic: null // Explicitly clear any stale unencrypted top-level profilePic so payload is single source of truth
  };
}

async function main() {
  console.log(`\n=================================================================`);
  console.log(`  KOINONIA PRINT-REFERENCE RECONCILER — MODE: ${IS_DRY_RUN ? 'DRY-RUN (READ-ONLY)' : 'APPLY (LIVE WRITE)'}`);
  console.log(`=================================================================\n`);

  if (IS_APPLY && !fs.existsSync(BACKUP_FILE)) {
    throw new Error(`Refusing --apply without backup snapshot at ${BACKUP_FILE}! Run scripts/backup_firestore_snapshot.mjs first.`);
  }

  const app = initializeApp({
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID
  });
  const firestore = getFirestore(app);

  const cfgSnap = await getDoc(doc(firestore, 'System', 'mainConfig'));
  const cfg = cfgSnap.data();
  const osras = getAllOsrasFromConfig(cfg);
  const osraNameByKey = new Map(osras.map(o => [o.syncKey, o.name]));

  const { files: printFiles, records: printRecords, coveredSyncKeys } = parsePrintReferenceFiles(osras);
  const printByCode = new Map(printRecords.map(r => [r.code, r]));

  // Load all Firestore children & count attendance per childId
  const allCloudDocs = [];
  const attendanceCountByChild = new Map();

  for (const o of osras) {
    const [kidsSnap, attSnap] = await Promise.all([
      getDocs(collection(firestore, 'Osras', o.syncKey, 'children')),
      getDocs(collection(firestore, 'Osras', o.syncKey, 'attendance'))
    ]);

    for (const a of attSnap.docs) {
      if (a.id === '_placeholder') continue;
      const raw = a.data();
      const dec = raw?.payload ? decryptData(raw.payload) : raw;
      const cid = String(dec?.childId || a.id.split('_')[1] || '').trim();
      if (cid) attendanceCountByChild.set(cid, (attendanceCountByChild.get(cid) || 0) + 1);
    }

    for (const d of kidsSnap.docs) {
      if (d.id === '_placeholder') continue;
      const raw = d.data();
      if (raw?.placeholder || raw?.isPlaceholder) continue;
      const payload = raw?.payload ? decryptData(raw.payload) : raw;
      if (!payload) continue;

      const payloadPic = String(payload.profilePic || '').trim();
      const topLevelPic = String(raw.profilePic || '').trim();

      allCloudDocs.push({
        docId: d.id,
        id: String(payload.id || d.id).trim(),
        syncKey: o.syncKey,
        osraName: o.name,
        raw,
        payload,
        name: String(payload.name || '').trim(),
        normName: normAr(payload.name || ''),
        tokens: normAr(payload.name || '').split(' ').filter(Boolean),
        isDeleted: Boolean(raw.isDeleted === true || payload.isDeleted === true || raw.deleted === true || payload.deleted === true),
        movedTo: raw.movedTo || payload.movedTo || null,
        mergedInto: raw.mergedInto || payload.mergedInto || null,
        mergedIntoCode: raw.mergedIntoCode || payload.mergedIntoCode || null,
        deletedBy: raw.deletedBy || payload.deletedBy || '',
        payloadPic,
        topLevelPic,
        effectivePic: isValidPhoto(payloadPic) ? payloadPic : (isValidPhoto(topLevelPic) ? topLevelPic : ''),
        phone: String(payload.fatherPhone || payload.motherPhone || payload.childPhone || payload.phone || '').trim()
      });
    }
  }

  const cloudById = new Map();
  for (const d of allCloudDocs) {
    if (!cloudById.has(d.id)) cloudById.set(d.id, []);
    cloudById.get(d.id).push(d);
  }

  // =========================================================================
  // (A) Cross-Code Photo Rescues & Duplicate Pairs
  // =========================================================================
  const planA_photoRescues = [];
  const handledPairs = new Set();

  // 1. Check every print-reference record missing a photo against all cloud docs & other print rows
  for (const pr of printRecords) {
    const ownDocs = cloudById.get(pr.code) || [];
    const ownActiveInClass = ownDocs.find(d => d.syncKey === pr.officialSyncKey && !d.isDeleted) || ownDocs.find(d => d.syncKey === pr.officialSyncKey) || ownDocs[0];
    const ownHasPic = Boolean(ownActiveInClass && isValidPhoto(ownActiveInClass.effectivePic));
    if (ownHasPic) continue;

    // Strict matching:
    // (1) Exact normalized full name match across any class, OR
    // (2) Same official class AND strict prefix compatibility with >= 2 tokens (e.g., "مارك ميشيل" vs "مارك ميشيل ماهر فهمي")
    const candidates = allCloudDocs.filter(d => {
      if (d.id === pr.code) return false;
      if (!isValidPhoto(d.effectivePic)) return false;
      if (d.normName === pr.normName && pr.tokens.length >= 3) return true;
      if (d.syncKey === pr.officialSyncKey && pr.tokens.length >= 2 && d.tokens.length >= 2) {
        const minLen = Math.min(pr.tokens.length, d.tokens.length);
        const compatible = pr.tokens.slice(0, minLen).every((t, idx) => t === d.tokens[idx]);
        if (compatible) return true;
      }
      return false;
    });

    if (candidates.length > 0) {
      // Pick unique donor IDs
      const seenDonorIds = new Set();
      for (const donor of candidates) {
        if (seenDonorIds.has(donor.id)) continue;
        seenDonorIds.add(donor.id);
        const pairKey = [pr.code, donor.id].sort().join('::');
        if (handledPairs.has(pairKey)) continue;
        handledPairs.add(pairKey);

        const donorInPrintRef = printByCode.has(donor.id);
        planA_photoRescues.push({
          officialCode: pr.code,
          officialName: pr.name,
          officialClass: `${pr.officialSyncKey} (${osraNameByKey.get(pr.officialSyncKey) || pr.officialSyncKey})`,
          officialSyncKey: pr.officialSyncKey,
          officialAttCount: attendanceCountByChild.get(pr.code) || 0,
          donorCode: donor.id,
          donorName: donor.name,
          donorClass: `${donor.syncKey} (${donor.osraName})`,
          donorSyncKey: donor.syncKey,
          donorIsDeleted: donor.isDeleted,
          donorInPrintRef,
          donorPrintFile: donorInPrintRef ? printByCode.get(donor.id).file : null,
          donorAttCount: attendanceCountByChild.get(donor.id) || 0,
          cleanPhotoUrl: getRawCloudinaryUrl(donor.effectivePic)
        });
      }
    }
  }

  // =========================================================================
  // (B) Broken `c_thumb` URLs & Unencrypted Top-Level `profilePic` Fixes
  // =========================================================================
  const planB_photoUrlFixes = [];
  for (const d of allCloudDocs) {
    const reasons = [];
    const bestRawPic = isValidPhoto(d.payloadPic)
      ? d.payloadPic
      : (isValidPhoto(d.topLevelPic) ? d.topLevelPic : '');

    if (hasCThumbOrTransform(d.payloadPic) || hasCThumbOrTransform(d.topLevelPic)) {
      reasons.push('c_thumb_transform');
    }
    if (d.topLevelPic && d.topLevelPic !== d.payloadPic) {
      reasons.push('unencrypted_top_level_profilePic');
    }
    if (d.topLevelPic && !d.payloadPic && isValidPhoto(d.topLevelPic)) {
      reasons.push('missing_inside_encrypted_payload');
    }

    if (reasons.length > 0) {
      planB_photoUrlFixes.push({
        code: d.id,
        name: d.name,
        syncKey: d.syncKey,
        osraName: d.osraName,
        isDeleted: d.isDeleted,
        reasons,
        beforeUrl: bestRawPic,
        afterCleanUrl: getRawCloudinaryUrl(bestRawPic)
      });
    }
  }

  // =========================================================================
  // (C) Misplaced Students, Deleted Print-Shop Codes & Stray Duplicates
  // =========================================================================
  const planC_misplacedOrDeletedPrintCodes = [];
  for (const pr of printRecords) {
    const docs = cloudById.get(pr.code) || [];
    const activeInOfficial = docs.find(d => d.syncKey === pr.officialSyncKey && !d.isDeleted);
    const activeElsewhere = docs.filter(d => d.syncKey !== pr.officialSyncKey && !d.isDeleted);

    if (!activeInOfficial) {
      planC_misplacedOrDeletedPrintCodes.push({
        code: pr.code,
        name: pr.name,
        officialSyncKey: pr.officialSyncKey,
        officialClass: `${pr.officialSyncKey} (${osraNameByKey.get(pr.officialSyncKey) || pr.officialSyncKey})`,
        printFile: pr.file,
        attCount: attendanceCountByChild.get(pr.code) || 0,
        status: activeElsewhere.length > 0 ? 'ACTIVE_IN_WRONG_CLASS' : (docs.length > 0 ? 'DELETED_IN_CLOUD' : 'MISSING_IN_CLOUD'),
        currentLocations: docs.map(d => `${d.syncKey}(${d.osraName}, del=${d.isDeleted}, movedTo=${d.movedTo || '-'})`)
      });
    } else if (activeElsewhere.length > 0) {
      planC_misplacedOrDeletedPrintCodes.push({
        code: pr.code,
        name: pr.name,
        officialSyncKey: pr.officialSyncKey,
        officialClass: `${pr.officialSyncKey} (${osraNameByKey.get(pr.officialSyncKey) || pr.officialSyncKey})`,
        printFile: pr.file,
        attCount: attendanceCountByChild.get(pr.code) || 0,
        status: 'DUPLICATED_ACTIVE_ACROSS_CLASSES',
        currentLocations: activeElsewhere.map(d => `${d.syncKey}(${d.osraName})`)
      });
    }
  }

  // Also list stray deleted duplicates in 1066 (or other classes) sharing exact full name with an active print-reference code
  const planC_strayDeletedDuplicates = [];
  for (const d of allCloudDocs) {
    if (!d.isDeleted) continue;
    if (printByCode.has(d.id)) continue;
    const matchPrint = printRecords.find(p => p.normName === d.normName && p.tokens.length >= 3);
    if (matchPrint && (!d.mergedIntoCode || d.mergedIntoCode !== matchPrint.code)) {
      planC_strayDeletedDuplicates.push({
        strayCode: d.id,
        strayClass: `${d.syncKey} (${d.osraName})`,
        name: d.name,
        officialCode: matchPrint.code,
        officialClass: `${matchPrint.officialSyncKey} (${osraNameByKey.get(matchPrint.officialSyncKey)})`,
        alreadyDeleted: d.isDeleted,
        deletedBy: d.deletedBy
      });
    }
  }

  // =========================================================================
  // (D) Active Firestore Students NOT in print-reference/ (excluding protected 1066)
  // =========================================================================
  const planD_extraActiveRecords = [];
  const protectedClassSummary = [];

  for (const d of allCloudDocs) {
    if (d.isDeleted) continue;
    if (printByCode.has(d.id)) continue;

    if (PROTECTED_UNPRINTED_CLASSES.has(d.syncKey) && !coveredSyncKeys.has(d.syncKey)) {
      protectedClassSummary.push({
        code: d.id,
        name: d.name,
        class: `${d.syncKey} (${d.osraName})`,
        hasPhoto: isValidPhoto(d.effectivePic),
        attCount: attendanceCountByChild.get(d.id) || 0
      });
      continue;
    }

    planD_extraActiveRecords.push({
      code: d.id,
      name: d.name,
      syncKey: d.syncKey,
      class: `${d.syncKey} (${d.osraName})`,
      phone: d.phone || 'غير مسجل',
      hasPhoto: isValidPhoto(d.effectivePic),
      attCount: attendanceCountByChild.get(d.id) || 0
    });
  }

  // Print structured JSON summary for reporting
  console.log(`Print-Reference files loaded: ${printFiles.length} (${printRecords.length} rows)`);
  console.log(`Protected unprinted class 1066 (فصل المرتل داود): ${protectedClassSummary.length} active students preserved untouched`);
  console.log(`\n--- (A) CROSS-CODE PHOTO RESCUES (${planA_photoRescues.length}) ---`);
  console.log(JSON.stringify(planA_photoRescues, null, 2));

  console.log(`\n--- (B) BROKEN c_thumb & UNENCRYPTED TOP-LEVEL profilePic FIXES (${planB_photoUrlFixes.length}) ---`);
  console.log(JSON.stringify(planB_photoUrlFixes, null, 2));

  console.log(`\n--- (C1) MISPLACED / DELETED PRINT-SHOP CODES (${planC_misplacedOrDeletedPrintCodes.length}) ---`);
  console.log(JSON.stringify(planC_misplacedOrDeletedPrintCodes, null, 2));

  console.log(`\n--- (C2) STRAY DELETED DUPLICATES NEEDING mergedIntoCode TAG (${planC_strayDeletedDuplicates.length}) ---`);
  console.log(JSON.stringify(planC_strayDeletedDuplicates, null, 2));

  console.log(`\n--- (D) EXTRA ACTIVE RECORDS OUTSIDE PRINT-REFERENCE (EXCLUDING 1066) (${planD_extraActiveRecords.length}) ---`);
  console.log(JSON.stringify(planD_extraActiveRecords, null, 2));

  console.log(`\n--- PROTECTED CLASS 1066 (فصل المرتل داود — UNTOUCHED) (${protectedClassSummary.length}) ---`);
  console.log(JSON.stringify(protectedClassSummary, null, 2));

function extractCloudinaryVersion(url) {
  const m = String(url || '').match(/\/v(\d+)\//);
  return m ? Number(m[1]) : 0;
}

function pickBestCloudinaryPhoto(payloadPic, topLevelPic) {
  const cleanP = isValidPhoto(payloadPic) ? getRawCloudinaryUrl(payloadPic) : '';
  const cleanT = isValidPhoto(topLevelPic) ? getRawCloudinaryUrl(topLevelPic) : '';
  if (!cleanP && !cleanT) return '';
  if (!cleanP) return cleanT;
  if (!cleanT) return cleanP;
  // Prefer Cloudinary HTTPS URL over Base64
  const pIsHttp = cleanP.startsWith('http');
  const tIsHttp = cleanT.startsWith('http');
  if (pIsHttp && !tIsHttp) return cleanP;
  if (tIsHttp && !pIsHttp) return cleanT;
  // Both HTTP: prefer higher Cloudinary version timestamp
  const vp = extractCloudinaryVersion(cleanP);
  const vt = extractCloudinaryVersion(cleanT);
  return vt > vp ? cleanT : cleanP;
}

const APPROVED_SAME_CLASS_DUPLICATE_ARCHIVES = [
  { syncKey: '7985', archiveCode: '2026-B-2bac', officialCode: '2026-B-B515' },
  { syncKey: '3145', archiveCode: '2026-B-flzs', officialCode: '2026-B-ubmf' },
  { syncKey: '3145', archiveCode: '2026-B-ib3l', officialCode: '2026-B-ivby' },
  { syncKey: '3145', archiveCode: '2026-B-jc8b', officialCode: '2026-B-6djj' },
  { syncKey: '3145', archiveCode: '2026-B-ra73', officialCode: '2026-B-eka7' }
];

const APPROVED_JUSTIN_RESCUE = {
  officialSyncKey: '3145',
  officialCode: '2026-B-tfxj',
  donorCode: '2026-B-0gr1'
};

  if (IS_DRY_RUN) {
    console.log('\n✅ DRY-RUN COMPLETE — ZERO WRITES PERFORMED ON FIRESTORE.');
    process.exit(0);
  }

  // =========================================================================
  // --apply EXECUTION (STRICTLY PER APPROVED USER DECISIONS)
  // =========================================================================
  const now = Date.now();
  const appliedLog = {
    sameClassArchived: 0,
    justinPhotoCopied: false,
    justinStrayArchived: 0,
    photoFixesApplied: 0,
    stray1066Tagged: 0
  };

  // 1. Archive the 5 same-class duplicate codes without photos & record aliasIds on official codes
  for (const pair of APPROVED_SAME_CLASS_DUPLICATE_ARCHIVES) {
    const dupDoc = (cloudById.get(pair.archiveCode) || []).find(d => d.syncKey === pair.syncKey);
    const officialDoc = (cloudById.get(pair.officialCode) || []).find(d => d.syncKey === pair.syncKey);

    if (officialDoc) {
      const existingAliases = Array.isArray(officialDoc.payload.aliasIds) ? officialDoc.payload.aliasIds : [];
      const mergedAliases = [...new Set([pair.officialCode, pair.archiveCode, ...existingAliases])];
      const updatedOfficialPayload = {
        ...officialDoc.payload,
        id: pair.officialCode,
        syncKey: pair.syncKey,
        profilePic: pickBestCloudinaryPhoto(officialDoc.payloadPic, officialDoc.topLevelPic),
        aliasIds: mergedAliases,
        isDeleted: false,
        deleted: false,
        updatedAt: now
      };
      await setDoc(doc(firestore, 'Osras', pair.syncKey, 'children', officialDoc.docId), buildCloudDoc(updatedOfficialPayload), { merge: true });
    }

    if (dupDoc) {
      const archivedPayload = {
        ...dupDoc.payload,
        id: pair.archiveCode,
        syncKey: pair.syncKey,
        isDeleted: true,
        deleted: true,
        mergedInto: pair.officialCode,
        mergedIntoCode: pair.officialCode,
        deletedAt: now,
        deletedBy: 'print-reference-reconciler',
        updatedAt: now
      };
      await setDoc(doc(firestore, 'Osras', pair.syncKey, 'children', dupDoc.docId), buildCloudDoc(archivedPayload), { merge: true });
      appliedLog.sameClassArchived++;
    }
  }

  // 2. Justin Kirollos Fawzy Rafla: copy valid photo from 2026-B-0gr1 -> 2026-B-tfxj (3145) & archive all 2026-B-0gr1 copies
  const justinOfficial = (cloudById.get(APPROVED_JUSTIN_RESCUE.officialCode) || []).find(d => d.syncKey === APPROVED_JUSTIN_RESCUE.officialSyncKey);
  const justinDonorCopies = cloudById.get(APPROVED_JUSTIN_RESCUE.donorCode) || [];
  const justinValidPhoto = justinDonorCopies
    .map(d => pickBestCloudinaryPhoto(d.payloadPic, d.topLevelPic))
    .find(u => isValidPhoto(u)) || '';

  if (justinOfficial && justinValidPhoto) {
    const existingAliases = Array.isArray(justinOfficial.payload.aliasIds) ? justinOfficial.payload.aliasIds : [];
    const updatedJustinPayload = {
      ...justinOfficial.payload,
      id: APPROVED_JUSTIN_RESCUE.officialCode,
      syncKey: APPROVED_JUSTIN_RESCUE.officialSyncKey,
      profilePic: justinValidPhoto,
      aliasIds: [...new Set([APPROVED_JUSTIN_RESCUE.officialCode, APPROVED_JUSTIN_RESCUE.donorCode, ...existingAliases])],
      isDeleted: false,
      deleted: false,
      photoExplicitlyRemoved: false,
      updatedAt: now
    };
    await setDoc(
      doc(firestore, 'Osras', APPROVED_JUSTIN_RESCUE.officialSyncKey, 'children', justinOfficial.docId),
      buildCloudDoc(updatedJustinPayload),
      { merge: true }
    );
    appliedLog.justinPhotoCopied = true;
  }

  for (const strayCopy of justinDonorCopies) {
    const archivedCopy = {
      ...strayCopy.payload,
      id: APPROVED_JUSTIN_RESCUE.donorCode,
      syncKey: strayCopy.syncKey,
      profilePic: justinValidPhoto || pickBestCloudinaryPhoto(strayCopy.payloadPic, strayCopy.topLevelPic),
      isDeleted: true,
      deleted: true,
      mergedInto: APPROVED_JUSTIN_RESCUE.officialCode,
      mergedIntoCode: APPROVED_JUSTIN_RESCUE.officialCode,
      movedTo: APPROVED_JUSTIN_RESCUE.officialSyncKey,
      deletedAt: strayCopy.payload.deletedAt || now,
      deletedBy: 'print-reference-reconciler',
      updatedAt: now
    };
    await setDoc(doc(firestore, 'Osras', strayCopy.syncKey, 'children', strayCopy.docId), buildCloudDoc(archivedCopy), { merge: true });
    appliedLog.justinStrayArchived++;
  }

  // 3. Clean all 18 active (B) photo fixes (c_thumb -> raw + unencrypted top-level profilePic -> encrypted payload)
  const activePhotoFixDocs = allCloudDocs.filter(d => {
    if (d.isDeleted) return false;
    if (PROTECTED_UNPRINTED_CLASSES.has(d.syncKey) && !coveredSyncKeys.has(d.syncKey)) return false;
    return hasCThumbOrTransform(d.payloadPic) || hasCThumbOrTransform(d.topLevelPic) || Boolean(d.topLevelPic);
  });

  for (const d of activePhotoFixDocs) {
    const cleanBestUrl = pickBestCloudinaryPhoto(d.payloadPic, d.topLevelPic);
    const updatedPayload = {
      ...d.payload,
      id: d.id,
      syncKey: d.syncKey,
      profilePic: cleanBestUrl,
      isDeleted: false,
      deleted: false,
      updatedAt: now
    };
    await setDoc(doc(firestore, 'Osras', d.syncKey, 'children', d.docId), buildCloudDoc(updatedPayload), { merge: true });
    appliedLog.photoFixesApplied++;
  }

  // 4. Tag the 6 previously deleted duplicates in 1066 with mergedIntoCode (active 1066 students UNTOUCHED!)
  for (const item of planC_strayDeletedDuplicates) {
    const strayDoc = (cloudById.get(item.strayCode) || []).find(d => d.syncKey === '1066' && d.isDeleted);
    if (!strayDoc) continue;
    const taggedPayload = {
      ...strayDoc.payload,
      id: item.strayCode,
      syncKey: '1066',
      isDeleted: true,
      deleted: true,
      mergedInto: item.officialCode,
      mergedIntoCode: item.officialCode,
      updatedAt: now
    };
    await setDoc(doc(firestore, 'Osras', '1066', 'children', strayDoc.docId), buildCloudDoc(taggedPayload), { merge: true });
    appliedLog.stray1066Tagged++;
  }

  console.log('\n✅ --apply FINISHED:', JSON.stringify(appliedLog, null, 2));

  // 5. Immediate Readback Verification on Firestore
  let verifiedActiveCount = 0;
  let remainingActiveCThumb = 0;
  let remainingActiveTopLevelPic = 0;
  let justinVerifiedPic = '';
  let protected1066Active = 0;

  for (const o of osras) {
    const snap = await getDocs(collection(firestore, 'Osras', o.syncKey, 'children'));
    for (const d of snap.docs) {
      if (d.id === '_placeholder') continue;
      const raw = d.data();
      if (raw?.placeholder || raw?.isPlaceholder) continue;
      const dec = raw?.payload ? decryptData(raw.payload) : raw;
      if (!dec) continue;
      const isDel = Boolean(raw.isDeleted === true || dec.isDeleted === true || raw.deleted === true || dec.deleted === true);
      if (isDel) continue;
      verifiedActiveCount++;
      if (o.syncKey === '1066') protected1066Active++;
      if (hasCThumbOrTransform(dec.profilePic)) remainingActiveCThumb++;
      if (raw.profilePic) remainingActiveTopLevelPic++;
      if (o.syncKey === '3145' && d.id === '2026-B-tfxj') justinVerifiedPic = dec.profilePic || '';
    }
  }

  console.log('\n=== POST-APPLY LIVE FIRESTORE READBACK VERIFICATION ===');
  console.log({
    verifiedActiveCount,
    protected1066Active,
    remainingActiveCThumb,
    remainingActiveTopLevelPic,
    justin3145HasValidEncryptedPhoto: isValidPhoto(justinVerifiedPic),
    justinVerifiedPic
  });
  process.exit(0);
}

main().catch(err => {
  console.error('❌ Reconciler failed:', err);
  process.exit(1);
});
