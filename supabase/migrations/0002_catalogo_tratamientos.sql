-- Catálogo inicial con las reglas de seguimiento de cada tratamiento. Se edita luego desde el CRM (Tratamientos).
-- Variables: {nombre} {tratamiento} {zona} {fecha} {resena} {clinica}
insert into treatment_types (id, name, category, sort, steps) values
('botox', 'Bótox', 'facial', 10, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo te sientes después de tu bótox? Recuerda: nada de masajes en la zona ni ejercicio fuerte por 24 horas, y no acostarte en las próximas 4 horas. Cualquier duda, escríbenos."},
  {"day": 14, "kind": "control", "template": "Hola {nombre}, ya van 2 semanas de tu bótox y es cuando se ve el resultado final. ¿Cómo lo ves? Si quieres un ajuste, este es el momento de agendar el control."},
  {"day": 21, "kind": "resena", "template": "{nombre}, ¡qué bueno que estés contenta con tu resultado! Si te gustó la experiencia en {clinica}, nos ayuda muchísimo tu opinión en Google: {resena}"},
  {"day": 120, "kind": "retoque", "template": "Hola {nombre} 👋 ya van 4 meses desde tu bótox. Es el mejor momento para el retoque y mantener el resultado sin que se note el cambio. ¿Te reservo un espacio esta semana o la próxima?"},
  {"day": 150, "kind": "retoque", "template": "Hola {nombre}, te recordamos que ya pasó el tiempo ideal para el retoque de tu bótox. Tenemos espacios disponibles; dime qué día te queda bien y te agendo."}
]'),
('acido_hialuronico', 'Ácido hialurónico', 'facial', 20, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo vas con tu relleno? Es normal algo de inflamación los primeros días. Evita calor intenso, alcohol y ejercicio fuerte por 48 horas. Estamos atentos."},
  {"day": 15, "kind": "control", "template": "Hola {nombre}, ya pasaron 15 días de tu ácido hialurónico. ¿Cómo te sientes con el resultado? Si quieres, agendamos el control con ecografía."},
  {"day": 21, "kind": "resena", "template": "{nombre}, nos encantaría saber tu opinión sobre tu experiencia en {clinica}. Si puedes, déjanos tu reseña aquí: {resena}"},
  {"day": 270, "kind": "mantenimiento", "template": "Hola {nombre}, han pasado 9 meses desde tu relleno de {zona}. Te invitamos a una valoración con ecografía para ver cómo está el producto y decidir si conviene un mantenimiento."},
  {"day": 330, "kind": "mantenimiento", "template": "Hola {nombre}, es buen momento para el mantenimiento de tu relleno y conservar el resultado. ¿Agendamos tu valoración?"}
]'),
('labios', 'Aumento de labios', 'facial', 21, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo están tus labios? La inflamación baja en 2 a 3 días. Usa frío local, evita besos intensos, calor y ejercicio fuerte por 48 horas."},
  {"day": 15, "kind": "control", "template": "Hola {nombre}, ya se ve el resultado final de tus labios. ¿Cómo te sientes? Si quieres, agendamos tu control."},
  {"day": 21, "kind": "resena", "template": "{nombre}, si te gustaron tus labios, ¡cuéntaselo a otras personas! Tu reseña en Google nos ayuda mucho: {resena}"},
  {"day": 240, "kind": "mantenimiento", "template": "Hola {nombre}, ya van 8 meses desde tus labios. ¿Quieres revisar con ecografía cómo está el relleno y planear tu mantenimiento?"}
]'),
('ojeras', 'Ácido hialurónico para ojeras', 'facial', 22, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo vas con el tratamiento de ojeras? Frío suave en la zona y duerme con la cabeza un poco elevada esta noche."},
  {"day": 15, "kind": "control", "template": "Hola {nombre}, ¿cómo ves tus ojeras después de 15 días? Si quieres, agendamos el control."},
  {"day": 300, "kind": "mantenimiento", "template": "Hola {nombre}, han pasado 10 meses desde tu tratamiento de ojeras. Te invitamos a una valoración con ecografía para planear el mantenimiento."}
]'),
('rinomodelacion', 'Rinomodelación', 'facial', 23, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo te sientes después de tu rinomodelación? Evita gafas apoyadas en la nariz y presionar la zona por unos días."},
  {"day": 15, "kind": "control", "template": "Hola {nombre}, ya puedes ver el resultado final de tu rinomodelación. ¿Agendamos el control?"},
  {"day": 330, "kind": "mantenimiento", "template": "Hola {nombre}, se acerca el año de tu rinomodelación. ¿Te gustaría una valoración con ecografía para revisar el resultado?"}
]'),
('armonizacion', 'Armonización facial', 'facial', 24, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo vas después de tu armonización? Es normal algo de inflamación. Cualquier duda, escríbenos."},
  {"day": 15, "kind": "control", "template": "Hola {nombre}, han pasado 15 días de tu armonización facial. Agendemos el control para ver juntos el resultado."},
  {"day": 21, "kind": "resena", "template": "{nombre}, tu opinión es muy valiosa para nosotros. Si estás contenta con tu armonización, déjanos tu reseña: {resena}"},
  {"day": 300, "kind": "mantenimiento", "template": "Hola {nombre}, ya van 10 meses de tu armonización facial. Te invitamos a una valoración con ecografía para planear el mantenimiento."}
]'),
('jawline', 'Perfilamiento mandibular (jawline)', 'facial', 25, '[
  {"day": 15, "kind": "control", "template": "Hola {nombre}, ¿cómo ves tu perfil mandibular después de 15 días? Si quieres, agendamos el control."},
  {"day": 330, "kind": "mantenimiento", "template": "Hola {nombre}, se cumple casi un año de tu perfilamiento mandibular. ¿Agendamos una valoración para el mantenimiento?"}
]'),
('masc_fem', 'Masculinización / feminización facial', 'facial', 26, '[
  {"day": 15, "kind": "control", "template": "Hola {nombre}, han pasado 15 días de tu tratamiento. Agendemos el control para ver el resultado juntos."},
  {"day": 300, "kind": "mantenimiento", "template": "Hola {nombre}, es buen momento para revisar tu tratamiento y planear el mantenimiento. ¿Te agendo una valoración?"}
]'),
('bioestimulador', 'Bioestimuladores de colágeno', 'facial', 30, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, recuerda masajear la zona como te indicamos (regla 5-5-5: 5 minutos, 5 veces al día, por 5 días)."},
  {"day": 30, "kind": "sesion", "template": "Hola {nombre}, te toca tu siguiente sesión de bioestimulador. ¿Qué día te queda bien esta semana?"},
  {"day": 60, "kind": "sesion", "template": "Hola {nombre}, es momento de tu última sesión de bioestimulador para completar el protocolo. ¿Te agendo?"},
  {"day": 365, "kind": "mantenimiento", "template": "Hola {nombre}, se cumple un año de tu tratamiento con bioestimuladores. Una sesión de mantenimiento ayuda a conservar el colágeno. ¿Agendamos?"}
]'),
('pdrn', 'PDRN (esperma de salmón)', 'facial', 31, '[
  {"day": 21, "kind": "sesion", "template": "Hola {nombre}, te toca tu siguiente sesión de PDRN. ¿Qué día te queda bien?"},
  {"day": 180, "kind": "mantenimiento", "template": "Hola {nombre}, han pasado 6 meses desde tu PDRN. Es buen momento para una sesión de mantenimiento. ¿Te agendo?"}
]'),
('endolifting_facial', 'Endolifting facial', 'facial', 32, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo te sientes después de tu endolifting? Es normal algo de inflamación unos días. Usa protector solar y evita calor intenso."},
  {"day": 7, "kind": "control", "template": "Hola {nombre}, ya pasó una semana de tu endolifting. ¿Cómo vas? Si quieres, agendamos el control."},
  {"day": 21, "kind": "resena", "template": "{nombre}, si estás feliz con tu endolifting, nos ayuda mucho tu reseña en Google: {resena}"},
  {"day": 365, "kind": "mantenimiento", "template": "Hola {nombre}, se cumple un año de tu endolifting facial. ¿Agendamos una valoración para revisar y mantener el resultado?"}
]'),
('endolifting_corporal', 'Endolifting corporal', 'corporal', 40, '[
  {"day": 7, "kind": "control", "template": "Hola {nombre}, ya pasó una semana de tu endolifting corporal. ¿Cómo te sientes? Recuerda usar la faja como te indicamos."},
  {"day": 365, "kind": "mantenimiento", "template": "Hola {nombre}, se cumple un año de tu endolifting corporal. ¿Te gustaría una valoración?"}
]'),
('gluteos', 'Aumento de glúteos / Sculptra en glúteos', 'corporal', 41, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo vas después de tu tratamiento de glúteos? Sigue las indicaciones de masaje y evita sentarte mucho tiempo seguido hoy."},
  {"day": 30, "kind": "sesion", "template": "Hola {nombre}, te toca tu siguiente sesión de glúteos. ¿Qué día te agendo?"},
  {"day": 365, "kind": "mantenimiento", "template": "Hola {nombre}, se cumple un año de tu tratamiento de glúteos. ¿Agendamos una valoración de mantenimiento?"}
]'),
('masculino', 'Tratamientos íntimos masculinos', 'corporal', 42, '[
  {"day": 15, "kind": "control", "template": "Hola {nombre}, han pasado 15 días de tu tratamiento. ¿Cómo te sientes? Si quieres, agendamos el control de forma privada."},
  {"day": 300, "kind": "mantenimiento", "template": "Hola {nombre}, es buen momento para revisar tu tratamiento y planear el mantenimiento. ¿Te agendo una cita privada?"}
]'),
('pectorales', 'Aumento de pectorales', 'corporal', 43, '[
  {"day": 15, "kind": "control", "template": "Hola {nombre}, han pasado 15 días de tu tratamiento de pectorales. ¿Agendamos el control?"},
  {"day": 330, "kind": "mantenimiento", "template": "Hola {nombre}, se acerca el año de tu tratamiento de pectorales. ¿Te gustaría una valoración?"}
]'),
('capilar', 'Mesoterapia / exosomas capilares', 'capilar', 50, '[
  {"day": 30, "kind": "sesion", "template": "Hola {nombre}, te toca tu siguiente sesión capilar. La constancia es la clave del resultado. ¿Qué día te agendo?"},
  {"day": 60, "kind": "sesion", "template": "Hola {nombre}, vamos por la siguiente sesión de tu protocolo capilar. ¿Te reservo un espacio?"},
  {"day": 90, "kind": "sesion", "template": "Hola {nombre}, sigue tu sesión capilar. ¿Cómo ves el avance? Agendemos la próxima."},
  {"day": 180, "kind": "mantenimiento", "template": "Hola {nombre}, han pasado 6 meses desde tu tratamiento capilar. Una sesión de mantenimiento ayuda a conservar el resultado. ¿Agendamos?"}
]'),
('sueroterapia', 'Sueroterapia', 'bienestar', 60, '[
  {"day": 30, "kind": "sesion", "template": "Hola {nombre}, ya es momento de tu siguiente sueroterapia. ¿Te mantengo el mismo día y hora de la vez pasada?"}
]'),
('peptidos', 'Péptidos', 'bienestar', 61, '[
  {"day": 30, "kind": "control", "template": "Hola {nombre}, ya llevas un mes con tus péptidos. ¿Cómo te has sentido? Agendemos el control para ajustar el plan."}
]'),
('correccion_rellenos', 'Corrección de rellenos con ecografía', 'eco-estetica', 70, '[
  {"day": 7, "kind": "control", "template": "Hola {nombre}, ¿cómo vas después de la corrección? Agendemos el control con ecografía para confirmar que todo está bien."},
  {"day": 21, "kind": "resena", "template": "{nombre}, sabemos lo importante que era para ti corregir ese relleno. Si quieres contar tu experiencia, te dejamos el enlace: {resena}"}
]'),
('ecografia', 'Ecografía diagnóstica', 'ecografias', 80, '[
  {"day": 10, "kind": "venta_cruzada", "template": "Hola {nombre}, gracias por confiar en nosotros para tu ecografía. ¿Sabías que el Dr. Vives también hace tratamientos estéticos guiados por ecografía, más seguros y precisos? Si te interesa, te agendamos una valoración."}
]'),
('alastin', 'Productos Alastin', 'tienda', 90, '[
  {"day": 50, "kind": "reposicion", "template": "Hola {nombre}, tu producto Alastin debe estar por terminarse. ¿Quieres que te apartemos uno nuevo? Te lo podemos enviar."}
]'),
('valoracion', 'Valoración (sin tratamiento)', 'consulta', 95, '[
  {"day": 3, "kind": "seguimiento", "template": "Hola {nombre}, gracias por venir a tu valoración. ¿Te quedó alguna duda sobre el plan que te propuso el doctor? Si quieres, te reservo la fecha del tratamiento."},
  {"day": 15, "kind": "seguimiento", "template": "Hola {nombre}, queremos saber si ya decidiste sobre tu tratamiento. Seguimos con espacios esta semana."}
]')
on conflict (id) do nothing;
