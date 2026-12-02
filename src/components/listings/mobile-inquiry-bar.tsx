'use client'

import { Phone } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils/cn'
import { Button } from '@/components/ui/button'

/** Marks content the bar must never cover (MLS photos, attribution, notices). */
export const PROTECTED_ATTRIBUTE = 'data-mls-protected'

/**
 * Sticky "Call / Request information" bar for small screens.
 *
 * It stays docked to the bottom of the screen, but steps aside whenever an
 * element marked `data-mls-protected` reaches the strip it occupies, so MLS
 * photographs, watermarks and attribution are never covered (MIAMI Data
 * License Schedule C §3). Hidden while stepping aside, it is also removed from
 * the tab order.
 */
export function MobileInquiryBar({ phoneHref }: { phoneHref: string }) {
  const barRef = useRef<HTMLDivElement>(null)
  const [covering, setCovering] = useState(false)

  useEffect(() => {
    let frame = 0
    const measure = () => {
      frame = 0
      const bar = barRef.current
      if (!bar) return
      const viewport = window.innerHeight
      const stripTop = viewport - bar.offsetHeight
      const overlaps = Array.from(document.querySelectorAll(`[${PROTECTED_ATTRIBUTE}]`)).some((element) => {
        const rect = element.getBoundingClientRect()
        return rect.bottom > stripTop && rect.top < viewport && rect.width > 0
      })
      setCovering(overlaps)
    }
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(measure)
    }
    measure()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [])

  return (
    <div
      ref={barRef}
      inert={covering}
      aria-hidden={covering || undefined}
      className={cn(
        'on-light sticky bottom-0 z-40 mt-14 flex gap-px border-t border-line bg-line pb-[env(safe-area-inset-bottom)] transition-[transform,opacity] duration-300 ease-out-expo lg:hidden',
        covering && 'pointer-events-none translate-y-full opacity-0',
      )}
    >
      <a
        href={phoneHref}
        className="inline-flex h-14 flex-1 items-center justify-center gap-2.5 bg-white text-label text-navy-deep"
      >
        <Phone aria-hidden className="size-4" strokeWidth={1.75} />
        Call
      </a>
      <Button href="#inquire" className="h-14 flex-[2]">
        Request Information
      </Button>
    </div>
  )
}
