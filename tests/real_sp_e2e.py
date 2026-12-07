#!/usr/bin/env python3
"""
Validación real contra una instancia en vivo de Super Productivity
(https://test-app.super-productivity.com) usando el ZIP real v1.1.0:
1. Instala dist/bulk-add-tasks-pro-v1.1.0.zip en Settings -> Plugins.
2. Abre Bulk Add Tasks Pro en el iframe real de Super Productivity.
3. Importa una tarea completa (prioridad, fecha+hora, recordatorio remindAt,
   fecha límite, alarma límite, recurrencia y subtarea).
4. Verifica mediante PluginAPI.getTasks() dentro del host REAL que todos los campos
   (especialmente remindAt, dueWithTime, deadlineWithTime, deadlineRemindAt, priority,
   repeatCfgId y subTaskIds) quedaron registrados correctamente en Super Productivity.
5. Verifica "Deshacer importación" contra el host REAL.
"""

from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ZIP_PATH = ROOT / "dist" / "bulk-add-tasks-pro-v1.1.0.zip"
ARTIFACTS_DIR = Path(
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/00377492-17a8-4cb6-b412-9c22cc4cb0a4"
)


def run_real_sp_validation():
    assert ZIP_PATH.exists(), f"ZIP no encontrado: {ZIP_PATH}"

    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/google-chrome",
            headless=True,
            args=["--no-sandbox", "--disable-gpu"],
        )
        ctx = browser.new_context(viewport={"width": 1366, "height": 900})
        page = ctx.new_page()

        base_url = "https://app.super-productivity.com"
        print(f"Abriendo {base_url} ...")
        page.goto(f"{base_url}/#/config", wait_until="domcontentloaded", timeout=30000)
        page.wait_for_timeout(4000)

        # Cerrar onboarding-preset-selection si aparece en primera ejecución
        onboarding = page.locator("onboarding-preset-selection")
        if onboarding.count() > 0 and onboarding.first.is_visible():
            page.evaluate("document.querySelector('onboarding-preset-selection')?.remove()")
            page.wait_for_timeout(300)

        # Navegar a la sección de Plugins
        page.goto(f"{base_url}/#/config", wait_until="domcontentloaded", timeout=30000)
        page.wait_for_timeout(2000)
        page.evaluate("document.querySelector('onboarding-preset-selection')?.remove()")

        plugins_tab = page.locator('text=Plugins').first
        if plugins_tab.is_visible():
            plugins_tab.click()
            page.wait_for_timeout(1500)

        # Si existe sub-pestaña Community (20.3.x+), abrirla
        pm_tabs = page.locator('plugin-management [role="tab"]')
        if pm_tabs.count() >= 3:
            pm_tabs.nth(2).click()
            page.wait_for_timeout(800)

        # Subir ZIP al input[type="file"] dentro de plugin-management
        file_input = page.locator('plugin-management input[type="file"]').first
        file_input.wait_for(state="attached", timeout=15000)
        file_input.set_input_files(str(ZIP_PATH))
        page.wait_for_timeout(2000)

        # Confirmar diálogo de instalación del plugin si aparece
        dialog = page.locator("mat-dialog-container")
        if dialog.count() > 0 and dialog.first.is_visible():
            btns = dialog.locator("button")
            labels = [btns.nth(i).inner_text().strip() for i in range(btns.count())]
            print("Botones del diálogo:", labels)
            clicked = False
            for i, lbl in enumerate(labels):
                if any(k in lbl.lower() for k in ["install", "ok", "confirm", "enable", "yes", "instalar", "aceptar"]):
                    btns.nth(i).click()
                    clicked = True
                    break
            if not clicked and btns.count() > 0:
                btns.last.click()
            page.wait_for_timeout(2500)

        # Verificar que aparezca "Bulk Add Tasks Pro" en la lista de plugins y habilitar su toggle
        page.wait_for_timeout(1500)
        toggle = page.locator('plugin-management [role="switch"]').first
        if toggle.count() > 0:
            checked = toggle.get_attribute("aria-checked")
            print("Toggle encontrado, aria-checked:", checked)
            if checked != "true":
                toggle.click()
                page.wait_for_timeout(2000)

        # Abrir el plugin desde el menú lateral o ruta directa
        side_item = page.locator('magic-side-nav :text("Bulk Add Tasks Pro"), nav :text("Bulk Add Tasks Pro")').first
        if side_item.count() > 0 and side_item.is_visible():
            side_item.click()
            page.wait_for_timeout(2000)
        else:
            page.goto(f"{base_url}/#/plugins/bulk-add-tasks-pro/index", wait_until="domcontentloaded", timeout=30000)
            page.wait_for_timeout(3000)

        if page.locator("plugin-index .error-card").count() > 0:
            print("ERROR CARD EN PLUGIN-INDEX:", page.locator("plugin-index .error-card").inner_text())

        page.wait_for_selector("iframe.plugin-iframe:not(.hidden), iframe[data-plugin-iframe]:not(.hidden)", timeout=20000)
        page.wait_for_timeout(2000)

        iframe_loc = page.frame_locator("iframe.plugin-iframe, iframe[data-plugin-iframe]").first
        iframe_loc.locator("h1").wait_for(timeout=15000)
        conn_text = iframe_loc.locator("#connectionLabel").inner_text()
        print("Estado dentro de Super Productivity real:", conn_text)
        assert "Conectado a Super Productivity" in conn_text, f"No detectó host SP real: {conn_text}"

        # Ingresar tarea de prueba con recordatorio, fecha límite, prioridad, recurrencia y subtarea
        sample = (
            "[ValidacionReal]\n"
            "Prueba real SP recordatorio y alarma p1 #qa @2026-12-20 14:30 !2026-12-22 18:00 "
            "recordar:15m alarma-limite:1h ~45m repetir:semanal ((Verificado en host real))\n"
            "  Subtarea verificada ~15m"
        )
        iframe_loc.locator("#rawInput").fill(sample)
        iframe_loc.locator("#btnParseNow").click()
        iframe_loc.locator(".task-card").wait_for(timeout=10000)

        # Captura del plugin corriendo en vivo dentro de Super Productivity real
        page.screenshot(path=str(ARTIFACTS_DIR / "v11_07_real_super_productivity.png"), full_page=False)

        # Ejecutar importación real
        iframe_loc.locator("#btnRunImport").click()
        iframe_loc.locator(".banner-success").wait_for(timeout=20000)
        success_banner = iframe_loc.locator(".banner-success").inner_text()
        print("Resultado importación real:", success_banner.replace("\n", " | "))

        # Verificar en el estado REAL de Super Productivity vía PluginAPI.getTasks() dentro del iframe
        iframe_el = page.locator("iframe.plugin-iframe, iframe[data-plugin-iframe]").first.element_handle()
        frame = iframe_el.content_frame()
        real_task = frame.evaluate("""async () => {
            const tasks = await window.PluginAPI.getTasks();
            return tasks.find(t => t.title === 'Prueba real SP recordatorio y alarma') || null;
        }""")
        print("Tarea real leída desde Super Productivity:", real_task)
        assert real_task is not None, "La tarea no se encontró en el store real de Super Productivity"
        assert real_task.get("priority") == 3, f"Prioridad esperada 3, recibida: {real_task.get('priority')}"
        assert isinstance(real_task.get("dueWithTime"), (int, float)) and real_task["dueWithTime"] > 0, "dueWithTime no se guardó"
        assert isinstance(real_task.get("remindAt"), (int, float)) and real_task["remindAt"] == real_task["dueWithTime"] - 15 * 60 * 1000, (
            f"remindAt no coincide: {real_task.get('remindAt')} vs {real_task.get('dueWithTime')}"
        )
        assert isinstance(real_task.get("deadlineWithTime"), (int, float)) and real_task["deadlineWithTime"] > 0, "deadlineWithTime no se guardó"
        assert isinstance(real_task.get("deadlineRemindAt"), (int, float)) and real_task["deadlineRemindAt"] == real_task["deadlineWithTime"] - 60 * 60 * 1000, (
            f"deadlineRemindAt no coincide: {real_task.get('deadlineRemindAt')}"
        )
        assert real_task.get("repeatCfgId"), f"repeatCfgId no se creó: {real_task}"
        assert len(real_task.get("subTaskIds") or []) == 1, f"Subtarea no enlazada: {real_task.get('subTaskIds')}"

        # Probar Deshacer importación contra el host REAL
        iframe_loc.locator('[data-action="undo-import"]').click()
        iframe_loc.locator(".banner-warning").wait_for(timeout=15000)
        after_undo = frame.evaluate("""async () => {
            const tasks = await window.PluginAPI.getTasks();
            return tasks.find(t => t.title === 'Prueba real SP recordatorio y alarma') || null;
        }""")
        assert after_undo is None, "Deshacer importación no eliminó la tarea del host real"
        print("VALIDACIÓN REAL EN SUPER PRODUCTIVITY 100% EXITOSA (incl. remindAt, deadlineRemindAt, priority, repeatCfgId, subtareas y Undo)!")

        browser.close()


if __name__ == "__main__":
    run_real_sp_validation()
