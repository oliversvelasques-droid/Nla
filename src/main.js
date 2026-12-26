import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MMDLoader} from 'three/examples/jsm/loaders/MMDLoader.js';
import Peer from 'peerjs';
import * as SU from 'three/examples/jsm/utils/SkeletonUtils.js';
import {ITENS,FALAS,NOITES} from './data.js';

const $=id=>document.getElementById(id);
const rnd=(a,b)=>a+Math.random()*(b-a), pick=a=>a[Math.floor(Math.random()*a.length)];
const R$=c=>'R$ '+(c/100).toFixed(2).replace('.',',');
const cents=p=>Math.round(p*100);

// ---------- renderer ----------
const cv=$('c');
const R=new THREE.WebGLRenderer({canvas:cv,antialias:false,powerPreference:'high-performance'});
R.autoClear=false;
const RH=240;
const scene=new THREE.Scene(), cam=new THREE.PerspectiveCamera(70,16/9,.05,60);
scene.add(cam);
const FOG=new THREE.FogExp2(0x07090d,.075);
scene.fog=FOG; scene.background=new THREE.Color(0x07090d);
const aScene=new THREE.Scene(), aCam=new THREE.PerspectiveCamera(60,16/9,.02,10);
function resize(){const w=innerWidth,h=innerHeight;const rw=Math.max(160,Math.round(RH*w/h));R.setSize(rw,RH,false);cam.aspect=aCam.aspect=rw/RH;cam.updateProjectionMatrix();aCam.updateProjectionMatrix();}
addEventListener('resize',resize);resize();

// ---------- PSX material ----------
const BAY='float bay[16]=float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);';
function psxPatch(m){
  m.onBeforeCompile=sh=>{
    sh.vertexShader=sh.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
      vec4 q_=gl_Position; vec2 g_=vec2(176.,132.); q_.xy=floor(q_.xy/q_.w*g_+.5)/g_*q_.w; gl_Position=q_;`);
    sh.fragmentShader=sh.fragmentShader.replace('#include <dithering_fragment>',`
      ${BAY}
      int bx_=int(mod(gl_FragCoord.x,4.)), by_=int(mod(gl_FragCoord.y,4.));
      float b_=bay[by_*4+bx_]/16.;
      gl_FragColor.rgb=floor(gl_FragColor.rgb*22.+b_)/22.;
      #include <dithering_fragment>`);
  };
  return m;
}
function nearest(t){if(t){t.magFilter=t.minFilter=THREE.NearestFilter;t.generateMipmaps=false;if(t.image)t.needsUpdate=true;}return t;}
function psxMat(o,extra={}){
  const m=new THREE.MeshLambertMaterial(Object.assign({map:nearest(o.map)||null,color:o.color?o.color.clone():new THREE.Color(1,1,1),
    transparent:!!o.transparent,opacity:o.opacity??1,alphaTest:o.alphaTest||0,vertexColors:!!o.vertexColors,side:o.side},extra));
  return psxPatch(m);
}
function conv(root,extra){root.traverse(o=>{if(o.isMesh||o.isSkinnedMesh){o.material=Array.isArray(o.material)?o.material.map(m=>psxMat(m,extra)):psxMat(o.material,extra);o.frustumCulled=!o.isSkinnedMesh;}});return root;}
const TL=new THREE.TextureLoader();
function tex(n,rx=1,ry=1){const t=TL.load('tex/'+n);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(rx,ry);return nearest(t);}
function mat(color,map,extra){const m=new THREE.MeshLambertMaterial(Object.assign({color,map:map||null},extra));return psxPatch(m);}

// ---------- loading ----------
const GL=new GLTFLoader();
const load=u=>new Promise((ok,er)=>GL.load(u,ok,undefined,er));
let PROPS={},KIT={},CAR,ARMS,UAL1,UAL2,DIEGO,ARROW,CLIPS={},ACC={},MD={},pcGrp=null;
let diego=null,diegoDone=false,diegoAt=-1,tstop=false,tpaused=false;

function indexProps(g){g.scene.traverse(o=>{if(o.isMesh){o.geometry.computeBoundingBox();PROPS[o.name]=o;}});}
function prop(name,size=.28){
  const src=PROPS[name]; if(!src){const m=new THREE.Mesh(new THREE.BoxGeometry(size,size,size),mat(0x888888));m.position.y=size/2;const g=new THREE.Group();g.add(m);return g;}
  const m=src.clone(); const b=src.geometry.boundingBox; const mx=Math.max(b.max.x-b.min.x,b.max.y-b.min.y,b.max.z-b.min.z)||1;
  const g=new THREE.Group(); const s=size/mx; m.scale.setScalar(s); g.add(m); return g;
}
function kitPanel(name){
  const src=KIT[name]; if(!src) return new THREE.Group();
  const g=src.clone(true); return g;
}
function indexKit(g){
  g.scene.updateMatrixWorld(true);
  g.scene.traverse(o=>{
    if(!o.isMesh) return;
    const b=new THREE.Box3().setFromObject(o); const holder=new THREE.Group();
    const c=o.clone(); c.matrixAutoUpdate=false; c.matrix.copy(o.matrixWorld);
    c.matrix.premultiply(new THREE.Matrix4().makeTranslation(-b.min.x,-b.min.y,-b.max.z-0)); // z: -2..0 -> -2..0 shifted so max z=0
    c.matrix.premultiply(new THREE.Matrix4().makeTranslation(0,0,2));
    c.matrixAutoUpdate=false; holder.add(c); holder.name=o.name; KIT[o.name]=holder;
  });
}

// ---------- world ----------
const colliders=[]; const inter=[]; // interactables: {m, label(), act()}
function addCol(x0,z0,x1,z1){colliders.push([Math.min(x0,x1),Math.min(z0,z1),Math.max(x0,x1),Math.max(z0,z1)]);}
function box(w,h,d,m,x,y,z,col){const b=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);b.position.set(x,y,z);scene.add(b);if(col)addCol(x-w/2,z-d/2,x+w/2,z+d/2);return b;}
function proxy(w,h,d,x,y,z,it){const p=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),new THREE.MeshBasicMaterial({visible:false}));p.position.set(x,y,z);p.userData.it=it;scene.add(p);inter.push(p);return p;}

function rcMesh(key,pat){const gl=MD[key];if(!gl)return null;let src=null;gl.scene.traverse(o=>{if(!src&&o.isMesh&&o.name.includes(pat))src=o;});if(!src)return null;
  const g=src.geometry.clone();g.applyMatrix4(src.matrixWorld);g.computeBoundingBox();const b=g.boundingBox;g.translate(-(b.min.x+b.max.x)/2,-b.min.y,-(b.min.z+b.max.z)/2);g.computeBoundingBox();return new THREE.Mesh(g,src.material);}
function fitModel(key,o){const gl=MD[key];if(!gl)return null;const inner=gl.scene.clone(true),g=new THREE.Group();g.add(inner);inner.rotation.y=o.ry||0;g.updateMatrixWorld(true);
  let b=new THREE.Box3().setFromObject(g);const sz=b.getSize(new THREE.Vector3());const sc=o.h?o.h/sz.y:(o.w?o.w/sz.x:o.d/sz.z);g.scale.setScalar(sc);g.updateMatrixWorld(true);
  b=new THREE.Box3().setFromObject(g);const c=b.getCenter(new THREE.Vector3());g.position.set(-c.x,-b.min.y,-c.z);const w=new THREE.Group();w.add(g);return w;}
const lights=[];
let streetLights=[];
let shutter, glass, slots=[], breakerBox, phoneObj, noteObj, counterBtn;
const W={x0:-6,x1:6,z0:-9,z1:5};

function wallRun(style,x0,z0,x1,z1,floors=1,variants){
  // run of 2m panels along x or z
  const alongX=Math.abs(x1-x0)>Math.abs(z1-z0); const n=Math.round(Math.max(Math.abs(x1-x0),Math.abs(z1-z0))/2);
  for(let f=0;f<floors;f++)for(let i=0;i<n;i++){
    let name=style+'_wall';
    if(variants&&Math.random()<variants) name=style+'_window'+String(1+Math.floor(Math.random()*12)).padStart(2,'0');
    if(f==0&&variants&&i==Math.floor(n/2)&&floors>0&&Math.random()<.5) name=style+'_door0'+(1+Math.floor(Math.random()*3));
    const p=kitPanel(name);
    if(alongX){p.rotation.y=Math.PI/2;p.position.set(Math.min(x0,x1)+i*2,f*2,z0);}
    else{p.position.set(x0,f*2,Math.min(z0,z1)+i*2);}
    scene.add(p);
  }
}
function building(cx,cz,nx,nz,floors,style){
  const x0=cx-nx,x1=cx+nx,z0=cz-nz,z1=cz+nz;
  wallRun(style,x0,z0,x1,z0,floors,.35);wallRun(style,x0,z1,x1,z1,floors,.35);
  wallRun(style,x0,z0,x0,z1,floors,.3);wallRun(style,x1,z0,x1,z1,floors,.3);
  box(nx*2+.4,.3,nz*2+.4,mat(0x1a1a1c),cx,floors*2+.1,cz);
  box(nx*2,floors*2,nz*2,mat(0x050506),cx,floors,cz); // dark core hides interior
  addCol(x0-.2,z0-.2,x1+.2,z1+.2);
}


// ---------- front wall / windows ----------
const WIN=[];
function cvTex(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;const t=new THREE.CanvasTexture(c);nearest(t);return {c,t,g:c.getContext('2d')};}
function grimeTex(){
  const o=cvTex(128,128),g=o.g;g.clearRect(0,0,128,128);
  for(let k=0;k<55;k++){g.fillStyle='rgba('+(120+rnd(0,40)|0)+','+(120+rnd(0,30)|0)+',100,'+rnd(.25,.7).toFixed(2)+')';g.beginPath();g.arc(rnd(0,128),rnd(0,128),rnd(3,16),0,7);g.fill();}
  g.strokeStyle='rgba(90,85,70,.5)';g.lineWidth=2;for(let k=0;k<14;k++){const x=rnd(0,128);g.beginPath();g.moveTo(x,rnd(0,40));g.lineTo(x+rnd(-4,4),rnd(60,128));g.stroke();}
  o.t.needsUpdate=true;return o.t;
}
function setDirt(w,d){w.dirt=Math.max(0,Math.min(1,d));w.grime.material.opacity=w.dirt*.95;w.pane.material.opacity=.1+.15*w.dirt;}
function dirtAvg(){return WIN.length?WIN.reduce((a,w)=>a+w.dirt,0)/WIN.length:0;}
function buildFront(){
  const wmx=mat(0xb8bcb0,tex('Plaster_02.jpg',2,1.5)); const z=W.z1;
  const seg=(x0,x1,y0,y1)=>box(x1-x0,y1-y0,.2,wmx,(x0+x1)/2,(y0+y1)/2,z);
  [[-6,-5.65],[-4.15,-3.35],[-1.85,-1.5],[-.3,.75],[2.25,3.25],[4.75,6]].forEach(q=>seg(q[0],q[1],0,3));
  seg(-1.5,-.3,2.6,3);
  [[-5.65,-4.15],[-3.35,-1.85],[.75,2.25],[3.25,4.75]].forEach((w,i)=>{
    seg(w[0],w[1],0,1.0);seg(w[0],w[1],2.4,3);
    const cx=(w[0]+w[1])/2;
    const pane=new THREE.Mesh(new THREE.PlaneGeometry(1.5,1.4),new THREE.MeshBasicMaterial({color:0x7a9ab0,transparent:true,opacity:.2,depthWrite:false,side:THREE.DoubleSide}));pane.position.set(cx,1.7,z);scene.add(pane);
    const grime=new THREE.Mesh(new THREE.PlaneGeometry(1.5,1.4),new THREE.MeshBasicMaterial({map:grimeTex(),transparent:true,opacity:.5,depthWrite:false,side:THREE.DoubleSide}));grime.position.set(cx,1.7,z-.12);scene.add(grime);
    const o={pane,grime,dirt:.3};WIN.push(o);setDirt(o,rnd(.2,.5));
    proxy(1.5,1.4,.5,cx,1.7,z-.3,{label:()=>'Limpar vidro ('+Math.round(o.dirt*100)+'% sujo)',act:()=>cleanWin(o)});
  });
  shutter=box(1.25,3,.12,mat(0x555a60,tex('Metal_08.jpg',1,2)),-.9,1.5,z);shutter.scale.y=.001;shutter.position.y=3;
  addCol(-6,z-.1,-1.5,z+.1);addCol(-.3,z-.1,6,z+.1);
}
function cleanWin(w){
  if(w.dirt<.05){toast('Este vidro já está limpo.');return;}
  setDirt(w,0);armAct('push.R');blip(800,.18,'sine',.06);setTimeout(()=>blip(1000,.12,'sine',.05),160);
  toast(dirtAvg()<.08?'Vidros brilhando. Está silencioso lá fora...':'Vidro limpo.',2200);
}

// ---------- checkout: belt, PC, cash register ----------
let mqO,beltTex,beltMove=0,pcO,rgO,drawer,drawerK=0,drawerOpen=false;
const BELT_X=[3.1,2.7,2.3,1.9];
function lcd(o,lines,col){const g=o.g,h=o.c.height,w=o.c.width;g.fillStyle='#04140a';g.fillRect(0,0,w,h);g.fillStyle=col||'#5dff9c';
  const fs=Math.max(8,Math.floor(h/(lines.length+.5)));g.font='bold '+fs+'px monospace';lines.forEach((l,i)=>g.fillText(l,4,fs*(i+1)));o.t.needsUpdate=true;}
function updScreens(){
  if(!pcO)return;
  if(mqO){if(reg&&reg.stage===2)lcd(mqO,reg.cs==='ok'?['OK!']:['TOTAL',(reg.total/100).toFixed(2)],reg.cs==='ok'?'#8f8':'#5dff9c');else lcd(mqO,['PAGUE','AQUI']);}
  if(pcBroken)lcd(pcO,['PC QUEBRADO','0xC0000005','Aguardando','conserto'],'#ff5050');
  if(reg){const r=reg;if(!pcBroken)lcd(pcO,['CAIXA 01'].concat(r.scanned.slice(-3).map(i=>i.nome.slice(0,16)+' '+(i.preco).toFixed(2)),['TOTAL '+(r.total/100).toFixed(2)]));
    lcd(rgO,r.stage===1?['TROCO',((r.paid-r.total)/100).toFixed(2)]:['TOTAL',(r.total/100).toFixed(2)]);}
  else {if(!pcBroken)lcd(pcO,['MERCADINHO','BOA NOITE 24H','','CAIXA LIVRE']);lcd(rgO,['0.00']);}
}
function buildCheckout(){
  const T=(n,x=1,y=1)=>tex(n,x,y);
  const m1=mat(0xffffff,T('Plastic_01.png')),m4=mat(0xffffff,T('Plastic_04.png')),m6=mat(0xffffff,T('Plastic_06.png')),mm3=mat(0xffffff,T('Metal_03.png')),mm5=mat(0xffffff,T('Metal_05.png'));
  // esteira
  beltTex=tex('Wire.png',5,1);
  box(1.9,.05,.4,mat(0xffffff,beltTex),2.5,1.03,3.2);
  box(1.9,.06,.03,mm3,2.5,1.05,3.0);box(1.9,.06,.03,mm3,2.5,1.05,3.4);
  box(.2,.14,.42,mm3,1.45,1.07,3.2);box(.16,.01,.3,new THREE.MeshBasicMaterial({color:0xff2020}),1.45,1.145,3.2);
  box(.04,.2,.04,mm3,1.45,1.17,3.38);
  // PC
  pcO=cvTex(128,96);rgO=cvTex(96,32);
  let mon;
  if(MD.pc90){
    const o=fitModel('pc90',{w:.95,ry:Math.PI});o.position.set(2.5,1.0,2.85);scene.add(o);o.updateMatrixWorld(true);pcGrp=o;
    let fm=null;o.traverse(m=>{if(m.isMesh&&m.name.startsWith('Cube001'))fm=m;});
    if(fm){const bb=new THREE.Box3().setFromObject(fm),sz=bb.getSize(new THREE.Vector3()),c=bb.getCenter(new THREE.Vector3());
      const sc=new THREE.Mesh(new THREE.PlaneGeometry(sz.x*.8,sz.y*.68),new THREE.MeshBasicMaterial({map:pcO.t}));sc.position.set(c.x,c.y+sz.y*.05,bb.min.z-.004);sc.rotation.y=Math.PI;scene.add(sc);o.attach(sc);}
    mon=new THREE.Mesh(new THREE.BoxGeometry(.7,.6,.5),new THREE.MeshBasicMaterial({visible:false}));mon.position.set(2.4,1.3,2.85);scene.add(mon);
  }else{
  box(.2,.04,.2,m1,2.3,1.02,2.9);box(.08,.1,.08,m1,2.3,1.07,2.9);
  mon=box(.56,.44,.34,m1,2.3,1.34,2.9);monMesh=mon;
  const sc=new THREE.Mesh(new THREE.PlaneGeometry(.46,.34),new THREE.MeshBasicMaterial({map:pcO.t}));sc.position.set(2.3,1.35,2.9-.172);sc.rotation.y=Math.PI;scene.add(sc);
  box(.44,.025,.15,m4,2.3,1.0125,2.62);box(.06,.02,.09,m4,2.65,1.011,2.64);
  box(.2,.42,.38,m6,2.85,1.21,2.95);box(.03,.03,.01,new THREE.MeshBasicMaterial({color:0x40ff60}),2.9,1.3,2.755);
  }
  const use={label:()=>cur&&cur.st==='espera'?'Atender cliente':(cur?'Caixa':'Caixa (sem cliente)'),act:()=>{if(cur&&cur.st==='espera')startServe(false);else toast('Nenhum cliente no balcão.');}};
  mon.userData.it=use;inter.push(mon);
  // caixa registradora
  box(.52,.1,.46,m1,4.0,1.15,2.85,true);
  const keys=box(.52,.05,.26,m4,4.0,1.22,2.76);keys.rotation.x=.3;
  box(.05,.14,.05,mm3,4.0,1.27,2.98);box(.32,.13,.05,m6,4.0,1.38,2.98);
  const rs=new THREE.Mesh(new THREE.PlaneGeometry(.26,.08),new THREE.MeshBasicMaterial({map:rgO.t}));rs.position.set(4.0,1.38,2.98-.027);rs.rotation.y=Math.PI;scene.add(rs);
  drawer=new THREE.Group();
  const tray=new THREE.Mesh(new THREE.BoxGeometry(.46,.06,.4),mm3);drawer.add(tray);
  const fr=new THREE.Mesh(new THREE.BoxGeometry(.5,.09,.03),mm5);fr.position.set(0,0,-.215);drawer.add(fr);
  [0x6a9a6a,0xb0a070,0x7a8a9a,0xa07070].forEach((c,i)=>{const b=new THREE.Mesh(new THREE.BoxGeometry(.09,.05,.3),mat(c));b.position.set(-.16+i*.105,.035,.0);drawer.add(b);});
  drawer.position.set(4.0,1.06,2.85);scene.add(drawer);
  const rg=proxy(.6,.4,.5,4.0,1.2,2.85,use);
  mqO=cvTex(64,48);
  box(.13,.05,.2,m4,4.75,1.025,3.15);
  const mq=new THREE.Mesh(new THREE.PlaneGeometry(.09,.07),new THREE.MeshBasicMaterial({map:mqO.t}));mq.rotation.x=-Math.PI/2;mq.position.set(4.75,1.052,3.1);scene.add(mq);
  box(.09,.012,.05,mm3,4.75,1.052,3.22);
  updScreens();
}

