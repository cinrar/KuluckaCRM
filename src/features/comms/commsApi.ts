import { logActivity } from "../../lib/cloudCrmApi";
import { supabase } from "../../lib/supabaseClient";
import type { Appointment, CommunicationLog, CreateCommunicationLogInput } from "../../types/crm";

const throwRpc = (error: { message: string } | null, fallback: string) => {
  if (error) {
    throw new Error(error.message || fallback);
  }
};

const leadName = (value: unknown) => {
  if (!value) {
    return "";
  }
  if (Array.isArray(value)) {
    return String((value[0] as { full_name?: string } | undefined)?.full_name || "");
  }
  return String((value as { full_name?: string }).full_name || "");
};

const leadPhone = (value: unknown) => {
  if (!value) {
    return "";
  }
  const rec = Array.isArray(value) ? value[0] : value;
  return String((rec as { phone?: string } | undefined)?.phone || "");
};

const displayName = (value: unknown) => {
  if (!value) {
    return "";
  }
  const rec = Array.isArray(value) ? value[0] : value;
  return String((rec as { display_name?: string } | undefined)?.display_name || "");
};

const mapAppointment = (row: Record<string, unknown>): Appointment => ({
  id: Number(row.id),
  branchId: String(row.branch_id || ""),
  leadId: Number(row.lead_id),
  leadName: leadName(row.leads),
  leadPhone: leadPhone(row.leads),
  ownerId: String(row.owner_id || ""),
  ownerName: displayName(row.owner),
  createdBy: row.created_by ? String(row.created_by) : null,
  kind: String(row.kind || ""),
  mode: String(row.mode || ""),
  startsAt: String(row.starts_at || ""),
  endsAt: String(row.ends_at || ""),
  status: String(row.status || ""),
  outcome: String(row.outcome || ""),
  notes: String(row.notes || ""),
  reminderMinutes: Number(row.reminder_minutes || 30),
  communicationId: row.communication_id ? Number(row.communication_id) : null,
  createdAt: String(row.created_at || ""),
  updatedAt: String(row.updated_at || ""),
});

export const commsApi = {
  async listAppointments(): Promise<Appointment[]> {
    const { data, error } = await supabase
      .from("appointments")
      .select("*, leads(full_name, phone), owner:profiles!owner_id(display_name)")
      .order("starts_at", { ascending: true });
    throwRpc(error, "Randevular yüklenemedi.");
    return (data || []).map((row) => mapAppointment(row as Record<string, unknown>));
  },

  async checkOwnerOverlap(ownerId: string, startsAt: string, endsAt: string, ignoreId?: number | null) {
    const { data, error } = await supabase.rpc("appointment_owner_overlap", {
      p_owner_id: ownerId,
      p_starts_at: startsAt,
      p_ends_at: endsAt,
      p_ignore_id: ignoreId ?? null,
    });
    throwRpc(error, "Çakışma kontrolü yapılamadı.");
    return Boolean(data);
  },

  async upsertAppointment(input: {
    id?: number | null;
    leadId: number;
    ownerId: string;
    kind: string;
    mode: string;
    startsAt: string;
    endsAt: string;
    status: string;
    outcome?: string;
    notes?: string;
    reminderMinutes?: number;
    communicationId?: number | null;
  }) {
    const { data, error } = await supabase.rpc("upsert_appointment", {
      p_id: input.id ?? null,
      p_lead_id: input.leadId,
      p_owner_id: input.ownerId,
      p_kind: input.kind,
      p_mode: input.mode,
      p_starts_at: input.startsAt,
      p_ends_at: input.endsAt,
      p_status: input.status,
      p_outcome: input.outcome || "",
      p_notes: input.notes || "",
      p_reminder_minutes: input.reminderMinutes ?? 30,
      p_communication_id: input.communicationId ?? null,
    });
    throwRpc(error, "Randevu kaydedilemedi.");
    const appointmentId = Number(data);
    const { data: lead } = await supabase.from("leads").select("full_name, branch_id").eq("id", input.leadId).maybeSingle();
    await logActivity({
      branchId: lead?.branch_id,
      entityType: "appointment",
      entityId: appointmentId,
      leadId: input.leadId,
      leadName: lead?.full_name || "",
      action: input.id ? "update" : "create",
      detail: `${input.kind} · ${input.status}`,
    });
    return appointmentId;
  },

  async sameDayDuplicate(leadId: number, channel: string, happenedAt: string, ignoreId?: number | null) {
    const day = happenedAt.slice(0, 10);
    const from = `${day}T00:00:00`;
    const to = `${day}T23:59:59`;
    const { data, error } = await supabase
      .from("communication_logs")
      .select("id")
      .eq("lead_id", leadId)
      .eq("channel", channel)
      .gte("happened_at", from)
      .lte("happened_at", to)
      .limit(5);
    throwRpc(error, "Tekrar kontrolü yapılamadı.");
    return (data || []).some((row) => Number(row.id) !== ignoreId);
  },

  async updateCommunication(id: number, patch: Partial<CreateCommunicationLogInput> & { summary?: string }) {
    const followDate = patch.nextFollowUpDate
      || (patch.nextFollowUpAt ? String(patch.nextFollowUpAt).slice(0, 10) : undefined);
    const { error } = await supabase
      .from("communication_logs")
      .update({
        ...(patch.channel != null ? { channel: patch.channel } : {}),
        ...(patch.direction != null ? { direction: patch.direction } : {}),
        ...(patch.summary != null ? { summary: patch.summary } : {}),
        ...(patch.notes != null ? { notes: patch.notes } : {}),
        ...(patch.happenedAt != null ? { happened_at: patch.happenedAt } : {}),
        ...(followDate != null ? { next_follow_up_date: followDate } : {}),
        ...(patch.outcome != null ? { outcome: patch.outcome } : {}),
        ...(patch.nextAction != null ? { next_action: patch.nextAction } : {}),
        ...(patch.nextFollowUpAt !== undefined ? { next_follow_up_at: patch.nextFollowUpAt } : {}),
        ...(patch.appointmentId !== undefined ? { appointment_id: patch.appointmentId } : {}),
      })
      .eq("id", id);
    throwRpc(error, "İletişim güncellenemedi.");
    await logActivity({
      entityType: "communication",
      entityId: id,
      leadId: patch.leadId,
      action: "update",
      detail: patch.summary || patch.outcome || "",
    });
  },

  async completeFollowUp(row: CommunicationLog) {
    const { error } = await supabase
      .from("communication_logs")
      .update({ next_follow_up_date: "", next_follow_up_at: null, next_action: "" })
      .eq("id", row.id);
    throwRpc(error, "Takip kapatılamadı.");
    await logActivity({
      entityType: "communication",
      entityId: row.id,
      leadId: row.leadId,
      leadName: row.leadName || "",
      action: "update",
      detail: "Takip kapatıldı",
    });
  },
};
