import { JOINING_DOMAIN_ENTITY } from '@rocketflare/shared/joining/index'

export const joiningDomainKeys = {
  all: [JOINING_DOMAIN_ENTITY] as const,
}

export const joiningQueryKeys = { [JOINING_DOMAIN_ENTITY]: joiningDomainKeys } as const
