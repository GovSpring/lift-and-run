"use strict";
// Lift & Run tracker. All data stays in this browser's localStorage.

const STORE_KEY = "lifttrack.v1";
const $app = document.getElementById("app");

// ---------- state ----------
let db = load();
const ui = { tab: "today", date: todayISO(), expanded: {}, timer: null };

function load() {
  let data = null;
  try { data = JSON.parse(localStorage.getItem(STORE_KEY)); } catch (e) { data = null; }
  if (!data || typeof data !== "object") data = { settings: {}, logs: structuredClone(SEED_LOGS) };
  data.settings = Object.assign({}, DEFAULT_SETTINGS, data.settings || {});
  data.settings.weekTypes = data.settings.weekTypes || {};
  data.logs = data.logs || {};
  for (const day of Object.values(data.logs)) normalizeDay(day);
  return data;
}
function normalizeDay(day) {
  day.lifts = day.lifts || {};
  for (const e of Object.values(day.lifts)) {
    e.sets = (e.sets || []).map((s) => (Array.isArray(s) ? { w: s[0], r: s[1], done: true } : s));
    if (e.rir === undefined) e.rir = null;
  }
}
function save() {
  localStorage.setItem(STORE_KEY, JSON.stringify(db));
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// ---------- dates ----------
function pad(n) { return String(n).padStart(2, "0"); }
function toISO(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function fromISO(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
function todayISO() { return toISO(new Date()); }
function addDays(iso, n) { const d = fromISO(iso); d.setDate(d.getDate() + n); return toISO(d); }
function dayNumber(iso) { return Math.round((fromISO(iso) - fromISO(db.settings.startDate)) / 86400000); }
function weekOf(iso) { return Math.floor(dayNumber(iso) / 7) + 1; }
function inPlan(iso) { const n = dayNumber(iso); return n >= 0 && n < db.settings.weeks * 7; }
function weekStart(week) { return addDays(db.settings.startDate, (week - 1) * 7); }
function fmtDate(iso, opts) { return fromISO(iso).toLocaleDateString(undefined, opts || { weekday: "short", month: "short", day: "numeric" }); }
function weekType(week) { return db.settings.weekTypes[week] || "normal"; }

function dayPlan(iso) {
  if (!inPlan(iso)) return null;
  const week = weekOf(iso);
  const layout = WEEK_LAYOUT[fromISO(iso).getDay()];
  const plan = Object.assign({ week, type: weekType(week) }, layout);
  if (layout.kind === "lift") {
    plan.name = SESSIONS[layout.session].name;
    plan.exercises = SESSIONS[layout.session].exercises(week);
  }
  if (layout.kind === "run") plan.km = RUNS[layout.run][week - 1];
  return plan;
}

// ---------- progression engine ----------
function stepFor(ex) { return ex.unit === "band" ? db.settings.bandStep : db.settings.lbStep; }
function roundTo(x, step) { return Math.round(x / step) * step; }
function heavySetsDone(entry) { return (entry.sets || []).filter((s) => s.done); }

// Most recent logged entry for an exercise before `iso`, skipping light weeks.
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
  let why = ex.start == null && ex.unit === "lb" ? "First time: find a weight that's hard by the last rep." : "Starting point from the plan.";
  const last = lastEntry(id, iso);
  if (last) {
    const sets = heavySetsDone(last.entry);
    const lastW = sets[sets.length - 1].w;
    const minR = Math.min(...sets.map((s) => s.r));
    const planned = last.entry.planned || 2;
    const rir = last.entry.rir;
    const said = `Last time ${fmtLoad(ex, lastW)} × ${sets.map((s) => s.r).join(", ")}.`;
    weight = ex.unit === "bw" ? null : lastW;
    aim = Math.min(hi, Math.max(lo, minR + 1));
    if (last.entry.sharp) {
      aim = lo;
      why = `${said} Sharp pain logged: keep it the same and tell the physio if it happens again.`;
    } else if (sets.length >= planned && minR >= hi && rir != null && rir >= 1) {
      if (ex.unit === "bw") { aim = hi; why = `${said} Top of the range: slow the reps down or add a pause.`; }
      else {
        weight = ex.unit === "band" ? Math.min(5, lastW + step) : lastW + step;
        aim = lo;
        why = `${said} Top of the range with reps to spare: go up.`;
      }
    } else if (rir == null) {
      why = `${said} Beat it by a rep. (Log reps left in the tank to unlock increases.)`;
    } else {
      why = `${said} Beat it by a rep.`;
    }
  }
  let sets = WEEK_TYPES[type].heavySets;
  if (type === "light" && weight != null) {
    weight = ex.unit === "band" ? Math.max(1, weight - 1) : Math.max(step, roundTo(weight * WEEK_TYPES.light.lightFactor, step));
    aim = hi;
    why = "Light week: easy sets, top of the range. Targets don't move this week.";
  }
  if (ex.physio) why = "Physio exercise: do it the way the physio prescribed.";
  return { weight, aim, sets, why, type };
}

function fmtLoad(ex, w) {
  if (w == null || w === "") return ex.unit === "bw" ? "Bodyweight" : "Find a weight";
  if (ex.unit === "band") return `${BANDS[w] || "Band " + w} band`;
  if (ex.unit === "bw") return "Bodyweight";
  return `${+w} lb${ex.perHand ? " each" : ""}`;
}

// ---------- log helpers ----------
function dayLog(iso, create) {
  if (!db.logs[iso] && create) db.logs[iso] = { lifts: {} };
  return db.logs[iso];
}
function liftEntry(iso, id, create) {
  const day = dayLog(iso, create);
  if (!day) return null;
  if (!day.lifts[id] && create) {
    const t = target(id, iso);
    day.lifts[id] = { planned: t.sets, warm: false, sets: Array.from({ length: t.sets }, () => ({ w: t.weight, r: t.aim, done: false })), rir: null, sharp: false, knee: null };
  }
  return day.lifts[id];
}
function viewSets(iso, id) {
  const e = liftEntry(iso, id, false);
  const t = target(id, iso);
  if (e) {
    // Keep the set count in step with the week type if it changed after logging started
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
function liftDayStarted(iso) {
  const d = db.logs[iso];
  return !!d && Object.values(d.lifts || {}).some((e) => heavySetsDone(e).length);
}

// ---------- rendering ----------
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

function render() {
  const scroll = window.scrollY;
  const views = { today: viewToday, plan: viewPlan, progress: viewProgress, settings: viewSettings };
  $app.innerHTML = `
    <main class="screen">${views[ui.tab]()}</main>
    ${timerBar()}
    <nav class="tabs">
      ${tabBtn("today", "Today", "M4 11h16M4 5h16M4 17h10")}
      ${tabBtn("plan", "Plan", "M7 3v4M17 3v4M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z")}
      ${tabBtn("progress", "Progress", "M4 19V5M4 19h16M8 15l4-4 3 3 5-6")}
      ${tabBtn("settings", "Settings", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12h2M3 12h2M12 3v2M12 19v2M17 7l1.5-1.5M5.5 18.5 7 17M17 17l1.5 1.5M5.5 5.5 7 7")}
    </nav>`;
  window.scrollTo(0, scroll);
}
function tabBtn(id, label, path) {
  return `<button class="tab ${ui.tab === id ? "on" : ""}" data-act="tab" data-tab="${id}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg><span>${label}</span></button>`;
}

function viewToday() {
  const iso = ui.date;
  const plan = dayPlan(iso);
  const isToday = iso === todayISO();
  let head = `
    <header class="dayhead">
      <button class="icon" data-act="day" data-n="-1" aria-label="Previous day">‹</button>
      <div class="daytitle">
        <div class="eyebrow">${isToday ? "Today" : fmtDate(iso, { weekday: "long" })}</div>
        <h1>${fmtDate(iso, { month: "long", day: "numeric" })}</h1>
        ${plan ? `<div class="sub">Week ${plan.week} of ${db.settings.weeks} · <span class="chip ${plan.type}">${WEEK_TYPES[plan.type].label} week</span></div>` : ""}
      </div>
      <button class="icon" data-act="day" data-n="1" aria-label="Next day">›</button>
    </header>
    ${isToday ? "" : `<button class="linkbtn center" data-act="gotoday">Back to today</button>`}
    ${installHint()}`;
  if (!plan) {
    const before = dayNumber(iso) < 0;
    return head + `<section class="card empty"><h2>${before ? "The plan hasn't started yet" : "The 12 weeks are done"}</h2>
      <p>${before ? `Day 1 is ${fmtDate(db.settings.startDate, { weekday: "long", month: "long", day: "numeric" })}.` : "Change the start date in Settings to run it again."}</p></section>`;
  }
  if (plan.kind === "rest") return head + `<section class="card empty rest"><div class="big">♪</div><h2>${plan.name}</h2><p>No training today. Recovery is part of the plan.</p></section>`;
  if (plan.kind === "run") return head + viewRun(iso, plan);
  return head + viewLift(iso, plan);
}

function installHint() {
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (standalone || !ios || localStorage.getItem("hideInstall")) return "";
  return `<div class="hint">Add this to your Home Screen so your log is kept: tap <b>Share</b>, then <b>Add to Home Screen</b>.
    <button class="linkbtn" data-act="hideinstall">Got it</button></div>`;
}

function viewLift(iso, plan) {
  const ids = plan.exercises;
  const done = ids.filter((id) => isComplete(iso, id)).length;
  const firstOpen = ids.find((id) => !isComplete(iso, id));
  if (ui.expanded[iso] === undefined) ui.expanded[iso] = firstOpen || null;
  const pct = Math.round((done / ids.length) * 100);
  const seeded = db.logs[iso]?.seeded ? `<p class="muted small">Logged from the spreadsheet: 3 working sets each; reps left in the tank weren't recorded.</p>` : "";
  return `
    <section class="sessionhead">
      <h2>${esc(plan.name)}</h2>
      <div class="progress"><div style="width:${pct}%"></div></div>
      <div class="muted small">${done} of ${ids.length} exercises done · ${WEEK_TYPES[plan.type].desc}</div>
      ${seeded}
    </section>
    ${ids.map((id, i) => exerciseCard(iso, id, i + 1)).join("")}
    ${dayNote(iso)}`;
}

function exerciseCard(iso, id, n) {
  const ex = EXERCISES[id];
  const t = target(id, iso);
  const entry = liftEntry(iso, id, false);
  const open = ui.expanded[iso] === id;
  const complete = isComplete(iso, id);
  const sets = viewSets(iso, id);
  const side = ex.side ? ` ${ex.side}` : "";
  const summary = `${fmtLoad(ex, t.weight)} · aim ${t.aim} ${ex.repWord || "reps"}${side} · ${t.sets} sets`;
  const head = `
    <button class="exhead" data-act="toggle" data-id="${id}">
      <span class="num ${complete ? "done" : ""}">${complete ? "✓" : n}</span>
      <span class="extitle"><b>${esc(ex.name)}</b>${ex.tag ? ` <span class="tag">${ex.tag}</span>` : ""}${ex.physio ? ` <span class="tag physio">Physio</span>` : ""}
        <small>${esc(summary)}</small></span>
      <span class="chev">${open ? "−" : "+"}</span>
    </button>`;
  if (!open) return `<section class="card ex ${complete ? "complete" : ""}">${head}</section>`;

  const warmW = t.weight == null ? "" : ex.unit === "band" ? "Light band" : `about ${roundTo(t.weight / 2, stepFor(ex)) || stepFor(ex)} lb`;
  const warm = entry?.warm;
  const rows = sets.map((s, i) => setRow(iso, id, ex, s, i)).join("");
  const next = complete && t.type !== "light" ? target(id, addDays(iso, 1), true) : null;
  return `
    <section class="card ex open ${complete ? "complete" : ""}">
      ${head}
      <p class="why">${esc(t.why)}</p>
      <div class="setrow warmrow ${warm ? "done" : ""}">
        <span class="setlabel" title="Warm-up">W</span>
        <span class="warmtext">${ex.unit === "bw" ? "Easy practice reps" : warmW ? `Lighter: ${warmW}` : "Lighter weight"}</span>
        <button class="check ${warm ? "on" : ""}" data-act="warm" data-id="${id}" aria-label="Warm-up done">✓</button>
      </div>
      ${rows}
      <div class="after">
        <div class="field">
          <label>Reps left in the tank on the last set</label>
          <div class="seg">${[0, 1, 2, 3].map((v) => `<button class="${entry?.rir === v ? "on" : ""}" data-act="rir" data-id="${id}" data-v="${v}">${v === 3 ? "3+" : v}</button>`).join("")}</div>
        </div>
        <div class="field inline">
          <label>Sharp pain?</label>
          <button class="toggle ${entry?.sharp ? "on danger" : ""}" data-act="sharp" data-id="${id}">${entry?.sharp ? "Yes" : "No"}</button>
        </div>
        <div class="field">
          <label>Knee ache (0–10, just for tracking): <b>${entry?.knee ?? "–"}</b></label>
          <input type="range" min="0" max="10" step="1" value="${entry?.knee ?? 0}" data-input="knee" data-id="${id}">
        </div>
        ${entry?.sharp ? `<p class="warn">Sharp pain: stop this exercise for today and mention it to the physio. Aches are fine; sharp pain isn't.</p>` : ""}
        ${next && next.weight != null && ex.unit !== "bw" ? `<p class="nexttime">Next time: <b>${esc(fmtLoad(ex, next.weight))}</b>, aim ${next.aim}</p>` : ""}
      </div>
      <p class="note">${esc(ex.note)}</p>
    </section>`;
}

function setRow(iso, id, ex, s, i) {
  const loadCtl = ex.unit === "bw"
    ? `<span class="bw">Bodyweight</span>`
    : `<div class="stepper">
        <button data-act="adj" data-id="${id}" data-i="${i}" data-k="w" data-d="-1" aria-label="Less weight">−</button>
        ${ex.unit === "band"
          ? `<span class="val band b${s.w || 1}">${esc(BANDS_SHORT[s.w] || "Light")}</span>`
          : `<input class="val" type="number" inputmode="decimal" step="any" value="${s.w ?? ""}" placeholder="lb" data-input="w" data-id="${id}" data-i="${i}">`}
        <button data-act="adj" data-id="${id}" data-i="${i}" data-k="w" data-d="1" aria-label="More weight">+</button>
      </div>`;
  return `
    <div class="setrow ${s.done ? "done" : ""}">
      <span class="setlabel" title="Set ${i + 1}">${i + 1}</span>
      ${loadCtl}
      <div class="stepper reps">
        <button data-act="adj" data-id="${id}" data-i="${i}" data-k="r" data-d="-1" aria-label="One rep fewer">−</button>
        <input class="val" type="number" inputmode="numeric" value="${s.r ?? ""}" data-input="r" data-id="${id}" data-i="${i}">
        <button data-act="adj" data-id="${id}" data-i="${i}" data-k="r" data-d="1" aria-label="One rep more">+</button>
      </div>
      <button class="check ${s.done ? "on" : ""}" data-act="done" data-id="${id}" data-i="${i}" aria-label="Set done">✓</button>
    </div>`;
}

function dayNote(iso) {
  return `<section class="card notecard"><label for="daynote">Notes for the day</label>
    <textarea id="daynote" rows="2" placeholder="How did it feel?" data-input="note">${esc(db.logs[iso]?.note || "")}</textarea></section>`;
}

function viewRun(iso, plan) {
  const r = db.logs[iso]?.run || {};
  const optional = plan.run === "optional";
  if (!plan.km && !r.km) {
    return `<section class="card empty rest"><div class="big">☾</div><h2>Rest day</h2><p>No run planned this week. Rest, or do something easy you enjoy.</p>
      <button class="primary" data-act="runanyway">Log a run anyway</button></section>${dayNote(iso)}`;
  }
  const pace = r.km && r.min ? r.min / r.km : null;
  const paceTxt = pace ? `${Math.floor(pace)}:${pad(Math.round((pace % 1) * 60))} /km` : "–";
  return `
    <section class="sessionhead run">
      <h2>${esc(plan.name)}</h2>
      <div class="bigtarget">${plan.km || "–"}<span> km</span></div>
      <div class="muted small">${optional ? "Optional. Skip it if you're tired. " : ""}Easy, conversational pace: you should be able to talk in full sentences.</div>
    </section>
    <section class="card runlog">
      <div class="field">
        <label>Distance (km)</label>
        <div class="stepper wide">
          <button data-act="runadj" data-k="km" data-d="-0.5">−</button>
          <input class="val" type="number" inputmode="decimal" step="any" value="${r.km ?? ""}" placeholder="${plan.km || 0}" data-input="run" data-k="km">
          <button data-act="runadj" data-k="km" data-d="0.5">+</button>
        </div>
      </div>
      <div class="field">
        <label>Time (minutes)</label>
        <div class="stepper wide">
          <button data-act="runadj" data-k="min" data-d="-1">−</button>
          <input class="val" type="number" inputmode="decimal" step="any" value="${r.min ?? ""}" placeholder="0" data-input="run" data-k="min">
          <button data-act="runadj" data-k="min" data-d="1">+</button>
        </div>
      </div>
      <div class="stat"><span>Pace</span><b>${paceTxt}</b></div>
      <div class="field">
        <label>How hard did it feel? (1 = very easy, 10 = all-out)</label>
        <div class="seg ten">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => `<button class="${r.effort === v ? "on" : ""}" data-act="runset" data-k="effort" data-v="${v}">${v}</button>`).join("")}</div>
      </div>
      <div class="field inline">
        <label>Sharp pain?</label>
        <button class="toggle ${r.sharp ? "on danger" : ""}" data-act="runsharp">${r.sharp ? "Yes" : "No"}</button>
      </div>
      <div class="field">
        <label>Knee ache (0–10, just for tracking): <b>${r.knee ?? "–"}</b></label>
        <input type="range" min="0" max="10" step="1" value="${r.knee ?? 0}" data-input="run" data-k="knee">
      </div>
      ${r.sharp ? `<p class="warn">Sharp pain: walk home, skip the next run if it's still there, and tell the physio.</p>` : ""}
      ${r.km ? `<p class="nexttime">${r.km >= (plan.km || 0) ? "Target hit. Nice." : `Logged ${r.km} of ${plan.km} km.`}</p>` : ""}
    </section>
    ${dayNote(iso)}`;
}

// ---------- Plan screen ----------
function viewPlan() {
  const cur = inPlan(todayISO()) ? weekOf(todayISO()) : 0;
  const rows = [];
  for (let w = 1; w <= db.settings.weeks; w++) {
    const type = weekType(w);
    const total = RUNS.long[w - 1] + RUNS.easy[w - 1] + RUNS.optional[w - 1];
    const ws = weekStart(w);
    rows.push(`
      <div class="weekrow ${w === cur ? "current" : ""}">
        <button class="weekgo" data-act="gotoweek" data-w="${w}">
          <b>Week ${w}</b><small>${fmtDate(ws, { month: "short", day: "numeric" })} – ${fmtDate(addDays(ws, 6), { month: "short", day: "numeric" })}</small>
        </button>
        <div class="weekkm"><b>${RUNS.long[w - 1]} km</b><small>long run · ${total} km week</small></div>
        <button class="chip big ${type}" data-act="cycleweek" data-w="${w}">${WEEK_TYPES[type].label}</button>
      </div>`);
  }
  return `
    <header class="pagehead"><h1>The plan</h1><p class="muted">Tap a week's label to switch between normal, heavy and light. Tap the week to open it.</p></header>
    <section class="card">
      <div class="presets">${Object.keys(WEEK_PRESETS).map((k) => `<button class="pill" data-act="preset" data-k="${esc(k)}">${esc(k)}</button>`).join("")}</div>
      <div class="types">${Object.entries(WEEK_TYPES).map(([k, v]) => `<p><span class="chip ${k}">${v.label}</span> ${esc(v.desc)}</p>`).join("")}</div>
    </section>
    <section class="card weeks">${rows.join("")}</section>
    <section class="card">
      <h3>Every week</h3>
      <ul class="layout">
        ${[0, 1, 2, 3, 4, 5, 6].map((d) => { const l = WEEK_LAYOUT[d]; return `<li><b>${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]}</b> ${esc(l.session ? SESSIONS[l.session].name : l.name)}</li>`; }).join("")}
      </ul>
      <p class="muted small">Thursday, weeks 1–4: banded hip-flexor march (the hip-flexor month). Weeks 5–12: monster walk instead.</p>
    </section>`;
}

// ---------- Progress screen ----------
function viewProgress() {
  const weeks = db.settings.weeks;
  const planned = [], actual = [];
  for (let w = 1; w <= weeks; w++) {
    planned.push(RUNS.long[w - 1] + RUNS.easy[w - 1] + RUNS.optional[w - 1]);
    let km = 0;
    for (let d = 0; d < 7; d++) km += +(db.logs[addDays(weekStart(w), d)]?.run?.km || 0);
    actual.push(km);
  }
  const max = Math.max(...planned, ...actual, 1);
  const bw = 100 / weeks;
  const bars = planned.map((p, i) => {
    const x = i * bw;
    const hp = (p / max) * 100, ha = (actual[i] / max) * 100;
    return `<rect class="planbar" x="${x + bw * 0.15}" y="${100 - hp}" width="${bw * 0.7}" height="${hp}" rx="1"/>
            <rect class="actbar" x="${x + bw * 0.28}" y="${100 - ha}" width="${bw * 0.44}" height="${ha}" rx="1"/>`;
  }).join("");
  const totalKm = actual.reduce((a, b) => a + b, 0);
  const runs = Object.values(db.logs).filter((d) => d.run?.km).length;
  const liftDays = Object.keys(db.logs).filter(liftDayStarted).length;

  const groups = Object.entries(SESSIONS).map(([key, s]) => {
    const ids = [...new Set([...s.exercises(1), ...s.exercises(12)])].filter((id) => !(key === "bands" && id === "leg_press"));
    return `<h3>${esc(s.name)}</h3>${ids.map(exProgressRow).join("")}`;
  }).join("");

  return `
    <header class="pagehead"><h1>Progress</h1></header>
    <section class="stats">
      <div><b>${liftDays}</b><span>lift days</span></div>
      <div><b>${runs}</b><span>runs</span></div>
      <div><b>${+totalKm.toFixed(1)}</b><span>km run</span></div>
    </section>
    <section class="card">
      <h3>Running: km per week</h3>
      <svg class="chart" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Planned and logged km for each week">${bars}</svg>
      <div class="axis">${planned.map((_, i) => `<span>${i + 1}</span>`).join("")}</div>
      <div class="legend"><span class="sw plan"></span> Planned <span class="sw act"></span> Logged</div>
    </section>
    <section class="card exprog">${groups}</section>`;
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
  let spark = "";
  if (pts.length > 1 && ex.unit !== "bw") {
    const ws = pts.map((p) => +p.w || 0), lo = Math.min(...ws), hi = Math.max(...ws), span = hi - lo || 1;
    const path = ws.map((w, i) => `${(i / (ws.length - 1)) * 100},${28 - ((w - lo) / span) * 24}`).join(" ");
    spark = `<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none"><polyline points="${path}"/></svg>`;
  }
  const last = pts[pts.length - 1];
  return `<div class="prow">
    <div><b>${esc(ex.name)}</b><small>${last ? `Last: ${esc(fmtLoad(ex, last.w))} × ${last.r} · ${fmtDate(last.d, { month: "short", day: "numeric" })}` : "Not logged yet"}</small></div>
    ${spark || `<span></span>`}
    <div class="pnext"><small>Next</small><b>${esc(ex.unit === "bw" ? `${next.aim} reps` : fmtLoad(ex, next.weight))}</b></div>
  </div>`;
}

// ---------- Settings ----------
function viewSettings() {
  const s = db.settings;
  return `
    <header class="pagehead"><h1>Settings</h1></header>
    <section class="card form">
      <div class="field"><label>Day 1 of the plan (a Sunday)</label><input type="date" value="${s.startDate}" data-input="setting" data-k="startDate"></div>
      <div class="field"><label>Weight step (lb)</label><input type="number" inputmode="decimal" step="any" value="${s.lbStep}" data-input="setting" data-k="lbStep"></div>
      <div class="field"><label>Band step (levels)</label><input type="number" inputmode="numeric" value="${s.bandStep}" data-input="setting" data-k="bandStep"></div>
      <div class="field"><label>Rest timer (seconds)</label><input type="number" inputmode="numeric" value="${s.restSeconds}" data-input="setting" data-k="restSeconds"></div>
      <p class="muted small">Bands: 1 Light · 2 Medium · 3 Heavy · 4 Extra heavy · 5 Heaviest. Match these to the colours of the bands you own.</p>
    </section>
    <section class="card form">
      <h3>Your data</h3>
      <p class="muted small">Everything is saved only on this phone. Export a backup now and then; you can bring it back with Import.</p>
      <button class="primary" data-act="export">Export backup</button>
      <button class="secondary" data-act="csv">Export to spreadsheet (CSV)</button>
      <label class="secondary filebtn">Import backup<input type="file" accept="application/json,.json" data-input="import" hidden></label>
      <button class="danger-btn" data-act="reset">Erase everything</button>
    </section>
    <section class="card"><h3>How the targets work</h3>
      <p class="small">Each exercise starts from the weight you used last time. When every heavy set reaches the top of the rep range, with at least 1 rep left in the tank and no sharp pain, the next target goes up one step (${s.lbStep} lb, or one band). Otherwise it stays, and the aim is one more rep than last time. Light weeks don't change the targets. Aches and soreness are normal; only sharp pain holds things back.</p>
    </section>`;
}

// ---------- timer ----------
function timerBar() {
  if (!ui.timer) return "";
  const left = Math.max(0, Math.ceil((ui.timer.end - Date.now()) / 1000));
  return `<div class="timer ${left === 0 ? "up" : ""}">
    <span>${left === 0 ? "Rest done: next set" : `Rest <b>${Math.floor(left / 60)}:${pad(left % 60)}</b>`}</span>
    <button data-act="timeradd">+30s</button><button data-act="timerstop">${left === 0 ? "OK" : "Skip"}</button></div>`;
}
let audioCtx = null;
function startTimer() {
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch (e) { /* no sound */ }
  ui.timer = { end: Date.now() + db.settings.restSeconds * 1000, beeped: false };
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
setInterval(() => {
  if (!ui.timer) return;
  const el = document.querySelector(".timer");
  if (Date.now() >= ui.timer.end && !ui.timer.beeped) { ui.timer.beeped = true; beep(); }
  if (el && !document.activeElement?.matches("input,textarea")) el.outerHTML = timerBar();
}, 500);

// ---------- events ----------
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-act]");
  if (!b) return;
  const a = b.dataset.act, id = b.dataset.id, iso = ui.date;
  const i = +b.dataset.i;
  switch (a) {
    case "tab": ui.tab = b.dataset.tab; window.scrollTo(0, 0); break;
    case "day": ui.date = addDays(ui.date, +b.dataset.n); break;
    case "gotoday": ui.date = todayISO(); break;
    case "hideinstall": localStorage.setItem("hideInstall", "1"); break;
    case "toggle": ui.expanded[iso] = ui.expanded[iso] === id ? null : id; break;
    case "warm": { const e = liftEntry(iso, id, true); e.warm = !e.warm; save(); break; }
    case "adj": {
      const e = liftEntry(iso, id, true), ex = EXERCISES[id], s = e.sets[i], d = +b.dataset.d;
      if (b.dataset.k === "w") {
        const step = stepFor(ex), cur = +s.w || 0;
        s.w = ex.unit === "band" ? Math.min(5, Math.max(1, (cur || 1) + d)) : Math.max(0, +(cur + d * step).toFixed(2));
        e.sets.forEach((o, j) => { if (j > i && !o.done) o.w = s.w; }); // carry new weight to later sets
      } else s.r = Math.max(0, (+s.r || 0) + d);
      save(); break;
    }
    case "done": {
      const e = liftEntry(iso, id, true);
      const s = e.sets[i];
      s.done = !s.done;
      if (s.done) startTimer();
      save(); break;
    }
    case "rir": {
      const e = liftEntry(iso, id, true); const v = +b.dataset.v;
      e.rir = e.rir === v ? null : v; save();
      if (isComplete(iso, id) && e.rir != null) {
        const ids = dayPlan(iso).exercises; const nxt = ids.find((x) => !isComplete(iso, x));
        if (nxt) ui.expanded[iso] = nxt;
      }
      break;
    }
    case "sharp": { const e = liftEntry(iso, id, true); e.sharp = !e.sharp; save(); break; }
    case "runadj": {
      const day = dayLog(iso, true); day.run = day.run || {};
      const k = b.dataset.k, plan = dayPlan(iso);
      const base = day.run[k] ?? (k === "km" ? plan.km || 0 : 0);
      day.run[k] = Math.max(0, +(+base + +b.dataset.d).toFixed(2));
      save(); break;
    }
    case "runset": { const day = dayLog(iso, true); day.run = day.run || {}; const v = +b.dataset.v; day.run.effort = day.run.effort === v ? null : v; save(); break; }
    case "runsharp": { const day = dayLog(iso, true); day.run = day.run || {}; day.run.sharp = !day.run.sharp; save(); break; }
    case "runanyway": { const day = dayLog(iso, true); day.run = Object.assign({ km: 1 }, day.run); save(); break; }
    case "gotoweek": ui.date = weekStart(+b.dataset.w); ui.tab = "today"; window.scrollTo(0, 0); break;
    case "cycleweek": {
      const w = +b.dataset.w, order = ["normal", "heavy", "light"];
      const nxt = order[(order.indexOf(weekType(w)) + 1) % order.length];
      if (nxt === "normal") delete db.settings.weekTypes[w]; else db.settings.weekTypes[w] = nxt;
      save(); break;
    }
    case "preset": db.settings.weekTypes = Object.assign({}, WEEK_PRESETS[b.dataset.k]); save(); break;
    case "timeradd": if (ui.timer) { ui.timer.end = Math.max(ui.timer.end, Date.now()) + 30000; ui.timer.beeped = false; } break;
    case "timerstop": ui.timer = null; break;
    case "export": download(`lift-run-backup-${todayISO()}.json`, JSON.stringify(db, null, 2), "application/json"); return;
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
  else if (k === "setting") {
    const key = el.dataset.k;
    if (key === "startDate") { if (!el.value) return; db.settings.startDate = el.value; }
    else if (el.value !== "" && +el.value > 0) db.settings[key] = +el.value;
  } else if (k === "import") { importFile(el.files[0]); return; }
  save(); render();
});
document.addEventListener("input", (ev) => {
  const el = ev.target;
  if (el.type === "range") { const lbl = el.previousElementSibling?.querySelector("b"); if (lbl) lbl.textContent = el.value; }
});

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
    localStorage.setItem(STORE_KEY, JSON.stringify(data)); db = load(); render();
  }).catch(() => alert("That file isn't a backup from this app."));
}
function toCSV() {
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const out = [["date", "week", "type", "exercise", "set", "load", "reps", "reps_left", "sharp_pain", "knee_ache", "km", "minutes", "effort", "note"].join(",")];
  for (const d of Object.keys(db.logs).sort()) {
    const day = db.logs[d], wk = inPlan(d) ? weekOf(d) : "";
    for (const [id, e] of Object.entries(day.lifts || {})) {
      const ex = EXERCISES[id] || { name: id, unit: "lb" };
      e.sets.forEach((s, i) => { if (s.done) out.push([d, wk, "lift", q(ex.name), i + 1, q(fmtLoad(ex, s.w)), s.r, e.rir ?? "", e.sharp ? "yes" : "", e.knee ?? "", "", "", "", ""].join(",")); });
    }
    if (day.run && day.run.km) out.push([d, wk, "run", "", "", "", "", "", day.run.sharp ? "yes" : "", day.run.knee ?? "", day.run.km, day.run.min ?? "", day.run.effort ?? "", q(day.note)].join(","));
  }
  return out.join("\n");
}

render();
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
