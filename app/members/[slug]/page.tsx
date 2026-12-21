import { Fragment, cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { getPreferredDistrictId } from "@/lib/account-profile";
import {
  SCHOOL_DISTRICT_IDS,
  getSchoolDistrict,
  isSchoolDistrictId,
  type SchoolDistrictId,
} from "@/lib/school-districts";
import { getBoardMemberRecords, type MemberRecord, type MemberVote } from "@/lib/data/board-members";
import { agendaAnchor, motionLabels } from "@/components/meetings/motion-timeline";
import { OutcomeStamp, VoteSeats } from "@/components/record/vote-seats";
import { OUTCOME_LABEL, cleanAgendaTitle } from "@/components/record/format";
import { ViewingDistrict } from "@/components/school-district/viewing-district";
import { cn, formatDate, truncate } from "@/lib/utils";
import type { Metadata } from "next";

interface MemberPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ districtId?: string }>;
}

const loadRecords = cache((districtId: SchoolDistrictId) =>
  getBoardMemberRecords(createAdminClient(), districtId)
);

/**
 * Look in the reader's district first. Roll-call links from a meeting page don't carry
 * a district, so when none was asked for explicitly, fall back to the other districts.
 */
const findMember = cache(async (slug: string, explicitDistrictId?: string) => {
  const supabase = await createClient();
  const preferred = await getPreferredDistrictId(supabase, explicitDistrictId);
  const candidates = isSchoolDistrictId(explicitDistrictId)
    ? [preferred]
    : [preferred, ...SCHOOL_DISTRICT_IDS.filter((id) => id !== preferred)];

  for (const districtId of candidates) {
    const record = (await loadRecords(districtId)).get(slug);
    if (record) return { record, districtId };
  }
  return null;
});

export async function generateMetadata({ params, searchParams }: MemberPageProps): Promise<Metadata> {
  const [{ slug }, { districtId }] = await Promise.all([params, searchParams]);
  const found = await findMember(slug, districtId);
  if (!found) return { title: "Board member not found" };
  return {
    title: `${found.record.name} · Voting record`,
    description: `How ${found.record.name} has voted on the ${getSchoolDistrict(found.districtId).boardBodyLabel}, from official roll calls.`,
  };
}

const CAST_LABEL: Record<MemberVote["cast"], string> = { yes: "Yes", no: "No", abstain: "Abstain" };

function CastMark({ cast, className }: { cast: MemberVote["cast"]; className?: string }) {
  return (
    <span
      className={cn(
        "font-mono text-[12px] font-semibold uppercase tracking-[0.06em]",
        cast === "yes" && "text-primary",
        cast === "no" && "text-destructive",
        cast === "abstain" && "text-muted-foreground",
        className
      )}
    >
      {CAST_LABEL[cast]}
    </span>
  );
}

/** "Motion" for an unclassified motion tells the reader nothing, so it's left out. */
function motionTypeLabel(vote: MemberVote) {
  return vote.motionType === "other" ? null : motionLabels[vote.motionType];
}

function voteHref(vote: MemberVote) {
  return `/meetings/${vote.meetingId}#${agendaAnchor(vote.agendaItemOrder)}`;
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt className="docket">{label}</dt>
      <dd className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-foreground">{value}</dd>
    </div>
  );
}

function SectionHeading({ title, note }: { title: string; note: string }) {
  return (
    <div className="border-b-2 border-rule pb-3">
      <h2 className="text-xl font-extrabold text-foreground">{title}</h2>
      <p className="mt-0.5 text-[13px] text-muted-foreground">{note}</p>
    </div>
  );
}

function groupByMeeting(votes: MemberVote[]) {
  const groups: Array<{ meetingId: string; meetingDate: string; meetingTitle: string; votes: MemberVote[] }> = [];
  for (const vote of votes) {
    const last = groups[groups.length - 1];
    if (last && last.meetingId === vote.meetingId) last.votes.push(vote);
    else groups.push({ meetingId: vote.meetingId, meetingDate: vote.meetingDate, meetingTitle: vote.meetingTitle, votes: [vote] });
  }
  return groups;
}

/** Motion type and split marker; on phones, where the stamp is hidden, the outcome too. */
function VoteNotes({ vote }: { vote: MemberVote }) {
  const type = motionTypeLabel(vote);
  const lead = [
    type && <span key="type">{type}</span>,
    vote.dissent && (
      <span key="split" className="font-semibold text-foreground">
        Split from the board
      </span>
    ),
  ].filter(Boolean);

  return (
    <p className={cn("docket mt-0.5", lead.length === 0 && "sm:hidden")}>
      {lead.map((note, index) => (
        <Fragment key={index}>
          {index > 0 && " · "}
          {note}
        </Fragment>
      ))}
      <span className="sm:hidden">
        {lead.length > 0 && " · "}
        {OUTCOME_LABEL[vote.outcome]}
      </span>
    </p>
  );
}