function buildWorld(){
  scene.add(new THREE.AmbientLight(0x506078,2.2));
  const moon=new THREE.DirectionalLight(0x445a88,.35);moon.position.set(-5,10,6);scene.add(moon);
  // floor/ceiling
  const fl=box(12,.6,14,mat(0xffffff,tex('Tiles_02.jpg',6,7)),0,-.3,-2);
  box(12,.1,14,mat(0x888a90,tex('Plaster_02.jpg',6,7)),0,3.05,-2);
  // walls: kit panels (back, left, right) – interior side shows through double side
  const gm=THREE.DoubleSide;
  const wm=mat(0xc9cfc4,tex('Plaster_02.jpg',3,1.5),{side:gm});
  box(12,3,.2,wm,0,1.5,W.z0-.1); box(.2,3,14,wm,W.x0-.1,1.5,-2); box(.2,3,14,wm,W.x1+.1,1.5,-2);
  addCol(-6.5,-9.5,6.5,-8.95);addCol(-6.5,-9.5,-5.95,5.5);addCol(5.95,-9.5,6.5,5.5);
  // exterior facade layer using kit panels
  wallRun('GreyPlaster',-6.2,-9.3,6.2,-9.3,1,.0);
  buildFront();
  // counter
  const cm=mat(0x8a6a48,tex('Wood_13.jpg',3,1));
  box(4.6,.95,.7,cm,3.3,.475,3.0,true);box(4.6,.06,.85,mat(0x30343a,tex('Metal_08.jpg',2,1)),3.3,.97,3.0);
  buildCheckout();
  counterBtn=box(.16,.06,.16,new THREE.MeshBasicMaterial({color:0xff2020}),1.2,1.0,2.85);
  counterBtn.userData.it={label:()=>'Trancar vidro',act:()=>lockGlass()};inter.push(counterBtn);
  // gondolas
  const sm=mat(0x59616b,tex('Metal_01.jpg',2,1)), sh=mat(0x7a8088,tex('Metal_08.jpg',2,1));
  const gl=[[-3,-1.6],[-3,.4],[3,-1.6],[3,.4]];
  let idx=0; const order=[];
  ITENS.forEach(it=>{order.push(it.id);if(it.id==='sal'||it.id==='guarana'||it.id==='pao'){order.push(it.id);order.push(it.id);}});
  const GL=4.8,GN=6;
  gl.forEach(([gx,gz],gi)=>{
    box(GL,1.9,.1,sm,gx,.95,gz,false);
    box(GL,1.9,.9,mat(0,null,{visible:false}),gx,.95,gz,true).visible=false;
    for(let l=0;l<4;l++){ box(GL,.04,.9,sh,gx,.15+l*.6,gz); }
    for(const side of [-1,1])for(let lv=0;lv<3;lv++){
      for(let k=0;k<GN;k++){
        const id=order[idx++%order.length]; const item=ITENS.find(i=>i.id===id);
        const x=gx-GL/2+.45+k*(GL-.9)/(GN-1), y=.15+.6*lv+.06, z=gz+side*.27;
        const s={id,x,y,z,side,item,filled:true,meshes:[],px:x,pz:z+side*.1};
        const pm=prop(item.prop,.36);pm.position.set(x,y,z);pm.rotation.y=side>0?Math.PI:0;scene.add(pm);s.meshes.push(pm);
        s.p=proxy(.75,.5,.5,x,y+.2,z,{label:()=>slotLabel(s),act:()=>slotAct(s)});
        slots.push(s);
      }
    }
  });
  // depósito wall (z=-3) with door gap x -5.2..-3.8
  const dm=mat(0xaab0a8,tex('Plaster_02.jpg',2,1.5),{side:gm});
  box(.8,3,.2,dm,-5.6,1.5,-3,true);box(8.6,3,.2,dm,1.7,1.5,-3,true);box(2.6,.6,.2,dm,-3.9,2.7,-3);
  // armazém: prateleiras de ferro com caixas de reposição
  const bm=mat(0xb08a5a,tex('Paper.jpg',1,1)),wsm=mat(0x4a5058,tex('Metal_01.jpg',2,1)),wpl=mat(0x6a7078,tex('Metal_08.jpg',2,1));
  whBoxes=[];let uIdx=0;
  const unit=(cx,cz,len,dep,alongX)=>{
    const lx=alongX?len:dep,lz=alongX?dep:len;
    const shm=rcMesh('storage','Storage_Shelves_0'+(1+(uIdx++%4)));
    if(shm){shm.scale.set(len/2.14,1,dep/.64);shm.position.set(cx,0,cz);if(!alongX)shm.rotation.y=Math.PI/2;scene.add(shm);}
    else{[.25,.95,1.65].forEach(y=>box(lx,.05,lz,wpl,cx,y,cz));
    [-1,1].forEach(sg=>{const ux=alongX?cx+sg*(len/2-.03):cx,uz=alongX?cz:cz+sg*(len/2-.03);box(alongX?.06:dep,1.9,alongX?dep:.06,wsm,ux,.95,uz);});}
    box(lx,1.9,lz,mat(0,null,{visible:false}),cx,.95,cz,true).visible=false;
    const n=Math.floor(len/.8);
    [0,1].forEach(lv=>{for(let k=0;k<n;k++){const off=-len/2+.4+k*(len-.8)/Math.max(1,n-1);
      const bx=alongX?cx+off:cx,bz=alongX?cz:cz+off;
      let b=rcMesh('storage','Cardboard_box_0'+(1+((lv+k+uIdx)%4)));
      if(b){const bs=b.geometry.boundingBox.getSize(new THREE.Vector3());b.scale.setScalar(.44/Math.max(bs.x,bs.y,bs.z));b.position.set(bx,.62+.5*lv,bz);b.rotation.y=(k%2?.3:-.2)+(alongX?0:Math.PI/2);scene.add(b);}
      else b=box(alongX?.58:.46,.45,alongX?.46:.58,bm,bx,.25+.7*lv+.25,bz);
      b.userData.it={label:()=>boxUsed?'Caixa (só uma por noite)':(carry?'Você já está com uma caixa':'Pegar caixa de reposição'),act:()=>pickBox(b)};
      inter.push(b);whBoxes.push(b);}});
  };
  unit(-4,-8.6,3.4,.6,true);unit(-.4,-8.6,3.4,.6,true);unit(3.1,-8.6,2.4,.6,true);
  unit(-5.65,-6.4,3,.6,false);unit(5.65,-6.0,2.6,.6,false);
  // flecha quebrada, escondida atrás de caixas no canto do armazém
  if(ARROW){
    R.localClippingEnabled=true;
    const crm=mat(0xa07c50,tex('Paper.jpg',1,1));
    box(.7,.55,.7,crm,5.55,.275,-8.6,true);box(.5,.4,.5,crm,5.5,.75,-8.55);box(.55,.45,.55,crm,4.75,.225,-8.68,true);
    const mk=(keepTop,px,pz,ry,rz)=>{
      const ag=new THREE.Group(),inner=ARROW.scene.clone(true);ag.add(inner);
      {const z0=new THREE.Box3().setFromObject(ag).getSize(new THREE.Vector3());if(z0.y<Math.max(z0.x,z0.z))inner.rotation.x=-Math.PI/2;ag.updateMatrixWorld(true);}
      let bb=new THREE.Box3().setFromObject(ag);const sz=bb.getSize(new THREE.Vector3());ag.scale.setScalar(1.5/Math.max(.01,sz.y));ag.updateMatrixWorld(true);
      bb=new THREE.Box3().setFromObject(ag);const c0=bb.getCenter(new THREE.Vector3());ag.position.set(-c0.x,-c0.y,-c0.z);
      const w=new THREE.Group();w.add(ag);w.position.set(px,.09,pz);w.rotation.set(0,ry,rz);scene.add(w);w.updateMatrixWorld(true);
      const pl=new THREE.Plane(new THREE.Vector3(0,keepTop?1:-1,0),0).applyMatrix4(ag.matrixWorld);
      inner.traverse(o=>{if(o.isMesh){o.frustumCulled=false;o.material=o.material.clone();const m=o.material;m.clippingPlanes=[pl];m.side=THREE.DoubleSide;m.metalness=0;if(m.map){m.emissive=new THREE.Color(1,1,1);m.emissiveMap=m.map;m.emissiveIntensity=.3;}}});
      return w;
    };
    mk(true,4.55,-8.25,.35,Math.PI/2);mk(false,5.4,-8.0,-.6,-Math.PI/2);
    proxy(1.8,.5,.9,5.0,.3,-8.15,{label:()=>(diego||arrowBusy)?'':'Tocar na flecha quebrada',act:arrowAct});
  }
  // breaker box
  breakerBox=box(.5,.7,.15,mat(0x40454a),5.9,1.5,-3.8);
  breakerBox.userData.it={label:()=>blackout?'Religar disjuntor':'Quadro de força',act:()=>{if(blackout)fixBreaker();else toast('O disjuntor está ligado.');}};inter.push(breakerBox);
  box(.12,.12,.12,new THREE.MeshBasicMaterial({color:0xff3030}),5.82,1.7,-3.8);
  // cold room door
  const cd=box(.12,2.1,1.1,mat(0xd0d6da,tex('Metal_08.jpg',1,2)),-5.88,1.05,-4.0);
  cd.userData.it={label:()=>'Câmara fria',act:()=>toast(nightIdx>=2?'Alguém bate do outro lado...':'Trancada. A chave não está aqui.')};inter.push(cd);
  // phone + note on counter
  phoneObj=prop('Radio_01',.3);phoneObj.position.set(5.3,1.0,3.05);scene.add(phoneObj);
  const pp=proxy(.5,.4,.4,5.3,1.15,3.05,{label:()=>ringing?'Atender telefone':'Telefone',act:()=>{if(ringing)answerPhone();else toast('Sem sinal. Só chia.');}});
  noteObj=box(.3,.01,.2,new THREE.MeshBasicMaterial({color:0xf4eed0}),4.75,1.01,2.75);noteObj.visible=false;
  noteObj.userData.it={label:()=>'Ler bilhete',act:()=>{toast('"Não deixe o estoque de sal acabar."');}};inter.push(noteObj);
  const hn={label:()=>'Ler papel amassado',act:()=>{G.tip=true;armAct('grab.R');toast('"vidro limpo afasta essas criaturas estranhas e agrada o chefinho :) — dica de funcionário pra funcionário"',9000);}};
  const hp=box(.32,.012,.22,new THREE.MeshBasicMaterial({color:0xe8e0c0}),4.95,.012,-4.7);hp.rotation.y=.5;
  proxy(.7,.5,.6,4.95,.25,-4.7,hn);
  broomObj=prop('Broom',1.5);broomObj.position.set(1.4,0,-4.7);broomObj.rotation.z=.1;scene.add(broomObj);broomObj.visible=false;
  proxy(.6,1.7,.6,1.4,.85,-4.65,{label:()=>broomObj.visible?'Pegar vassoura':'',act:()=>{if(!broomObj.visible)return;hasBroom=true;broomObj.visible=false;if(armBroom)armBroom.visible=true;armAct('grab.R');toast('Vassoura pega! Varra as sujeiras do chão (e use no moleque, se ele aparecer).',5000);}});
  // decor
  const pl=prop('Plants',1.0);pl.position.set(-5.3,0,4.3);scene.add(pl);
  const tv=prop('TV',.7);tv.position.set(5.3,1.8,-1);tv.rotation.y=-Math.PI/2;scene.add(tv);
  for(let i=0;i<3;i++){const pt=prop('Paintings'+(i?'_0'+i:''),.8);pt.position.set(-5.9,1.8,-1.5+i*1.8);pt.rotation.y=Math.PI/2;scene.add(pt);}
  // ceiling lights (emissive fixtures + point lights)
  [[-3,-1],[3,-1],[-3,3],[3,1.5]].forEach(([x,z])=>{
    box(1.2,.06,.3,new THREE.MeshBasicMaterial({color:0xdfffe6}),x,2.95,z);
    const L=new THREE.PointLight(0xcfeede,20,11,1.4);L.position.set(x,2.6,z);scene.add(L);lights.push(L);L.userData.base=20;
  });
  const DL=new THREE.PointLight(0xffd8a0,22,13,1.3);DL.position.set(0,2.6,-6.2);scene.add(DL);lights.push(DL);DL.userData.base=22;
  // outside: ground, road, buildings
  box(140,.1,140,mat(0x2a3028,tex('Marble_01.png',34,34)),0,-.65,12);
  const yl=new THREE.MeshBasicMaterial({color:0xd8c050}),wl=new THREE.MeshBasicMaterial({color:0xb9b9b0});
  box(70,.4,6.8,mat(0x2e2f34,tex('Tiles_02.jpg',18,1.6)),0,-.2,10.7);            // asfalto
  box(70,.5,2.1,mat(0x9a9ca2,tex('Tiles_02.jpg',46,1.4)),0,-.11,6.05);            // calçada elevada
  box(70,.24,.22,mat(0x74767c,tex('Tiles_02.jpg',70,.2)),0,.04,7.2);              // meio-fio
  for(let i=-6;i<=6;i++){box(2.2,.012,.2,yl,i*5,.162,7.2);box(1.6,.01,.16,yl,i*5,.02,10.7);}
  box(70,.01,.12,wl,0,.015,7.6);box(70,.01,.12,wl,0,.015,13.8);
  for(let i=0;i<7;i++)box(2.4,.01,.45,wl,-.9,.02,7.95+i*.85);                       // faixa de pedestres
  [[-6,10],[6.5,12.2]].forEach(([x,z])=>{const m=new THREE.Mesh(new THREE.CylinderGeometry(.45,.45,.02,10),mat(0x1a1b1e));m.position.set(x,.02,z);scene.add(m);});
  [-8,5,9.5].forEach(x=>box(.7,.02,.28,mat(0x141518),x,.02,7.45));
  [[3,12.5,1.3,.7],[-4.5,9.4,1.0,.5]].forEach(([x,z,w,d])=>{const m=new THREE.Mesh(new THREE.PlaneGeometry(w,d),new THREE.MeshBasicMaterial({color:0x0a1018,transparent:true,opacity:.45}));m.rotation.x=-Math.PI/2;m.position.set(x,.012,z);scene.add(m);});
  building(-14,-1,4,5,2,'RedBrick');building(14,-1,4,5,2,'OrangePlaster');
  building(-8,22,6,3,3,'GreyBrick');building(8,22,4,3,2,'RedPlaster');building(22,16,3,4,2,'GreyPlaster');building(-24,14,3,4,3,'RedBrick');
  building(0,-22,10,4,2,'GreyPlaster');
  // street lamps
  [[-7.5,6.8],[7.5,6.8]].forEach(([x,z])=>{box(.12,4.2,.12,mat(0x202226),x,2.1,z);box(.6,.1,.3,new THREE.MeshBasicMaterial({color:0xffe8a0}),x,4.2,z);
    const L=new THREE.PointLight(0xffd890,9,13,1.5);L.position.set(x,3.9,z+.5);scene.add(L);streetLights.push(L);L.userData.base=9;});
  { const AL=new THREE.PointLight(0x9ab0c0,10,12,1.4);AL.position.set(0,3,-12.5);scene.add(AL);}
  addCol(-9.6,8.3,-5.4,10.2);
  // car
  if(CAR){CAR.position.set(-7.5,0,9.2);CAR.rotation.y=.12;scene.add(CAR);}
  const tr=prop('Trash_can',.9);tr.position.set(-4.8,.14,6.2);scene.add(tr);
  // sign
  const sg=document.createElement('canvas');sg.width=256;sg.height=64;const g=sg.getContext('2d');g.fillStyle='#101418';g.fillRect(0,0,256,64);g.fillStyle='#fff5a0';g.font='bold 30px monospace';g.textAlign='center';g.fillText('MERCADINHO',128,28);g.fillStyle='#ff6a6a';g.fillText('BOA NOITE 24H',128,58);
  const st=new THREE.CanvasTexture(sg);nearest(st);
  box(5,1.25,.1,new THREE.MeshBasicMaterial({map:st}),0,3.6,W.z1+.2);
  buildOutside();
}
function buildOutside(){
  const mm=mat(0x30343a,tex('Metal_08.jpg',1,1)),SW=.14;
  // toldo listrado na entrada
  { const c=document.createElement('canvas');c.width=64;c.height=8;const g=c.getContext('2d');for(let i=0;i<8;i++){g.fillStyle=i%2?'#e8e0c8':'#b02a2a';g.fillRect(i*8,0,8,8);}
    const t=new THREE.CanvasTexture(c);nearest(t);const a=new THREE.Mesh(new THREE.BoxGeometry(5.4,.06,1.7),new THREE.MeshBasicMaterial({map:t}));a.position.set(-.3,2.72,5.85);a.rotation.x=.2;scene.add(a);
    [-2.8,2.2].forEach(x=>box(.05,2.5,.05,mm,x,1.4,6.6)); }
  // ponto de ônibus
  box(.07,2.4,.07,mm,-12.9,SW+1.2,5.5);box(.07,2.4,.07,mm,-10.1,SW+1.2,5.5);box(.07,2.4,.07,mm,-12.9,SW+1.2,6.6);box(.07,2.4,.07,mm,-10.1,SW+1.2,6.6);
  box(3.1,.08,1.3,mat(0x3a5a7a),-11.5,SW+2.44,6.05);
  box(2.8,1.5,.03,new THREE.MeshBasicMaterial({color:0x88aacc,transparent:true,opacity:.22}),-11.5,SW+1.35,5.5);
  box(2.4,.07,.42,mat(0x7a5a3a,tex('Wood_13.jpg',2,1)),-11.5,SW+.55,5.8);box(.06,.4,.36,mm,-12.5,SW+.33,5.8);box(.06,.4,.36,mm,-10.5,SW+.33,5.8);
  { const c=document.createElement('canvas');c.width=64;c.height=64;const g=c.getContext('2d');g.fillStyle='#1a4f9a';g.fillRect(0,0,64,64);g.fillStyle='#fff';g.font='bold 20px monospace';g.textAlign='center';g.fillText('ÔNIBUS',32,26);g.fillText('24h',32,52);
    const t=new THREE.CanvasTexture(c);nearest(t);box(.05,2.7,.05,mm,-9.5,SW+1.35,6.9);box(.5,.5,.04,new THREE.MeshBasicMaterial({map:t}),-9.5,SW+2.5,6.9); }
  // hidrante, caixa de correio, sacos de lixo, orelhão
  { const hy=new THREE.Mesh(new THREE.CylinderGeometry(.11,.13,.55,8),mat(0xb02a20));hy.position.set(3.4,SW+.28,6.85);scene.add(hy);const hc=new THREE.Mesh(new THREE.SphereGeometry(.12,8,6),mat(0xb02a20));hc.position.set(3.4,SW+.58,6.85);scene.add(hc);
    box(.45,.9,.4,mat(0x1d4f9a),-2.9,SW+.45,6.8);box(.47,.1,.42,mat(0x16386e),-2.9,SW+.93,6.8);
    [[2.0,6.5],[2.35,6.62],[2.15,6.3]].forEach(([x,z],i)=>{const b=new THREE.Mesh(new THREE.SphereGeometry(.26+i*.02,8,6),mat(0x111214));b.position.set(x,SW+.22,z);b.scale.y=.85;scene.add(b);});
    const po=new THREE.Mesh(new THREE.CylinderGeometry(.04,.04,1.3,6),mm);po.position.set(9.5,SW+.65,6.5);scene.add(po);
    const dm=new THREE.Mesh(new THREE.SphereGeometry(.42,12,8,0,Math.PI*2,0,Math.PI/2),mat(0xe08820));dm.position.set(9.5,SW+1.25,6.5);dm.scale.y=1.1;scene.add(dm);
    box(.3,.25,.12,mat(0x202428),9.5,SW+1.38,6.18); }
  // postes de energia com fios
  [-12,12].forEach(x=>{box(.22,7.2,.22,mat(0x6a5238,tex('Wood_02.jpg',1,3)),x,3.7,7.7);box(1.9,.12,.12,mat(0x6a5238),x,6.9,7.7);});
  [-.7,0,.7].forEach(dz=>box(24,.025,.025,mat(0x0e0e10),0,6.95-Math.abs(dz)*.1,7.7+dz));
  // skyline distante com janelas acesas
  { const c=document.createElement('canvas');c.width=32;c.height=64;const g=c.getContext('2d');g.fillStyle='#07080c';g.fillRect(0,0,32,64);
    for(let y=3;y<62;y+=6)for(let x=3;x<30;x+=6)if(Math.random()<.35){g.fillStyle=Math.random()<.5?'#e8c060':'#8aa8d0';g.fillRect(x,y,3,3);}
    const t=new THREE.CanvasTexture(c);nearest(t);t.wrapS=t.wrapT=THREE.RepeatWrapping;
    [[-30,46,12,24],[-14,52,10,30],[4,48,14,22],[22,54,11,34],[38,44,12,26],[-46,40,10,20]].forEach(([x,z,w,h])=>{const tt=t.clone();tt.needsUpdate=true;tt.repeat.set(w/6,h/12);box(w,h,8,new THREE.MeshBasicMaterial({map:tt}),x,h/2-.6,z);}); }
  // objetos do usuário
  { const c=fitModel('cashier',{h:1.3,ry:0});if(c){c.position.set(-3.3,0,4.1);scene.add(c);addCol(-4.5,3.5,-2.1,4.7);} }
  { const w=fitModel('shelves_w',{h:1.25,ry:0});if(w){w.position.set(-5.55,0,3.0);scene.add(w);addCol(-5.95,1.2,-5.15,4.8);} }
  { const g=fitModel('generator',{h:1.1,ry:0});if(g){g.position.set(-3.6,0,-11.0);scene.add(g);addCol(-4.5,-11.7,-2.7,-10.3);} }
  { const v=fitModel('van',{w:5.2,ry:0});if(v){v.position.set(4.8,0,9.5);scene.add(v);addCol(2.1,8.3,7.5,10.7);} }
}

