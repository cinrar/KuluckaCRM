/**
 * Lokal SQLite (legacy Electron) verisini Supabase'e aktarır.
 *
 * Kullanım:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... BRANCH_ID=... SQLITE_PATH=... npm run migrate:sqlite
 *
 * Not: Service role key yalnızca bu migrasyon için kullanılır; uygulamaya gömülmez.
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import Database from "better-sqlite3";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const branchId = process.env.BRANCH_ID || "00000000-0000-4000-8000-000000000001";
const sqlitePath =
  process.env.SQLITE_PATH ||
  path.join(process.env.APPDATA || "", "kulucka-crm-desktop", "data", "kulucka-crm.db");

if (!supabaseUrl || !serviceKey) {
  console.error("SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY zorunludur.");
  process.exit(1);
}

if (!fs.existsSync(sqlitePath)) {
  console.error(`SQLite dosyası bulunamadı: ${sqlitePath}`);
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceKey);
const db = new Database(sqlitePath, { readonly: true });

const leadIdMap = new Map();
const checklistIdMap = new Map();
const noteIdMap = new Map();

const insertMany = async (table, rows) => {
  if (rows.length === 0) return;
  const chunkSize = 100;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await supabase.from(table).insert(chunk);
    if (error) {
      throw new Error(`${table}: ${error.message}`);
    }
  }
};

const main = async () => {
  console.log("SQLite -> Supabase migrasyon başlıyor...");
  console.log("Kaynak:", sqlitePath);
  console.log("Hedef şube:", branchId);

  const leads = db.prepare("SELECT * FROM leads").all();
  for (const lead of leads) {
    const { data, error } = await supabase
      .from("leads")
      .insert({
        branch_id: branchId,
        full_name: lead.full_name,
        phone: lead.phone,
        email: lead.email || "",
        parent_name: lead.parent_name || "",
        student_level: lead.student_level || "",
        target_country: lead.target_country || "",
        program_type: lead.program_type,
        stage: lead.stage,
        source: lead.source || "Web Form",
        notes: lead.notes || "",
        is_deleted: lead.is_deleted === 1,
        deleted_at: lead.deleted_at || null,
        created_at: lead.created_at,
        updated_at: lead.updated_at,
      })
      .select("id")
      .single();
    if (error) throw new Error(`lead ${lead.id}: ${error.message}`);
    leadIdMap.set(lead.id, data.id);
  }
  console.log(`Leads: ${leads.length}`);

  const tasks = db
    .prepare("SELECT * FROM tasks")
    .all()
    .map((task) => ({
      branch_id: branchId,
      title: task.title,
      owner: task.owner || "Yönetici",
      due_date: task.due_date || "",
      is_done: task.is_done === 1,
      lead_id: task.lead_id ? leadIdMap.get(task.lead_id) || null : null,
      created_at: task.created_at,
    }));
  await insertMany("tasks", tasks);
  console.log(`Tasks: ${tasks.length}`);

  const checklist = db.prepare("SELECT * FROM application_checklist_items").all();
  for (const item of checklist) {
    const newLeadId = leadIdMap.get(item.lead_id);
    if (!newLeadId) continue;
    const { data, error } = await supabase
      .from("application_checklist_items")
      .insert({
        branch_id: branchId,
        lead_id: newLeadId,
        title: item.title,
        due_date: item.due_date || "",
        is_done: item.is_done === 1,
        created_at: item.created_at,
      })
      .select("id")
      .single();
    if (error) throw new Error(`checklist ${item.id}: ${error.message}`);
    checklistIdMap.set(item.id, data.id);
  }
  console.log(`Checklist: ${checklist.length}`);

  const scholarships = db
    .prepare("SELECT * FROM scholarships")
    .all()
    .filter((row) => leadIdMap.has(row.lead_id))
    .map((row) => ({
      branch_id: branchId,
      lead_id: leadIdMap.get(row.lead_id),
      scholarship_type: row.scholarship_type,
      scholarship_percent: row.scholarship_percent,
      scholarship_amount: row.scholarship_amount,
      status: row.status,
      notes: row.notes || "",
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));
  await insertMany("scholarships", scholarships);
  console.log(`Scholarships: ${scholarships.length}`);

  const payments = db
    .prepare("SELECT * FROM payment_installments")
    .all()
    .filter((row) => leadIdMap.has(row.lead_id))
    .map((row) => ({
      branch_id: branchId,
      lead_id: leadIdMap.get(row.lead_id),
      title: row.title,
      amount: row.amount,
      due_date: row.due_date || "",
      is_paid: row.is_paid === 1,
      paid_at: row.paid_at || "",
      created_at: row.created_at,
    }));
  await insertMany("payment_installments", payments);
  console.log(`Payments: ${payments.length}`);

  const communications = db
    .prepare("SELECT * FROM communication_logs")
    .all()
    .filter((row) => leadIdMap.has(row.lead_id))
    .map((row) => ({
      branch_id: branchId,
      lead_id: leadIdMap.get(row.lead_id),
      channel: row.channel,
      direction: row.direction,
      summary: row.summary,
      notes: row.notes || "",
      happened_at: row.happened_at,
      next_follow_up_date: row.next_follow_up_date || "",
      created_at: row.created_at,
    }));
  await insertMany("communication_logs", communications);
  console.log(`Communications: ${communications.length}`);

  const notes = db.prepare("SELECT * FROM student_notes").all();
  for (const note of notes) {
    const newLeadId = leadIdMap.get(note.lead_id);
    if (!newLeadId) continue;
    const { data, error } = await supabase
      .from("student_notes")
      .insert({
        branch_id: branchId,
        lead_id: newLeadId,
        author_name: note.author_name,
        title: note.title,
        content: note.content || "",
        created_at: note.created_at,
        updated_at: note.updated_at,
      })
      .select("id")
      .single();
    if (error) throw new Error(`note ${note.id}: ${error.message}`);
    noteIdMap.set(note.id, data.id);
  }
  console.log(`Student notes: ${notes.length}`);

  console.log("Migrasyon tamamlandı.");
  console.log("Uyarı: Evrak dosyaları Storage'a ayrıca yüklenmelidir (yerel path -> crm-files).");
};

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => {
    db.close();
  });
