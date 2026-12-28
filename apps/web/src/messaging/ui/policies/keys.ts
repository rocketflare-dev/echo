export const policiesKey = ['messaging:policies'] as const

export const agreementSettingKey = (tenantId: string) =>
  ['messaging:agreement-setting', tenantId] as const

/** By workspace: a person agrees once in each. */
export const agreementKey = (tenantId: string) => ['messaging:agreement', tenantId] as const
