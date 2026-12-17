import { z } from 'zod'

// ESM evaluates dependencies before the importing module body. Configure
// zod before any shared object schemas can capture JIT-enabled defaults.
z.config({ jitless: true })
export { z }
