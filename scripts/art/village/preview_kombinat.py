"""«Комбинат», stage 1 preview (docs/tasks/FARM_KOMBINAT.md): the factory outskirts with the canning and dairy combines, the
textile factory, the rail spur with the wagon and the truck, next to the farm's barn, mill and garage; art in kombinat_preview.js, drawn with the farm's builders.

    python scripts/art/village/preview_kombinat.py

Writes .local/kombinat-preview/: day.png, night.png (farm left, the outskirts right), stages.png (the pit, then разряд 1, 2 and 3)
and close-ups *_zoom.png at 2x. Nothing in the game changes; the art goes in only after the owner approves it.
"""
from __future__ import annotations

import harness

OUT = harness.ROOT / '.local' / 'kombinat-preview'


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, png in harness.run('kombinat_preview.js', {}, viewport=(1500, 820)).items():
        (OUT / f'{name}.png').write_bytes(png)
        print(OUT / f'{name}.png')


if __name__ == '__main__':
    main()
