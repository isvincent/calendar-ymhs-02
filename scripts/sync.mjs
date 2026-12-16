// 楊梅高中行事曆同步腳本
// 抓取 8 本公開 Google 日曆的 iCalendar (ICS) 資料，解析後寫入 data/events.json。
// 無外部相依套件，需要 Node.js 18 以上（內建 fetch）。
// 本機執行：node scripts/sync.mjs

import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// 要同步的日曆。id 是 Google 日曆 ID，name 是抓不到日曆名稱時的備用顯示名，
// color 是前端顯示用的顏色。要增減日曆，改這個陣列即可。
export const CALENDARS = [
  { id: 'calendar@ymhs.tyc.edu.tw', name: '學校行事曆', color: '#8a5a2b' },
  { id: 'c_08u857sd2lpto61ipblurdgej8@group.calendar.google.com', name: '圖書館', color: '#d97706' },
  { id: 'c_keqn8cl3cto6ua47odlrhs9qkc@group.calendar.google.com', name: '學務處', color: '#dc2626' },
  { id: 'c_hscldi6ihja5u44matubm1ebi4@group.calendar.google.com', name: '實習處', color: '#7c3aed' },
  { id: 'c_csl9j3a43p3hcrs31q3tts21p0@group.calendar.google.com', name: '教務處', color: '#2563eb' },
  { id: 'c_cf8505cff2fdee51a531c7c5e2e4ed7954db783cef6148cd756d0a020b650e22@group.calendar.google.com', name: '秘書', color: '#db2777' },
  { id: 'c_i0o701vhndfjuqia24d37002qo@group.calendar.google.com', name: '總務處', color: '#0891b2' },
  { id: 'c_lbigaf9hd5kiqpvffs59tvmke8@group.calendar.google.com', name: '輔導室', color: '#059669' },
];

// 同步的時間範圍：過去 60 天到未來 550 天（約一個半學年）
const PAST_DAYS = 60;
const FUTURE_DAYS = 550;
const DAY_MS = 86400000;

// ---------- ICS 基本解析 ----------

export function unfoldLines(text) {
  return text
    .replace(/\r\n[ \t]/g, '')
    .replace(/\n[ \t]/g, '')
    .split(/\r\n|\n/)
    .filter((line) => line.length > 0);
}

function parseProperty(line) {
  const colon = line.indexOf(':');
  if (colon === -1) return null;
  const left = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const parts = left.split(';');
  const name = parts[0].toUpperCase();
  const params = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name, params, value };
}

export function parseIcs(text) {
  const lines = unfoldLines(text);
  let calName = null;
  const events = [];
  let current = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      current = [];
      continue;
    }
    if (line === 'END:VEVENT') {
      if (current) events.push(current);
      current = null;
      continue;
    }
    const prop = parseProperty(line);
    if (!prop) continue;
    if (current) current.push(prop);
    else if (prop.name === 'X-WR-CALNAME') calName = unescapeText(prop.value);
  }
  return { calName, events };
}

function unescapeText(value) {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function getProp(props, name) {
  return props.find((p) => p.name === name) || null;
}
function getProps(props, name) {
  return props.filter((p) => p.name === name);
}

// 計算某個時區在指定時刻的 UTC offset（毫秒）
function tzOffsetMs(timeZone, date) {
  if (timeZone === 'Asia/Taipei' || timeZone === 'Asia/Taipei'.toLowerCase()) return 8 * 3600000;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(date);
    const m = Object.fromEntries(parts.map((p) => [p.type, Number(p.value)]));
    const asUtc = Date.UTC(m.year, m.month - 1, m.day, m.hour, m.minute, m.second);
    return asUtc - date.getTime();
  } catch {
    return 8 * 3600000; // 不認得的時區，退回台北時間
  }
}

