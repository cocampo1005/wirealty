import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InquiryPayload } from '@/lib/validation/inquiry'

// Synthetic credentials; the SMTP transport is mocked, so nothing is sent.
const PASSWORD = 'synthetic-smtp-password-9f2c'
const env = {
  SMTP_HOST: 'smtp.example.test',
  SMTP_PORT: '465',
  SMTP_SECURE: 'true',
  SMTP_USER: 'website@example.test',
  SMTP_PASSWORD: PASSWORD,
  SMTP_FROM_EMAIL: 'website@example.test',
  INQUIRY_TO_EMAIL: 'broker@example.test',
}

const sendMail = vi.fn()
const createTransport = vi.fn((options: unknown) => {
  void options
  return { sendMail }
})
vi.mock('nodemailer', () => ({ default: { createTransport: (options: unknown) => createTransport(options) } }))

async function deliver(payload: InquiryPayload) {
  vi.resetModules()
  const { deliverInquiry } = await import('@/lib/email/deliver-inquiry')
  return deliverInquiry(payload)
}

const property: InquiryPayload = {
  kind: 'property',
  name: 'Test Visitor <script>',
  email: 'visitor@example.test',
  phone: '555-010-0000',
  message: 'Is the property still available?\nThanks.',
  requestType: 'tour',
  propertyId: 'abc123',
  propertyTitle: 'Sample Building, Weston',
  pagePath: '/listings/sample-building-abc123',
}

beforeEach(() => {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  sendMail.mockReset()
  createTransport.mockClear()
})

afterEach(() => vi.unstubAllEnvs())

describe('deliverInquiry (SMTP)', () => {
  it('reports not_configured without SMTP credentials', async () => {
    vi.stubEnv('SMTP_PASSWORD', '')
    expect(await deliver(property)).toEqual({ status: 'not_configured' })
    expect(createTransport).not.toHaveBeenCalled()
  })

  it('sends from the brokerage mailbox to the recipient, with the visitor as Reply-To', async () => {
    sendMail.mockResolvedValue({ accepted: ['broker@example.test'], rejected: [] })
    expect(await deliver(property)).toEqual({ status: 'sent' })

    expect(createTransport.mock.calls[0][0]).toMatchObject({
      host: 'smtp.example.test',
      port: 465,
      secure: true,
      requireTLS: false,
      auth: { user: 'website@example.test', pass: PASSWORD },
    })
    const mail = sendMail.mock.calls[0][0]
    expect(mail.from).toEqual({ name: 'Weston International Realty', address: 'website@example.test' })
    expect(mail.to).toBe('broker@example.test')
    expect(mail.replyTo).toEqual({ name: 'Test Visitor <script>', address: 'visitor@example.test' })
    expect(mail.subject).toBe('Property inquiry — Test Visitor <script> — Sample Building, Weston')
    for (const expected of ['Schedule a tour', 'abc123', 'Is the property still available?', '/listings/sample-building-abc123']) {
      expect(mail.text).toContain(expected)
    }
    // Visitor input is escaped in the HTML version.
    expect(mail.html).toContain('Test Visitor &lt;script&gt;')
    expect(mail.html).not.toContain('<script>')
  })

  it('requires STARTTLS on port 587', async () => {
    vi.stubEnv('SMTP_PORT', '587')
    vi.stubEnv('SMTP_SECURE', 'false')
    sendMail.mockResolvedValue({ accepted: ['broker@example.test'], rejected: [] })
    await deliver({ ...property, kind: 'contact', interest: 'commercial' })
    expect(createTransport.mock.calls[0][0]).toMatchObject({ port: 587, secure: false, requireTLS: true })
  })

  it('reports success only when the recipient is accepted', async () => {
    sendMail.mockResolvedValue({ accepted: [], rejected: ['broker@example.test'] })
    expect(await deliver(property)).toEqual({ status: 'failed', detail: 'message rejected, recipient not accepted' })
  })

  it('summarizes SMTP errors without credentials or server text', async () => {
    const failures = [
      [Object.assign(new Error(`Invalid login: 535 auth failed for ${env.SMTP_USER} ${PASSWORD}`), { code: 'EAUTH', responseCode: 535, command: 'AUTH PLAIN' }), 'authentication failed, code EAUTH, SMTP 535, during AUTH PLAIN'],
      [Object.assign(new Error('Connection timeout'), { code: 'ETIMEDOUT', command: 'CONN' }), 'connection failed, code ETIMEDOUT, during CONN'],
      [Object.assign(new Error('Recipient refused'), { code: 'EENVELOPE', responseCode: 550 }), 'message rejected, code EENVELOPE, SMTP 550'],
      [new Error('something odd'), 'delivery error, code UNKNOWN'],
    ] as const
    for (const [error, detail] of failures) {
      sendMail.mockRejectedValueOnce(error)
      const result = await deliver(property)
      expect(result).toEqual({ status: 'failed', detail })
      expect(JSON.stringify(result)).not.toContain(PASSWORD)
      expect(JSON.stringify(result)).not.toContain(env.SMTP_USER)
    }
  })
})
