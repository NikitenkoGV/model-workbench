"""Run with Python, Playwright and its Chromium (or CHROMIUM_PATH)."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as temp, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    page = browser.new_page(viewport={"width": 1366, "height": 768})
    page.set_default_timeout(4000)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto((root / "index.html").as_uri())
    click = lambda name: page.locator("#" + name).click()
    label = page.get_by_label
    node = lambda name: page.locator(".node").filter(has_text=name)

    click("fresh")
    assert page.locator("#empty").is_visible()
    click("undo")
    assert page.locator(".node").count() == 4
    click("redo")
    assert page.locator(".node").count() == 0
    label("Название проекта").fill("Доставка")
    for kind, name in [("event", "Начало"), ("gateway", "Есть адрес?"), ("task", "Отправить")]:
        page.locator("#kind").select_option(kind)
        click("add")
        label("Название", exact=True).fill(name)

    for start, end in [("Начало", "Есть адрес?"), ("Есть адрес?", "Отправить")]:
        node(start).click()
        click("connect")
        node(end).click()
    node("Есть адрес?").click()
    label("Связь → Отправить").fill("Да")
    page.get_by_text("Убрать связь", exact=True).click()
    click("undo")
    click("check")
    assert "3 из 3" in page.locator("#register").inner_text()

    click("data")
    click("add")
    label("Название", exact=True).fill("Отправление")
    label("Атрибуты").fill("PK id\naddress")
    click("process")
    node("Отправить").click()
    label("Отправление", exact=True).check()
    page.get_by_role("button", name="+ Требование к шагу").click()
    label("Формулировка").fill("У отправления есть адрес")
    click("trace")
    assert "Отправить" in page.locator("tbody").inner_text()
    page.get_by_role("button", name="Отправление", exact=True).click()
    assert label("Атрибуты").input_value().startswith("PK")
    page.get_by_role("button", name="Удалить элемент").click()
    click("undo")
    click("rules")
    page.get_by_role("button", name="Удалить требование").click()
    click("undo")
    click("add")
    label("Формулировка").fill("Без шага")
    click("trace")
    label("Только требования без шага").check()
    assert page.locator("tbody").count() == 1
    assert "Без шага" in page.locator("tbody").inner_text()
    click("process")
    click("larger")
    click("smaller")
    click("actual")
    click("fit")
    click("actual")
    item = node("Отправить")
    item.scroll_into_view_if_needed()
    box = item.bounding_box()
    x, y = box["x"] + 20, box["y"] + 20
    old_x = item.evaluate("el => el.offsetLeft")
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 40, y + 20, steps=5)
    page.mouse.up()
    assert item.evaluate("el => el.offsetLeft") == old_x + 40
    page.keyboard.press("Control+z")
    assert item.evaluate("el => el.offsetLeft") == old_x
    page.keyboard.press("Control+Shift+z")
    assert item.evaluate("el => el.offsetLeft") == old_x + 40

    with page.expect_download() as downloaded:
        click("download")
    export = Path(temp) / "project.json"
    downloaded.value.save_as(export)
    assert json.loads(export.read_text())["name"] == "Доставка"
    click("fresh")
    with page.expect_file_chooser() as picker:
        click("open")
    picker.value.set_files(export)
    node("Отправить").wait_for()
    page.reload()
    assert label("Название проекта").input_value() == "Доставка"
    assert item.evaluate("el => el.offsetLeft") == old_x + 40

    page.set_viewport_size({"width": 390, "height": 844})
    click("fit")
    click("rules")
    assert label("Формулировка").is_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    click("check")
    assert "3 из 3" in page.locator("#register").inner_text()
    assert not errors, errors
    print("Desktop and narrow viewport workflows passed in Chromium", browser.version)