// 解析 ICS 日期值，回傳 { time: 毫秒時間戳, allDay: 是否整天, dateStr: 'YYYY-MM-DD' }
export function parseDateValue(value, params = {}) {
  const v = value.trim();
  let m = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) {
    const dateStr = `${m[1]}-${m[2]}-${m[3]}`;
    return { time: Date.parse(`${dateStr}T00:00:00+08:00`), allDay: true, dateStr };
  }
  m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  const wallAsUtc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  if (z) return { time: wallAsUtc, allDay: false };
  const tz = params.TZID || 'Asia/Taipei';
  const offset = tzOffsetMs(tz, new Date(wallAsUtc));
  return { time: wallAsUtc - offset, allDay: false };
}

function parseDuration(value) {
  const m = value.trim().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  const sign = m[1] === '-' ? -1 : 1;
  const ms = ((+m[2] || 0) * 7 + (+m[3] || 0)) * DAY_MS
    + ((+m[4] || 0) * 3600 + (+m[5] || 0) * 60 + (+m[6] || 0)) * 1000;
  return sign * ms;
}

// ---------- 重複事件 (RRULE) 展開 ----------

const WEEKDAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

function parseRrule(value) {
  const rule = {};
  for (const part of value.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) rule[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
  }
  return rule;
}

// 以台北時間的牆上時鐘做日期運算（台灣無夏令時間，加減整天不會漂移）
function taipeiParts(time) {
  const d = new Date(time + 8 * 3600000);
  return {
    year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate(),
    weekday: d.getUTCDay(),
    timeOfDay: ((d.getUTCHours() * 60 + d.getUTCMinutes()) * 60 + d.getUTCSeconds()) * 1000,
  };
}
function taipeiTime(year, month, day, timeOfDay) {
  return Date.UTC(year, month, day) + timeOfDay - 8 * 3600000;
}

export function expandRrule(startTime, rruleValue, windowStart, windowEnd) {
  const rule = parseRrule(rruleValue);
  const freq = (rule.FREQ || '').toUpperCase();
  const interval = Math.max(1, parseInt(rule.INTERVAL || '1', 10));
  const countLimit = rule.COUNT ? parseInt(rule.COUNT, 10) : Infinity;
  let until = Infinity;
  if (rule.UNTIL) {
    const u = parseDateValue(rule.UNTIL, {});
    if (u) until = u.allDay ? u.time + DAY_MS - 1 : u.time;
  }
  const start = taipeiParts(startTime);
  const results = [];
  let generated = 0;
  const MAX = 2000;

  function consider(t) {
    if (t < startTime || t > until) return 'skip';
    generated += 1;
    if (generated > countLimit) return 'stop';
    if (t >= windowStart && t <= windowEnd) results.push(t);
    if (t > windowEnd) return 'stop';
    return 'ok';
  }

  if (freq === 'DAILY') {
    for (let i = 0; i < MAX; i += 1) {
      if (consider(startTime + i * interval * DAY_MS) === 'stop') break;
    }
  } else if (freq === 'WEEKLY') {
    const days = rule.BYDAY
      ? rule.BYDAY.split(',').map((d) => WEEKDAYS[d.trim().slice(-2)]).filter((d) => d !== undefined)
      : [start.weekday];
    // 本週週日 00:00（台北）
    const firstSunday = taipeiTime(start.year, start.month, start.day - start.weekday, 0);
    outer: for (let w = 0; w < MAX; w += 1) {
      const weekStart = firstSunday + w * interval * 7 * DAY_MS;
      if (weekStart > windowEnd && weekStart > until) break;
      for (const day of [...days].sort((a, b) => a - b)) {
        const t = weekStart + day * DAY_MS + start.timeOfDay;
        if (consider(t) === 'stop') break outer;
      }
    }
  } else if (freq === 'MONTHLY' || freq === 'YEARLY') {
    const monthStep = freq === 'MONTHLY' ? interval : interval * 12;
    outer: for (let i = 0; i < MAX; i += 1) {
      const monthIndex = start.month + i * monthStep;
      const year = start.year + Math.floor(monthIndex / 12);
      const month = ((monthIndex % 12) + 12) % 12;
      const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      let days = [];
      if (rule.BYMONTHDAY) {
        days = rule.BYMONTHDAY.split(',').map((d) => {
          const n = parseInt(d, 10);
          return n > 0 ? n : daysInMonth + n + 1;
        });
      } else if (rule.BYDAY) {
        for (const token of rule.BYDAY.split(',')) {
          const m = token.trim().match(/^([+-]?\d+)?([A-Z]{2})$/);
          if (!m) continue;
          const wd = WEEKDAYS[m[2]];
          const matches = [];
          for (let d = 1; d <= daysInMonth; d += 1) {
            if (new Date(Date.UTC(year, month, d)).getUTCDay() === wd) matches.push(d);
          }
          if (m[1]) {
            const n = parseInt(m[1], 10);
            const picked = n > 0 ? matches[n - 1] : matches[matches.length + n];
            if (picked) days.push(picked);
          } else {
            days.push(...matches);
          }
        }
      } else {
        days = [Math.min(start.day, daysInMonth)];
      }
      for (const day of [...new Set(days)].sort((a, b) => a - b)) {
        if (day < 1 || day > daysInMonth) continue;
        const t = taipeiTime(year, month, day, start.timeOfDay);
        if (consider(t) === 'stop') break outer;
      }
      if (taipeiTime(year, month, 1, 0) > windowEnd && taipeiTime(year, month, 1, 0) > until) break;
    }
  } else {
    // 不支援的頻率（例如 HOURLY）：只保留第一次
    if (startTime >= windowStart && startTime <= windowEnd) results.push(startTime);
  }
  return results;
}

