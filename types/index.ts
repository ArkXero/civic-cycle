import type { Database, KeyDecision, ActionItem, MotionOutcome, MotionType } from './database'
import type { SearchHit } from '@/lib/search-snippet'

// Re-export database types
export type { Database, KeyDecision, ActionItem, MotionOutcome, MotionType }

// Table row types (for reading data)
export type Meeting = Database['public']['Tables']['meetings']['Row']
export type Summary = Database['public']['Tables']['summaries']['Row']
export type AgendaItemRow = Database['public']['Tables']['agenda_items']['Row']
export type AgendaItemMotion = Database['public']['Tables']['agenda_item_motions']['Row']
export type MeetingDocument = Database['public']['Tables']['meeting_documents']['Row']
export type Topic = Database['public']['Tables']['topics']['Row']
export type AgendaItemTopic = Database['public']['Tables']['agenda_item_topics']['Row']
export type MeetingTopic = Database['public']['Tables']['meeting_topics']['Row']
export type TopicSuggestion = Database['public']['Tables']['topic_suggestions']['Row']
export type UserProfile = Database['public']['Tables']['user_profiles']['Row']
export type AlertPreference = Database['public']['Tables']['alert_preferences']['Row']
export type AlertHistory = Database['public']['Tables']['alert_history']['Row']
export type PublicAlertPreference = Pick<
  AlertPreference,
  'id' | 'keyword' | 'bodies' | 'is_active' | 'created_at'
>

// Insert types (for creating data)
export type MeetingInsert = Database['public']['Tables']['meetings']['Insert']
export type SummaryInsert = Database['public']['Tables']['summaries']['Insert']
export type UserProfileInsert = Database['public']['Tables']['user_profiles']['Insert']
export type AlertPreferenceInsert = Database['public']['Tables']['alert_preferences']['Insert']
export type AlertHistoryInsert = Database['public']['Tables']['alert_history']['Insert']

// Update types (for updating data)
export type MeetingUpdate = Database['public']['Tables']['meetings']['Update']
export type SummaryUpdate = Database['public']['Tables']['summaries']['Update']
export type UserProfileUpdate = Database['public']['Tables']['user_profiles']['Update']
export type AlertPreferenceUpdate = Database['public']['Tables']['alert_preferences']['Update']
export type AlertHistoryUpdate = Database['public']['Tables']['alert_history']['Update']

// Composite types (for joined queries)
export type MeetingWithSummary = Meeting & {
  summary: Summary | null
  approvedTopics: Topic[]
  motions?: AgendaItemMotion[]
}

// A search result: the meeting plus why it matched.
export type SearchResultMeeting = MeetingWithSummary & {
  score: number
  hitCount: number
  hits: SearchHit[]
}

// Meeting body type
export type MeetingBody = string

// Meeting status type
export type MeetingStatus = 'pending' | 'processing' | 'summarized' | 'failed'

// Email status type
export type EmailStatus = 'sent' | 'failed' | 'bounced'

// API response types
export interface PaginatedResponse<T> {
  data: T[]
  count: number
  page: number
  pageSize: number
  totalPages: number
}

export interface ApiError {
  error: string
  message: string
  statusCode: number
}
