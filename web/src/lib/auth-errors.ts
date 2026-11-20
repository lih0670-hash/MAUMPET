import type { FormEvent } from 'react'
import { copy } from '../copy'
import type { AuthFailure } from './client'

const auth = copy.auth
const messagesByCode = new Map([
  ['invalid_credentials', auth.invalidCredentials],
  ['user_not_found', auth.invalidCredentials],
  ['email_not_confirmed', auth.emailNotConfirmed],
  ['user_already_exists', auth.emailExists],
  ['email_exists', auth.emailExists],
  ['email_address_invalid', auth.invalidEmail],
  ['over_email_send_rate_limit', auth.emailRateLimit],
  ['over_request_rate_limit', auth.requestRateLimit],
  ['email_address_not_authorized', auth.emailSendFailed],
  ['email_send_failed', auth.emailSendFailed],
  ['weak_password', auth.weakPassword],
  ['same_password', auth.samePassword],
  ['signup_disabled', auth.signupDisabled],
  ['email_provider_disabled', auth.signupDisabled],
  ['user_banned', auth.accountUnavailable],
  ['invite_not_found', auth.inviteInvalid],
  ['session_expired', auth.sessionExpired],
  ['session_not_found', auth.sessionExpired],
  ['otp_expired', auth.linkInvalid],
])

// Older Auth responses and an invite trigger can return a message without a specific code.
const messagesByText = new Map([
  ['invalid login credentials', auth.invalidCredentials],
  ['email not confirmed', auth.emailNotConfirmed],
  ['user already registered', auth.emailExists],
  ['email rate limit exceeded', auth.emailRateLimit],
  ['error sending confirmation email', auth.emailSendFailed],
  ['error sending recovery email', auth.emailSendFailed],
  ['database error saving new user', auth.signupFailed],
  ['signups not allowed for this instance', auth.signupDisabled],
  ['로그인이 필요합니다', auth.sessionExpired],
  ['동의가 필요합니다', auth.consentRequired],
  ['상담사 초대코드 확인 후 가입해 주세요', auth.inviteRequired],
  ['초대 정보를 확인할 수 없습니다', auth.inviteInvalid],
  ['사용할 수 없는 상담사 초대코드입니다', auth.inviteInvalid],
  ...[auth.inviteRequired, auth.inviteInvalid, copy.demo.signupFirst, copy.demo.invalidInput, copy.demo.invalidData, copy.demo.storageError]
    .map(message => [message.toLowerCase(), message] as const),
])

export function getAuthErrorMessage(error: AuthFailure, fallback: string): string {
  const codeMessage = messagesByCode.get(error.code ?? '')
  if (codeMessage) return codeMessage

  const message = error.message.trim().toLowerCase()
  const knownMessage = messagesByText.get(message)
  if (knownMessage) return knownMessage
  if (message.startsWith('unable to validate email address')) return auth.invalidEmail
  if (message.startsWith('password should be at least')) return auth.weakPassword
  if (error.status === 429) return auth.requestRateLimit
  if (error.name === 'AuthRetryableFetchError') return auth.failure
  if (error.name === 'AuthSessionMissingError') return auth.sessionExpired
  if (error.code === 'validation_failed') return auth.invalidInput
  return fallback
}

export function authInputMessages(required: string, invalid = required) {
  return {
    onInvalid(event: FormEvent<HTMLInputElement>) {
      const input = event.currentTarget
      input.setCustomValidity(input.validity.valueMissing ? required : invalid)
    },
    onInput(event: FormEvent<HTMLInputElement>) {
      event.currentTarget.setCustomValidity('')
    },
  }
}
