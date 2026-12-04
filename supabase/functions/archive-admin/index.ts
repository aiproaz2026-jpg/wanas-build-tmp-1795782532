// WANAS archive layer — لوحة التحكم بالشردات (shards)
// إضافة جديدة فقط: مش بتلمس أي function أو جدول قديم.
// POST /archive-admin   header: x-archive-token: <ARCHIVE_CRON_TOKEN>
// body: { action: "stats" | "health" | "ensure" | "register" | "config", ... }
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "POST, GET, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), {
    status: s,
    headers: { ...cors, "content-type": "application/json" },
  });

const SB = Deno.env.get("SUPABASE_URL")!;
const SKEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const TOKEN = Deno.env.get("ARCHIVE_CRON_TOKEN") ?? "";

const qi2 = (s: string) => `"${s.replace(/"/g, '""')}"`;
const hdr = {
  apikey: SKEY,
  authorization: `Bearer ${SKEY}`,
  "content-type": "application/json",
};

async function rpc(fn: string, args: Record<string, unknown>) {
  const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: hdr,
    body: JSON.stringify(args),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`rpc ${fn} ${r.status}: ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : null;
}

async function restGet(path: string) {
  const r = await fetch(`${SB}/rest/v1/${path}`, { headers: hdr });
  const t = await r.text();
  if (!r.ok) throw new Error(`rest ${path} ${r.status}: ${t.slice(0, 300)}`);
  return JSON.parse(t);
}

async function restWrite(path: string, body: unknown, method = "POST") {
  const r = await fetch(`${SB}/rest/v1/${path}`, {
    method,
    headers: {
      ...hdr,
      prefer: path.includes("on_conflict")
        ? "return=representation,resolution=merge-duplicates"
        : "return=representation",
    },
    body: JSON.stringify(body),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`rest ${path} ${r.status}: ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : null;
}

type Shard = {
  id: string;
  label: string;
  provider: string;
  transport: string;
  dsn_env: string;
  capacity_bytes: number;
  used_bytes: number | null;
  status: string;
};

// اتصال شردة Neon عبر SQL over HTTP (من غير TCP ولا سائق)
function neonConn(conn: string) {
  const u = new URL(conn);
  const endpoint = `https://${u.host}/sql`;
  return async (query: string, params: unknown[] = []) => {
    const r = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "neon-connection-string": conn,
      },
      body: JSON.stringify({ query, params }),
    });
    const t = await r.text();
    if (!r.ok) throw new Error(`shard ${r.status}: ${t.slice(0, 300)}`);
    const j = t ? JSON.parse(t) : { rows: [] };
    return j as { rows: Record<string, unknown>[]; rowCount?: number };
  };
}

function connFor(s: Shard) {
  if (s.transport !== "neon-http") {
    throw new Error(`transport ${s.transport} غير مدعوم في هذه النسخة (${s.label})`);
  }
  const dsn = Deno.env.get(s.dsn_env);
  if (!dsn) throw new Error(`secret ${s.dsn_env} غير موجود`);
  return neonConn(dsn);
}

async function shardSize(s: Shard) {
  const q = connFor(s);
  const r = await q(
    "select pg_database_size(current_database())::bigint as bytes, current_setting('server_version') as ver",
  );
  const row = r.rows[0] ?? {};
  return { bytes: Number(row.bytes ?? 0), ver: String(row.ver ?? "") };
}

