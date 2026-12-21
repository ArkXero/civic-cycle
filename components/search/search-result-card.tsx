import Link from 'next/link'
import { ArrowRight, ExternalLink } from 'lucide-react'
import { docketDate, summaryExcerpt } from '@/components/record/format'
import {
  SEARCH_SOURCE_LABELS,
  searchHitHref,
  withContinuation,
  type SearchHit,
  type SnippetSegment,
} from '@/lib/search-snippet'
import type { SearchResultMeeting } from '@/types'

/** Snippet text with matches highlighted. Segments are plain text, never HTML. */
export function Snippet({ segments }: { segments: SnippetSegment[] }) {
  return (
    <>
      {segments.map((segment, index) =>
        segment.highlight ? (
          <mark key={index} className="rounded-sm bg-primary/15 px-0.5 font-medium text-foreground">
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        )
      )}
    </>
  )
}

function HitRow({ meetingId, hit }: { meetingId: string; hit: SearchHit }) {
  const href = searchHitHref(meetingId, hit)
  const external = href.startsWith('https://')

  return (
    <li className="min-w-0">
      <Link
        href={href}
        {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        className="group/hit block rounded-md px-3 py-2 transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex items-center gap-2 text-[12.5px]">
          <span className="rounded-sm border border-border px-1.5 py-px font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">
            {SEARCH_SOURCE_LABELS[hit.sourceType]}
          </span>
          <span className="truncate font-medium text-foreground group-hover/hit:text-primary">
            {hit.label}
          </span>
          {external && <ExternalLink aria-label="Opens BoardDocs" className="size-3 shrink-0 text-muted-foreground" />}
        </span>
        {hit.segments.length > 0 && (
          <span className="mt-1 line-clamp-2 block text-[13.5px] leading-relaxed text-muted-foreground">
            <Snippet segments={withContinuation(hit.segments)} />
          </span>
        )}
      </Link>
    </li>
  )
}

/** A search result: the meeting, plus the passages that matched and where they are. */
export function SearchResultCard({ meeting }: { meeting: SearchResultMeeting }) {
  const date = docketDate(meeting.meeting_date)
  const moreHits = meeting.hitCount - meeting.hits.length

  return (
    <article className="grid grid-cols-[4.5rem_1fr] gap-x-4 border-b border-border py-6 sm:grid-cols-[5.5rem_1fr] md:gap-x-8">
      <div className="font-mono tabular-nums leading-none">
        <span className="block text-[11px] tracking-[0.08em] text-muted-foreground">{date.month}</span>
        <span className="mt-1 block text-[28px] font-semibold text-foreground">{date.day}</span>
        <span className="mt-1 block text-[11px] text-muted-foreground">{date.year}</span>
      </div>

      <div className="min-w-0">
        <p className="docket">
          {meeting.body} · {meeting.hitCount} match{meeting.hitCount === 1 ? '' : 'es'}
        </p>
        <h3 className="mt-1.5 text-[19px] font-bold leading-snug">
          <Link
            href={`/meetings/${meeting.id}`}
            className="text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
          >
            {meeting.title}
          </Link>
        </h3>

        {meeting.hits.length > 0 ? (
          <ul className="-mx-3 mt-2 space-y-0.5">
            {meeting.hits.map((hit) => (
              <HitRow key={`${hit.sourceType}-${hit.sourceId}`} meetingId={meeting.id} hit={hit} />
            ))}
          </ul>
        ) : (
          meeting.summary && (
            <p className="mt-2 line-clamp-2 max-w-[62ch] text-[14.5px] leading-relaxed text-muted-foreground">
              {summaryExcerpt(meeting.summary.summary_text)}
            </p>
          )
        )}

        {moreHits > 0 && (
          <Link
            href={`/meetings/${meeting.id}`}
            className="group/more mt-2 inline-flex items-center gap-1 rounded-sm text-[13px] font-medium text-primary hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {moreHits} more match{moreHits === 1 ? '' : 'es'} in this meeting
            <ArrowRight aria-hidden className="size-3.5 transition-transform group-hover/more:translate-x-0.5" />
          </Link>
        )}
      </div>
    </article>
  )
}
