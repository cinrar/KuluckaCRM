import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type CallerProfile = {
  role: string;
  is_active: boolean;
  branch_id: string | null;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Yetkisiz" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const adminClient = createClient(supabaseUrl, serviceKey);
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) {
      return new Response(JSON.stringify({ error: "Oturum geçersiz" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: profile } = await adminClient
      .from("profiles")
      .select("role, is_active, branch_id")
      .eq("id", userData.user.id)
      .maybeSingle();

    const caller = profile as CallerProfile | null;
    const isAdmin = Boolean(caller?.is_active && caller.role === "admin");
    const isBranchManager = Boolean(
      caller?.is_active && caller.role === "branch_manager" && caller.branch_id,
    );

    if (!isAdmin && !isBranchManager) {
      return new Response(JSON.stringify({ error: "Yalnızca yönetici veya şube yöneticisi" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    if (body.mode === "update-password") {
      if (isBranchManager) {
        const { data: target } = await adminClient
          .from("profiles")
          .select("role, branch_id")
          .eq("id", body.userId)
          .maybeSingle();

        if (
          !target ||
          target.role !== "teacher" ||
          target.branch_id !== caller!.branch_id
        ) {
          return new Response(
            JSON.stringify({ error: "Yalnızca kendi şubenizdeki öğretmenlerin şifresini güncelleyebilirsiniz." }),
            {
              status: 403,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            },
          );
        }
      }

      const { error } = await adminClient.auth.admin.updateUserById(body.userId, {
        password: body.password,
      });
      if (error) {
        return new Response(JSON.stringify({ error: error.message }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (body.mode === "delete-user") {
      const targetId = String(body.userId || "");
      if (!targetId) {
        return new Response(JSON.stringify({ error: "Kullanıcı seçin." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (targetId === userData.user.id) {
        return new Response(JSON.stringify({ error: "Kendi hesabınızı silemezsiniz." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (isBranchManager) {
        const { data: target } = await adminClient
          .from("profiles")
          .select("role, branch_id")
          .eq("id", targetId)
          .maybeSingle();
        if (!target || target.role !== "teacher" || target.branch_id !== caller!.branch_id) {
          return new Response(
            JSON.stringify({ error: "Yalnızca kendi şubenizdeki öğretmen hesaplarını silebilirsiniz." }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
      }
      const { error } = await adminClient.auth.admin.deleteUser(targetId);
      if (error) {
        return new Response(JSON.stringify({ error: error.message }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      await adminClient.from("profiles").delete().eq("id", targetId);
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (body.mode === "update-user") {
      const targetId = String(body.userId || "");
      if (!targetId) {
        return new Response(JSON.stringify({ error: "Kullanıcı seçin." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (isBranchManager) {
        const { data: target } = await adminClient
          .from("profiles")
          .select("role, branch_id")
          .eq("id", targetId)
          .maybeSingle();
        if (!target || target.role !== "teacher" || target.branch_id !== caller!.branch_id) {
          return new Response(
            JSON.stringify({ error: "Yalnızca kendi şubenizdeki öğretmen hesaplarını güncelleyebilirsiniz." }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
      }
      const authPatch: { password?: string; email?: string; user_metadata?: Record<string, string> } = {};
      if (body.password) {
        authPatch.password = String(body.password);
      }
      if (body.username) {
        const username = String(body.username).trim().toLowerCase();
        authPatch.email = `${username}@kulucka.crm`;
        authPatch.user_metadata = {
          username,
          display_name: String(body.displayName || username),
        };
      } else if (body.displayName) {
        authPatch.user_metadata = { display_name: String(body.displayName) };
      }
      if (Object.keys(authPatch).length > 0) {
        const { error } = await adminClient.auth.admin.updateUserById(targetId, authPatch);
        if (error) {
          return new Response(JSON.stringify({ error: error.message }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const username = String(body.username || "").trim().toLowerCase();
    const displayName = String(body.displayName || "").trim();
    const password = String(body.password || "");
    let role = String(body.role || "teacher");
    let branchId = body.branchId || null;

    if (isBranchManager) {
      if (role !== "teacher") {
        return new Response(
          JSON.stringify({ error: "Şube yöneticisi yalnızca öğretmen hesabı oluşturabilir." }),
          {
            status: 403,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      }
      role = "teacher";
      branchId = caller!.branch_id;
      if (!branchId) {
        return new Response(JSON.stringify({ error: "Şube yöneticisine şube atanmamış." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    } else if (role !== "admin" && role !== "branch_manager" && role !== "teacher") {
      role = "teacher";
    }

    if ((role === "branch_manager" || (isBranchManager && role === "teacher")) && !branchId) {
      return new Response(JSON.stringify({ error: "Şube seçimi zorunludur." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (role === "admin") {
      branchId = branchId || null;
    }

    const email = `${username}@kulucka.crm`;

    // Role/branch must not come from auth metadata (client-controllable).
    // handle_new_user always inserts teacher/null; privileged values are set only via this service-role upsert.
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
      return new Response(JSON.stringify({ error: createError?.message || "Kullanıcı oluşturulamadı" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { error: profileError } = await adminClient.from("profiles").upsert({
      id: created.user.id,
      username,
      display_name: displayName,
      role,
      branch_id: branchId,
      is_active: true,
    });

    if (profileError) {
      return new Response(JSON.stringify({ error: profileError.message }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ ok: true, userId: created.user.id }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Hata" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
