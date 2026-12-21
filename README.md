# Swarm monitor

[Open the public dashboard](https://gursesmit.github.io/swarm-monitor/)

A read-only view of multi-agent review runs. Select a series or status to filter the history. Select a run to inspect it, or follow the newest active run. If none is active, the dashboard shows the latest run with a recorded start.

## Reading the counts

- Planned runs have an input but no synchronized start. A preflight receipt alone does not count as a start.
- The three rings count proposals, peer reviews and group reports. Amber segments count responses that reached a length limit.
- Verified runs have a successful workflow receipt whose bindings the observer checked locally. Numerical thresholds apply to fixed cases. Repeated runs reuse those cases. A verified workflow does not certify generated answers or establish design readiness.
- The history counts review assignments across verified runs in the current filter. The same agents can participate more than once.
- The page checks for updates every 30 seconds while visible. On open, on manual refresh and periodically, it requests the feed file directly from GitHub. The file cache can lag. The viewer keeps the newer snapshot when a stale copy arrives. If a run stops reporting progress for more than 150 seconds, it is marked delayed.

## Architecture

The main branch hosts static files in `docs/` through GitHub Pages. A separate observer reads synchronized run records and publishes [aggregate status](https://github.com/gursesmit/swarm-monitor/blob/feed/status.json) on the feed branch only when the data changes. The observer sends anonymous series and run numbers, model sizes, timestamps, stage counts, throughput, enumerated states, and check totals. It excludes prompts, responses, identities, source identifiers, file paths and private design material.

The site cannot dispatch or approve a run. It has no build step or external dependencies. To preview it locally, run `python3 -m http.server 8000 --bind 127.0.0.1 --directory docs` and open [the local preview](http://127.0.0.1:8000/). The preview reads the same public feed.
