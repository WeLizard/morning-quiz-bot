// Decor buffs on the client (qw_farm/decor_buffs.py is the source of truth; the catalog sends `decor_buffs`).
// Pure helpers: which objects a decor's buff reaches, for the placement aura and the decor's own panel.

/** Does object `o` fit the target of `buff`? */
export function fits(buff,o){
 if(!buff||!o)return false;
 if(buff.kind==='workshop'||buff.kind==='animal')return o.type===buff.target;
 if(buff.kind==='trees')return o.type==='tree';
 if(buff.kind==='tree')return o.type==='tree'&&o.species===buff.target;
 if(o.type!=='plot')return false;
 if(buff.kind==='beds')return true;
 return !!o.crop&&(buff.crops||[]).includes(o.crop.id);
}

/** Cells between two rectangles (0 = touching or overlapping), as the server's ``_gap``. */
export function gap(a,b){
 const dx=Math.max(0,a.x-(b.x+b.w-1),b.x-(a.x+a.w-1)),dy=Math.max(0,a.y-(b.y+b.h-1),b.y-(a.y+a.h-1));
 return Math.max(dx,dy);
}

/** The objects of `objects` that a decor of `buff` standing on `rect` reaches (an empty bed counts for a bed buff only
 *  when the buff is for every bed: an empty bed has no crop yet). `ignore` = the decor's own id. */
export function reached(buff,rect,objects,ignore=null){
 if(!buff||!rect)return [];
 return (objects||[]).filter(o=>o.id!==ignore&&gap(o,rect)<=buff.radius&&gap(o,rect)>0&&fits(buff,o));
}

/** The aura rectangle (the decor grown by its radius), clamped to the land. */
export function aura(buff,rect,size){
 const x=Math.max(0,rect.x-buff.radius),y=Math.max(0,rect.y-buff.radius);
 return {x,y,w:Math.min(size,rect.x+rect.w+buff.radius)-x,h:Math.min(size,rect.y+rect.h+buff.radius)-y};
}
