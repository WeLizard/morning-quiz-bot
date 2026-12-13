// The New Year winter clothes of the village residents (winter_residents.js) as SVG overlays for the game:
// {resident's game name: markup inside an <svg> of the resident's viewBox -18 -50 36 54}.
// Written into qw_farm/static/winter_outfits.js by build_winter_clothes.py.
import {overlaySvg} from './feather_shop.js';
import {WINTER, WINTER_NAMES} from './winter_residents.js';

export function render() {
  return Object.fromEntries(Object.entries(WINTER).map(([key, draw]) => [WINTER_NAMES[key], overlaySvg(`fw${key}`, draw)]));
}
