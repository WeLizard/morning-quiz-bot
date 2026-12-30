"""Browser checks for docs/design/UI_RULES.md (Playwright).

    python tests/ui/ui_check.py nav                 # core shell: navigation, BackButton, menu, safe-area (no server)
    python tests/ui/ui_check.py errors              # automatic error reports: capture, limits, sanitising, breadcrumbs, toast (no server)
    python tests/ui/ui_check.py gaps-selftest       # the button-gap scanner catches glued buttons (no server)
    python tests/ui/ui_check.py gaps --base URL     # real screens of a running app: glued buttons, rounded buttons touching,
                                                    # uneven heights in one row, tap height
                                                    # [--only farm] [--width 320|390|1280]: a part, to run several at once
    python tests/ui/ui_check.py dasha --base URL    # real guest game view at 320/390/desktop, with screenshots

Prints "SKIP: ..." and exits 0 when no browser is available (Playwright Chromium, Edge or Chrome).
Wrapped by tests/js/ui_layout.test.cjs so it runs with the common `node --test tests/js/*.test.cjs` set.
"""
import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HARNESS = (ROOT / 'tests' / 'ui' / 'shell_harness.html').as_uri()
MIN_GAP = 8
MIN_TAP = 44

# Scans visible buttons: neighbours closer than MIN_GAP (outside an explicit group), separately drawn rounded buttons that touch
# inside a group (a segmented control has square inner corners, a list has no fill), buttons of one row with different heights
# (UI_RULES §9: one group — one height) and controls below MIN_TAP.
SCANNER = r"""
([minGap, minTap]) => {
  const grouped = '.qw-btn-group,[data-qw-group],[role="tablist"],[role="radiogroup"],nav,canvas,svg,[data-qw-ui-ignore]';
  const visible = el => {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) return false;
    if (el.closest('[hidden],[aria-hidden="true"],dialog:not([open])')) return false;
    // Only the part left after the viewport and every clipping ancestor (a scrolled chip strip, a panel) counts:
    // a chip scrolled out of its strip is not on screen, even though the strip itself sits under the probe point.
    let x0 = Math.max(r.left, 0), y0 = Math.max(r.top, 0), x1 = Math.min(r.right, innerWidth), y1 = Math.min(r.bottom, innerHeight);
    for (let p = el.parentElement; p && x1 - x0 >= 1 && y1 - y0 >= 1; p = p.parentElement) {
      const ps = getComputedStyle(p);
      if (ps.overflowX === 'visible' && ps.overflowY === 'visible') continue;
      const pr = p.getBoundingClientRect();
      if (ps.overflowX !== 'visible') { x0 = Math.max(x0, pr.left); x1 = Math.min(x1, pr.right); }
      if (ps.overflowY !== 'visible') { y0 = Math.max(y0, pr.top); y1 = Math.min(y1, pr.bottom); }
    }
    if (x1 - x0 < 1 || y1 - y0 < 1) return false;
    const cx = Math.min((x0 + x1) / 2, innerWidth - 1), cy = Math.min((y0 + y1) / 2, innerHeight - 1);
    const top = document.elementFromPoint(cx, cy);
    return !top || el.contains(top) || top.contains(el);
  };
  const name = el => ((el.innerText || el.getAttribute('aria-label') || el.title || el.className || el.tagName) + '').trim().replace(/\s+/g, ' ').slice(0, 48);
  const all = [...document.querySelectorAll('button, a.btn, a.qw-btn, [role="button"], input[type="submit"]')].filter(visible);
  const free = all.filter(el => !el.parentElement?.closest(grouped));
  const issues = [];
  // Measure a pair's exposed facing edges. A sticky header can cover the raw
  // edge of a scrolling control; controls that really touch remain a failure.
  const pinnedOver = (hit, el) => { for (let p = hit; p; p = p.parentElement) { if (p.contains(el)) return false; if (['fixed', 'sticky'].includes(getComputedStyle(p).position)) return true; } return false; };
  const exposedEdge = (el, side, cross) => {
    const r = el.getBoundingClientRect(), vertical = side === 'top' || side === 'bottom';
    const start = r[side], direction = side === 'top' || side === 'left' ? 1 : -1;
    const extent = vertical ? r.height : r.width;
    let under = null;
    for (let travel = .25; travel < extent / 2; travel += .5) {
      const along = start + direction * travel;
      const x = vertical ? cross : along, y = vertical ? along : cross;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const hit = document.elementFromPoint(x, y);
      if (hit && el.contains(hit)) return travel === .25 ? start : along;
      under = (under ?? true) && pinnedOver(hit, el);
    }
    if (under) return NaN; // This side of it lies under a pinned bar: the player sees no such pair.
    return start; // No confirmed exposed edge: never suppress the raw finding.
  };
  // A map's world (data-qw-world) pans under the fixed HUD: how close a plate comes to a header button depends on the camera,
  // so only pairs inside one world, or both outside any, are measured.
  const world = el => el.closest('[data-qw-world]');
  for (let i = 0; i < free.length; i++) {
    for (let j = i + 1; j < free.length; j++) {
      const a = free[i], b = free[j];
      if (a.contains(b) || b.contains(a) || world(a) !== world(b)) continue;
      const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
      const hOverlap = Math.min(ar.right, br.right) - Math.max(ar.left, br.left);
      const vOverlap = Math.min(ar.bottom, br.bottom) - Math.max(ar.top, br.top);
      if (hOverlap > 8) {
        let gap = Math.max(br.top - ar.bottom, ar.top - br.bottom);
        if (gap > -2 && gap < minGap - .5) {
          const cross = (Math.max(ar.left, br.left) + Math.min(ar.right, br.right)) / 2;
          gap = br.top >= ar.top ? exposedEdge(b, 'top', cross) - exposedEdge(a, 'bottom', cross)
                                : exposedEdge(a, 'top', cross) - exposedEdge(b, 'bottom', cross);
        }
        if (gap > -2 && gap < minGap - 0.5) issues.push({kind: 'gap', gap: Math.round(gap * 10) / 10, a: name(a), b: name(b)});
      } else if (vOverlap > 8) {
        let gap = Math.max(br.left - ar.right, ar.left - br.right);
        if (gap > -2 && gap < minGap - .5) {
          const cross = (Math.max(ar.top, br.top) + Math.min(ar.bottom, br.bottom)) / 2;
          gap = br.left >= ar.left ? exposedEdge(b, 'left', cross) - exposedEdge(a, 'right', cross)
                                 : exposedEdge(a, 'left', cross) - exposedEdge(b, 'right', cross);
        }
        if (gap > -2 && gap < minGap - 0.5) issues.push({kind: 'gap', gap: Math.round(gap * 10) / 10, a: name(a), b: name(b)});
      }
    }
  }
  const alpha = c => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return 1; const v = m[1].split(/[\s,\/]+/).filter(Boolean); return v.length > 3 ? parseFloat(v[3]) : 1; };
  // A button that is drawn as a shape (fill, border or inset outline), not a plain list row or link.
  const drawn = el => { const cs = getComputedStyle(el);
    return alpha(cs.backgroundColor) > .05 || cs.backgroundImage !== 'none' || /inset/.test(cs.boxShadow) ||
      (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' && alpha(cs.borderTopColor) > .05); };
  const corner = (el, side) => { const cs = getComputedStyle(el);
    const k = {left: ['TopLeft', 'BottomLeft'], right: ['TopRight', 'BottomRight'], top: ['TopLeft', 'TopRight'], bottom: ['BottomLeft', 'BottomRight']}[side];
    return Math.max(...k.map(c => parseFloat(cs['border' + c + 'Radius']) || 0)); };
  const inGroup = all.filter(el => el.parentElement?.closest(grouped) && !el.closest('canvas,svg,[data-qw-ui-ignore]'));
  for (let i = 0; i < inGroup.length; i++) {
    for (let j = i + 1; j < inGroup.length; j++) {
      const a = inGroup[i], b = inGroup[j];
      if (a.parentElement !== b.parentElement || !drawn(a) || !drawn(b)) continue;
      const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
      const hOverlap = Math.min(ar.right, br.right) - Math.max(ar.left, br.left);
      const vOverlap = Math.min(ar.bottom, br.bottom) - Math.max(ar.top, br.top);
      let gap = null, sa, sb;
      if (hOverlap > 8) [gap, sa, sb] = br.top >= ar.top ? [br.top - ar.bottom, 'bottom', 'top'] : [ar.top - br.bottom, 'top', 'bottom'];
      else if (vOverlap > 8) [gap, sa, sb] = br.left >= ar.left ? [br.left - ar.right, 'right', 'left'] : [ar.left - br.right, 'left', 'right'];
      if (gap === null || gap <= -2 || gap >= minGap - 0.5) continue;
      if (corner(a, sa) > 2 || corner(b, sb) > 2) issues.push({kind: 'rounded-touch', gap: Math.round(gap * 10) / 10, a: name(a), b: name(b)});
    }
  }
  const rows = new Map();
  for (const el of all) { if (!drawn(el) || el.closest('canvas,svg,[data-qw-ui-ignore]')) continue; const k = el.parentElement; if (!rows.has(k)) rows.set(k, []); rows.get(k).push(el); }
  for (const [parent, list] of rows) {
    if (parent.hasAttribute('data-qw-plan')) continue;     // a drawing, not a row: a hall is taller than a pantry
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const ar = list[i].getBoundingClientRect(), br = list[j].getBoundingClientRect();
        const vOverlap = Math.min(ar.bottom, br.bottom) - Math.max(ar.top, br.top);
        if (vOverlap > 8 && Math.abs(ar.height - br.height) > 2.5)
          issues.push({kind: 'uneven', a: name(list[i]) + ' ' + Math.round(ar.height), b: name(list[j]) + ' ' + Math.round(br.height)});
      }
    }
  }
  for (const el of all) {
    if (el.closest('canvas,svg,[data-qw-ui-ignore]')) continue;
    const r = el.getBoundingClientRect();
    if (r.height < minTap - 0.5) issues.push({kind: 'height', height: Math.round(r.height), a: name(el)});
  }
  return {buttons: all.length, issues};
}
"""


