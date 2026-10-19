# G0 task network namespace and host broker development report

Status: partial development evidence. G0/T20 and G0-G5 remain open.

## Implementation

For production task launches, the trusted launcher starts the task child with a separate Bubblewrap network namespace. The child does not inherit the host network interfaces or routes, so direct TCP to host-side peers is unavailable in the tested environment. Non-task launcher commands retain their existing launch policy.

When a task profile is present, the trusted launcher creates a private per-run broker directory and Unix socket, starts the broker in the host network namespace, and passes the socket path plus a random 256-bit client key to the protected profile runtime. The directory is owned by the current UID with mode 0700; the socket is checked and set to mode 0600. Every broker RPC must authenticate with the per-run key. The task runtime receives a narrow Landlock grant for the socket; nested Bubblewrap shell and Git jobs receive neither the key in their environment nor a broker socket grant. Shutdown closes the broker and removes the run-owned socket and directory after the child exits.

The model channel accepts only the canonical endpoint in the trusted profile and POST requests. It disables redirects and uses the configured pinned HTTP transport. The separate network channel exists only when the profile configures network transfer; the broker rejects origins outside `network.maximumOrigins` before DNS resolution and reuses the profile's pinned HTTP transport. `trustedOrigins`, task destinations, data-flow policy, and per-request approval remain decisions of the protected host runtime; the broker ceiling is the transport upper bound, not a replacement for those decisions. Broker requests use bounded frames, one-use plan IDs, expiry, request limits, abort propagation, and bounded responses. This is HTTP mediation for the supported transports, not a general-purpose proxy.

Protected remote MCP requests use the authorized network transport through the broker. The trusted local MCP proxy remains inside the task process and can reach its configured loopback endpoint directly within that process's network namespace. That loopback path was kept local after an integration regression caught it being routed incorrectly through the host broker.

## Evidence

The prior-source verification [195511Z](verification-development-20261018T195511Z.json) passed the frozen install, type check, 328/328 tests, build, 25 compiled-module imports, and CLI help. Its 122 input digests were stable during those checks. Live model requests and human approval runs were both zero. It predates the follow-up below and is not a verification of the current source.

| Regression | Observed result |
|---|---|
| A real child in an unshared network namespace connects directly to a host-side loopback TCP fixture | Connection does not succeed |
| The same child submits an HTTP request through the broker to the controlled fixture | The fixture receives the request and the child receives the expected bounded response |
| The model broker receives a path other than the configured endpoint or a method other than POST | The request is rejected before another fixture request is received |
| Production profile exercises remote MCP broker transport and local MCP loopback proxy | Both supported routes pass their controlled integration regression |

The 2026-10-19 follow-up closes a broker boundary found after that verification: a real unshared child with no valid per-run key gets `request-rejected`; a child with the valid key cannot plan an origin outside `network.maximumOrigins`, and the excluded fixture receives zero requests. The existing in-scope child request still succeeds through the pinned broker. Focused broker tests passed 3/3, and the HTTP, MCP, profile, production CLI, and profile-MCP regression set passed 44/44 with TypeScript checking and build. Compiled CLI help also passed. The origin check happens before the broker calls the pinned transport, so the excluded destination is not resolved or contacted.

The first full run of the follow-up source reported 328/329 because its SIGKILL archive assertion rejected every `turn/end`, including normal tool-call round endings. The assertion now rejects only a completed terminal turn. The source-bound verification [203027Z](verification-development-20261018T203027Z.json) subsequently passed all 329 tests, typecheck, build, 25 compiled-module imports, and CLI help with 122 stable input digests. The clean-directory, empty-store replay [deployment 07](clean-deployment-development-20261019-07/summary.md) passed the same checks after downloading 564 packages and reusing zero.

The evidence comes from controlled local services and real child processes. It does not include a live model call, a public-network capacity test, or a full production deployment on a clean machine.

## Remaining boundary

This change blocks direct task-child TCP, rejects unauthenticated broker clients, enforces the profile origin ceiling, and mediates the configured model and protected host HTTP/remote MCP paths. The per-run key is held by the protected profile runtime; compromise of that runtime can still issue authenticated broker requests and bypass its own host-side authorization checks. The broker does not independently reproduce `trustedOrigins`, task-intent, data-flow, or ask/allow decisions. It does not establish complete production isolation. Landlock ABI 4 remains partial on this host; dynamic mount changes, same-UID concurrency, all main-process/log/spill/attachment paths, complete temporary-resource limits, and every production profile combination remain unaccepted. The broker does not constrain internal behavior of arbitrary remote MCP servers, and this controlled regression does not establish rollback for remote effects. Real model requests and human approval evidence remain absent. G0/T20 is not closed.
