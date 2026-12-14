# FitCrew

Personal gym + nutrition + body tracker. Plain JS PWA, no build step, data stays on the device (IndexedDB).

## Deploy (GitHub Pages)
1. New public repo, push these files to `main` (no `.claude/` needed).
2. Repo → Settings → Pages → Deploy from branch → `main` / root.
3. On iPhone, open `https://<you>.github.io/<repo>/` in Safari → Share → **Add to Home Screen**.

Updates: push new files; the app picks them up on the second launch (stale-while-revalidate).

## Local
```
python -m http.server 8765    # then http://localhost:8765
node test.mjs                 # logic self-check
```

## First run
Settings → enter target weight/date, age → **Derive targets** → Save. Then **Export JSON** now and then:
iOS can evict web-app storage if the app goes unused for weeks.

## Steps from Apple Health
See Settings in the app: a Shortcut copies today's step sum to the clipboard, then Home → **Paste**.

## Files
`index.html` shell + CSS · `app.js` UI/storage · `logic.js` pure math (tested by `test.mjs`) · `sw.js` offline cache · `manifest.webmanifest` · `icon.png`
