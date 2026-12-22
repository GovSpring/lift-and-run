// The training plan, taken from 12_week_strength_10k_tracker_v4.xlsx.
// Change exercises, rep ranges or run distances here; the app reads everything from this file.

const BANDS = ["", "Light", "Medium", "Heavy", "Extra heavy", "Heaviest"]; // levels 1–5
const BANDS_SHORT = ["", "Light", "Medium", "Heavy", "X-heavy", "Max"]; // fits the set row

const EXERCISES = {
  // Sunday: heavy glutes
  glute_bridge:   { name: "Glute bridge", reps: [8, 10], unit: "lb", start: 30, note: "Total load." },
  rdl:            { name: "Romanian deadlift", reps: [10, 12], unit: "lb", start: 35, note: "Total load (35 = 17.5 lb per hand)." },
  split_squat:    { name: "Supported split squat", reps: [8, 10], unit: "lb", start: 30, side: "each leg", note: "Total load (30 = 15 lb per hand)." },
  ham_curl:       { name: "Seated hamstring curl", reps: [10, 12], unit: "lb", start: 40, note: "Machine display." },
  hip_abduction:  { name: "Seated hip abduction", reps: [12, 15], unit: "lb", start: 25, note: "Machine display; pushes knees out." },
  leg_press:      { name: "Leg press", reps: [8, 10], unit: "lb", start: 50, note: "Machine display. Sunday and Thursday share this progression." },
  // Monday: upper body + core
  bench:          { name: "Dumbbell bench press", reps: [8, 10], unit: "lb", start: null, note: "Total load. First time: find a weight you can do for about 9 hard reps." },
  lat_pulldown:   { name: "Lat pulldown", reps: [8, 10], unit: "lb", start: 20, note: "Machine display; previously 20–25 lb." },
  cable_row:      { name: "Seated cable row", reps: [8, 12], unit: "lb", start: 40, note: "Row pull machine; use the same machine each time." },
  shoulder_press: { name: "Dumbbell shoulder press", reps: [8, 10], unit: "lb", start: null, note: "Total load. First time: find a weight you can do for about 9 hard reps." },
  biceps_curl:    { name: "Dumbbell biceps curl", reps: [10, 12], unit: "lb", start: 7.5, perHand: true, note: "Per hand." },
  triceps:        { name: "Triceps pushdown", reps: [10, 12], unit: "lb", start: null, note: "Machine display. First time: find a weight for about 11 hard reps." },
  pallof:         { name: "Pallof press", reps: [10, 12], unit: "bw", side: "each side", note: "Hold the band or cable still; don't let it twist you." },
  // Thursday: physio warm-up, bands, leg press
  hip_airplane:   { name: "Hip airplanes", reps: [5, 6], unit: "bw", side: "each leg", physio: true, note: "Physio exercise: do it the way the physio prescribed." },
  side_plank:     { name: "Side plank / physio hip lift", reps: [8, 10], unit: "bw", side: "each side", physio: true, note: "Physio exercise: do it the way the physio prescribed." },
  knee_raise:     { name: "Banded standing knee raise", reps: [10, 12], unit: "band", start: 1, side: "each leg", tag: "Hip flexor", note: "Band around both feet or anchored low behind. Drive the knee up to hip height." },
  supine_march:   { name: "Banded lying hip-flexor march", reps: [10, 12], unit: "band", start: 1, side: "each leg", tag: "Hip flexor", note: "On your back, band around both feet. Pull one knee to your chest against the band." },
  monster_walk:   { name: "Monster walk", reps: [10, 12], unit: "band", start: 1, side: "each way", repWord: "steps", note: "Band at ankles. Low, diagonal steps forward, then backward." },
  kickback:       { name: "Banded standing kickback", reps: [12, 15], unit: "band", start: 1, side: "each leg", note: "Band at ankles or anchored low in front. Squeeze the glute; don't arch your back." },
  lateral_walk:   { name: "Lateral band walk", reps: [12, 15], unit: "band", start: 1, side: "each way", repWord: "steps", note: "Band above the knees. Stay low and sweep the leg out to the side." },
  reverse_lunge:  { name: "Banded reverse lunge", reps: [8, 10], unit: "band", start: 1, side: "each leg", note: "Band under the front foot, ends held at your shoulders." },
};

