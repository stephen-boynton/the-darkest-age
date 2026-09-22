# 01: Establish and resume a server-owned player session

**What to build:** A browser can establish a development-scoped player session and receive an opaque player identifier and session credential, then resume that session later without creating a second identity. Identity requests have explicit success and failure responses, malformed or oversized requests have no side effects, and duplicate or retried requests are safe. The client retains the credential for its current lifetime and returns to identity setup when the credential is invalid or expired.

**Blocked by:** None (can start immediately).

**Status:** done

- [x] A valid establishment request returns a server-issued opaque `playerId` and separate opaque session credential without trusting client-provided identity or presentation data as ownership.
- [x] A valid resume request returns the existing authoritative session and does not create a second player identity or credential.
- [x] Duplicate and retried establishment/resume requests have defined idempotent behavior.
- [x] Malformed messages, invalid credential shapes, unknown invalid fields where applicable, and messages exceeding the existing payload limit are rejected without creating or mutating session state.
- [x] Invalid or expired credentials produce explicit identity/session errors that do not reveal another player's state.
- [x] The browser can retain the session credential for the current client lifetime, continue after successful establishment/resume, and return to identity setup after an identity/session failure.
- [x] Protocol-boundary and lifecycle tests cover establishment, resume, invalid input, retry behavior, and no-mutation failures.
