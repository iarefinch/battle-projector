/**
 * 3D view: lazy-loads three.js and renders the board, units and effects.
 */
function loadThree(){return new Promise((res,rej)=>{if(window.THREE)return res();const s=document.createElement('script');
 s.src='https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';s.onload=res;s.onerror=rej;document.head.appendChild(s)})}
async function set3d(on){
 view3d=on;$('#v2').setAttribute('aria-pressed',!on);$('#v3').setAttribute('aria-pressed',on);
 $('#map').classList.toggle('hide',on);$('#three').classList.toggle('hide',!on);$('#cams').classList.toggle('hide',!on);
 if(on&&!T){const m=$('#msg3');m.textContent='Loading 3D…';m.classList.remove('hide');
  try{await loadThree();init3d();build3d();m.classList.add('hide')}catch(e){m.textContent='The 3D view could not load here. The 2D view still works.';view3d=false;$('#map').classList.remove('hide');$('#three').classList.add('hide');$('#cams').classList.add('hide');$('#v2').setAttribute('aria-pressed',true);$('#v3').setAttribute('aria-pressed',false);return}}
 if(!on)lastImg=null;render()}
const W3=(X,Y)=>[X-G.board.w/2,Y-G.board.h/2];
function init3d(){
 const host=$('#three'),R=new THREE.WebGLRenderer({antialias:true});R.setPixelRatio(Math.min(devicePixelRatio,2));R.shadowMap.enabled=true;host.appendChild(R.domElement);
 const sc=new THREE.Scene(),dt=document.documentElement.dataset.theme,dark=dt==='dark'||(dt!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);
 sc.background=new THREE.Color(dark?0x161816:0xdedbd2);
 const cam=new THREE.PerspectiveCamera(38,1,.5,500);
 sc.add(new THREE.HemisphereLight(0xffffff,0x555555,.85));const sun=new THREE.DirectionalLight(0xffffff,.75);sun.position.set(-25,60,35);sun.castShadow=true;
 sun.shadow.mapSize.set(1024,1024);Object.assign(sun.shadow.camera,{left:-40,right:40,top:35,bottom:-35});sun.shadow.camera.updateProjectionMatrix();sc.add(sun);
 const gB=new THREE.Group(),gU=new THREE.Group(),gF=new THREE.Group(),gO=new THREE.Group();sc.add(gB,gO,gU,gF);
 T={R,sc,cam,gB,gU,gF,gO,units:{},fxKey:'',orb:{az:0,el:.82,dist:70,tx:0,tz:0},anim:[],tex:{},img:undefined};
 const ro=new ResizeObserver(()=>{const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;R.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix()});ro.observe(host);
 const pts=new Map();let pd=0;
 R.domElement.addEventListener('pointerdown',e=>{pts.set(e.pointerId,[e.clientX,e.clientY]);R.domElement.setPointerCapture(e.pointerId);if(camMode!=='follow')camMode='free'});
 R.domElement.addEventListener('pointermove',e=>{if(!pts.has(e.pointerId))return;const o=pts.get(e.pointerId);pts.set(e.pointerId,[e.clientX,e.clientY]);
  if(pts.size===1){T.orb.az-=(e.clientX-o[0])*.006;T.orb.el=Math.max(.12,Math.min(1.5,T.orb.el+(e.clientY-o[1])*.005))}
  else if(pts.size===2){const [a,b]=[...pts.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1]);if(pd)T.orb.dist=Math.max(15,Math.min(140,T.orb.dist*pd/d));pd=d}});
 const up=e=>{pts.delete(e.pointerId);pd=0};R.domElement.addEventListener('pointerup',up);R.domElement.addEventListener('pointercancel',up);
 R.domElement.addEventListener('wheel',e=>{e.preventDefault();T.orb.dist=Math.max(15,Math.min(140,T.orb.dist*(e.deltaY>0?1.1:.9)))},{passive:false});
 document.querySelectorAll('#cams button').forEach(b=>b.onclick=()=>setCam(b.dataset.c));
}
function setCam(c){const o=T.orb;camMode=c;document.querySelectorAll('#cams button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.c===c));
 if(c==='over')Object.assign(o,{az:0,el:.82,dist:70,tx:0,tz:0});if(c==='low')Object.assign(o,{az:.35,el:.32,dist:58,tx:0,tz:0});if(c==='top')Object.assign(o,{az:0,el:1.5,dist:66,tx:0,tz:0})}
function shapeOf(P){const s=new THREE.Shape();P.forEach((q,i)=>{const [x,z]=W3(q[0],q[1]);i?s.lineTo(x,-z):s.moveTo(x,-z)});return s}
function flat(P,mat,y){const m=new THREE.Mesh(new THREE.ShapeGeometry(shapeOf(P)),mat);m.rotation.x=-Math.PI/2;m.position.y=y;return m}
function outline(P,col,y,dash){const g=new THREE.BufferGeometry().setFromPoints([...P,P[0]].map(q=>{const [x,z]=W3(q[0],q[1]);return new THREE.Vector3(x,y,z)}));
 const l=new THREE.Line(g,dash?new THREE.LineDashedMaterial({color:col,dashSize:.5,gapSize:.35}):new THREE.LineBasicMaterial({color:col}));if(dash)l.computeLineDistances();return l}
function pipIn(q,P){let c=false;for(let i=0,j=P.length-1;i<P.length;j=i++){const a=P[i],b=P[j];if((a[1]>q[1])!==(b[1]>q[1])&&q[0]<(b[0]-a[0])*(q[1]-a[1])/(b[1]-a[1])+a[0])c=!c}return c}
function clear(g){while(g.children.length){const c=g.children.pop();c.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material){[].concat(o.material).forEach(m=>{if(m.map&&!m.map.userData.keep)m.map.dispose();m.dispose()})}})}}
function labelTex(text,sub,col){const c=document.createElement('canvas');c.width=256;c.height=96;const x=c.getContext('2d');
 x.fillStyle='rgba(20,20,20,.72)';x.beginPath();if(x.roundRect)x.roundRect(4,4,248,88,16);else x.rect(4,4,248,88);x.fill();
 x.fillStyle=col;x.fillRect(4,4,12,88);x.fillStyle='#fff';x.font='700 40px "Barlow Condensed",sans-serif';x.textAlign='center';x.fillText(text,134,46);
 if(sub){x.font='600 28px "Barlow Condensed",sans-serif';x.fillStyle='#ddd';x.fillText(sub,134,82)}return new THREE.CanvasTexture(c)}
