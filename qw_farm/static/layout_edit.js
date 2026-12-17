/* «Перепланировка» (owner 2026-12-17): a client-side draft of the farm layout. Objects may overlap here and wait in a
   «pocket»; nothing reaches the server until «Сохранить» sends the final layout in one `relayout` command
   (qw_farm/relayout.py). The draft keeps only places and turns: crops, queues and animals come from the live farm, so a
   harvest or a finished workshop during the draft shows at once and never conflicts with the new places. */

const rectOf=o=>({x:o.x,y:o.y,w:o.w,h:o.h,orientation:o.orientation||0});

export function begin(){return {pos:new Map(),pocket:new Set(),selected:null};}

// Walled buildings drawn in tile space can face either way (domain.rotatable): not decor, plots, trees, roads or the pond.
export function rotatable(type,catalog){
 if(type==='house'||type==='barn')return true;
 const b=catalog?.buildings?.[type];
 return !!b&&!b.decor&&type!=='duckpond';
}

export function place(st,o){return st.pos.get(o.id)||rectOf(o);}

// Objects of the live farm at their draft places; the pocket is left out.
export function draft(st,objects){
 return objects.filter(o=>!st.pocket.has(o.id)).map(o=>{const r=st.pos.get(o.id);return r?{...o,...r}:o;});
}

// Ids of objects that overlap another one or stand outside the land.
export function conflicts(st,objects,size){
 const owner=new Map(),bad=new Set();
 for(const o of draft(st,objects)){
  for(let x=o.x;x<o.x+o.w;x++)for(let y=o.y;y<o.y+o.h;y++){
   if(x<0||y<0||x>=size||y>=size){bad.add(o.id);continue;}
   const key=x+','+y,other=owner.get(key);
   if(other!=null){bad.add(o.id);bad.add(other);}else owner.set(key,o.id);
  }
 }
 return bad;
}

// The moves the server needs: objects whose draft place or turn differs from the live farm.
export function changes(st,objects){
 const out=[];
 for(const o of objects){
  const r=st.pos.get(o.id);
  if(r&&(r.x!==o.x||r.y!==o.y||r.orientation!==(o.orientation||0)))out.push({object:o.id,x:r.x,y:r.y,orientation:r.orientation});
 }
 return out;
}

// Why «Сохранить» is off, or '' when the draft can be saved.
export function blocker(st,objects,size){
 if(st.pocket.size)return `В кармане: ${st.pocket.size}. Поставь всё на карту.`;
 const bad=conflicts(st,objects,size).size;
 if(bad)return `Пересекаются: ${bad}. Разведи их или убери в карман.`;
 if(!changes(st,objects).length)return 'Пока ничего не переставлено.';
 return '';
}

export function select(st,id){st.selected=st.selected===id?null:id;}

// The selected object goes to the tapped cell (its top-left corner), even onto another one: the overlap is shown in red.
export function moveTo(st,o,cell){
 const r=place(st,o);
 st.pos.set(o.id,{...r,x:cell.x,y:cell.y});
 st.pocket.delete(o.id);
 st.selected=null;
}

export function turn(st,o){
 const r=place(st,o);
 st.pos.set(o.id,{...r,w:r.h,h:r.w,orientation:1-r.orientation});
}

export function toPocket(st,o){st.pocket.add(o.id);if(st.selected===o.id)st.selected=null;}

// Back to the place it has on the live farm.
export function restore(st,o){st.pos.delete(o.id);st.pocket.delete(o.id);if(st.selected===o.id)st.selected=null;}

// Objects gone from the live farm (demolished on another device) leave the draft.
export function prune(st,objects){
 const ids=new Set(objects.map(o=>o.id));
 for(const id of [...st.pos.keys()])if(!ids.has(id))st.pos.delete(id);
 for(const id of [...st.pocket])if(!ids.has(id))st.pocket.delete(id);
 if(st.selected!=null&&!ids.has(st.selected))st.selected=null;
}

export function moved(st,objects){return changes(st,objects).length+[...st.pocket].filter(id=>!st.pos.has(id)).length;}
