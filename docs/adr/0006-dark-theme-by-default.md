# 0006 — Dark theme by default

- Status: accepted
- Date: 2026-11-29
- Affects: FR-UI-2

## Context

FR-UI-2 asked the UI to follow the system colour scheme until the user picks a theme. The design
reference capi-navigator starts in dark mode, and the product owner wants certdeck to do the same.

## Decision

certdeck starts in the dark theme. The light/dark toggle stays, and an explicit choice is still
remembered per browser in `localStorage`.

## Consequences

- Same first impression as capi-navigator, independent of the operating system setting.
- Users on a light system theme see dark mode until they switch once.
