export function normalizeInviteName(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

export function normalizeInvitePhone(value: string): string {
  return value.replace(/[\s()+.\-]/g, '')
}

export function validInviteIdentity(name: string, phone: string): boolean {
  const normalizedName = normalizeInviteName(name)
  return normalizedName.length > 0 && normalizedName.length <= 80 && /^\d{9,15}$/.test(normalizeInvitePhone(phone))
}
