# Swarm Monitor

A read-only GitHub Pages dashboard for multi-agent review runs. It follows the newest active run, shows stage progress, and keeps the workflow outcome separate from numerical test results.

## Access

Open the private viewer link in a modern browser. A bare link opens the lock screen. The browser reads the key from the URL fragment, removes it from the address bar and keeps it for the current tab. Use **Lock** to clear this dashboard's session. Anyone with the link can read the feed, including its history. Only use links issued by the operator and keep them private.

## What the page measures

- Planned runs have an input but no synchronized start. Running stages show completed responses from the last snapshot. A delayed snapshot gets its own warning.
- Verified runs have a saved successful workflow receipt whose bindings were checked by the local observer. The page reports the recorded checks. It does not run a theorem prover.
- Numerical thresholds describe fixed cases in each run. They do not certify generated answers, establish hardware readiness or count as independent new tests when repeated.
- Refresh checks the published snapshot every 30 seconds while the tab is visible. On open, on manual refresh and periodically, the viewer asks GitHub for the current file on the feed branch. Cached copies may lag. The viewer keeps the newer copy for the duration of a session. A successful fetch says nothing about coordinator availability. The last change time and the selected run's update time are shown separately.

## Hosting

`main/docs` contains the static site. The separate `feed` branch stores an encrypted `state.json`. An external observer reads synchronized snapshots and updates that file only on change. The site has no dispatch endpoint, telemetry service, dependencies or build step. Changes to the web client affect everyone who unlocks the site, so review them before deploying.

To preview the public interface locally, run `python3 -m http.server 8000 --bind 127.0.0.1 --directory docs`. Open [the local preview](http://127.0.0.1:8000/). Keep keys, unencrypted snapshots, runtime logs, and source records outside the web root and Git history.
