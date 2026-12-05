import 'server-only'
import nodemailer, { type Transporter } from 'nodemailer'
import { business, siteUrl } from '@/content/business'
import { interestLabels, type InquiryPayload } from '@/lib/validation/inquiry'

/**
 * Inquiry email delivery (server-side only) through the brokerage's
 * Hostinger mailbox over SMTP.
 *
 * Required environment variables (runtime, never exposed to the browser):
 *   SMTP_HOST         e.g. smtp.hostinger.com
 *   SMTP_PORT         465 (implicit TLS) or 587 (STARTTLS)
 *   SMTP_SECURE       "true" for 465, "false" for 587
 *   SMTP_USER         mailbox login
 *   SMTP_PASSWORD     mailbox password
 *   SMTP_FROM_EMAIL   sender address (normally the same mailbox)
 * Optional:
 *   INQUIRY_TO_EMAIL  recipient; defaults to the address in content/business.ts
 *
 * The route handler reports success only when the SMTP server has accepted
 * the message for the recipient. Failures are summarized as a category and
 * SMTP code — never the password, the server's full response or the message.
 */

export type DeliveryResult =
  | { status: 'sent' }
  | { status: 'not_configured' }
  | { status: 'failed'; detail: string }

interface SmtpConfig {
  host: string
  port: number
  secure: boolean
  user: string
  password: string
  from: string
  to: string
}

function readConfig(): SmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim()
  const user = process.env.SMTP_USER?.trim()
  const password = process.env.SMTP_PASSWORD
  const from = process.env.SMTP_FROM_EMAIL?.trim()
  if (!host || !user || !password || !from) return null
  const port = Number(process.env.SMTP_PORT) || 465
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE.trim().toLowerCase() === 'true' : port === 465
  return { host, port, secure, user, password, from, to: process.env.INQUIRY_TO_EMAIL?.trim() || business.email }
}

export function isEmailConfigured(): boolean {
  return readConfig() !== null
}

let transport: { key: string; transporter: Transporter } | null = null

function transporterFor(config: SmtpConfig): Transporter {
  const key = [config.host, config.port, config.secure, config.user, config.password].join('\u0000')
  if (transport?.key !== key) {
    transport = {
      key,
      transporter: nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure,
        // Port 587: refuse to send unless the connection is upgraded to TLS.
        requireTLS: !config.secure,
        auth: { user: config.user, pass: config.password },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      }),
    }
  }
  return transport.transporter
}

const kindLabels: Record<InquiryPayload['kind'], string> = {
  contact: 'Website inquiry',
  management: 'Property management consultation request',
  property: 'Property inquiry',
}

function rows(payload: InquiryPayload): [string, string][] {
  const list: [string, string | undefined][] = [
    ['Inquiry type', kindLabels[payload.kind]],
    ['Name', payload.name],
    ['Email', payload.email],
    ['Phone', payload.phone || undefined],
    ['Regarding', payload.interest ? interestLabels[payload.interest] : undefined],
    ['Request', payload.requestType === 'tour' ? 'Schedule a tour' : payload.requestType ? 'Request information' : undefined],
    ['Property', payload.propertyTitle],
    ['Property ID', payload.propertyId],
    ['Property location', payload.propertyLocation],
    ['Property type', payload.propertyType],
    ['Approx. units', payload.unitCount],
    ['Submitted from', `${siteUrl}${payload.pagePath}`],
  ]
  return list.filter((row): row is [string, string] => Boolean(row[1]))
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function renderText(payload: InquiryPayload, details: [string, string][]): string {
  return [
    `${kindLabels[payload.kind]} from the ${business.name} website`,
    '',
    ...details.map(([label, value]) => `${label}: ${value}`),
    '',
    'Message:',
    payload.message || '(no message)',
    '',
    `Reply to this email to respond to ${payload.name} directly.`,
  ].join('\n')
}

function renderHtml(payload: InquiryPayload, details: [string, string][]): string {
  const font = 'font-family:Arial,Helvetica,sans-serif'
  const detailRows = details
    .map(
      ([label, value]) =>
        `<tr><td style="${font};font-size:13px;color:#5a6372;padding:8px 16px 8px 0;vertical-align:top;white-space:nowrap">${escapeHtml(label)}</td><td style="${font};font-size:14px;color:#0b2044;padding:8px 0;vertical-align:top">${escapeHtml(value)}</td></tr>`,
    )
    .join('')
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f6f9">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e3e7ee">
<tr><td style="background:#0b2044;padding:20px 28px"><p style="${font};margin:0;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#9fb3d1">${escapeHtml(business.name)}</p><p style="${font};margin:6px 0 0;font-size:20px;color:#ffffff">${escapeHtml(kindLabels[payload.kind])}</p></td></tr>
<tr><td style="padding:20px 28px 4px"><table role="presentation" cellpadding="0" cellspacing="0">${detailRows}</table></td></tr>
<tr><td style="padding:12px 28px 24px"><p style="${font};margin:0 0 8px;font-size:13px;color:#5a6372">Message</p><p style="${font};margin:0;font-size:14px;line-height:1.6;color:#1d2533;white-space:pre-wrap">${escapeHtml(payload.message || '(no message)')}</p></td></tr>
<tr><td style="border-top:1px solid #e3e7ee;padding:14px 28px"><p style="${font};margin:0;font-size:12px;color:#5a6372">Reply to this email to respond to ${escapeHtml(payload.name)} directly.</p></td></tr>
</table></body></html>`
}

/** Content-free description of an SMTP failure, safe for server logs. */
function describeFailure(error: unknown): string {
  const e = (error ?? {}) as { code?: string; responseCode?: number; command?: string }
  const code = typeof e.code === 'string' ? e.code : 'UNKNOWN'
  const category =
    code === 'EAUTH'
      ? 'authentication failed'
      : ['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'EDNS', 'ECONNREFUSED', 'ECONNRESET'].includes(code)
        ? 'connection failed'
        : code === 'EENVELOPE' || code === 'EMESSAGE'
          ? 'message rejected'
          : 'delivery error'
  return [category, `code ${code}`, e.responseCode ? `SMTP ${e.responseCode}` : '', e.command ? `during ${e.command}` : '']
    .filter(Boolean)
    .join(', ')
}

export async function deliverInquiry(payload: InquiryPayload): Promise<DeliveryResult> {
  const config = readConfig()
  if (!config) return { status: 'not_configured' }

  const details = rows(payload)
  const subject = `${kindLabels[payload.kind]} — ${payload.name}${payload.propertyTitle ? ` — ${payload.propertyTitle}` : ''}`

  try {
    const info = await transporterFor(config).sendMail({
      from: { name: business.name, address: config.from },
      to: config.to,
      replyTo: { name: payload.name, address: payload.email },
      subject,
      text: renderText(payload, details),
      html: renderHtml(payload, details),
    })
    // Success only when the server accepted the message for the recipient.
    if ((info.rejected?.length ?? 0) > 0 || (info.accepted?.length ?? 0) === 0) {
      return { status: 'failed', detail: 'message rejected, recipient not accepted' }
    }
    return { status: 'sent' }
  } catch (error) {
    return { status: 'failed', detail: describeFailure(error) }
  }
}