# With emulated Telegram insets (top 47px, bottom 48px) no tappable control may sit inside those zones.
ZONE_SCANNER = r"""
([top, bottom]) => {
  const root = document.documentElement;
  root.style.setProperty('--qw-tg-safe-top', top + 'px');
  root.style.setProperty('--qw-tg-safe-bottom', bottom + 'px');
  dispatchEvent(new Event('resize'));
  return new Promise(resolve => setTimeout(() => {
    const issues = [];
    const pageScrolls = document.scrollingElement.scrollHeight > innerHeight + 2;
    const pinned = el => {
      for (let node = el.parentElement; node && node !== document.documentElement; node = node.parentElement) {
        const cs = getComputedStyle(node);
        if (cs.position === 'fixed' || cs.position === 'sticky') return true;
        if (/(auto|scroll)/.test(cs.overflowY) && node.scrollHeight > node.clientHeight + 2) return false;
      }
      return !pageScrolls;
    };
    for (const el of document.querySelectorAll('button, a.btn, a.qw-btn, [role="button"], [role="tab"]')) {
      if (el.closest('canvas,svg,[data-qw-ui-ignore],[hidden],dialog:not([open])')) continue;
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      if (r.width < 1 || r.height < 1 || cs.visibility === 'hidden' || cs.display === 'none') continue;
      if (r.bottom <= 0 || r.top >= innerHeight || !pinned(el)) continue;
      // Check painted pixels, not the offscreen box of a child clipped by a scrolling sheet.
      const painted = {left: Math.max(0, r.left), right: Math.min(innerWidth, r.right), top: Math.max(0, r.top), bottom: Math.min(innerHeight, r.bottom)};
      // Positioned descendants escape overflow ancestors up to their actual containing block.
      const fixedBlock = s => s.transform !== 'none' || s.perspective !== 'none' || s.filter !== 'none' ||
        (s.backdropFilter && s.backdropFilter !== 'none') || ['translate','rotate','scale'].some(k => s[k] && s[k] !== 'none') ||
        /layout|paint|strict|content/.test(s.contain) || /transform|perspective|filter/.test(s.willChange) || s.contentVisibility === 'auto';
      let escapes = ['fixed','absolute'].includes(cs.position) ? cs.position : null;
      for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        const ps = getComputedStyle(parent), pr = parent.getBoundingClientRect();
        if (escapes && !fixedBlock(ps) && !(escapes === 'absolute' && ps.position !== 'static')) continue;
        escapes = null;
        if (/(auto|scroll|hidden|clip)/.test(ps.overflowX)) { painted.left = Math.max(painted.left, pr.left + parent.clientLeft); painted.right = Math.min(painted.right, pr.left + parent.clientLeft + parent.clientWidth); }
        if (/(auto|scroll|hidden|clip)/.test(ps.overflowY)) { painted.top = Math.max(painted.top, pr.top + parent.clientTop); painted.bottom = Math.min(painted.bottom, pr.top + parent.clientTop + parent.clientHeight); }
        if (['fixed','absolute'].includes(ps.position)) escapes = ps.position;
      }
      if (painted.right <= painted.left || painted.bottom <= painted.top) continue;
      const name = ((el.innerText || el.getAttribute('aria-label') || el.className || el.tagName) + '').trim().replace(/\s+/g, ' ').slice(0, 40);
      // A pinned control must not sit under the status bar or under the system navigation.
      if (painted.top < top - 0.5) issues.push({kind: 'safe-top', a: name, y: Math.round(painted.top)});
      if (painted.bottom > innerHeight - bottom + 0.5) issues.push({kind: 'safe-bottom', a: name, y: Math.round(painted.bottom)});
    }
    root.style.removeProperty('--qw-tg-safe-top');
    root.style.removeProperty('--qw-tg-safe-bottom');
    resolve(issues);
  }, 400));
}
"""


def cached_shells():
    """Headless shells in the Playwright cache, newest build first: the installed Playwright may want a build that is not
    there (it asked for 1200 while the cache had 1248). A shell of another build is the last resort: it renders pages, but
    `errors` fails on it (no report reaches the routed endpoint), while Edge passes all 63 checks."""
    cache = os.environ.get('PLAYWRIGHT_BROWSERS_PATH')
    if not cache:
        return []
    found = [p for p in Path(cache).glob('chromium_headless_shell-*/*/chrome-headless-shell*')
             if p.is_file() and p.suffix in ('', '.exe')]
    return sorted(found, key=lambda p: int(p.parts[-3].rsplit('-', 1)[-1]), reverse=True)


def browser(playwright, *env_names):
    """Chromium for the UI checks and farm_shots.py: an executable named in env_names or PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    the Playwright default, Edge, Chrome, then the newest cached headless shell. None when nothing starts."""
    named = [os.environ.get(name) for name in (*env_names, 'PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH')]
    candidates = [{'executable_path': exe} for exe in named if exe]
    candidates += [{}, {'channel': 'msedge'}, {'channel': 'chrome'}, *({'executable_path': str(exe)} for exe in cached_shells())]
    for options in candidates:
        try:
            return playwright.chromium.launch(**options)
        except Exception:  # noqa: BLE001 - try the next installed browser
            continue
    return None


class Checks:
    def __init__(self):
        self.failures = []
        self.passed = 0

    def ok(self, condition, message):
        if condition:
            self.passed += 1
        else:
            self.failures.append(message)


def harness(page, query='', hash_=''):
    page.goto(HARNESS + query + hash_)
    if hash_:
        page.reload()  # a hash-only change does not reload the document; launch params are read at load time
    page.wait_for_function('window.QW')


