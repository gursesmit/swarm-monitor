# Swarm monitor

[Open the review network](https://gursesmit.github.io/swarm-monitor/)

Choose a run to see how the agents are connected. Select a numbered group, then select an agent to trace the incoming and outgoing reviews. Press Escape to step back. Zoom in and drag to pan, or use the fit control to reset the view.

## Reading the graph

- Each group has nine anonymous agents. Each agent reviews the next agent’s proposal, and the last reviews the first. The spokes collect each group’s work into one report. The center represents the run.
- Agent positions show assignments. A solid peer cycle means all reviews in that group have been received. Dashed lines indicate unfinished stages. Orange squares identify groups with a capped response. The app displays group totals without attributing a response or a threshold result to an individual.
- A preflight receipt alone does not count as a start. An active run that goes more than 150 seconds without an update appears as delayed.
- Verified runs have a successful workflow receipt whose bindings the observer checked locally. The numerical thresholds apply to fixed cases reused across runs. A verified workflow does not certify generated text or establish design readiness.

## Refresh and publication

The browser checks for a new snapshot every five seconds while visible. You can pause polling, refresh manually, or pin an older run. Opening a group keeps the current run selected during refresh. An unchanged snapshot leaves the network in place.

The main branch hosts static files from `docs/` through GitHub Pages. A local observer checks synchronized records every five seconds and publishes [aggregate status](https://github.com/gursesmit/swarm-monitor/blob/feed/status.json) only on change. Coordinator synchronization and GitHub caching can delay updates. The browser checks the current file revision on open, on manual refresh and periodically. It ignores older copies that arrive later.

The public feed includes anonymous run and series numbers, model sizes, timing, throughput, stage counts and check totals. For each anonymous group the observer checks recorded review links locally. It publishes seven counts in order, comprising group size, received proposals, reviews and reports, then capped proposals, reviews and reports. Incomplete or inconsistent local files can leave the group breakdown unavailable. Prompts, answers, identities, source identifiers, file paths and design material stay local.

The site cannot dispatch or approve runs. There is no build step. To preview locally, run `python3 -m http.server 8000 --bind 127.0.0.1 --directory docs` and open [the local preview](http://127.0.0.1:8000/). The preview reads the public feed.
