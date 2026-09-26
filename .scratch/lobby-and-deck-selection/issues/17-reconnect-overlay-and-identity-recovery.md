# 17: Reconnect overlay and identity recovery

**What to build:** Connection trouble is explained instead of breaking the screen. A dropped transport shows a "Reconnecting…" overlay with diagnostics; an expired or terminated session recovers automatically into browsing with a notice; changing your display name gives you a fresh session. See spec "Client: one connection" (identity failures, name change), "Client: presentation" (overlay), and decision ticket 05.

**Blocked by:** 12 (Client lobby screen)

**Status:** ready-for-agent

- [ ] Reducer gains `reconnecting`: transport drop → reconnecting; reconnect resumes into the prior screen
- [ ] "Reconnecting…" overlay shows the endpoint diagnostics, makes the lobby inert, and locks battle input
- [ ] Identity failures (`session_expired`, `session_terminated`, unknown credential, `no_session`) drop the stored credential, establish a fresh session, and land in browsing with "Your session ended — you left the room."
- [ ] Saving a new name while browsing re-establishes a fresh session and replaces the stored credential
- [ ] The client's full-screen `error` state and the DOM connection-status line are retired
- [ ] Tests: connection client credential replacement on identity failure and on name change; reducer reconnecting and identity-failure transitions
- [ ] `pnpm verify` passes
