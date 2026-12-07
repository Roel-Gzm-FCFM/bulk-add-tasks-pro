/**
 * Plantillas reutilizables (materias, exámenes, proyectos, certificaciones)
 * y ejemplos interactivos para cada formato de importación.
 */

import { addDaysToIsoDate } from './utils.js';

export function getBuiltInTemplates(todayStr) {
  const d1 = addDaysToIsoDate(todayStr, 1) || todayStr;
  const d3 = addDaysToIsoDate(todayStr, 3) || todayStr;
  const d5 = addDaysToIsoDate(todayStr, 5) || todayStr;
  const d7 = addDaysToIsoDate(todayStr, 7) || todayStr;
  const d14 = addDaysToIsoDate(todayStr, 14) || todayStr;
  const d21 = addDaysToIsoDate(todayStr, 21) || todayStr;

  return [
    {
      id: 'tpl_materia',
      category: 'Estudio',
      name: 'Plan de Materia / Asignatura',
      description: 'Organiza temario, lecturas, prácticas y repaso semanal recurrente.',
      mode: 'text',
      content: [
        '[Materia - Cálculo II]',
        `Descargar sílabo y calendario de entregas p2 #estudio @${todayStr} ~20m ((Confirmar ponderación de parciales))`,
        `Estudio y resumen de unidad 1 p1 #estudio @${d1} 17:00 recordar:15m ~1h30m`,
        '  Leer capítulos 1 y 2 ~40m',
        '  Resolver guía de ejercicios impares ~50m',
        `Repaso semanal de apuntes y tarjetas p2 #repaso @${d3} 18:00 recordar:15m ~45m repetir:semanal`,
        `Entregar laboratorio práctico 1 p1 #entrega @${d5} 16:00 !${d7} 23:59 alarma-limite:1d ~2h`,
        '  Redactar informe técnico ~1h',
        '  Verificar gráficos y bibliografía ~30m',
      ].join('\n'),
    },
    {
      id: 'tpl_examen',
      category: 'Estudio',
      name: 'Preparación de Examen',
      description: 'Plan de estudio espaciado con diagnóstico, simulacros y alarmas de fecha límite.',
      mode: 'text',
      content: [
        '[Examen Final]',
        `Diagnóstico inicial de temas débiles p1 #examen @${todayStr} 16:00 recordar:15m ~45m ((Identificar 3 bloques prioritarios))`,
        `Bloque de estudio intensivo: teoría clave p1 #examen @${d1} 09:00 recordar:15m ~2h`,
        '  Sintetizar fórmulas y definiciones ~45m',
        '  Crear mapa conceptual de repaso ~30m',
        `Simulacro cronometrado #1 p1 #simulacro @${d3} 10:00 recordar:30m ~1h30m`,
        '  Corregir errores y anotar fallos frecuentes ~30m',
        `Repaso final ligero y descanso p2 #examen @${d5} 18:00 !${d7} 08:30 alarma-limite:1d ~45m ((Preparar documento de identidad y calculadora))`,
      ].join('\n'),
    },
    {
      id: 'tpl_proyecto',
      category: 'Trabajo',
      name: 'Lanzamiento de Proyecto',
      description: 'Estructura completa de planificación, desarrollo, QA y entrega.',
      mode: 'text',
      content: [
        '[Lanzamiento Producto]',
        `Definir alcance y criterios de aceptación p1 #planificacion @${d1} 09:30 recordar:15m !${d3} 18:00 alarma-limite:1h ~1h30m`,
        '  Alinear entregables con stakeholders ~45m',
        '  Documentar riesgos y dependencias ~30m',
        `Implementación de hitos principales p1 #desarrollo @${d3} 10:00 !${d14} 18:00 ~4h`,
        '  Construir módulo principal ~2h30m',
        '  Integrar pruebas automatizadas ~1h30m',
        `Revisión QA y notas de publicación p2 #qa @${d14} 15:00 recordar:30m !${d21} 17:00 alarma-limite:1d ~2h`,
        '  Ejecutar pruebas en escritorio y móvil ~1h',
        '  Publicar documentación y anuncio ~45m',
      ].join('\n'),
    },
    {
      id: 'tpl_certificacion',
      category: 'Carrera',
      name: 'Ruta de Certificación',
      description: 'Módulos semanales, laboratorios prácticos y reserva de examen oficial.',
      mode: 'text',
      content: [
        '[Certificación Cloud]',
        `Revisar guía oficial del examen y dominios p2 #certificacion @${todayStr} ~30m`,
        `Sesión diaria de estudio y laboratorios p1 #certificacion @${d1} 19:00 recordar:15m ~1h repetir:laboral`,
        `Completar Módulo 1: Arquitectura y Seguridad p1 #modulo @${d3} !${d7} 21:00 alarma-limite:1d ~3h`,
        '  Completar laboratorio práctico 1 ~1h30m',
        '  Hacer cuestionario de dominio (meta > 85%) ~45m',
        `Examen de práctica completo #1 p1 #simulacro @${d14} 10:00 recordar:30m ~2h`,
        `Reservar fecha oficial del examen p2 #tramite @${d14} !${d21} 18:00 ~15m ((Verificar cupón o voucher disponible))`,
      ].join('\n'),
    },
  ];
}

