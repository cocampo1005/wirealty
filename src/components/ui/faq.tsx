import type { FaqItem as FaqEntry } from '@/content/services'
import { cn } from '@/lib/utils/cn'
import { FaqItem } from './faq-item'

interface FaqProps {
  items: FaqEntry[]
  className?: string
}

/**
 * FAQ list built on native <details>, so it works without JavaScript and is
 * keyboard- and screen-reader-accessible by default; each entry animates
 * open and closed when scripts run (see faq-item.tsx).
 */
export function Faq({ items, className }: FaqProps) {
  return (
    <div className={cn('border-t border-line', className)}>
      {items.map((item) => (
        <FaqItem key={item.question} question={item.question} answer={item.answer} />
      ))}
    </div>
  )
}
