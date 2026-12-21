import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { searchMeetings } from "@/lib/data/meetings";
import { getPreferredDistrictId } from "@/lib/account-profile";
import { getDistrictIdForMeetingBody, getSchoolDistrict } from "@/lib/school-districts";
import { SearchBar } from "@/components/search/search-bar";
import { SearchResultsClient } from "./search-results-client";
import { ViewingDistrict } from "@/components/school-district/viewing-district";
import { SearchControls } from "@/components/search/search-controls";
import { MeetingFilters } from "@/components/meetings/meeting-filters";
import { getApprovedTopicHierarchy } from "@/lib/data/topics";
import { parseSearchSort, parseSearchSources } from "@/lib/search-snippet";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Search",
  description: "Search school board meetings: summaries, agenda items, motions and attachments",
};

interface SearchPageProps {
  searchParams: Promise<{
    q?: string;
    page?: string;
    districtId?: string;
    body?: string;
    sort?: string;
    source?: string | string[];
    topic?: string | string[];
  }>;
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const params = await searchParams;
  const query = params.q || "";
  const page = Math.max(1, parseInt(params.page || "1", 10) || 1);
  const sort = parseSearchSort(params.sort);
  const sources = parseSearchSources(toArray(params.source)) ?? [];
  const selectedTopics = toArray(params.topic);
  const supabase = await createClient();
  const districtId = await getPreferredDistrictId(
    supabase,
    getDistrictIdForMeetingBody(params.body) ?? params.districtId,
  );
  const district = getSchoolDistrict(districtId);

  const [{ meetings, totalPages, count }, topicGroups] = await Promise.all([
    query.trim()
      ? searchMeetings(supabase, {
          query: query.trim(),
          page,
          pageSize: 9,
          districtId,
          body: params.body,
          sort,
          sources: sources.length > 0 ? sources : undefined,
          topicSlugs: selectedTopics,
        })
      : Promise.resolve({ meetings: [], totalPages: 0, count: 0 }),
    getApprovedTopicHierarchy(supabase),
  ]);

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-foreground mb-4">
          Search Meetings
        </h1>
        <p className="text-muted-foreground mb-4">
          Search {district.boardBodyLabel} summaries, agenda items, motions and attachments.
        </p>
        <div className="mb-4">
          <ViewingDistrict districtId={districtId} />
        </div>
        <SearchBar initialQuery={query} className="max-w-2xl" districtId={districtId} />
        <ul aria-label="Search tips" className="mt-3 flex max-w-2xl flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
          <li><code className={TIP}>&quot;bell schedule&quot;</code> exact phrase</li>
          <li><code className={TIP}>budget OR funding</code> either word</li>
          <li><code className={TIP}>-transportation</code> leave out a word</li>
        </ul>
      </div>

      {query && (
        <div className="mb-6 space-y-3 border-y border-border py-4">
          <Suspense>
            <SearchControls sources={sources} />
            <MeetingFilters
              basePath="/search"
              currentBody={params.body}
              districtId={districtId}
              topicGroups={topicGroups}
              selectedTopics={selectedTopics}
            />
          </Suspense>
        </div>
      )}

      {query && (
        <Suspense fallback={<SearchLoading />}>
          <SearchResultsClient
            initialResults={meetings}
            initialQuery={query}
            initialPage={page}
            initialTotalPages={totalPages}
            initialTotalCount={count}
            sort={sort}
          />
        </Suspense>
      )}

      {!query && (
        <div className="text-center py-12">
          <p className="text-muted-foreground">
            Enter a search term to find meetings about topics you care about.
          </p>
          <p className="text-sm text-muted-foreground mt-2">
            Try searching for &quot;budget&quot;, &quot;bell schedules&quot;, or
            &quot;mental health&quot;.
          </p>
        </div>
      )}
    </div>
  );
}

const TIP = "rounded border border-border bg-secondary/50 px-1.5 py-0.5 font-mono text-[11px] text-foreground";

function toArray(value: string | string[] | undefined): string[] {
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

function SearchLoading() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {[...Array(6)].map((_, i) => (
        <div
          key={i}
          className="h-64 bg-card rounded-lg border border-border animate-pulse"
        />
      ))}
    </div>
  );
}
