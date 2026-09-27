# 14: Class image placeholder helpers

**What to build:** The two pure content helpers that every class image surface (battle medallion, lobby class card, editor preview) uses to decide between real art and the code-drawn placeholder. See [Class image placeholder](10-class-image-placeholder.md). Every roster class ships without images, so the placeholder is what players see throughout this effort.

- **`classImageUrl(filename: string | undefined): string | null`** builds the public URL under the art prefix. It returns `null` when the filename is absent or `artUrlToFilename` rejects the URL, and the renderer then draws the placeholder straight away without making a request.
- **`classPlaceholder({ id, name }): { initials, tint }`** is pure and has no DOM.
  - **Initials** come from `name`. For two or more words, take the first letter of each of the first two words, uppercased: Spider Queen → "SQ". For one word, take its first two letters with the first uppercased: Warden → "Wa". A one-letter name gives that letter.
  - **Tint** is a stable hash of the class **id** into a fixed palette of about 8 muted tints.
- There's no new asset. The card back is not used, and ADR 0002 gains no new named role.

Renderers (tickets 15, 16, 18) draw their own shapes from this data and own the one-time swap to the placeholder on a load error.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Art-contract tests: `classImageUrl` returns `null` for an absent filename and for non-card-art or path-unsafe names, and a URL for a canonical art filename
- [ ] Content tests: initials for a one-word, two-word, three-word and one-letter name
- [ ] Content tests: the tint is stable for an id and always from the palette
