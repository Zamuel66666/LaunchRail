# Documentation assets

Store recruiter- and user-facing screenshots, diagrams, GIFs, and short demonstration assets here when the depicted milestone is complete.

Before committing an asset:

- Use a descriptive name such as `deployment-live-build-logs.png`.
- Crop irrelevant desktop content and keep text legible.
- Remove tokens, secrets, personal data, private repository URLs, and local machine identifiers.
- Prefer source-controlled Mermaid for architecture diagrams that do not require raster imagery.
- Link the asset from the README or the document that explains what it proves.
- Do not add empty-form or unfinished-interface screenshots merely to make the repository look active.

## Current assets

- `foundation-status-page.jpg` — Phase 1 web foundation page showing the initial platform base.
- `project-workspace.png` — Authenticated operator console on clean revision `313ab33` showing organization switcher, project configuration, active and superseded release history, and accessible action controls.
- `deployment-runtime-log.png` — Real synthetic Node deployment (`examples/apps/structured-logs`) after HTTP probe, showing recorded `HTTP 200` health-check latency and bounded structured JSON runtime output.
- `operations-dashboard.png` — Provisioned Grafana `13.2.3` `LaunchRail Operations` dashboard rendering live Prometheus scrapes over the local acceptance run (`313ab33`).
