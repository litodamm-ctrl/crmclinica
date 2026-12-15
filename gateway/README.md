# Pasarela de WhatsApp (Railway)

Servicio Node que mantiene vinculado por QR el WhatsApp Business de la clínica, guarda chats y mensajes en Supabase y envía lo que el CRM deja en `wa_outbox` cuando llega su hora (`send_after`).

## Desplegar

1. En Railway: nuevo proyecto desde el repo `crmclinica`, **Root Directory** `/gateway`.
2. Agrega un **Volume** montado en `/data` (guarda la identidad de la pasarela entre reinicios).
3. Variables: `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY` del proyecto de la clínica (Project Settings → API).
4. Deploy → en el CRM, **WhatsApp → Autorizar** → escanea el QR desde WhatsApp Business (Dispositivos vinculados).

## Seguridad

No usa la clave maestra de Supabase. Se registra como pendiente con un token aleatorio y, una vez autorizada por un administrador, solo puede usar la función `wa_gw` y subir archivos a `wa-media`.

## Notas

- Si el servicio se reinicia, la sesión se recupera sola.
- «Desvincular número» en Ajustes cierra la sesión y genera un QR nuevo.
- Antes de cada envío simula escritura unos segundos; el espaciado entre mensajes y el límite diario los decide la base de datos.
