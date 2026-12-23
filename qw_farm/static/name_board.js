/* A farm's name on a board drawn by the art generators: the stall's plate, the verst post, the New Year signs of the village.
   The art leaves the board blank; its manifest says where the name goes: {at: [x, y], width, size, slope} in the art's units. */

/** The name as a board carries it: without «Ферма», at most twelve letters. */
export function boardName(raw) {
  const name = String(raw || '').replace(/^Ферма\s+/i, '').trim() || 'Ферма', letters = Array.from(name);
  return letters.length > 12 ? letters.slice(0, 11).join('') + '…' : name;
}

/** Writes the name on the board inside ``svg`` (one text per svg; an empty name takes it away). A long name gets smaller letters. */
export function writeBoard(svg, spec, raw) {
  let text = svg?.querySelector?.('[data-name-board]');
  if (!raw || !spec) { text?.remove(); return; }
  if (!svg?.append) return;
  const name = boardName(raw);
  if (!text) { text = document.createElementNS('http://www.w3.org/2000/svg', 'text'); text.dataset.nameBoard = ''; svg.append(text); }
  if (text.textContent === name) return;
  const size = Math.min(spec.size, spec.width / (Array.from(name).length * .62));
  const put = (key, value) => text.setAttribute(key, String(value));
  put('transform', `matrix(1 ${(+spec.slope).toFixed(4)} 0 1 ${(+spec.at[0]).toFixed(2)} ${(+spec.at[1]).toFixed(2)})`);
  put('y', (size * .35).toFixed(2)); put('text-anchor', 'middle'); put('font-size', size.toFixed(2)); put('font-weight', 700);
  put('font-family', 'system-ui,"Segoe UI",sans-serif'); put('fill', '#5b4630');
  text.textContent = name;
}