// ---------- 把一本日曆的 VEVENT 轉成輸出事件 ----------

export function convertEvents(rawEvents, calendarIndex, windowStart, windowEnd) {
  const masters = [];
  const overrides = new Map(); // uid -> Map(原開始時間 -> props)
  for (const props of rawEvents) {
    const status = getProp(props, 'STATUS');
    if (status && status.value.toUpperCase() === 'CANCELLED') continue;
    const recurrenceId = getProp(props, 'RECURRENCE-ID');
    const uid = getProp(props, 'UID')?.value || '';
    if (recurrenceId && uid) {
      const parsed = parseDateValue(recurrenceId.value, recurrenceId.params);
      if (!overrides.has(uid)) overrides.set(uid, new Map());
      if (parsed) overrides.get(uid).set(parsed.time, props);
    } else {
      masters.push(props);
    }
  }

  const out = [];
  function emit(props, startParsed, endTime) {
    const title = unescapeText(getProp(props, 'SUMMARY')?.value || '(無標題)');
    const uid = getProp(props, 'UID')?.value || title;
    const event = {
      id: `${calendarIndex}:${uid}:${startParsed.time}`,
      calendar: calendarIndex,
      title,
      allDay: startParsed.allDay,
      start: startParsed.allDay
        ? taipeiDateStr(startParsed.time)
        : new Date(startParsed.time).toISOString(),
      end: startParsed.allDay
        ? taipeiDateStr(endTime)
        : new Date(endTime).toISOString(),
    };
    const location = getProp(props, 'LOCATION');
    if (location && unescapeText(location.value)) event.location = unescapeText(location.value);
    const description = getProp(props, 'DESCRIPTION');
    if (description && unescapeText(description.value)) {
      event.description = unescapeText(description.value).slice(0, 2000);
    }
    out.push(event);
  }

  function durationOf(props, startParsed) {
    const dtend = getProp(props, 'DTEND');
    if (dtend) {
      const end = parseDateValue(dtend.value, dtend.params);
      if (end) return Math.max(0, end.time - startParsed.time);
    }
    const duration = getProp(props, 'DURATION');
    if (duration) return parseDuration(duration.value);
    return startParsed.allDay ? DAY_MS : 3600000;
  }

  for (const props of masters) {
    const dtstart = getProp(props, 'DTSTART');
    if (!dtstart) continue;
    const startParsed = parseDateValue(dtstart.value, dtstart.params);
    if (!startParsed) continue;
    const duration = durationOf(props, startParsed);
    const uid = getProp(props, 'UID')?.value || '';
    const uidOverrides = overrides.get(uid) || new Map();

    const exdates = new Set();
    for (const ex of getProps(props, 'EXDATE')) {
      for (const piece of ex.value.split(',')) {
        const parsed = parseDateValue(piece, ex.params);
        if (parsed) exdates.add(parsed.time);
      }
    }

    const rrule = getProp(props, 'RRULE');
    const occurrences = rrule
      ? expandRrule(startParsed.time, rrule.value, windowStart, windowEnd)
      : [startParsed.time];

    for (const t of occurrences) {
      if (exdates.has(t)) continue;
      if (uidOverrides.has(t)) continue; // 已被修改的單次事件，改用 override 版本
      if (t + duration < windowStart || t > windowEnd) continue;
      emit(props, { time: t, allDay: startParsed.allDay }, t + duration);
    }
    // override 事件本身（時間可能已改到別的時刻）
    for (const overrideProps of uidOverrides.values()) {
      const oStart = getProp(overrideProps, 'DTSTART');
      if (!oStart) continue;
      const oParsed = parseDateValue(oStart.value, oStart.params);
      if (!oParsed) continue;
      const oDuration = durationOf(overrideProps, oParsed);
      if (oParsed.time + oDuration < windowStart || oParsed.time > windowEnd) continue;
      emit(overrideProps, oParsed, oParsed.time + oDuration);
    }
    overrides.delete(uid);
  }

  // 沒有 master 的 override（少見），直接當一般事件
  for (const uidOverrides of overrides.values()) {
    for (const props of uidOverrides.values()) {
      const dtstart = getProp(props, 'DTSTART');
      if (!dtstart) continue;
      const startParsed = parseDateValue(dtstart.value, dtstart.params);
      if (!startParsed) continue;
      const duration = durationOf(props, startParsed);
      if (startParsed.time + duration < windowStart || startParsed.time > windowEnd) continue;
      emit(props, startParsed, startParsed.time + duration);
    }
  }

  return out;
}

