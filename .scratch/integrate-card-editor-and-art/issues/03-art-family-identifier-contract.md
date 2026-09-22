# 03: Art-family identifier contract — deterministic discovery

**What to build:** A normalized family/tier identifier contract shared by the editor, the asset-serving boundary, and the client — independent of local absolute paths or incidental filename suffixes. Discovery lists only canonical family/tier entries, deterministically filtering duplicate `copy` artifacts, hover-only files (when discovering selectable base art), arbitrary PNGs, and special assets such as card backs. Special assets get explicit named roles (card face/emblem, hover/text panel, card back) rather than being inferred as normal card art. Selection, normalization, filtering, and sorting are deterministic regardless of filesystem enumeration order.

Demoable end to end: the editor's art picker shows the same correct choices on every machine, and a selected family/tier produces the same identifier in the editor and the game client.

**Blocked by:** None (can start immediately — independent of the card/deck line).

**Status:** ready-for-agent

- [ ] Family/tier identifiers are normalized and path-independent
- [ ] Discovery excludes `copy` artifacts, hover-only files, arbitrary PNGs, and family/tier-less special files such as card backs
- [ ] Card backs and hover/emblem/text-panel variants are available through explicit named roles
- [ ] Discovery, filtering, and sorting are deterministic and documented
- [ ] Editor and client resolve the same identifier for the same selected family/tier
- [ ] Art-catalog tests cover parsing, stable sorting, duplicate filtering, exclusions, special assets, missing directories, and malformed names
