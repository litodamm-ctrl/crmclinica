import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Sube al bucket privado wa-media un archivo recibido por WhatsApp.
// Solo la pasarela aprobada (verificada con wa_gw_status) puede usarla, y solo puede escribir en wa-media.
// Desplegar con verify_jwt desactivado: la pasarela se identifica con su dispositivo y token.
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const MAX_BYTES = 30 * 1024 * 1024;
const PATH_RE = /^[0-9A-Za-z._-]+@[a-z.]+\/[A-Za-z0-9_-]{1,128}\.[a-z0-9]{1,8}$/;

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método no disponible." }, 405);
  const deviceId = req.headers.get("x-device-id") || "";
  const token = req.headers.get("x-device-token") || "";
  const path = req.headers.get("x-media-path") || "";
  const contentType = (req.headers.get("content-type") || "application/octet-stream").split(";")[0].trim().slice(0, 100);
  if (!/^[0-9a-f-]{36}$/i.test(deviceId) || !/^[0-9a-f]{64}$/.test(token) || !PATH_RE.test(path)) return json({ error: "Datos inválidos." }, 400);
  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > MAX_BYTES) return json({ error: "Archivo demasiado grande." }, 413);

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: status, error: statusError } = await sb.rpc("wa_gw_status", { p_device: deviceId, p_token: token });
  if (statusError) return json({ error: "No se pudo verificar la pasarela." }, 500);
  if (status !== "approved") return json({ error: "Pasarela no autorizada." }, 403);

  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_BYTES) return json({ error: "Archivo vacío o demasiado grande." }, 413);
  const { error } = await sb.storage.from("wa-media").upload(path, bytes, { contentType, upsert: true });
  if (error) return json({ error: "No se pudo guardar el archivo." }, 500);
  return json({ path });
});