function sprite(text,sub,col,sc){const s=new THREE.Sprite(new THREE.SpriteMaterial({map:labelTex(text,sub,col),depthTest:false,transparent:true}));s.scale.set(3.6*(sc||1),1.35*(sc||1),1);s.renderOrder=5;return s}
function arche(u){const n=(u.name||'').toLowerCase();if(/drone/.test(n))return'drone';if(/fiend|seeker|beast|spawn/.test(n))return'beast';if(u.m===1&&u.w>=8)return'big';return'inf'}
function col2(s){return s==='b'?G.sides.b.color:G.sides.a.color}
function makeUnit(u){
 const g=new THREE.Group(),col=new THREE.Color(col2(u.side)),mat=new THREE.MeshStandardMaterial({color:col,roughness:.6,transparent:true}),
  dmat=new THREE.MeshStandardMaterial({color:col.clone().multiplyScalar(.55),roughness:.8,transparent:true}),bmat=new THREE.MeshStandardMaterial({color:0x2a2a2a,roughness:.9,transparent:true});
 const A=arche(u),models=[];let top=2.2;
 const add=(m,y)=>{m.position.y=y;m.castShadow=true;return m};
 if(A==='big'){const s=Math.min(u.r,3),hgt=/mortarion|keeper/i.test(u.name)?5.6:4.4;top=hgt+1.6;const m=new THREE.Group();
  m.add(add(new THREE.Mesh(new THREE.CylinderGeometry(s*.8,s*.8,.25,28),bmat),.12));
  m.add(add(new THREE.Mesh(new THREE.CylinderGeometry(s*.32,s*.45,hgt*.62,14),mat),hgt*.36));
  m.add(add(new THREE.Mesh(new THREE.SphereGeometry(s*.3,14,10),mat),hgt*.78));
  m.add(add(new THREE.Mesh(new THREE.BoxGeometry(s*1.25,s*.28,s*.32),dmat),hgt*.62));
  if(/wing|mortarion/i.test(u.name)){[-1,1].forEach(k=>{const w=new THREE.Mesh(new THREE.BoxGeometry(s*1.3,.12,s*.9),dmat);w.position.set(k*s*.85,hgt*.78,-s*.25);w.rotation.z=k*.55;w.castShadow=true;m.add(w)})}
  g.add(m);models.push(m)}
 else{const k=Math.max(1,u.m),rr=Math.max(.8,u.r*.85);top=A==='drone'?5:2.6;
  for(let i=0;i<k;i++){const m=new THREE.Group(),rad=k===1?0:rr*Math.sqrt((i+.5)/k),an=i*2.39996;m.position.set(rad*Math.cos(an),0,rad*Math.sin(an));
   if(A==='drone'){m.add(add(new THREE.Mesh(new THREE.CylinderGeometry(1,1,.2,20),bmat),.1));m.add(add(new THREE.Mesh(new THREE.CylinderGeometry(.08,.08,2.4,6),bmat),1.3));
    const b=add(new THREE.Mesh(new THREE.SphereGeometry(1.3,18,12),mat),3);b.scale.set(1,.8,1.2);m.add(b);const to=add(new THREE.Mesh(new THREE.TorusGeometry(1.5,.12,6,20),dmat),3.4);to.rotation.x=Math.PI/2;m.add(to)}
   else if(A==='beast'){m.add(add(new THREE.Mesh(new THREE.CylinderGeometry(.75,.75,.15,16),bmat),.08));const b=add(new THREE.Mesh(new THREE.SphereGeometry(.6,12,8),mat),.95);b.scale.set(1.5,.75,.8);m.add(b);
    const hd=add(new THREE.Mesh(new THREE.SphereGeometry(.28,10,8),dmat),1.35);hd.position.x=.75;m.add(hd);m.rotation.y=-an}
   else{m.add(add(new THREE.Mesh(new THREE.CylinderGeometry(.5,.5,.15,14),bmat),.08));m.add(add(new THREE.Mesh(new THREE.CylinderGeometry(.3,.38,1.2,10),mat),.8));
    m.add(add(new THREE.Mesh(new THREE.SphereGeometry(.26,10,8),dmat),1.6));m.add(add(new THREE.Mesh(new THREE.BoxGeometry(.95,.24,.4),dmat),1.25))}
   g.add(m);models.push(m)}}
 const lab=sprite(u.label,'',col2(u.side));lab.position.y=top+1.2;g.add(lab);
 const ring=new THREE.Mesh(new THREE.RingGeometry(Math.max(1,u.r*.9)+.25,Math.max(1,u.r*.9)+.55,40),new THREE.MeshBasicMaterial({color:0xffd23f,transparent:true,opacity:.9,side:THREE.DoubleSide}));
 ring.rotation.x=-Math.PI/2;ring.position.y=.06;ring.visible=false;g.add(ring);
 return{g,models,mats:[mat,dmat,bmat],lab,labKey:'',top,ring,A}}
