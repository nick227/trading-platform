/**
 * Shared research domain. Owners: 'platform_agent' (ownerId = personality handle)
 * and 'research_partner' (ownerId = ResearchPartner id). The ledger stores no
 * foreign key to either owner, so archiving a partner or re-provisioning a bot
 * never touches research history.
 */
export * from './lifecycle.js'
export * from './ledger.js'
export * from './methodologies.js'
export * from './outlook.js'
export * from './corrections.js'
export * from './threads.js'
export * from './collaboration.js'
export * from './scorecard.js'
export * from './voices.js'
export * from './history.js'
export * from './publications.js'
export * from './network.js'
export * from './calendar.js'
export * from './accuracy.js'
export * from './symbolResearch.js'
