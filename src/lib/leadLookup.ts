import type { Lead } from "../types/crm";

export type LeadLookupState = {
  draft: string;
  query: string;
  teacherId: string;
};

export const EMPTY_LEAD_LOOKUP: LeadLookupState = {
  draft: "",
  query: "",
  teacherId: "all",
};

export const LEAD_LOOKUP_KEYS = [
  "leads",
  "taskForm",
  "tasks",
  "commForm",
  "comms",
  "documentForm",
  "documents",
  "noteForm",
  "notes",
  "checklistForm",
  "checklist",
  "scholarshipForm",
  "paymentForm",
  "financeList",
  "financeReport",
  "activity",
  "calendarForm",
] as const;

export type LeadLookupKey = (typeof LEAD_LOOKUP_KEYS)[number];

export const createLeadLookupMap = (): Record<LeadLookupKey, LeadLookupState> =>
  Object.fromEntries(LEAD_LOOKUP_KEYS.map((key) => [key, { ...EMPTY_LEAD_LOOKUP }])) as Record<
    LeadLookupKey,
    LeadLookupState
  >;

const normalizeForMatch = (value: string) =>
  value.trim().toLocaleLowerCase("tr-TR").replace(/\s+/g, " ");

export const leadMatchesLookup = (
  lead: Lead | undefined,
  lookup: Pick<LeadLookupState, "query" | "teacherId">,
) => {
  const query = normalizeForMatch(lookup.query);
  const teacherId = lookup.teacherId || "all";

  if (!lead) {
    return teacherId === "all" && !query;
  }

  if (teacherId !== "all") {
    if (teacherId === "unassigned") {
      if (lead.assignedTeacherId) {
        return false;
      }
    } else if (lead.assignedTeacherId !== teacherId) {
      return false;
    }
  }

  if (!query) {
    return true;
  }

  const haystack = normalizeForMatch(
    [
      lead.fullName,
      lead.phone,
      lead.email,
      lead.parentName,
      lead.targetCountry,
      lead.notes,
      lead.assignedTeacherName || "",
    ].join(" "),
  );
  return haystack.includes(query);
};

export const filterLeadsByLookup = (
  leads: Lead[],
  lookup: Pick<LeadLookupState, "query" | "teacherId">,
) => leads.filter((lead) => leadMatchesLookup(lead, lookup));

export const recordMatchesLeadLookup = (
  leadId: number | null | undefined,
  leadsById: Map<number, Lead>,
  lookup: Pick<LeadLookupState, "query" | "teacherId">,
) => {
  const hasConstraint = Boolean(lookup.query.trim()) || (lookup.teacherId && lookup.teacherId !== "all");
  if (!hasConstraint) {
    return true;
  }
  if (!leadId) {
    return false;
  }
  return leadMatchesLookup(leadsById.get(leadId), lookup);
};
