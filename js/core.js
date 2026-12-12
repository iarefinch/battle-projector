/**
 * Core helpers and shared state.
 * Loaded first: every other script reads these globals.
 * State: G = the loaded game (normalised), U = units by id, fi = current frame index,
 * p = progress through the current frame (0..1), view = active tab.
 */
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const clone=o=>JSON.parse(JSON.stringify(o));
let SEED=null,GAMES=[];
const RM=matchMedia('(prefers-reduced-motion: reduce)').matches;
const PH=['Deployment','Command','Movement','Shooting','Charge','Fight','End of turn'];
const KINDS=BattleFormat.EVENT_KINDS;
const DKEY='battle-replay-draft';
let G,U={},fi=0,p=1,playing=false,speed=1,view='watch',sel=null,last=0,drag=null,feedKey='',DL=null,view3d=false,showPhoto=true,T=null,camMode='over',lastImg=null;
