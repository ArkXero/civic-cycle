import Link from "next/link";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { getPreferredDistrictId } from "@/lib/account-profile";
import { getSchoolDistrict } from "@/lib/school-districts";
import { getBoardMemberRecords, sortMembersForRoster } from "@/lib/data/board-members";
import { ViewingDistrict } from "@/components/school-district/viewing-district";
import { formatDate } from "@/lib/utils";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Board members",
  description: "How each school board member has voted, from official BoardDocs roll calls",
};

interface MembersPageProps {
  searchParams: Promise<{ districtId?: string }>;
}

function percent(part: number, whole: number) {
  if (whole === 0) return "—";
  return `${Math.round((part / whole) * 100)}%`;
}

export default async function MembersPage({ searchParams }: MembersPageProps) {
  const params = await searchParams;
  const supabase = await createClient();
  const districtId = await getPreferredDistrictId(supabase, params.districtId);
  const district = getSchoolDistrict(districtId);
  const members = sortMembersForRoster(
    (await getBoardMemberRecords(createAdminClient(), districtId)).values()
  );
  const query = params.districtId ? `?districtId=${districtId}` : "";

  return (
    <div className="mx-auto max-w-[1200px] px-5 py-10 md:px-6 md:py-14">
      <header className="mb-10 space-y-5">
        <p className="docket">
          {district.boardBodyLabel}
          {members.length > 0 && ` · ${members.length} member${members.length !== 1 ? "s" : ""} on record`}
        </p>
        <h1 className="text-[clamp(2.25rem,5vw,3.25rem)] font-extrabold leading-[1.02] tracking-[-0.03em] text-foreground">
          The board
        </h1>
        <p className="max-w-[60ch] text-[16px] text-muted-foreground">
          How each member has voted, counted from the roll calls BoardDocs publishes after
          every meeting. A split means they voted against the final result.
        </p>
        <ViewingDistrict districtId={districtId} />
      </header>

      {members.length === 0 ? (
        <div className="border-t-2 border-rule pt-6">
          <p className="font-medium text-foreground">No roll-call votes on record yet</p>
          <p className="mt-1 max-w-[60ch] text-sm text-muted-foreground">
            Member records appear once meetings are imported from BoardDocs with named roll
            calls. Voice votes without a roll call aren&apos;t counted.
          </p>
        </div>
      ) : (
        <table className="w-full border-t-2 border-rule text-left">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="docket py-3 pr-4 font-normal">Member</th>
              <th scope="col" className="docket py-3 pr-4 text-right font-normal">Votes</th>
              <th scope="col" className="docket py-3 pr-4 text-right font-normal">Splits</th>
              <th scope="col" className="docket hidden py-3 pr-4 text-right font-normal sm:table-cell">Moved</th>
              <th scope="col" className="docket hidden py-3 text-right font-normal md:table-cell">Last meeting</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => {
              const total = member.votes.length;
              return (
                <tr key={member.slug} className="border-b border-border align-baseline">
                  <td className="py-4 pr-4">
                    <Link
                      href={`/members/${member.slug}${query}`}
                      className="text-[16px] font-bold text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                    >
                      {member.name}
                    </Link>
                    {member.role && <p className="docket mt-0.5">{member.role}</p>}
                  </td>
                  <td className="py-4 pr-4 text-right font-mono text-[14px] tabular-nums text-foreground/85">
                    {total}
                  </td>
                  <td className="py-4 pr-4 text-right font-mono text-[14px] tabular-nums">
                    <span className={member.dissentCount > 0 ? "text-foreground/85" : "text-muted-foreground"}>
                      {member.dissentCount}
                    </span>{" "}
                    <span className="ml-1 text-[12px] text-muted-foreground">
                      ({percent(member.dissentCount, total)})
                    </span>
                  </td>
                  <td className="hidden py-4 pr-4 text-right font-mono text-[14px] tabular-nums text-foreground/85 sm:table-cell">
                    {member.movedCount}
                  </td>
                  <td className="hidden py-4 text-right text-[14px] text-muted-foreground md:table-cell">
                    {member.lastMeetingDate ? formatDate(member.lastMeetingDate) : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
