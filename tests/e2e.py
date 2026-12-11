"""End-to-end test of the CTET Prep PWA in a phone-sized Chromium.

Optional. Needs Python with Playwright:  pip install playwright && playwright install chromium
Run:  npm run build && npm run preview   (in one terminal)
      python tests/e2e.py http://localhost:4173/   (in another)
Set BROWSER_CHANNEL=chrome to use the installed Chrome instead of downloading Chromium.
"""
import json, os, re, sys, time
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4173/"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, "tests", "screenshots") + "/"
os.makedirs(SHOTS, exist_ok=True)
FIX = os.path.join(ROOT, "tests", "fixtures") + "/"
sample = json.load(open(FIX + "sample-pack.json", encoding="utf-8"))
ANS = {}
for q in sample["questions"]:
    ANS[q["question"]] = q["answer"]

results = []
errors = []


def check(name, cond, detail=""):
    results.append((name, bool(cond), detail))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail else ""))


def shot(page, name, full=False):
    page.wait_for_timeout(250)
    page.screenshot(path=SHOTS + name + ".png", full_page=full)


def current_answer(page):
    text = page.locator(".q-text").inner_text().strip()
    text = text.replace(" (v2)", "")
    return ANS.get(text) or ANS.get(text + " (v2)")


def click_option(page, key):
    page.locator(".option").filter(has=page.locator(".opt-key", has_text=re.compile(f"^{key}$"))).click()


def tab(page, name):
    page.locator(".tab", has_text=name).click()


def wrong_key(page, right):
    keys = [k.strip() for k in page.locator(".opt-key").all_inner_texts()]
    return next(k for k in keys if k != right)


def no_overflow(page):
    return page.evaluate(
        """() => {
        const de = document.documentElement;
        const bad = [];
        if (de.scrollWidth > de.clientWidth + 1) bad.push('page ' + de.scrollWidth + '>' + de.clientWidth);
        document.querySelectorAll('.option, .q-text, .explain, .section-card, .card, .btn').forEach(el => {
          if (el.scrollWidth > el.clientWidth + 1) bad.push(el.className + ' ' + el.scrollWidth + '>' + el.clientWidth);
        });
        return bad;
      }"""
    )


