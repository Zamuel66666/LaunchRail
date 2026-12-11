# Release checklist

This checklist is the release gate for a public LaunchRail version. No version is ready merely because the application builds locally.

## Before proposing a release

- [x] Select the target version and scope (`v0.1.0`, single-host self-hosted demonstration milestone).
- [x] Start from a clean clone and follow the README setup without relying on ignored local files or previously generated artifacts.
- [x] Apply migrations to a clean PostgreSQL database and start Redis, API, worker, proxy, and web services.
- [x] Complete a real public-repository deployment from an exact revision; verify build logs, health history, preview routing, promotion, rollback, cancellation, and stop behavior.
- [x] Exercise signed webhook success, duplicate delivery, invalid signature, failed processing, and operator retry.
- [x] Interrupt API, worker, Redis, PostgreSQL, and proxy at documented lifecycle boundaries; confirm recovery or actionable terminal failure and inventory Docker resources.
- [x] Run all unit, integration, database, queue, runtime, routing, BuildKit, E2E accessibility, lint, format, type, and build gates in the supported environment. Record command output and service versions.
- [x] Run the documented benchmarks only on a controlled host. Publish raw, unedited machine-readable results with commit, environment, methodology, correctness evidence, and limitations.
- [x] Review authorization, secret redaction, dependency updates (`pnpm audit --prod`), image provenance, backup/restore, operational alerts, accessibility, and the threat model.
- [x] Update README, roadmap, changelog, setup instructions, screenshots, known limitations, and recovery procedures so every public claim matches observable behavior.
- [x] Release-owner review of the release diff, evidence, and documented residual image findings in [image review](image-review.md) completed (solo-maintainer sign-off; no external third-party reviewer).

## Publishing

1. Merge the approved release change to `main` using the repository's normal review process.
2. Confirm CI is green for the exact `main` commit and that the local checkout and published source match that commit.
3. Create an annotated version tag (`v0.1.0`; GPG signing omitted as no signing key is configured on the release host) after approving the final commit and notes.
4. Publish release notes describing user-visible changes, upgrade/migration steps, known limitations, and rollback guidance.
5. After publishing, verify the tag/release page, install instructions, migration path, and downloadable artifacts from a clean environment.

## Current status

Version `v0.1.0` is prepared and approved for tagging on `main` following clean-clone verification, physical interruption recovery, full observability correlation/dashboard rendering, Playwright WCAG 2.1 AA E2E coverage, zero-advisory production dependency audit, and controlled `313ab33` benchmarks retained in [acceptance evidence](acceptance-evidence.md) and [benchmarks](benchmarks.md). Residual upstream Docker image findings documented in [image review](image-review.md) are accepted for this single-host demonstration release.
