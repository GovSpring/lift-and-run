"use strict";
// Lift & Run tracker. All data stays in this browser's localStorage.
//
// Scheduling: the plan is a sequence of program days ("slots": 0 = week 1, day 1).
// Calendar dates map onto it through anchors, { date, slot } pairs. A date's slot is the
// latest anchor on or before it plus the days since. Picking "today is day X" adds an
// anchor there and drops later ones, so every following day lines up in order.
// A logged day stores its own slot, so changing the schedule never relabels history.

const STORE_KEY = "lifttrack.v1";
const $app = document.getElementById("app");

const BAND_PALETTE = [
  { n: "Yellow", c: "#f2c230" }, { n: "Orange", c: "#f08a24" }, { n: "Red", c: "#e0413a" },
  { n: "Pink", c: "#ec6aa0" }, { n: "Purple", c: "#8a5cf0" }, { n: "Blue", c: "#2f7fe0" },
  { n: "Green", c: "#2fae5e" }, { n: "Grey", c: "#9aa0a8" }, { n: "Black", c: "#26282e" },
];
const DEFAULT_BAND_COLORS = [null, 0, 1, 2, 5, 8]; // palette index for band levels 1–5

const ICONS = {
  lift: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
  band: '<path d="M4 7.5c5 3 11 3 16 0M4 16.5c5-3 11-3 16 0"/><path d="M4 7.5v9M20 7.5v9"/>',
  run: '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h7.5a3.5 3.5 0 0 0 0-7h-7a3.5 3.5 0 0 1 0-7H16"/>',
  rest: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  none: '<circle cx="12" cy="12" r="8"/>',
  today: '<path d="M12 3v2M12 19v2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M3 12h2M19 12h2M5.6 18.4 7 17M17 7l1.4-1.4"/><circle cx="12" cy="12" r="4"/>',
  plan: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M4 10h16"/>',
  progress: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  chevL: '<path d="M15 5l-7 7 7 7"/>',
  chevR: '<path d="M9 5l7 7-7 7"/>',
  chevD: '<path d="M6 9l6 6 6-6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  alert: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17h.01"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.4 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
  scale: '<path d="M5 20h14M12 4v16M5 8h14M5 8l-2.5 6a2.5 2.5 0 0 0 5 0zM19 8l-2.5 6a2.5 2.5 0 0 0 5 0z"/>',
  sets: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
};
function icon(name, cls = "") { return `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ""}</svg>`; }

// ---------- state ----------
let db = load();
const ui = { tab: "today", date: todayISO(), open: {}, timer: null, sheet: null, planWeek: null };

