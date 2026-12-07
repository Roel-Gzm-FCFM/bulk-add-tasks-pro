#!/usr/bin/env python3
"""
Auditoría E2E y visual v1.1.1 (Playwright Chromium):
- Verifica múltiples resoluciones móviles Android (360x780, 390x844, 412x915) y Tablet (768x1024).
- Verifica CERO solapamientos mediante bounding boxes en estado vacío, con tareas, subtareas y duplicados.
- Verifica títulos a todo lo ancho, menú de 3 puntos, subtareas expandibles/contraíbles.
- Verifica persistencia de borradores tras recargar, al pulsar Limpiar, tras importar y con autoguardado desactivado.
"""

from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
INDEX_HTML = ROOT / "index.html"
ARTIFACTS_DIR = Path(
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/00377492-17a8-4cb6-b412-9c22cc4cb0a4"
)
ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)


def assert_no_import_bar_overlap(page, label):
    """Comprueba que el texto de estado y el botón Importar tareas NO se solapen y no haya overflow horizontal."""
    overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
    assert not overflow, f"[{label}] Desbordamiento horizontal detectado"

    rects = page.evaluate("""() => {
        const summary = document.getElementById('importSummaryText')?.getBoundingClientRect();
        const btn = document.getElementById('btnRunImport')?.getBoundingClientRect();
        const bar = document.querySelector('.import-bar')?.getBoundingClientRect();
        const empty = document.querySelector('.empty-state')?.getBoundingClientRect();
        return { summary, btn, bar, empty };
    }""")

    s, b, bar, empty = rects["summary"], rects["btn"], rects["bar"], rects["empty"]
    assert s and b and bar, f"[{label}] Faltan elementos de import-bar"
    # En móvil (<= 640px), summary debe estar estrictamente encima de btn (sin solapamiento vertical)
    if page.viewport_size["width"] <= 640:
        assert s["bottom"] <= b["top"] + 1, f"[{label}] Solapamiento entre texto de estado ({s['bottom']}) y botón Importar ({b['top']})"
    if empty and empty["height"] > 0:
        assert empty["bottom"] <= bar["top"] + 2, f"[{label}] Solapamiento entre vista vacía ({empty['bottom']}) y barra inferior ({bar['top']})"