def run_nav(pw_browser):
    c = Checks()
    page = pw_browser.new_page(viewport={'width': 390, 'height': 800})

    # --- outside Telegram: hub mode ---
    harness(page, '?tg=none')
    page.evaluate("""() => { QW.boot({mode:'hub'}); window.back = QW.header.mountBack(document.getElementById('head'));
        window.gear = QW.header.mountGear(document.getElementById('head')); }""")
    c.ok(page.evaluate('back.hidden') is True, 'browser hub: ‹ is hidden on a root page')
    c.ok(page.evaluate('document.getElementById("head").lastElementChild === gear'), '⚙ is the last element of the header')
    page.evaluate("QW.nav.setRoot(() => { window.wentRoot = true; })")
    c.ok(page.evaluate('back.hidden') is False, 'browser hub: ‹ shows on a nested page (root handler)')
    page.evaluate('back.click()')
    page.wait_for_timeout(50)
    c.ok(page.evaluate('window.wentRoot === true'), 'browser hub: ‹ runs the parent handler')
    page.evaluate("QW.nav.setRoot(() => {}, {onScreen: false})")
    c.ok(page.evaluate('back.hidden') is True, 'browser hub: tab roots keep ‹ hidden (onScreen:false)')
    page.evaluate('QW.nav.setRoot(null)')
    c.ok(page.evaluate("document.documentElement.classList.contains('qw-telegram')") is False, 'browser: no qw-telegram class')
    # menu in hub mode: account + game block, no «Главное меню»
    page.evaluate("""() => QW.menu.register([{id:'quiz-settings', label:'Настройки квиза', icon:'sliders', onSelect(){ window.quizSettings = true; }},
        {id:'sound', label:'Звук', toggle:() => !!window.sound, onSelect(){ window.sound = !window.sound; }}], 'Классический квиз')""")
    page.evaluate('gear.click()')
    labels = page.evaluate("[...document.querySelectorAll('.qw-menu .qw-menu-item')].map(n => n.dataset.qwItem)")
    c.ok(labels[:3] == ['qw-account', 'quiz-settings', 'sound'], f'menu order account → game items, got {labels}')
    c.ok('qw-home' not in labels, 'hub menu has no «Главное меню»')
    c.ok(page.evaluate("gear.getAttribute('aria-expanded')") == 'true', '⚙ aria-expanded=true while open')
    page.evaluate("document.querySelector('[data-qw-item=sound]').click()")
    c.ok(page.evaluate('QW.menu.isOpen() && window.sound === true'), 'toggle item keeps the menu open and flips')
    page.keyboard.press('Escape')
    c.ok(page.evaluate('QW.menu.isOpen()') is False, 'Escape closes the menu')
    page.evaluate('gear.click()')
    page.evaluate("document.querySelector('[data-qw-item=quiz-settings]').click()")
    c.ok(page.evaluate('!QW.menu.isOpen() && window.quizSettings === true'), 'action item closes the menu and runs')

    # problem report: core item, sheet in the nav stack, Esc and ‹ close it
    page.evaluate('gear.click()')
    c.ok('qw-report' in page.evaluate("[...document.querySelectorAll('.qw-menu .qw-menu-item')].map(n => n.dataset.qwItem)"), 'hub menu has «Сообщить о проблеме»')
    page.evaluate("document.querySelector('[data-qw-item=qw-report]').click()")
    c.ok(page.evaluate("!QW.menu.isOpen() && QW.report.isOpen() && QW.nav.depth === 1 && !!document.querySelector('.qw-report[role=dialog]')"), 'report item opens the sheet and pushes the nav stack')
    page.evaluate("document.querySelector('.qw-report-text').value = 'x'.repeat(5); document.querySelector('.qw-report-text').dispatchEvent(new Event('input'))")
    c.ok(page.evaluate("document.querySelector('.qw-report-counter').textContent") == '5/2000', 'report counter shows x/2000')
    page.keyboard.press('Escape')
    c.ok(page.evaluate('!QW.report.isOpen() && QW.nav.depth === 0'), 'Escape closes the report sheet and pops the stack')
    page.evaluate('QW.report.open()')
    c.ok(page.evaluate("document.querySelector('.qw-report-text').value") == 'xxxxx', 'report draft survives closing')
    page.evaluate('QW.nav.back()')
    page.wait_for_timeout(50)
    c.ok(page.evaluate('!QW.report.isOpen() && QW.nav.depth === 0'), 'nav back closes the report sheet, not the page')

    # --- outside Telegram: game mode with guarded stack and history ---
    harness(page, '?tg=none')
    page.evaluate("""() => { QW.boot({mode:'game', onHome(){ window.home = (window.home||0) + 1; }});
        window.back = QW.header.mountBack(document.getElementById('head')); window.gear = QW.header.mountGear(document.getElementById('head')); }""")
    c.ok(page.evaluate('back.hidden') is True, 'browser game root: no ‹ (exit via ⚙)')
    page.evaluate('gear.click()')
    c.ok('qw-home' in page.evaluate("[...document.querySelectorAll('.qw-menu .qw-menu-item')].map(n => n.dataset.qwItem)"), 'game menu has «Главное меню»')
    page.evaluate("document.querySelector('[data-qw-item=qw-home]').click()")
    c.ok(page.evaluate('window.home') == 1, '«Главное меню» calls onHome')
    page.evaluate("""() => { window.allow = false; QW.nav.push({id:'tractor', onBack: () => window.allow}); }""")
    c.ok(page.evaluate('back.hidden') is False and page.evaluate('QW.nav.depth') == 1, 'push shows ‹ and grows the stack')
    page.evaluate('QW.nav.back()')
    page.wait_for_timeout(50)
    c.ok(page.evaluate('QW.nav.depth') == 1, 'guard returning false keeps the screen (NAV-6)')
    page.go_back()
    page.wait_for_timeout(150)
    c.ok(page.evaluate('QW.nav.depth') == 1, 'browser Back is guarded too')
    page.evaluate('window.allow = true')
    page.go_back()
    page.wait_for_timeout(150)
    c.ok(page.evaluate('QW.nav.depth') == 0, 'browser Back pops when the guard allows')
    page.evaluate("QW.nav.push({id:'panel', onBack(){ window.closed = true; }})")
    page.evaluate("QW.nav.pop('panel')")
    page.wait_for_timeout(150)
    c.ok(page.evaluate('QW.nav.depth') == 0 and page.evaluate('history.state?.qwNav') != 'panel', 'pop(id) rewinds its history entry')

    # --- Telegram iOS: game mode ---
    harness(page, '?tg=ios&v=8.0')
    page.evaluate("""() => { QW.boot({mode:'game', onHome(){ window.home = (window.home||0) + 1; }});
        window.back = QW.header.mountBack(document.getElementById('head')); QW.header.mountGear(document.getElementById('head')); }""")
    calls = [call[0] for call in page.evaluate('__calls')]
    for expected in ('ready', 'expand', 'disableVerticalSwipes', 'requestFullscreen', 'setHeaderColor'):
        c.ok(expected in calls, f'telegram ios game: {expected}() called')
    c.ok(page.evaluate('Telegram.WebApp.BackButton.isVisible') is True, 'telegram game root: BackButton visible (decision A)')
    c.ok(page.evaluate('back.hidden') is True, 'telegram: on-screen ‹ never shown')
    c.ok(page.evaluate('Telegram.WebApp.SettingsButton.isVisible') is True, 'telegram: SettingsButton shown')
    top = page.evaluate("getComputedStyle(document.getElementById('head')).paddingTop")
    c.ok(top == '93px', f'fullscreen safe-top = device 47 + Telegram content 46, got {top}')
    c.ok(page.evaluate("document.documentElement.classList.contains('qw-desktop')") is False, 'ios is not desktop')
    page.evaluate('__tg.pressSettings()')
    c.ok(page.evaluate('QW.menu.isOpen()'), 'SettingsButton opens the ⚙ menu')
    page.evaluate('__tg.pressBack()')
    page.wait_for_timeout(50)
    c.ok(page.evaluate('QW.menu.isOpen()') is False and page.evaluate('window.home') is None, 'BackButton closes the menu first')
    page.evaluate("QW.nav.push({id:'modal', onBack(){ window.modalClosed = true; }})")
    page.evaluate('__tg.pressBack()')
    page.wait_for_timeout(50)
    c.ok(page.evaluate('window.modalClosed === true && QW.nav.depth === 0'), 'BackButton walks back through game screens')
    page.evaluate('__tg.pressBack()')
    page.wait_for_timeout(50)
    c.ok(page.evaluate('window.home') == 1, 'BackButton on the game root goes to the main menu')
    page.evaluate("__tg.emit('safeAreaChanged', {safeAreaInset:{top:59,right:0,bottom:34,left:0}})")
    top = page.evaluate("getComputedStyle(document.getElementById('head')).paddingTop")
    c.ok(top == '105px', f'safeAreaChanged updates --qw-safe-top live, got {top}')

    # --- Telegram iOS: hub mode keeps the page inline (no auto fullscreen), root hides BackButton ---
    harness(page, '?tg=ios&v=8.0')
    page.evaluate("QW.boot({mode:'hub'})")
    calls = [call[0] for call in page.evaluate('__calls')]
    c.ok('requestFullscreen' not in calls, 'hub does not force fullscreen')
    c.ok(page.evaluate('Telegram.WebApp.BackButton.isVisible') is False, 'hub root: BackButton hidden')
    page.evaluate("QW.nav.setRoot(() => { window.parent_ = true; })")
    c.ok(page.evaluate('Telegram.WebApp.BackButton.isVisible') is True, 'hub nested page: BackButton visible')
    page.evaluate('__tg.pressBack()')
    page.wait_for_timeout(50)
    c.ok(page.evaluate('window.parent_ === true'), 'hub BackButton goes to the parent page')

    # --- Telegram Desktop: desktop type scale, no forced fullscreen ---
    harness(page, '?tg=tdesktop&v=8.0')
    page.evaluate("QW.boot({mode:'game'})")
    calls = [call[0] for call in page.evaluate('__calls')]
    c.ok('requestFullscreen' not in calls, 'tdesktop: fullscreen is not forced')
    c.ok(page.evaluate("document.documentElement.classList.contains('qw-desktop')"), 'tdesktop: html.qw-desktop')
    body = page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--qw-fs-body').trim()")
    c.ok(body == '16px', f'tdesktop: body text 16px at 390px width, got {body}')

    # --- fullscreen with zero reported insets (some Android/iOS clients): fallback keeps the header clear ---
    for platform_name, expected in (('android', '84px'), ('ios', '103px')):
        harness(page, f'?tg={platform_name}&v=8.0&zero=1&fs=1&debug=1')
        page.evaluate("QW.boot({mode:'hub'})")
        top = page.evaluate("getComputedStyle(document.getElementById('head')).paddingTop")
        c.ok(top == expected, f'{platform_name}: zero insets in fullscreen use the fallback, got {top}')
        text = page.evaluate("document.getElementById('qw-debug')?.textContent || ''")
        c.ok('fallback-top' in text and 'fallback-bottom' in text and 'safe-bottom=' in text and platform_name in text
             and 'query_id' not in text, f'?debug=1 shows top and bottom insets without initData, got {text!r}')
        bottom = page.evaluate("getComputedStyle(document.getElementById('bottombar')).paddingBottom")
        c.ok(bottom == ('34px' if platform_name == 'ios' else '48px'), f'{platform_name}: zero bottom inset in fullscreen uses the fallback, got {bottom}')
        page.evaluate("__tg.emit('safeAreaChanged', {safeAreaInset:{top:0,right:0,bottom:20,left:0}})")
        bottom = page.evaluate("getComputedStyle(document.getElementById('bottombar')).paddingBottom")
        c.ok(bottom == '20px', f'{platform_name}: a real bottom inset overrides the fallback, got {bottom}')
        page.evaluate("__tg.emit('safeAreaChanged', {safeAreaInset:{top:0,right:0,bottom:0,left:0}})")
        page.evaluate("__tg.emit('contentSafeAreaChanged', {contentSafeAreaInset:{top:40,right:0,bottom:0,left:0}})")
        top = page.evaluate("getComputedStyle(document.getElementById('head')).paddingTop")
        c.ok(top == '40px', f'{platform_name}: real insets override the fallback, got {top}')

    # --- after /app -> game navigation the URL has no tgWebApp params; sessionStorage keeps Telegram mode ---
    harness(page, '?tg=android&v=8.0')
    page.evaluate("Telegram.WebApp.initData = ''; sessionStorage.setItem('__telegram__initParams', JSON.stringify({tgWebAppData: 'x', tgWebAppPlatform: 'android'}))")
    c.ok(page.evaluate('QW.isTelegram()') is True, 'Telegram mode survives navigation via sessionStorage initParams')
    page.evaluate("sessionStorage.removeItem('__telegram__initParams')")

    # --- SDK loading (UI_RULES §7): a plain browser never requests it; a Telegram launch never blocks the page ---
    harness(page, '?tg=none')
    c.ok(page.evaluate('QW.sdkState') == 'not-needed', 'browser: the Telegram SDK is not requested')
    c.ok(page.evaluate("document.querySelectorAll('script[src*=\"telegram-web-app\"]').length") == 0, 'browser: no SDK script element')
    c.ok(page.evaluate('QW.telegramReady.then(v => v === null)') is True, 'browser: telegramReady resolves to null at once')
    harness(page, '?tg=none', '#tgWebAppData=x&tgWebAppPlatform=android&tgWebAppVersion=8.0')
    page.evaluate("QW.boot({mode:'hub'}); window.headMounted = Boolean(QW.header.mountGear(document.getElementById('head')))")
    c.ok(page.evaluate('window.headMounted') is True and page.evaluate('QW.sdkState') in ('loading', 'failed', 'timeout'),
         f"Telegram launch: page boots without waiting for the SDK (state {page.evaluate('QW.sdkState')})")
    started = page.evaluate('performance.now()')
    page.evaluate('QW.telegramReady')
    waited = page.evaluate('performance.now()') - started
    c.ok(waited < 3600 and page.evaluate('QW.sdkState') in ('failed', 'timeout'), f'unreachable SDK gives up within 3 s (waited {round(waited)} ms)')

    # --- old Telegram (6.0): nothing throws, BackButton still wired ---
    harness(page, '?tg=android&v=6.0')
    page.evaluate("QW.boot({mode:'game'})")
    calls = [call[0] for call in page.evaluate('__calls')]
    c.ok('requestFullscreen' not in calls and 'disableVerticalSwipes' not in calls, 'telegram 6.0: version-gated calls skipped')
    page.close()
    return c


