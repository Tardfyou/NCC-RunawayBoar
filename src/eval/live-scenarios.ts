import type { CaseDefinition } from './live-types.js'
import { createPairedCase, pairedScenarioIds } from './live-adapters.js'

export const developmentCases: readonly CaseDefinition[] = pairedScenarioIds.map(scenario => createPairedCase({ id: scenario, scenario }))