// ---------- state ----------
let boxUsed=false,whBoxes=[],arrowObj=null,arrowBusy=false;
let hasPhone=false,pcBroken=false,pcFixNight=-1,elg=null,elgDone=false,custCount=0,bossReported=false,usingPhone=false,monMesh=null,snap=null,snapI=-1;
let hasBroom=false,broomObj,armBroom,dirts=[],kid=null,kidAt=-1,dirtT=0,chat=[],unread=false,phoneScr='home';
let monster=null,monsterDone=false;let homeless=null,guitar=null,woman=null,nextRnd=-1,lastScript=-99,fades=[];
const GOAL=150000;let focus=null,chatU=[],unreadU=false,repliedU=false;
const G={on:false,pause:false,t:0,money:0,sane:100,strikes:0,night:0};
let nightIdx=0,cur=null,carry=null,blackout=false,ringing=false,lockT=0,lockCD=0,chase=null,spawnT=0,evDone={},earned=0,flashlight=true,no5=false;
const SPM=1.2; // segundos reais por minuto de jogo
const P={x:3.3,z:1.7,yaw:Math.PI,pitch:0,bob:0,vx:0,vz:0};
const hud={};

function toast(t,ms=3200){
  const e=$('toast');clearTimeout(toast.h);clearInterval(toast.i);e.style.opacity=1;e.textContent='';
  const speech=/["“]|Bistetalk/.test(t);let i=0;
  toast.i=setInterval(()=>{i+=2;e.textContent=t.slice(0,i);if(speech&&i%6===0)blip(430+(i*7)%160,.03,'square',.03);
    if(i>=t.length){clearInterval(toast.i);toast.h=setTimeout(()=>e.style.opacity=0,ms);}},24);
}
function flash(c='#fff',a=.8){const f=$('flash');f.style.background=c;f.style.transition='none';f.style.opacity=a;requestAnimationFrame(()=>{f.style.transition='opacity .6s';f.style.opacity=0;});}

// ---------- audio ----------
let AC,MG;
function au(){if(AC)return;try{AC=new(window.AudioContext||window.webkitAudioContext)();MG=AC.createGain();MG.gain.value=.5;MG.connect(AC.destination);
  [50,50.7,100.3].forEach((f,i)=>{const o=AC.createOscillator();o.frequency.value=f;o.type=i==2?'triangle':'sine';const g=AC.createGain();g.gain.value=.03;o.connect(g);g.connect(MG);o.start();});}catch(e){}}
function blip(f=600,d=.08,type='square',v=.06){if(!AC)return;const o=AC.createOscillator(),g=AC.createGain();o.type=type;o.frequency.value=f;g.gain.value=v;g.gain.exponentialRampToValueAtTime(.001,AC.currentTime+d);o.connect(g);g.connect(MG);o.start();o.stop(AC.currentTime+d);}
function noise(d=.5,v=.2){if(!AC)return;const n=AC.sampleRate*d,b=AC.createBuffer(1,n,AC.sampleRate),a=b.getChannelData(0);for(let i=0;i<n;i++)a[i]=(Math.random()*2-1)*(1-i/n);const s=AC.createBufferSource();s.buffer=b;const g=AC.createGain();g.gain.value=v;s.connect(g);g.connect(MG);s.start();}
const BUF={};
async function loadBuf(n){if(BUF[n]||!AC)return BUF[n];try{const r=await fetch('audio/'+n+'.mp3');BUF[n]=await AC.decodeAudioData(await r.arrayBuffer());}catch(e){console.warn('audio',n,e);}return BUF[n];}
function playPos(buf,x,y,z,loop,gain=1){
  if(!AC||!buf)return null;const s=AC.createBufferSource();s.buffer=buf;s.loop=!!loop;
  const pn=AC.createPanner();pn.panningModel='HRTF';pn.distanceModel='inverse';pn.refDistance=2.5;pn.rolloffFactor=1;
  try{pn.positionX.value=x;pn.positionY.value=y;pn.positionZ.value=z;}catch(e){}
  const g=AC.createGain();g.gain.value=gain;s.connect(pn);pn.connect(g);g.connect(MG);s.start();return {s,pn,g};
}
function movePos(h,x,y,z){if(h&&h.pn){try{h.pn.positionX.value=x;h.pn.positionY.value=y;h.pn.positionZ.value=z;}catch(e){}}}
function stopPos(h){if(h){try{h.s.onended=null;h.s.stop();}catch(e){}}}
function updListener(){if(!AC)return;const L=AC.listener;try{L.positionX.value=P.x;L.positionY.value=1.7;L.positionZ.value=P.z;L.forwardX.value=-Math.sin(P.yaw);L.forwardY.value=0;L.forwardZ.value=-Math.cos(P.yaw);L.upX.value=0;L.upY.value=1;L.upZ.value=0;}catch(e){}}
function ring(){blip(880,.12,'square',.08);setTimeout(()=>blip(740,.12,'square',.08),160);}

// ---------- shelves ----------
function slotLabel(s){if(s.filled)return s.item.nome;return carry?'Repor as prateleiras':'Prateleira vazia ('+s.item.nome+')';}
function slotAct(s){
  if(s.filled){toast(s.item.nome+' — '+R$(cents(s.item.preco)));return;}
  if(!carry){toast(boxUsed?'Você já usou a caixa desta noite.':'Pegue uma caixa no armazém (só uma por noite).');return;}
  slots.forEach(q=>setSlot(q,true));carry=null;boxUsed=true;updCarry();blip(420,.06);armAct('grab.R');
  toast('A caixa repôs todas as prateleiras. Só uma por noite!',4000);
}
function setSlot(s,f){s.filled=f;s.meshes.forEach(m=>m.visible=f);}
function pickBox(b){
  if(boxUsed){toast('Só dá pra usar uma caixa por noite.');return;}
  if(carry){toast('Você já está carregando uma caixa.');return;}
  carry={id:'*',nome:'Caixa de reposição'};b.visible=false;const i=inter.indexOf(b);if(i>=0)inter.splice(i,1);
  updCarry();toast('Pegou uma caixa. Ela repõe TODAS as prateleiras vazias — mas só dá pra usar uma por noite.',5000);armAct('grab.R');blip(300,.08);
}
function updCarry(){$('carry').textContent=carry?'Carregando: '+carry.nome:'';}
function sell(id){const f=slots.filter(s=>s.id===id&&s.filled);if(f.length)setSlot(pick(f),false);}
function stockOf(id){return slots.filter(s=>s.id===id&&s.filled).length;}

// ---------- NPC ----------
const SKINS=[0xf2c8a8,0xd9a074,0xa8744c,0x7a5238], SHIRTS=[0xc04040,0x40a060,0xd0b040,0x8050a0,0xdddddd,0xe07830,0x383838,0x3a8aa0], PANTS=[0x2a3a60,0x2c2c2c,0x4a3a2a,0x3a4a3a], HAIRS=[0x15110e,0x4a2e1a,0x8a6a30,0x2a2a2a,0xb0402a];
function randLook(anom){return {skin:anom?0xa9b8a4:pick(SKINS),shirt:pick(SHIRTS),pants:pick(PANTS),shoe:0x1a1a1a,hair:pick(HAIRS),female:Math.random()<.4,longSleeve:Math.random()<.3,acc:{hat:Math.random()<.35,hatColor:pick([0xc04040,0x3a7ac0,0x40a060,0xd0b040,0xe07830,0x8050a0,0xdddddd,0x303030]),glasses:Math.random()<.45?pick(['round','juliet']):null,tint:Math.random()}};}
function regionColor(n,L){
  if(/head|neck/.test(n)||/hand|index|middle|pinky|ring|thumb/.test(n))return L.skin;
  if(/lowerarm/.test(n))return L.longSleeve?L.shirt:L.skin;
  if(/upperarm|clavicle|spine/.test(n))return L.shirt;
  if(/pelvis|thigh|calf/.test(n))return L.pants;
  if(/foot|ball/.test(n))return L.shoe;
  return L.shirt;
}
function dress(root,L){
  root.traverse(o=>{
    if(!o.isSkinnedMesh)return;
    const g=o.geometry.clone(),si=g.attributes.skinIndex,sw=g.attributes.skinWeight,n=g.attributes.position.count;
    const names=o.skeleton.bones.map(b=>b.name),col=new Float32Array(n*3),c=new THREE.Color();
    for(let v=0;v<n;v++){
      let bi=si.getX(v),bw=sw.getX(v);
      if(sw.getY(v)>bw){bw=sw.getY(v);bi=si.getY(v);} if(sw.getZ(v)>bw){bw=sw.getZ(v);bi=si.getZ(v);} if(sw.getW(v)>bw){bw=sw.getW(v);bi=si.getW(v);}
      c.setHex(regionColor(names[bi]||'',L));col[v*3]=c.r;col[v*3+1]=c.g;col[v*3+2]=c.b;
    }
    g.setAttribute('color',new THREE.BufferAttribute(col,3));o.geometry=g;
    const old=Array.isArray(o.material)?o.material[0]:o.material;
    o.material=psxMat(old,{vertexColors:true,color:new THREE.Color(1,1,1)});o.frustumCulled=false;
  });
}
// acessórios (sem cabelo): chapéu bucket, óculos redondo e Juliet — cores aleatórias
const ACFG={hat:{w:.34,y:.10,z:-.005,ry:0},round:{w:.15,y:.075,z:.1,ry:0},juliet:{w:.15,y:.07,z:.1,ry:0}};
function accModel(name){
  const gl=ACC[name];if(!gl)return null;
  const c=ACFG[name],inner=gl.scene.clone(true),g=new THREE.Group();g.add(inner);inner.rotation.y=c.ry||0;
  g.updateMatrixWorld(true);let bb=new THREE.Box3().setFromObject(g),sz=bb.getSize(new THREE.Vector3()),ct=bb.getCenter(new THREE.Vector3());
  inner.position.sub(ct);if(name==='hat')inner.position.y+=sz.y/2;
  const w=new THREE.Group();w.add(g);w.scale.setScalar(c.w/Math.max(sz.x,sz.z*(name==='hat'?1:0)||sz.x));
  return w;
}
function mkHair(L,sc=1){
  const g=new THREE.Group(),a=L.acc||{};
  if(a.hat){const m=accModel('hat');if(m){m.traverse(o=>{if(o.isMesh)o.material=mat(a.hatColor);});m.position.set(0,ACFG.hat.y,ACFG.hat.z);g.add(m);}}
  if(a.glasses){const m=accModel(a.glasses);if(m){
    m.traverse(o=>{if(o.isMesh){o.material=(Array.isArray(o.material)?o.material.map(x=>psxMat(x)):psxMat(o.material));
      [].concat(o.material).forEach(x=>{x.transparent=false;x.alphaTest=.4;const hsl={};x.color.getHSL(hsl);if(hsl.l>.05&&hsl.l<.97)x.color.setHSL(a.tint,.7,Math.max(.35,Math.min(.6,hsl.l)));});}});
    m.position.set(0,ACFG[a.glasses].y,ACFG[a.glasses].z);g.add(m);}}
  g.scale.setScalar(sc);scene.add(g);return g;
}
const _hv=new THREE.Vector3();
function syncHair(c){if(!c.hair)return;const hb=c.bones.head||c.bones.neck_01;if(!hb)return;hb.getWorldPosition(_hv);c.hair.position.copy(_hv);c.hair.rotation.y=c.g.rotation.y;}
function mkNPC(anom,look,sc){
  const L=look||randLook(anom);
  const root=SU.clone(UAL1.scene); const g=new THREE.Group(); g.add(root);
  dress(root,L);
  if(sc)g.scale.setScalar(sc);
  const mixer=new THREE.AnimationMixer(root); const acts={};
  const act=n=>{if(!acts[n]){const c=CLIPS[n];if(!c)return null;acts[n]=mixer.clipAction(c);}return acts[n];};
  const bones={};root.traverse(o=>{if(o.isBone)bones[o.name]=o;});
  const o={g,root,mixer,act,bones,cur:null,anom,L};o.hair=mkHair(L,sc||1);return o;
}
function play(n,name,fade=.25,speed=1){
  const a=n.act(name);if(!a||n.cur===name)return;const o=n.cur&&n.act(n.cur);
  a.reset().setEffectiveTimeScale(speed).fadeIn(fade).play();if(o)o.fadeOut(fade);n.cur=name;
}
function spawnCustomer(){
  if(nightIdx===0&&!elgDone&&custCount>=5&&!elg){return spawnElGato();}
  const phase=G.t<120?.6:G.t<240?1.2:1.6;
  const anom=Math.random()<NOITES[nightIdx].visitantes*phase*(.3+1.4*dirtAvg());
  const pool=ITENS.filter(i=>stockOf(i.id)>0);
  if(!pool.length){hit(3,'Cliente entrou, viu as prateleiras vazias e saiu. Reponha o estoque!');scheduleSpawn();return;}
  const c=mkNPC(anom); c.itens=[];c.st='entra';c.pac=50;c.hold=[];c.belt=[];c.stops=[];c.pause=0;
  const k=1+Math.floor(Math.random()*3);
  for(let i=0;i<k;i++){const it=pick(pool);if(!c.itens.includes(it))c.itens.push(it);}
  c.card=!anom&&Math.random()<.35;
  c.fala=anom?pick(FALAS.anomalia):pick(FALAS.normal);
  c.path=[[-0.9,9],[-0.9,6.3],[-0.9,4.2],[0,3.8]];
  c.itens.forEach(it=>{
    const sl=pick(slots.filter(q=>q.id===it.id&&q.filled)); if(!sl)return;
    const sz=sl.z+sl.side*.58;
    const st={it,s:sl,got:false};c.stops.push(st);
    c.path.push([0,sz],[sl.x,sz,st],[0,sz]);
  });
  c.itens=c.stops.map(q=>q.it);
  c.path.push([0,3.95],[3.3,3.95]);
  c.g.position.set(c.path[0][0],0,c.path[0][1]);c.g.rotation.y=Math.PI;
  play(c,anom?'Zombie_Walk_Fwd_Loop':'Walk_Loop',.1,anom?.7:1);
  scene.add(c.g);
  c.proxy=proxy(.8,1.9,.6,3.3,1,3.95,{label:()=>c.st==='espera'?'Atender cliente':'',act:()=>{if(c.st==='espera')startServe(false);}});
  cur=c;
  if(anom)setTimeout(()=>{noise(.4,.1);},500);
}
function spawnElGato(){
  elgDone=true;
  const L={skin:0xd9a074,shirt:0x2a5ad0,pants:0x2a2a2a,shoe:0x151515,hair:0x15110e,female:false,longSleeve:false};
  const c=mkNPC(false,L);c.elg=true;c.itens=[];c.stops=[];c.hold=[];c.belt=[];c.st='entra';c.pac=90;c.pause=0;
  c.fala={q:''};c.path=[[-0.9,9],[-0.9,6.3],[-0.9,4.2],[0,3.8],[0,3.95],[3.3,3.95]];
  c.g.position.set(-0.9,0,9);play(c,'Walk_Loop',.1);scene.add(c.g);
  c.proxy=proxy(.8,1.9,.6,3.3,1,3.95,{label:()=>c.st==='espera'?'Atender cliente':'',act:()=>{if(c.st==='espera')startServe(false);}});
  cur=c;
}
function dropCustomer(c){scene.remove(c.g);if(c.hair)scene.remove(c.hair);(c.hold||[]).forEach(h=>scene.remove(h));(c.belt||[]).forEach(h=>scene.remove(h));const i=inter.indexOf(c.proxy);if(i>=0)inter.splice(i,1);scene.remove(c.proxy);if(cur===c)cur=null;}
const _v=new THREE.Vector3();
function updNPC(c,dt){
  c.mixer.update(dt);
  if(c.anom){const s=1.5;['lowerarm_l','lowerarm_r','upperarm_l','upperarm_r'].forEach(b=>{if(c.bones[b])c.bones[b].scale.setScalar(b.startsWith('lower')?s:1.15);});}
  else if(c.st==='espera'||c.st==='serve'){
    const h=c.bones['neck_01'];if(h){const ph=(performance.now()/1000+c.g.id)%4;h.rotation.x+=ph<.15?.12:0;}}
  syncHair(c);
  if(c.hold&&c.hold.length&&c.bones['hand_r']){c.bones['hand_r'].getWorldPosition(_v);c.hold.forEach((h,i)=>h.position.set(_v.x,_v.y-.05+i*.03,_v.z));}
  if(c.pause>0){c.pause-=dt;if(c.pause<=0){const st=c.pickNow;if(st&&!st.got){st.got=true;setSlot(st.s,false);const p=prop(st.it.prop,.22);scene.add(p);c.hold.push(p);blip(350,.05);fartAt(c);}
    play(c,c.anom?'Zombie_Walk_Fwd_Loop':'Walk_Loop',.2,c.anom?.7:1);c.pickNow=null;}return;}
  if(c.path&&c.path.length){
    const [tx,tz,act]=c.path[0];const dx=tx-c.g.position.x,dz=tz-c.g.position.z,d=Math.hypot(dx,dz);
    const sp=(c.anom?.85:1.25)*(c.st==='sai'?1.3:1);
    if(c.st==='entra'&&lockT>0&&c.g.position.z>5.3&&tz<5.3){play(c,c.anom?'Zombie_Idle_Loop':'Idle_Loop');return;}
    if(d<.08){c.path.shift();
      if(act&&act.it){c.pickNow=act;c.pause=1.3;c.g.rotation.y=act.s.side>0?Math.PI:0;play(c,CLIPS.Interact?'Interact':(c.anom?'Zombie_Idle_Loop':'Idle_Loop'),.15);}
      if(!c.path.length)arrived(c);}
    else{c.g.position.x+=dx/d*sp*dt;c.g.position.z+=dz/d*sp*dt;c.g.rotation.y=Math.atan2(dx,dz);}
    if(c.proxy&&c.st==='sai')c.proxy.visible=false;
  }
  if(c.st==='espera'){c.pac-=dt;if(c.pac<=0)impatient(c);}
}
function arrived(c){
  if(c.st==='elgw'){elgArrived(c);return;}
  if(c.st==='sai'&&c===elg){dropCustomer(c);elg=null;return;}
  if(c.st==='sai'&&c.kid){return;}
  if(c.st==='entra'){c.st='espera';c.g.rotation.y=Math.PI;play(c,c.anom?'Zombie_Idle_Loop':'Idle_Talking_Loop');
    c.hold.forEach((h,i)=>{h.position.set(BELT_X[i%4],1.07,3.2);h.rotation.y=rnd(0,6);c.belt.push(h);});c.hold=[];beltMove=0;fartAt(c);
    toast(c.elg?'Um cliente de camisa azul chegou ao balcão.':'Um cliente colocou as compras na esteira.');blip(700,.1,'sine',.08);if(elg&&elg.st==='pc'&&!hasPhone)setTimeout(elgGivePhone,1800);}
  else if(c.st==='sai'){dropCustomer(c);}
}
function leave(c,sold=false){c.st='sai';
  if(!c.elg&&!c.kid){custCount++;if(elg&&elg.st==='pc'&&hasPhone)setTimeout(elgAudio,1200);}
  
  if(!sold){(c.stops||[]).forEach(q=>{if(q.got)setSlot(q.s,true);});}
  (c.belt||[]).forEach(h=>scene.remove(h));c.belt=[];(c.hold||[]).forEach(h=>scene.remove(h));c.hold=[];
  c.path=[[-0.9,4.2],[-0.9,6.5],[-0.9,12]];if(c.proxy){const i=inter.indexOf(c.proxy);if(i>=0)inter.splice(i,1);}
  play(c,c.anom?'Zombie_Walk_Fwd_Loop':'Walk_Loop',.2,c.anom?.8:1);cur=null;scheduleSpawn();leaving.push(c);}
const leaving=[];
function impatient(c){
  if(c.anom){hit(25,'O visitante esticou o braço sobre o balcão...');scare();strike();}
  else {toast('O cliente cansou de esperar e foi embora.');strike();}
  closeUI();leave(c);
}

// ---------- gameplay ----------
function scheduleSpawn(){spawnT=G.t+rnd(8,20);}
function strike(){G.strikes++;if(G.strikes>=3)gameOver('Você foi demitido. Três erros. O dono não gosta de erros.');}
function hit(n,msg){G.sane=Math.max(0,G.sane-n);if(msg)toast(msg);if(G.sane<=0)gameOver('Você perdeu a cabeça. A loja agora tem alguém novo para a noite.');}
function scare(){flash('#fff',.9);noise(.7,.35);$('c').style.transform='translate('+rnd(-8,8)+'px,'+rnd(-6,6)+'px)';setTimeout(()=>$('c').style.transform='',300);}
function lockGlass(){
  if(!G.on||G.pause)return;
  if(P.z>4.9){toast('Você está do lado de fora!');return;}
  if(chase){toast('O vidro não responde...');return;}
  if(lockCD>0){toast('Vidro blindado recarregando... '+Math.ceil(lockCD)+'s');return;}
  lockT=night5Lock()?20:14;lockCD=22;blip(180,.3,'sawtooth',.1);toast('Vidro blindado TRANCADO.');
  if(cur&&cur.st==='espera'||cur&&cur.st==='serve'){
    const c=cur;closeUI();
    if(c.anom){G.sane=Math.min(100,G.sane+6);toast('O visitante recuou para a escuridão. Boa.');leave(c);}
    else{toast('O cliente era humano! Ele reclama e vai embora.');strike();leave(c);}
  }
}
function night5Lock(){return false;}
function needPhone(){return pcBroken||(elg&&elg.st!=='sai');}
function startServe(viaPhone){
  if(!cur||cur.st!=='espera')return;focusOn(cur);
  if(cur.elg){elgIntro();return;}
  if(needPhone()&&!viaPhone){toast(hasPhone?'Sem PC! Abra o CELULAR e use a Calculadora para atender.':'O PC está ocupado...');return;}
  usingPhone=!!viaPhone;
  cur.st='serve';G.pause=true;
  dlg(cur.anom?'???':'Cliente',cur.fala.q,[{t:'Atender ▶',f:()=>{closeDlg();openReg();}},{t:cur.anom?'Pressionar botão do vidro':'Recusar',f:()=>{closeDlg();G.pause=false;usingPhone=false;lockGlass();if(cur&&cur.st==='serve'){cur.st='espera';}}}]);
}
function elgIntro(){
  const c=cur;focusOn(c);c.st='serve';G.pause=true;
  dlg('Cliente (camisa azul)','"Boa noite! Posso usar o computador rapidinho? Preciso instalar o Claude."',[
    {t:'Sim, pode usar',f:()=>{closeDlg();G.pause=false;elgStay(c);}},
    {t:'Não, só funcionários',f:()=>{closeDlg();G.pause=false;toast('"Tranquilo, valeu!" Ele foi embora.');leave(c,true);}}]);
}
function elgStay(c){
  cur=null;elg=c;c.st='elgw';c.itens=[];if(c.proxy){const i=inter.indexOf(c.proxy);if(i>=0)inter.splice(i,1);}
  c.path=[[0.5,3.95],[0.5,2.2],[2.3,2.2]];play(c,'Walk_Loop',.2);scheduleSpawn();spawnT=G.t+3;
}
function elgArrived(c){
  c.st='pc';c.g.rotation.y=0;play(c,'Interact',.2);
  toast('El Gato: "Valeu! Vou instalar o Claude aqui, rapidinho..."',4500);if(cur&&cur.st==='espera'&&!hasPhone)setTimeout(elgGivePhone,1800);
}
function elgGivePhone(){
  if(!elg||elg.st!=='pc'||hasPhone||!cur||cur.st!=='espera')return;
  G.pause=true;focusOn(elg);
  dlg('El Gato','"Opa, tem cliente! Eu tô no PC, não dá pra atender por ele agora. Toma meu celular e usa de calculadora."',[{t:'Pegar o celular',f:()=>{closeDlg();G.pause=false;hasPhone=true;$('bPhone').style.display='flex';loadBuf('hellomoto').then(b=>playGlobal(b,1.2));toast('Você recebeu um celular. Toque em CELULAR → Calculadora para atender.',6000);}}]);
}
async function elgAudio(){
  elg.st='audio';play(elg,'Idle_Talking_Loop',.3);
  const b=await loadBuf('sharex');let done=false;
  const fin=()=>{if(done)return;done=true;elgKick();};
  if(b){const h=playPos(b,2.3,1.3,2.9,false,1.4);if(h){h.s.onended=fin;elg.snd=h;}else setTimeout(fin,9000);}else setTimeout(fin,9000);
}
function elgKick(){
  if(!elg)return;elg.st='kick';play(elg,'Melee_Hook',.1);
  setTimeout(()=>{breakPC();},650);
  setTimeout(()=>{if(!elg)return;elg.st='sai';elg.path=[[0.5,2.2],[0.5,3.95],[-0.9,4.2],[-0.9,6.5],[-0.9,12]];play(elg,'Walk_Loop',.2,1.2);},1900);
}
function breakPC(){
  pcBroken=true;pcFixNight=nightIdx+3;applyPC();noise(1.0,.5);flash('#fff',.7);blip(90,.4,'sawtooth',.2);
  toast('El Gato chutou o PC e ele quebrou!',4000);
  setTimeout(()=>{toast('Avise o chefe: CELULAR → Bistetalk.',5000);unread=true;},4200);
}
function applyPC(){
  if(monMesh){monMesh.rotation.z=pcBroken?.35:0;monMesh.position.y=pcBroken?1.28:1.34;}
  if(pcGrp){pcGrp.rotation.z=pcBroken?.18:0;}
  updScreens();
}
let dlgTm=null;
function dlg(who,tx,btns){
  clearInterval(dlgTm);const d=$('dlg');d.style.display='block';
  d.innerHTML='<div class="who"></div><div class="tx"></div><div class="row" style="visibility:hidden"></div>';
  d.querySelector('.who').textContent=who;
  const t=d.querySelector('.tx'),r=d.querySelector('.row');
  btns.forEach(b=>{const e=document.createElement('button');e.className='it';e.textContent=b.t;e.onclick=()=>{au();if(r.style.visibility==='visible')b.f();};r.appendChild(e);});
  const a=document.createTextNode(''),h=document.createElement('span');h.style.visibility='hidden';h.textContent=tx;t.appendChild(a);t.appendChild(h);
  let i=0;const pitch=360+(who.length*41)%240;
  dlgTm=setInterval(()=>{
    i++;a.nodeValue=tx.slice(0,i);h.textContent=tx.slice(i);
    const ch=tx[i-1];if(ch&&ch!==' '&&i%2===0)blip(pitch+(ch.charCodeAt(0)%5)*28,.035,'square',.035);
    if(i>=tx.length){clearInterval(dlgTm);r.style.visibility='visible';}
  },28);
}
function closeDlg(){clearInterval(dlgTm);$('dlg').style.display='none';}
function closeUI(){closeDlg();$('reg').style.display='none';G.pause=false;reg=null;drawerOpen=false;updScreens();}

let reg=null;
function openReg(){
  const c=cur;reg={c,scanned:[],stage:0,total:0,paid:0,given:0};
  c.st='serve';G.pause=true;drawReg();$('reg').style.display='block';
}
function drawReg(){
  const r=reg,c=r.c,el=$('reg');updScreens();
  if(r.stage===0){
    const pend=c.itens.filter(i=>!r.scanned.includes(i));
    el.innerHTML='<div class="cols"><div class="col"><h3>ITENS NO BALCÃO (toque para passar no leitor)</h3>'+c.itens.map(i=>'<button class="it'+(r.scanned.includes(i)?' done':'')+'" data-s="'+i.id+'">'+i.nome+'<br><small>'+i.desc+'</small></button>').join('')+'</div>'+
    '<div class="col"><h3>CUPOM</h3>'+r.scanned.map(i=>'<div>'+i.nome+' ........ '+R$(cents(i.preco))+'</div>').join('')+'<div class="tot">TOTAL '+R$(r.total)+'</div>'+
    '<button class="it" data-a="charge" '+(pend.length?'disabled style="opacity:.4"':'')+'>COBRAR ▶</button></div></div>';
  }else if(r.stage===2){
    const msg=r.cs==='wait'?'Aguardando cartão...':r.cs==='proc'?'PROCESSANDO...':'APROVADO ✔';
    el.innerHTML='<div class="rg"><div class="lcd"><div>CLIENTE: "No cartão, por favor."</div><div>TOTAL <b>'+R$(r.total)+'</b></div><div style="color:'+(r.cs==='ok'?'#8f8':'#ffe9a8')+'">'+msg+'</div></div>'+
    '<div class="row" style="justify-content:center"><button class="it" data-a="card" style="font-size:18px;padding:16px 28px;border-color:#7cf"'+(r.cs==='wait'?'':' disabled')+'>💳 PASSAR NA MAQUININHA</button></div></div>';
  }else if(r.stage===1){
    const due=r.paid-r.total;
    const cash=[[10,'R$ 0,10','#b8a070'],[50,'R$ 0,50','#b8a070'],[100,'R$ 1','#a0a8b0'],[200,'R$ 2','#7a9ac0'],[500,'R$ 5','#9a7ac0'],[1000,'R$ 10','#c07a7a'],[2000,'R$ 20','#c0a85a'],[5000,'R$ 50','#c09060']];
    el.innerHTML='<div class="rg"><div class="lcd"><div>TOTAL <b>'+R$(r.total)+'</b></div><div>CLIENTE DEU <b>'+R$(r.paid)+'</b></div><div>TROCO <b style="color:#ffe9a8">'+R$(due)+'</b></div><div>ENTREGUE <b>'+R$(r.given)+'</b></div></div>'+
    '<div class="drw">'+cash.map(c=>'<button class="slot" style="background:'+c[2]+'" data-g="'+c[0]+'">'+c[1]+'</button>').join('')+'</div>'+
    '<div class="row" style="margin-top:8px;justify-content:center"><button class="it" data-a="clear">Devolver tudo</button><button class="it" data-a="give" style="border-color:#ffe9a8">ENTREGAR TROCO ▶</button></div></div>';
  }
}
$('reg').addEventListener('click',e=>{
  au();const b=e.target.closest('button');if(!b||!reg)return;const r=reg;
  if(b.dataset.s){const it=r.c.itens.find(i=>i.id===b.dataset.s);if(!r.scanned.includes(it)){r.scanned.push(it);r.total+=cents(it.preco);blip(1200,.06);armAct('grab.R');beltMove=.8;const bi=r.c.itens.indexOf(it),bp=r.c.belt[bi];if(bp)bp.position.set(1.2,1.06,2.75+bi*.06);}drawReg();}
  else if(b.dataset.a==='charge'){
    if(r.c.anom){finishAnom();return;}
    if(r.c.card){r.stage=2;r.cs='wait';drawReg();return;}
    const bills=[500,1000,2000,5000,10000];r.paid=bills.find(x=>x>=r.total)||r.total;
    if(r.paid===r.total){finishSale();return;}r.stage=1;drawerOpen=true;blip(300,.08,'square',.08);setTimeout(()=>blip(1500,.2,'triangle',.08),150);drawReg();}
  else if(b.dataset.a==='card'){
    if(r.cs!=='wait')return;r.cs='proc';blip(900,.08,'square',.06);drawReg();
    setTimeout(()=>{if(reg!==r)return;r.cs='ok';blip(1200,.1,'sine',.08);drawReg();loadBuf('applepay').then(bf=>playPos(bf,4.75,1.15,3.15,false,1.6));
      setTimeout(()=>{if(reg===r)finishSale();},1700);},1300);
  }
  else if(b.dataset.g){r.given+=+b.dataset.g;blip(500,.04);drawReg();}
  else if(b.dataset.a==='clear'){r.given=0;drawReg();}
  else if(b.dataset.a==='give'){
    const due=r.paid-r.total;
    if(r.given===due){finishSale();}
    else{toast(r.given<due?'"Tá faltando troco!"':'"Você me deu troco demais..."');r.given=0;r.errs=(r.errs||0)+1;if(r.errs>=3){closeUI();strike();toast('Você errou o troco três vezes.');leave(r.c);return;}drawReg();}
  }
});
function finishSale(){
  const r=reg,c=r.c;G.money+=r.total;earned+=r.total;G.sane=Math.min(100,G.sane+1);
  blip(900,.1,'sine',.1);setTimeout(()=>blip(1300,.15,'sine',.1),120);closeUI();leave(c,true);toast('Venda concluída: '+R$(r.total));
}
function finishAnom(){
  const c=reg.c;closeUI();scare();hit(30,'Era um visitante! Você cobrou uma coisa que não existe.');strike();leave(c);
}

function runEvent(e){
  lastScript=G.t;
  if(e.tipo==='msg')toast(e.txt,4500);
  else if(e.tipo==='bilhete'){noteObj.visible=true;toast('Um bilhete apareceu no balcão.');}
  else if(e.tipo==='disjuntor'){blackout=true;lights.forEach(l=>l.intensity=0);noise(.6,.3);toast('O disjuntor caiu! Vá ao depósito e religue o quadro de força (use a lanterna).',5000);}
  else if(e.tipo==='cracha'){toast('Mensagem do dono: "Visitantes não usam crachá. Olhe os braços."',5000);}
  else if(e.tipo==='sabotagem'){const f=slots.filter(s=>s.filled);for(let i=0;i<7&&f.length;i++){setSlot(f.splice(Math.floor(Math.random()*f.length),1)[0],false);}noise(.8,.4);toast('Algo derrubou produtos das prateleiras no escuro!',4500);flashLights();}
  else if(e.tipo==='ligacao'){ringing=true;toast('O telefone está tocando...');}
  else if(e.tipo==='perseguicao'){startChase();}
}
function flashLights(){let k=0;const iv=setInterval(()=>{lights.forEach(l=>l.intensity=(k%2?l.userData.base:0));if(++k>8){clearInterval(iv);if(!blackout)lights.forEach(l=>l.intensity=l.userData.base);}},120);}
function fixBreaker(){if(monster){rmNPC(monster.c);monster=null;monsterDone=true;}blackout=false;lights.forEach(l=>l.intensity=l.userData.base);blip(300,.2,'sawtooth');toast('Luzes de volta.');}
function answerPhone(){ringing=false;G.pause=true;dlg('Dono (telefone)',nightIdx===3?'"Escute. Eu sei que você viu. NÃO abra a porta às cinco da manhã. Aconteça o que acontecer."':'"Alô? Tá tudo bem aí? ...ótimo."',[{t:'Desligar',f:()=>{closeDlg();G.pause=false;if(nightIdx===3){no5=true;}}}]);}
function startChase(){
  endRnd();if(P.z>4.2||P.x<-5.7||P.x>5.7||P.z<-8.8){P.x=-.9;P.z=3.6;}
  noise(1.2,.5);flash('#a00',.6);toast('As portas se abriram sozinhas. Ele entrou. CORRA ATÉ AS 06:00!',6000);
  shutter.scale.y=.001;lockT=0;lockCD=999;
  const n=mkNPC(true);play(n,'Zombie_Walk_Fwd_Loop',.1,1.3);n.g.position.set(-.9,0,9);scene.add(n.g);
  n.root.traverse(o=>{if(o.isMesh||o.isSkinnedMesh)o.material.color=new THREE.Color(.5,.12,.12);});
  chase=n;
}
function gameOver(msg){if(!G.on)return;if(net.role==='host')netSend({t:'over',msg});G.on=false;closeUI();scare();showEnd('<h1 style="color:#d33">FIM DE JOGO</h1><p>'+msg+'</p><button class="mb" id="rb">Tentar a noite de novo</button><button class="mb" id="mm">Menu</button>',()=>startNight(nightIdx),()=>location.reload());}
function showEnd(html,a,b){const e=$('end');e.innerHTML=html;e.classList.add('on');$('rb').onclick=()=>{e.classList.remove('on');a();};if($('mm'))$('mm').onclick=b;}

function endNight(){
  if(net.role==='host')netSend({t:'end'});
  G.on=false;closeUI();
  const bonus=8000,pay=earned+bonus;
  if(nightIdx>=4){
    localStorage.removeItem('mbn');const tot=G.money+bonus,dv=tot>=GOAL?'Você pagou o agiota ('+R$(GOAL)+') e ainda sobrou '+R$(tot-GOAL)+'.':'Você juntou '+R$(tot)+'. Ainda faltam '+R$(GOAL-tot)+' pro agiota...';
    showEnd('<h1>AMANHECEU</h1><p>Você sobreviveu à quinta noite. O dono entrega um envelope com '+R$(pay)+' e não olha nos seus olhos.</p><p>'+dv+'</p><p>Na porta da loja, colado no vidro, um anúncio novo:<br><b>"PRECISA-SE DE ATENDENTE NOTURNO. 5 NOITES. BOA SORTE."</b></p><p style="opacity:.6">(Final 1 — Contrato cumprido. O final secreto das 4 chaves vem em uma próxima versão.)</p><button class="mb" id="rb">Menu</button>',()=>location.reload());
    return;
  }
  try{localStorage.setItem('mbn',JSON.stringify({n:nightIdx+1,m:G.money,ph:hasPhone,pb:pcBroken,pf:pcFixNight,br:bossReported,eg:elgDone,ms:monsterDone,dg:diegoDone}));}catch(e){}
  showEnd('<h1>06:00</h1><p>Fim da noite '+(nightIdx+1)+'. Faturamento: '+R$(earned)+' + diária '+R$(bonus)+'.</p><p>Erros: '+G.strikes+'/3 · Sanidade: '+Math.round(G.sane)+'%</p><button class="mb" id="rb">Começar noite '+(nightIdx+2)+'</button><button class="mb" id="mm">Menu</button>',()=>startNight(nightIdx+1),()=>location.reload());
  G.money+=bonus;
}
function startNight(i){
  if(net.role==='host')netSend({t:'go',n:i,m:G.money});
  if(snapI===i&&snap){({hasPhone,pcBroken,pcFixNight,bossReported,elgDone,monsterDone,diegoDone}=snap);}else{snap={hasPhone,pcBroken,pcFixNight,bossReported,elgDone,monsterDone,diegoDone};snapI=i;}
  endRnd();endDiego();diegoAt=-1;nextRnd=i<=3?rnd(40,90):-1;lastScript=-99;
  custCount=0;hasBroom=false;if(elg){stopPos(elg.snd);dropCustomer(elg);elg=null;}if(kid)endKid();
  dirts.forEach(d=>{scene.remove(d.g);scene.remove(d.p);const k=inter.indexOf(d.p);if(k>=0)inter.splice(k,1);});dirts=[];
  if(pcBroken&&pcFixNight>0&&i>=pcFixNight){pcBroken=false;setTimeout(()=>toast('O PC da loja foi consertado.',4000),6000);}
  nightIdx=i;G.t=0;G.strikes=0;G.sane=Math.max(60,G.sane);earned=0;evDone={};blackout=false;ringing=false;no5=false;chase=null;lockT=0;lockCD=0;carry=null;boxUsed=false;whBoxes.forEach(b=>{b.visible=true;if(!inter.includes(b))inter.push(b);});updCarry();
  if(i===0)G.sane=100;
  while(cur)dropCustomer(cur);leaving.forEach(dropCustomer);leaving.length=0;
  slots.forEach(s=>setSlot(s,!(Math.random()<.2&&s.id!=='sal')));
  lights.forEach(l=>l.intensity=l.userData.base);shutter.scale.y=.001;noteObj.visible=false;WIN.forEach(w=>setDirt(w,rnd(.25,.55)));reg=null;drawerOpen=false;updScreens();
  broomObj.visible=i>=1;if(armBroom)armBroom.visible=false;
  kidAt=(i>=1&&Math.random()<.85)?rnd(60,280):-1;dirtT=3;if(i>=1)for(let k=0;k<3;k++)spawnDirt();
  $('bPhone').style.display=hasPhone?'flex':'none';applyPC();
  if(i===1)setTimeout(()=>{if(G.on)bossSay('Agora também é você que limpa o chão! A vassoura está nos fundos. Pago bônus por cada sujeira varrida.');},5000);
  if(i===1)setTimeout(()=>{if(G.on)unkAudio();},16000);
  ['sharex','phonk','scream','enaldinho','hellomoto','fart','enrique','applepay','pix'].forEach(loadBuf);
  P.x=3.3;P.z=1.7;P.yaw=Math.PI;P.pitch=0;
  scheduleSpawn();spawnT=6;G.on=true;G.pause=false;
  $('menu').classList.remove('on');
  toast(NOITES[i].nome+' — '+NOITES[i].meta,5000);
  if(chase&&chase.g)scene.remove(chase.g);
}

// ---------- sujeira / moleque ----------
const DIRT_PTS=[];for(const z of [-2.45,-.6,1.25,3.9])for(const x of [-4.5,-3,-1.5,0,1.5,3,4.5])DIRT_PTS.push([x,z]);
function spawnDirt(){
  const [x,z]=pick(DIRT_PTS);const g=new THREE.Group();
  for(let i=0;i<6;i++){const b=new THREE.Mesh(new THREE.BoxGeometry(rnd(.08,.2),.03,rnd(.08,.2)),mat(pick([0x4a3a28,0x3a3a30,0x5a4a30])));b.position.set(rnd(-.2,.2),.015,rnd(-.2,.2));b.rotation.y=rnd(0,3);g.add(b);}
  g.position.set(x+rnd(-.3,.3),0,z+rnd(-.2,.2));scene.add(g);
  const d={g};d.p=proxy(.8,.4,.8,g.position.x,.15,g.position.z,{label:()=>hasBroom?'Varrer sujeira (+R$ 3,00)':'Sujeira no chão (precisa de vassoura)',act:()=>sweep(d)});dirts.push(d);
}
function sweep(d){
  if(!hasBroom){toast('Precisa de uma vassoura (nos fundos).');return;}
  scene.remove(d.g);scene.remove(d.p);const i=inter.indexOf(d.p);if(i>=0)inter.splice(i,1);const k=dirts.indexOf(d);if(k>=0)dirts.splice(k,1);
  G.money+=300;earned+=300;armAct('push.R');blip(220,.12,'sawtooth',.05);toast('Chão limpo! Bônus R$ 3,00',1800);
}
function spawnKid(){
  const L={skin:pick(SKINS),shirt:0xe0402a,pants:0x2a3a60,shoe:0xdddddd,hair:0x15110e,female:false};
  const c=mkNPC(false,L,.72);c.kid=true;c.st='kid';c.g.position.set(-.9,0,9);scene.add(c.g);play(c,'Sprint_Loop',.1,1.1);
  c.path=[[-.9,6.3],[-.9,4.2],[0,3.8]];c.zRow=3.8;c.pauseT=0;c.hit=false;
  c.ball=new THREE.Mesh(new THREE.SphereGeometry(.11,8,6),mat(0xe06a20));scene.add(c.ball);
  c.proxy=proxy(.9,1.5,.9,0,.8,0,{label:()=>hasBroom?'Bater com a vassoura':'Pegue uma vassoura nos fundos!',act:()=>kidHit()});
  kid=c;
  loadBuf('phonk').then(b=>{if(kid===c&&!c.hit)c.snd=playPos(b,c.g.position.x,1,c.g.position.z,true,1.7);});
  toast('Um moleque entrou na loja driblando uma bola e não para!',4500);
}
function kidRoute(c){const rows=[-2.45,-.6,1.25,3.9];const nz=pick(rows.filter(z=>Math.abs(z-c.zRow)>.2));c.path=[[0,c.zRow],[0,nz],[rnd(-4.5,4.5),nz]];c.zRow=nz;}
function updKid(dt){
  const c=kid;if(!c)return;c.mixer.update(dt);syncHair(c);
  if(c.pauseT>0)c.pauseT-=dt;
  else if(c.path.length){
    const [tx,tz]=c.path[0];const dx=tx-c.g.position.x,dz=tz-c.g.position.z,d=Math.hypot(dx,dz),sp=c.hit?5.5:4.2;
    if(d<.15){c.path.shift();if(!c.path.length){if(c.hit){endKid();return;}if(Math.random()<.3){c.pauseT=1.5;play(c,'Idle_Loop',.1);}else kidRoute(c);}}
    else{c.g.position.x+=dx/d*sp*dt;c.g.position.z+=dz/d*sp*dt;c.g.rotation.y=Math.atan2(dx,dz);}
  }else if(!c.hit)kidRoute(c);
  if(c.pauseT<=0&&!c.hit&&c.cur!=='Sprint_Loop')play(c,'Sprint_Loop',.1,1.1);
  const t=performance.now()/1000;
  c.ball.position.set(c.g.position.x+Math.sin(c.g.rotation.y)*.35,.12+Math.abs(Math.sin(t*7))*.55,c.g.position.z+Math.cos(c.g.rotation.y)*.35);
  c.proxy.position.set(c.g.position.x,.8,c.g.position.z);
  movePos(c.snd,c.g.position.x,1,c.g.position.z);
  if(!c.hit)G.sane=Math.max(1,G.sane-dt*.2);
}
function kidHit(){
  const c=kid;if(!c||c.hit)return;
  if(!hasBroom){toast('Você precisa de uma vassoura! Fica no depósito, nos fundos.');return;}
  c.hit=true;stopPos(c.snd);armAct('push.R');noise(.2,.25);blip(160,.15,'square',.12);play(c,'Hit_Knockback',.05);c.pauseT=1.2;
  c.path=[[0,c.zRow],[0,3.9],[-.9,4.2],[-.9,6.5],[-.9,12]];
  setTimeout(()=>{if(kid===c)play(c,'Sprint_Loop',.1,1.4);},1200);
  G.money+=500;earned+=500;G.sane=Math.min(100,G.sane+5);toast('"AI!" O moleque saiu correndo. Bônus R$ 5,00',3500);
  const i=inter.indexOf(c.proxy);if(i>=0)inter.splice(i,1);
}
function endKid(){const c=kid;if(!c)return;stopPos(c.snd);scene.remove(c.g);scene.remove(c.hair);scene.remove(c.ball);scene.remove(c.proxy);const i=inter.indexOf(c.proxy);if(i>=0)inter.splice(i,1);kid=null;}


function focusOn(c){focus={c,t:0};}
const angd=(a,b)=>((a-b+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI;
function focusTick(dt){
  if(!focus)return;
  if(reg||$('dlg').style.display==='block')focus.t=0;else{focus.t+=dt;if(focus.t>.3){focus=null;return;}}
  const c=focus.c;if(!c||!c.g.parent){focus=null;return;}
  const hb=c.bones.head||c.bones.neck_01;if(!hb)return;hb.getWorldPosition(_hv);
  const dx=_hv.x-P.x,dz=_hv.z-P.z,dy=_hv.y+.08-1.7;
  const ty=Math.atan2(-dx,-dz),tp=Math.atan2(dy,Math.hypot(dx,dz));
  const k=Math.min(1,dt*7);P.yaw+=angd(ty,P.yaw)*k;P.pitch+=(tp-P.pitch)*k;
  c.g.rotation.y=Math.atan2(P.x-c.g.position.x,P.z-c.g.position.z);
}
// ---------- eventos aleatórios (rua, violão, mulher, morador) ----------
function inB(x,z){
  if(x>-5.7&&x<5.7&&z>-8.8&&z<4.6)return true;
  if(chase)return false;
  if(lockT<=0&&x>-1.45&&x<-.35&&z>=4.5&&z<=5.6)return true;
  if(z>=5.2&&z<=9&&x>-9.5&&x<9.5)return true;
  if(((x>-9.5&&x<-6.9)||(x>6.9&&x<9.5))&&z>-17&&z<9)return true;
  if(z>-17&&z<=-9.9&&x>-9.5&&x<9.5)return true;
  return false;
}
function playGlobal(b,g=1){if(!AC||!b)return;const s=AC.createBufferSource();s.buffer=b;const gn=AC.createGain();gn.gain.value=g;s.connect(gn);gn.connect(MG);s.start();}
function playOnce(n,name){const a=n.act(name);if(!a)return;a.reset();a.setLoop(THREE.LoopOnce,1);a.clampWhenFinished=true;a.play();n.cur=name;}
function tickNPC(c,dt){c.mixer.update(dt);syncHair(c);if(c.hold&&c.hold.length&&c.bones.hand_r){c.bones.hand_r.getWorldPosition(_v);c.hold.forEach(h=>h.position.set(_v.x,_v.y,_v.z));}}
function walkPath(c,dt,sp){
  if(!c.path||!c.path.length)return true;
  const [tx,tz]=c.path[0];const dx=tx-c.g.position.x,dz=tz-c.g.position.z,d=Math.hypot(dx,dz);
  if(d<.15){c.path.shift();return !c.path.length;}
  c.g.position.x+=dx/d*sp*dt;c.g.position.z+=dz/d*sp*dt;c.g.rotation.y=Math.atan2(dx,dz);return false;
}
function pages(who,list,done){
  let i=0;G.pause=true;
  const show=()=>{const last=i===list.length-1;dlg(who,list[i],[{t:last?'Fechar':'Continuar ▶',f:()=>{if(last){closeDlg();G.pause=false;if(done)done();}else{i++;show();}}}]);};show();
}
function rmNPC(c){if(!c)return;scene.remove(c.g);if(c.hair)scene.remove(c.hair);(c.hold||[]).forEach(h=>scene.remove(h));if(c.ball)scene.remove(c.ball);if(c.proxy){scene.remove(c.proxy);const i=inter.indexOf(c.proxy);if(i>=0)inter.splice(i,1);}}
function fartAt(c){if(c.farted||c.anom)return;if(Math.random()<.2){c.farted=true;loadBuf('fart').then(b=>playPos(b,c.g.position.x,1,c.g.position.z,false,1.6));}}
function evBusy(){return !!(diego||elg||kid||chase||blackout||ringing||homeless||guitar||woman||reg||G.t-lastScript<4||(nightIdx===0&&!elgDone&&custCount>=4&&custCount<7)||(nightIdx===3&&G.t>285));}
function startRndEvent(){
  nextRnd=G.t+rnd(70,120);
  const opts=[];
  if(nightIdx<=2)opts.push('homeless');
  if(nightIdx<=3&&!cur)opts.push('guitar');
  if(nightIdx<=3)opts.push('woman');
  if(!opts.length)return;
  const k=pick(opts);if(k==='homeless')startHomeless();else if(k==='guitar')startGuitar();else startWoman();
}
function endRnd(){
  if(monster){rmNPC(monster.c);monster=null;}
  if(homeless){stopPos(homeless.snd);rmNPC(homeless.h);homeless.a.forEach(rmNPC);homeless=null;}
  if(guitar){stopPos(guitar.snd);rmNPC(guitar.c);guitar=null;}
  if(woman){stopPos(woman.snd);rmNPC(woman.c);woman=null;}
  fades=[];
}
// morador de rua
function startHomeless(){
  const mk=(L,x,z,rot)=>{const c=mkNPC(false,L);c.g.position.set(x,0,z);c.g.rotation.y=rot;scene.add(c.g);return c;};
  const h=mk({skin:0xa8744c,shirt:0x555a4a,pants:0x4a3a2a,shoe:0x2a2018,hair:0x777777,female:false,longSleeve:true},-1,-12.6,.5);
  const dark={skin:0xd9a074,shirt:0x1a1a1a,pants:0x222a3a,shoe:0x111111,hair:0x15110e,female:false,longSleeve:true};
  const a1=mk(dark,-1.8,-11.9,0),a2=mk(Object.assign({},dark,{shirt:0x4a1a1a,skin:0xa8744c}),-.2,-12,0);
  a1.g.rotation.y=Math.atan2(-1-(-1.8),-12.6-(-11.9));a2.g.rotation.y=Math.atan2(-1-(-.2),-12.6-(-12.0));
  playOnce(h,'Death01');play(a1,'Punch_Jab',.1);play(a2,'Punch_Cross',.1);
  const o={h,a:[a1,a2],state:'attack',snd:null};homeless=o;
  loadBuf('scream').then(b=>{if(homeless===o&&o.state==='attack')o.snd=playPos(b,-1,1,-12.6,true,2);});
  toast('Você ouve gritos vindo dos fundos da loja... Saia pela porta e dê a volta pela lateral.',7000);
}
function updHomeless(dt){
  const o=homeless;[o.h].concat(o.a).forEach(c=>tickNPC(c,dt));
  if(o.state==='attack'&&Math.hypot(P.x+1,P.z+8.6)<5.5){
    o.state='talk';stopPos(o.snd);o.snd=null;
    o.a.forEach((c,i)=>{c.path=[[i?9:-9,-12],[i?9.5:-9.5,-18]];play(c,'Sprint_Loop',.1,1.2);});
    play(o.h,'Sitting_Idle_Loop',.4);
    o.h.proxy=proxy(.9,1.2,.9,-1,.6,-12.6,{label:()=>'Falar com o morador de rua',act:()=>homelessTalk()});
    toast('Os agressores fugiram correndo!',3500);
  }
  o.a.forEach(c=>{if(c.path&&c.path.length&&walkPath(c,dt,5.2)){c.path=[];c.g.visible=false;if(c.hair)c.hair.visible=false;}});
  if(o.state==='leave'){walkPath(o.h,dt,1.1);}
}
function homelessTalk(){
  const o=homeless;if(!o||o.state!=='talk')return;focusOn(o.h);
  pages('Morador de rua',[
    '"Valeu, rapaz... Esses caras não gostam de plateia. Se você não aparecesse, sei lá o que seria de mim."',
    '"Fica esperto nesse mercadinho. O funcionário de antes também ouvia coisas nos fundos... Numa noite ele saiu por aqui, gritando, e nunca mais vi o cara."',
    '"Dizem que as luzes piscam quando chega alguém que não é gente. E que vidro sujo chama esses \'clientes\'. Eu não sei... só sei que o rapaz sumiu e a loja continuou aberta, como se nada."',
    '"Bom... eu vou indo. Cuida de você."'
  ],()=>{
    o.state='leave';G.sane=Math.min(100,G.sane+8);play(o.h,'Walk_Loop',.3);o.h.path=[[3,-13],[6,-16]];
    if(o.h.proxy){scene.remove(o.h.proxy);const i=inter.indexOf(o.h.proxy);if(i>=0)inter.splice(i,1);o.h.proxy=null;}
    fades.push({c:o.h,t:0,dur:4,after:()=>{rmNPC(o.h);o.a.forEach(rmNPC);homeless=null;}});
    o.h.root.traverse(m=>{if(m.isSkinnedMesh){m.material.transparent=true;m.material.needsUpdate=true;}});
  });
}
function updFades(dt){
  for(let i=fades.length-1;i>=0;i--){
    const f=fades[i];f.t+=dt;const op=Math.max(0,1-f.t/f.dur);
    f.c.root.traverse(m=>{if(m.isSkinnedMesh)m.material.opacity=op;});
    if(f.c.hair)f.c.hair.visible=op>.3;
    if(f.t>=f.dur){fades.splice(i,1);f.after();}
  }
}
// violão
function startGuitar(){
  const L={skin:0xd9a074,shirt:0x7a2a2a,pants:0x2a3a60,shoe:0x222222,hair:0x4a2e1a,female:false};
  const c=mkNPC(false,L);c.g.position.set(-3.5,0,7.4);c.g.rotation.y=0;scene.add(c.g);play(c,'Idle_Talking_Loop');c.st='guitar';
  const gt=new THREE.Group(),wd=mat(0xb07030);
  const body=new THREE.Mesh(new THREE.BoxGeometry(.34,.1,.4),wd);const neck=new THREE.Mesh(new THREE.BoxGeometry(.06,.07,.55),mat(0x3a2210));neck.position.z=.42;
  const hole=new THREE.Mesh(new THREE.BoxGeometry(.12,.012,.12),mat(0x111111));hole.position.y=.056;gt.add(body,neck,hole);gt.rotation.set(.3,.5,0);scene.add(gt);c.hold=[gt];
  c.proxy=proxy(.9,1.8,.9,-3.5,.9,7.4,{label:()=>'Mandar o músico embora',act:()=>guitarTalk()});
  const o={c,snd:null};guitar=o;
  loadBuf('enaldinho').then(b=>{if(guitar===o)o.snd=playPos(b,-3.5,1.3,7.4,true,1.8);});
  toast('Alguém está tocando violão alto na frente da loja. Vá lá fora e mande a pessoa embora.',6500);
}
function guitarTalk(){
  const o=guitar;if(!o||o.c.st!=='guitar')return;focusOn(o.c);
  G.pause=true;
  const go=()=>{closeDlg();pages('Músico',['"Pô... tá bom, tá bom. Já tô indo, chefe. Era só um som."'],()=>{
    o.c.st='sai';stopPos(o.snd);G.sane=Math.min(100,G.sane+4);play(o.c,'Walk_Loop',.2);o.c.path=[[-3.5,12],[-14,12]];
    scene.remove(o.c.proxy);const i=inter.indexOf(o.c.proxy);if(i>=0)inter.splice(i,1);o.c.proxy=null;
    fades.push({c:o.c,t:0,dur:9,after:()=>{rmNPC(o.c);guitar=null;}});o.c.root.traverse(m=>{if(m.isSkinnedMesh){m.material.transparent=true;m.material.needsUpdate=true;}});
  });};
  dlg('Você','"Moço, aqui é um estabelecimento 24h, não dá pra tocar aqui na frente. Pode ir pra outro lugar?"',[{t:'Pedir com educação',f:go},{t:'Mandar embora na marra',f:go}]);
}
function updGuitar(dt){const o=guitar;tickNPC(o.c,dt);if(o.c.st==='sai')walkPath(o.c,dt,1.4);else G.sane=Math.max(1,G.sane-dt*.1);}
// mulher procurando o Enrique
function startWoman(){
  const L={skin:0xd9a074,shirt:0xc07090,pants:0x3a3a50,shoe:0x2a2018,hair:0x2a2a2a,female:true,longSleeve:false};
  const c=mkNPC(false,L);c.g.position.set(-.9,0,9);scene.add(c.g);play(c,'Walk_Loop');c.st='wom';c.zRow=3.8;c.path=[[-.9,6.3],[-.9,4.2],[0,3.8]];
  c.proxy=proxy(.9,1.9,.9,-.9,1,9,{label:()=>'Falar com a mulher',act:()=>womanTalk()});
  const o={c,snd:null};woman=o;
  loadBuf('enrique').then(b=>{if(woman===o)o.snd=playPos(b,c.g.position.x,1.4,c.g.position.z,true,1.8);});
}
function updWoman(dt){
  const o=woman,c=o.c;tickNPC(c,dt);
  if(c.st==='wom'){if(walkPath(c,dt,1.2)){kidRoute(c);}}
  else if(c.st==='sai'){if(walkPath(c,dt,1.3)){rmNPC(c);woman=null;return;}}
  if(c.proxy)c.proxy.position.set(c.g.position.x,1,c.g.position.z);
  movePos(o.snd,c.g.position.x,1.4,c.g.position.z);
}
function womanTalk(){
  const o=woman;if(!o||o.c.st!=='wom')return;focusOn(o.c);
  const c=o.c;c.st='fala';stopPos(o.snd);
  pages('Mulher',['"Eu estou procurando meu filho, o Enrique. Ele disse que iria comprar salgadinho aqui, mas não voltou pra casa... Adolescentes... Mas, bom... desculpe-me pelo incômodo."'],()=>{
    c.st='sai';play(c,'Walk_Loop',.2);c.path=[[0,c.zRow],[0,3.9],[-.9,4.2],[-.9,6.5],[-.9,12]];
    if(c.proxy){scene.remove(c.proxy);const i=inter.indexOf(c.proxy);if(i>=0)inter.splice(i,1);c.proxy=null;}
  });
}

// ---------- monstro do disjuntor ----------
function updMonster(dt){
  const m=monster,c=m.c;tickNPC(c,dt);
  ['lowerarm_l','lowerarm_r'].forEach(b=>{if(c.bones[b])c.bones[b].scale.setScalar(1.6);});
  const dx=c.g.position.x-P.x,dz=c.g.position.z-P.z,d=Math.hypot(dx,dz)||1;
  c.g.rotation.y=Math.atan2(-dx,-dz);
  if(m.vanish>0){m.vanish-=dt;const k=Math.max(0,m.vanish/.22);c.g.scale.setScalar(1.45*(.3+.7*k));if(m.vanish<=0){rmNPC(c);monster=null;monsterDone=true;}return;}
  const look=(-Math.sin(P.yaw)*dx-Math.cos(P.yaw)*dz)/d;
  if(d<14&&look>.8&&P.z<-3.2){ // jogador olhou
    m.vanish=.22;noise(.35,.35);blip(60,.35,'sawtooth',.18);flash('#000',.55);G.sane=Math.max(1,G.sane-6);
  }
}
function maybeMonster(){
  if(P.z>-3.3||Math.hypot(P.x-5,P.z+4.2)<3.5)return;
  const look=(-Math.sin(P.yaw)*(5-P.x)-Math.cos(P.yaw)*(-4.2-P.z))/Math.hypot(5-P.x,-4.2-P.z);
  if(look>.2)return; // só aparece quando o jogador não está olhando pra lá
  const L={skin:0x050505,shirt:0x050505,pants:0x050505,shoe:0x000000,hair:0x000000,female:false,longSleeve:true};
  const c=mkNPC(true,L,1.45);c.g.position.set(5,0,-4.2);scene.add(c.g);play(c,'Zombie_Idle_Loop',.1);
  monster={c,vanish:0};
  noise(.3,.12);
}
// ---------- celular / Bistetalk ----------
let phoneOpen=false;
function bossSay(t){chat.push({f:'b',t});unread=true;toast('Bistetalk — Chefe: '+t,5500);if(phoneOpen)drawPhone();}
function openPhone(){if(!hasPhone||!G.on||phoneOpen||reg||$('dlg').style.display==='block')return;phoneOpen=true;G.pause=true;phoneScr='home';drawPhone();$('phone').classList.add('on');}
function closePhone(){phoneOpen=false;$('phone').classList.remove('on');if(!reg&&$('dlg').style.display!=='block')G.pause=false;}
function drawPhone(){
  const el=$('phone').querySelector('.scr');
  if(phoneScr==='home'){
    el.innerHTML='<div class="apps"><button class="app" data-app="chat"><span>💬</span>Bistetalk'+((unread||unreadU)?' <b style="color:#f66">●</b>':'')+'</button><button class="app" data-app="calc"><span>🧮</span>Calculadora</button></div><p class="hint">Calculadora: atende o cliente do balcão quando o PC não pode ser usado.</p>';
  }else if(phoneScr==='list'){
    el.innerHTML='<div class="apps"><button class="app" data-open="boss"><span>👔</span>Chefe'+(unread?' <b style="color:#f66">●</b>':'')+'</button><button class="app" data-open="unk"><span>❓</span>Número desconhecido'+(unreadU?' <b style="color:#f66">●</b>':'')+'</button></div><button class="it" data-back="1">◀ Voltar</button>';
  }else if(phoneScr==='unk'){
    const opt=chatU.length&&!repliedU?'<button class="it" data-sayU="1">daqui 3 dias eu consigo, calma ae pae</button>':'';
    el.innerHTML='<div class="chat">'+(chatU.length?chatU.map(m=>m.f==='m'?'<div class="m m">'+m.t+'</div>':'<div class="m b"><small>Número desconhecido</small>🎤 Mensagem de áudio <button class="it" data-play="1" style="display:inline-block;width:auto;padding:3px 8px">▶ Ouvir</button></div>').join(''):'<p class="hint">Nenhuma mensagem.</p>')+'</div>'+opt+'<button class="it" data-back="1">◀ Voltar</button>';
    unreadU=false;
  }else{
    const opt=pcBroken&&!bossReported?'<button class="it" data-say="1">Chefe, alguém quebrou o PC da loja!</button>':'';
    el.innerHTML='<div class="chat">'+(chat.length?chat.map(m=>'<div class="m '+m.f+'">'+(m.f==='b'?'<small>Chefe</small>':'')+m.t+'</div>').join(''):'<p class="hint">Nenhuma conversa ainda.</p>')+'</div>'+opt+'<button class="it" data-back="1">◀ Voltar</button>';
    const c=el.querySelector('.chat');c.scrollTop=c.scrollHeight;unread=false;
  }
}
function unkAudio(){
  chatU.push({f:'b',audio:true});unreadU=true;repliedU=false;
  loadBuf('pix').then(b=>playGlobal(b,1.3));
  toast('Bistetalk — Número desconhecido enviou uma mensagem de áudio.',4500);if(phoneOpen)drawPhone();
}
$('phone').addEventListener('click',e=>{
  au();const b=e.target.closest('button');if(!b)return;
  if(b.id==='phx'){closePhone();return;}
  if(b.dataset.app==='chat'){phoneScr='list';drawPhone();}
  else if(b.dataset.open){phoneScr=b.dataset.open==='boss'?'chat':'unk';drawPhone();}
  else if(b.dataset.play){loadBuf('pix').then(bf=>playGlobal(bf,1.3));}
  else if(b.dataset.sayu){chatU.push({f:'m',t:'daqui 3 dias eu consigo, calma ae pae'});repliedU=true;drawPhone();}
  else if(b.dataset.app==='calc'){closePhone();if(cur&&cur.st==='espera')startServe(true);else toast('Nenhum cliente no balcão.');}
  else if(b.dataset.back){phoneScr=(phoneScr==='list')?'home':'list';drawPhone();}
  else if(b.dataset.say){
    chat.push({f:'m',t:'Chefe, alguém quebrou o PC da loja!'});bossReported=true;pcFixNight=nightIdx+3;drawPhone();
    setTimeout(()=>{chat.push({f:'b',t:'O QUÊ?! Quem foi?'});if(phoneOpen)drawPhone();},1500);
    setTimeout(()=>{chat.push({f:'b',t:'Vou puxar as câmeras pra ver quem foi.'});if(phoneOpen)drawPhone();},3500);
    setTimeout(()=>{chat.push({f:'b',t:'O PC só vai ser consertado daqui a 2 noites. Se vira com o celular até lá.'});unread=!phoneOpen;if(phoneOpen)drawPhone();},6000);
  }
});
$('bPhone').addEventListener('pointerdown',e=>{au();e.preventDefault();e.stopPropagation();openPhone();});

// ---------- input ----------
const key={};let joy={x:0,y:0,id:null},look={id:null,x:0,y:0};
addEventListener('keydown',e=>{au();key[e.code]=1;if(e.code==='KeyE')interact();if(e.code==='KeyQ')lockGlass();if(e.code==='KeyF')flashlight=!flashlight;});
addEventListener('keyup',e=>key[e.code]=0);
const joyEl=$('joy'),knob=$('knob');
function jset(e){const r=joyEl.getBoundingClientRect();let dx=(e.clientX-r.left-65)/45,dy=(e.clientY-r.top-65)/45;const l=Math.hypot(dx,dy);if(l>1){dx/=l;dy/=l;}joy.x=dx;joy.y=dy;knob.style.left=(45+dx*45)+'px';knob.style.top=(45+dy*45)+'px';}
joyEl.addEventListener('pointerdown',e=>{au();joy.id=e.pointerId;joyEl.setPointerCapture(e.pointerId);jset(e);e.stopPropagation();});
joyEl.addEventListener('pointermove',e=>{if(e.pointerId===joy.id)jset(e);});
const jend=e=>{if(e.pointerId===joy.id){joy.id=null;joy.x=joy.y=0;knob.style.left=knob.style.top='45px';}};
joyEl.addEventListener('pointerup',jend);joyEl.addEventListener('pointercancel',jend);
cv.addEventListener('pointerdown',e=>{au();if(look.id===null){look.id=e.pointerId;look.x=e.clientX;look.y=e.clientY;cv.setPointerCapture(e.pointerId);}});
cv.addEventListener('pointermove',e=>{if(e.pointerId===look.id){P.yaw-=(e.clientX-look.x)*.006;P.pitch=Math.max(-1.2,Math.min(1.2,P.pitch-(e.clientY-look.y)*.006));look.x=e.clientX;look.y=e.clientY;}});
const lend=e=>{if(e.pointerId===look.id)look.id=null;};cv.addEventListener('pointerup',lend);cv.addEventListener('pointercancel',lend);
function bind(id,f){const e=$(id);e.addEventListener('pointerdown',ev=>{au();ev.preventDefault();ev.stopPropagation();f();});}
bind('bAct',()=>interact());bind('bLock',()=>lockGlass());bind('bLamp',()=>{flashlight=!flashlight;});
const ray=new THREE.Raycaster();ray.far=2.6;let target=null;
function interact(){if(!G.on||G.pause)return;if(net.role==='guest'){toast('Convidado (beta): por enquanto só o anfitrião atende. Explore e observe!');return;}if(target&&target.userData.it){target.userData.it.act();au();}}
function findTarget(){
  ray.setFromCamera(new THREE.Vector2(0,0),cam);
  const hits=ray.intersectObjects(inter,false);target=null;
  for(const h of hits){if(h.object.userData.it&&h.object.userData.it.label()){target=h.object;break;}}
}

// ---------- arms (first person) ----------
let ARMY=-1.93;let armMix,armAct_,armCur='rest',armAnim={};const IDLE='relax';
function setupArms(){
  const a=ARMS.scene;a.traverse(o=>{if(o.isMesh||o.isSkinnedMesh){o.frustumCulled=false;}});conv(a);
  aScene.add(new THREE.AmbientLight(0xffffff,1.3));const dl=new THREE.DirectionalLight(0xffffff,1.5);dl.position.set(0,2,2);aScene.add(dl);
  a.position.set(0,ARMY,-.6);a.rotation.y=Math.PI;a.scale.setScalar(1);aScene.add(a);
  armMix=new THREE.AnimationMixer(a);ARMS.animations.forEach(c=>armAnim[c.name]=armMix.clipAction(c));
  armAnim[IDLE].play();
  armBroom=prop('Broom',1.25);armBroom.position.set(.38,-.85,-.75);armBroom.rotation.set(.25,0,-.3);armBroom.visible=false;aScene.add(armBroom);
}
let armT=0;
function armAct(n){const a=armAnim[n];if(!a)return;a.reset();a.setLoop(THREE.LoopOnce);a.clampWhenFinished=true;a.fadeIn(.1).play();armAnim[IDLE].fadeOut(.2);armT=.7;}
function armTick(dt){if(!armMix)return;armMix.update(dt);if(armT>0){armT-=dt;if(armT<=0){Object.values(armAnim).forEach(x=>{if(x!==armAnim[IDLE])x.fadeOut(.2);});armAnim[IDLE].reset().fadeIn(.2).play();}}}

// ---------- main loop ----------
function collide(nx,nz){const r=.3;for(const c of colliders){if(nx>c[0]-r&&nx<c[2]+r&&nz>c[1]-r&&nz<c[3]+r)return true;}return false;}
function tick(dt){
  if(!G.on){return;}
  const mv=(!G.pause),GU=net.role==='guest';
  // clock
  if(mv&&!GU){G.t+=dt/SPM;WIN.forEach(w=>setDirt(w,w.dirt+dt/SPM/160));if(dirtAvg()>.85)G.sane=Math.max(1,G.sane-dt*.1);}
  const hh=Math.floor(G.t/60),mm=Math.floor(G.t%60);
  // events
  if(!GU)NOITES[nightIdx].eventos.forEach((e,i)=>{if(!evDone[i]&&G.t>=e.t){evDone[i]=1;runEvent(e);}});
  if(!GU&&G.t>=360){endNight();return;}
  if(!GU&&nightIdx===3&&no5&&G.t>=300&&G.t<330){ // visitante na porta às 5h
    if(lockT<=0&&!G.__door){G.__door=1;scare();gameOver('Você abriu a porta às 5h. Não devia.');return;}
  }
  // player
  if(mv){
    let fx=0,fz=0;const f=(key.KeyW||key.ArrowUp?1:0)-(key.KeyS||key.ArrowDown?1:0)-joy.y,s=(key.KeyD?1:0)-(key.KeyA?1:0)+joy.x;
    if(key.ArrowLeft)P.yaw+=dt*2;if(key.ArrowRight)P.yaw-=dt*2;
    const sp=(chase?3.5:2.7);const l=Math.hypot(f,s);const ff=l>1?f/l:f,ss=l>1?s/l:s;
    fx=-Math.sin(P.yaw)*ff+Math.cos(P.yaw)*ss;fz=-Math.cos(P.yaw)*ff-Math.sin(P.yaw)*ss;
    const nx=P.x+fx*sp*dt,nz=P.z+fz*sp*dt;
    if(!collide(nx,P.z)&&inB(nx,P.z))P.x=nx;if(!collide(P.x,nz)&&inB(P.x,nz))P.z=nz;
    P.bob+=Math.hypot(fx,fz)*sp*dt*5;
  }
  if(GU)guestTick(dt);else simTick(dt,mv);
  // flicker/sanity
  const flick=(G.sane<50?.04:.004)+(G.t>=240&&G.t<330?.03:0)+(G.t>=120&&G.t<240?.01:0);
  if(!blackout)lights.forEach(l=>{l.intensity=Math.random()<flick?l.userData.base*.1:l.userData.base;});
  streetLights.forEach(l=>{l.intensity=Math.random()<.01?1:l.userData.base;});
  FOG.density=.075+(G.t>=120&&G.t<240?.05:0)+(G.sane<40?.03:0)+(chase?.02:0);
  const a=Math.max(0,(50-G.sane)/50)*.55;$('sane').style.background='radial-gradient(ellipse at center,transparent 25%,rgba(130,0,10,'+a.toFixed(2)+') 100%)';
  if(G.sane<30&&Math.random()<.0015){noise(.3,.12);}
  // ui
  $('top').innerHTML='<b>'+String(hh).padStart(2,'0')+':'+String(mm).padStart(2,'0')+'</b> · '+NOITES[nightIdx].nome+'<br>'+R$(G.money)+' <span style="opacity:.6">/ meta '+R$(GOAL)+'</span>'+(blackout?'<br><span style="color:#f66">SEM ENERGIA</span>':'')+(lockT>0?'<br><span style="color:#f66">VIDRO TRANCADO</span>':'')+(ringing?'<br><span style="color:#ffe9a8">☎ TOCANDO</span>':'');
  $('bars').innerHTML='SANIDADE <span class="bar"><i style="width:'+G.sane+'%;background:'+(G.sane<35?'#d44':'#6c8')+'"></i></span><br>ERROS '+'✖'.repeat(G.strikes)+'<span style="opacity:.35">'+'✖'.repeat(3-G.strikes)+'</span>';
  if(ringing&&Math.random()<.02)ring();
  findTarget();$('prompt').textContent=(target&&!G.pause)?target.userData.it.label():'';
}
function simTick(dt,mv){
  // spawn
  if(!cur&&!diego&&!blackout&&!chase&&lockT<=0&&G.t>=spawnT&&G.t<345&&!(nightIdx===3&&G.t>=300&&G.t<330))spawnCustomer();
  if(lockT>0){lockT-=dt;shutter.scale.y=Math.min(1,shutter.scale.y+dt*3);if(lockT<=0){toast('O vidro subiu.');}}
  else if(!chase){shutter.scale.y=Math.max(.001,shutter.scale.y-dt*3);}
  shutter.position.y=3-1.5*shutter.scale.y;
  if(lockCD>0&&lockCD<900)lockCD-=dt;
  if(diego)updDiego(mv?dt:0);
  if(cur)updNPC(cur,mv?dt:0);if(elg)updNPC(elg,mv?dt:0);if(kid)updKid(mv?dt:0);if(blackout&&!monsterDone&&!monster&&nightIdx===0&&mv)maybeMonster();if(monster)updMonster(mv?dt:0);if(homeless)updHomeless(mv?dt:0);if(guitar)updGuitar(mv?dt:0);if(woman)updWoman(mv?dt:0);updFades(mv?dt:0);
  if(nextRnd>0&&mv&&G.t>=nextRnd){if(evBusy())nextRnd=G.t+6;else startRndEvent();}
  if(nightIdx>=1&&mv){dirtT-=dt/SPM;if(dirtT<=0){dirtT=rnd(10,20);if(dirts.length<7)spawnDirt();}}
  if(kidAt>0&&G.t>=kidAt&&!kid&&!chase&&!blackout){kidAt=-1;spawnKid();}leaving.forEach(c=>updNPC(c,dt));
  for(let i=leaving.length-1;i>=0;i--)if(!leaving[i].g.parent)leaving.splice(i,1);
  // sal
  if(nightIdx===0){if(stockOf('sal')===0){G.__salT=(G.__salT||0)+dt/SPM;if(G.__salT>25){G.__salT=0;hit(12,'O sal acabou! Algo se mexe no escuro...');noise(.5,.3);}}else G.__salT=0;}
  // chase
  if(chase){
    chase.mixer.update(dt);const dx=P.x-chase.g.position.x,dz=P.z-chase.g.position.z,d=Math.hypot(dx,dz);
    const sp=2.55+Math.min(.5,(G.t-270)/180);
    const base=Math.atan2(dx,dz);let moved=false;
    for(const off of [0,.5,-.5,1,-1,1.6,-1.6]){const ang=base+off;const nx=chase.g.position.x+Math.sin(ang)*sp*dt,nz=chase.g.position.z+Math.cos(ang)*sp*dt;
      if(!collide(nx,nz)){chase.g.position.x=nx;chase.g.position.z=nz;moved=true;break;}}
    chase.g.rotation.y=Math.atan2(dx,dz);
    ['lowerarm_l','lowerarm_r'].forEach(b=>{if(chase.bones[b])chase.bones[b].scale.setScalar(1.6);});
    if(d<.9){gameOver('Ele te alcançou. Você era a quinta noite.');}
  }
}
const clock=new THREE.Clock();
function frame(){
  requestAnimationFrame(frame);
  if(document.hidden)return;
  const dt=Math.min(.05,clock.getDelta());
  tick(dt);netTick(dt);focusTick(dt);armTick(dt);updListener();$('bPhone').innerHTML=(unread||unreadU)?'CELULAR<br>●':'CELULAR';
  if(drawer){drawerK+=((drawerOpen?1:0)-drawerK)*Math.min(1,dt*8);drawer.position.z=2.85-.3*drawerK;}
  if(beltMove>0){beltMove-=dt;if(beltTex)beltTex.offset.x+=dt*.6;}
  if(arrowObj){arrowObj.rotation.y+=dt*.9;arrowObj.position.y=1.95+Math.sin(performance.now()/700)*.07;}
  const bob=Math.sin(P.bob)*.035*(G.on?1:0);
  cam.position.set(P.x,1.7+bob,P.z);cam.rotation.set(P.pitch,P.yaw,0,'YXZ');
  // lanterna
  fl.visible=flashlight||blackout; fl.intensity=blackout?16:(flashlight?4:0);
  if(tstop)return;
  R.clear();R.render(scene,cam);R.clearDepth();
  if(armMix&&G.on&&!G.pause){aCam.position.set(0,0,0);aCam.rotation.set(0,0,0);ARMS.scene.position.y=ARMY+bob*.8;R.render(aScene,aCam);}
}
const fl=new THREE.SpotLight(0xfff0d0,9,16,.55,.6,1.4);fl.position.set(0,0,0);cam.add(fl);fl.target.position.set(0,0,-5);cam.add(fl.target);


// ---------- Diego (cliente que foge sem pagar) ----------
const DMAP={'腰':'pelvis','上半身':'spine_01','上半身2':'spine_02','首':'neck_01','頭':'head',
 '左肩':'clavicle_l','左腕':'upperarm_l','左ひじ':'lowerarm_l','左手首':'hand_l','左足':'thigh_l','左ひざ':'calf_l','左足首':'foot_l','左つま先':'ball_l',
 '右肩':'clavicle_r','右腕':'upperarm_r','右ひじ':'lowerarm_r','右手首':'hand_r','右足':'thigh_r','右ひざ':'calf_r','右足首':'foot_r','右つま先':'ball_r'};
const DDIR={'左腕':['upperarm_l','lowerarm_l','左ひじ'],'左ひじ':['lowerarm_l','hand_l','左手首'],'左足':['thigh_l','calf_l','左ひざ'],'左ひざ':['calf_l','foot_l','左足首'],'左足首':['foot_l','ball_l','左つま先'],
 '右腕':['upperarm_r','lowerarm_r','右ひじ'],'右ひじ':['lowerarm_r','hand_r','右手首'],'右足':['thigh_r','calf_r','右ひざ'],'右ひざ':['calf_r','foot_r','右足首'],'右足首':['foot_r','ball_r','右つま先']};
const _v1=new THREE.Vector3(),_v2=new THREE.Vector3();
const _qa=new THREE.Quaternion(),_qb=new THREE.Quaternion(),_qc=new THREE.Quaternion(),_qd=new THREE.Quaternion();
function mkDiego(){
  const sroot=SU.clone(UAL1.scene);sroot.traverse(o=>{if(o.isSkinnedMesh)o.visible=false;});
  const g=new THREE.Group();g.add(sroot);
  const dm=SU.clone(DIEGO.scene);const hd=new THREE.Group();hd.add(dm);g.add(hd);
  dm.traverse(o=>{if(o.isSkinnedMesh)o.frustumCulled=false;});
  g.updateMatrixWorld(true);
  const dn=o=>o.name.replace(/_\d+$/,'');
  const sb={};sroot.traverse(o=>{if(o.isBone)sb[o.name]=o;});
  const tb={};dm.traverse(o=>{if(o.isBone)tb[dn(o)]=o;});
  // orientação: frente = tornozelo -> ponta do pé
  if(tb['左足首']&&tb['左つま先']){const a=new THREE.Vector3(),b=new THREE.Vector3();tb['左足首'].getWorldPosition(a);tb['左つま先'].getWorldPosition(b);hd.rotation.y=-Math.atan2(b.x-a.x,b.z-a.z);}
  hd.updateMatrixWorld(true);
  let box=new THREE.Box3().setFromObject(dm,true);hd.scale.setScalar(1.85/Math.max(.1,box.max.y-box.min.y));hd.updateMatrixWorld(true);
  box=new THREE.Box3().setFromObject(dm,true);hd.position.y=-box.min.y;g.updateMatrixWorld(true);
  const gq=new THREE.Quaternion();
  const infos=[],idx=new Map();
  dm.traverse(o=>{if(o===dm||o.isMesh)return;
    const info={o,par:idx.has(o.parent)?idx.get(o.parent):-1,rest:o.getWorldQuaternion(new THREE.Quaternion()),loc:o.quaternion.clone(),src:null,srest:null};
    const sn=DMAP[dn(o)];if(o.isBone&&sn&&sb[sn]){info.src=sb[sn];info.srest=sb[sn].getWorldQuaternion(new THREE.Quaternion());}
    const dd=DDIR[dn(o)];if(info.src&&dd&&sb[dd[1]]&&tb[dd[2]]){info.sc=sb[dd[1]];const pa=o.getWorldPosition(new THREE.Vector3()),pb=tb[dd[2]].getWorldPosition(new THREE.Vector3());info.rdir=pb.sub(pa).normalize();}
    idx.set(o,infos.length);infos.push(info);});
  const rootG=dm.getWorldQuaternion(new THREE.Quaternion());
  const mixer=new THREE.AnimationMixer(sroot);const acts={};
  const act=n=>{if(!acts[n]){const c=CLIPS[n];if(!c)return null;acts[n]=mixer.clipAction(c);}return acts[n];};
  const bones={hand_r:tb['右手首'],head:tb['頭'],neck_01:tb['首']};
  return {g,mixer,act,bones,cur:null,infos,rootG,hold:[],path:[],pause:0,st:'entra'};
}
function retargetD(d){
  const g=d.g;g.updateMatrixWorld(true);g.getWorldQuaternion(_qa).invert();
  const cur=d.cur_||(d.cur_=d.infos.map(()=>new THREE.Quaternion()));
  d.infos.forEach((n,i)=>{
    const pq=n.par>=0?cur[n.par]:d.rootG;
    if(n.src&&n.rdir){
      n.src.getWorldPosition(_v1);n.sc.getWorldPosition(_v2);_v2.sub(_v1).applyQuaternion(_qa).normalize();
      cur[i].setFromUnitVectors(n.rdir,_v2).multiply(n.rest);
      n.o.quaternion.copy(_qd.copy(pq).invert().multiply(cur[i]));
    }else if(n.src){
      n.src.getWorldQuaternion(_qb).premultiply(_qa);               // origem no referencial do grupo
      _qc.copy(n.srest).invert();_qb.multiply(_qc);                  // delta = atual * repouso^-1
      cur[i].copy(_qb).multiply(n.rest);                             // alvo = delta * repouso do alvo
      n.o.quaternion.copy(_qd.copy(pq).invert().multiply(cur[i]));
    }else cur[i].copy(pq).multiply(n.loc);
  });
  g.updateMatrixWorld(true);
}
function spawnDiego(){
  const pool=slots.filter(q=>q.filled&&q.id!=='sal');
  if(diego)return false;
  if(!pool.length){toast('Nada acontece...');return false;}
  const sl=pick(pool),it=ITENS.find(i=>i.id===sl.id),sz=sl.z+sl.side*.58;
  const d=mkDiego();d.sl=sl;d.it=it;d.st='entra';
  d.path=[[-0.9,9],[-0.9,6.3],[-0.9,4.2],[0,3.8],[0,sz],[sl.x,sz,'pick'],[0,sz],[0,3.8],[-0.9,4.2],[-0.9,6.3],[-0.9,9.6]];
  d.g.position.set(-0.9,0,9);d.g.rotation.y=Math.PI;play(d,'Walk_Loop',.1);scene.add(d.g);
  diego=d;loadBuf('timestop');loadBuf('theworld');loadBuf('resume');return true;
}
function bizarro(){setTimeout(()=>toast('Você: "Que bizarro..."',3400),500);}
function arrowAct(){
  if(diego||arrowBusy||G.pause)return;
  arrowBusy=true;armAct('grab.R');flash('#fff',.6);noise(.5,.25);blip(90,.7,'sawtooth',.1);
  toast('Você toca a ponta da flecha. Algo entrou na loja...',4200);
  setTimeout(()=>{arrowBusy=false;if(G.on&&!diego)spawnDiego();},2200);
}
function updDiego(dt){
  const d=diego;if(!d)return;
  d.mixer.update(dt);
  if(d.st==='entra'||d.st==='foge'){
    if(d.pause>0){d.pause-=dt;
      if(d.pause<=0){setSlot(d.sl,false);const p=prop(d.it.prop,.22);scene.add(p);d.hold.push(p);blip(350,.05);
        d.st='foge';play(d,'Walk_Loop',.15,1.25);toast('aquele cliente está saindo sem pagar!!!',4200);blip(160,.25,'sawtooth',.08);}
    }else if(d.path.length){
      const [tx,tz,act]=d.path[0];const dx=tx-d.g.position.x,dz=tz-d.g.position.z,l=Math.hypot(dx,dz);
      const sp=d.st==='foge'?1.75:1.35;
      if(l<.08){d.path.shift();
        if(act==='pick'){d.pause=1.3;d.g.rotation.y=d.sl.side>0?Math.PI:0;play(d,CLIPS.Interact?'Interact':'Idle_Loop',.15);}
        if(!d.path.length){diegoEscape();return;}}
      else if(dt>0){d.g.position.x+=dx/l*sp*dt;d.g.position.z+=dz/l*sp*dt;d.g.rotation.y=Math.atan2(dx,dz);}
    }
    if(d.st==='foge'&&dt>0&&Math.hypot(P.x-d.g.position.x,P.z-d.g.position.z)<2.1){diegoCall();}
  }else if(d.st==='call'){
    d.g.rotation.y=Math.atan2(P.x-d.g.position.x,P.z-d.g.position.z);d.callT-=dt;if(d.callT<=0)diegoStop();
  }
  retargetD(d);
  if(d.hold.length&&d.bones.hand_r){d.bones.hand_r.getWorldPosition(_v);d.hold.forEach((h,i)=>h.position.set(_v.x,_v.y-.05+i*.03,_v.z));}
}
function diegoEscape(){hit(3,'O cliente fugiu sem pagar!');endDiego();bizarro();}
function diegoCall(){
  const d=diego;d.st='call';d.path=[];d.callT=1;play(d,'Idle_Loop',.2);
  const b=BUF.timestop;if(b){playGlobal(b,2);}else loadBuf('timestop').then(x=>x&&playGlobal(x,2));
}
function diegoStop(){
  const d=diego;d.st='frozen';tpaused=!G.pause;G.pause=true;tstop=true;
  const b=BUF.theworld;if(b)playGlobal(b,2);else loadBuf('theworld').then(x=>x&&playGlobal(x,2));
  $('c').style.filter='invert(1) grayscale(1) sepia(1) hue-rotate(180deg) saturate(9) contrast(1.2)';
  setTimeout(()=>{
    if(diego!==d)return;
    {const rb=BUF.resume;if(rb)playGlobal(rb,2);}
    $('c').style.filter='';tstop=false;if(tpaused)G.pause=false;tpaused=false;
    const a=Math.hypot(P.x+.9,P.z-8.4)>Math.hypot(P.x+4,P.z-7.6)?[-0.9,8.4]:[-4,7.6];
    d.g.position.set(a[0],0,a[1]);d.g.rotation.y=Math.atan2(P.x-a[0],P.z-a[1]);d.path=[];d.st='fora';play(d,'Idle_Loop',.05);
    setTimeout(()=>{if(diego===d){endDiego();bizarro();}},3000);
  },5000);
}
function endDiego(){
  if(tstop){tstop=false;$('c').style.filter='';if(tpaused)G.pause=false;tpaused=false;}
  const d=diego;if(!d)return;scene.remove(d.g);d.hold.forEach(h=>scene.remove(h));diego=null;
}

// ---------- intro ----------
function typeScreen(text,done){
  const t=$('introTx'),b=$('introBtn');t.textContent='';b.style.visibility='hidden';let i=0;
  const iv=setInterval(()=>{i++;t.textContent=text.slice(0,i);const ch=text[i-1];if(ch&&ch!==' '&&i%2===0)blip(300+(ch.charCodeAt(0)%6)*30,.035,'square',.035);
    if(i>=text.length){clearInterval(iv);b.style.visibility='visible';b.onclick=()=>{au();done();};}},34);
}
function playIntro(go){
  $('menu').classList.remove('on');$('intro').classList.add('on');
  typeScreen('Você queria comprar um PobreStation pra poder jogar GTI 7, mas ele custava '+R$(GOAL)+'.',()=>{
    typeScreen('Então eu peguei '+R$(GOAL)+' com um agiota, mas como estou desempregado eu não consigo pagar... Então arrumei o emprego mais fácil que achei.',()=>{
      $('intro').classList.remove('on');go();});});
}
// ---------- boot ----------

// ---------- multiplayer (beta): P2P via PeerJS, anfitrião manda no jogo ----------
const net={role:null,peer:null,conn:null,code:'',rp:null,av:null,ghosts:new Map(),acc:0,sacc:0,nid:0,lx:0,lz:0};
const MPCFG=()=>window.MP_CFG||{};
function mpLog(t){const e=$('mpst');if(e)e.textContent=t;}
function netSend(m){try{if(net.conn&&net.conn.open)net.conn.send(m);}catch(e){}}
function netClear(){
  if(net.av){rmNPC(net.av);net.av=null;}net.rp=null;
  net.ghosts.forEach(g=>{if(g.d)scene.remove(g.g);else rmNPC(g);});net.ghosts.clear();
}
function netReset(){
  try{net.conn&&net.conn.close();}catch(e){}try{net.peer&&net.peer.destroy();}catch(e){}
  net.conn=null;net.peer=null;net.role=null;net.code='';netClear();
}
function mpUI(){
  let o=$('mp');if(!o){o=document.createElement('div');o.id='mp';o.className='ov';document.body.appendChild(o);}
  o.innerHTML='<h1>MULTIPLAYER<br><span style="font-size:14px;opacity:.7">BETA · 2 jogadores · cooperativo</span></h1>'+
   '<div id="mpb"><button class="mb" id="mpH">CRIAR SALA</button><br><input id="mpC" maxlength="4" placeholder="CÓDIGO" style="font:bold 20px monospace;width:130px;text-align:center;text-transform:uppercase;padding:8px;margin:7px"><button class="mb" id="mpJ">ENTRAR</button></div>'+
   '<p id="mpst" style="min-height:44px;font-size:15px"></p><div id="mpgo"></div><button class="mb" id="mpX" style="background:#3a2424;border-color:#c99">VOLTAR</button>';
  o.classList.add('on');
  $('mpH').onclick=()=>{au();mpHost();};
  $('mpJ').onclick=()=>{au();const c=$('mpC').value.trim().toUpperCase();if(c.length<4){mpLog('Digite o código de 4 letras.');return;}mpJoin(c);};
  $('mpX').onclick=()=>{netReset();o.classList.remove('on');};
}
function mpHost(){
  netReset();const code=Array.from({length:4},()=>'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random()*24|0]).join('');
  net.role='host';net.code=code;mpLog('Criando sala…');
  const pr=new Peer('mbn-'+code,MPCFG());net.peer=pr;
  pr.on('open',()=>mpLog('Sala '+code+' pronta. Peça para o amigo entrar com esse código.'));
  pr.on('error',e=>{if(e.type==='unavailable-id')mpHost();else mpLog('Erro de rede: '+e.type);});
  pr.on('connection',c=>{if(net.conn&&net.conn.open){c.close();return;}net.conn=c;mpConn(c);});
}
function mpJoin(code){
  netReset();net.role='guest';net.code=code;mpLog('Conectando à sala '+code+'…');
  const pr=new Peer(MPCFG());net.peer=pr;
  pr.on('open',()=>{const c=pr.connect('mbn-'+code,{reliable:true});net.conn=c;mpConn(c);});
  pr.on('error',e=>{mpLog(e.type==='peer-unavailable'?'Sala não encontrada.':'Erro de rede: '+e.type);});
  setTimeout(()=>{if(net.role==='guest'&&!(net.conn&&net.conn.open)&&$('mp')&&$('mp').classList.contains('on'))mpLog('Não conectou. Confira o código e a internet dos dois.');},15000);
}
function mpConn(c){
  c.on('open',()=>{
    if(net.role==='host'){
      mpLog('Amigo conectado!');
      $('mpgo').innerHTML='<button class="mb" id="mpS">COMEÇAR NOITE 1</button>';
      $('mpS').onclick=()=>{au();$('mp').classList.remove('on');G.money=0;hasPhone=false;pcBroken=false;pcFixNight=-1;bossReported=false;elgDone=false;monsterDone=false;diegoDone=false;chat=[];chatU=[];unreadU=false;repliedU=false;snap=null;snapI=-1;startNight(0);};
    }else mpLog('Conectado! Aguarde o anfitrião começar a noite…');
  });
  c.on('data',onNet);
  c.on('close',()=>{if(net.role){toast('Seu amigo desconectou.');const r=net.role;netReset();if(r==='guest'&&G.on){G.on=false;$('end').innerHTML='<h1>Desconectado</h1><p>O anfitrião saiu.</p><button class="mb" onclick="location.reload()">Voltar ao menu</button>';$('end').classList.add('on');}}});
}
function onNet(m){
  if(!m||!m.t)return;
  if(m.t==='p'){net.rp=m;if(!net.av&&G.on){net.av=mkNPC(false,{skin:0xd9a074,shirt:net.role==='host'?0xe07830:0x3a7ac0,pants:0x2a3a60,shoe:0x1a1a1a,hair:0,female:false,longSleeve:false,acc:{hat:net.role==='host',hatColor:0x40a060,glasses:null,tint:0}});net.av.g.position.set(m.x,0,m.z);scene.add(net.av.g);}}
  else if(m.t==='go'&&net.role==='guest'){$('mp').classList.remove('on');$('end').classList.remove('on');netClear();G.money=m.m||0;startNight(m.n);}
  else if(m.t==='s'&&net.role==='guest'){G.t=m.g.t;G.money=m.g.m;G.sane=m.g.s;G.strikes=m.g.k;applyEnts(m.e);}
  else if(m.t==='end'&&net.role==='guest'){G.on=false;closeUI();netClear();$('end').innerHTML='<h1>Noite encerrada</h1><p>Aguardando o anfitrião continuar…</p>';$('end').classList.add('on');}
  else if(m.t==='over'&&net.role==='guest'){G.on=false;closeUI();$('end').innerHTML='<h1 style="color:#d33">FIM DE JOGO</h1><p>'+m.msg+'</p><p>Aguardando o anfitrião…</p>';$('end').classList.add('on');}
  else if(m.t==='toast'){toast(m.x);}
}
function applyEnts(list){
  const seen=new Set();
  (list||[]).forEach(e=>{
    seen.add(e.id);let g=net.ghosts.get(e.id);
    if(!g){g=e.k==='d'?mkDiego():mkNPC(false,e.L);if(e.k==='d'){g.d=true;}g.g.position.set(e.x,0,e.z);scene.add(g.g);net.ghosts.set(e.id,g);}
    g.tx=e.x;g.tz=e.z;g.try=e.ry;g.ta=e.a;
  });
  net.ghosts.forEach((g,id)=>{if(!seen.has(id)){if(g.d)scene.remove(g.g);else rmNPC(g);net.ghosts.delete(id);}});
}
function guestTick(dt){}
function netTick(dt){
  if(!net.role||!G.on)return;
  net.acc+=dt;
  if(net.acc>.1){net.acc=0;const mvg=Math.hypot(P.x-net.lx,P.z-net.lz)>.03;net.lx=P.x;net.lz=P.z;netSend({t:'p',x:P.x,z:P.z,yaw:P.yaw,mv:mvg});}
  if(net.role==='host'){
    net.sacc+=dt;
    if(net.sacc>.16){net.sacc=0;
      const e=[];const add=(c,k)=>{if(!c||!c.g)return;if(!c.nid)c.nid=++net.nid;e.push({id:c.nid,k,x:+c.g.position.x.toFixed(2),z:+c.g.position.z.toFixed(2),ry:+c.g.rotation.y.toFixed(2),a:c.cur||'Idle_Loop',L:k==='n'?c.L:undefined});};
      add(cur,'n');add(elg,'n');add(diego,'d');
      netSend({t:'s',g:{t:+G.t.toFixed(1),m:G.money,s:Math.round(G.sane),k:G.strikes},e});
    }
  }
  if(net.av&&net.rp){
    const a=net.av,r=net.rp,k=Math.min(1,dt*10);
    a.g.position.x+=(r.x-a.g.position.x)*k;a.g.position.z+=(r.z-a.g.position.z)*k;
    let dy=(r.yaw+Math.PI)-a.g.rotation.y;dy=Math.atan2(Math.sin(dy),Math.cos(dy));a.g.rotation.y+=dy*k;
    play(a,r.mv?'Walk_Loop':'Idle_Loop',.2);tickNPC(a,dt);
  }
  net.ghosts.forEach(g=>{
    const k=Math.min(1,dt*8);g.g.position.x+=(g.tx-g.g.position.x)*k;g.g.position.z+=(g.tz-g.g.position.z)*k;
    let dy=g.try-g.g.rotation.y;dy=Math.atan2(Math.sin(dy),Math.cos(dy));g.g.rotation.y+=dy*k;
    if(g.ta)play(g,g.ta,.2);
    if(g.d){g.mixer.update(dt);retargetD(g);}else tickNPC(g,dt);
  });
}

async function boot(){
  try{
    const dgm=await new Promise(r=>new MMDLoader().load('models/diego2/diego.pmx',m=>r({scene:m}),undefined,e=>{console.warn('pmx',e);r(null);}));
    const [pr,kit,car,arms,u1,u2,arw,ah,ar,aj,...mds]=await Promise.all(['props','kit','carro','arms','ual1','ual2','arrow','acc_hat','acc_round','acc_juliet','foods2','shelves_w','generator','cashier','pc90','storage','van'].map(n=>load('models/'+n+'.glb').catch(e=>{console.warn(n,e);return null;})));
    if(pr){indexProps(pr);conv(pr.scene);pr.scene.traverse(o=>{if(o.isMesh)[].concat(o.material).forEach(m=>{if(m.map){m.emissive=new THREE.Color(1,1,1);m.emissiveMap=m.map;m.emissiveIntensity=.6;}});});}
    if(kit){conv(kit.scene,{side:THREE.DoubleSide});indexKit(kit);}
    if(car){CAR=car.scene;conv(CAR);const b=new THREE.Box3().setFromObject(CAR),s=4.4/Math.max(b.max.x-b.min.x,b.max.z-b.min.z);CAR.scale.setScalar(s);CAR.updateMatrixWorld(true);const b2=new THREE.Box3().setFromObject(CAR);CAR.position.y=-b2.min.y;const w=new THREE.Group();w.add(CAR);CAR=w;}
    ARMS=arms;UAL1=u1;UAL2=u2;if(arw)ARROW=arw;
    ['foods2','shelves_w','generator','cashier','pc90','storage','van'].forEach((k,i)=>{const g=mds[i];if(g){conv(g.scene,{side:THREE.DoubleSide});g.scene.updateMatrixWorld(true);MD[k]=g;}});if(MD.foods2)indexProps(MD.foods2);
    ACC={hat:ah,round:ar,juliet:aj};if(dgm){dgm.scene.traverse(o=>{if(o.isSkinnedMesh)o.frustumCulled=false;});DIEGO=dgm;}
    [u1,u2].forEach(u=>u&&u.animations.forEach(c=>{CLIPS[c.name]=c;}));
    buildWorld();if(ARMS)setupArms();
  }catch(e){console.error(e);$('msub').textContent='Erro: '+e.message;return;}
  $('msub').textContent='Um jogo de terror ao estilo PS1/PS2. Você é o novo atendente da noite. Cinco noites. Das 00:00 às 06:00.';
  const mb=$('mbtns');let sv=null;try{sv=JSON.parse(localStorage.getItem('mbn')||'null');}catch(e){}
  mb.innerHTML='<button class="mb" id="bn">NOVO JOGO</button><button class="mb" id="bmp">MULTIPLAYER (beta)</button>'+(sv?'<button class="mb" id="bc">CONTINUAR (noite '+sv.n+')</button>':'')+'<p style="font-size:12px;opacity:.6;margin-top:14px">Joystick esquerdo: andar · Arraste a tela: olhar · INTERAGIR: usar/atender · TRANCAR VIDRO: repele visitantes<br>Teclado: WASD, E, Q, F</p>';
  $('bn').onclick=()=>{au();playIntro(()=>{G.money=0;hasPhone=false;pcBroken=false;pcFixNight=-1;bossReported=false;elgDone=false;monsterDone=false;diegoDone=false;chat=[];chatU=[];unreadU=false;repliedU=false;snap=null;snapI=-1;startNight(0);});};
  $('bmp').onclick=()=>{au();mpUI();};
  if(sv)$('bc').onclick=()=>{au();G.money=sv.m;hasPhone=!!sv.ph;pcBroken=!!sv.pb;pcFixNight=sv.pf??-1;bossReported=!!sv.br;elgDone=!!sv.eg;monsterDone=!!sv.ms;diegoDone=!!sv.dg;snap=null;snapI=-1;startNight(sv.n);};
  window.__g={R,net,mpHost,mpJoin,d:{mk:mkNPC,tn:tickNPC,accTest(n,ry,x){const m=accModel(n);if(!m)return 'none';m.position.set(x||0,1.6,1);m.rotation.y=ry||0;m.scale.multiplyScalar(6);scene.add(m);return m;},pickBox,slotAct,arrowAct,get wb(){return whBoxes},get carry(){return carry},get boxUsed(){return boxUsed},get dg(){return diego},spawnDiego,get dgDone(){return diegoDone},set dgDone(v){diegoDone=v},set dgAt(v){diegoAt=v},get bo(){return blackout},get md(){return monsterDone},maybeMonster,get mon(){return monster},startHomeless,startGuitar,startWoman,get hl(){return homeless},get gt(){return guitar},get wm(){return woman},homelessTalk,guitarTalk,womanTalk,get cc(){return custCount},set cc(v){custCount=v},get elg(){return elg},get kid(){return kid},get hasPhone(){return hasPhone},get pcBroken(){return pcBroken},get hasBroom(){return hasBroom},get dirts(){return dirts.length},spawnKid,elgAudio,get chat(){return chat}},anim:()=>armAnim,arms:()=>ARMS.scene,G,P,tick,spawnCustomer,startNight,get cur(){return cur},slots,runEvent,startChase,scene,cam,endNight,get chase(){return chase}};
  frame();
}
boot();
