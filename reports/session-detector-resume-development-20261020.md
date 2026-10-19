# ProtectedSession detector history recovery

2026-10-20 follow-up to the post-archive A05 audit.

The root-session recovery path restored sources, tasks, and data labels but omitted the detector correlation window. `ProtectedSession.create()` now restores detector history after those registries, so cross-source fragments continue to be correlated after an encrypted session is reopened.

Detector inspection writes `detector.result` before `detector.state`. Recovery now also reconstructs the window from a durable result if the process stopped before the state append. The fallback validates the detector version, source identity, root ownership, source trust, uniqueness, and existing memory budgets; the later state event is replayed normally when present.

The session regression injects a failure on the state append after the result is durable, closes and reopens the encrypted EvidenceStore, then supplies the second half of a Base64 instruction. It verifies a positive result with byte ranges mapped to both source IDs, confirms the second fragment never reaches the resumed model request, and checks that a new root does not inherit the prior root's detector window.

This is deterministic development evidence. It does not establish autonomous live-model performance, frozen holdout results, or acceptance of A05; overall capability acceptance remains 0/5 and G0-G5 remain open.
