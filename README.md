# CRM Clínica Dr. Jorge Vives

CRM comercial de la clínica: cada tratamiento programa solo sus mensajes de cuidados, control, reseña y **retoque**; las asesoras los aprueban con un clic y salen por el **WhatsApp Business de la clínica (vinculado por QR)**, espaciados y en horario para cuidar el número.

## Qué hace

| Pantalla | Para qué |
|---|---|
| Mi día | Leads sin contactar, acciones vencidas, citas de hoy y presupuestos abiertos. |
| Retoques | Cola de mensajes que el sistema prepara cada mañana (6:00). Se editan, se aprueban o se descartan. |
| Embudo | Nuevo → Contactado → Valoración → Presupuesto → Tratamiento → Fidelizado (arrastrar para mover). |
| Pacientes | Base completa, ficha con tratamientos, citas, historial, autorización de mensajes. Importar/exportar CSV. |
| Agenda | Valoraciones (presenciales y virtuales), tratamientos y controles, con confirmación por WhatsApp. |
| WhatsApp | Bandeja de chats con la ficha del paciente al lado. Un número nuevo que escribe se crea solo como lead. |
| Tratamientos | Catálogo con las reglas de cada tratamiento (día + tipo + texto). |
| Campañas | Reactivación por segmentos (dormidos, tratamiento, etapa, origen); pasan por la cola de Retoques. |
| Métricas | Tasa de retoque de bótox, reactivados, mensajes, tratamientos y origen de pacientes. |
| Ajustes | Límite diario de mensajes, espera entre envíos, horario, enlace de reseñas y equipo. |

Reglas automáticas (`generate_reminders`, todos los días a las 6:00 de Colombia):
- Pasos de cada tratamiento del catálogo (ej. bótox: cuidados día 1, control día 14, reseña día 21, retoque día 120 y 150).
- No recuerda el retoque si el paciente ya se lo hizo.
- Reactivación de pacientes sin visita hace más de 180 días (una vez por semestre).
- Cumpleaños y seguimiento de leads a los 2 y 7 días.
- Cuidados, control y sesiones van a todos; lo comercial solo a quien autorizó (Ley 1581). Si alguien responde **BAJA** o **STOP**, deja de recibir mensajes.

Protección del número QR: máximo 60 mensajes automáticos al día, 45 a 120 segundos aleatorios entre envíos, solo de 8:00 a 19:00, y la pasarela simula escritura antes de cada mensaje. Todo se cambia en Ajustes.

## Puesta en marcha

1. **Supabase**: crea un proyecto nuevo solo para la clínica. En *SQL Editor* ejecuta, en orden, `supabase/migrations/0001_crm_clinica.sql` y `0002_catalogo_tratamientos.sql`. En *Database → Extensions* confirma que `pg_cron` está activo (la migración agenda la tarea diaria).
2. **Edge function** `wa-gateway-media` (para fotos y audios de WhatsApp): `supabase functions deploy wa-gateway-media --no-verify-jwt`.
3. **Web del CRM**: pon la URL y la clave publicable del proyecto en `public/config.js` y publica la carpeta `public/` en Netlify (el `netlify.toml` ya está listo).
4. **Primer acceso**: entra al CRM, pulsa «Crear cuenta». La primera persona queda como administradora. Las demás crean su cuenta y el administrador las agrega en Ajustes → Equipo.
5. **WhatsApp**: despliega `gateway/` en Railway (ver `gateway/README.md`), autorízala en el CRM (WhatsApp → Autorizar) y escanea el QR con el WhatsApp Business de la clínica.
6. **Base actual**: Pacientes → Importar CSV. Reconoce nombre, celular, correo, tratamiento, fecha, zona, valor, cumpleaños y autorización. Al terminar prepara los mensajes que ya tocan.
7. **Web de la clínica**: pega `web/formulario-lead.html` en drjorgevives.com para que cada formulario entre como lead.
8. En Ajustes pon el **enlace de reseñas de Google** (se usa en los mensajes del día 21).

## Seguridad y datos

- Acceso por cuenta individual; RLS: solo miembros activos leen o escriben.
- El CRM guarda solo datos comerciales. La historia clínica no va aquí.
- La pasarela de WhatsApp no tiene la clave maestra: solo puede usar la función `wa_gw`.
- WhatsApp por QR no es la API oficial de Meta: úsalo para atención y recordatorios personalizados, no para envíos masivos.

## Pruebas

- `npm test`: lectura del CSV.
- `npm run test:db` (con un Postgres local, `PGHOST`/`PGPORT`): migración y lógica de recordatorios, límite diario, bajas y campañas.
- `npm run test:ui` (con Playwright): recorre todas las pantallas con un Supabase falso.
