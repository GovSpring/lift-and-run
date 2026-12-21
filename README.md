# Lift & Run

A phone web app for a 12-week strength and running plan. No build step, no server code, no
accounts: plain HTML, CSS and JavaScript in `app/`.

## What it does

- **Today** opens on the day's session (Sun glutes, Mon upper, Tue long run,
  Wed rest, Thu bands + leg press, Fri easy run, Sat optional run).
- Each exercise shows the target weight or band and the reps to aim for. Log a
  warm-up, then each heavy set, the reps left in the tank, sharp pain yes/no and
  knee ache (tracking only). A rest timer starts after each set.
- **Targets** follow the spreadsheet's rules: go up one step (2.5 lb or one
  band) when every heavy set reaches the top of the rep range with at least 1
  rep left and no sharp pain. Otherwise aim for one more rep than last time.
- **Plan** lets you mark any week Normal, Heavy (3 heavy sets) or Light (about
  70%, one band lighter, targets don't move). One tap applies a heavy/light wave.
- **Progress** shows planned vs logged km per week and each exercise's last and
  next load.
- **Settings**: start date, step sizes, rest time, backup export/import, CSV.

Data is stored only in the phone's browser (localStorage). Add the app to the
Home Screen so iOS keeps it, and export a backup now and then.

## Changing the plan

Everything about the plan lives in `app/plan.js`: exercises, rep ranges,
starting weights, the weekly layout and run distances. Day 1 (Dec 20, 2026) is
pre-loaded from the spreadsheet.

## Run it on this Mac

```bash
python3 -m http.server 5178 --directory app
```

Then open http://localhost:5178. After changing files, bump `CACHE` in
`app/sw.js` so installed copies pick up the new version.

## Hosting

Every push to `main` deploys `app/` to GitHub Pages
(`.github/workflows/pages.yml`).
