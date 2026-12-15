"""Genera la versión de las migraciones para un esquema propio dentro de un proyecto Supabase compartido.
Uso: python3 scripts/build-schema-sql.py clinica > supabase/esquema-compartido/clinica.sql
Todo queda dentro del esquema indicado; nada toca las tablas del otro negocio."""
import sys, glob, re
schema = sys.argv[1] if len(sys.argv) > 1 else 'clinica'
assert re.fullmatch(r'[a-z_][a-z0-9_]*', schema)
sql = '\n'.join(open(f, encoding='utf-8').read() for f in sorted(glob.glob('supabase/migrations/*.sql')))
rep = [
    ("set search_path = public, extensions", f"set search_path = {schema}, public, extensions"),
    ("values ('wa-media', 'wa-media', false)", f"values ('{schema}-wa-media', '{schema}-wa-media', false)"),
    ("create policy wa_media_member_read on storage.objects for select to authenticated using (bucket_id = 'wa-media' and crm_is_member())",
     f"create policy {schema}_wa_media_member_read on storage.objects for select to authenticated using (bucket_id = '{schema}-wa-media' and {schema}.crm_is_member())"),
    ("cron.schedule('crm-generar-recordatorios', '0 11 * * *', 'select public.generate_reminders()')",
     f"cron.schedule('{schema}-generar-recordatorios', '0 11 * * *', 'select {schema}.generate_reminders()')"),
]
sql = re.sub(r'set search_path = public(?![,\w])', f'set search_path = {schema}, public', sql)
for a, b in rep:
    assert a in sql, a
    sql = sql.replace(a, b)
head = f"""-- Generado por scripts/build-schema-sql.py: CRM de la clínica dentro del esquema «{schema}».
create schema if not exists {schema};
grant usage on schema {schema} to anon, authenticated, service_role;
set search_path to {schema}, public, extensions;
"""
tail = f"""
-- Permisos del esquema (en «public» Supabase los da solo; aquí hay que darlos)
grant select, insert, update, delete on all tables in schema {schema} to authenticated, service_role;
grant usage, select on all sequences in schema {schema} to authenticated, service_role;
grant insert on {schema}.wa_gateway_devices to anon;
reset search_path;
"""
print(head + sql + tail)