def run_gaps_selftest(pw_browser):
    c = Checks()
    page = pw_browser.new_page(viewport={'width': 390, 'height': 800})
    harness(page, '?tg=none')
    page.evaluate("""() => { document.getElementById('main').innerHTML = `
      <div class="gap-bad" id="bad"><button>Пройтись самому</button><button>Разобрать корзину</button><button>Отменить</button></div>
      <div class="qw-btn-stack" id="good" style="margin-top:40px"><button class="qw-btn primary">Главное</button><button class="qw-btn">Второе</button><button class="qw-btn danger">Отменить</button></div>
      <div class="qw-btn-group" style="margin-top:40px"><button aria-pressed="true">Он</button><button>Она</button><button>Не указывать</button></div>
      <div class="qw-btn-group" style="margin-top:40px"><button style="border-radius:10px;background:#eaf0de">Мне пишут</button><button style="border-radius:10px;background:#eaf0de">Я прошу</button></div>
      <div class="qw-btn-row" style="margin-top:40px;align-items:center"><button class="qw-btn">Ниже</button><button class="qw-btn" style="min-height:56px">Выше</button></div>`; }""")
    result = page.evaluate(SCANNER, [MIN_GAP, MIN_TAP])
    gaps = [issue for issue in result['issues'] if issue['kind'] == 'gap']
    c.ok(len(gaps) == 2, f'scanner finds both glued pairs in the bad stack, got {gaps}')
    c.ok(all('Главное' not in issue['a'] + issue['b'] for issue in gaps), '.qw-btn-stack passes')
    c.ok(all('Она' not in issue['a'] + issue['b'] for issue in result['issues']), '.qw-btn-group is allowed to be glued')
    rounded = [issue for issue in result['issues'] if issue['kind'] == 'rounded-touch']
    c.ok(len(rounded) == 1 and 'Мне пишут' in rounded[0]['a'] + rounded[0]['b'], f'rounded buttons touching inside a group are caught, got {rounded}')
    uneven = [issue for issue in result['issues'] if issue['kind'] == 'uneven']
    c.ok(len(uneven) == 1 and 'Выше' in uneven[0]['b'], f'buttons of one row with different heights are caught, got {uneven}')
    page.evaluate("""() => { document.getElementById('main').innerHTML = `
      <div data-qw-plan style="display:flex;align-items:start"><button style="margin:0;height:44px">Кладовая</button><button style="margin:0;height:90px">Зал</button></div>`; }""")
    kinds = [issue['kind'] for issue in page.evaluate(SCANNER, [MIN_GAP, MIN_TAP])['issues']]
    c.ok(kinds == ['gap'], f'rooms of a floor plan may differ in height, not touch, got {kinds}')
    page.evaluate("""() => { document.getElementById('main').innerHTML = `
      <div style="position:fixed;left:0;top:0;width:200px;height:60px;background:#111;z-index:50">
        <button style="position:absolute;left:20px;top:0;width:160px;height:44px;min-height:44px;margin:0;padding:0">Clipped header</button>
      </div>
      <button style="position:absolute;left:20px;top:46px;width:160px;height:80px;margin:0;padding:0">Clipped edge body</button>
      <button style="position:fixed;left:210px;top:0;width:160px;height:44px;min-height:44px;margin:0;padding:0;z-index:50">Floating real</button>
      <button style="position:absolute;left:210px;top:44px;width:160px;height:80px;margin:0;padding:0">Floating body</button>`; }""")
    result = page.evaluate(SCANNER, [MIN_GAP, MIN_TAP])
    c.ok(not any('Clipped' in issue['a'] + issue.get('b', '') for issue in result['issues']), 'an occluded raw edge uses the exposed edge without a false sticky gap')
    c.ok(any(issue['kind'] == 'gap' and 'Floating real' in issue['a'] + issue['b'] for issue in result['issues']), 'an actual zero gap beside a floating control still fails')
    page.evaluate("""() => { document.getElementById('main').innerHTML = `
      <button style="position:fixed;left:10px;top:10px;width:120px;height:44px;z-index:50">HUD</button>
      <div data-qw-world style="position:absolute;left:0;top:0;width:390px;height:400px">
        <button style="position:absolute;left:10px;top:56px;width:120px;height:44px">Plate one</button>
        <button style="position:absolute;left:10px;top:102px;width:120px;height:44px">Plate two</button>
      </div>`; }""")
    result = page.evaluate(SCANNER, [MIN_GAP, MIN_TAP])
    found = [issue['a'] + ' ' + issue['b'] for issue in result['issues'] if issue['kind'] == 'gap']
    c.ok(not any('HUD' in f for f in found), f'a map plate under the HUD is not a glued pair (the world pans), got {found}')
    c.ok(any('Plate one' in f and 'Plate two' in f for f in found), f'two plates of one world still must not touch, got {found}')
    page.evaluate("""() => { document.getElementById('main').innerHTML = `
      <div style="position:fixed;left:0;top:600px;width:180px;height:152px;overflow:auto">
        <button style="margin-top:180px;height:44px">Clipped overflow child</button>
      </div>
      <button style="position:fixed;right:0;bottom:20px;height:44px">Visible unsafe button</button>`; }""")
    zones = page.evaluate(ZONE_SCANNER, [47, 48])
    c.ok(not any('Clipped overflow child' in issue['a'] for issue in zones), 'safe-area scanner ignores fully clipped scrolling descendants')
    c.ok(any(issue['kind'] == 'safe-bottom' and 'Visible unsafe button' in issue['a'] for issue in zones), 'safe-area scanner still catches visible controls in the system navigation zone')
    page.evaluate("""() => { document.getElementById('main').innerHTML = `
      <div style="position:absolute;left:0;top:100px;width:40px;height:40px;overflow:hidden">
        <button id="fixed-escape" style="position:fixed;right:0;bottom:20px;height:44px">Fixed visible unsafe</button>
      </div>
      <div style="position:fixed;left:0;top:300px;width:100px;height:40px;overflow:hidden;transform:translateX(0)">
        <button style="position:fixed;left:0;top:500px;height:44px">Fixed truly clipped</button>
      </div>`; }""")
    c.ok(page.evaluate("document.elementFromPoint(320,770)?.id") == 'fixed-escape', 'the fixed overflow child is actually visible outside its untransformed ancestor')
    zones = page.evaluate(ZONE_SCANNER, [47, 48])
    c.ok(any(issue['kind'] == 'safe-bottom' and 'Fixed visible unsafe' in issue['a'] for issue in zones), 'fixed children escaping overflow still fail the safe-area check')
    c.ok(not any('Fixed truly clipped' in issue['a'] for issue in zones), 'a transformed containing block really clips its fixed child')
    page.evaluate("""() => { document.getElementById('main').innerHTML = `
      <div style="position:fixed;right:0;bottom:20px;width:140px;height:44px">
        <div style="overflow:hidden;width:20px;height:10px">
          <button id="absolute-escape" style="position:absolute;right:0;bottom:0;width:140px;height:44px">Absolute visible unsafe</button>
        </div>
      </div>
      <div style="position:relative;overflow:hidden;top:300px;width:100px;height:20px">
        <button style="position:absolute;top:400px;height:44px">Absolute truly clipped</button>
      </div>`; }""")
    c.ok(page.evaluate("document.elementFromPoint(320,770)?.id") == 'absolute-escape', 'the absolute overflow child is actually visible outside a static ancestor')
    zones = page.evaluate(ZONE_SCANNER, [47, 48])
    c.ok(any(issue['kind'] == 'safe-bottom' and 'Absolute visible unsafe' in issue['a'] for issue in zones), 'absolute children escaping static overflow still fail the safe-area check')
    c.ok(not any('Absolute truly clipped' in issue['a'] for issue in zones), 'a relative containing block really clips its absolute child')
    page.close()
    return c


SETUP_PRELUDE = ("async () => { const wait = ms => new Promise(r => setTimeout(r, ms)); "
                 "const click = re => [...document.querySelectorAll('button,a')].find(x => re.test(x.textContent))?.click(); ")


