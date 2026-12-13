// «Призвания» (docs/tasks/FARM_CALLINGS.md): the nine calling emblems, drawn like the residents' portraits in icons.svg —
// a tinted round plate (r 19 in a 40×40 box) and flat shapes without outlines. Each value is the inside of an <svg viewBox="0 0 40 40">.
export const CALLING_EMBLEMS = {
 // Селекционер: a sprout whose bud is half one sort, half another, with a pollen dot carried between them.
 breeder: `<circle cx="20" cy="20" r="19" fill="#e4eed6"/>
<ellipse cx="20" cy="33" rx="10" ry="2.6" fill="#c9d8b4"/>
<path d="M20 33V17" stroke="#5f8a4e" stroke-width="2.2" stroke-linecap="round"/>
<path d="M20 27C14 27 10 23 10 19c5 0 9 3 10 8Z" fill="#79a85f"/>
<path d="M20 24c5 0 9-3 9-8-5 0-9 3-9 8Z" fill="#8fbd6f"/>
<path d="M20 27c-3-2-6-5-7-8" stroke="#5f8a4e" stroke-width=".9" fill="none" stroke-linecap="round"/>
<path d="M20 17c-5 0-7-4-6-9 3 0 6 2 6 6Z" fill="#e58aa0"/>
<path d="M20 17c5 0 7-4 6-9-3 0-6 2-6 6Z" fill="#f0c95a"/>
<path d="M20 17c-2-3-2-7 0-10 2 3 2 7 0 10Z" fill="#f6e7b0"/>
<circle cx="30.5" cy="10" r="1.6" fill="#f0c95a"/><circle cx="33" cy="13.2" r="1" fill="#f0c95a"/><circle cx="9.5" cy="11" r="1.2" fill="#e58aa0"/>`,
 // Заводчик: a cow's head wearing the show rosette.
 rancher: `<circle cx="20" cy="20" r="19" fill="#f1e7d6"/>
<path d="M9 13c-3-1-5-4-4-6 3 0 5 2 7 4Z" fill="#e9dcc0"/><path d="M31 13c3-1 5-4 4-6-3 0-5 2-7 4Z" fill="#e9dcc0"/>
<ellipse cx="9" cy="17" rx="4.4" ry="2.6" fill="#d9c7a8"/><ellipse cx="31" cy="17" rx="4.4" ry="2.6" fill="#d9c7a8"/>
<path d="M11 16c0-6 4-9 9-9s9 3 9 9v6c0 5-4 8-9 8s-9-3-9-8Z" fill="#fbf6ec"/>
<path d="M20 7c-4 0-7 2-8 6 3 2 5 1 6-1 1-2 2-4 2-5Z" fill="#6b5847"/><path d="M26 18c2-1 3 1 3 3-2 1-4 0-3-3Z" fill="#6b5847"/>
<circle cx="16" cy="18" r="1.6" fill="#3b2f27"/><circle cx="24" cy="18" r="1.6" fill="#3b2f27"/>
<circle cx="16.5" cy="17.5" r=".5" fill="#fff"/><circle cx="24.5" cy="17.5" r=".5" fill="#fff"/>
<ellipse cx="20" cy="25" rx="6.6" ry="4.6" fill="#f2c3b6"/><ellipse cx="17.6" cy="25" rx="1.1" ry="1.5" fill="#b9786c"/><ellipse cx="22.4" cy="25" rx="1.1" ry="1.5" fill="#b9786c"/>
<path d="M24.6 28.4 23.6 34 25.8 32.8 27.4 34.4 28 28.4Z" fill="#5f7fa6"/><path d="M28 28.4 29.2 33.6 31 32.4 32.6 33.4 31.2 27.8Z" fill="#4d6c92"/>
<circle cx="28" cy="27.4" r="4" fill="#e0b24f"/><circle cx="28" cy="27.4" r="2.4" fill="#f3d27a"/><circle cx="28" cy="27.4" r=".9" fill="#e0b24f"/>`,
 // Красильщик-ткач: three hanks dyed in the riddles' hues — indigo, madder, saffron — drying on a pole, a drop still falling.
 dyer: `<circle cx="20" cy="20" r="19" fill="#ece5f2"/>
<ellipse cx="20" cy="34.4" rx="11" ry="2" fill="#d8cde4"/>
<rect x="5" y="9" width="30" height="2.6" rx="1.3" fill="#a56f45"/><circle cx="5.6" cy="10.3" r="1.6" fill="#8a5b38"/><circle cx="34.4" cy="10.3" r="1.6" fill="#8a5b38"/>
<path d="M8 11c-1.4 5-1.4 11 .6 15 .8 1.6 1 3.4.4 5h4c-.6-1.6-.4-3.4.4-5 2-4 2-10 .6-15Z" fill="#4f6fa8"/>
<path d="M17 11c-1.4 5-1.4 11 .6 15 .8 1.6 1 3.4.4 5h4c-.6-1.6-.4-3.4.4-5 2-4 2-10 .6-15Z" fill="#c4505a"/>
<path d="M26 11c-1.4 5-1.4 11 .6 15 .8 1.6 1 3.4.4 5h4c-.6-1.6-.4-3.4.4-5 2-4 2-10 .6-15Z" fill="#e6b13f"/>
<g stroke="#fff" stroke-opacity=".4" stroke-width="1" fill="none" stroke-linecap="round"><path d="M9.6 13c-.6 4-.4 8 .8 11.6M11.8 13c.4 4 .2 8-.6 11.6M18.6 13c-.6 4-.4 8 .8 11.6M20.8 13c.4 4 .2 8-.6 11.6M27.6 13c-.6 4-.4 8 .8 11.6M29.8 13c.4 4 .2 8-.6 11.6"/></g>
<g fill="#8a5b38"><rect x="8.4" y="25.4" width="5.2" height="1.8" rx=".9"/><rect x="17.4" y="25.4" width="5.2" height="1.8" rx=".9"/><rect x="26.4" y="25.4" width="5.2" height="1.8" rx=".9"/></g>
<path d="M28.5 31.6c1 1.4 1.5 2.3 1.5 3a1.5 1.5 0 0 1-3 0c0-.7.5-1.6 1.5-3Z" fill="#e6b13f"/>`,
 // Трактирщик: a steaming pot with a ladle and a loaf beside it.
 innkeeper: `<circle cx="20" cy="20" r="19" fill="#f6e4d3"/>
<path d="M14 11c-2-2 0-4-1-6M20 10c-2-2 0-4-1-6M26 11c-2-2 0-4-1-6" stroke="#c9b6a4" stroke-width="1.6" fill="none" stroke-linecap="round"/>
<path d="M25 16 30 5.4" stroke="#8a6a4d" stroke-width="1.8" stroke-linecap="round"/><circle cx="30.3" cy="5" r="1.4" fill="#8a6a4d"/>
<path d="M7 16h26l-2 13c-.6 3-3 5-6 5H15c-3 0-5.4-2-6-5Z" fill="#c4505a"/>
<rect x="6" y="14" width="28" height="4" rx="2" fill="#a83f49"/>
<path d="M7 20H4.4c-1 0-1 3 0 3H7.4M33 20h2.6c1 0 1 3 0 3h-3" fill="#a83f49"/>
<path d="M11 23c3 1 6 1 9 0s6-1 9 0" stroke="#f3e3d3" stroke-width="1.6" fill="none" stroke-linecap="round"/>
<circle cx="13" cy="27.4" r="1" fill="#f3e3d3"/><circle cx="20" cy="28" r="1" fill="#f3e3d3"/><circle cx="27" cy="27.4" r="1" fill="#f3e3d3"/>
<ellipse cx="20" cy="35.2" rx="12" ry="1.8" fill="#e3cdb6"/>`,
 // Путешественник-картограф: an unrolled map with a dashed route and a compass star.
 cartographer: `<circle cx="20" cy="20" r="19" fill="#e0ecef"/>
<path d="M7 11 15 8 25 11 33 8V29L25 32 15 29 7 32Z" fill="#f3e6c4"/>
<path d="M15 8V29L25 32V11Z" fill="#e6d4a8"/>
<path d="M9 26c3-1 4-4 7-5s5 2 8 0 4-6 7-7" stroke="#c4505a" stroke-width="1.5" stroke-dasharray="2.2 1.8" fill="none" stroke-linecap="round"/>
<path d="M28.6 12.4l1.2 1.2-1.2 1.2-1.2-1.2Z" fill="#c4505a"/><path d="M9 25l1.6 1.6M10.6 25 9 26.6" stroke="#5f7fa6" stroke-width="1.2" stroke-linecap="round"/>
<path d="M12.4 16.6l3 1.4-1 2-3-1Z" fill="#8fbd6f"/><path d="M20 22.4c1-1.2 2.6-1.2 3.4 0-1 1-2.4 1-3.4 0Z" fill="#5f9bc0"/>
<g transform="translate(29.6 28.4)"><circle r="5.6" fill="#5f7fa6"/><circle r="4.4" fill="#f6f1e2"/><path d="M0-3.8 1 0 0 3.8-1 0Z" fill="#c4505a"/><path d="M-3.8 0 0-1 3.8 0 0 1Z" fill="#8b98a8"/><circle r=".8" fill="#3b3a36"/></g>`,
 // Мастер-строитель: a log frame with the roof ridge going up and a hammer.
 builder: `<circle cx="20" cy="20" r="19" fill="#efe7d6"/>
<ellipse cx="18" cy="33.6" rx="12" ry="2.2" fill="#ddd0b6"/>
<path d="M6 19 17 10 28 19" stroke="#a56f45" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
<g fill="#c99566"><rect x="7" y="20" width="20" height="3" rx="1.5"/><rect x="7" y="24.4" width="20" height="3" rx="1.5"/><rect x="7" y="28.8" width="20" height="3" rx="1.5"/></g>
<g fill="#e2b98b"><circle cx="8.5" cy="21.5" r="1.5"/><circle cx="25.5" cy="21.5" r="1.5"/><circle cx="8.5" cy="25.9" r="1.5"/><circle cx="25.5" cy="25.9" r="1.5"/><circle cx="8.5" cy="30.3" r="1.5"/><circle cx="25.5" cy="30.3" r="1.5"/></g>
<rect x="14" y="24" width="6" height="8" fill="#8a5b38"/>
<path d="M17 10v-3.6" stroke="#a56f45" stroke-width="1.6" stroke-linecap="round"/><path d="M17 6.4 21.6 8 17 9.6Z" fill="#c4505a"/>
<g transform="rotate(-18 32.6 20) translate(10.8 11.2) scale(.7)"><rect x="30" y="13" width="2.2" height="15" rx="1" fill="#a56f45"/><rect x="26.4" y="10.4" width="9.4" height="4.4" rx="1.2" fill="#7d8790"/></g>`,
 // Механизатор: a cog with a wrench across it.
 mechanic: `<circle cx="20" cy="20" r="19" fill="#e3e8eb"/>
<g transform="translate(17.4 21.4) scale(.78)"><path d="M-2.2-12h4.4l.8 3.4 3.2 1.4 3-1.9 3.1 3.1-1.9 3 1.4 3.2 3.4.8v4.4l-3.4.8-1.4 3.2 1.9 3-3.1 3.1-3-1.9-3.2 1.4-.8 3.4h-4.4l-.8-3.4-3.2-1.4-3 1.9-3.1-3.1 1.9-3-1.4-3.2-3.4-.8v-4.4l3.4-.8 1.4-3.2-1.9-3 3.1-3.1 3 1.9 3.2-1.4Z" fill="#7d8b97"/>
<circle r="5.2" fill="#e3e8eb"/><circle r="3" fill="#5f6d78"/></g>
<g transform="translate(-2 3) scale(.86) rotate(42 27 15)"><rect x="25.6" y="12" width="3.2" height="20" rx="1.6" fill="#e0b24f"/><path d="M22.2 7.4c0-3 2.4-5 5-5s5 2 5 5c0 2.2-1.4 4-3.4 4.6h-3.2c-2-.6-3.4-2.4-3.4-4.6Z" fill="#e0b24f"/><rect x="25.6" y="1.4" width="3.2" height="6" fill="#e3e8eb"/></g>`,
 // Энергетик: a water wheel in a stream with a spark of power.
 energy: `<clipPath id="calling-energy-plate"><circle cx="20" cy="20" r="19"/></clipPath><circle cx="20" cy="20" r="19" fill="#dfeaf2"/>
<g clip-path="url(#calling-energy-plate)">
<g transform="translate(18 19) scale(.9)"><circle r="11" fill="none" stroke="#a56f45" stroke-width="2"/>
<g stroke="#c99566" stroke-width="1.6"><path d="M0-11V11M-11 0H11M-7.8-7.8 7.8 7.8M7.8-7.8-7.8 7.8"/></g>
<g fill="#8a5b38"><rect x="-2" y="-13.6" width="4" height="3.4" rx=".8"/><rect x="-2" y="10.2" width="4" height="3.4" rx=".8"/><rect x="-13.6" y="-2" width="3.4" height="4" rx=".8"/><rect x="10.2" y="-2" width="3.4" height="4" rx=".8"/></g>
<circle r="2.6" fill="#8a5b38"/></g>
<path d="M0 29c4 2 8 2 12 0s8-2 12 0 8 2 12 0 4-1 4-1V40H0Z" fill="#7fb0d0"/>
<path d="M1 30c4 2 7 2 11 0s8-2 12 0 8 2 12 0" stroke="#d6ebf6" stroke-width="1.4" fill="none" stroke-linecap="round"/></g>
<path d="M31.6 6 27 13.4h3l-2 6.4 6-8.4h-3.2l2.4-5.4Z" fill="#f0c95a"/>`,
 // Торговец: a tied sack of goods, a price tag and a coin.
 trader: `<circle cx="20" cy="20" r="19" fill="#f3ead2"/>
<ellipse cx="19" cy="34" rx="11" ry="2.2" fill="#e2d4b0"/>
<path d="M14 13c-4 4-7 9-7 14 0 5 5 7 12 7s12-2 12-7c0-5-3-10-7-14Z" fill="#c9a26e"/>
<path d="M14 13c-1-3-1-5 1-6 1.4 1.6 3 2 4 2s2.6-.4 4-2c2 1 2 3 1 6Z" fill="#b48a55"/>
<rect x="13" y="12" width="12" height="2.6" rx="1.3" fill="#8a5b38"/>
<path d="M12 22c3 1.4 6 1.6 9 .8" stroke="#a37c4a" stroke-width="1.2" fill="none" stroke-linecap="round"/>
<path d="M25 13.4 29.4 20" stroke="#8a5b38" stroke-width="1"/><path d="M27.4 18.6 33 17l2 6.4-5.6 1.6-3-3.4Z" fill="#f6f1e2"/><circle cx="28.4" cy="20.6" r=".9" fill="#c9a26e"/>
<g transform="translate(4.4 21.6) scale(.34)"><ellipse cx="20" cy="22" rx="15" ry="15" fill="#bd9344"/><circle cx="20" cy="18" r="15" fill="#e8c267"/><circle cx="20" cy="18" r="11" fill="none" stroke="#f8df98" stroke-width="2"/><path d="m20 10 2.3 5.1 5.7.6-4.2 4 1.1 5.6-4.9-2.8-4.9 2.8 1.1-5.6-4.2-4 5.7-.6Z" fill="#f8e3a4"/></g>`,
};

// Order on the choice screen: the land and its living things, then making, then the road and the village.
export const CALLING_ORDER = ['breeder', 'rancher', 'dyer', 'innkeeper', 'cartographer', 'builder', 'mechanic', 'energy', 'trader'];

export function emblemSvg(id, size = 40) {
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true">${CALLING_EMBLEMS[id]}</svg>`;
}