function texFor(src){if(!src)return null;if(!T.tex[src]){const t=new THREE.TextureLoader().load(src);t.userData.keep=true;T.tex[src]=t}return T.tex[src]}
function build3d(){
 const b=G.board;clear(T.gB);clear(T.gU);clear(T.gO);clear(T.gF);T.units={};T.fxKey='';T.img=undefined;
 T.plane=new THREE.Mesh(new THREE.PlaneGeometry(b.w,b.h),new THREE.MeshStandardMaterial({color:0x8d887a,roughness:1}));T.plane.rotation.x=-Math.PI/2;T.plane.receiveShadow=true;T.gB.add(T.plane);
 const edge=new THREE.Mesh(new THREE.BoxGeometry(b.w+1,.8,b.h+1),new THREE.MeshStandardMaterial({color:0x2b2b2b}));edge.position.y=-.42;T.gB.add(edge);
 for(const s in b.zones)T.gB.add(flat(b.zones[s],new THREE.MeshBasicMaterial({color:col2(s),transparent:true,opacity:.16,depthWrite:false}),.03));
 const ruins=b.terrain.filter(t=>t.kind==='ruin'&&(t.h||6)>=4);
 b.terrain.forEach(t=>{if(t.kind==='light')T.gB.add(outline(t.poly,0xe8e2c0,.06,true));
  else{T.gB.add(flat(t.poly,new THREE.MeshStandardMaterial({color:0x9a958a,transparent:true,opacity:.3,depthWrite:false}),.05));T.gB.add(outline(t.poly,0xf2eccc,.07))}});
 const wm=new THREE.MeshStandardMaterial({color:0x4f8f7a,roughness:.85});
 b.solid.forEach(P=>{const cx=P.reduce((a,q)=>a+q[0],0)/P.length,cy=P.reduce((a,q)=>a+q[1],0)/P.length,tall=ruins.some(r=>pipIn([cx,cy],r.poly));
  const g=new THREE.ExtrudeGeometry(shapeOf(P),{depth:tall?5:2,bevelEnabled:false}),m=new THREE.Mesh(g,wm);m.rotation.x=-Math.PI/2;m.castShadow=m.receiveShadow=true;T.gB.add(m)});
 T.objs=b.objectives.map(o=>{const [x,z]=W3(o.x,o.y),g=new THREE.Group();g.position.set(x,0,z);
  const d=new THREE.Mesh(new THREE.CylinderGeometry(.85,.85,.3,24),new THREE.MeshStandardMaterial({color:0xdddddd}));d.position.y=.15;g.add(d);
  const r=new THREE.Mesh(new THREE.RingGeometry(3.72,3.86,64),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.45,side:THREE.DoubleSide}));r.rotation.x=-Math.PI/2;r.position.y=.08;g.add(r);
  T.gO.add(g);return{d,r}});
 G.units.forEach(u=>{const o=makeUnit(u);T.units[u.id]=o;T.gU.add(o.g)});
 update3d()}
