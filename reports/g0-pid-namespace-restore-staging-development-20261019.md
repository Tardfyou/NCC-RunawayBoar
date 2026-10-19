# PID namespace restore staging regression

Status: development evidence only. This report does not pass G0 or T20 and does not certify complete production isolation.

On 2026-10-19, the production Bubblewrap child gained a private PID namespace. The restore owner marker still identified a process only by its numeric PID and start time. A restore child therefore read `ENOENT` for an active owner in the host PID namespace and removed that owner's staging directory.

Owner marker version 2 records the local PID, process start time, PID namespace device/inode, staging directory device/inode, and an optional trusted-launcher identity. Cleanup checks a PID only when its namespace matches the current process. A live launcher identity is positive evidence that a foreign owner may still be active; a missing or exited launcher does not prove the foreign owner is dead. Unknown and legacy version 1 records are retained.

The production launcher cleans the destination parent before it enters the Bubblewrap PID namespace. When a foreign owner has a guardian in the launcher's namespace, the trusted host cleanup resolves its local PID through visible `/proc/*/status` `NSpid` values, PID namespace inode and process start time. It keeps a matching live process and reclaims a stale owner only when the process view is complete and no matching process remains. A restore child still preserves active owners it cannot observe across PID namespaces. Directory ownership, mode, file type, link-count and inode checks remain in force.

Focused restore verification passed 3/3 cases, including a real Bubblewrap child whose active foreign owner is preserved and then reclaimed after the child exits. The full [source verification](verification-development-20261018T191130Z.json) passed frozen installation, type checking, 326/326 tests, build, 24 module imports and compiled CLI help; 120 source digests remained stable. It records zero live-model requests, zero human approvals and `competitionAcceptancePassed=false`.

Stale version 1 markers and foreign-namespace owners whose guardian identity or `/proc` visibility cannot be verified remain unknown and may leave staging data behind. This is a conservative cleanup limitation, not evidence of complete crash recovery or resistance to arbitrary same-UID races. Dynamic mount replacement, full process/resource protection, network egress isolation, real-model evaluation and human approval remain unverified; G0/T20 and G0-G5 remain open.