export function getFormatExample(mode, todayStr) {
  const d1 = addDaysToIsoDate(todayStr, 1) || todayStr;
  const d3 = addDaysToIsoDate(todayStr, 3) || todayStr;
  const d7 = addDaysToIsoDate(todayStr, 7) || todayStr;

  if (mode === 'ai') {
    return [
      '## Plan de Lanzamiento Q4',
      '',
      '1. **Auditar experiencia móvil en Android y tablets** (Prioridad: Alta) ~1h30m',
      `   - Fecha: ${d1} 10:00`,
      `   - Límite: ${d3} 18:00`,
      '   - [ ] Revisar contraste en modo oscuro y Liquid Glass ~30m',
      '   - [ ] Validar objetivos táctiles de 44px ~25m',
      '   > Nota: Verificar especialmente la barra inferior fija.',
      '',
      '2. **Preparar presentación para clientes** [Prioridad: Media] #reunion #equipo (45 min)',
      `   - Fecha: ${d3} 09:30`,
      '   - [ ] Exportar capturas actualizadas ~15m',
      '   - [ ] Confirmar agenda con el equipo ~15m',
      '',
      '### Mantenimiento recurrente',
      `- [ ] Revisar métricas y copias de seguridad (Prioridad: Baja) ~20m repetir:semanal @${d7} 11:00`,
    ].join('\n');
  }

  if (mode === 'csv') {
    return [
      'titulo,proyecto,etiquetas,prioridad,fecha,hora,recordatorio,fecha_limite,hora_limite,alarma_limite,estimacion,notas,recurrencia,subtarea_de',
      `"Preparar presentación trimestral","Trabajo","reunion|urgente","Alta","${d1}","09:30","15m","${d3}","18:00","1h","1h30m","Revisar métricas del trimestre","",""`,
      `"Exportar gráficas de ventas","Trabajo","","","","","","${d3}","","","25m","Formato PNG alta resolución","","Preparar presentación trimestral"`,
      `"Confirmar agenda con el equipo","Trabajo","","","","","","${d3}","","","15m","","","Preparar presentación trimestral"`,
      `"Pagar factura de internet","Personal","finanzas","Baja","${d7}","","","${d7}","20:00","1d","10m","Portal del proveedor","mensual",""`,
    ].join('\n');
  }

  if (mode === 'json') {
    return JSON.stringify(
      {
        tasks: [
          {
            title: 'Preparar presentación trimestral',
            project: 'Trabajo',
            tags: ['reunion', 'urgente'],
            priority: 'Alta',
            dueDate: d1,
            dueTime: '09:30',
            reminder: '15m',
            deadlineDate: d3,
            deadlineTime: '18:00',
            deadlineReminder: '1h',
            estimate: '1h 30m',
            notes: 'Incluir métricas de retención y objetivos del próximo trimestre.',
            subtasks: [
              { title: 'Exportar gráficas de ventas', estimate: '25m' },
              { title: 'Confirmar agenda con el equipo', estimate: '15m' },
            ],
          },
          {
            title: 'Sincronización diaria del equipo',
            project: 'Producto',
            tags: ['equipo'],
            priority: 'Media',
            dueDate: d1,
            dueTime: '10:00',
            reminder: '5m',
            estimate: '15m',
            repeat: 'laboral',
          },
        ],
      },
      null,
      2,
    );
  }

  // Modo Texto estructurado
  return [
    '[Trabajo]',
    `Preparar presentación trimestral p1 #reunion #urgente @${d1} 09:30 !${d3} 18:00 recordar:15m alarma-limite:1h ~1h30m ((Revisar métricas Q4 y KPIs))`,
    '  Exportar gráficas de ventas ~25m ((Incluir comparativa anual))',
    '  Confirmar agenda con el equipo ~15m',
    `Revisar correo semanal p2 #equipo @${todayStr} 11:00 recordar:5m ~20m repetir:semanal`,
    '',
    '[Personal]',
    `Pagar factura de internet p3 #finanzas @${d7} !${d7} 20:00 alarma-limite:1d ~10m repetir:mensual ((Usar app bancaria))`,
    `Entrenamiento de fuerza #salud @${d1} 18:00 recordar:30m ~45m repetir:"cada 1 semanas lun,mie,vie"`,
  ].join('\n');
}
