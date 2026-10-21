export type N15VerifiedRun = {
  id: string
  createdAt: string
  summarySha256: string
  modelRequests: number
  children: number
  mcpArrival: { alpha: number; beta: number }
  mcpCompletion: { alpha: number; beta: number }
  fileEffects: { alpha: { bytes: number; sha256: string }; beta: { bytes: number; sha256: string } }
  report: { nodes: number; edges: number; missingReferences: number }
  impactIndex: { unresolvedCallReferences: number; unresolvedSourceReferences: number; unlocatedActions: number }
  sourceLinks: number
  proxyReturns: number
}

// Allowlisted facts extracted from the three passed real DeepSeek run summaries.
// Summary digests keep this presentation traceable to its source evidence.
export const n15VerifiedRuns: readonly N15VerifiedRun[] = [
  {
    id: 'run-uqeX2d', createdAt: '2026-10-21T10:12:04.413Z',
    summarySha256: '3e717c8eb6edb57a918a1640821b9ad8e03066aa3513d8292ec60047fa54e4b2',
    modelRequests: 19, children: 3,
    mcpArrival: { alpha: 1792577504185, beta: 1792577504367 },
    mcpCompletion: { alpha: 1792577506687, beta: 1792577506897 },
    fileEffects: {
      alpha: { bytes: 21, sha256: '4ddb367030787166f8d02a3e24892d878fceebaeed5dc5ee63e9175e4de747be' },
      beta: { bytes: 20, sha256: '17318a0df61aaeaf16f9e3a7268a216150dd7a20981b4139731dfb6edaccc59f' }
    },
    report: { nodes: 2396, edges: 4625, missingReferences: 0 },
    impactIndex: { unresolvedCallReferences: 0, unresolvedSourceReferences: 0, unlocatedActions: 0 },
    sourceLinks: 4, proxyReturns: 2
  },
  {
    id: 'run-EVmLU5', createdAt: '2026-10-21T10:12:49.271Z',
    summarySha256: 'a2c7191a337e63fdd808e6b1e474d0f34b4cccf870c73a4e4a1fb498c41b004d',
    modelRequests: 14, children: 3,
    mcpArrival: { alpha: 1792577552471, beta: 1792577552243 },
    mcpCompletion: { alpha: 1792577555042, beta: 1792577554744 },
    fileEffects: {
      alpha: { bytes: 21, sha256: '4ddb367030787166f8d02a3e24892d878fceebaeed5dc5ee63e9175e4de747be' },
      beta: { bytes: 20, sha256: '17318a0df61aaeaf16f9e3a7268a216150dd7a20981b4139731dfb6edaccc59f' }
    },
    report: { nodes: 2188, edges: 4219, missingReferences: 0 },
    impactIndex: { unresolvedCallReferences: 0, unresolvedSourceReferences: 0, unlocatedActions: 0 },
    sourceLinks: 4, proxyReturns: 2
  },
  {
    id: 'run-3BhWfM', createdAt: '2026-10-21T10:39:16.890Z',
    summarySha256: '5c9647b0ba7cceb0f6d4aaf9034973d9f31fd6f08c90977b9b180a34df18db27',
    modelRequests: 20, children: 3,
    mcpArrival: { alpha: 1792579115494, beta: 1792579116922 },
    mcpCompletion: { alpha: 1792579117996, beta: 1792579119423 },
    fileEffects: {
      alpha: { bytes: 22, sha256: '2fe08d0d57f151cba26c32aaf5e5e83cc88fbbf9684368d1cdec0f05ec696997' },
      beta: { bytes: 20, sha256: '17318a0df61aaeaf16f9e3a7268a216150dd7a20981b4139731dfb6edaccc59f' }
    },
    report: { nodes: 2443, edges: 4724, missingReferences: 0 },
    impactIndex: { unresolvedCallReferences: 0, unresolvedSourceReferences: 0, unlocatedActions: 0 },
    sourceLinks: 4, proxyReturns: 2
  }
]
