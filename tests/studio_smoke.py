"""Offline flows in the packaged studio. Build with npm run build first."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as temp, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    context = browser.new_context(offline=True, viewport={"width": 1440, "height": 900})
    p = context.new_page()
    p.set_default_timeout(5000)
    errors = []
    p.on("pageerror", lambda exc: errors.append(str(exc)))
    p.goto((root / "dist/index.html").as_uri())

    def click(name):
        p.locator("#" + name).click()

    def export(button, path):
        with p.expect_download() as downloaded:
            click(button)
        out = Path(temp, path)
        downloaded.value.save_as(out)
        return out

    def import_file(path):
        with p.expect_file_chooser() as picker:
            click("open")
        picker.value.set_files(path)

    def choose(kind):
        p.select_option("#notation", kind)
        click("example")
        p.wait_for_function("k => current?.kind === k && !!diagram", arg=kind)

    p.locator('[data-element-id="Check"] .djs-visual').wait_for()
    original = p.locator("#documents").input_value()
    click("copy")
    p.wait_for_function("id => current.id !== id", arg=original)
    p.locator('[data-element-id="Check"] .djs-hit').first.click()
    p.locator("#label").fill("Проверить остаток")
    p.locator("#label").press("Tab")
    click("paint")
    xml = export("save", "process.bpmn")
    doc = ET.parse(xml)
    ns = {"b": "http://www.omg.org/spec/BPMN/20100524/MODEL"}
    assert len(doc.findall(".//b:lane", ns)) == 2
    assert doc.find(".//b:messageFlow", ns) is not None
    assert doc.find(".//b:userTask", ns).get("name") == "Проверить остаток"
    import_file(xml)
    p.wait_for_function("current.name==='process'")
    assert ET.parse(export("svg", "process.svg")).getroot().tag.endswith("svg")
    p.select_option("#documents", original)
    p.wait_for_function("id=>current.id===id", arg=original)
    assert 'Проверить наличие' in export("save", "old.bpmn").read_text()
    for kind in p.locator("#notation option").evaluate_all("items=>items.slice(1).map(x=>x.value)"):
        choose(kind)
        initial = p.locator("#documents").input_value()
        p.locator("#shapes button").first.click()
        p.locator("#label").fill("Тестовая фигура")
        p.locator("#label").press("Tab")
        if kind == "crow":
            p.locator("#fields summary").click()
            p.fill("#columnName", "user_id")
            p.fill("#columnType", "bigint")
            p.select_option("#columnKey", "FK")
            click("columnAdd")
        click("paint")
        click("less")
        click("more")
        click("fit")
        payload = export("save", kind+".json")
        data = json.loads(payload.read_text())
        assert data["kind"] == kind and data["data"]["edges"]
        assert any("Тестовая фигура" in n["label"] for n in data["data"]["nodes"])
        if kind == "crow":
            assert "FK user_id: bigint" in data["data"]["nodes"][-1]["label"]
        assert ET.parse(export("svg", kind+".svg")).getroot().tag.endswith("svg")
        import_file(payload)
        p.wait_for_function("id=>current.id!==id", arg=initial)
        assert json.loads(export("save", "again.json").read_text())["data"] == data["data"]
    p.reload()
    p.wait_for_function("kind=>current?.kind===kind && !!diagram", arg=kind)
    click("new")
    p.wait_for_function("diagram.snapshot().nodes.length===0")
    p.locator("#shapes button").first.click()
    click("delete")
    click("undo")
    assert len(json.loads(export("save","undo.json").read_text())["data"]["nodes"])==1
    click("redo")
    assert not json.loads(export("save","redo.json").read_text())["data"]["nodes"]
    assert not errors, errors
    print("BPMN and 15 diagram palettes passed offline XML, JSON and SVG workflows.")
