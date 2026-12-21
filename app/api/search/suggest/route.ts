import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getPreferredDistrictId } from "@/lib/account-profile";
import { getSearchSuggestions } from "@/lib/data/search-suggestions";

const MAX_QUERY_LENGTH = 100;
const MAX_LIMIT = 10;

/** Autocomplete for the search box: common phrases from meetings that start with what was typed. */
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const query = searchParams.get("q") ?? "";

    if (query.length > MAX_QUERY_LENGTH) {
      return NextResponse.json(
        { error: "Bad request", message: `Query must be ${MAX_QUERY_LENGTH} characters or fewer` },
        { status: 400 },
      );
    }
    if (query.trim().length < 2) {
      return NextResponse.json({ suggestions: [] });
    }

    const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(searchParams.get("limit") || "", 10) || 6));
    const supabase = await createClient();
    const districtId = await getPreferredDistrictId(supabase, searchParams.get("districtId"));
    const suggestions = await getSearchSuggestions(districtId, query, limit);

    return NextResponse.json(
      { suggestions },
      { headers: { "Cache-Control": "private, max-age=60" } },
    );
  } catch (error) {
    console.error("Search suggestions failed:", error);
    return NextResponse.json(
      { error: "Internal server error", message: "Suggestions are unavailable right now" },
      { status: 500 },
    );
  }
}