const SESSIONS = {
  glutes: { name: "Heavy glutes", exercises: () => ["glute_bridge", "rdl", "split_squat", "ham_curl", "hip_abduction", "leg_press"] },
  upper:  { name: "Upper body + core", exercises: () => ["bench", "lat_pulldown", "cable_row", "shoulder_press", "biceps_curl", "triceps", "pallof"] },
  bands:  { name: "Bands + leg press", exercises: (week) => [
    "hip_airplane", "side_plank", "knee_raise",
    week <= 4 ? "supine_march" : "monster_walk", // weeks 1–4 are the hip-flexor month
    "kickback", "lateral_walk", "reverse_lunge", "leg_press",
  ] },
};

// Day of week (0 = Sunday) → what happens that day
const WEEK_LAYOUT = {
  0: { kind: "lift", session: "glutes" },
  1: { kind: "lift", session: "upper" },
  2: { kind: "run", run: "long", name: "Long easy run" },
  3: { kind: "rest", name: "Piano / rest" },
  4: { kind: "lift", session: "bands" },
  5: { kind: "run", run: "easy", name: "Easy run" },
  6: { kind: "run", run: "optional", name: "Optional recovery run" },
};

// Planned km per week (index 0 = week 1). 0 = no run that day.
const RUNS = {
  long:     [4, 4.5, 5, 4, 5.5, 6, 6.5, 5, 6.5, 7, 7.5, 8],
  easy:     [3, 3, 3, 3, 3, 3.5, 3.5, 3, 3.5, 3.5, 3, 2.5],
  optional: [0, 0, 0, 0, 2, 2, 2, 0, 2, 2, 2, 0],
};

// "light" is the saved key for Form focus weeks; renaming it would lose weeks already marked.
const WEEK_TYPES = {
  normal: { label: "Normal", short: "N", heavySets: 2, desc: "1 warm-up set, then 2 heavy sets at the target weight." },
  heavy:  { label: "Heavy",  short: "H", heavySets: 3, desc: "1 warm-up set, then 3 heavy sets. Push hard; these weeks drive progress." },
  light:  { label: "Form focus", short: "F", heavySets: 2, lightFactor: 0.7, desc: "1 warm-up set, then 2 sets at about 70% (one band lighter). Slow, clean reps to the top of the range. Form focus weeks don't move the targets." },
};

const WEEK_PRESETS = {
  "Current plan (all normal)": {},
  "Wave: heavy 3, 7, 11 · form focus 4, 8, 12": { 3: "heavy", 7: "heavy", 11: "heavy", 4: "light", 8: "light", 12: "light" },
};

const DEFAULT_SETTINGS = {
  startDate: "2026-12-20", // Day 1, a Sunday
  weeks: 12,
  lbStep: 2.5,
  bandStep: 1,
  restSeconds: 90,
  weekTypes: {},
};

// Day 1 (Sun Dec 20, 2026) as logged in the spreadsheet: 3 working sets each, RIR not recorded.
const SEED_LOGS = {
  "2026-12-20": {
    done: true,
    seeded: true,
    lifts: {
      glute_bridge:  { sets: [[30, 8], [30, 8], [30, 8]] },
      rdl:           { sets: [[35, 12], [35, 12], [35, 12]] },
      split_squat:   { sets: [[30, 10], [30, 10], [30, 10]] },
      ham_curl:      { sets: [[40, 10], [40, 10], [40, 10]] },
      hip_abduction: { sets: [[25, 12], [25, 12], [25, 12]] },
      leg_press:     { sets: [[50, 8], [50, 8], [50, 8]] },
    },
  },
};