function Dissents({ record }: { record: MemberRecord }) {
  const dissents = record.votes.filter((vote) => vote.dissent);
  return (
    <section className="space-y-0">
      <SectionHeading
        title="Split from the board"
        note="Votes where this member was on the losing side of the final result, newest first."
      />
      {dissents.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">
          No split votes on record. {record.name} voted with the outcome on every recorded roll call.
        </p>
      ) : (
        <ol>
          {dissents.map((vote) => (
            <li
              key={vote.motionId}
              className="grid grid-cols-[3.25rem_1fr] gap-x-3 border-b border-border py-5 sm:grid-cols-[4rem_1fr_auto] sm:gap-x-4"
            >
              <span className="item-num pt-0.5 text-[14px]">{vote.agendaItemOrder || "—"}</span>
              <div className="min-w-0">
                <p className="docket">
                  {formatDate(vote.meetingDate)}
                  {motionTypeLabel(vote) && ` · ${motionTypeLabel(vote)}`} · Voted{" "}
                  <CastMark cast={vote.cast} />
                </p>
                <Link
                  href={voteHref(vote)}
                  className="mt-1 block text-[16px] font-bold leading-snug text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                >
                  {cleanAgendaTitle(vote.agendaItemTitle, vote.agendaItemOrder)}
                </Link>
                <p className="mt-1.5 max-w-[68ch] text-[14px] leading-relaxed text-foreground/80">
                  {truncate(vote.motionText, 220)}
                </p>
                <VoteSeats yes={vote.voteYes} no={vote.voteNo} abstain={vote.voteAbstain} className="mt-3" />
              </div>
              <div className="col-start-2 mt-3 sm:col-start-3 sm:mt-0 sm:pt-5">
                <OutcomeStamp outcome={vote.outcome} yes={vote.voteYes} no={vote.voteNo} abstain={vote.voteAbstain} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function EveryVote({ record }: { record: MemberRecord }) {
  return (
    <section className="space-y-0">
      <SectionHeading title="Every vote" note="All recorded roll-call votes, grouped by meeting." />
      <ol>
        {groupByMeeting(record.votes).map((group) => (
          <li key={group.meetingId} className="border-b border-border py-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <Link
                href={`/meetings/${group.meetingId}`}
                className="text-[15px] font-bold text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
              >
                {group.meetingTitle}
              </Link>
              <span className="docket">{formatDate(group.meetingDate)}</span>
            </div>
            <ul className="mt-3 space-y-2">
              {group.votes.map((vote) => (
                <li key={vote.motionId} className="grid grid-cols-[3.25rem_4.5rem_1fr] items-baseline gap-x-3 text-[14px] sm:grid-cols-[4rem_4.5rem_1fr_auto]">
                  <span className="item-num text-[13px]">{vote.agendaItemOrder || "—"}</span>
                  <CastMark cast={vote.cast} />
                  <div className="min-w-0">
                    <Link
                      href={voteHref(vote)}
                      className="block truncate text-foreground/85 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                    >
                      {cleanAgendaTitle(vote.agendaItemTitle, vote.agendaItemOrder)}
                    </Link>
                    <VoteNotes vote={vote} />
                  </div>
                  {/* .stamp sets display outside Tailwind's layers, so hide the wrapper instead. */}
                  <span className="hidden sm:block">
                    <OutcomeStamp outcome={vote.outcome} yes={vote.voteYes} no={vote.voteNo} abstain={vote.voteAbstain} />
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default async function MemberPage({ params, searchParams }: MemberPageProps) {
  const [{ slug }, { districtId: explicitDistrictId }] = await Promise.all([params, searchParams]);
  const found = await findMember(slug, explicitDistrictId);
  if (!found) notFound();

  const { record, districtId } = found;
  const district = getSchoolDistrict(districtId);
  const total = record.votes.length;
  const splitRate = total > 0 ? `${Math.round((record.dissentCount / total) * 100)}%` : "—";

  return (
    <div className="mx-auto max-w-4xl px-5 py-10 md:px-6 md:py-14">
      <header className="mb-12 space-y-5">
        <p className="docket">
          <Link
            href={`/members?districtId=${districtId}`}
            className="hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
          >
            The board
          </Link>
          {" · "}
          {district.boardBodyLabel}
        </p>
        <div>
          <h1 className="text-[clamp(2rem,4.5vw,2.75rem)] font-extrabold leading-[1.05] tracking-[-0.025em] text-foreground">
            {record.name}
          </h1>
          {record.role && <p className="mt-1 text-[16px] text-muted-foreground">{record.role}</p>}
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-border py-5 sm:grid-cols-4">
          <Stat label="Votes cast" value={total} />
          <Stat label="Yes · No · Abst." value={`${record.yesCount}·${record.noCount}·${record.abstainCount}`} />
          <Stat label="Splits" value={`${record.dissentCount} (${splitRate})`} />
          <Stat label="Moved · Seconded" value={`${record.movedCount}·${record.secondedCount}`} />
        </dl>
        <p className="max-w-[64ch] text-[13px] text-muted-foreground">
          Counted from named roll calls in BoardDocs
          {record.lastMeetingDate && `, most recently ${formatDate(record.lastMeetingDate)}`}. Voice
          votes without a roll call aren&apos;t included.
        </p>
        <ViewingDistrict districtId={districtId} basePath="/members" />
      </header>

      <div className="space-y-14">
        <Dissents record={record} />
        <EveryVote record={record} />
      </div>
    </div>
  );
}
