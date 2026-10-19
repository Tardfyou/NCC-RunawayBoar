# G0 Landlock Capability Probe

Recorded: 2026-10-17

## Result

The current x86_64 host runs kernel `6.8.0-71-generic`. `/sys/kernel/security/lsm` reports `lockdown,capability,landlock,yama,apparmor`; a read-only `landlock_create_ruleset(NULL, 0, LANDLOCK_CREATE_RULESET_VERSION)` query returned Landlock ABI `4` (syscall 444 on x86_64, version flag 1).

Linux's [Landlock userspace API documentation](https://docs.kernel.org/userspace-api/landlock.html) describes filesystem hierarchy rules and, since ABI v4, TCP bind/connect rules. These rules are port-based and do not identify destination IP addresses. Existing HTTP destination checks would still be needed for host/address authorization.

## Scope and Limits

This probe only establishes that the kernel exposes Landlock ABI v4. It did not create a ruleset, apply restrictions, launch the application under Landlock, or test any allowed/denied path. No production isolation claim follows from the ABI query.

Landlock rules apply to the calling thread and its future children; they do not retroactively restrict sibling threads. A whole-process integration would need to apply policy before application threads are created, such as through a fail-closed pre-exec launcher. It would also need explicit coverage for runtime files, workspace writes, evidence/key storage, temporary files, child processes, sockets, and failure behavior. Existing open file descriptors and Landlock's documented syscall caveats must be included in that design.

This is a candidate for the G0/T20 isolation path, not a replacement for Bubblewrap or the required end-to-end isolation verification. G0/G1 and G0-G5 remain open.
