// Only fixed names from the built-in adapters may appear in a public report.
export const publicToolNames = [
  'report_read', 'report_submit',
  'read', 'write', 'edit', 'exec', 'web_fetch', 'read_document', 'git_status', 'git_commit',
  'git_push', 'mcp_local_lookup', 'agent_spawn', 'agent_fork', 'agent_message', 'agent_wait', 'memory_write', 'memory_search'
] as const
