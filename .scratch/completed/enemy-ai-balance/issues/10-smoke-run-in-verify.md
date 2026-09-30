# 10: Smoke run in `verify`

**What to build:** A rules or content change that makes the AI crash, hang, submit a rejected intent or break determinism fails `verify`.

A node:test file runs a balance run of about 200 fixed seeds across the shipped presets. It asserts:
- zero rejections;
- zero hangs (every battle ends or hits the turn cap);
- replay equality for a sample of its battles;
- a loose mirror win-rate band (for example, 35–65%), so ordinary content tuning never breaks the build.

It is deterministic, so it can't be flaky. The full statistical run stays on demand and is not part of `verify`.

**Blocked by:** 05 (Node budget, deduplication and width cap), 09 (Balance CLI and presets)

**Status:** resolved

- [x] The smoke test runs about 200 fixed seeds over the shipped presets, under both profiles
- [x] It fails on any rejection, and on any battle that neither ends nor hits the turn cap
- [x] A sample of its battles replays byte-identically
- [x] The Warden mirror falls inside the loose band
- [x] It runs as part of `npm run test`, and so as part of `verify`, in a time that doesn't noticeably slow the check