function load() {
  let data = null;
  try { data = JSON.parse(localStorage.getItem(STORE_KEY)); } catch (e) { data = null; }
  if (!data || typeof data !== "object") data = { settings: {}, logs: {} };
  data.settings = Object.assign({}, DEFAULT_SETTINGS, data.settings || {});
  const s = data.settings;
  s.weekTypes = s.weekTypes || {};
  if (!Array.isArray(s.anchors) || !s.anchors.length) s.anchors = [{ date: s.startDate || DEFAULT_SETTINGS.startDate, slot: 0 }];
  s.anchors.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (!Array.isArray(s.bandColors) || s.bandColors.length !== 6) s.bandColors = DEFAULT_BAND_COLORS.slice();
  data.logs = data.logs || {};
  for (const [d, day] of Object.entries(data.logs)) {
    normalizeDay(day);
    if (day.slot == null) day.slot = anchorSlot(s.anchors, d);
  }
  return data;
}
function normalizeDay(day) {
  day.lifts = day.lifts || {};
  for (const e of Object.values(day.lifts)) {
    e.sets = (e.sets || []).map((s) => (Array.isArray(s) ? { w: s[0], r: s[1], done: true } : s));
    if (e.rir === undefined) e.rir = null;
  }
}
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(db)); }
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// ---------- dates ----------
function pad(n) { return String(n).padStart(2, "0"); }
function toISO(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function fromISO(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
function todayISO() { return toISO(new Date()); }
function addDays(iso, n) { const d = fromISO(iso); d.setDate(d.getDate() + n); return toISO(d); }
function daysBetween(a, b) { return Math.round((fromISO(b) - fromISO(a)) / 86400000); }
function fmtDate(iso, opts) { return fromISO(iso).toLocaleDateString(undefined, opts || { weekday: "short", month: "short", day: "numeric" }); }
function fmtMD(iso) { return fmtDate(iso, { month: "short", day: "numeric" }); }

// ---------- the schedule ----------
function totalDays() { return db.settings.weeks * 7; }
function anchorSlot(anchors, iso) {
  let a = anchors[0];
  for (const x of anchors) if (x.date <= iso) a = x;
  return a.slot + daysBetween(a.date, iso);
}
function slotOf(iso) {
  const log = db.logs[iso];
  return log && log.slot != null ? log.slot : anchorSlot(db.settings.anchors, iso);
}
function weekOfSlot(slot) { return Math.floor(slot / 7) + 1; }
function weekOf(iso) { return weekOfSlot(slotOf(iso)); }
function inPlanSlot(slot) { return slot >= 0 && slot < totalDays(); }
function inPlan(iso) { return inPlanSlot(slotOf(iso)); }
function weekType(week) { return db.settings.weekTypes[week] || "normal"; }
function dayInWeek(slot) { return ((slot % 7) + 7) % 7; }

function slotPlan(slot) {
  if (!inPlanSlot(slot)) return null;
  const week = weekOfSlot(slot);
  const layout = WEEK_LAYOUT[dayInWeek(slot)];
  const plan = Object.assign({ slot, week, type: weekType(week) }, layout);
  if (layout.kind === "lift") {
    plan.name = SESSIONS[layout.session].name;
    plan.exercises = SESSIONS[layout.session].exercises(week);
  }
  if (layout.kind === "run") plan.km = RUNS[layout.run][week - 1];
  return plan;
}
function dayPlan(iso) { return slotPlan(slotOf(iso)); }

// Make `slot` the program day on `iso`; every later day follows in order.
function setDay(iso, slot) {
  const s = db.settings;
  s.anchors = s.anchors.filter((a) => a.date < iso);
  s.anchors.push({ date: iso, slot });
  for (const [d, log] of Object.entries(db.logs)) {
    if (d === iso) log.slot = slot;
    else if (d > iso && !hasContent(log)) delete log.slot;
  }
  s.dayConfirmed = true;
  save();
}
function hasContent(log) {
  if (!log) return false;
  return Object.values(log.lifts || {}).some((e) => e.warm || heavySetsDone(e).length) || !!(log.run && log.run.km) || !!log.note;
}

// slot → { date, logged }: where each program day falls. Today and later wins (that's the
// live schedule), then a logged day, then the latest date.
function slotCalendar() {
  const s = db.settings, n = totalDays(), today = todayISO();
  const a0 = s.anchors[0];
  const logDates = Object.keys(db.logs).sort();
  let d = addDays(a0.date, -Math.max(0, a0.slot));
  if (logDates[0] && logDates[0] < d) d = logDates[0];
  const lastFixed = [s.anchors[s.anchors.length - 1].date, logDates[logDates.length - 1] || "", today].sort().pop();
  const map = {};
  for (let i = 0; i < 1200; i++, d = addDays(d, 1)) {
    const slot = slotOf(d);
    if (inPlanSlot(slot)) {
      const logged = hasContent(db.logs[d]);
      const cur = map[slot];
      if (!cur || (d >= today && cur.date < today) || (cur.date < today && (logged || !cur.logged))) map[slot] = { date: d, logged };
    }
    if (slot >= n && d >= lastFixed) break;
  }
  return map;
}

function kindOf(p) {
  if (!p) return "none";
  if (p.kind === "lift") return p.session === "bands" ? "band" : "lift";
  if (p.kind === "run" && p.km) return "run";
  return "rest";
}
function tone(k) { return k === "band" ? "lift" : k; }
function planTitle(p) { return p.kind === "run" && !p.km ? "Rest day" : p.name; }
function planDetail(p, short) {
  if (p.kind === "lift") return p.session === "bands" && !short ? "Physio + bands + leg press" : `${p.exercises.length} exercises`;
  if (p.kind === "run") return p.km ? `${p.km} km${p.run === "optional" ? ", optional" : ""}` : "No run this week";
  return "Rest";
}
function dayLabel(slot) { return `Week ${weekOfSlot(slot)} · Day ${dayInWeek(slot) + 1}`; }

// ---------- progression engine ----------
function stepFor(ex) { return ex.unit === "band" ? db.settings.bandStep : db.settings.lbStep; }
function roundTo(x, step) { return Math.round(x / step) * step; }
function heavySetsDone(entry) { return (entry.sets || []).filter((s) => s.done); }

// Most recent logged entry for an exercise before `iso`, skipping Form focus weeks.
function lastEntry(id, iso) {
  const dates = Object.keys(db.logs).filter((d) => d < iso).sort().reverse();
  for (const d of dates) {
    const e = db.logs[d].lifts && db.logs[d].lifts[id];
    if (e && heavySetsDone(e).length && !(inPlan(d) && weekType(weekOf(d)) === "light")) return { date: d, entry: e };
  }
  return null;
}

// What to aim for on `iso`: { weight, aim, sets, why }
function target(id, iso, ignoreType) {
  const ex = EXERCISES[id];
  const [lo, hi] = ex.reps;
  const step = stepFor(ex);
  const type = !ignoreType && inPlan(iso) ? weekType(weekOf(iso)) : "normal";
  let weight = ex.unit === "bw" ? null : ex.start;
  let aim = Math.round((lo + hi) / 2);
  let why = ex.start == null && ex.unit === "lb" ? "First time: pick a weight that feels hard by the last rep." : "Starting point from the plan.";
  const last = lastEntry(id, iso);
  if (last) {
    const sets = heavySetsDone(last.entry);
    const lastW = sets[sets.length - 1].w;
    const minR = Math.min(...sets.map((s) => s.r));
    const planned = last.entry.planned || 2;
    const rir = last.entry.rir;
    const said = `Last time: ${fmtLoad(ex, lastW)} × ${sets.map((s) => s.r).join(", ")}.`;
    weight = ex.unit === "bw" ? null : lastW;
    aim = Math.min(hi, Math.max(lo, minR + 1));
    if (last.entry.sharp) {
      aim = lo;
      why = `${said} Sharp pain logged, so it stays the same. Tell the physio if it happens again.`;
    } else if (sets.length >= planned && minR >= hi && rir != null && rir >= 1 && last.entry.sharp !== null) {
      if (ex.unit === "bw") { aim = hi; why = `${said} Top of the range: slow the reps down or add a pause.`; }
      else {
        weight = ex.unit === "band" ? Math.min(5, lastW + step) : lastW + step;
        aim = lo;
        why = `${said} Top of the range with reps to spare, so it goes up.`;
      }
    } else if (rir == null || last.entry.sharp === null) {
      why = `${said} Beat it by a rep. (Answer both questions after your last set so the weight can go up.)`;
    } else {
      why = `${said} Beat it by a rep.`;
    }
  }
  const sets = WEEK_TYPES[type].heavySets;
  if (type === "light" && weight != null) {
    weight = ex.unit === "band" ? Math.max(1, weight - 1) : Math.max(step, roundTo(weight * WEEK_TYPES.light.lightFactor, step));
    aim = hi;
    why = "Form focus: slow, clean reps to the top of the range. Targets don't move this week.";
  }
  if (ex.physio) why = "Physio exercise: do it the way the physio showed you.";
  return { weight, aim, sets, why, type };
}

function bandColor(level) { return BAND_PALETTE[db.settings.bandColors[level] ?? 0].c; }
function bandDot(level) { return `<i class="bdot" style="background:${bandColor(level)}"></i>`; }
function fmtLoad(ex, w) {
  if (w == null || w === "") return ex.unit === "bw" ? "Bodyweight" : "Find a weight";
  if (ex.unit === "band") return `${BANDS[w] || "Band " + w} band`;
  if (ex.unit === "bw") return "Bodyweight";
  return `${+w} lb${ex.perHand ? " each" : ""}`;
}
function loadHTML(ex, w) {
  if (ex.unit === "band" && w) return `${bandDot(w)}${esc(BANDS[w])} band`;
  return esc(fmtLoad(ex, w));
}

// ---------- log helpers ----------
function dayLog(iso, create) {
  if (!db.logs[iso] && create) db.logs[iso] = { lifts: {}, slot: slotOf(iso) };
  return db.logs[iso];
}
function liftEntry(iso, id, create) {
  const day = dayLog(iso, create);
  if (!day) return null;
  if (!day.lifts[id] && create) {
    const t = target(id, iso);
    day.lifts[id] = { planned: t.sets, warm: false, sets: Array.from({ length: t.sets }, () => ({ w: t.weight, r: t.aim, done: false })), rir: null, sharp: null, knee: null }; // sharp: null = not answered yet
  }
  return day.lifts[id];
}
// What one check covers for a one-sided exercise: "both legs", "both sides", "both ways".
function bothSides(ex) { return ex.side ? { "each leg": "both legs", "each side": "both sides", "each way": "both ways" }[ex.side] || "both sides" : ""; }
function viewSets(iso, id) {
  const e = liftEntry(iso, id, false);
  const t = target(id, iso);
  if (e) {
    while (e.sets.length < t.sets) e.sets.push({ w: e.sets[e.sets.length - 1]?.w ?? t.weight, r: t.aim, done: false });
    if (!heavySetsDone(e).length) e.planned = t.sets;
    return e.sets;
  }
  return Array.from({ length: t.sets }, () => ({ w: t.weight, r: t.aim, done: false }));
}
function isComplete(iso, id) {
  const e = liftEntry(iso, id, false);
  return !!e && heavySetsDone(e).length >= (e.planned || target(id, iso).sets);
}
// Every set done, but the sharp-pain question is still open.
function painUnanswered(iso, id) { return isComplete(iso, id) && liftEntry(iso, id, false).sharp === null; }
function liftDayStarted(iso) {
  const d = db.logs[iso];
  return !!d && Object.values(d.lifts || {}).some((e) => heavySetsDone(e).length);
}
function dayStatus(iso) {
  const p = dayPlan(iso), log = db.logs[iso];
  if (!p || !log) return "";
  if (p.kind === "lift") {
    const n = p.exercises.filter((id) => isComplete(iso, id)).length;
    return n === p.exercises.length ? "done" : n || liftDayStarted(iso) ? "partial" : "";
  }
  if (p.kind === "run") return log.run && log.run.km ? "done" : "";
  return "";
}

// ---------- rendering ----------
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

function render() {
  const scroll = window.scrollY;
  const views = { today: viewToday, plan: viewPlan, progress: viewProgress, more: viewMore };
  $app.innerHTML = `
    <main class="screen">${views[ui.tab]()}</main>
    ${timerBar()}
    <nav class="tabs" aria-label="Sections">
      ${tabBtn("today", "Today")}${tabBtn("plan", "Plan")}${tabBtn("progress", "Progress")}${tabBtn("more", "More")}
    </nav>
    ${ui.sheet ? sheetPick() : ""}`;
  document.body.classList.toggle("sheet-open", !!ui.sheet || !!ui.timer?.big);
  document.body.classList.toggle("resting", !!ui.timer);
  window.scrollTo(0, scroll);
}
function tabBtn(id, label) {
  return `<button class="tab ${ui.tab === id ? "on" : ""}" data-act="tab" data-tab="${id}" ${ui.tab === id ? 'aria-current="page"' : ""}>${icon(id)}<span>${label}</span></button>`;
}
function showToast(msg) {
  let el = document.getElementById("toast");
  if (!el) { el = document.createElement("div"); el.id = "toast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
  el.textContent = msg;
  requestAnimationFrame(() => el.classList.add("show"));
  clearTimeout(showToast.t);
  showToast.t = setTimeout(() => el.classList.remove("show"), 3200);
}

// ---------- Today ----------
function viewToday() {
  const iso = ui.date, isToday = iso === todayISO();
  const plan = dayPlan(iso);
  let out = topBar(iso, plan, isToday) + weekStrip(iso) + installHint();
  if (isToday && !db.settings.dayConfirmed) out += confirmCard(plan);
  if (!plan) return out + outOfPlan(slotOf(iso));
  if (plan.kind === "lift") out += viewLift(iso, plan);
  else if (plan.kind === "run" && (plan.km || db.logs[iso]?.run?.km)) out += viewRun(iso, plan);
  else out += viewRest(iso, plan);
  return out + upNext(iso) + dayNote(iso);
}

function topBar(iso, plan, isToday) {
  const when = isToday ? "Today" : iso < todayISO() ? "Earlier" : "Coming up";
  return `
    <header class="topbar">
      <div class="tb-date">
        <div class="eyebrow">${when}</div>
        <div class="tb-title">${esc(fmtDate(iso, { weekday: "long", month: "short", day: "numeric" }))}</div>
      </div>
      <button class="daypill" data-act="pick" aria-label="Change which plan day this is">${plan ? esc(dayLabel(plan.slot)) : "Pick your day"}${icon("chevD")}</button>
    </header>
    ${isToday ? "" : `<button class="backtoday" data-act="gotoday">${icon("chevL")}Back to today</button>`}`;
}

function weekStrip(iso) {
  const start = addDays(iso, -dayInWeek(slotOf(iso)));
  const today = todayISO();
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((d) => {
    const p = dayPlan(d), k = kindOf(p), st = dayStatus(d);
    const wd = fmtDate(d, { weekday: "narrow" });
    return `<button class="sd ${k} ${d === iso ? "sel" : ""} ${d === today ? "today" : ""} ${st}" data-act="goto" data-d="${d}"
        aria-label="${esc(fmtDate(d, { weekday: "long", month: "long", day: "numeric" }))}: ${esc(p ? planTitle(p) : "outside the plan")}${st === "done" ? ", done" : ""}">
      <span class="sd-wd">${wd}</span><span class="sd-n">${fromISO(d).getDate()}</span>
      <span class="sd-k">${st === "done" ? icon("check") : icon(k)}</span></button>`;
  }).join("");
  return `<nav class="strip" aria-label="This week">
    <button class="strip-nav" data-act="shift" data-n="-7" aria-label="Previous week">${icon("chevL")}</button>${days}
    <button class="strip-nav" data-act="shift" data-n="7" aria-label="Next week">${icon("chevR")}</button></nav>`;
}

function isInstalled() { return window.matchMedia("(display-mode: standalone)").matches || !!navigator.standalone; }
// Includes the December 20 workout that older saves came with: new installs don't have it.
function loggedDays() { return Object.keys(db.logs).filter((d) => hasContent(db.logs[d])); }
function installHint() {
  if (todayISO() < (localStorage.getItem("installLater") || "")) return "";
  const btns = `<div class="notice-b"><button class="linkbtn" data-act="installhow">Show me how</button><button class="linkbtn quiet" data-act="installlater">Later</button></div>`;
  if (isInstalled()) {
    // The Home Screen copy starts with an empty log of its own.
    if (loggedDays().length) return "";
    return `<div class="notice">${icon("download")}<div><b>Already logged workouts in your browser?</b> They don't move over by themselves.${btns}</div></div>`;
  }
  if (!/iphone|ipad|ipod/i.test(navigator.userAgent)) return "";
  return `<div class="notice">${icon("download")}<div><b>Put this on your Home Screen.</b> Your log is safer there and it works offline.${btns}</div></div>`;
}
function installCard() {
  const importBtn = `<label class="secondary filebtn">Import backup<input type="file" accept="application/json,.json" data-input="import" hidden></label>`;
  if (isInstalled()) return `<section class="card form" id="install">
      <h3>Your Home Screen app</h3>
      <p class="done-line">${icon("check")}<span>You're using it now.</span></p>
      <p class="muted small">Workouts missing? This app keeps its own log. Open Lift &amp; Run where you logged them (Safari, or the link in your email), go to More, tap <b>Export backup</b>, then come back here and import it.</p>
      ${loggedDays().length ? "" : importBtn}
    </section>`;
  const has = loggedDays().length;
  const steps = [
    has ? `<b>Save your log first.</b> The Home Screen app starts empty.<button class="secondary sm" data-act="export">${icon("download")}Export backup</button>` : "",
    `<b>Open this page in Safari.</b> A link opened from an email or a chat may not offer the next step.<button class="secondary sm" data-act="copylink">Copy the link</button>`,
    `<b>Tap Share, then Add to Home Screen.</b> Share may be behind the menu button. Not in the list? Scroll to the bottom, tap Edit Actions and add it.`,
    `<b>Leave Open as Web App on,</b> then tap Add.`,
    `<b>Open it from your Home Screen${has ? ".</b> Go to More, tap Import backup and choose the file from step 1." : "</b> from now on, not from Safari."}`,
  ].filter(Boolean);
  return `<section class="card form" id="install">
      <h3>Put it on your iPhone</h3>
      <p class="muted small">Your log is safer there and it works offline. In a browser, Safari can clear it after 7 days without use.</p>
      <ol class="steps">${steps.map((x) => `<li><div>${x}</div></li>`).join("")}</ol>
    </section>`;
}
// "Last backup" is about this phone, so it's kept outside the log itself.
function backupLine() {
  const last = localStorage.getItem("lastBackup"), days = loggedDays();
  if (!days.length) return "";
  if (!last) return `<p class="backup-line due">${icon("alert")}<span>No backup yet. ${days.length} ${days.length === 1 ? "day" : "days"} logged.</span></p>`;
  const ago = daysBetween(last, todayISO()), due = ago >= 14 && days.some((d) => d > last);
  return `<p class="backup-line ${due ? "due" : ""}">${icon(due ? "alert" : "check")}<span>Last backup: ${ago <= 0 ? "today" : ago === 1 ? "yesterday" : `${ago} days ago`}.${due ? " Time for a new one." : ""}</span></p>`;
}

function confirmCard(plan) {
  const what = plan ? `${dayLabel(plan.slot)}: ${planTitle(plan)}` : "outside the plan";
  return `<section class="confirm">
    <b>Is today ${esc(what)}?</b>
    <p>Pick the day you're on and the rest of the plan lines up after it, one day at a time. You can change it any time with the button at the top.</p>
    <div class="btnrow"><button class="primary" data-act="confirm">Yes, that's right</button><button class="secondary" data-act="pick">Pick my day</button></div>
  </section>`;
}

function hero(plan, { kicker, title, big = "", sub = "", extra = "" }) {
  const k = kindOf(plan);
  const chip = plan && plan.type !== "normal" ? `<span class="hero-chip">${WEEK_TYPES[plan.type].label} week</span>` : "";
  return `<section class="hero ${tone(k)}">
    <div class="hero-kick">${icon(k)}<span>${esc(kicker)}</span>${chip}</div>
    <h1>${esc(title)}</h1>${big}
    ${sub ? `<p>${sub}</p>` : ""}${extra}
  </section>`;
}

const GROUP_LABELS = { hip_airplane: "Physio warm-up", knee_raise: "Band exercises", leg_press: "To finish" };

function viewLift(iso, plan) {
  const ids = plan.exercises;
  const done = ids.filter((id) => isComplete(iso, id)).length;
  if (ui.open[iso] === undefined) ui.open[iso] = ids.find((id) => !isComplete(iso, id)) || null;
  const pct = Math.round((done / ids.length) * 100);
  const heavy = WEEK_TYPES[plan.type].heavySets;
  const each = plan.type === "light" ? "Form focus: a warm-up, then 2 clean, controlled sets at about 70%." : `Each exercise: 1 warm-up set, then ${heavy} heavy sets.`;
  const sub = plan.session === "bands" ? `Physio warm-up, 5 band exercises, then leg press. ${each}` : each;
  const extra = `<div class="hero-prog"><div class="bar"><i style="width:${pct}%"></i></div><span>${done === ids.length ? "All done. Nice work!" : `${done} of ${ids.length} done`}</span></div>`;
  const seeded = db.logs[iso]?.seeded ? `<p class="muted small pad">Logged from the spreadsheet (3 working sets each).</p>` : "";
  const grouped = plan.session === "bands";
  const cards = ids.map((id, i) => (grouped && GROUP_LABELS[id] ? `<div class="groupl">${GROUP_LABELS[id]}</div>` : "") + exerciseCard(iso, id, i + 1)).join("");
  return hero(plan, { kicker: `Strength · Week ${plan.week}`, title: plan.name, sub, extra }) + seeded + `<div class="exlist">${cards}</div>`;
}

function exerciseCard(iso, id, n) {
  const ex = EXERCISES[id];
  const t = target(id, iso);
  const entry = liftEntry(iso, id, false);
  const open = ui.open[iso] === id;
  const complete = isComplete(iso, id);
  const sets = viewSets(iso, id);
  const reps = `${t.aim} ${ex.repWord || "reps"}${ex.side ? " " + ex.side : ""}`;
  const load = ex.unit === "bw" ? "" : `<b>${loadHTML(ex, t.weight)}</b> × `;
  const tags = [ex.physio ? `<span class="tag physio">Physio</span>` : "", ex.tag ? `<span class="tag">${esc(ex.tag)}</span>` : "",
    !open && painUnanswered(iso, id) ? `<span class="tag ask">Any sharp pain? Tap to answer</span>` : ""].join("");
  const pips = sets.map((s) => `<i class="${s.done ? "on" : ""}"></i>`).join("");
  const head = `
    <button class="ex-head" data-act="toggle" data-id="${id}" aria-expanded="${open}">
      <span class="ex-n ${complete ? "done" : ""}">${complete ? icon("check") : n}</span>
      <span class="ex-main">
        <span class="ex-name">${esc(ex.name)}</span>
        <span class="ex-target">${load}${esc(reps)}</span>
        ${tags ? `<span class="tags">${tags}</span>` : ""}
      </span>
      <span class="pips" aria-label="${sets.filter((s) => s.done).length} of ${sets.length} sets done">${pips}</span>
    </button>`;
  if (!open) return `<section class="ex ${complete ? "complete" : ""}">${head}</section>`;

  const warmTxt = ex.unit === "bw" ? "A few easy practice reps"
    : ex.unit === "band" ? "Lighter band, easy reps"
    : t.weight ? `About ${roundTo(t.weight / 2, stepFor(ex)) || stepFor(ex)} lb, easy reps` : "Lighter weight, easy reps";
  const anyDone = sets.some((s) => s.done);
  const next = complete && entry.sharp !== null && entry.rir != null && t.type !== "light" ? target(id, addDays(iso, 1), true) : null;
  const wHead = ex.unit === "band" ? "Band" : ex.unit === "bw" ? "" : ex.perHand ? "lb each" : "lb";
  return `
    <section class="ex open ${complete ? "complete" : ""}">
      ${head}
      <div class="ex-body">
        <p class="why">${esc(t.why)}</p>
        ${ex.side ? `<p class="sides">${icon("check")}<span><b>One check = ${bothSides(ex)}.</b> Do ${t.aim} ${ex.repWord || "reps"} ${esc(ex.side)}, then tap it.</span></p>` : ""}
        <div class="sets">
          <div class="sets-h"><span></span><span>${wHead}</span><span>${ex.repWord === "steps" ? "Steps" : "Reps"}</span><span>Done</span></div>
          <div class="set warm ${entry?.warm ? "done" : ""}">
            <span class="set-l">Warm-up</span><span class="warm-t">${warmTxt}</span>
            <button class="tick ${entry?.warm ? "on" : ""}" data-act="warm" data-id="${id}" aria-label="Warm-up done">${icon("check")}</button>
          </div>
          ${sets.map((s, i) => setRow(id, ex, s, i)).join("")}
        </div>
        ${anyDone ? feelPanel(id, ex, entry, next, complete) : `<p class="tip">Tap ${icon("check")} after each set. A ${db.settings.restSeconds}-second rest timer starts on its own${navigator.wakeLock ? " and keeps your screen on" : ""}.</p>`}
        <p class="how">${icon("info")}<span>${esc(ex.note)}</span></p>
      </div>
    </section>`;
}

function setRow(id, ex, s, i) {
  const btn = (k, d, label, sym) => `<button data-act="adj" data-id="${id}" data-i="${i}" data-k="${k}" data-d="${d}" aria-label="${label}">${sym}</button>`;
  const load = ex.unit === "bw" ? `<span class="bw">Bodyweight</span>`
    : `<div class="step">${btn("w", -1, "Lighter", "−")}
        ${ex.unit === "band"
          ? `<span class="val band">${bandDot(s.w || 1)}${esc(BANDS_SHORT[s.w || 1])}</span>`
          : `<input class="val" type="number" inputmode="decimal" step="any" value="${s.w ?? ""}" placeholder="?" data-input="w" data-id="${id}" data-i="${i}" aria-label="Weight, set ${i + 1}">`}
        ${btn("w", 1, "Heavier", "+")}</div>`;
  return `
    <div class="set ${s.done ? "done" : ""}">
      <span class="set-l">Set ${i + 1}${ex.side ? `<small>${bothSides(ex)}</small>` : ""}</span>
      ${load}
      <div class="step reps">${btn("r", -1, "One rep fewer", "−")}
        <input class="val" type="number" inputmode="numeric" value="${s.r ?? ""}" data-input="r" data-id="${id}" data-i="${i}" aria-label="Reps, set ${i + 1}">
        ${btn("r", 1, "One rep more", "+")}</div>
      <button class="tick ${s.done ? "on" : ""}" data-act="done" data-id="${id}" data-i="${i}" aria-label="Set ${i + 1} done${ex.side ? `, ${bothSides(ex)}` : ""}">${icon("check")}</button>
    </div>`;
}

// Sharp pain comes first and starts blank, so a missed question never looks like a "No".
function sharpRow(sharp, act, id, nudge) {
  const idAttr = id ? `data-id="${id}"` : "";
  return `<div class="feel-row ${nudge ? "ask" : ""}"><span>Any sharp pain?${nudge ? "<small>Answer this to finish</small>" : ""}</span>
      <div class="seg two">
        <button class="${sharp === false ? "on ok" : ""}" aria-pressed="${sharp === false}" data-act="${act}" ${idAttr} data-v="0">No</button>
        <button class="${sharp ? "on danger" : ""}" aria-pressed="${!!sharp}" data-act="${act}" ${idAttr} data-v="1">Yes</button>
      </div></div>`;
}
function feelPanel(id, ex, e, next, complete) {
  return `<div class="feel">
    ${sharpRow(e.sharp, "sharp", id, complete && e.sharp === null)}
    ${e.sharp ? `<p class="warn">${icon("alert")}<span>Stop this exercise for today and tell the physio. Aches are fine; sharp pain isn't.</span></p>` : ""}
    <div class="feel-q"><span>Reps left in the tank?</span><small>on your last set</small></div>
    <div class="seg">${[0, 1, 2, 3].map((v) => `<button class="${e.rir === v ? "on" : ""}" data-act="rir" data-id="${id}" data-v="${v}">${v === 3 ? "3+" : v}</button>`).join("")}</div>
    <div class="feel-row"><span>Knee ache <small>just for tracking</small></span><b class="kv">${e?.knee ?? "–"}</b></div>
    <input type="range" min="0" max="10" step="1" value="${e?.knee ?? 0}" data-input="knee" data-id="${id}" aria-label="Knee ache, 0 to 10">
    ${next && ex.unit !== "bw" && next.weight != null ? `<p class="nexttime">${icon("up")}<span>Next time: <b>${loadHTML(ex, next.weight)}</b>, aim for ${next.aim}</span></p>` : ""}
  </div>`;
}

function viewRun(iso, plan) {
  const r = db.logs[iso]?.run || {};
  const optional = plan.run === "optional";
  const big = plan.km ? `<div class="hero-big">${plan.km}<span>km</span></div>` : "";
  const sub = `${optional ? "Optional: skip it if you're tired. " : ""}Easy, conversational pace: you should be able to talk in full sentences.`;
  let out = hero(plan, { kicker: `Run · Week ${plan.week}`, title: plan.name, big, sub });
  if (!r.km) {
    return out + `<section class="card cta">
      <button class="primary big run" data-act="rundone">${icon("check")}Done: log ${plan.km} km</button>
      <p class="muted small center">You can change the distance and add your time after.</p></section>`;
  }
  const pace = r.km && r.min ? r.min / r.km : null;
  const paceTxt = pace ? `${Math.floor(pace)}:${pad(Math.round((pace % 1) * 60))} per km` : "Add your time";
  const stepper = (k, d, ph) => `<div class="step wide">
      <button data-act="runadj" data-k="${k}" data-d="-${d}" aria-label="Less">−</button>
      <input class="val" type="number" inputmode="decimal" step="any" value="${r[k] ?? ""}" placeholder="${ph}" data-input="run" data-k="${k}">
      <button data-act="runadj" data-k="${k}" data-d="${d}" aria-label="More">+</button></div>`;
  return out + `
    <section class="card runlog">
      <div class="logged">${icon("check")}<span>Run logged${plan.km && r.km >= plan.km ? ". Target hit!" : ""}</span></div>
      <div class="two-col">
        <div class="field"><label>Distance (km)</label>${stepper("km", 0.5, plan.km || 0)}</div>
        <div class="field"><label>Time (minutes)</label>${stepper("min", 5, "–")}</div>
      </div>
      <div class="stat"><span>Pace</span><b>${paceTxt}</b></div>
      <div class="field"><div class="feel-q"><span>How hard did it feel?</span><small>1 easy · 10 all-out</small></div>
        <div class="seg ten">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => `<button class="${r.effort === v ? "on" : ""}" data-act="runset" data-k="effort" data-v="${v}">${v}</button>`).join("")}</div></div>
      ${sharpRow(r.sharp, "runsharp", "", false)}
      ${r.sharp ? `<p class="warn">${icon("alert")}<span>Walk home, skip the next run if it's still there, and tell the physio.</span></p>` : ""}
      <div class="feel-row"><span>Knee ache <small>just for tracking</small></span><b class="kv">${r.knee ?? "–"}</b></div>
      <input type="range" min="0" max="10" step="1" value="${r.knee ?? 0}" data-input="run" data-k="knee" aria-label="Knee ache, 0 to 10">
      <button class="linkbtn subtle" data-act="rununlog">Remove this run</button>
    </section>`;
}

function viewRest(iso, plan) {
  if (plan.kind === "run") {
    return hero(plan, { kicker: `Week ${plan.week}`, title: "Rest day", sub: "No run planned this week. Rest, or do something easy you enjoy." }) +
      `<section class="card cta"><button class="secondary" data-act="runanyway">Log a run anyway</button></section>`;
  }
  return hero(plan, { kicker: `Rest · Week ${plan.week}`, title: plan.name, sub: "No training today. Recovery is part of the plan." });
}

function outOfPlan(slot) {
  const before = slot < 0;
  const first = slotCalendar()[0];
  const msg = before
    ? `${first ? `Day 1 is ${esc(fmtDate(first.date, { weekday: "long", month: "long", day: "numeric" }))}. ` : ""}Starting today instead? Pick your day.`
    : "That's the whole plan. To go again, pick a day to restart from.";
  return `<section class="hero rest"><div class="hero-kick">${icon("plan")}<span>${before ? "Not started" : "Finished"}</span></div>
      <h1>${before ? "The plan hasn't started yet" : "12 weeks done!"}</h1><p>${msg}</p></section>
    <section class="card cta"><button class="primary" data-act="pick">Pick my day</button></section>`;
}

function upNext(iso) {
  const d = addDays(iso, 1), p = dayPlan(d);
  const label = iso === todayISO() ? "Tomorrow" : "Next day";
  if (!p) return slotOf(d) >= totalDays() ? `<div class="upnext static"><span class="un-ic rest">${icon("heart")}</span><span class="un-t"><small>${label}</small><b>Plan complete</b></span></div>` : "";
  const k = kindOf(p);
  return `<button class="upnext" data-act="goto" data-d="${d}">
    <span class="un-ic ${tone(k)}">${icon(k)}</span>
    <span class="un-t"><small>${label} · ${esc(fmtDate(d, { weekday: "short" }))}</small><b>${esc(planTitle(p))}</b></span>
    <span class="un-d">${esc(planDetail(p, true))}</span>${icon("chevR", "un-chev")}</button>`;
}

function dayNote(iso) {
  return `<section class="card notecard"><label for="daynote">Notes</label>
    <textarea id="daynote" rows="2" placeholder="How did it feel? Anything for the physio?" data-input="note">${esc(db.logs[iso]?.note || "")}</textarea></section>`;
}

// ---------- day picker ----------
function sheetPick() {
  const sh = ui.sheet, iso = sh.date, cur = slotOf(iso), isToday = iso === todayISO();
  const w = sh.week, cal = slotCalendar();
  const rows = Array.from({ length: 7 }, (_, i) => {
    const slot = (w - 1) * 7 + i, p = slotPlan(slot), k = kindOf(p);
    const doneOn = cal[slot]?.logged && cal[slot].date !== iso ? cal[slot].date : null;
    return `<button class="pick ${slot === cur ? "on" : ""}" data-act="setday" data-slot="${slot}">
      <span class="pick-ic ${tone(k)}">${doneOn ? icon("check") : icon(k)}</span>
      <span class="pick-t"><b>${esc(planTitle(p))}</b><small>Day ${i + 1} · ${esc(planDetail(p))}${doneOn ? ` · done ${esc(fmtMD(doneOn))}` : ""}</small></span>
      ${slot === cur ? `<span class="pick-now">${isToday ? "Today" : "This day"}</span>` : ""}
    </button>`;
  }).join("");
  return `<div class="sheet-bg" data-act="closesheet"></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="Pick the day">
      <div class="grab"></div>
      <h2>Which day is ${isToday ? "today" : esc(fmtDate(iso, { weekday: "long", month: "short", day: "numeric" }))}?</h2>
      <p class="muted small">Pick where you are in the plan. Every day after it follows in order, so the rest of your days are set for you.</p>
      <div class="sheet-week">
        <button class="icbtn" data-act="sheetweek" data-n="-1" ${w <= 1 ? "disabled" : ""} aria-label="Previous week">${icon("chevL")}</button>
        <div><b>Week ${w}</b><small>${WEEK_TYPES[weekType(w)].label} week · ${RUNS.long[w - 1]} km long run</small></div>
        <button class="icbtn" data-act="sheetweek" data-n="1" ${w >= db.settings.weeks ? "disabled" : ""} aria-label="Next week">${icon("chevR")}</button>
      </div>
      <div class="picks">${rows}</div>
      <button class="secondary full" data-act="closesheet">Cancel</button>
    </div>`;
}

// ---------- Plan ----------
function viewPlan() {
  const cal = slotCalendar(), today = todayISO(), tslot = slotOf(today), n = totalDays();
  const end = cal[n - 1]?.date;
  const curW = inPlanSlot(tslot) ? weekOfSlot(tslot) : 0;
  if (ui.planWeek == null) ui.planWeek = curW || 1;
  const tp = slotPlan(tslot);
  const doneDays = Object.values(cal).filter((c) => c.logged).length;
  const refWeek = curW || 1;

  const rhythm = Array.from({ length: 7 }, (_, i) => {
    const p = slotPlan((refWeek - 1) * 7 + i), k = kindOf(p), c = cal[(refWeek - 1) * 7 + i];
    return `<div class="rh"><span class="rh-ic ${tone(k)}">${icon(k)}</span><span class="rh-d">Day ${i + 1}${c ? `<small>${esc(fmtDate(c.date, { weekday: "short" }))}</small>` : ""}</span><b>${esc(p.kind === "run" ? p.name : planTitle(p))}${p.run === "optional" ? ` <small class="muted">(some weeks)</small>` : ""}</b></div>`;
  }).join("");

  const weeks = [];
  for (let w = 1; w <= db.settings.weeks; w++) {
    const type = weekType(w), open = ui.planWeek === w;
    const first = cal[(w - 1) * 7]?.date, last = cal[(w - 1) * 7 + 6]?.date;
    const weekDone = Array.from({ length: 7 }, (_, i) => cal[(w - 1) * 7 + i]).filter((c) => c && c.logged).length;
    let days = "";
    if (open) {
      days = `<div class="wk-days">${Array.from({ length: 7 }, (_, i) => {
        const slot = (w - 1) * 7 + i, p = slotPlan(slot), k = kindOf(p), c = cal[slot];
        const st = c ? dayStatus(c.date) : "";
        const isT = c && c.date === today;
        return `<button class="pd ${isT ? "today" : ""} ${st}" ${c ? `data-act="goto" data-d="${c.date}"` : "disabled"}>
          <span class="pd-ic ${st === "done" ? "ok" : tone(k)}">${st === "done" ? icon("check") : icon(k)}</span>
          <span class="pd-t"><b>${esc(planTitle(p))}</b><small>${c ? esc(fmtDate(c.date)) : "Skipped"} · Day ${i + 1}</small></span>
          <span class="pd-d">${isT ? `<span class="nowtag">Today</span>` : esc(planDetail(p, true))}</span></button>`;
      }).join("")}</div>`;
    }
    weeks.push(`<div class="wk ${w === curW ? "current" : ""} ${open ? "open" : ""}">
      <div class="wk-head">
        <button class="wk-go" data-act="planweek" data-w="${w}" aria-expanded="${open}">
          <span class="wk-n">Week ${w}${w === curW ? `<span class="nowtag">Now</span>` : ""}</span>
          <span class="wk-sub">${first ? `${esc(fmtMD(first))} – ${esc(fmtMD(last || first))} · ` : ""}${RUNS.long[w - 1]} km long run${weekDone ? ` · ${weekDone} done` : ""}</span>
        </button>
        <button class="typechip ${type}" data-act="cycleweek" data-w="${w}" aria-label="Week ${w} is a ${WEEK_TYPES[type].label} week. Tap to change.">${WEEK_TYPES[type].label}</button>
      </div>${days}</div>`);
  }

  return `
    <header class="pagehead"><h1>Your plan</h1>
      <p class="muted">12 weeks${end ? ` · finish line ${esc(fmtDate(end, { weekday: "short", month: "short", day: "numeric" }))}: an ${RUNS.long[db.settings.weeks - 1]} km run` : ""}</p></header>
    <section class="card todaycard">
      <div><small>Today</small><b>${tp ? esc(dayLabel(tp.slot)) : "Outside the plan"}</b><span>${tp ? esc(planTitle(tp)) : ""}${doneDays ? ` · ${doneDays} days logged` : ""}</span></div>
      <button class="secondary sm" data-act="pick" data-d="${today}">Change</button>
    </section>
    <section class="card">
      <h3>Every week</h3>
      <div class="rhythm">${rhythm}</div>
      <p class="muted small">Day 5, weeks 1–4: banded hip-flexor march (the hip-flexor month). Weeks 5–12: monster walks instead.</p>
    </section>
    <h3 class="sect">The 12 weeks <small>Tap a week to see its days</small></h3>
    <section class="weeks">${weeks.join("")}</section>
    <section class="card">
      <h3>Normal, Heavy and Form focus weeks</h3>
      <p class="muted small">Tap a week's label above to switch it. Everything is Normal for now.</p>
      <div class="types">${Object.entries(WEEK_TYPES).map(([k, v]) => `<div class="typerow"><span class="typechip ${k} static">${v.label}</span><span>${esc(v.desc)}</span></div>`).join("")}</div>
      <div class="presets">${Object.keys(WEEK_PRESETS).map((k) => `<button class="pill" data-act="preset" data-k="${esc(k)}">${esc(k)}</button>`).join("")}</div>
    </section>`;
}

// ---------- Progress ----------
function viewProgress() {
  const weeks = db.settings.weeks;
  const planned = [], actual = Array(weeks).fill(0);
  for (let w = 1; w <= weeks; w++) planned.push(RUNS.long[w - 1] + RUNS.easy[w - 1] + RUNS.optional[w - 1]);
  for (const [d, log] of Object.entries(db.logs)) {
    if (!log.run || !log.run.km) continue;
    const s = slotOf(d);
    if (inPlanSlot(s)) actual[weekOfSlot(s) - 1] += +log.run.km;
  }
  const tslot = slotOf(todayISO());
  const curW = inPlanSlot(tslot) ? weekOfSlot(tslot) : 0;
  const max = Math.max(...planned, ...actual, 1);
  const bw = 100 / weeks;
  const bars = planned.map((p, i) => {
    const x = i * bw, hp = (p / max) * 92, ha = (actual[i] / max) * 92;
    return `<rect class="planbar" x="${x + bw * 0.14}" y="${100 - hp}" width="${bw * 0.72}" height="${hp}" rx="1.2"/>
            ${ha ? `<rect class="actbar" x="${x + bw * 0.14}" y="${100 - ha}" width="${bw * 0.72}" height="${ha}" rx="1.2"/>` : ""}`;
  }).join("");
  const totalKm = actual.reduce((a, b) => a + b, 0);
  const runs = Object.values(db.logs).filter((d) => d.run?.km).length;
  const liftDays = Object.keys(db.logs).filter(liftDayStarted).length;

  const groups = Object.entries(SESSIONS).map(([key, s]) => {
    const ids = [...new Set([...s.exercises(1), ...s.exercises(12)])].filter((id) => !(key === "bands" && id === "leg_press") && !EXERCISES[id].physio);
    return `<section class="card exprog"><h3>${esc(s.name)}</h3>${ids.map(exProgressRow).join("")}</section>`;
  }).join("");

  return `
    <header class="pagehead"><h1>Progress</h1><p class="muted">Stronger means heavier weights and bands, more reps and longer runs.</p></header>
    <section class="stats">
      <div class="stat-t lift"><b>${liftDays}</b><span>strength days</span></div>
      <div class="stat-t run"><b>${runs}</b><span>runs</span></div>
      <div class="stat-t run"><b>${+totalKm.toFixed(1)}</b><span>km run</span></div>
    </section>
    <section class="card">
      <h3>Running, km per week</h3>
      <svg class="chart" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Planned and logged km for each week">${bars}</svg>
      <div class="axis">${planned.map((_, i) => `<span class="${i + 1 === curW ? "cur" : ""}">${i + 1}</span>`).join("")}</div>
      <div class="legend"><span class="sw plan"></span>Planned<span class="sw act"></span>Logged</div>
    </section>
    ${groups}`;
}

function exProgressRow(id) {
  const ex = EXERCISES[id];
  const pts = Object.keys(db.logs).sort().map((d) => {
    const e = db.logs[d].lifts?.[id];
    if (!e) return null;
    const s = heavySetsDone(e);
    if (!s.length) return null;
    return { d, w: s[s.length - 1].w, r: Math.min(...s.map((x) => x.r)) };
  }).filter(Boolean);
  const next = target(id, addDays(todayISO(), 1), true);
  let spark = "<span></span>";
  if (pts.length > 1 && ex.unit !== "bw") {
    const ws = pts.map((p) => +p.w || 0), lo = Math.min(...ws), hi = Math.max(...ws), span = hi - lo || 1;
    const path = ws.map((w, i) => `${(i / (ws.length - 1)) * 100},${27 - ((w - lo) / span) * 22}`).join(" ");
    spark = `<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polyline points="${path}"/></svg>`;
  }
  const last = pts[pts.length - 1];
  return `<div class="prow">
    <div class="prow-t"><b>${esc(ex.name)}</b><small>${last ? `Last: ${loadHTML(ex, last.w)} × ${last.r} · ${esc(fmtMD(last.d))}` : "Not logged yet"}</small></div>
    ${spark}
    <div class="pnext"><small>Next</small><b>${ex.unit === "bw" ? `${next.aim} reps` : loadHTML(ex, next.weight)}</b></div>
  </div>`;
}

// ---------- More ----------
function viewMore() {
  const s = db.settings;
  const tp = dayPlan(todayISO());
  const bands = [1, 2, 3, 4, 5].map((l) => `<div class="bandrow">
      <button class="swatch" data-act="bandcolor" data-l="${l}" style="background:${bandColor(l)}" aria-label="Change the colour for ${BANDS[l]}"></button>
      <span><b>${l}. ${BANDS[l]}</b></span><span class="muted small">${BAND_PALETTE[s.bandColors[l]].n}</span></div>`).join("");
  return `
    <header class="pagehead"><h1>More</h1></header>
    <section class="card rules">
      <h3>The rules</h3>
      <div class="rule">${icon("sets")}<div><b>1 warm-up, then 2 heavy sets.</b> Every exercise, except in Form focus weeks, when both sets are about technique.</div></div>
      <div class="rule">${icon("scale")}<div><b>No scale, no weight-loss target.</b> Progress means heavier weights and bands, more reps and longer runs.</div></div>
      <div class="rule">${icon("heart")}<div><b>Aches are normal.</b> Soreness, hip pain and a knee that feels a bit unstable are expected. Keep going.</div></div>
      <div class="rule danger">${icon("alert")}<div><b>Sharp pain means stop.</b> Stop that exercise, mark Sharp pain as Yes and tell the physio. A knee that gives way or swells counts as sharp pain.</div></div>
    </section>
    <section class="card">
      <h3>How the weights go up</h3>
      <p class="small">The app picks your next weight. Hit the top of the rep range on every heavy set, with at least 1 rep left in the tank and no sharp pain, and next time goes up ${s.lbStep} lb (or one band heavier). Otherwise, aim for one more rep than last time. Form focus weeks don't change the targets.</p>
    </section>
    <section class="card">
      <h3>Your bands</h3>
      <p class="muted small">Tap a colour until it matches your own band.</p>
      ${bands}
    </section>
    ${installCard()}
    <section class="card form">
      <h3>Backup</h3>
      <p class="muted small">Your log is saved only on this phone. Export a backup every couple of weeks; Import brings it back.</p>
      ${backupLine()}
      <button class="primary" data-act="export">${icon("download")}Export backup</button>
      <button class="secondary" data-act="csv">Export to spreadsheet (CSV)</button>
      <label class="secondary filebtn">Import backup<input type="file" accept="application/json,.json" data-input="import" hidden></label>
    </section>
    <section class="card form">
      <h3>Settings</h3>
      <div class="setrow"><span>Which day is today?<small>${tp ? esc(`${dayLabel(tp.slot)}: ${planTitle(tp)}`) : "Outside the plan"}</small></span><button class="secondary sm" data-act="pick" data-d="${todayISO()}">Change</button></div>
      <div class="setrow"><label for="s-lb">Weight step (lb)</label><input id="s-lb" type="number" inputmode="decimal" step="any" value="${s.lbStep}" data-input="setting" data-k="lbStep"></div>
      <div class="setrow"><label for="s-band">Band step (levels)</label><input id="s-band" type="number" inputmode="numeric" value="${s.bandStep}" data-input="setting" data-k="bandStep"></div>
      <div class="setrow"><label for="s-rest">Rest timer (seconds)</label><input id="s-rest" type="number" inputmode="numeric" value="${s.restSeconds}" data-input="setting" data-k="restSeconds"></div>
      <button class="danger-btn" data-act="reset">Erase everything</button>
    </section>
    <p class="foot muted small">Lift &amp; Run · everything stays on this phone</p>`;
}

// ---------- timer ----------
const KEEP_ON_MS = 120000; // keep the screen on this long after rest ends, so the next set can be ticked
const RING = 2 * Math.PI * 16;
function timerNow() {
  const left = Math.max(0, Math.ceil((ui.timer.end - Date.now()) / 1000));
  return { left, text: `${Math.floor(left / 60)}:${pad(left % 60)}`, off: (RING * (1 - (ui.timer.total ? Math.min(1, left / ui.timer.total) : 0))).toFixed(2) };
}
function timerBar() {
  if (!ui.timer) return "";
  const { left, text, off } = timerNow(), up = left === 0;
  const btns = `<button data-act="timeradd">+30s</button><button data-act="timerstop">${up ? "OK" : "Skip"}</button>`;
  if (ui.timer.big) return `<div class="timer-full ${up ? "up" : ""}" role="timer">
    <button class="tf-close" data-act="timersize">${icon("chevD")}Smaller</button>
    <div class="tf-main ${!up && text.length > 4 ? "long" : ""}"><small>${up ? "Rest done" : "Rest"}</small><b class="t-num">${up ? "Go" : text}</b><p>${esc(ui.timer.next)}</p></div>
    <div class="tf-btns">${btns}</div></div>`;
  return `<div class="timer ${up ? "up" : ""}" role="timer">
    <button class="timer-t" data-act="timersize" aria-label="Show the timer full screen">
      <svg class="ring" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16" class="ring-bg"/><circle cx="20" cy="20" r="16" class="ring-fg" stroke-dasharray="${RING.toFixed(2)}" stroke-dashoffset="${off}"/></svg>
      ${up ? `<span><b>Rest done</b><small>${esc(ui.timer.next)}</small></span>` : `<span><b class="t-num">${text}</b><small>Tap for full screen</small></span>`}</button>
    ${btns}</div>`;
}
// Update the numbers in place: replacing the whole bar twice a second would swallow taps.
function tickTimer() {
  if (!ui.timer) return;
  const el = document.querySelector(".timer, .timer-full");
  const { left, text, off } = timerNow();
  if (left === 0 && !ui.timer.beeped) { ui.timer.beeped = true; beep(); }
  if (Date.now() > ui.timer.end + KEEP_ON_MS) allowSleep();
  if (!el) return;
  if (el.classList.contains("up") !== (left === 0)) { el.outerHTML = timerBar(); return; }
  if (left === 0) return;
  el.querySelector(".t-num").textContent = text;
  el.querySelector(".ring-fg")?.setAttribute("stroke-dashoffset", off);
}
// Keep the screen on while resting. Phones drop the lock when the app is hidden, so it's
// asked for again on return. Where it isn't supported, the timer works as before.
let wakeLock = null, wakePending = false;
async function keepAwake() {
  if (!navigator.wakeLock || wakeLock || wakePending || document.visibilityState !== "visible") return;
  wakePending = true;
  try {
    const lock = await navigator.wakeLock.request("screen");
    lock.addEventListener("release", () => { if (wakeLock === lock) wakeLock = null; });
    wakeLock = lock;
    if (!ui.timer) allowSleep(); // stopped while we were waiting
  } catch (e) { /* low battery or not allowed: carry on without it */ }
  wakePending = false;
}
function allowSleep() { const l = wakeLock; wakeLock = null; if (l) l.release().catch(() => {}); }
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && ui.timer && Date.now() < ui.timer.end + KEEP_ON_MS) keepAwake();
});
// The set to do after this rest, for the timer to show.
function nextSetText(iso, id) {
  const open = (x) => viewSets(iso, x).findIndex((s) => !s.done);
  const nx = isComplete(iso, id) ? dayPlan(iso)?.exercises?.find((x) => !isComplete(iso, x)) : id;
  if (!nx) return "That was the last set. Nice work!";
  const ex = EXERCISES[nx], n = open(nx), s = viewSets(iso, nx)[n];
  if (nx !== id) return `Next: ${ex.name}`;
  return `Next: set ${n + 1}, ${ex.unit === "bw" ? "" : `${fmtLoad(ex, s.w)} × `}${s.r} ${ex.repWord || "reps"}${ex.side ? ` ${ex.side}` : ""}`;
}
let audioCtx = null;
function startTimer(iso, id) {
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch (e) { /* no sound */ }
  ui.timer = { end: Date.now() + db.settings.restSeconds * 1000, total: db.settings.restSeconds, beeped: false, next: nextSetText(iso, id),
    // Full screen if she used it last time, but not over the questions after the last set.
    big: !!db.settings.bigTimer && !isComplete(iso, id) };
  keepAwake();
}
function beep() {
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  if (!audioCtx) return;
  [0, 0.25].forEach((t) => {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = 880; o.connect(g); g.connect(audioCtx.destination);
    g.gain.setValueAtTime(0.2, audioCtx.currentTime + t);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + t + 0.2);
    o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.22);
  });
}
setInterval(tickTimer, 500);

// Move on once every set is ticked and both questions are answered. After a "Yes" to sharp
// pain the card stays open, so the warning is read.
function openNext(iso, id) {
  const e = liftEntry(iso, id, false);
  if (!isComplete(iso, id) || e.rir == null || e.sharp !== false) return;
  const nxt = dayPlan(iso).exercises.find((x) => !isComplete(iso, x));
  if (nxt) ui.open[iso] = nxt;
}

// ---------- events ----------
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-act]");
  if (!b || b.disabled) return;
  const a = b.dataset.act, id = b.dataset.id, iso = ui.date;
  const i = +b.dataset.i;
  switch (a) {
    case "tab": ui.tab = b.dataset.tab; ui.sheet = null; render(); window.scrollTo(0, 0); return;
    case "goto": ui.date = b.dataset.d; ui.tab = "today"; render(); window.scrollTo(0, 0); return;
    case "shift": ui.date = addDays(ui.date, +b.dataset.n); render(); window.scrollTo(0, 0); return;
    case "gotoday": ui.date = todayISO(); render(); window.scrollTo(0, 0); return;
    case "installlater": localStorage.setItem("installLater", addDays(todayISO(), 3)); break;
    case "installhow": ui.tab = "more"; render(); document.getElementById("install").scrollIntoView(); return;
    case "copylink": copyLink(); return;
    case "confirm": db.settings.dayConfirmed = true; save(); showToast("Great, you're all set."); break;
    case "pick": {
      const d = b.dataset.d || ui.date, s = slotOf(d);
      ui.sheet = { date: d, week: inPlanSlot(s) ? weekOfSlot(s) : s < 0 ? 1 : db.settings.weeks };
      break;
    }
    case "sheetweek": ui.sheet.week = Math.min(db.settings.weeks, Math.max(1, ui.sheet.week + +b.dataset.n)); break;
    case "closesheet": ui.sheet = null; break;
    case "setday": {
      const d = ui.sheet.date, slot = +b.dataset.slot;
      setDay(d, slot);
      delete ui.open[d];
      ui.sheet = null;
      const nx = slotPlan(slot + 1);
      showToast(`${dayLabel(slot)} locked in.${nx ? ` Next: ${planTitle(nx)}.` : ""}`);
      break;
    }
    case "toggle": ui.open[iso] = ui.open[iso] === id ? null : id; break;
    case "warm": { const e = liftEntry(iso, id, true); e.warm = !e.warm; save(); break; }
    case "adj": {
      const e = liftEntry(iso, id, true), ex = EXERCISES[id], s = e.sets[i], d = +b.dataset.d;
      if (b.dataset.k === "w") {
        const step = stepFor(ex), cur = +s.w || 0;
        s.w = ex.unit === "band" ? Math.min(5, Math.max(1, (cur || 1) + d)) : Math.max(0, +(cur + d * step).toFixed(2));
        e.sets.forEach((o, j) => { if (j > i && !o.done) o.w = s.w; }); // carry the new weight to later sets
      } else s.r = Math.max(0, (+s.r || 0) + d);
      save(); break;
    }
    case "done": {
      const e = liftEntry(iso, id, true);
      const s = e.sets[i];
      s.done = !s.done;
      if (s.done) startTimer(iso, id);
      save(); break;
    }
    case "rir": {
      const e = liftEntry(iso, id, true); const v = +b.dataset.v;
      e.rir = e.rir === v ? null : v; save();
      openNext(iso, id); break;
    }
    case "sharp": { const e = liftEntry(iso, id, true); e.sharp = b.dataset.v === "1"; save(); openNext(iso, id); break; }
    case "rundone": case "runanyway": {
      const day = dayLog(iso, true), plan = dayPlan(iso);
      day.run = Object.assign({}, day.run, { km: plan.km || 2 });
      save(); showToast("Run logged. Nice!"); break;
    }
    case "rununlog": { const day = dayLog(iso, true); delete day.run; save(); break; }
    case "runadj": {
      const day = dayLog(iso, true); day.run = day.run || {};
      const k = b.dataset.k, plan = dayPlan(iso);
      const base = day.run[k] ?? (k === "km" ? plan.km || 0 : 0);
      day.run[k] = Math.max(0, +(+base + +b.dataset.d).toFixed(2));
      save(); break;
    }
    case "runset": { const day = dayLog(iso, true); day.run = day.run || {}; const v = +b.dataset.v; day.run.effort = day.run.effort === v ? null : v; save(); break; }
    case "runsharp": { const day = dayLog(iso, true); day.run = day.run || {}; day.run.sharp = b.dataset.v === "1"; save(); break; }
    case "planweek": { const w = +b.dataset.w; ui.planWeek = ui.planWeek === w ? 0 : w; break; }
    case "cycleweek": {
      const w = +b.dataset.w, order = ["normal", "heavy", "light"];
      const nxt = order[(order.indexOf(weekType(w)) + 1) % order.length];
      if (nxt === "normal") delete db.settings.weekTypes[w]; else db.settings.weekTypes[w] = nxt;
      save(); break;
    }
    case "preset": db.settings.weekTypes = Object.assign({}, WEEK_PRESETS[b.dataset.k]); save(); showToast("Week types updated."); break;
    case "bandcolor": {
      const l = +b.dataset.l;
      db.settings.bandColors[l] = (db.settings.bandColors[l] + 1) % BAND_PALETTE.length;
      save(); break;
    }
    case "timeradd": if (ui.timer) { ui.timer.end = Math.max(ui.timer.end, Date.now()) + 30000; ui.timer.total += 30; ui.timer.beeped = false; keepAwake(); } break;
    case "timersize": if (ui.timer) { ui.timer.big = !ui.timer.big; db.settings.bigTimer = ui.timer.big; save(); } break;
    case "timerstop": ui.timer = null; allowSleep(); break;
    case "export": download(`lift-run-backup-${todayISO()}.json`, JSON.stringify(db, null, 2), "application/json"); localStorage.setItem("lastBackup", todayISO()); break;
    case "csv": download(`lift-run-log-${todayISO()}.csv`, toCSV(), "text/csv"); return;
    case "reset":
      if (confirm("Erase every logged workout and run on this phone? This can't be undone unless you have a backup.")) {
        localStorage.removeItem(STORE_KEY); db = load(); db.logs = {}; save();
      }
      break;
    default: return;
  }
  render();
});

document.addEventListener("change", (ev) => {
  const el = ev.target, k = el.dataset.input;
  if (!k) return;
  const iso = ui.date, id = el.dataset.id;
  if (k === "w" || k === "r") {
    const e = liftEntry(iso, id, true); const s = e.sets[+el.dataset.i];
    s[k] = el.value === "" ? null : +el.value;
    if (k === "w") e.sets.forEach((o, j) => { if (j > +el.dataset.i && !o.done) o.w = s.w; });
  } else if (k === "knee") liftEntry(iso, id, true).knee = +el.value;
  else if (k === "note") dayLog(iso, true).note = el.value;
  else if (k === "run") { const day = dayLog(iso, true); day.run = day.run || {}; day.run[el.dataset.k] = el.value === "" ? null : +el.value; }
  else if (k === "setting") { if (el.value !== "" && +el.value > 0) db.settings[el.dataset.k] = +el.value; }
  else if (k === "import") { importFile(el.files[0]); return; }
  save(); render();
});
document.addEventListener("input", (ev) => {
  const el = ev.target;
  if (el.type === "range") { const lbl = el.previousElementSibling?.querySelector(".kv"); if (lbl) lbl.textContent = el.value; }
});

function copyLink() {
  const url = location.origin + location.pathname;
  const fail = () => prompt("Copy this link:", url);
  if (!navigator.clipboard) return fail();
  navigator.clipboard.writeText(url).then(() => showToast("Link copied. Paste it into Safari."), fail);
}
function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function importFile(file) {
  if (!file) return;
  file.text().then((txt) => {
    const data = JSON.parse(txt);
    if (!data || !data.logs || !data.settings) throw new Error("not a backup");
    if (!confirm("Replace everything on this phone with this backup?")) return;
    localStorage.setItem(STORE_KEY, JSON.stringify(data)); db = load(); render(); showToast("Backup restored.");
  }).catch(() => alert("That file isn't a backup from this app."));
}
function yesNo(v) { return v ? "yes" : v === false ? "no" : ""; }
function toCSV() {
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const out = [["date", "week", "day", "type", "exercise", "set", "load", "reps", "reps_left", "sharp_pain", "knee_ache", "km", "minutes", "effort", "note"].join(",")];
  for (const d of Object.keys(db.logs).sort()) {
    const day = db.logs[d], s = slotOf(d), ok = inPlanSlot(s);
    const wk = ok ? weekOfSlot(s) : "", dn = ok ? dayInWeek(s) + 1 : "";
    for (const [id, e] of Object.entries(day.lifts || {})) {
      const ex = EXERCISES[id] || { name: id, unit: "lb" };
      e.sets.forEach((st, i) => { if (st.done) out.push([d, wk, dn, "lift", q(ex.name), i + 1, q(fmtLoad(ex, st.w)), st.r, e.rir ?? "", yesNo(e.sharp), e.knee ?? "", "", "", "", ""].join(",")); });
    }
    if (day.run && day.run.km) out.push([d, wk, dn, "run", "", "", "", "", "", yesNo(day.run.sharp), day.run.knee ?? "", day.run.km, day.run.min ?? "", day.run.effort ?? "", q(day.note)].join(","));
  }
  return out.join("\n");
}

render();
// Offline support on the real site; skipped on this Mac (unless the address has ?sw) so
// edits show up straight away. When a new version takes over, the page reloads itself,
// but never mid-rest or while she's typing: then it waits until she next comes back.
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !/[?&]sw\b/.test(location.search);
if ("serviceWorker" in navigator && location.protocol !== "file:" && !LOCAL) {
  const hadController = !!navigator.serviceWorker.controller;
  let updateReady = false;
  const applyUpdate = () => {
    if (updateReady && !ui.timer && !document.activeElement?.matches("input,textarea")) { updateReady = false; location.reload(); }
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadController) { updateReady = true; applyUpdate(); } });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    applyUpdate();
    navigator.serviceWorker.getRegistration().then((r) => r && r.update()).catch(() => {});
  });
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
