'use client'

import { Plus } from 'lucide-react'
import { useRef, type MouseEvent } from 'react'

const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)' // --ease-out-expo
const OPEN_MS = 520
const CLOSE_MS = 380

/**
 * One FAQ entry: a native <details> (works without JavaScript, keyboard and
 * screen-reader accessible) with an animated height and fade.
 *
 * - `data-state` flips immediately, so the icon starts turning the moment the
 *   question is pressed; `open` is removed only after the collapse finishes.
 *   It is set only by script, so without JavaScript the icon follows `open`.
 * - Pressing again mid-animation reverses from the current height — no snap.
 * - With reduced motion the answer toggles instantly.
 */
export function FaqItem({ question, answer }: { question: string; answer: string }) {
  const detailsRef = useRef<HTMLDetailsElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const animation = useRef<Animation | null>(null)

  const toggle = (event: MouseEvent<HTMLElement>) => {
    const details = detailsRef.current
    const panel = panelRef.current
    if (!details || !panel || !panel.animate) return
    event.preventDefault()

    const opening = details.dataset.state !== 'open'
    details.dataset.state = opening ? 'open' : 'closed'

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      animation.current?.cancel()
      details.open = opening
      return
    }

    // Start from wherever the panel is now (it may be mid-animation).
    const from = details.open ? panel.getBoundingClientRect().height : 0
    const fromOpacity = details.open ? Number(getComputedStyle(panel).opacity) : 0
    animation.current?.cancel()
    details.open = true
    const to = opening ? panel.scrollHeight : 0

    const run = panel.animate(
      [
        { height: `${from}px`, opacity: fromOpacity },
        { height: `${to}px`, opacity: opening ? 1 : 0 },
      ],
      // Hold the last frame until `open` changes, so nothing flashes at the end.
      { duration: opening ? OPEN_MS : CLOSE_MS, easing: EASE, fill: 'forwards' },
    )
    animation.current = run
    run.onfinish = () => {
      animation.current = null
      if (!opening) details.open = false
      run.cancel()
    }
  }

  // Keeps the icon in step when the browser opens an answer itself (e.g. find in page).
  const sync = () => {
    const details = detailsRef.current
    if (details && !animation.current) details.dataset.state = details.open ? 'open' : 'closed'
  }

  return (
    <details ref={detailsRef} onToggle={sync} className="group border-b border-line">
      <summary
        onClick={toggle}
        className="flex cursor-pointer list-none items-start justify-between gap-6 py-6 text-left [&::-webkit-details-marker]:hidden"
      >
        <h3 className="text-[1.0625rem] leading-snug font-semibold text-navy-deep transition-colors duration-300 group-hover:text-brand-blue">
          {question}
        </h3>
        <span
          aria-hidden
          className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center border border-line text-navy-deep transition-[rotate,background-color,color,border-color] duration-500 ease-out-expo group-open:not-group-data-[state=closed]:rotate-45 group-open:not-group-data-[state=closed]:border-brand-red group-open:not-group-data-[state=closed]:bg-brand-red group-open:not-group-data-[state=closed]:text-white motion-reduce:transition-none"
        >
          <Plus className="size-4" strokeWidth={1.75} />
        </span>
      </summary>
      <div ref={panelRef} className="overflow-hidden">
        <p className="max-w-3xl pr-12 pb-7 text-slate">{answer}</p>
      </div>
    </details>
  )
}
