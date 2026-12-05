import { deliverInquiry } from '@/lib/email/deliver-inquiry'
import { RateLimiter, clientAddress } from '@/lib/security/rate-limit'
import {
  hasErrors,
  normalizeInquiry,
  validateInquiry,
  type InquiryResponse,
} from '@/lib/validation/inquiry'

/**
 * POST /api/inquiries — receives every form on the site.
 *
 * The response always states what actually happened: `ok: true` is returned
 * only after the email provider has accepted the message. If delivery is not
 * configured or fails, the form shows an explicit error with direct contact
 * details, so a lead is never lost silently.
 */

// Basic in-memory rate limit: 5 submissions per 10 minutes per client address.
// This is per server instance; add a shared store (or a WAF rule) if the site
// is ever deployed across multiple instances.
const submissions = new RateLimiter(5, 10 * 60 * 1000)

function json(body: InquiryResponse, status: number): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return json({ ok: false, code: 'invalid' }, 400)
  }

  const payload = normalizeInquiry(body)

  // Honeypot / implausibly fast submission: accept and discard without sending.
  // Automated senders get no signal; real visitors never trigger this.
  if (payload.company || (payload.elapsedMs !== undefined && payload.elapsedMs < 1500)) {
    return json({ ok: true }, 200)
  }

  const errors = validateInquiry(payload)
  if (hasErrors(errors)) return json({ ok: false, code: 'invalid', errors }, 422)

  if (!submissions.take(clientAddress(request.headers))) return json({ ok: false, code: 'rate_limited' }, 429)

  const result = await deliverInquiry(payload)

  if (result.status === 'sent') return json({ ok: true }, 200)

  if (result.status === 'not_configured') {
    console.warn('[inquiries] Email delivery is not configured (SMTP_HOST / SMTP_USER / SMTP_PASSWORD / SMTP_FROM_EMAIL). Inquiry was NOT sent.')
    return json({ ok: false, code: 'not_configured' }, 503)
  }

  console.error(`[inquiries] Delivery failed: ${result.detail}`)
  return json({ ok: false, code: 'delivery_failed' }, 502)
}
