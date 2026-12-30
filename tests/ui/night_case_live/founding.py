"""The way of a founder on the live stand (see app.py): hub -> world -> case -> how often the actions come -> the company; then the guide.

    python tests/ui/night_case_live/founding.py      # frames in runs/founding/frames
"""
import re
import shutil
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stand  # noqa: E402
from driver import Player, launch, snap  # noqa: E402

PACES = {'Утром и вечером': 2, 'Утром, днём и вечером': 3, 'Четыре раза в день': 4}


def main():
    run = stand.HOME / 'runs' / 'founding'
    shutil.rmtree(run, ignore_errors=True)
    frames = run / 'frames'
    with sync_playwright() as p:
        browser = launch(p)
        player = Player(browser, 'p01', run, 'Алиса', 'f')
        player.guest()
        player.open('/app')
        page = player.page
        player.click('Открыть дело')
        page.get_by_role('button', name='Новое дело').wait_for(timeout=20000)
        player.click('Новое дело')
        page.get_by_role('button', name=re.compile('^Дальше')).click()
        paces = page.locator('.ncase-pace')
        paces.first.wait_for()
        chosen = page.locator('.ncase-pace[aria-pressed="true"]')
        assert [row.split('\n')[0] for row in paces.all_inner_texts()] == list(PACES), paces.all_inner_texts()
        assert chosen.inner_text().startswith('Утром, днём и вечером'), 'three times a day unless the founder chooses otherwise'
        issues = snap(page, frames, 'case')
        page.get_by_label('Название компании').fill('Стол робота')
        for name, times in PACES.items():
            paces.filter(has_text=re.compile(f'^{name}')).click()
            assert chosen.count() == 1 and chosen.inner_text().startswith(name), chosen.all_inner_texts()
            assert len(re.findall(r'\d\d:\d\d', chosen.inner_text())) == times, chosen.inner_text()
        assert page.get_by_label('Название компании').input_value() == 'Стол робота', 'another pace keeps the typed name'
        page.get_by_role('button', name='Собрать компанию').click()
        told = page.get_by_text('Когда приходят действия').first
        told.wait_for(timeout=20000)
        issues.update(snap(page, frames, 'lobby'))
        text = page.locator('.nc-panel, .nc-card').filter(has=page.get_by_text('Когда приходят действия')).last.inner_text()
        assert len(set(re.findall(r'\d\d:\d\d', text))) >= 4, text
        page.get_by_role('button', name=re.compile(r'Как играть|^\?$')).first.click()
        for chapter in page.locator('.nc-guide .chapters button').all():
            chapter.click()
            page.wait_for_timeout(500)
            page.screenshot(path=str(frames / f'guide_{chapter.inner_text().split(chr(10))[-1].strip()}.png'))
        assert not any(issues.values()), issues
        browser.close()
    print('founding: the case opens with every pace, the company is told when the actions come')


if __name__ == '__main__':
    main()
