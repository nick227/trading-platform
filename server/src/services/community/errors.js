/**
 * Foundational Community, Profile & Schedule Errors (MR 1.1)
 */

export class CommunityValidationError extends Error {
  constructor(message, { code = 'INVALID_COMMUNITY_INPUT', field = null } = {}) {
    super(message)
    this.name = 'CommunityValidationError'
    this.code = code
    this.field = field
    this.statusCode = 400
  }
}

export class CommunityForbiddenError extends Error {
  constructor(message, { code = 'COMMUNITY_FORBIDDEN' } = {}) {
    super(message)
    this.name = 'CommunityForbiddenError'
    this.code = code
    this.statusCode = 403
  }
}

export class CommunityNotFoundError extends Error {
  constructor(message = 'Requested resource was not found', { code = 'COMMUNITY_NOT_FOUND' } = {}) {
    super(message)
    this.name = 'CommunityNotFoundError'
    this.code = code
    this.statusCode = 404
  }
}

export class CommunityConflictError extends Error {
  constructor(message = 'Resource was modified concurrently or already exists', { code = 'COMMUNITY_CONFLICT' } = {}) {
    super(message)
    this.name = 'CommunityConflictError'
    this.code = code
    this.statusCode = 409
  }
}