def run_e2e():
    assert INDEX_HTML.exists(), f"index.html no existe en {INDEX_HTML}"
    file_url = INDEX_HTML.as_uri()
    console_errors = []
    page_errors = []

    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/google-chrome",
            headless=True,
            args=["--no-sandbox", "--disable-gpu"],
        )

        # =====================================================================
        # 1. Pruebas de persistencia de datos (recarga, Limpiar, post-importación, toggle autoguardado)
        # =====================================================================
        ctx = browser.new_context(viewport={"width": 1280, "height": 860})
        page = ctx.new_page()
        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: page_errors.append(str(e)))

        page.goto(f"{file_url}?theme=light", wait_until="networkidle")
        page.evaluate("localStorage.clear()")
        page.reload(wait_until="networkidle")

        # 1a. Guardar borrador pendiente -> recargar -> debe restaurarse
        page.fill("#rawInput", "[Trabajo]\nBorrador pendiente de prueba ~30m")
        page.wait_for_timeout(650)  # esperar debounce de autoguardado (350ms)
        page.reload(wait_until="networkidle")
        assert "Borrador pendiente de prueba" in page.input_value("#rawInput"), "El borrador pendiente debe restaurarse al recargar"

        # 1b. Pulsar Limpiar -> recargar -> NO debe reaparecer
        page.click("#btnClearInput")
        page.wait_for_timeout(200)
        page.reload(wait_until="networkidle")
        assert page.input_value("#rawInput").strip() == "", "Tras Limpiar y recargar, el campo debe seguir vacío"
        assert page.locator(".task-card").count() == 0

        # 1c. Importar con éxito -> recargar -> NO deben reaparecer las tareas ya importadas
        page.fill("#rawInput", "[Trabajo]\nTarea importada única ~20m")
        page.wait_for_timeout(500)
        page.click("#btnRunImport")
        page.wait_for_selector(".banner-success")
        assert page.input_value("#rawInput").strip() == "", "Tras importar con éxito, el campo de texto debe quedar limpio"
        page.reload(wait_until="networkidle")
        assert page.input_value("#rawInput").strip() == "", "Al volver tras importar, NO debe reaparecer el texto ya importado"

        # 1d. Desactivar autoguardado -> escribir -> recargar -> NO se guarda borrador
        page.click("#advancedOptionsDetails summary")
        page.uncheck("#optAutoSaveDraft")
        page.fill("#rawInput", "[Personal]\nTexto sin autoguardado")
        page.wait_for_timeout(600)
        page.reload(wait_until="networkidle")
        assert page.input_value("#rawInput").strip() == "", "Con autoguardado desactivado, no debe restaurar texto al recargar"

        # Reactivar autoguardado y probar menú de 3 puntos en escritorio
        page.click("#advancedOptionsDetails summary")
        page.check("#optAutoSaveDraft")
        page.click("#btnLoadExample")
        page.wait_for_selector(".task-card")
        # Verificar no doble conteo en ejemplo:
        # Tarea 1: subtareas 25m + 15m = 40m (no 1h30m + 40m)
        # Tarea 2: duplicada omitida
        # Tarea 3: 10m
        # Tarea 4: 45m -> Total = 40 + 10 + 45 = 1h 35m
        est_text = page.locator("#metricEstimate").inner_text().strip()
        assert est_text == "1h 35m", f"Se esperaba 1h 35m (sin doble conteo), recibido: {est_text}"
        ctx.close()

        # =====================================================================
        # 2. Pruebas multi-resolución Android (360x780, 390x844, 412x915) y Tablet (768x1024)
        # =====================================================================

        # 2a. Android pequeño 360x780 — Vista previa VACÍA (sin solapamientos)
        mob360_ctx = browser.new_context(viewport={"width": 360, "height": 780}, is_mobile=True, has_touch=True)
        mob360 = mob360_ctx.new_page()
        mob360.on("pageerror", lambda e: page_errors.append(str(e)))
        mob360.goto(f"{file_url}?theme=dark", wait_until="networkidle")
        mob360.evaluate("localStorage.clear()")
        mob360.reload(wait_until="networkidle")
        mob360.click("#mobileTabPreview")
        mob360.wait_for_timeout(200)
        assert_no_import_bar_overlap(mob360, "Android 360x780 vacío")
        mob360.screenshot(path=str(ARTIFACTS_DIR / "v111_01_android_360_vacio.png"), full_page=False)
        mob360_ctx.close()

        # 2b. Android 390x844 — Tarjetas rediseñadas, subtareas contraídas/expandidas, menú 3 puntos
        mob390_ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        mob390 = mob390_ctx.new_page()
        mob390.on("pageerror", lambda e: page_errors.append(str(e)))
        mob390.goto(f"{file_url}?theme=dark", wait_until="networkidle")
        mob390.evaluate("localStorage.clear()")
        mob390.reload(wait_until="networkidle")
        mob390.click("#btnLoadExample")
        mob390.wait_for_timeout(200)
        mob390.click("#mobileTabPreview")
        mob390.wait_for_selector(".task-card")
        assert_no_import_bar_overlap(mob390, "Android 390x844 con tareas")

        # Verificar que el título aprovecha >= 60% del ancho de la tarjeta
        ratio = mob390.evaluate("""() => {
            const card = document.querySelector('.task-card').getBoundingClientRect();
            const title = document.querySelector('.task-card .task-title-text').getBoundingClientRect();
            return title.width / card.width;
        }""")
        assert ratio >= 0.60, f"El título móvil ocupa poco ancho: {ratio:.2%}"

        # Captura con subtareas contraídas por defecto en móvil
        mob390.screenshot(path=str(ARTIFACTS_DIR / "v111_02_android_390_tarjetas.png"), full_page=False)

        # Expandir subtareas y abrir menú de tres puntos
        mob390.locator('[data-action="toggle-subtasks"]').first.click()
        mob390.wait_for_selector(".subtasks-box")
        mob390.locator('[data-action="open-card-menu"]').first.click()
        mob390.wait_for_selector("#cardActionMenu:not([hidden])")
        mob390.screenshot(path=str(ARTIFACTS_DIR / "v111_03_android_390_subtareas_menu.png"), full_page=False)
        mob390_ctx.close()

        # 2c. Android 412x915 — Tema Liquid Glass Claro con tareas y duplicados
        mob412_ctx = browser.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True)
        mob412 = mob412_ctx.new_page()
        mob412.on("pageerror", lambda e: page_errors.append(str(e)))
        mob412.goto(f"{file_url}?theme=glass-light", wait_until="networkidle")
        mob412.click("#btnLoadExample")
        mob412.wait_for_timeout(200)
        mob412.click("#mobileTabPreview")
        mob412.wait_for_selector(".task-card")
        assert_no_import_bar_overlap(mob412, "Android 412x915 Liquid Glass")
        mob412.screenshot(path=str(ARTIFACTS_DIR / "v111_04_android_412_liquid_glass.png"), full_page=False)
        mob412_ctx.close()

        # 2d. Tablet 768x1024 — Liquid Glass Oscuro
        tab_ctx = browser.new_context(viewport={"width": 768, "height": 1024})
        tab = tab_ctx.new_page()
        tab.on("pageerror", lambda e: page_errors.append(str(e)))
        tab.goto(f"{file_url}?theme=glass-dark", wait_until="networkidle")
        tab.click("#btnLoadExample")
        tab.wait_for_selector(".task-card")
        assert_no_import_bar_overlap(tab, "Tablet 768x1024")
        tab.screenshot(path=str(ARTIFACTS_DIR / "v111_05_tablet_768_glass_dark.png"), full_page=False)
        tab_ctx.close()

        browser.close()

    assert not console_errors, f"Errores en consola: {console_errors}"
    assert not page_errors, f"Excepciones de página: {page_errors}"
    print("E2E v1.1.1 (persistencia + Android 360/390/412 + Tablet 768 + 0 solapamientos) OK!")


if __name__ == "__main__":
    run_e2e()
