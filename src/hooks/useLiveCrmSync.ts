import { useEffect, useRef, useState } from "react";
import { getBootstrap } from "../lib/cloudCrmApi";
import { supabase } from "../lib/supabaseClient";
import type { BootstrapPayload } from "../types/crm";

const DEBOUNCE_MS = 450;

const LIVE_TABLES = [
  "lead_teachers",
  "calendar_entries",
  "tasks",
  "application_checklist_items",
  "scholarships",
  "payment_installments",
  "communication_logs",
  "appointments",
  "document_attachments",
  "student_notes",
  "student_note_attachments",
  "activity_logs",
  "profiles",
  "branches",
  "app_settings",
  "finance_services",
  "finance_payment_methods",
  "finance_expense_categories",
  "finance_accounts",
  "finance_sales",
  "finance_sale_items",
  "finance_installments",
  "finance_payments",
  "finance_payment_allocations",
  "finance_refunds",
  "finance_refund_allocations",
  "finance_expenses",
  "finance_transactions",
  "finance_audit_logs",
] as const;

type ApplyBootstrap = (data: BootstrapPayload) => void;

/**
 * Başka kullanıcıların aday / görev / iletişim / finans değişikliklerini
 * açık oturuma sessizce yansıtır. Yerel kayıt sırasında (busy) bekler.
 */
export const useLiveCrmSync = (enabled: boolean, applyBootstrap: ApplyBootstrap, busy: boolean) => {
  const [syncKey, setSyncKey] = useState(0);
  const applyRef = useRef(applyBootstrap);
  const busyRef = useRef(busy);
  const pendingRef = useRef(false);
  const inFlightRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  applyRef.current = applyBootstrap;
  busyRef.current = busy;

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const clearTimer = () => {
      if (timerRef.current != null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const runRefresh = async () => {
      if (busyRef.current) {
        pendingRef.current = true;
        return;
      }
      if (inFlightRef.current) {
        pendingRef.current = true;
        return;
      }

      pendingRef.current = false;
      inFlightRef.current = true;
      try {
        const data = await getBootstrap();
        applyRef.current(data);
        setSyncKey((value) => value + 1);
      } catch {
        pendingRef.current = true;
      } finally {
        inFlightRef.current = false;
        if (pendingRef.current && !busyRef.current) {
          pendingRef.current = false;
          timerRef.current = window.setTimeout(() => {
            timerRef.current = null;
            void runRefresh();
          }, DEBOUNCE_MS);
        }
      }
    };

    const schedule = () => {
      pendingRef.current = true;
      clearTimer();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        void runRefresh();
      }, DEBOUNCE_MS);
    };

    let channel = supabase.channel("crm-live");
    for (const table of LIVE_TABLES) {
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        () => schedule(),
      );
    }

    let firstSubscribe = true;
    channel.subscribe((status) => {
      if (status !== "SUBSCRIBED") {
        return;
      }
      if (firstSubscribe) {
        firstSubscribe = false;
        return;
      }
      schedule();
    });

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        schedule();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    return () => {
      pendingRef.current = false;
      inFlightRef.current = false;
      clearTimer();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      void supabase.removeChannel(channel);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || busy || !pendingRef.current) {
      return;
    }

    pendingRef.current = false;
    void (async () => {
      try {
        const data = await getBootstrap();
        applyRef.current(data);
        setSyncKey((value) => value + 1);
      } catch {
        pendingRef.current = true;
      }
    })();
  }, [busy, enabled]);

  return syncKey;
};
