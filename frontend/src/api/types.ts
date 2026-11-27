export interface CrossReference {
  from_slide_no: number;
  to_slide_no: number;
  shared_terms: string[];
  score: number;
  note: string;
}

export interface SlideAnalysis {
  slide_no: number;
  title: string;
  density_score: number;
  syllabus_score: number;
  depth_tier: "skip" | "skim" | "core" | "deep_dive";
  recommended_minutes: number;
  allocated_minutes: number;
  deferred: boolean;
  reason_tags: string[];
}

export interface StudyPhase {
  id: string;
  phase_index: number;
  phase_title: string;
  slide_numbers: number[];
  allocated_minutes: number;
  primary_depth: string;
  concepts_to_study: string[];
  what_to_focus: string;
  what_to_skim: string;
  cross_refs: CrossReference[];
  self_check_questions: string[];
  completed: boolean;
  confidence_rating: number | null;
}

export interface StudyPlanSummary {
  id: string;
  title: string;
  source_format: string;
  study_mode: string;
  retrieval_strategy: string;
  available_minutes: number;
  total_allocated_minutes: number;
  total_slides: number;
  total_phases: number;
  completed_phases: number;
  completion_pct: number;
  remaining_minutes: number;
  created_at: string;
}

export interface StudyPlanResponse {
  id: string;
  title: string;
  source_format: string;
  study_mode: string;
  retrieval_strategy: string;
  available_minutes: number;
  total_allocated_minutes: number;
  created_at: string;
  syllabus_text: string;
  completed_phases: number;
  total_phases: number;
  completion_pct: number;
  remaining_minutes: number;
  low_confidence_phase_ids: string[];
  slide_analyses: SlideAnalysis[];
  phases: StudyPhase[];
}