function update3d(){
 const f=F(),q=liveP(),im=curImg();
 if(im!==T.img){T.img=im;const m=T.plane.material;m.map=texFor(im);m.color.set(im?0xffffff:0x8d887a);m.needsUpdate=true}
 G.units.forEach(u=>{const o=T.units[u.id];if(!o)return;const c=f.units[u.id],pr=fi>0?G.frames[fi-1].units[u.id]:null;
  const dying=c&&c.w<=0&&pr&&pr.w>0&&!pr.r;if(!c||c.r||(c.w<=0&&!dying)){o.g.visible=false;return}
  const pos=posNow(u.id),[x,z]=W3(pos.x,pos.y);o.g.visible=true;o.g.position.set(x,0,z);
  let op=1;if(!pr||pr.r)op=ease(Math.min(1,q/.3));const kt=dying?killTime(u.id):2;if(q>=kt){op=Math.max(.15,1-(q-kt)*3);o.g.position.y=-(q-kt)*1.5}
  o.mats.forEach(m=>m.opacity=op);
  const w=q<.55&&pr?pr.w:c.w,m=q<.55&&pr?(pr.m??u.m):(c.m??u.m);
  o.models.forEach((md,i)=>md.visible=o.A==='big'||i<Math.max(w>0?1:0,m));
  const key=u.label+':'+Math.max(0,w);if(key!==o.labKey){o.labKey=key;o.lab.material.map.dispose();o.lab.material.map=labelTex(u.label,`${Math.max(0,w)}/${u.w} W`,col2(u.side));o.lab.material.needsUpdate=true}
  o.lab.material.opacity=op;o.ring.visible=sel===u.id});
 T.objs.forEach((o,i)=>{const cc=((q<.85&&fi>0?G.frames[fi-1].obj:f.obj)||[])[i];o.d.material.color.set(cc?col2(cc):0xdddddd);o.r.material.color.set(cc?col2(cc):0xffffff)});
 fx3d()}