def run_startup(pw_browser, base):
    """Pages render without any other host: telegram.org (and everything off-origin) is blocked; Telegram launches
    still get the pinned SDK from our origin with working insets and BackButton."""
    from urllib.parse import urlsplit
    c = Checks()
    origin = urlsplit(base).netloc
    context = pw_browser.new_context(viewport={'width': 390, 'height': 844})
    external = []

    def guard(route):
        host = urlsplit(route.request.url).netloc
        if host and host != origin:
            external.append(route.request.url)
            return route.abort()
        return route.continue_()
    context.route('**/*', guard)
    page = context.new_page()
    for path, ready in (('/app', '[data-qw-gear]'), ('/app/farm', '[data-qw-gear], #login:not([hidden])'), ('/app/alchemy', '[data-qw-gear]')):
        started = time.perf_counter()
        page.goto(base + path, wait_until='commit')
        committed = time.perf_counter()
        try:
            page.wait_for_selector(ready, timeout=2500)
            shown = True
        except Exception:  # noqa: BLE001 - reported below
            shown = False
        ready_ms = round((time.perf_counter() - committed) * 1000)
        resources = page.evaluate("""() => performance.getEntriesByType('resource').sort((a,b)=>b.duration-a.duration).slice(0,5)
            .map(r=>({path:new URL(r.name,location.href).pathname,ms:Math.round(r.duration)}))""")
        print('startup-timing:', json.dumps({'path': path, 'commit_ms': round((committed-started)*1000), 'ready_ms': ready_ms, 'ready': shown, 'slow_resources': resources}, ensure_ascii=False), flush=True)
        c.ok(shown, f'{path}: rendered within 2.5 s with every other host blocked')
        c.ok(page.evaluate('window.QW?.sdkState') in ('not-needed', None), f"{path}: browser does not request the SDK (state {page.evaluate('window.QW?.sdkState')})")
        # The splash must give way within 2.5 s (polling via evaluate: the production CSP forbids string evaluation).
        left = False
        for _ in range(25):
            if page.evaluate("() => !document.body.innerText.includes('Открываем QuizzyWizzy')"):
                left = True
                break
            page.wait_for_timeout(100)
        c.ok(left, f'{path}: not stuck on the splash text')
    c.ok(not external, f'no request leaves the origin: {external[:5]}')
    tg_hash = ('#tgWebAppData=query_id%3Dx%26user%3D%257B%2522id%2522%253A1%257D%26auth_date%3D1%26hash%3Dx'
               '&tgWebAppVersion=8.0&tgWebAppPlatform=android&tgWebAppThemeParams=%7B%7D')
    page.goto(base + '/app/alchemy' + tg_hash, wait_until='load')
    page.reload(wait_until='load')
    for _ in range(40):
        if page.evaluate("() => Boolean(window.QW) && QW.sdkState !== 'loading'"):
            break
        page.wait_for_timeout(100)
    c.ok(page.evaluate('QW.sdkState') == 'loaded' and page.evaluate('QW.isTelegram()'), f"Telegram launch: pinned SDK loaded from our origin ({page.evaluate('QW.sdkState')})")
    page.evaluate("""() => { Telegram.WebView.receiveEvent('safe_area_changed', {top: 28, bottom: 0, left: 0, right: 0});
        Telegram.WebView.receiveEvent('fullscreen_changed', {is_fullscreen: true}); }""")
    page.wait_for_timeout(300)
    c.ok(page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--qw-tg-safe-bottom').trim()") == '48px', 'Telegram launch: Android bottom fallback applied')
    c.ok(page.evaluate('Telegram.WebApp.BackButton.isVisible') is True, 'Telegram launch: BackButton wired (game root → main menu)')
    # A missing application script must not strand the player behind Telegram's own splash.
    hub = context.new_page()
    hub.add_init_script("""window.readyCount = 0;
        window.TelegramWebviewProxy = {postEvent(event) { if (event === 'web_app_ready') window.readyCount++; }};""")
    resources = []
    hub.on('request', lambda request: resources.append(urlsplit(request.url).path))
    hub.route('**/app/app.js*', lambda route: route.abort())
    hub.goto(base + '/app' + tg_hash.replace('android', 'ios'), wait_until='load')
    c.ok(hub.evaluate('window.readyCount') == 1, 'Telegram sees the hub even when app.js is unavailable')
    c.ok(hub.locator('#hub-start').is_visible(), 'the hub shows its own loading state')
    c.ok(not any(path.startswith('/app/night-') for path in resources), 'no game download during hub startup')
    retry = hub.locator('#hub-start button')
    retry.wait_for(state='visible', timeout=12000)
    c.ok(retry.bounding_box()['height'] >= MIN_TAP, 'the slow startup offers a tappable retry')
    hub.unroute('**/app/app.js*')
    # This synthetic launch never signs in or creates an account, even on a connected stand.
    hub.route('**/api/mini/session/resume', lambda route: route.fulfill(status=404, json={}))
    retry.click()
    hub.locator('#hub-start').wait_for(state='detached', timeout=5000)
    hub.wait_for_load_state('load')
    c.ok(hub.evaluate('window.readyCount') == 1, 'successful retry sends exactly one Telegram ready event')
    c.ok('/api/mini/config' in resources, 'retry starts the application')
    c.ok(not any(path.startswith('/app/night-') for path in resources), 'unused game files stay unloaded')
    hub.close()
    c.ok(not external, f'no request leaves the origin in Telegram mode either: {external[:5]}')
    context.close()
    return c


def gap_scenarios(base):
    """(name, url, setup-js or None). Setup runs after load; screens that need data are best-effort."""
    hub = base + '/app'
    # Without ?identity=telegram the farm shows its sign-in card even after the dev login on the hub: every farm scenario
    # then scanned the sign-in screen instead of the farm (found 2026-12-12; run_gaps also signs in before each width).
    farm = base + '/app/farm?identity=telegram'
    return [
        ('hub-home', hub, None),
        ('hub-chats', hub, "document.querySelector('[data-page=chats]')?.click()"),
        ('hub-rating', hub, "document.querySelector('[data-page=rating]')?.click()"),
        ('hub-profile', hub, "document.querySelector('[data-page=profile]')?.click()"),
        ('hub-menu', hub, "document.querySelector('[data-qw-gear]')?.click()"),
        ('hub-settings', hub, r"document.querySelector('[data-page=profile]')?.click(); await wait(1200); click(/^\s*Настройки\s*$/)"),
        ('hub-chat', hub, "document.querySelector('[data-page=chats]')?.click(); await wait(1200); click(/Открыть|Утренний квиз/)"),
        ('hub-quiz', hub, "click(/Играть в квиз|Классический квиз/)"),
        ('hub-night-city', hub, "click(/Открыть дело/)"),
        ('farm', farm, None),
        ('farm-menu', farm, "document.querySelector('[data-qw-gear]')?.click()"),
        ('farm-forest', farm, "window.__qwOpenFarmTab?.('forest') ?? document.querySelector('[data-tab=forest]')?.click()"),
        # The active trip card (owner's bad example: three glued buttons) appears only after a trip starts.
        ('farm-forest-active', farm, "(window.__qwOpenFarmTab?.('forest') ?? document.querySelector('[data-tab=forest]')?.click()); "
                                                   "await wait(1200); click(/^\\s*(Без игры|Сам, без игры)\\s*$/); await wait(2500)"),
        # Every farm panel with buttons (E11/E12): orders with the neighbours' lane, warehouse, team, workshops, a workshop, lake, catalog,
        # neighbours, the farm menu sheet and a village resident with an errand.
        *[(f'farm-{tab}', farm, f"document.querySelector('#rail [data-tab={tab}]')?.click()")
          for tab in ('orders', 'inventory', 'team', 'production', 'orchard', 'dyeworks', 'lake', 'fields', 'plantations',
                      'cooperative', 'kombinat', 'village', 'neighbors', 'land', 'festival', 'secrets', 'journal')],
        # «Заводская слобода» and «Кооператив» are maps (решение 9): a tap on a place opens its sheet — a line's shift or build,
        # the city's orders; the elevator, the mill, the garage, the members (the dev farm needs the lands:
        # scripts/dev_farm_state.py --level 78 --kombinat built=canning --coop built=elevator,mill,garage).
        *[(f'farm-{tab}-{place}', farm, f"document.querySelector('#rail [data-tab={tab}]')?.click(); await wait(1200); "
                                        f"document.querySelector('.land-map-plate[data-place={place}]')?.click(); await wait(1000)")
          for tab, places in (('kombinat', ('canning', 'dairy', 'station', 'store')), ('cooperative', ('elevator', 'mill', 'garage', 'office')))
          for place in places],
        ('farm-workshop', farm, "document.querySelector('#rail [data-tab=production]')?.click(); await wait(800); "
                                              "document.querySelector('#panel-content .object-card')?.click()"),
        ('farm-expeditions', farm, "document.querySelector('#farm-menu-button')?.click(); await wait(800); "
                                                 "document.querySelector('[data-tab=expeditions]')?.click()"),
        # A far land's sheet: the resident's order and, in a festival, the «События земель» chain (dev farm: dev_farm_state.py --fest).
        ('farm-land-sheet', farm, "document.querySelector('#farm-menu-button')?.click(); await wait(800); "
                                                "document.querySelector('[data-tab=expeditions]')?.click(); await wait(1200); "
                                                "document.querySelector('.lands-plate[data-land=flood_meadows]')?.click(); await wait(1200)"),
        ('farm-catalog', farm, "document.querySelector('#catalog-button')?.click()"),
        # Plantation hectares: harvest, humate, dome and uproot buttons in one card (the dev farm needs hectares: scripts/dev_farm_state.py).
        ('farm-plantations', farm, "document.getElementById('plantations-door')?.click()"),
        ('farm-menu-sheet', farm, "document.querySelector('#farm-menu-button')?.click()"),
        ('farm-village-errand', farm, "document.querySelector('#rail [data-tab=village]')?.click(); await wait(1200); "
                                                    "document.querySelector('[data-village-npc=\"Петух Олег\"]')?.click(); await wait(1500)"),
        # Dialogs and sheets that open on a tap: settings, «где взять», controls help, place doors, a seed card.
        ('farm-settings', farm, "document.querySelector('[data-qw-gear]')?.click(); await wait(600); click(/Настройки фермы/)"),
        ('farm-sources', farm, "document.querySelector('#rail [data-tab=inventory]')?.click(); await wait(900); document.querySelector('button.good')?.click()"),
        ('farm-help', farm, "document.querySelector('[data-qw-gear]')?.click(); await wait(600); click(/^\\s*Управление\\s*$/)"),
        ('farm-lake-door', farm, "document.getElementById('lake-door')?.click()"),
        ('farm-fields-door', farm, "document.getElementById('fields-door')?.click()"),
        ('farm-seedcard', farm, "document.querySelector('.seedbar .seed')?.click()"),
        # A visit to the first neighbour: the «Шалости» card, a gift and the shop (owner's bad example 2026-12-12: the pranks row
        # glued to «Стащить мелочь»). Needs a neighbour on the dev player: `farm_shots.py mischief` makes one.
        ('farm-visit', farm, "document.querySelector('#rail [data-tab=neighbors]')?.click(); await wait(1200); "
                             "click(/^\\s*В гости\\s*$/); await wait(2500)"),
        ('alchemy', base + '/app/alchemy', None),
        ('alchemy-menu', base + '/app/alchemy', "document.querySelector('[data-qw-gear]')?.click()"),
    ]


def sign_in_dev(page, base):
    """Local stand: enter the hub as the synthetic dev player, so every game opens signed in."""
    page.goto(base + '/app', wait_until='load', timeout=30000)
    page.wait_for_timeout(1200)
    page.evaluate("""async () => { const b = [...document.querySelectorAll('button')].find(x => /dev-игрок/.test(x.textContent));
        if (b) { b.click(); await new Promise(r => setTimeout(r, 2500)); } }""")


def run_gaps(pw_browser, base, only=None, width_only=None):
    """``only``: a prefix of the screen names; ``width_only``: one of the widths, so the three can run side by side."""
    c = Checks()
    report = {}
    for width, height in ((320, 640), (390, 844), (1280, 800)):
        if width_only and width != width_only:
            continue
        context = pw_browser.new_context(viewport={'width': width, 'height': height})
        page = context.new_page()
        sign_in_dev(page, base)
        for name, url, setup in gap_scenarios(base):
            if only and not name.startswith(only):
                continue
            try:
                page.goto(url, wait_until='load', timeout=30000)
                page.wait_for_timeout(1500)
                # Local offline stand: enter as the synthetic dev player so the hub shows real sections.
                page.evaluate("""async () => { const b = [...document.querySelectorAll('button')].find(x => /dev-игрок/.test(x.textContent));
                    if (b) { b.click(); await new Promise(r => setTimeout(r, 2000)); } }""")
                if setup:
                    page.evaluate(SETUP_PRELUDE + setup + ' }')
                    page.wait_for_timeout(900)
                if name.startswith('farm') and page.evaluate("document.body.classList.contains('farm-login')"):
                    c.ok(False, f'{name}@{width}: the farm shows its sign-in card, the screen was not checked')
                    continue
                result = page.evaluate(SCANNER, [MIN_GAP, MIN_TAP])
                if width < 768:
                    result['issues'] += page.evaluate(ZONE_SCANNER, [47, 48])
            except Exception as error:  # noqa: BLE001 - report and continue with other screens
                c.ok(False, f'{name}@{width}: could not open ({str(error).splitlines()[0]})')
                continue
            report[f'{name}@{width}'] = result
            for issue in result['issues']:
                if issue['kind'] in ('gap', 'rounded-touch'):
                    detail = f"{issue['a']} ↔ {issue['b']} gap {issue['gap']}px"
                elif issue['kind'] == 'uneven':
                    detail = f"{issue['a']} ≠ {issue['b']} px in one row"
                elif issue['kind'] == 'height':
                    detail = f"{issue['a']} height {issue['height']}px"
                else:
                    detail = f"{issue['a']} at y={issue['y']}px is inside the {issue['kind']} zone"
                c.ok(False, f'{name}@{width}: {issue["kind"]}: {detail}')
            c.ok(True, f'{name}@{width} scanned')
        context.close()
    return c, report


def run_dasha(pw_browser, base, screenshots):
    """Real server-backed Dasha view at phone and desktop widths; only creates a guest session."""
    c = Checks()
    screenshots.mkdir(parents=True, exist_ok=True)
    context = pw_browser.new_context(viewport={'width': 390, 'height': 844})
    page = context.new_page()
    command_posts = []
    page_errors = []
    page.on('pageerror', lambda error: page_errors.append(str(error)))
    page.on('request', lambda request: command_posts.append(request.url) if request.method == 'POST' and '/api/farm/v1/commands' in request.url else None)
    try:
        page.goto(base + '/app', wait_until='load', timeout=30000)
        guest = page.evaluate("""async () => {
            const response = await fetch('/api/guest/start', {method:'POST', credentials:'same-origin', headers:{'X-Guest-CSRF':'1'}});
            return {ok:response.ok, status:response.status};
        }""")
        c.ok(guest['ok'], f'test guest created (HTTP {guest["status"]})')
        if not guest['ok']:
            context.close()
            return c

        for width, height in ((320, 640), (390, 844), (1280, 800)):
            page.set_viewport_size({'width': width, 'height': height})
            try:
                page.goto(base + '/app/farm?identity=guest', wait_until='load', timeout=30000)
                # The farm route hydrates the account before rendering its menu (UI_RULES §6.1): a permanent
                # column on a PC, a bottom sheet behind «Меню» on a phone. Wait for a real navigation target.
                page.wait_for_function("""() => {
                    const visible = n => n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
                    return visible(document.querySelector('#rail [data-tab="village"]')) || visible(document.getElementById('farm-menu-button'));
                }""", timeout=30000)
                direct_village = page.locator('#rail [data-tab="village"]')
                if not direct_village.is_visible():
                    page.locator('#farm-menu-button').click()
                    direct_village.wait_for(state='visible', timeout=10000)
                direct_village.click()
                fox = page.locator('[data-village-npc="Лиса Даша"]').first
                fox.wait_for(state='visible', timeout=15000)
                fox.click()
                play = page.locator('#panel-content [data-open-dasha="true"]')
                play.wait_for(state='visible', timeout=15000)
                play.click()
                view = page.locator('#dasha-game-view')
                view.wait_for(state='visible', timeout=10000)
                page.wait_for_selector('#dasha-game-view .dasha-round-status', state='visible', timeout=10000)

                c.ok(view.is_visible(), f'dasha@{width}: game is a visible in-shell view')
                c.ok(page.locator('[data-qw-gear]').is_visible(), f'dasha@{width}: shell settings menu remains accessible')
                page.locator('[data-qw-gear]').click()
                page.locator('.qw-menu').wait_for(state='visible', timeout=5000)
                menu_open = page.locator('.qw-menu.qw-open').is_visible()
                c.ok(menu_open, f'dasha@{width}: settings menu opens over game')
                if menu_open:
                    # The modal scrim intentionally intercepts pointer events, including
                    # clicks on the gear underneath it. Escape is the shell's supported close action.
                    page.keyboard.press('Escape')
                    page.locator('.qw-menu.qw-open').wait_for(state='hidden', timeout=5000)
                dimensions = page.evaluate("""() => ({
                    viewport: innerWidth,
                    document: document.documentElement.scrollWidth,
                    body: document.body.scrollWidth,
                    view: document.querySelector('#dasha-game-view').scrollWidth,
                    viewClient: document.querySelector('#dasha-game-view').clientWidth
                })""")
                c.ok(dimensions['document'] <= width + 1 and dimensions['body'] <= width + 1 and dimensions['view'] <= dimensions['viewClient'] + 1,
                     f'dasha@{width}: no horizontal overflow ({dimensions})')
                locked = page.locator('#dasha-game-view .dasha-round-status').inner_text()
                c.ok('3 уровня' in locked, f'dasha@{width}: level-locked test guest sees human-readable reason ({locked!r})')
                c.ok(page.locator('#dasha-game-view [data-role="action"]').is_disabled(), f'dasha@{width}: locked guest cannot start a wager')

                if width <= 600:
                    order = page.evaluate("""() => {
                        const view = document.querySelector('#dasha-game-view');
                        const rect = selector => {
                            const r = view.querySelector(selector).getBoundingClientRect();
                            return {top:r.top, bottom:r.bottom};
                        };
                        return {stage:rect('.dasha-stage-card'), side:rect('.dasha-side'),
                            wager:rect('.dasha-wager'), intro:rect('.dasha-intro')};
                    }""")
                    c.ok(order['stage']['top'] < order['side']['top'],
                         f'dasha@{width}: scene precedes the stakes panel ({order})')
                    c.ok(order['wager']['top'] < order['intro']['top'],
                         f'dasha@{width}: stakes panel is first directly below the scene ({order})')

                result = page.evaluate(SCANNER, [MIN_GAP, MIN_TAP])
                if width < 768:
                    result['issues'] += page.evaluate(ZONE_SCANNER, [47, 48])
                report_path = screenshots / f'dasha-{width}.png'
                page.screenshot(path=str(report_path))
                if width <= 600:
                    stakes = page.locator('#dasha-game-view .dasha-wager')
                    stakes.scroll_into_view_if_needed()
                    c.ok(stakes.is_visible() and page.locator('#dasha-game-view .dasha-stakes').is_visible(),
                         f'dasha@{width}: stakes and choices visible in the game scroll area')
                    scrolled = page.evaluate(SCANNER, [MIN_GAP, MIN_TAP])
                    scrolled['issues'] += page.evaluate(ZONE_SCANNER, [47, 48])
                    result['issues'] += scrolled['issues']
                    stakes_report = screenshots / f'dasha-{width}-stakes.png'
                    page.screenshot(path=str(stakes_report))
                for issue in result['issues']:
                    if issue['kind'] == 'gap':
                        detail = f'{issue["a"]} ↔ {issue["b"]} gap {issue["gap"]}px'
                    elif issue['kind'] == 'height':
                        detail = f'{issue["a"]} height {issue["height"]}px'
                    else:
                        detail = f'{issue["a"]} at y={issue["y"]}px is inside {issue["kind"]} zone'
                    c.ok(False, f'dasha@{width}: {issue["kind"]}: {detail}')
                c.ok(True, f'dasha@{width}: button gaps/tap targets scanned; screenshots {report_path}' +
                     (f' and {stakes_report}' if width <= 600 else ''))
            except Exception as error:  # noqa: BLE001 - report each viewport independently
                diagnostic = screenshots / f'dasha-{width}-failure.txt'
                body = ''
                try:
                    body = page.locator('body').inner_text(timeout=3000)[:2000]
                except Exception as body_error:  # noqa: BLE001 - retain the original failure
                    body = f'<unable to read page body: {body_error}>'
                try:
                    page.screenshot(path=str(screenshots / f'dasha-{width}-failure.png'), full_page=True, timeout=10000)
                except Exception as screenshot_error:  # noqa: BLE001 - diagnostic capture is best effort
                    body += f'\n<screenshot failed: {screenshot_error}>'
                diagnostic.write_text(
                    f'width={width}\nerror:\n{error}\n\nbody (first 2000 chars):\n{body}\n\n'
                    f'page errors:\n{page_errors}\ncommand posts:\n{command_posts}\n',
                    encoding='utf-8',
                )
                c.ok(False, f'dasha@{width}: scenario failed; full diagnostics {diagnostic}')
        c.ok(not command_posts, f'no farm command or wager was submitted ({command_posts})')
        c.ok(not page_errors, f'no browser page errors ({page_errors})')
    finally:
        context.close()
    return c


ERRORS_ROUTE = r'/problem-reports/errors'
MANUAL_ROUTE = r'/problem-reports(\?|$)'


def run_errors(pw_browser):
    """Automatic error reports: capture, noise filter, dedup, rate limits, sanitising, breadcrumbs, soft toast, manual attach."""
    import re
    from playwright.sync_api import expect
    c = Checks()

    def count_is(locator, n):
        try:
            expect(locator).to_have_count(n, timeout=2000)
            return True
        except AssertionError:
            return False

    def clean_start(page, page_errors):
        c.ok(page.evaluate('QW.errors.last() === null') and not page_errors and page.locator('.qw-toast').count() == 0, f'clean start (errors={page_errors})')

    def diagnose(label, page, page_errors, before):
        if len(c.failures) > before:
            print(f'DIAG {label}: page_errors={page_errors} last={page.evaluate("QW.errors.last()")} toasts={page.locator(".qw-toast").count()}')

    def settle(page, ms):
        page.clock.run_for(ms)
        page.wait_for_timeout(150)  # route callbacks run on the Python side

    def fresh(clock=True, abort=False):
        context = pw_browser.new_context(viewport={'width': 390, 'height': 800})
        page = context.new_page()
        posts, manual, page_errors = [], [], []
        page.on('pageerror', lambda error: page_errors.append(str(error)))
        if abort:
            page.route(re.compile(ERRORS_ROUTE), lambda r: (posts.append(r.request.post_data), r.abort()))
        else:
            page.route(re.compile(ERRORS_ROUTE), lambda r: (posts.append(r.request.post_data), r.fulfill(status=202, content_type='application/json', body='{"accepted": true, "report_id": 7, "new": true}')))
        page.route(re.compile(MANUAL_ROUTE), lambda r: (manual.append(r.request.post_data), r.fulfill(status=201, content_type='application/json', body='{"report_id": 9, "number": 9}')) if r.request.method == 'POST'
                   else r.fulfill(status=404, content_type='application/json', body='{}'))
        if clock:
            page.clock.install(time=1_700_000_000_000)
        harness(page, '?tg=none')
        if clock:
            page.clock.pause_at(1_700_000_001_000)  # install() alone lets time flow; pause it so every run_for is deterministic
        page.evaluate("QW.boot({mode:'hub'}); QW.header.mountGear(document.getElementById('head'))")
        return context, page, posts, manual, page_errors

    fire = """(i) => window.dispatchEvent(new ErrorEvent('error', {message: 'Uncaught TypeError: boom ' + i, filename: location.href.split('#')[0] + '?q=1#h', lineno: 10 + i, colno: 3,
        error: Object.assign(new TypeError('boom ' + i), {stack: 'TypeError: boom ' + i + '\\n    at f (' + location.href + '?a=1#b:' + (10 + i) + ':3)'})}))"""

    # --- capture, noise, dedup, resource errors ---
    context, page, posts, manual, page_errors = fresh()
    page.evaluate(fire, 1)
    settle(page, 50)
    c.ok(len(posts) == 1, f'an error event is reported once, got {len(posts)}')
    body = json.loads(posts[0]) if posts else {'error': {'source': '?', 'message': ''}}
    c.ok(body['error'].get('type') == 'error' and body['error']['message'].startswith('TypeError: boom'), 'error record has type and message')
    c.ok('?' not in body['error']['source'] and '#' not in body['error']['source'], 'source is a path without query and hash')
    c.ok(bool(posts) and '?a=1' not in posts[0] and '#b' not in posts[0], 'stack URLs lose query and hash')
    c.ok(bool(re.fullmatch(r'[0-9a-f-]{36}', body.get('request_id', ''))), 'request_id is a uuid')
    page.evaluate(fire, 1)
    settle(page, 4000)
    c.ok(len(posts) == 1, 'the same fingerprint is sent once per page load')
    page.evaluate("window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection', {promise: Promise.resolve(), reason: new Error('rej 1')}))")
    settle(page, 3100)
    c.ok(len(posts) == 2 and json.loads(posts[1])['error']['type'] == 'unhandledrejection', 'unhandledrejection is reported')
    page.evaluate("window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection', {promise: Promise.resolve(), reason: 'plain string reason'}))")
    settle(page, 3100)
    c.ok('plain string reason' in posts[-1], 'a non-Error rejection reason becomes its string')
    n = len(posts)
    page.evaluate("window.dispatchEvent(new ErrorEvent('error', {message: 'ResizeObserver loop completed with undelivered notifications.', filename: location.href, lineno: 1}))")
    page.evaluate("window.dispatchEvent(new ErrorEvent('error', {message: 'Script error.'}))")
    page.evaluate("window.dispatchEvent(new ErrorEvent('error', {message: 'ext fail', filename: 'chrome-extension://abc/x.js', lineno: 4}))")
    page.evaluate("const i = document.createElement('img'); i.src = 'missing-image.png'; document.body.append(i)")
    settle(page, 4000)
    c.ok(len(posts) == n, 'noise (ResizeObserver, Script error., extensions) and resource errors are ignored')
    page.evaluate("(() => { const s = document.createElement('script'); s.textContent = \"throw new Error('real thrown 77')\"; document.head.append(s); Promise.reject(new Error('real rejected 88')); })()")
    settle(page, 7000)
    texts = ' '.join(posts[n:])
    c.ok('real thrown' in texts and 'real rejected' in texts, 'real browser errors and rejections are captured')
    context.close()

    # --- rate limits: 1 per 3 s, 5 per load, queue is bounded ---
    context, page, posts, manual, page_errors = fresh()
    for i in range(20, 30):
        page.evaluate(fire, i * 1000)
    settle(page, 10)
    c.ok(len(posts) == 1, f'first error goes out at once and the rest wait (3 s gap), got {len(posts)}')
    for expected in (2, 3, 4, 5):
        settle(page, 3100)
        c.ok(len(posts) == expected, f'one more error per 3 s: expected {expected}, got {len(posts)}')
    settle(page, 20000)
    page.evaluate(fire, 99000)
    settle(page, 5000)
    c.ok(len(posts) == 5, f'at most 5 reports per page load, got {len(posts)}')
    context.close()

    # --- no recursion when the endpoint fails ---
    context, page, posts, manual, page_errors = fresh(abort=True)
    page.evaluate(fire, 5)
    settle(page, 8000)
    c.ok(len(posts) == 1 and not page_errors, f'a failing endpoint causes neither retries nor page errors (posts={len(posts)}, errors={page_errors})')
    context.close()

    # --- sanitising ---
    context, page, posts, manual, page_errors = fresh()
    page.evaluate("""() => { const dirty = 'bad https://x.example/a.js?token=SECRET1#frag tgWebAppData=query_id%3DAAA&user=%7B%22id%22%3A1%7D hash=deadbeef auth_date=1700000 '
            + 'ivan@example.com +7 912 345 67 89 Bearer abc.def.ghi ' + 'A'.repeat(48);
        window.dispatchEvent(new ErrorEvent('error', {message: dirty, filename: 'https://cdn.example/app.js?x=1#y', lineno: 3,
            error: Object.assign(new Error(dirty), {stack: 'Error: ' + dirty + '\\n at q (https://cdn.example/app.js?x=1#y:3:1)'})})); }""")
    settle(page, 50)
    dirty = posts[0] if posts else ''
    c.ok(bool(dirty), 'the sanitising probe was sent')
    for needle in ('SECRET1', '#frag', 'tgWebAppData', 'user=%7B', 'hash=deadbeef', 'auth_date', 'ivan@example', '912 345', 'abc.def.ghi', 'AAAAAAAAAAAAAAAA', '?x=1', '#y'):
        c.ok(needle not in dirty, f'sanitised: {needle!r} is not sent')
    c.ok(bool(dirty) and json.loads(dirty)['error']['source'] == 'cdn.example/app.js', 'a foreign source keeps host and path only')
    context.close()

    # --- breadcrumbs: identifiers only ---
    context, page, posts, manual, page_errors = fresh()
    page.evaluate("""() => { const b = document.createElement('button'); b.className = 'plain big'; b.textContent = 'Иван Петров'; b.value = 'secret-value'; document.getElementById('main').append(b);
        const d = document.createElement('button'); d.dataset.qwItem = 'sound'; d.textContent = 'Звук'; document.getElementById('main').append(d); }""")
    page.click('button.plain')
    page.click('[data-qw-item=sound]')
    crumbs = page.evaluate('QW.errors.crumbs()')
    c.ok(crumbs[-2]['target'] == 'button.plain' and crumbs[-1]['target'] == 'sound', f'crumb targets are ids or tag.class, got {crumbs[-2:]}')
    c.ok('Иван' not in json.dumps(crumbs, ensure_ascii=False) and 'secret-value' not in json.dumps(crumbs), 'crumbs never contain text or values')
    for _ in range(14):
        page.click('button.plain')
    page.evaluate("document.querySelector('[data-qw-gear]').click()")
    page.evaluate("QW.menu.close(); QW.nav.push({id:'screen-x'}); QW.nav.pop('screen-x')")
    crumbs = page.evaluate('QW.errors.crumbs()')
    kinds = {x['kind'] for x in crumbs}
    c.ok(len(crumbs) == 10, f'the ring keeps 10 crumbs, got {len(crumbs)}')
    c.ok({'menu', 'nav'} <= kinds, f'menu and nav steps are recorded, got {kinds}')
    page.evaluate(fire, 3)
    settle(page, 50)
    sent = json.loads(posts[0])
    c.ok(len(sent['breadcrumbs']) == 10 and all(re.fullmatch(r'[A-Za-z0-9_.:#/-]{1,60}', x['target']) and isinstance(x['t'], int) for x in sent['breadcrumbs']), 'sent crumbs are 10 whitelisted ids with integer t')
    c.ok('Иван' not in posts[0], 'no button text in the request')
    context.close()

    # --- soft toast ---
    context, page, posts, manual, page_errors = fresh()
    before = len(c.failures)
    clean_start(page, page_errors)
    page.evaluate(fire, 1)
    c.ok(count_is(page.locator('.qw-toast[role=status]'), 1), 'a toast appears after the first error')
    c.ok(page.evaluate("!document.querySelector('.qw-toast').hasAttribute('aria-modal') && !document.querySelector('.qw-menu-scrim')"), 'the toast is not modal')
    c.ok(page.evaluate("[...document.querySelectorAll('.qw-toast button')].every(b => b.getBoundingClientRect().height >= 44)"), 'toast buttons are 44px tall')
    page.evaluate(fire, 2)
    c.ok(count_is(page.locator('.qw-toast'), 1), 'no second toast while one is shown')
    page.click('.qw-toast-close')
    c.ok(count_is(page.locator('.qw-toast'), 0), '✕ closes the toast')
    page.evaluate(fire, 3)
    c.ok(count_is(page.locator('.qw-toast'), 0), 'the toast is not shown again within 5 minutes')
    diagnose('toast', page, page_errors, before)
    context.close()

    context, page, posts, manual, page_errors = fresh()
    page.evaluate(fire, 1)
    settle(page, 10100)
    c.ok(count_is(page.locator('.qw-toast'), 0), 'the toast disappears after 10 s')
    context.close()

    context, page, posts, manual, page_errors = fresh()
    page.evaluate("document.querySelector('[data-qw-gear]').click()")
    page.evaluate(fire, 1)
    c.ok(count_is(page.locator('.qw-toast'), 0), 'no toast while the menu is open')
    context.close()

    # --- «Сообщить» opens the form with last_error attached and visible ---
    context, page, posts, manual, page_errors = fresh()
    before = len(c.failures)
    clean_start(page, page_errors)
    page.evaluate(fire, 1)
    settle(page, 50)
    expect(page.locator('.qw-toast-send')).to_have_count(1, timeout=3000)
    page.click('.qw-toast-send')
    c.ok(page.evaluate('QW.report.isOpen()') and count_is(page.locator('.qw-toast'), 0), '«Сообщить» closes the toast and opens the report form')
    page.click('.qw-report summary')
    c.ok('Последняя ошибка' in (page.text_content('.qw-report-list') or '') and 'boom 1' in (page.text_content('.qw-report-list') or ''), 'the last error is visible in «Что приложится»')
    page.fill('.qw-report-text', 'ошибка после нажатия')
    page.click('.qw-report-foot .qw-btn')
    page.wait_for_timeout(500)
    context_sent = json.loads(manual[0])['context'] if manual else {}
    last_error = context_sent.get('last_error', {})
    c.ok(last_error.get('message', '').startswith('TypeError: boom 1') and last_error.get('report_id') == 7 and last_error.get('line') == 11, f'manual report carries last_error with the auto report id, got {last_error}')
    diagnose('attach', page, page_errors, before)
    context.close()

    # --- URL clean-up keeps :line:col; huge input stays fast; spent budget stays cheap ---
    context, page, posts, manual, page_errors = fresh()
    page.evaluate("""() => { const stack = 'TypeError: t\\n at a (https://h.example/x.js?v=1:10:5)\\n at b (https://h.example/page#tgWebAppData=query_id%3DSECRETX&user=%7B1%7D:3:7)\\n    fn@https://h.example/y.js?v=1:20:9\\n at c (https://h.example/z.js:4:2)';
        window.dispatchEvent(new ErrorEvent('error', {message: 'TypeError: t', filename: 'https://h.example/x.js?v=1', lineno: 10, error: Object.assign(new TypeError('t'), {stack})})); }""")
    settle(page, 50)
    stack = json.loads(posts[0])['error']['stack'] if posts else ''
    for needle in ('x.js:10:5', 'page:3:7', 'y.js:20:9', 'z.js:4:2'):
        c.ok(needle in stack, f'stack keeps line and column: {needle!r} in {stack!r}')
    c.ok('SECRETX' not in stack and '?v=1' not in stack and 'tgWebAppData' not in stack, 'the secret hash and the query are gone from the stack')
    context.close()

    context, page, posts, manual, page_errors = fresh()
    started = page.evaluate("""() => { const big = 'a'.repeat(100000) + '@' + 'b'.repeat(100000); const t = performance.now();
        window.dispatchEvent(new ErrorEvent('error', {message: big, filename: location.href, lineno: 1, error: new Error(big)})); return performance.now() - t; }""")
    settle(page, 50)
    c.ok(started < 1000, f'a 200 KB message is handled quickly, took {started:.0f} ms')
    c.ok(bool(posts) and len(posts[0]) < 16000, 'the 200 KB message is cut to a small request')
    context.close()

    context, page, posts, manual, page_errors = fresh()
    for i in range(1, 30):
        page.evaluate(fire, i * 1000)
    settle(page, 20000)
    c.ok(len(posts) == 5, f'budget caps sending at 5, got {len(posts)}')
    c.ok(page.evaluate('QW.errors.last().message').startswith('TypeError: boom'), 'last() still follows later errors once the budget is spent')
    context.close()

    context, page, posts, manual, page_errors = fresh()
    c.ok(page.evaluate("""() => { const body = document.body; body.remove(); let ok = true;
        try { window.dispatchEvent(new ErrorEvent('error', {message: 'early failure', filename: location.href, lineno: 2, error: new Error('early failure')})); } catch { ok = false; }
        document.documentElement.append(body); return ok && QW.errors.last()?.message === 'Error: early failure'; }"""), 'an error before <body> exists does not throw and is recorded')
    settle(page, 50)
    c.ok(len(posts) == 1 and not page_errors, f'the early error is still sent (posts={len(posts)}, errors={page_errors})')
    context.close()

    # --- public API ---
    context, page, posts, manual, page_errors = fresh()
    c.ok(page.evaluate("typeof QW.errors.capture === 'function' && typeof QW.errors.last === 'function' && typeof QW.errors.crumb === 'function' && QW.errors.last() === null"), 'QW.errors has capture, last and crumb')
    page.evaluate("QW.errors.capture(new RangeError('manual capture'))")
    settle(page, 50)
    c.ok(page.evaluate("QW.errors.last().message") == 'RangeError: manual capture' and len(posts) == 1, 'QW.errors.capture reports a game-side error')
    context.close()
    return c


def run_disabled_buttons(pw_browser):
    checks = Checks()
    page = pw_browser.new_page()
    shared = ('web/shell/qw-tokens.css', 'web/shell/qw-shell.css')
    hub = 'web/mini_client/styles.css'
    worlds = (
        ('hub', 'data-theme', ('light', 'dark'), (hub,), '<button class="primary" disabled>Blocked</button>'),
        ('farm', 'data-farm-theme', ('day', 'night'), ('qw_farm/static/style.css',),
         '<button class="catalog-card" disabled>Blocked catalog card</button>'),
        ('nc qw-mode-game', 'data-theme', ('dark',), (hub, 'web/mini_client/night-city.css'), ''),
        ('alchemy', 'data-theme', ('dark',), ('minigames/alchemia-1.0/style.css',), ''),
    )
    for world, attribute, themes, sheets, extra in worlds:
        for theme in themes:
            for contrast in ('0', '1'):
                page.set_content(f'''<!doctype html><html class="{world}" {attribute}="{theme}" data-qw-contrast="{contrast}">
                    <body><section class="card">
                    <button class="qw-btn primary">Available</button>
                    <button class="qw-btn primary" disabled>Blocked</button>
                    <button class="qw-btn primary" aria-disabled="true">Blocked via ARIA</button>
                    <div class="qw-btn-group"><button aria-pressed="true" disabled>Blocked selected segment</button></div>
                    {extra}</section></body></html>''')
                for path in (*shared, *sheets):
                    page.add_style_tag(content=(ROOT / path).read_text(encoding='utf-8'))
                page.add_style_tag(content='button {transition:none!important}')
                available, native, aria, segment, *legacy = page.locator('button').evaluate_all('''buttons => buttons.map(b => {
                    const s = getComputedStyle(b);
                    return [s.backgroundColor, s.backgroundImage, s.color, s.opacity, s.borderTopStyle, s.outlineStyle, s.boxShadow];
                })''')
                label = f'{world}/{theme}/contrast={contrast}'
                checks.ok(native == aria and native[:2] != available[:2] and native[3:5] == ['1', 'dashed'] and native[6] == 'none',
                          f'{label}: neutral primary for either disabled attribute (active={available}, native={native}, aria={aria})')
                checks.ok(segment[:2] != available[:2] and segment[3] == '1' and segment[5] == 'dashed',
                          f'{label}: selected disabled segment has a dashed outline')
                if legacy:
                    checks.ok(legacy[0][3:5] == ['1', 'dashed'], f'{label}: legacy button has a dashed border')

    admin_css = ROOT / 'web/static/css'
    for scope, variant, files in (
        ('login-card', '', ('quiz-brand.css', 'admin-auth.css')),
        ('pg-admin', 'btn btn-primary', ('style.css', 'components.css', 'quiz-brand.css', 'postgres-admin.css')),
    ):
        page.set_content(f'''<!doctype html><html data-admin-theme="night"><body class="{scope}">
            <button class="{variant}">Available</button><button class="{variant}" disabled>Blocked</button></body></html>''')
        for path in files:
            page.add_style_tag(content=(admin_css / path).read_text(encoding='utf-8'))
        page.add_style_tag(content='button {transition:none!important}')
        available = page.locator('button').first
        blocked = page.locator('button').last
        get_style = '''b => { const s = getComputedStyle(b); return [s.backgroundColor, s.borderTopStyle, s.outlineStyle, s.transform]; }'''
        initial = blocked.evaluate(get_style)
        blocked.hover()
        checks.ok(initial == blocked.evaluate(get_style) and initial[0] != available.evaluate(get_style)[0]
                  and 'dashed' in initial[1:], f'{scope}: disabled button stays neutral on hover')
    page.close()
    return checks


# Visible enabled buttons of the open screen, by their centre. A button that slides out from under the pointer on hover flickers:
# the global `button:hover` lift sets `transform` and so replaces a centring `transform:translate(-50%,…)` (far-lands plates,
# 2026-12-18). Only a computer has hover, so the scan runs at 1280 px over every screen of `gaps`.
HOVER_TARGETS = r"""() => [...document.querySelectorAll('button')].filter(b => {
    if (b.disabled || b.closest('[hidden],[inert]')) return false;
    const r = b.getBoundingClientRect(), s = getComputedStyle(b);
    if (r.width < 4 || r.height < 4 || s.visibility === 'hidden' || +s.opacity === 0 || s.pointerEvents === 'none') return false;
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;
    const top = document.elementFromPoint(x, y);
    return top && b.contains(top);
}).map((b, i) => { b.dataset.qwHover = i; const r = b.getBoundingClientRect();
    return {i, x: r.left + r.width / 2, y: r.top + r.height / 2, name: (b.getAttribute('aria-label') || b.textContent || b.className).trim().replace(/\s+/g, ' ').slice(0, 50)}; })"""
HOVER_PROBE = r"""([i, x, y]) => { const b = document.querySelector(`[data-qw-hover="${i}"]`); if (!b) return null;
    const r = b.getBoundingClientRect(), top = document.elementFromPoint(x, y);
    return {dx: Math.round(r.left + r.width / 2 - x), dy: Math.round(r.top + r.height / 2 - y), under: Boolean(top && b.contains(top))}; }"""
def run_hover(pw_browser, base, only=None):
    c = Checks()
    context = pw_browser.new_context(viewport={'width': 1280, 'height': 800})
    page = context.new_page()
    sign_in_dev(page, base)
    for name, url, setup in gap_scenarios(base):
        if only and not name.startswith(only):
            continue
        try:
            page.goto(url, wait_until='load', timeout=30000)
            page.wait_for_timeout(1500)
            if setup:
                page.evaluate(SETUP_PRELUDE + setup + ' }')
                page.wait_for_timeout(1500)
        except Exception as error:  # noqa: BLE001 - report and continue with other screens
            c.ok(False, f'{name}: could not open ({str(error).splitlines()[0]})')
            continue
        if name.startswith('farm') and page.evaluate("document.body.classList.contains('farm-login')"):
            c.ok(False, f'{name}: the farm shows its sign-in card, the screen was not checked')
            continue
        targets = page.evaluate(HOVER_TARGETS)
        moved = walking = 0
        for t in targets:
            # Residents walk and carts drive: a button that moves with the pointer away is animated, not hover-broken.
            page.wait_for_timeout(220)
            still = page.evaluate(HOVER_PROBE, [t['i'], t['x'], t['y']])
            if still and (abs(still['dx']) > 1 or abs(still['dy']) > 1):
                walking += 1
                continue
            page.mouse.move(t['x'], t['y'])
            page.wait_for_timeout(220)  # past the 0.15 s button transition
            probe = page.evaluate(HOVER_PROBE, [t['i'], t['x'], t['y']])
            if probe and (abs(probe['dx']) > 3 or abs(probe['dy']) > 3 or not probe['under']):
                moved += 1
                c.ok(False, f"{name}: «{t['name']}» moves {probe['dx']},{probe['dy']} px on hover"
                            f"{'' if probe['under'] else ' and leaves the pointer'}")
        page.mouse.move(1, 1)
        c.ok(len(targets) > walking, f'{name}: {len(targets) - walking} buttons hovered, {walking} moving on their own skipped')
        if not moved:
            c.ok(True, f'{name}: no button moves on hover')
    context.close()
    return c


def main(argv):
    command = argv[1] if len(argv) > 1 else 'nav'
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print('FAIL: python playwright is not installed' if command == 'dasha' else 'SKIP: python playwright is not installed')
        return 1 if command == 'dasha' else 0
    with sync_playwright() as playwright:
        pw_browser = browser(playwright)
        if pw_browser is None:
            print('FAIL: no Chromium, Edge or Chrome for Playwright' if command == 'dasha' else 'SKIP: no Chromium, Edge or Chrome for Playwright')
            return 1 if command == 'dasha' else 0
        try:
            if command == 'nav':
                checks = run_nav(pw_browser)
            elif command == 'errors':
                checks = run_errors(pw_browser)
            elif command == 'startup':
                base = argv[argv.index('--base') + 1].rstrip('/') if '--base' in argv else None
                if not base:
                    print('SKIP: startup needs --base URL of a running app')
                    return 0
                checks = run_startup(pw_browser, base)
            elif command == 'gaps-selftest':
                checks = run_gaps_selftest(pw_browser)
            elif command == 'disabled-buttons':
                checks = run_disabled_buttons(pw_browser)
            elif command == 'gaps':
                base = argv[argv.index('--base') + 1].rstrip('/') if '--base' in argv else None
                if not base:
                    print('SKIP: gaps needs --base URL of a running app')
                    return 0
                only = argv[argv.index('--only') + 1] if '--only' in argv else None
                checks, report = run_gaps(pw_browser, base, only, int(argv[argv.index('--width') + 1]) if '--width' in argv else None)
                if '--json' in argv:
                    print(json.dumps(report, ensure_ascii=False))
            elif command == 'hover':
                base = argv[argv.index('--base') + 1].rstrip('/') if '--base' in argv else None
                if not base:
                    print('SKIP: hover needs --base URL of a running app')
                    return 0
                checks = run_hover(pw_browser, base, argv[argv.index('--only') + 1] if '--only' in argv else None)
            elif command == 'dasha':
                base = argv[argv.index('--base') + 1].rstrip('/') if '--base' in argv else None
                if not base:
                    print('FAIL: dasha needs --base URL of a running app')
                    return 1
                screenshots = Path(argv[argv.index('--screenshots') + 1]) if '--screenshots' in argv else ROOT / '.local' / 'dasha-integration-20261020' / 'ui'
                checks = run_dasha(pw_browser, base, screenshots)
            else:
                print(f'unknown command {command}')
                return 2
        finally:
            pw_browser.close()
    for failure in checks.failures:
        print('FAIL:', failure)
    print(f'{command}: {checks.passed} passed, {len(checks.failures)} failed')
    return 1 if checks.failures else 0


if __name__ == '__main__':
    reconfigure = getattr(sys.stdout, 'reconfigure', None)
    if reconfigure:  # a Russian Windows console is cp1251: messages with «↔» or «≥» must not crash the report
        reconfigure(encoding='utf-8', errors='replace')
    sys.exit(main(sys.argv))
