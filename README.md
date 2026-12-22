# Lift & Run

A phone web app for a 12-week strength and running plan. No build step, no server code, no
accounts: plain HTML, CSS and JavaScript in `app/`.

## What it does

- **Today** opens on the day's session, with the week laid out in a strip above it.
  The plan is a fixed order of days: Day 1 heavy glutes, Day 2 upper body + core,
  Day 3 long easy run, Day 4 piano / rest, Day 5 bands + leg press, Day 6 easy run,
  Day 7 optional short run.
- **Pick your day**: tap the "Week 1 · Day 2" button at the top (or Change on the
  Plan tab) and choose which plan day today is. Every later day follows in order, so
  missing a day or starting late just shifts the rest. Days already logged keep
  their place. The first time the app opens it asks her to confirm the day.
- Each exercise shows the target weight or band and the reps to aim for. Log the
  warm-up, then each heavy set. For one-sided exercises, one check covers both sides.
  After the first heavy set the card asks about sharp pain first, then reps left in
  the tank, then knee ache (tracking only). Sharp pain starts blank, and the card
  stays open until it's answered.
- **Rest timer**: starts after each set and keeps the screen on while it runs (on
  iPhone, needs iOS 18.4 or later once installed). Tap it for a full-screen countdown.
- **Targets** follow the spreadsheet's rules: go up one step (2.5 lb or one
  band) when every heavy set reaches the top of the rep range with at least 1
  rep left and sharp pain answered No. Otherwise aim for one more rep than last time.
- **Plan** shows all 12 weeks with the date each day lands on, and lets you mark
  any week Normal, Heavy (3 heavy sets) or Form focus (about 70%, one band lighter,
  targets don't move). One tap applies a heavy/form-focus wave.
- **Progress** shows planned vs logged km per week and each exercise's last and
  next load.
- **More**: the rules (sets, no scale, pain), how targets go up, band colours (tap
  to match her own bands), Home Screen steps, backup export/import with the date of
  the last backup, CSV, step sizes and rest time.

Data is stored only in the phone's browser (localStorage). Add the app to the
Home Screen so iOS keeps it, and export a backup now and then. The Home Screen copy
keeps its own log, so export from the browser first and import it there.

## Changing the plan

Everything about the plan lives in `app/plan.js`: exercises, rep ranges,
starting weights, the weekly layout and run distances. The schedule
starts on Day 1 (Dec 20, 2026) until she picks another day. No workouts are
pre-loaded: this repo is public, so logged results stay out of it.

## Run it on this Mac

```bash
python3 -m http.server 5178 --directory app
```

Then open http://localhost:5178. The offline cache is skipped on localhost, so
edits show up on reload. After changing files, bump `CACHE` in `app/sw.js` so
installed copies pick up the new version.

## Hosting

Every push to `main` deploys `app/` to GitHub Pages
(`.github/workflows/pages.yml`).