with sync_playwright() as p:
    browser = p.chromium.launch(channel=os.environ.get("BROWSER_CHANNEL"))
    ctx = browser.new_context(
        viewport={"width": 360, "height": 760},
        device_scale_factor=2,
        is_mobile=True,
        has_touch=True,
        accept_downloads=True,
        user_agent="Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
    )
    # The app is offered only the sample paper, whatever else is published.
    offered = {"pack": sample}
    entry = lambda: {"packId": sample["packId"], "version": offered["pack"]["version"], "url": "sample-pack.json"}
    ctx.route("**/packs/catalog.json*", lambda r: r.fulfill(json={"packs": [entry()]}))
    ctx.route("**/packs/sample-pack.json*", lambda r: r.fulfill(json=offered["pack"]))
    page = ctx.new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))

    # 1. First launch: the paper is there without doing anything
    page.goto(BASE)
    paper = page.locator("button.pack", has_text="Sample pack")
    expect(paper).to_be_visible()
    check("papers appear by themselves on first launch", "0 of 30 done" in paper.inner_text())
    check("three tabs", page.locator(".tab").count() == 3)
    shot(page, "01-home")
    page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)")
    page.reload()
    page.wait_for_function("!!navigator.serviceWorker.controller", timeout=10000)
    check("service worker controls the page", True)

    # 2. Practise: a wrong answer, then a right one
    paper.click()
    shot(page, "02-paper", full=True)
    page.get_by_role("button", name=re.compile("^Practise 30 questions")).click()
    right = current_answer(page)
    wk = wrong_key(page, right)
    click_option(page, wk)
    check("wrong answer shows the right one", f"You chose {wk}; the answer is {right}" in page.locator(".verdict").inner_text() and page.locator(".option.correct").count() == 1)
    page.locator(".option").first.click(force=True)
    check("options lock after answering", page.locator(".option.wrong").count() == 1)
    shot(page, "03-wrong")
    page.get_by_role("button", name="Next").click()
    click_option(page, current_answer(page))
    expect(page.locator(".explain.good")).to_be_visible()
    page.get_by_role("button", name="Close and save").click()
    expect(page.locator(".topbar p")).to_contain_text("2 of 30 done")
    tab(page, "Papers")
    check("mistakes badge shows 1", page.locator(".badge.mistakes").inner_text() == "1")

    # 3. Continue after a reload
    page.reload()
    shot(page, "04-home-continue")
    page.get_by_role("button", name=re.compile("^Continue")).click()
    expect(page.locator(".session-title b")).to_contain_text("2 / 30")
    check("practice resumes where it stopped", page.locator(".explain.good").count() == 1)
    page.get_by_role("button", name="Close and save").click()
    tab(page, "Papers")
    page.get_by_role("button", name="Discard this session").click()
    expect(page.get_by_role("button", name=re.compile("^Continue"))).to_have_count(0)

    # 4. Practising again offers only what is left; one section works too
    paper.click()
    page.get_by_role("button", name=re.compile("28 questions left")).click()
    check("practise skips questions already done", "/ 28" in page.locator(".session-title b").inner_text())
    page.get_by_role("button", name="Close and save").click()
    page.locator(".list-row", has_text="English").click()
    check("one section can be practised", "/ 5" in page.locator(".session-title b").inner_text())
    expect(page.locator(".passage")).to_be_visible()
    page.get_by_role("button", name="Close and save").click()

    # 5. Mistakes, by section and by paper; two right answers clear one
    tab(page, "Mistakes")
    check("mistakes grouped by section", "Child Development" in page.locator(".group-toggle b").inner_text())
    page.get_by_role("radio", name="By paper").click()
    check("mistakes grouped by paper", "Sample pack" in page.locator(".group-toggle b").inner_text())
    page.locator(".group-toggle").click()
    page.locator(".review-head").click()
    check("a mistake shows the chosen and the right option", page.locator(".review-options .wrong").count() == 1 and page.locator(".review-options .correct").count() == 1)
    shot(page, "05-mistakes")

    # 6. A newer version of the paper arrives by itself and progress stays
    offered["pack"] = json.load(open(FIX + "sample-pack-v2.json", encoding="utf-8"))
    tab(page, "Papers")
    page.reload()
    expect(paper).to_contain_text("2 of 29 done")
    check("paper updates by itself and keeps progress", page.locator(".badge.mistakes").inner_text() == "1")

    tab(page, "Mistakes")
    for _ in range(2):
        page.get_by_role("button", name=re.compile("^Practise all")).click()
        click_option(page, current_answer(page))
        page.get_by_role("button", name="Finish").click()
        expect(page.locator(".summary")).to_be_visible()
        page.get_by_role("button", name="Close", exact=True).click()
    expect(page.get_by_text("No mistakes to fix")).to_be_visible()
    check("two right answers in a row clear a mistake", page.locator(".badge.mistakes").count() == 0)

    # 7. Timed test: nothing revealed until submitted
    tab(page, "Papers")
    paper.click()
    page.get_by_role("button", name=re.compile("^Timed test")).click()
    click_option(page, "A")
    click_option(page, "B")
    check("timed test lets the choice change and reveals nothing", page.locator(".option.picked").count() == 1 and page.locator(".explain").count() == 0 and page.locator(".clock").count() == 1)
    page.locator(".session-title").click()
    page.locator("dialog").get_by_role("button", name="Submit test").click()
    page.locator("dialog").get_by_role("button", name="Submit test").click()
    expect(page.locator(".summary")).to_contain_text("/29")
    check("timed test scores out of all its questions", "28 not answered" in page.locator(".summary").inner_text())
    page.get_by_role("button", name="Back to papers").click()

    # 8. Files: bad, partly bad, repeated, shared from another app
    tab(page, "Settings")
    page.set_input_files("[data-testid=file-input]", FIX + "not-json.json")
    expect(page.locator(".report").first).to_contain_text("not a valid JSON")
    page.set_input_files("[data-testid=file-input]", FIX + "broken-pack.json")
    rep = page.locator(".report").first
    expect(rep).to_contain_text("Paper added")
    rep.locator("summary").click()
    txt = rep.inner_text()
    check("bad questions are skipped with reasons", "3 questions skipped" in txt and "answer 'E' is not one of the options" in txt and "duplicate id" in txt and "explanation is missing" in txt)
    page.set_input_files("[data-testid=file-input]", FIX + "broken-pack.json")
    expect(page.locator(".report").first).to_contain_text("Already here")
    share_json = open(FIX + "shared-mini.json", encoding="utf-8").read()
    page.evaluate(
        """async (txt) => {
        const fd = new FormData();
        fd.append('pack', new File([txt], 'shared-mini.json', {type: 'application/octet-stream'}));
        await fetch('./share-target', {method: 'POST', body: fd, redirect: 'manual'});
      }""",
        share_json,
    )
    page.goto(BASE + "#/?import=inbox")
    expect(page.get_by_text('Added "Shared mini pack"')).to_be_visible()
    check("a file shared from another app is added", page.locator("button.pack").count() == 3)

    # 9. Remove a paper, reload, bring it back
    paper.click()
    page.get_by_role("button", name="Remove this paper").click()
    page.get_by_role("button", name="Remove", exact=True).click()
    expect(page.locator("button.pack")).to_have_count(2)
    page.reload()
    expect(page.locator("button.pack")).to_have_count(2)
    page.wait_for_timeout(1200)
    check("a removed paper stays removed", page.locator("button.pack").count() == 2)
    tab(page, "Settings")
    shot(page, "06-settings", full=True)
    page.get_by_role("button", name="Bring back removed papers").click()
    tab(page, "Papers")
    expect(paper).to_contain_text("of 29 done")
    check("a removed paper can be brought back with its progress", "0 of 29" not in paper.inner_text())

    # 10. XL text: nothing overflows on a 360px screen
    tab(page, "Settings")
    page.get_by_role("radio", name="XL").click()
    worst = no_overflow(page)
    tab(page, "Papers")
    worst += no_overflow(page)
    paper.click()
    worst += no_overflow(page)
    shot(page, "07-paper-xl", full=True)
    page.get_by_role("button", name=re.compile("^Timed test")).click()
    for _ in range(28):
        worst += no_overflow(page)
        page.get_by_role("button", name="Skip").click()
    page.get_by_role("button", name="Close and save").click()
    check("no text overflow at XL", worst == [], str(worst[:3]))
    tab(page, "Settings")
    page.get_by_role("radio", name="M", exact=True).click()
    page.get_by_role("radio", name="Dark").click()
    tab(page, "Papers")
    shot(page, "08-dark")

    # 11. Backup, then restore on a "second phone"
    before = paper.inner_text()
    tab(page, "Settings")
    page.get_by_role("button", name="Backup and new phone").click()
    with page.expect_download() as dl:
        page.get_by_role("button", name="Save to this device").click()
    path = dl.value.path()
    other = browser.new_context(viewport={"width": 360, "height": 760})
    other.route("**/packs/catalog.json*", lambda r: r.abort())
    p3 = other.new_page()
    p3.goto(BASE)
    expect(p3.get_by_text("No papers yet")).to_be_visible()
    check("no connection on first launch is explained", True)
    p3.locator(".tab", has_text="Settings").click()
    p3.get_by_role("button", name="Backup and new phone").click()
    p3.set_input_files("[data-testid=restore-input]", path)
    expect(p3.get_by_text("Progress restored")).to_be_visible()
    p3.locator(".tab", has_text="Papers").click()
    check("restore on another phone matches", p3.locator("button.pack", has_text="Sample pack").inner_text() == before, before.replace("\n", " "))
    other.close()

    # 12. Offline
    ctx.set_offline(True)
    page.goto(BASE)
    page.reload()
    expect(paper).to_be_visible(timeout=8000)
    paper.click()
    page.locator(".list-row", has_text="Science").first.click()
    expect(page.locator(".q-text")).to_be_visible()
    check("works offline", True)
    page.get_by_role("button", name="Close and save").click()
    ctx.set_offline(False)

    # 13. The published papers
    live = browser.new_context(viewport={"width": 360, "height": 760})
    p4 = live.new_page()
    p4.goto(BASE)
    expect(p4.locator("button.pack", has_text="Practice Test")).to_be_visible()
    check("the published practice test is ready on first launch", True)
    live.close()

    man = page.evaluate("fetch('./manifest.webmanifest').then(r => r.json())")
    check("manifest has share_target and icons", "share_target" in man and len(man["icons"]) == 3)

    # 19. App update: a changed service worker shows the Reload bar
    import shutil, subprocess, os
    upd = os.path.join(ROOT, "tests", ".update-test")
    shutil.rmtree(upd, ignore_errors=True)
    shutil.copytree(os.path.join(ROOT, "dist"), upd)
    srv = subprocess.Popen([sys.executable, "-m", "http.server", "4180", "-d", upd], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        p2 = ctx.new_page()
        p2.on("pageerror", lambda e: errors.append(str(e)))
        p2.goto("http://localhost:4180/")
        p2.wait_for_function("navigator.serviceWorker.ready.then(() => true)")
        p2.reload()
        p2.wait_for_function("!!navigator.serviceWorker.controller")
        sw = open(upd + "/sw.js", encoding="utf-8").read()
        open(upd + "/sw.js", "w", encoding="utf-8").write(sw.replace('"index.html"', '"index.html?v2"', 1) if '"index.html"' in sw else sw + "\n// v2")
        p2.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update())")
        expect(p2.get_by_text("A new version is ready.")).to_be_visible(timeout=15000)
        shot(p2, "20-update-bar")
        p2.get_by_role("button", name="Reload").click()
        p2.wait_for_load_state()
        expect(p2.get_by_text("A new version is ready.")).to_have_count(0, timeout=10000)
        check("new version shows Reload bar and reloads", True)
        p2.close()
    finally:
        srv.terminate()

    real_errors = [e for e in errors if "Failed to load resource" not in e]
    check("no console errors", not real_errors, " | ".join(real_errors[:5]))
    browser.close()

passed = sum(1 for r in results if r[1])
print(f"\n{passed}/{len(results)} checks passed")
sys.exit(0 if passed == len(results) else 1)