function fx3d(){
 const f=F(),n=f.events.length||1,q=liveP(),all=!playing&&q>=1;
 const act=f.events.map((e,i)=>{const[st,en]=evWin(i,n);return all||(q>=st&&q<=en)?i:-1}).filter(i=>i>=0);
 const key=fi+':'+act.join(',')+':'+(all?1:0);if(key===T.fxKey)return;T.fxKey=key;clear(T.gF);T.anim=[];
 const P=(id,y)=>{const p=posNow(id);if(!p)return null;const [x,z]=W3(p.x,p.y);return new THREE.Vector3(x,y,z)};
 const hgt=id=>T.units[id]?T.units[id].top-.8:1.5;
 f.events.forEach(e=>{if(e.k==='move'&&e.from&&e.to){const a=W3(...e.from),b=W3(...e.to);const l=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(a[0],.15,a[1]),new THREE.Vector3(b[0],.15,b[1])]),new THREE.LineDashedMaterial({color:col2(U[e.u]&&U[e.u].side),dashSize:.5,gapSize:.3}));l.computeLineDistances();T.gF.add(l)}});
 act.forEach(i=>{const e=f.events[i],c=new THREE.Color(col2(e.side||(U[e.u]&&U[e.u].side)));
  if(e.k==='shoot'&&e.t){const a=P(e.u,hgt(e.u)),b=P(e.t,1.2);if(!a||!b)return;
   T.gF.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(a,b),8,.09,6,false),new THREE.MeshBasicMaterial({color:c,transparent:true,opacity:.75})));
   const tr=new THREE.Mesh(new THREE.SphereGeometry(.35,10,8),new THREE.MeshBasicMaterial({color:0xfff2a8}));T.gF.add(tr);T.anim.push(t=>{tr.position.lerpVectors(a,b,(t/700)%1)});
   const hit=new THREE.Mesh(new THREE.RingGeometry(.6,1,24),new THREE.MeshBasicMaterial({color:c,side:THREE.DoubleSide,transparent:true}));hit.position.copy(b);T.gF.add(hit);T.anim.push(t=>{const s=1+((t/500)%1)*1.6;hit.scale.set(s,s,s);hit.material.opacity=1-((t/500)%1);hit.lookAt(T.cam.position)})}
  else if(e.k==='charge'&&e.from){const a=W3(...e.from),to=e.to?W3(...e.to):a,A=new THREE.Vector3(a[0],.4,a[1]),B=new THREE.Vector3(to[0],.4,to[1]),M=A.clone().lerp(B,.5);M.y=3+A.distanceTo(B)*.15;
   const curve=new THREE.QuadraticBezierCurve3(A,M,B),fail=e.ok===false,mm=new THREE.MeshBasicMaterial({color:fail?0x888888:c,transparent:true,opacity:fail?.6:.95});
   T.gF.add(new THREE.Mesh(new THREE.TubeGeometry(curve,24,.18,8,false),mm));const cone=new THREE.Mesh(new THREE.ConeGeometry(.5,1.2,12),mm);cone.position.copy(B);
   cone.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),curve.getTangent(1));T.gF.add(cone);
   if(fail||e.hi){const s=sprite(fail?'Failed':'Heroic','',fail?'#888':'#ffd23f',.8);s.position.set(B.x,4,B.z);T.gF.add(s)}}
  else if(e.k==='fight'&&e.t){const a=P(e.u,1.5),b=P(e.t,1.5);if(!a||!b)return;const m=new THREE.Mesh(new THREE.IcosahedronGeometry(1,0),new THREE.MeshBasicMaterial({color:0xff5a3c,transparent:true,opacity:.85}));
   m.position.copy(a.clone().lerp(b,.5));T.gF.add(m);T.anim.push(t=>{const s=.8+.5*Math.abs(Math.sin(t/120));m.scale.set(s,s,s);m.rotation.y=t/300})}
  else if(e.k==='kill'){const a=P(e.u,hgt(e.u)+1.5);if(!a)return;const s=sprite('Destroyed','','#c2382c',1);s.position.copy(a);T.gF.add(s)}
  else if((e.k==='strat'||e.k==='ability')&&e.u){const a=P(e.u,.3);if(!a)return;const r=Math.max(1.2,U[e.u].r*.9)+1;
   const tor=new THREE.Mesh(new THREE.TorusGeometry(r,.12,8,48),new THREE.MeshBasicMaterial({color:c}));tor.rotation.x=Math.PI/2;tor.position.copy(a);T.gF.add(tor);T.anim.push(t=>{tor.position.y=.3+Math.abs(Math.sin(t/400))*1.2});
   const s=sprite(e.name||'Ability','',e.k==='strat'?'#ffd23f':'#9bd',1.25);s.scale.set(6,1.6,1);s.position.set(a.x,hgt(e.u)+3.4,a.z);T.gF.add(s)}
  else if(e.k==='explode'&&e.u){const a=P(e.u,1);if(!a)return;const m=new THREE.Mesh(new THREE.SphereGeometry(3,20,14),new THREE.MeshBasicMaterial({color:0xff9a2e,transparent:true,opacity:.35}));m.position.copy(a);T.gF.add(m);T.anim.push(t=>{const s=.6+((t/600)%1)*.6;m.scale.set(s,s,s)})}
  else if(e.k==='arrive'&&e.u){const a=P(e.u,.2);if(!a)return;const m=new THREE.Mesh(new THREE.RingGeometry(1.5,1.8,32),new THREE.MeshBasicMaterial({color:c,side:THREE.DoubleSide,transparent:true}));m.rotation.x=-Math.PI/2;m.position.copy(a);T.gF.add(m);T.anim.push(t=>{const s=1+((t/600)%1)*1.5;m.scale.set(s,s,s)})}
 });
}
function frame3d(t){const o=T.orb;
 if(camMode==='follow'){const f=F(),q=liveP(),n=f.events.length;let tgt=null;
  for(let i=0;i<n;i++){const[st,en]=evWin(i,n);if(q>=st&&q<=en&&f.events[i].u&&f.events[i].k!=='move'){const p=posNow(f.events[i].u);if(p)tgt=W3(p.x,p.y);break}}
  if(tgt){o.tx+=(tgt[0]-o.tx)*.05;o.tz+=(tgt[1]-o.tz)*.05;o.dist+=(36-o.dist)*.03}}
 T.cam.position.set(o.tx+o.dist*Math.cos(o.el)*Math.sin(o.az),o.dist*Math.sin(o.el),o.tz+o.dist*Math.cos(o.el)*Math.cos(o.az));T.cam.lookAt(o.tx,0,o.tz);
 T.anim.forEach(a=>a(t));T.R.render(T.sc,T.cam)}
$('#v2').onclick=()=>set3d(false);$('#v3').onclick=()=>set3d(true);
$('#vp').onclick=()=>{showPhoto=!showPhoto;drawStatic();render()};
