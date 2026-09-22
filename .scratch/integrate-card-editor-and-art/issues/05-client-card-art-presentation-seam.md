# 05: Client card-art presentation seam

**What to build:** Cards in the player's hand and other card views render their authored art using server-provided card metadata and resolved art identifiers/URLs. The client presentation seam does not call the rules resolver, load content from the filesystem, or invent card definitions in the browser — authoritative card information continues to come from the server, so visual art integration cannot change rules or reveal unshared data. Cards without art metadata render the defined fallback or card back; cards without a resolvable asset degrade consistently.

Demoable end to end: play a session — cards in hand show their authored art, and artless cards render the defined fallback so the interface stays usable for incomplete or legacy content.

**Blocked by:** 01 (canonical card round trip), 02 (canonical deck round trip), 04 (asset-serving boundary).

**Status:** ready-for-agent

- [ ] Client renders cards from server-provided metadata and resolved art identifiers/URLs only
- [ ] Cards in hand and other card views display their authored art
- [ ] Cards without art metadata render the defined fallback/card-back treatment; no broken image URLs
- [ ] Visual art integration does not alter rules behavior or client-accessible data
- [ ] Client component tests assert accessible behavior and resolved URLs for: valid selected asset, no art metadata, unavailable asset, card-back fallback, and hover/emblem variants
