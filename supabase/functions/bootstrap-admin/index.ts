import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const setupSecret = Deno.env.get("BOOTSTRAP_SETUP_SECRET") || "";
    if (!setupSecret) {
      return new Response(JSON.stringify({ error: "İlk kurulum kapalı." }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (req.headers.get("x-bootstrap-secret") !== setupSecret) {
      return new Response(JSON.stringify({ error: "Kurulum anahtarı geçersiz." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const adminClient = createClient(supabaseUrl, serviceKey);

    const { count } = await adminClient.from("profiles").select("id", { count: "exact", head: true });
    if ((count || 0) > 0) {
      return new Response(JSON.stringify({ error: "Sistem zaten kurulmuş" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const username = String(body.username || "").trim().toLowerCase();
    const password = String(body.password || "");
    const displayName = String(body.displayName || "Yönetici").trim() || "Yönetici";

    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      return new Response(
        JSON.stringify({ error: "Kullanıcı adı 3-32 karakter olmalı; harf, rakam, nokta, alt çizgi veya tire kullanın." }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    if (password.length < 8) {
      return new Response(JSON.stringify({ error: "Şifre en az 8 karakter olmalı." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const email = `${username}@kulucka.crm`;

    // Do not put role/branch in auth metadata; assign admin only via service-role profile upsert below.
    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        username,
        display_name: displayName,
      },
    });

    if (createError || !created.user) {
      return new Response(JSON.stringify({ error: createError?.message || "Admin oluşturulamadı" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { error: profileError } = await adminClient.from("profiles").upsert({
      id: created.user.id,
      username,
      display_name: displayName,
      role: "admin",
      branch_id: "00000000-0000-4000-8000-000000000001",
      is_active: true,
    });

    if (profileError) {
      return new Response(JSON.stringify({ error: profileError.message }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ ok: true, username }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Hata" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
