"""«Кооператив», stage 1 preview (docs/tasks/FARM_COOPERATIVE.md): the coop land with the elevator, the flour mill and the
garage with the truck, next to the farm's barn, mill and garage; art in coop_preview.js, drawn with the farm's builders.

    python scripts/art/village/preview_coop.py

Writes .local/coop-preview/: day.png, night.png (farm left, coop land right), stages.png (the elevator as a pit, a frame and
built) and close-ups *_zoom.png at 2x. Nothing in the game changes; the art goes in only after the owner approves it.
"""
from __future__ import annotations

import harness

OUT = harness.ROOT / '.local' / 'coop-preview'


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, png in harness.run('coop_preview.js', {}, viewport=(1500, 820)).items():
        (OUT / f'{name}.png').write_bytes(png)
        print(OUT / f'{name}.png')


if __name__ == '__main__':
    main()
