# Bulk Add Tasks Pro v1.1.0 — Super Productivity (20.3.2+)

Plugin independiente de importación masiva avanzada de tareas y subtareas para **Super Productivity 20.3.2 y versiones posteriores**, con interfaz minimalista y elegante completamente en español, calendario interactivo, importación de texto generado por IA, edición masiva, reordenamiento, plantillas reutilizables, autoguardado, deshacer importación y soporte nativo para **Claro**, **Oscuro** y **Liquid Glass**.

> **100 % sin conexión y privado (`dataSharing: []`)**: sin llamadas de red, sin servidores externos y sin dependencias en tiempo de ejecución.

---

## Novedades de la versión 1.1.0

### Diseño visual y experiencia móvil
- Interfaz minimalista con divulgación progresiva (opciones avanzadas plegables y barra contextual de edición masiva).
- Transiciones suaves con respeto estricto de `prefers-reduced-motion`.
- Integración nativa con **Liquid Glass** (claro y oscuro), además de temas Claro y Oscuro estándar.
- Experiencia táctil optimizada para **Android y tablets** (objetivos táctiles ≥ 44 px, pestañas móviles *Capturar / Vista previa* y barra inferior fija con `safe-area`).

### Creación avanzada de tareas
- **Calendario interactivo mensual** en español (`L M X J V S D`) con accesos rápidos (*Hoy*, *Mañana*, *Próx. lunes*, *+7 días*) y selector visual de hora rápida o exacta.
- **Modo Texto IA**: pega directamente planes generados por **ChatGPT, Gemini o Claude** (`## Encabezados`, `**Negritas**`, listas numeradas, checklists `- [ ]`, `(Prioridad: Alta)`, `(45 min)`, `Fecha:`, `Límite:` y citas `> Nota:`).
- **Configuración masiva y edición simultánea**: selecciona varias tareas para asignarles en un paso proyecto, prioridad, fecha/hora, fecha límite, recordatorio, etiqueta adicional, duplicar o eliminar.
- **Arrastrar y reordenar tareas y subtareas**: arrastre nativo (`⋮⋮`) en escritorio y controles táctiles/accesibles `↑` / `↓` para tareas y subtareas.
- **Plantillas reutilizables**: 4 plantillas integradas (*Plan de Materia / Asignatura*, *Preparación de Examen*, *Lanzamiento de Proyecto*, *Ruta de Certificación*) más guardado de **plantillas propias**.
- **Ejemplos interactivos** para probar Texto estructurado, Texto IA, CSV y JSON en un clic.

### Seguridad, recuperación y rendimiento
- **Borradores guardados automáticamente** (localmente y sincronizados mediante `persistDataSynced` cuando el host lo permite).
- **Deshacer importación completa**: elimina todas las tareas creadas (y sus subtareas en cascada) mediante `PluginAPI.deleteTask`.
- **Prevención de duplicados tras sincronizar**: escucha el hook `dataChanged`, permite incluir tareas archivadas (`getArchivedTasks`) y realiza una lectura fresca justo antes de importar.
- **Recuperación ante importaciones interrumpidas**: guarda checkpoints por lote y permite reanudar omitiendo automáticamente las tareas ya creadas.
- **Alto rendimiento verificado**: renderizado paginado en vista previa e importación con `yield` periódico al event loop, probado con lotes de **100, 500 y 1,000 tareas**.

---

## Instalación directa en Super Productivity

1. Descarga el paquete instalable: **`bulk-add-tasks-pro-v1.1.0.zip`**.
2. Abre **Super Productivity (≥ 20.3.2)** → **Configuración → Plugins**.
3. Pulsa **Instalar desde ZIP / Choose Plugin File** y selecciona `bulk-add-tasks-pro-v1.1.0.zip`.
4. Activa **Bulk Add Tasks Pro** y ábrelo desde el menú de plugins.

---

## Compilación, pruebas y empaquetado

Requiere Node.js 20+ (sin `npm install` necesario):

```bash
# Compilar index.html autocontenido
npm run build

# Ejecutar pruebas unitarias, integración y benchmark de 100/500/1000 tareas
npm test

# Generar ZIP instalable y ZIP de código fuente en dist/
npm run package
```

Pruebas visuales y E2E con Playwright:
```bash
python3 tests/e2e_visual.py
python3 tests/real_sp_e2e.py
```

---

## Licencias y reconocimientos

- **Bulk Add Tasks Pro**: licencia **MIT** (ver [LICENSE](LICENSE)).
- **Super Productivity**: licencia MIT — Copyright (c) Johannes Millan (`johannesjo`) y colaboradores.
- **Bulk Add Tasks** (plugin comunitario original): licencia MIT — Copyright (c) 2026 `initialcrow`.