async function ensureTable(s: Shard, table: string) {
  const ddl = await rpc("archive_table_ddl", { p_table: table }) as string;
  if (!ddl) throw new Error(`no ddl for ${table}`);
  const q = connFor(s);
  for (const stmt of ddl.split("; ").map((x) => x.trim()).filter(Boolean)) {
    await q(stmt);
  }
  await restWrite(
    "archive_shard_tables?on_conflict=shard_id,table_name",
    { shard_id: s.id, table_name: table },
  );
  return true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const given = req.headers.get("x-archive-token") ??
    new URL(req.url).searchParams.get("t") ?? "";
  if (!TOKEN || given !== TOKEN) return json({ ok: false, error: "unauthorized" }, 401);

  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const action = String(body.action ?? new URL(req.url).searchParams.get("action") ?? "stats");

  try {
    if (action === "stats") {
      const stats = await rpc("archive_stats", {});
      return json({ ok: true, stats });
    }

    if (action === "list") {
      const shards = await restGet("archive_shards?select=*&order=priority");
      const tables = await restGet("archive_tables?select=*&order=table_name");
      return json({ ok: true, shards, tables });
    }

    if (action === "health") {
      const shards = await restGet("archive_shards?select=*&order=priority") as Shard[];
      const out: unknown[] = [];
      for (const s of shards) {
        if (s.status === "disabled") continue;
        try {
          const { bytes, ver } = await shardSize(s);
          const full = bytes >= Number(s.capacity_bytes);
          await restWrite(`archive_shards?id=eq.${s.id}`, {
            used_bytes: bytes,
            used_checked_at: new Date().toISOString(),
            status: full ? "full" : "active",
            last_error: null,
          }, "PATCH");
          out.push({
            label: s.label,
            ok: true,
            bytes,
            used: `${(bytes / 1048576).toFixed(1)} MB`,
            capacity: `${(Number(s.capacity_bytes) / 1048576).toFixed(0)} MB`,
            free: `${((Number(s.capacity_bytes) - bytes) / 1048576).toFixed(1)} MB`,
            pct: Math.round((bytes / Number(s.capacity_bytes)) * 1000) / 10,
            pg: ver,
          });
        } catch (e) {
          await restWrite(`archive_shards?id=eq.${s.id}`, {
            status: "error",
            last_error: String(e).slice(0, 300),
            used_checked_at: new Date().toISOString(),
          }, "PATCH");
          out.push({ label: s.label, ok: false, error: String(e).slice(0, 300) });
        }
      }
      return json({ ok: true, shards: out });
    }

    if (action === "ensure") {
      const shards = (await restGet("archive_shards?select=*&order=priority") as Shard[])
        .filter((s) => s.status !== "disabled");
      const tables = body.tables ??
        (await restGet("archive_tables?select=table_name&enabled=is.true"))
          .map((t: { table_name: string }) => t.table_name);
      const out: unknown[] = [];
      for (const s of shards) {
        for (const t of tables) {
          try {
            await ensureTable(s, t);
            out.push({ shard: s.label, table: t, ok: true });
          } catch (e) {
            out.push({ shard: s.label, table: t, ok: false, error: String(e).slice(0, 200) });
          }
        }
      }
      return json({ ok: true, results: out });
    }

    if (action === "register") {
      const row = {
        label: body.label,
        provider: body.provider ?? "neon",
        transport: body.transport ?? "neon-http",
        dsn_env: body.dsn_env,
        region: body.region ?? null,
        capacity_bytes: Number(body.capacity_bytes ?? 1073741824),
        priority: Number(body.priority ?? 100),
        notes: body.notes ?? null,
      };
      if (!row.label || !row.dsn_env) return json({ ok: false, error: "label و dsn_env مطلوبين" }, 400);
      const res = await restWrite("archive_shards?on_conflict=label", row);
      return json({ ok: true, shard: res });
    }

    if (action === "config") {
      if (!body.table) return json({ ok: false, error: "table مطلوب" }, 400);
      const patch: Record<string, unknown> = {};
      for (const k of ["keep_days", "batch_size", "enabled", "delete_enabled", "notes"]) {
        if (body[k] !== undefined) patch[k] = body[k];
      }
      if (!Object.keys(patch).length) return json({ ok: false, error: "مفيش تغيير" }, 400);
      const res = await restWrite(`archive_tables?table_name=eq.${encodeURIComponent(body.table)}`, patch, "PATCH");
      return json({ ok: true, table: res });
    }

    if (action === "purge") {
      // معطّل: قرار عبدالله، مفيش مسح لأي بيانات مستخدمين من أي مكان.
      return json({ ok: false, error: "purge disabled" }, 403);
    }
    if (false as boolean) {
      // صيانة: امسح صفوف من الشردة والفهرس (مثلاً نسخة غلط)
      const table = String(body.table ?? "");
      const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String) : [];
      if (!table || !ids.length) return json({ ok: false, error: "table و ids مطلوبين" }, 400);
      const cast = await rpc("archive_pk_cast", { p_table: table }) as string;
      const idExpr = cast
        ? `(jsonb_array_elements_text($1::jsonb))::${cast.slice(2)}`
        : `(jsonb_array_elements_text($1::jsonb))`;
      const pk = (await restGet(`archive_tables?table_name=eq.${table}&select=pk_col`))[0]?.pk_col ?? "id";
      const idx = await restGet(
        `archive_index?table_name=eq.${table}&row_id=in.(${ids.map((i) => encodeURIComponent(i)).join(",")})&select=row_id,shard_id`,
      ) as { row_id: string; shard_id: string }[];
      const shards = await restGet("archive_shards?select=*") as Shard[];
      const byShard = new Map<string, string[]>();
      for (const r of idx) {
        const a = byShard.get(r.shard_id) ?? [];
        a.push(r.row_id);
        byShard.set(r.shard_id, a);
      }
      const out: unknown[] = [];
      for (const [shardId, rowIds] of byShard) {
        const s = shards.find((x) => x.id === shardId)!;
        try {
          const q = connFor(s);
          const res = await q(
            `delete from public.${qi2(table)} where ${qi2(pk)} in (select ${idExpr})`,
            [JSON.stringify(rowIds)],
          );
          out.push({ shard: s.label, deleted: rowIds.length, res });
        } catch (e) {
          out.push({ shard: s.label, ok: false, error: String(e).slice(0, 200) });
        }
      }
      await fetch(`${SB}/rest/v1/archive_index?table_name=eq.${table}&row_id=in.(${ids.map((i) => encodeURIComponent(i)).join(",")})`, {
        method: "DELETE",
        headers: hdr,
      });
      return json({ ok: true, purged_index: idx.length, shards: out });
    }

    return json({ ok: false, error: `action غير معروف: ${action}` }, 400);
  } catch (e) {
    return json({ ok: false, error: String(e).slice(0, 500) }, 500);
  }
});
