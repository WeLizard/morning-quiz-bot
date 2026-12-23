"""Voices of the cases: who of the heroes and how the host speak in the live talk (``content/night_city/*.voices.json``).

The file stands beside the case and is not part of its hash: words may be edited without a new version of the case.
A case without a file, or with a broken one, simply has no live talk.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path

from domain.night_case_talk import check_voices

logger = logging.getLogger(__name__)
CONTENT = Path(__file__).resolve().parents[1] / 'content' / 'night_city'
_LOADED: dict[tuple[str, str], dict | None] = {}


def voices_of(case, *, folder: Path = CONTENT) -> dict | None:
    """Voices of a compiled case, checked against it once per process."""
    key = (str(folder), case.content_hash)
    if key not in _LOADED:
        _LOADED[key] = _load(case, folder)
    return _LOADED[key]


def _load(case, folder: Path) -> dict | None:
    for path in sorted(folder.glob('*.voices.json')):
        try:
            doc = json.loads(path.read_text(encoding='utf-8'))
            if doc.get('case_id') == case.case_id:
                return check_voices(doc, case.document())
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
            logger.error('Voices file %s is not usable: %s', path.name, error)
    return None
