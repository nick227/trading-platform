/**
 * AgentConfigurationVersion content for sources and tools.
 * Personality and mandate validation stay in their own modules.
 */
import { resolveInformationAccess } from './agentInformationCatalog.js'

function platformOwner(userId) {
  return userId === 'usr_platform_canonical' ||
    (typeof userId === 'string' && userId.startsWith('usr_platform_'))
}

export function validateAgentConfiguration(content) {
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    throw new Error('Invalid agent configuration')
  }
  const keys = Object.keys(content)
  if (keys.some(key => key !== 'sources' && key !== 'tools')) {
    throw new Error('Invalid agent configuration')
  }
  return resolveInformationAccess(content)
}

export async function informationAccessForBot(bot, prismaClient) {
  const id = bot?.config?.configurationVersionId
  if (!id) return null
  const row = await prismaClient.agentConfigurationVersion.findUnique({
    where: { id },
    include: { partner: { select: { userId: true } } }
  })
  if (!row?.partner) throw new Error('AI configuration version missing')
  if (row.partner.userId !== bot.userId && !platformOwner(row.partner.userId)) {
    throw new Error('AI configuration ownership mismatch')
  }
  return validateAgentConfiguration(row.content)
}
