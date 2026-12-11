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


def close(page):
    page.get_by_role("button", name="Close and save").click()
    tab(page, "Study")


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
    # The test offers only the sample pack, whatever else is published.
    listed = [{"packId": sample["packId"], "version": sample["version"], "title": sample["title"], "url": "sample-pack.json", "paper": "both", "questionCount": len(sample["questions"])}]
    ctx.route("**/packs/catalog.json*", lambda r: r.fulfill(json={"packs": listed}))
    ctx.route("**/packs/sample-pack.json*", lambda r: r.fulfill(json=sample))
    # 0. A new person gets the built-in practice test without doing anything.
    fresh = browser.new_context(viewport={"width": 360, "height": 760})
    p0 = fresh.new_page()
    p0.goto(BASE)
    expect(p0.locator(".section-card")).to_have_count(4)
    check("practice test is ready on first launch", "120 questions" in p0.locator(".topbar p").inner_text())
    check("nothing is offered for download", p0.locator(".new-packs").count() == 0)
    p0.locator(".tab", has_text="Packs").click()
    p0.locator("button.pack", has_text="Practice Test").click()
    p0.get_by_role("button", name="Remove pack").click()
    p0.get_by_role("button", name="Remove", exact=True).click()
    expect(p0.locator(".topbar h1")).to_have_text("Packs")
    expect(p0.locator("button.pack")).to_have_count(0)
    p0.goto(BASE)
    p0.reload()
    expect(p0.get_by_role("heading", name="Welcome")).to_be_visible()
    p0.wait_for_timeout(1000)
    check("a removed practice test stays removed", p0.locator(".section-card").count() == 0)
    fresh.close()

    # The rest runs on the sample pack, as if the built-in one had been removed.
    ctx.add_init_script("localStorage.setItem('ctet-default-pack', '1')")
    page = ctx.new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))

    # 1. First launch
    page.goto(BASE)
    expect(page.get_by_role("heading", name="Welcome")).to_be_visible()
    shot(page, "01-welcome")
    check("welcome screen shows on first launch", True)

    # Service worker installs and takes control after a reload
    page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)")
    page.reload()
    page.wait_for_function("!!navigator.serviceWorker.controller", timeout=10000)
    check("service worker controls the page", page.evaluate("!!navigator.serviceWorker.controller"))

    # 2. Load sample pack
    page.get_by_role("button", name=re.compile(r"Get \d+ question pack")).click()
    expect(page.locator(".section-card")).to_have_count(6)
    check("sample pack imports 30 questions in 6 sections", "30 questions" in page.locator(".topbar p").inner_text())
    shot(page, "02-home-sections")
    shot(page, "02b-home-full", full=True)

    # 3. Science section -> new questions
    page.locator(".section-card", has_text="Science").click()
    expect(page.get_by_role("heading", name="Science")).to_be_visible()
    shot(page, "03-section-setup")
    page.get_by_role("radio", name=re.compile("Pedagogy")).click()
    check("pedagogy filter shows 2 science questions", "2 you have not tried" in page.locator(".btn.big").first.inner_text())
    page.get_by_role("radio", name=re.compile("^All")).click()
    page.get_by_role("button", name=re.compile("New questions")).click()
    expect(page.locator(".q-text")).to_be_visible()
    shot(page, "04-question")

    # 4. Answer wrong, check reveal
    right = current_answer(page)
    wk = wrong_key(page, right)
    first_q = page.locator(".q-text").inner_text()
    click_option(page, wk)
    expect(page.locator(".explain.bad")).to_be_visible()
    check("wrong answer marks red option", page.locator(".option.wrong").count() == 1)
    check("wrong answer reveals correct option in green", page.locator(".option.correct").count() == 1)
    check("explanation names the right letter and the chosen one", f"the answer is {right}" in page.locator(".verdict").inner_text() and f"You chose {wk}" in page.locator(".verdict").inner_text())
    page.locator(".option").first.click(force=True)  # tapping again must not change anything
    check("options lock after answering", page.locator(".option.wrong").count() == 1)
    shot(page, "05-wrong-answer")
    shot(page, "05b-wrong-answer-full", full=True)

    # Next question, answer right
    page.get_by_role("button", name="Next").click()
    right2 = current_answer(page)
    click_option(page, right2)
    expect(page.locator(".explain.good")).to_be_visible()
    check("right answer shows Correct!", "Correct" in page.locator(".verdict").inner_text())
    shot(page, "06-right-answer")

    # 5. Close, home shows continue + badge
    close(page)
    expect(page.get_by_role("button", name=re.compile("^Continue: Science"))).to_be_visible()
    check("mistakes badge shows 1", page.locator(".badge.mistakes").inner_text() == "1")
    shot(page, "07-home-continue")

    # 6. Resume after a full reload
    page.reload()
    page.get_by_role("button", name=re.compile("^Continue:")).click()
    expect(page.locator(".session-title b")).to_have_text("2 / 5")
    check("session resumes at question 2 after reload", True)
    check("answered question stays answered on resume", page.locator(".explain.good").count() == 1)
    page.get_by_role("button", name="Previous question").click()
    check("previous question keeps its wrong answer", page.locator(".option.wrong").count() == 1 and page.locator(".q-text").inner_text() == first_q)
    close(page)

    # 7. Mistakes: two right answers clear it
    tab(page, "Mistakes")
    expect(page.locator(".group")).to_have_count(1)
    page.locator(".group-toggle").click()
    page.locator(".review-head").click()
    check("mistake shows the chosen and the correct option", page.locator(".review-options .wrong").count() == 1 and page.locator(".review-options .correct").count() == 1)
    check("grouped by section", "Science" in page.locator(".group-toggle b").inner_text())
    page.get_by_role("radio", name="Pack", exact=True).click()
    check("grouped by pack", "Sample pack" in page.locator(".group-toggle b").inner_text())
    shot(page, "08-mistakes")
    for i in range(2):
        page.get_by_role("button", name=re.compile("Practise all")).click()
        click_option(page, current_answer(page))
        page.get_by_role("button", name="Finish").click()
        expect(page.locator(".summary")).to_be_visible()
        if i == 0:
            shot(page, "09-summary")
        page.get_by_role("button", name="Back to Study").click()
        tab(page, "Mistakes")
        if i == 0:
            page.locator(".group-toggle").click()
            expect(page.locator(".m-meta")).to_contain_text("1 of 2 right")
            check("one right answer keeps it in Mistakes (1 of 2)", page.locator(".review").count() == 1)
    expect(page.get_by_text("No mistakes to fix")).to_be_visible()
    page.get_by_role("radio", name=re.compile("^Fixed")).click()
    check("cleared mistake moves to Fixed", page.locator(".group").count() == 1)
    check("two right answers in a row clear the mistake", True)

    # 8. Packs: bad files and updates
    tab(page, "Packs")
    page.set_input_files("[data-testid=file-input]", FIX + "not-json.json")
    expect(page.get_by_text("Could not add this file")).to_be_visible()
    check("non-JSON file is rejected with a message", "not a valid JSON" in page.locator(".report").first.inner_text())
    page.set_input_files("[data-testid=file-input]", FIX + "broken-pack.json")
    rep = page.locator(".report").first
    expect(rep).to_contain_text("Pack added")
    rep.locator("summary").click()
    txt = rep.inner_text()
    check("broken pack: 2 good imported, 3 skipped", "2 questions" in txt and "3 questions skipped" in txt, txt.replace("\n", " | ")[:300])
    check("skip reasons are specific", "answer 'E' is not one of the options" in txt and "duplicate id" in txt and "explanation is missing" in txt)
    shot(page, "10-import-report")
    page.set_input_files("[data-testid=file-input]", FIX + "sample-pack.json")
    expect(page.locator(".report").first).to_contain_text("Already installed")
    check("same version is ignored", True)
    page.set_input_files("[data-testid=file-input]", FIX + "sample-pack-v2.json")
    expect(page.locator(".report").first).to_contain_text("sample-pack-v2.json")
    t = page.locator(".report").first.inner_text()
    check("v2 updates pack: 29 updated, 1 removed", "29 updated" in t and "1 removed" in t, t.replace("\n", " | "))

    # progress survives the update
    tab(page, "Progress")
    check("progress kept after pack update", "2" in page.locator(".stat b").first.inner_text())
    shot(page, "11-progress")

    # 9. Get new packs from catalog
    tab(page, "Packs")
    page.get_by_role("button", name="Check for new packs").click()
    expect(page.get_by_text("You have every pack.")).to_be_visible()
    check("installed packs are not offered again", True)
    shot(page, "12-packs", full=True)

    # 10. Share target: POST a file to ./share-target like Android would
    share_json = open(FIX + "shared-mini.json", encoding="utf-8").read()
    status = page.evaluate(
        """async (txt) => {
        const fd = new FormData();
        fd.append('pack', new File([txt], 'shared-mini.json', {type: 'application/octet-stream'}));
        const r = await fetch('./share-target', {method: 'POST', body: fd, redirect: 'manual'});
        return r.type + ' ' + r.status;
      }""",
        share_json,
    )
    page.goto(BASE + "#/packs?import=inbox")
    expect(page.get_by_text('Added "Shared mini pack"')).to_be_visible()
    check("file shared to the app via share target is imported", True, status)

    # 11. English passage
    tab(page, "Study")
    page.locator(".section-card", has_text="English").click()
    page.get_by_role("radio", name=re.compile("Content")).click()
    page.get_by_role("button", name=re.compile("New questions")).click()
    expect(page.locator(".passage")).to_be_visible()
    vis = page.evaluate("() => { const r = document.querySelector('.q-text').getBoundingClientRect(); return r.top < innerHeight - 80 }")
    check("English question shows its passage and the question stays on screen", vis)
    shot(page, "14-passage")
    close(page)

    # 13. XL text: nothing overflows on a 360px screen
    tab(page, "Settings")
    page.get_by_role("radio", name="XL").click()
    shot(page, "16-settings-xl")
    tab(page, "Study")
    check("home has no overflow at XL", no_overflow(page) == [], str(no_overflow(page)))
    longest = max(sample["questions"], key=lambda q: len(q["question"]) + sum(len(v) for v in q["options"].values()))
    page.locator(".section-card", has_text={"SCI": "Science", "SST": "Social"}.get(longest["section"], longest["section"])).click()
    page.get_by_role("button", name=re.compile("All questions")).click()
    worst = []
    seen_longest = False
    for i in range(30):
        if page.locator(".summary").count():
            break
        if page.locator(".q-text").inner_text().startswith(longest["question"][:40]):
            seen_longest = True
            shot(page, "17a-longest-before-answer")
        k = current_answer(page)
        click_option(page, wrong_key(page, k) if i % 2 else k)
        page.wait_for_timeout(120)
        worst += no_overflow(page)
        if i == 0:
            shot(page, "17-question-xl")
        page.get_by_role("button", name=re.compile("Next|Finish")).click()
    check("longest question was checked at XL", seen_longest, longest["id"])
    check("no text overflow on any question at XL", worst == [], str(worst[:3]))
    page.get_by_role("button", name="Back to Study").click()

    # 14. Dark mode
    tab(page, "Settings")
    page.get_by_role("radio", name="M", exact=True).click()
    page.get_by_role("radio", name="Dark").click()
    tab(page, "Study")
    page.locator(".section-card", has_text="Mathematics").click()
    page.get_by_role("button", name=re.compile("Quick set")).click()
    click_option(page, wrong_key(page, current_answer(page)))
    shot(page, "18-dark-wrong")
    close(page)
    tab(page, "Settings")
    page.get_by_role("radio", name="Light").click()

    # 15. Backup -> reset -> restore
    tab(page, "Progress")
    before = page.locator(".stat b").first.inner_text()
    tab(page, "Settings")
    page.get_by_role("button", name=re.compile("^Backup and new phone")).click()
    with page.expect_download() as dl:
        page.get_by_role("button", name="Save to this device").click()
    path = dl.value.path()
    bk = json.load(open(path, encoding="utf-8"))
    check("backup file has progress", bk["kind"] == "ctet-prep-backup" and len(bk["progress"]) > 0, f"{len(bk['progress'])} progress rows")
    tab(page, "Settings")
    page.get_by_text("Advanced").click()
    page.get_by_role("button", name="Reset progress").click()
    page.get_by_role("button", name="Tap again to clear all progress").click()
    tab(page, "Progress")
    check("reset clears progress", page.locator(".stat b").first.inner_text() == "0")
    tab(page, "Settings")
    page.get_by_role("button", name=re.compile("^Backup and new phone")).click()
    page.set_input_files("[data-testid=restore-input]", path)
    expect(page.get_by_text("Progress restored")).to_be_visible()
    tab(page, "Progress")
    page.wait_for_selector(".stat b")
    check("restore brings progress back", page.locator(".stat b").first.inner_text() == before, before)

    # 16. Offline: app opens and data is there
    ctx.set_offline(True)
    page.goto(BASE)
    page.reload()
    expect(page.locator(".section-card").first).to_be_visible(timeout=8000)
    check("app opens offline with data", page.locator(".section-card").count() >= 6)
    page.locator(".section-card", has_text="Science").click()
    page.get_by_role("button", name=re.compile("All questions")).click()
    expect(page.locator(".q-text")).to_be_visible()
    check("can study offline", True)
    shot(page, "19-offline")
    close(page)
    tab(page, "Packs")
    page.get_by_role("button", name="Check for new packs").click()
    expect(page.get_by_text("You are offline")).to_be_visible()
    check("pack check explains offline", True)
    ctx.set_offline(False)

    # 17. Delete a pack
    page.locator("button.pack", has_text="Broken test pack").click()
    page.get_by_role("button", name="Remove pack").click()
    page.get_by_role("button", name="Remove", exact=True).click()
    expect(page.locator(".topbar h1")).to_have_text("Packs")
    expect(page.locator("button.pack", has_text="Broken test pack")).to_have_count(0)

    # 17b. Mock test: nothing revealed until submitted
    tab(page, "Study")
    page.get_by_role("button", name=re.compile("^Mock test")).click()
    page.get_by_role("radio", name="15", exact=True).click()
    page.get_by_role("button", name=re.compile("^Start test")).click()
    click_option(page, "A")
    click_option(page, "B")
    check("mock test lets the choice change and reveals nothing", page.locator(".option.picked").count() == 1 and page.locator(".explain").count() == 0)
    page.locator(".session-title").click()
    page.locator("dialog").get_by_role("button", name="Submit test").click()
    page.locator("dialog").get_by_role("button", name="Submit test").click()
    expect(page.locator(".summary")).to_contain_text("/15")
    check("mock test scores out of all its questions", "14 not answered" in page.locator(".summary").inner_text())
    check("pack can be removed", True)

    # 18. Manifest & installability basics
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
