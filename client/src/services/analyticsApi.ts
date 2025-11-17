export interface DistributionBucket {
  range: string;
  count: number;
  percent: number;
}

export interface CriterionStat {
  criterion: string;
  averageAssessment: number;
  min: number;
  max: number;
  count: number;
  // Optional normalized weight percent if provided by backend
  weightPercent?: number | null;
}

export interface EvaluationAnalytics {
  evaluationId: number;
  materialMeta: {
    unit?: string | null;
    sectionCode?: string | null;
    published?: boolean;
    evaluationName?: string | null;
  };
  relatedCount: number;
  stats: {
    count: number;
    average: number | null;
    min: number | null;
    max: number | null;
    distribution: DistributionBucket[];
  };
  criteria: CriterionStat[];
}

export interface CourseProgressItem {
  key: string;
  unit?: string | null;
  sectionCode?: string | null;
  index: number;
  publishedAt?: string | null;
  averageScore: number;
  studentCount: number;
  evaluationName?: string | null;
}

export interface CourseProgress {
  courseId: string;
  groupBy: string;
  evaluations: CourseProgressItem[];
  overallAverage: number | null;
  trend: { index: number; score: number; label: string }[];
  assumptions?: { grouping: string; note?: string };
}

// Cohort (group) analytics by evaluationName (+ optional section)
export interface CohortAnalyticsSubmission {
  index: number;
  createdAt?: string | null;
  published: boolean;
  publishedAt?: string | null;
  finalScore: number | null;
  sectionCode?: string | null;
  rubricReusedFrom?: number | null;
  uploaderName?: string | null;
  // List of students (if group publication or targeted publishing) for this submission
  students?: {
    id: string;
    nombre: string | null;
    apellido: string | null;
    fullName: string | null;
  }[];
}

export interface CohortAnalytics {
  courseId: string;
  evaluationName: string;
  sectionCode?: string | null;
  stats: {
    count: number;
    average: number | null;
    min: number | null;
    max: number | null;
    distribution: DistributionBucket[];
  };
  criteria: CriterionStat[];
  submissions: CohortAnalyticsSubmission[];
  assumptions?: { grouping: string; note?: string };
}

const BASE = "http://localhost:4000";

export async function getEvaluationAnalytics(
  courseId: string,
  materialIndex: number,
  token: string
): Promise<EvaluationAnalytics> {
  const r = await fetch(
    `${BASE}/api/courses/${courseId}/materials/${materialIndex}/analytics`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    throw new Error(d.message || "Error al cargar analíticas de evaluación");
  }
  return r.json();
}

export async function getCourseProgress(
  courseId: string,
  token: string,
  groupBy: string = "name"
): Promise<CourseProgress> {
  const r = await fetch(
    `${BASE}/api/courses/${courseId}/analytics/progress?groupBy=${encodeURIComponent(
      groupBy
    )}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    throw new Error(d.message || "Error al cargar progreso del curso");
  }
  return r.json();
}

export async function getCohortAnalytics(
  courseId: string,
  params: { name: string; section?: string | null },
  token: string
): Promise<CohortAnalytics> {
  const qs = new URLSearchParams();
  qs.set("name", params.name);
  if (params.section) qs.set("section", params.section);
  const r = await fetch(
    `${BASE}/api/courses/${courseId}/analytics/by-evaluation?${qs.toString()}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    throw new Error(d.message || "Error al cargar analítica por evaluación");
  }
  return r.json();
}
