export type CommsPageId = "today" | "calendar" | "records";

export type CommsKpiKey =
  | "todayAppointments"
  | "todayCalls"
  | "upcomingAppointments"
  | "overdueFollowUps"
  | "waitingReply"
  | "todayDone"
  | "staleLeads";

export type CommsIntentKind = "comm" | "appointment" | "followup" | "note" | null;

export type CommsIntent = {
  kind: CommsIntentKind;
  leadId?: number | null;
  startsAt?: string;
  endsAt?: string;
};