function taipeiDateStr(time) {
  const p = taipeiParts(time);
  const mm = String(p.month + 1).padStart(2, '0');
  const dd = String(p.day).padStart(2, '0');
  return `${p.year}-${mm}-${dd}`;
}

// ---------- 主程式 ----------

async function fetchCalendar(cal) {
  const url = `https://calendar.google.com/calendar/ical/${encodeURIComponent(cal.id)}/public/basic.ics`;
  const res = await fetch(url, { headers: { 'User-Agent': 'ymhs-calendar-sync/1.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function main() {
  const now = Date.now();
  const windowStart = now - PAST_DAYS * DAY_MS;
  const windowEnd = now + FUTURE_DAYS * DAY_MS;
  const calendars = [];
  const events = [];
  const errors = [];

  for (let i = 0; i < CALENDARS.length; i += 1) {
    const cal = CALENDARS[i];
    try {
      const text = await fetchCalendar(cal);
      const { calName, events: rawEvents } = parseIcs(text);
      const converted = convertEvents(rawEvents, i, windowStart, windowEnd);
      calendars.push({ id: cal.id, name: calName || cal.name, color: cal.color, count: converted.length });
      events.push(...converted);
      console.log(`${calName || cal.name}: ${converted.length} 筆`);
    } catch (err) {
      console.error(`${cal.name} 同步失敗：${err.message}`);
      calendars.push({ id: cal.id, name: cal.name, color: cal.color, count: 0, error: err.message });
      errors.push({ calendar: cal.name, message: err.message });
    }
  }

  if (errors.length === CALENDARS.length) {
    console.error('全部日曆都同步失敗，保留舊資料不覆寫。');
    process.exit(1);
  }

  events.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.title.localeCompare(b.title, 'zh-Hant')));

  const payload = {
    generatedAt: new Date().toISOString(),
    timezone: 'Asia/Taipei',
    calendars,
    errors,
    events,
  };

  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  await mkdir(join(root, 'data'), { recursive: true });
  await writeFile(join(root, 'data', 'events.json'), JSON.stringify(payload), 'utf8');
  console.log(`完成：共 ${events.length} 筆活動，已寫入 data/events.json`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
