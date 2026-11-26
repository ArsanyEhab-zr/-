#!/usr/bin/env node
/**
 * STRICTLY READ-ONLY Firestore Safety Backup Script for Koinonia.
 * Dumps System/mainConfig, System/serviceActivities, and all Osras/* subcollections
 * (children, attendance, exams + grades, events) into:
 *   print-reference/firestore-backup-before-reconcile.json
 *
 * Zero writes to Firestore!
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import CryptoJS from 'crypto-js';
import { initializeApp } from 'firebase/app';
import { getFirestore, doc, getDoc, collection, getDocs } from 'firebase/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OUT_FILE = path.join(ROOT, 'print-reference', 'firestore-backup-before-reconcile.json');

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

async function main() {
  const app = initializeApp({
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID
  });
  const firestore = getFirestore(app);

  const mainConfigSnap = await getDoc(doc(firestore, 'System', 'mainConfig'));
  if (!mainConfigSnap.exists()) {
    throw new Error('System/mainConfig not found in Firestore!');
  }
  const mainConfig = mainConfigSnap.data();

  let serviceActivities = null;
  try {
    const actSnap = await getDoc(doc(firestore, 'System', 'serviceActivities'));
    if (actSnap.exists()) serviceActivities = actSnap.data();
  } catch (_) {}

  const osras = getAllOsrasFromConfig(mainConfig);
  const osrasDump = {};
  const stats = { classes: osras.length, children: 0, attendance: 0, exams: 0, grades: 0, events: 0 };

  for (const osra of osras) {
    const key = osra.syncKey;
    const [kidsSnap, attSnap, examsSnap, eventsSnap] = await Promise.all([
      getDocs(collection(firestore, 'Osras', key, 'children')),
      getDocs(collection(firestore, 'Osras', key, 'attendance')),
      getDocs(collection(firestore, 'Osras', key, 'exams')),
      getDocs(collection(firestore, 'Osras', key, 'events'))
    ]);

    const children = kidsSnap.docs.map(d => {
      const raw = d.data();
      return { docId: d.id, raw, decrypted: raw?.payload ? decryptData(raw.payload) : null };
    });
    const attendance = attSnap.docs.map(d => {
      const raw = d.data();
      return { docId: d.id, raw, decrypted: raw?.payload ? decryptData(raw.payload) : null };
    });
    const events = eventsSnap.docs.map(d => {
      const raw = d.data();
      return { docId: d.id, raw, decrypted: raw?.payload ? decryptData(raw.payload) : null };
    });

    const exams = [];
    for (const exDoc of examsSnap.docs) {
      const gradesSnap = await getDocs(collection(firestore, 'Osras', key, 'exams', exDoc.id, 'grades'));
      const grades = gradesSnap.docs.map(g => {
        const raw = g.data();
        return { docId: g.id, raw, decrypted: raw?.payload ? decryptData(raw.payload) : null };
      });
      stats.grades += grades.length;
      exams.push({ docId: exDoc.id, raw: exDoc.data(), grades });
    }

    stats.children += children.length;
    stats.attendance += attendance.length;
    stats.exams += exams.length;
    stats.events += events.length;

    osrasDump[key] = {
      meta: osra,
      children,
      attendance,
      exams,
      events
    };
  }

  // Also dump global events if present
  let globalEvents = [];
  try {
    const gEvSnap = await getDocs(collection(firestore, 'Osras', 'global', 'events'));
    globalEvents = gEvSnap.docs.map(d => {
      const raw = d.data();
      return { docId: d.id, raw, decrypted: raw?.payload ? decryptData(raw.payload) : null };
    });
  } catch (_) {}

  const snapshot = {
    meta: {
      createdAt: new Date().toISOString(),
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      stats
    },
    System: {
      mainConfig,
      serviceActivities
    },
    Osras: osrasDump,
    globalEvents
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(snapshot, null, 2), 'utf8');

  // Verify valid JSON & non-empty
  const rawText = fs.readFileSync(OUT_FILE, 'utf8');
  const parsed = JSON.parse(rawText);
  const bytes = Buffer.byteLength(rawText, 'utf8');
  console.log(`✅ Backup verified: ${OUT_FILE}`);
  console.log(`   Size: ${(bytes / 1024).toFixed(1)} KB | Valid JSON: ${Boolean(parsed?.System?.mainConfig)}`);
  console.log(`   Stats:`, JSON.stringify(parsed.meta.stats));
  process.exit(0);
}

main().catch(err => {
  console.error('❌ Backup failed:', err);
  process.exit(1);
});
