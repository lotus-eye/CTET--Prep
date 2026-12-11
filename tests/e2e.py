"""End-to-end test of the CTET Prep PWA in a phone-sized Chromium.

Optional. Needs Python with Playwright:  pip install playwright && playwright install chromium
Run:  npm run build && npm run preview   (in one terminal)
      python3 tests/e2e.py http://localhost:4173/   (in another)
"""
import json, os, re, sys, time
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4173/"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, "tests", "screenshots") + "/"
os.makedirs(SHOTS, exist_ok=True)
FIX = os.path.join(ROOT, "tests", "fixtures") + "/"
sample = json.load(open(os.path.join(ROOT, "public", "packs", "sample-pack.json")))
ANS = {}
for q in sample["questions"]:
    ANS[q["question"]] = q["answer"]
    if q.get("hi", {}).get("question"):
        ANS[q["hi"]["question"]] = q["answer"]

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
    browser = p.chromium.launch()
    ctx = browser.new_context(
        viewport={"width": 360, "height": 760},
        device_scale_factor=2,
        is_mobile=True,
        has_touch=True,
        accept_downloads=True,
        user_agent="Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
    )
    page = ctx.new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))

    # 1. First launch
    page.goto(BASE)
    expect(page.get_by_text("Welcome!")).to_be_visible()
    shot(page, "01-welcome")
    check("welcome screen shows on first launch", True)

    # Service worker installs and takes control after a reload
    page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)")
    page.reload()
    page.wait_for_function("!!navigator.serviceWorker.controller", timeout=10000)
    check("service worker controls the page", page.evaluate("!!navigator.serviceWorker.controller"))

    # 2. Load sample pack
    page.get_by_role("button", name="Try the sample pack").click()
    expect(page.get_by_text("Pack imported")).to_be_visible()
    expect(page.locator(".section-card")).to_have_count(7)
    check("sample pack imports 35 questions in 7 sections", "35 questions" in page.locator(".topbar p").inner_text())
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
    check("explanation names the right letter and her choice", f"the answer is {right}" in page.locator(".verdict").inner_text() and f"You chose {wk}" in page.locator(".verdict").inner_text())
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
    page.get_by_role("button", name="Close and save").click()
    expect(page.get_by_text("Continue where you left off")).to_be_visible()
    check("mistakes badge shows 1", page.locator(".badge").inner_text() == "1")
    shot(page, "07-home-continue")

    # 6. Resume after a full reload
    page.reload()
    page.get_by_role("button", name="Continue").click()
    expect(page.locator(".session-title b")).to_have_text("2 / 5")
    check("session resumes at question 2 after reload", True)
    check("answered question stays answered on resume", page.locator(".explain.good").count() == 1)
    page.get_by_role("button", name="Previous question").click()
    check("previous question keeps its wrong answer", page.locator(".option.wrong").count() == 1 and page.locator(".q-text").inner_text() == first_q)
    page.get_by_role("button", name="Close and save").click()

    # 7. Mistakes: two right answers clear it
    page.get_by_role("button", name=re.compile("Mistakes")).click()
    expect(page.locator(".mistake")).to_have_count(1)
    shot(page, "08-mistakes")
    for i in range(2):
        page.get_by_role("button", name=re.compile("Practise all")).click()
        click_option(page, current_answer(page))
        page.get_by_role("button", name="Finish").click()
        expect(page.get_by_text("Session complete")).to_be_visible()
        if i == 0:
            shot(page, "09-summary")
        page.get_by_role("button", name="Back to Study").click()
        page.get_by_role("button", name=re.compile("Mistakes")).click()
        if i == 0:
            expect(page.locator(".m-meta")).to_contain_text("1 of 2 right")
            check("one right answer keeps it in Mistakes (1 of 2)", page.locator(".mistake").count() == 1)
    expect(page.get_by_text("No mistakes right now")).to_be_visible()
    check("two right answers in a row clear the mistake", True)

    # 8. Packs: bad files and updates
    page.get_by_role("button", name=re.compile("^Packs")).click()
    page.set_input_files("[data-testid=file-input]", FIX + "not-json.json")
    expect(page.get_by_text("Import failed")).to_be_visible()
    check("non-JSON file is rejected with a message", "not a valid JSON" in page.locator(".report").first.inner_text())
    page.set_input_files("[data-testid=file-input]", FIX + "broken-pack.json")
    rep = page.locator(".report").first
    expect(rep).to_contain_text("Pack imported")
    rep.locator("summary").click()
    txt = rep.inner_text()
    check("broken pack: 2 good imported, 3 skipped", "2 questions" in txt and "3 questions skipped" in txt, txt.replace("\n", " | ")[:300])
    check("skip reasons are specific", "answer 'E' is not one of the options" in txt and "duplicate id" in txt and "explanation is missing" in txt)
    shot(page, "10-import-report")
    page.set_input_files("[data-testid=file-input]", os.path.join(ROOT, "public", "packs", "sample-pack.json"))
    expect(page.locator(".report").first).to_contain_text("Already installed")
    check("same version is ignored", True)
    page.set_input_files("[data-testid=file-input]", FIX + "sample-pack-v2.json")
    expect(page.locator(".report").first).to_contain_text("sample-pack-v2.json")
    t = page.locator(".report").first.inner_text()
    check("v2 updates pack: 34 updated, 1 removed", "34 updated" in t and "1 removed" in t, t.replace("\n", " | "))

    # progress survives the update
    page.get_by_role("button", name=re.compile("^Progress")).click()
    check("progress kept after pack update", "2" in page.locator(".stat b").first.inner_text())
    shot(page, "11-progress")

    # 9. Get new packs from catalog
    page.get_by_role("button", name=re.compile("^Packs")).click()
    page.get_by_role("button", name="Get new packs").click()
    expect(page.get_by_text("Available packs")).to_be_visible()
    check("catalog lists sample pack as installed", page.locator(".catalog .pill", has_text="Installed").count() == 1)
    shot(page, "12-packs", full=True)

    # 10. Share target: POST a file to ./share-target like Android would
    share_json = open(FIX + "shared-mini.json").read()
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

    # 11. Hindi toggle on CDP question (practise sample pack in order)
    page.locator(".pack", has_text="Sample pack").get_by_role("button", name="Practise in order").click()
    expect(page.get_by_role("button", name="हिंदी")).to_be_visible()
    page.get_by_role("button", name="हिंदी").click()
    check("Hindi toggle shows Hindi question", "पियाजे" in page.locator(".q-text").inner_text())
    click_option(page, "D")
    shot(page, "13-hindi-toggle")
    page.get_by_role("button", name="Close and save").click()

    # 12. English passage + Hindi section
    page.locator(".section-card", has_text="English").click()
    page.get_by_role("radio", name=re.compile("Content")).click()
    page.get_by_role("button", name=re.compile("New questions")).click()
    expect(page.locator(".passage")).to_be_visible()
    vis = page.evaluate("() => { const r = document.querySelector('.q-text').getBoundingClientRect(); return r.top < innerHeight - 80 }")
    check("English question shows its passage and the question stays on screen", vis)
    shot(page, "14-passage")
    page.get_by_role("button", name="Close and save").click()
    page.locator(".section-card", has_text="Hindi").click()
    page.get_by_role("button", name=re.compile("New questions")).click()
    click_option(page, current_answer(page))
    shot(page, "15-hindi-section")
    page.get_by_role("button", name="Close and save").click()

    # 13. XL text: nothing overflows on a 360px screen
    page.get_by_role("button", name=re.compile("^Settings")).click()
    page.get_by_role("radio", name="XL").click()
    shot(page, "16-settings-xl")
    page.get_by_role("button", name=re.compile("^Study")).click()
    check("home has no overflow at XL", no_overflow(page) == [], str(no_overflow(page)))
    longest = max(sample["questions"], key=lambda q: len(q["question"]) + sum(len(v) for v in q["options"].values()))
    page.locator(".section-card", has_text={"SCI": "Science", "SST": "Social"}.get(longest["section"], longest["section"])).click()
    page.get_by_role("button", name=re.compile("All questions")).click()
    worst = []
    seen_longest = False
    for i in range(30):
        if page.get_by_text("Session complete").count():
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
    page.get_by_role("button", name=re.compile("^Settings")).click()
    page.get_by_role("radio", name="M").click()
    page.get_by_role("radio", name="Dark").click()
    page.get_by_role("button", name=re.compile("^Study")).click()
    page.locator(".section-card", has_text="Mathematics").click()
    page.get_by_role("button", name=re.compile("Quick set")).click()
    click_option(page, wrong_key(page, current_answer(page)))
    shot(page, "18-dark-wrong")
    page.get_by_role("button", name="Close and save").click()
    page.get_by_role("button", name=re.compile("^Settings")).click()
    page.get_by_role("radio", name="Light").click()

    # 15. Backup -> reset -> restore
    page.get_by_role("button", name=re.compile("^Progress")).click()
    before = page.locator(".stat b").first.inner_text()
    with page.expect_download() as dl:
        page.get_by_role("button", name="Export backup").click()
    path = dl.value.path()
    bk = json.load(open(path))
    check("backup file has progress", bk["kind"] == "ctet-prep-backup" and len(bk["progress"]) > 0, f"{len(bk['progress'])} progress rows")
    page.get_by_role("button", name=re.compile("^Settings")).click()
    page.get_by_role("button", name="Reset progress").click()
    page.get_by_role("button", name="Tap again to clear all progress").click()
    page.get_by_role("button", name=re.compile("^Progress")).click()
    check("reset clears progress", page.locator(".stat b").first.inner_text() == "0")
    page.set_input_files("[data-testid=restore-input]", path)
    expect(page.get_by_text("Progress restored")).to_be_visible()
    check("restore brings progress back", page.locator(".stat b").first.inner_text() == before, before)

    # 16. Offline: app opens and data is there
    ctx.set_offline(True)
    page.goto(BASE)
    page.reload()
    expect(page.locator(".section-card").first).to_be_visible(timeout=8000)
    check("app opens offline with data", page.locator(".section-card").count() >= 7)
    page.locator(".section-card", has_text="Science").click()
    page.get_by_role("button", name=re.compile("All questions")).click()
    expect(page.locator(".q-text")).to_be_visible()
    check("can study offline", True)
    shot(page, "19-offline")
    page.get_by_role("button", name="Close and save").click()
    page.get_by_role("button", name=re.compile("^Packs")).click()
    page.get_by_role("button", name="Get new packs").click()
    expect(page.get_by_text("You are offline")).to_be_visible()
    check("Get new packs explains offline", True)
    ctx.set_offline(False)

    # 17. Delete a pack
    page.locator(".pack", has_text="Broken test pack").get_by_role("button", name=re.compile("Delete")).click()
    page.get_by_role("button", name="Delete", exact=True).click()
    expect(page.locator(".pack", has_text="Broken test pack")).to_have_count(0)
    check("pack can be deleted", True)

    # 18. Manifest & installability basics
    man = page.evaluate("fetch('./manifest.webmanifest').then(r => r.json())")
    check("manifest has share_target and icons", "share_target" in man and len(man["icons"]) == 3)

    # 19. App update: a changed service worker shows the Reload bar
    import shutil, subprocess, os
    upd = os.path.join(ROOT, "tests", ".update-test")
    shutil.rmtree(upd, ignore_errors=True)
    shutil.copytree(os.path.join(ROOT, "dist"), upd)
    srv = subprocess.Popen(["python3", "-m", "http.server", "4180", "-d", upd], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        p2 = ctx.new_page()
        p2.on("pageerror", lambda e: errors.append(str(e)))
        p2.goto("http://localhost:4180/")
        p2.wait_for_function("navigator.serviceWorker.ready.then(() => true)")
        p2.reload()
        p2.wait_for_function("!!navigator.serviceWorker.controller")
        sw = open(upd + "/sw.js").read()
        open(upd + "/sw.js", "w").write(sw.replace('"index.html"', '"index.html?v2"', 1) if '"index.html"' in sw else sw + "\n// v2")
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
