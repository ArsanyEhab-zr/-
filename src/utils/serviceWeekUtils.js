// Timezone-safe Coptic Service Week calendar math (local noon arithmetic, zero UTC drift).
// Service Week runs Thursday -> Wednesday and is anchored by its Friday date (YYYY-MM-DD).
// Thursday evening Tasbeha (تسبحة الخميس) maps +1 day forward into Friday's Service Week.

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function formatLocalDate(d = new Date()) {
    const dateObj = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dateObj.getTime())) return '';
    const year = dateObj.getFullYear();
    const month = String(dateObj.getMonth() + 1).padStart(2, '0');
    const day = String(dateObj.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

export function parseLocalDateNoon(dateStr) {
    if (!dateStr) return null;
    const clean = String(dateStr).trim().slice(0, 10);
    const match = clean.match(ISO_DATE_RE);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const d = new Date(year, month - 1, day, 12, 0, 0, 0);
    if (Number.isNaN(d.getTime())) return null;
    // Validate calendar overflow (e.g. Feb 30)
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
        return null;
    }
    return d;
}

export function addDaysLocal(dateStr, deltaDays) {
    const d = parseLocalDateNoon(dateStr);
    if (!d) return '';
    d.setDate(d.getDate() + Number(deltaDays || 0));
    return formatLocalDate(d);
}

/**
 * Maps any calendar date (YYYY-MM-DD) to its Service Week Friday anchor (YYYY-MM-DD).
 *
 * Service Week window = Thursday (4) .. Wednesday (3):
 *   Thu (4) => +1 day (maps into tomorrow's Friday)
 *   Fri (5) =>  0 days
 *   Sat (6) => -1 day
 *   Sun (0) => -2 days
 *   Mon (1) => -3 days
 *   Tue (2) => -4 days
 *   Wed (3) => -5 days
 */
export function getServiceWeekFriday(dateStr) {
    const d = parseLocalDateNoon(dateStr);
    if (!d) return String(dateStr || '').trim().slice(0, 10);
    const dow = d.getDay(); // 0=Sun .. 4=Thu, 5=Fri, 6=Sat
    const daysSinceThursday = (dow - 4 + 7) % 7; // Thu=0, Fri=1, Sat=2, Sun=3, Mon=4, Tue=5, Wed=6
    const offsetToFriday = 1 - daysSinceThursday; // Thu=+1, Fri=0, Sat=-1 .. Wed=-5
    d.setDate(d.getDate() + offsetToFriday);
    return formatLocalDate(d);
}

/**
 * Returns full Service Week range metadata for a given date.
 */
export function getServiceWeekRange(dateStr) {
    const safeDate = dateStr ? String(dateStr).trim().slice(0, 10) : formatLocalDate();
    const fridayDate = getServiceWeekFriday(safeDate);
    const thursdayDate = addDaysLocal(fridayDate, -1);
    const wednesdayDate = addDaysLocal(fridayDate, 5);
    return {
        weekId: fridayDate,
        thursdayDate,
        fridayDate,
        startDate: thursdayDate,
        endDate: wednesdayDate,
        tasbehaDates: [thursdayDate, fridayDate]
    };
}

/**
 * Resolves the canonical Service Week ID (Friday YYYY-MM-DD) for any attendance record.
 * Never mutates record.date; works retroactively on 100% of historical records.
 */
export function getAttendanceServiceWeekId(record) {
    if (!record) return '';
    const explicit = String(record.serviceWeekId || '').trim().slice(0, 10);
    if (ISO_DATE_RE.test(explicit) && parseLocalDateNoon(explicit)) {
        return explicit;
    }
    const rawDate = record.date || record.weekDate || '';
    if (!rawDate) return '';
    return getServiceWeekFriday(rawDate);
}

export function isThursday(dateStr) {
    const d = parseLocalDateNoon(dateStr);
    return Boolean(d && d.getDay() === 4);
}

export function isFriday(dateStr) {
    const d = parseLocalDateNoon(dateStr);
    return Boolean(d && d.getDay() === 5);
}

/**
 * Returns all Friday YYYY-MM-DD strings in a given year and 0-based monthIndex.
 */
export function getFridaysOfMonth(year, monthIndex) {
    const fridays = [];
    const cursor = new Date(year, monthIndex, 1, 12, 0, 0, 0);
    while (cursor.getMonth() === monthIndex) {
        if (cursor.getDay() === 5) {
            fridays.push(formatLocalDate(cursor));
        }
        cursor.setDate(cursor.getDate() + 1);
    }
    return fridays;
}
