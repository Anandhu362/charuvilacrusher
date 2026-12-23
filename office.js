// The 3D office. Light is pre-baked into textures (daylight, evening, and the glow of the monitor on its own).
// The website is real HTML, fitted to the monitor with a CSS matrix. The samples and the clock can be zoomed into:
// the camera "swooshes" there with real motion blur, worked out from how far each pixel moved since the last frame.
{
const $=id=>document.getElementById(id),root=document.documentElement,cv=$('gl'),site=$('site'),sc=$('scroll');
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches,mouse=matchMedia('(hover:hover)').matches;
const W=1152,H=720;                                   // layout size of the site on the monitor
const SCR={x:.36,y:.225,cy:1.1325,z:-.0995};          // half width, half height, centre height, depth (metres)
const TAN=Math.tan(17*Math.PI/180);                   // half of the 34 degree lens
const onlySite=()=>{root.className='js full';$('back').remove()};
const minScale=mouse?.33:.42;                         // below this the site is too small to use, so a tap opens it
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),mix=(a,b,t)=>a+(b-a)*t;
const glide=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2,swish=t=>t<.5?8*t**4:1-8*(1-t)**4;

const gl=cv.getContext('webgl2',{antialias:true,alpha:false,powerPreference:'low-power'});
if(!gl)onlySite();else{
let meta,meshes=[],mode='room',look=null,vw=1,vh=1,dirty=true,moving=null,evening=0,eveningTo=0,glow=[1,1,1],mvp,before=null,frameMs=16,sharp=false;
const kick={roll:0,fov:1};

// ---- shaders
const VS=`#version 300 es
layout(location=0)in vec3 p;layout(location=1)in vec2 t;uniform mat4 m;uniform vec3 lo,sz;out vec2 v;
void main(){v=t;gl_Position=m*vec4(lo+p*sz,1.);}`;
const AGX=`
vec3 agx(vec3 c){ // AgX tone curve (minimal fit), so highlights roll off like film
 c=mat3(.842479,.0423282,.0423757,.0784336,.8784686,.0784336,.0792237,.0791661,.879143)*c;
 c=clamp((log2(max(c,1e-10))+12.47393)/16.5,0.,1.);vec3 a=c*c,b=a*a;
 c=15.5*b*a-40.14*b*c+31.96*b-6.868*a*c+.4298*a+.1191*c-.00232;
 float l=dot(c,vec3(.2126,.7152,.0722));c=l+(pow(max(c,0.),vec3(1.12))-l)*1.22;
 return mat3(1.196879,-.0528969,-.0529716,-.0980209,1.151903,-.0980434,-.0990297,-.0989612,1.151074)*c;}`;
const FS=`#version 300 es
precision highp float;in vec2 v;out vec4 o;uniform sampler2D day,eve,scr,alb;uniform vec3 range,glow;uniform float mixv,own,ex;
vec3 hdr(sampler2D s,float r){return pow(texture(s,v).rgb,vec3(2.4))*r;}${AGX}
void main(){vec3 c=hdr(day,range.x)*(1.-mixv);if(mixv>0.)c+=hdr(eve,range.y)*mixv;c+=hdr(scr,range.z)*glow;
 if(own>.5)c*=pow(texture(alb,v).rgb,vec3(2.2)); // close-up objects keep colour and light apart, so colour can be sharper
 float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);o=vec4(agx(c*ex)+(n-.5)/255.,1.);}`;
const CVS=`#version 300 es
layout(location=0)in vec3 p;layout(location=1)in vec4 c;uniform mat4 m;out vec4 k;void main(){k=c;gl_Position=m*vec4(p,1.);}`;
const CFS=`#version 300 es
precision highp float;in vec4 k;out vec4 o;uniform float light,pic,ex;uniform sampler2D dial;${AGX}
void main(){vec4 q=k;if(pic>.5){q=texture(dial,k.rg);q.rgb=pow(q.rgb,vec3(2.2));}o=vec4(agx(q.rgb*light*ex),q.a);}`;
const PVS=`#version 300 es
out vec2 v;void main(){v=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;gl_Position=vec4(v*2.-1.,0.,1.);}`;
const PFS=`#version 300 es
precision highp float;in vec2 v;out vec4 o;uniform sampler2D pic,deep;uniform mat4 back;uniform float amt;
void main(){vec4 q=back*vec4(v*2.-1.,texture(deep,v).r*2.-1.,1.);
 vec2 d=q.w>.001?(v-(q.xy/q.w*.5+.5))*amt:vec2(0.);float l=length(d);if(l>.16)d*=.16/l;
 float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);vec3 c=vec3(0.);
 for(int i=0;i<16;i++)c+=texture(pic,v+d*((float(i)+j)/16.-.5)).rgb;o=vec4(c/16.,1.);}`;

const DFS=`#version 300 es
precision highp float;in vec2 v;out vec4 o;uniform sampler2D pic;uniform vec2 rad;
void main(){float a=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)*6.283;vec3 c=vec3(0.); // soft focus behind the mug
 for(int i=0;i<28;i++){float r=sqrt((float(i)+.5)/28.),t=a+float(i)*2.39996;c+=texture(pic,v+vec2(cos(t),sin(t))*r*rad).rgb;}o=vec4(c/28.,1.);}`;
const MVS=`#version 300 es
layout(location=0)in vec3 p;layout(location=1)in vec3 n;layout(location=2)in vec2 t;uniform mat4 m,w;out vec2 v;out vec3 l,wp,wn;
void main(){v=t;l=p;vec4 q=w*vec4(p,1.);wp=q.xyz;wn=mat3(w)*n;gl_Position=m*q;}`;
const SUN='const vec3 S=vec3(-.700,.560,.443);';
const MFS=`#version 300 es
precision highp float;in vec2 v;in vec3 l,wp,wn;out vec4 o;uniform sampler2D day,eve,scr,logo;uniform vec3 range,glow,eye;uniform float mixv,up,ex,fade;${SUN}${AGX}
vec3 hdr(sampler2D s,float r){vec3 c=texture(s,v).rgb;if(up>0.)c=mix(c,texture(s,v+vec2(.5,0.)).rgb,up);return pow(c,vec3(2.4))*r;}
void main(){vec3 L=hdr(day,range.x)*(1.-mixv)*(1.+up*.55);if(mixv>0.)L+=hdr(eve,range.y)*mixv*(1.+up);L+=hdr(scr,range.z)*glow;float a=1.;
 if(fade>=0.){vec2 q=vec2(v.x,(v.y-.4)/.6);float e=min(min(q.x,1.-q.x),min(q.y,1.-q.y));a=fade*smoothstep(0.,.07,e);} // bare desk under the mug
 else{vec3 alb=vec3(.83,.82,.785),N=normalize(wn),V=normalize(eye-wp);float r=length(l.xz);
  if(r>.0404&&r<.0416&&v.y>.085){float w=fwidth(l.y)+1e-5,b=smoothstep(.0600-w,.0600+w,l.y)*(1.-smoothstep(.0770-w,.0770+w,l.y));
   float g=atan(-l.z,l.x)+2.094;g-=6.28318*floor(g/6.28318+.5);vec2 k=vec2(g*.041/.044+.5,.5-(l.y-.0325)/.0338);
   if(abs(k.x-.5)<.5&&abs(k.y-.5)<.5){vec4 q=texture(logo,k);alb=mix(alb,pow(q.rgb/max(q.a,.004),vec3(2.2))*.9+.004,q.a);}
   alb=mix(alb,vec3(.0075,.028,.098),b);}
  float lum=dot(L,vec3(.3,.6,.1)),f=pow(1.-max(dot(N,V),0.),5.);vec3 H=normalize(S+V);
  L=L*alb+lum*(.9*pow(max(dot(N,H),0.),90.)+.10*pow(max(dot(N,H),0.),9.)+.35*f);}
 o=vec4(agx(L*ex),a);}`;
const LVS=`#version 300 es
layout(location=0)in vec3 p;layout(location=1)in vec3 q;uniform mat4 m;out vec3 l,wp;void main(){l=q;wp=p;gl_Position=m*vec4(p,1.);}`;
const NOISE=`float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fb(vec2 p){float a=0.,w=.5;for(int i=0;i<4;i++){a+=w*ns(p);p=p*2.03+7.1;w*=.5;}return a;}`;
const LFS=`#version 300 es
precision highp float;in vec3 l,wp;out vec4 o;uniform vec3 eye,sea;uniform float ex,time,lite;${SUN}${NOISE}${AGX}
void main(){float r=length(l.xz);if(r>.0388||l.y<.0112||l.y>.0932)discard; // the level liquid, cut to the inside of the mug
 vec2 g=wp.xz*90.;float e=min(.0375-r,(l.y-.0112)*1.6);vec3 c=vec3(.030,.0105,.0035);
 float foam=smoothstep(.40,.95,fb(g*.8+fb(g*.5+time*.06)*1.6))*.17+smoothstep(.0050,.0004,e)*.8;c=mix(c,vec3(.36,.185,.070),clamp(foam,0.,1.)*.75);
 vec3 N=normalize(vec3((ns(g*.55+time*.7)-.5)*.10,1.,(ns(g*.55-time*.6+9.)-.5)*.10)),V=normalize(eye-wp),R=reflect(-V,N);float f=.03+.6*pow(1.-max(dot(N,V),0.),4.);
 c=c*lite+f*lite*(.35+3.*pow(max(dot(R,S),0.),22.));o=vec4(agx(c*ex),1.);}`;
const TFS=`#version 300 es
precision highp float;in vec3 l;in vec3 wp;out vec4 o;uniform float ex,time,lite,amt;${NOISE}${AGX}
void main(){float x=l.x,y=l.y,s=l.z,t=time*.42; // steam: a rising, wandering column of noise
 float c=.5+(ns(vec2(y*1.7-t*1.1,s))-.5)*.62*y+(ns(vec2(y*4.2-t*2.,s+5.))-.5)*.16*y,w=mix(.11,.27,y);float d=exp(-pow((x-c)/w,2.));
 d*=smoothstep(.24,.66,fb(vec2(x*3.2+s,y*2.4-t*1.9)+fb(vec2(x*2.-s,y*1.8-t))*1.1));d*=smoothstep(0.,.10,y)*pow(1.-y,1.35)*smoothstep(0.,.08,x)*smoothstep(1.,.92,x);
 o=vec4(agx(vec3(.92,.94,.97)*lite*ex),d*amt);}`;

// ---- small matrix helpers
const mul=(a,b)=>{const r=new Array(16);for(let c=0;c<4;c++)for(let i=0;i<4;i++)r[c*4+i]=a[i]*b[c*4]+a[4+i]*b[c*4+1]+a[8+i]*b[c*4+2]+a[12+i]*b[c*4+3];return r};
function inverse(m){const a=[];for(let r=0;r<4;r++)a.push([m[r],m[4+r],m[8+r],m[12+r],...[0,1,2,3].map(i=>+(i===r))]);
  for(let c=0;c<4;c++){let p=c;for(let r=c+1;r<4;r++)if(Math.abs(a[r][c])>Math.abs(a[p][c]))p=r;[a[c],a[p]]=[a[p],a[c]];const d=a[c][c];a[c]=a[c].map(v=>v/d);for(let r=0;r<4;r++)if(r!==c){const f=a[r][c];a[r]=a[r].map((v,i)=>v-f*a[c][i])}}
  const o=[];for(let c=0;c<4;c++)for(let r=0;r<4;r++)o.push(a[r][4+c]);return o}

// ---- the shelf clock: real hands, always on India time
const clock={};
const [c8,s8,c4,s4]=[82,4].flatMap(a=>[Math.cos(a*Math.PI/180),Math.sin(a*Math.PI/180)]);
const dial=(x,y,z)=>{const v=y*c8-z*s8,w=y*s8+z*c8,X=x*c4-v*s4,Y=x*s4+v*c4;return[X-.545,w+1.66,-(Y+.365)]};   // clock face to room
const indiaTime=()=>new Date(Date.now()+19800000);                                                              // UTC + 5:30
const markImg=async()=>{const s=await(await fetch('img/logo-mark.svg')).text(),im=new Image();im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(s.replace('<svg ','<svg width="636" height="488" '));await im.decode();return im};
async function logoTex(){                             // the company mark, printed on the mug
  const c=Object.assign(document.createElement('canvas'),{width:512,height:392});try{c.getContext('2d').drawImage(await markImg(),6,6,500,380)}catch{}
  const t=gl.createTexture();gl.activeTexture(gl.TEXTURE7);gl.bindTexture(gl.TEXTURE_2D,t);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,c);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);for(const k of[gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);if(aniso)gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,8);return t}
async function paintDial(){                           // numerals, minute marks, logo and today's date
  const n=1024,R=.0525,c=Object.assign(document.createElement('canvas'),{width:n,height:n}),g=c.getContext('2d'),u=n/2/R,T=Math.PI*2;
  clock.day=indiaTime().getUTCDate();g.translate(n/2,n/2);g.fillStyle='#0b1e33';g.textAlign='center';g.textBaseline='middle';
  for(let i=0;i<60;i++){g.save();g.rotate(i/60*T);const h=i%5===0;g.globalAlpha=h?1:.6;const w=(h?.0011:.0004)*u;g.fillRect(-w/2,-.0492*u,w,(h?.0042:.0022)*u);g.restore()}
  g.font=`600 ${.0085*u}px Anek,sans-serif`;for(let i=1;i<=12;i++)if(i!==3)g.fillText(i,Math.sin(i/12*T)*.0388*u,-Math.cos(i/12*T)*.0388*u+.0007*u);
  try{g.drawImage(await markImg(),-.0125*u,-.0262*u,.025*u,.0192*u)}catch{}
  g.font=`500 ${.0036*u}px Anek,sans-serif`;g.fillText('Kadakkal',0,.0195*u);
  g.strokeStyle='#0b1e33';g.lineWidth=.00035*u;g.strokeRect(.0335*u,-.0045*u,.0105*u,.009*u);g.font=`600 ${.0068*u}px Anek,sans-serif`;g.fillText(clock.day,.03875*u,.0008*u);
  clock.tex??=gl.createTexture();gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,clock.tex);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,c);gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);if(aniso)gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,8)}
function clockShape(){
  const t=indiaTime(),s=t.getUTCSeconds(),m=t.getUTCMinutes()+s/60,h=t.getUTCHours()%12+m/60,out=[],T=Math.PI*2,R=.0525;
  const e=[[-1,-1,0,1],[1,-1,1,1],[1,1,1,0],[-1,1,0,0]].map(([x,y,a,b])=>[...dial(x*R,y*R,.02695),a,b,0,1]);out.push(...e[0],...e[1],...e[2],...e[0],...e[2],...e[3]);
  const bar=(a,r0,r1,w0,w1,z,c,dx=0,dy=0)=>{const S=Math.sin(a*T),C=Math.cos(a*T),q=(r,w)=>[...dial(r*S+w*C+dx,r*C-w*S+dy,z),...c],[A,B,D,E]=[q(r0,-w0),q(r0,w0),q(r1,w1),q(r1,-w1)];out.push(...A,...B,...D,...A,...D,...E)};
  const disc=(r,z,c)=>{for(let i=0;i<28;i++){const a=i/28*T,b=(i+1)/28*T;out.push(...dial(0,0,z),...c,...dial(r*Math.sin(a),r*Math.cos(a),z),...c,...dial(r*Math.sin(b),r*Math.cos(b),z),...c)}};
  const ink=[.004,.012,.03,1],red=[.55,.03,.025,1],shade=[.01,.01,.012,.17];
  const hands=(z,c,dx,dy)=>{bar(h/12,-.008,.0265,.0017,.0013,z,c,dx,dy);bar(m/60,-.008,.0410,.0013,.0009,z+.0003,c,dx,dy)};
  hands(.0272,shade,.0012,-.0016);hands(.0280,ink);
  if(!calm){bar(s/60,-.012,.0455,.0005,.0004,.0286,red);disc(.0022,.0288,red)}else disc(.0024,.0288,ink);
  return new Float32Array(out)}
function drawClock(){
  const v=clockShape(),u=clock.u;gl.useProgram(clock.p);gl.uniformMatrix4fv(u.m,false,mvp);gl.uniform1f(u.light,mix(meta.clock[0],meta.clock[1],evening));gl.uniform1i(u.dial,4);gl.uniform1f(u.ex,1.38*cam.ex);
  gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,clock.tex);gl.bindVertexArray(clock.vao);gl.bindBuffer(gl.ARRAY_BUFFER,clock.buf);gl.bufferData(gl.ARRAY_BUFFER,v,gl.DYNAMIC_DRAW);
  gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
  gl.uniform1f(u.pic,1);gl.drawArrays(gl.TRIANGLES,0,6);gl.uniform1f(u.pic,0);gl.drawArrays(gl.TRIANGLES,6,v.length/7-6);gl.depthMask(true);gl.disable(gl.BLEND)}
const two=n=>String(n).padStart(2,'0');
function clockTick(){                                 // one redraw a second, only while the office is on view
  const t=indiaTime(),h=t.getUTCHours(),hm=`${h%12||12}:${two(t.getUTCMinutes())}`,ap=h<12?'am':'pm',txt=`${hm} ${ap} in Kadakkal`,el=$('clock');
  if(el.firstElementChild.textContent!==txt){el.firstElementChild.textContent=txt;el.setAttribute('aria-label',`Clock, ${txt}. Zoom in`)}
  if(look==='clock')$('c-t').textContent=`${hm}:${two(t.getUTCSeconds())} ${ap}`;
  if(t.getUTCDate()!==clock.day)paintDial();
  if(mode==='room'&&!document.hidden)redraw();
  setTimeout(clockTick,1010-Date.now()%1000)}

// ---- camera: orbit around a point. sh moves the picture up on screen, to leave room for the card; ex opens the exposure
const seat=()=>{const a=vw/vh,k=clamp((a-.5)/1.3,0,1);return{az:mix(.13,.17,k),el:mix(.15,.135,k),d:Math.max(mix(1.0,2.12,k)/(2*TAN*a),1.86),y:mix(1.06,1.13,k),z:-.05,x:mix(-.09,.02,k),sh:0,ex:1}};
const face=()=>{const a=vw/vh;return{az:0,el:0,d:Math.min(SCR.y/TAN,SCR.x/(TAN*a)),x:0,y:SCR.cy,z:SCR.z,sh:0,ex:1}};
const fitView=(w,h)=>Math.max(w/(2*TAN*vw/vh),h/(2*TAN));
const TRAY=['m-sand','p-sand','metal','dust','chips','gsb'];   // front row, then back row, as they lie in the tray
const inTray=(x,y)=>{const a=13*Math.PI/180;return[-.655+x*Math.cos(a)-y*Math.sin(a),.762,.17-(x*Math.sin(a)+y*Math.cos(a))]};
const cell=i=>inTray((i%3-1)*.13,i<3?-.063:.063);
function view(id){
  if(id==='tray')return{x:-.655,y:.765,z:.17,az:.227,el:.92,d:fitView(vw<vh?.455:.5,.42),sh:.13,ex:1};
  if(id==='clock'){const[x,y,z]=dial(0,0,.027);return{x,y,z,az:.2,el:.12,d:fitView(.17,.215),sh:.12,ex:mix(1,2.1,eveningTo)}}
  if(id==='coffee')return{x:.505,y:.80,z:.10,az:.05,el:.60,d:fitView(.30,.36),sh:0,ex:1};
  const i=TRAY.indexOf(id),[x,y,z]=cell(i);return{x,y,z,az:.227+(i%3-1)*.12,el:.86,d:fitView(.15,.165),sh:.13,ex:1}}
let cam,want;
function bound(c){                                    // never look past the corner of the room
  const h=Math.atan(TAN*vw/vh),s=seat();c.el=clamp(c.el,.0,.5);c.d=clamp(c.d,s.d*.62,Math.max(s.d*1.45,s.d));
  for(let i=0;i<80;i++){const px=c.x+c.d*Math.sin(c.az),pz=c.z+c.d*Math.cos(c.az)+.44,l=px-pz*Math.tan(Math.min(1.5,c.az+h)),r=px+pz*Math.tan(Math.min(1.5,h-c.az));
    if(l<-1.96&&r>2.6){c.d*=.98}else if(l<-1.96)c.az-=.012;else if(r>2.6)c.az+=.012;else break}
  c.az=clamp(c.az,-.62,.62);return c}
function limit(){                                     // while zoomed in: a small orbit, and zooming out returns to the desk
  if(!look)return bound(want);const b=view(look),k=look==='clock';
  if(want.d>b.d*1.5)return leave();
  want.az=clamp(want.az,b.az-.55,b.az+.55);want.el=k?clamp(want.el,-.12,.6):clamp(want.el,.4,1.4);want.d=Math.max(want.d,b.d*.66)}
function matrix(c){
  const tn=TAN*kick.fov,ce=Math.cos(c.el),R=Math.cos(kick.roll),S=Math.sin(kick.roll),z=[Math.sin(c.az)*ce,Math.sin(c.el),Math.cos(c.az)*ce],x0=[Math.cos(c.az),0,-Math.sin(c.az)],y0=[z[1]*x0[2],z[2]*x0[0]-z[0]*x0[2],-z[1]*x0[0]];
  const x=x0.map((v,i)=>v*R+y0[i]*S),y=y0.map((v,i)=>v*R-x0[i]*S);
  const p=[c.x+z[0]*c.d,c.y+z[1]*c.d,c.z+z[2]*c.d],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],f=1/tn,a=vw/vh,n=.06,q=14,A=(q+n)/(n-q),B=2*q*n/(n-q);
  const X=-dot(x,p),Y=-dot(y,p),Z=-dot(z,p),s=c.sh||0;
  return[x[0]*f/a,y[0]*f-s*z[0],z[0]*A,-z[0],x[1]*f/a,y[1]*f-s*z[1],z[1]*A,-z[1],x[2]*f/a,y[2]*f-s*z[2],z[2]*A,-z[2],X*f/a,Y*f-s*Z,Z*A+B,-Z]}
const px=(x,y,z)=>{const m=mvp,w=m[3]*x+m[7]*y+m[11]*z+m[15];return[((m[0]*x+m[4]*y+m[8]*z+m[12])/w*.5+.5)*vw,(.5-(m[1]*x+m[5]*y+m[9]*z+m[13])/w*.5)*vh,w]};

function fitSite(){                                   // map the site's four corners onto the monitor's
  const {x,y,cy,z}=SCR,[a,b,c,d]=[px(-x,cy+y,z),px(x,cy+y,z),px(x,cy-y,z),px(-x,cy-y,z)];
  const seen=Math.min(a[2],b[2],c[2],d[2])>.07;site.style.visibility=seen?'':'hidden';if(!seen)return 1;
  const dx1=b[0]-c[0],dy1=b[1]-c[1],dx2=d[0]-c[0],dy2=d[1]-c[1],sx=a[0]-b[0]+c[0]-d[0],sy=a[1]-b[1]+c[1]-d[1],D=dx1*dy2-dx2*dy1;
  const g=(sx*dy2-dx2*sy)/D,h=(dx1*sy-sx*dy1)/D;
  const M=[(b[0]-a[0]+g*b[0])/W,(b[1]-a[1]+g*b[1])/W,0,g/W,(d[0]-a[0]+h*d[0])/H,(d[1]-a[1]+h*d[1])/H,0,h/H,0,0,1,0,a[0],a[1],0,1];
  site.style.transform='matrix3d('+M.map(v=>+v.toFixed(9)).join()+')';
  return Math.hypot(b[0]-a[0],b[1]-a[1])/W}
const pin=(el,q)=>{el.style.transform=`translate(${q[0].toFixed(1)}px,${q[1].toFixed(1)}px)`;el.style.visibility=q[2]>.05?'':'hidden'};

// ---- the coffee: tap the mug and it is lifted, tipped, sipped and set down. The liquid stays level while the mug tilts
const FULL=.0745,DRY=.0113,cup={L:FULL,k:0,th:0,near:0,dof:0,slosh:0,sv:0,steam:0,until:0,lag:[0,0,0],run:null};
const ease=(t,a,b)=>{const x=clamp((t-a)/(b-a),0,1);return x*x*x*(x*(6*x-15)+10)};
function axes(c){const ce=Math.cos(c.el),z=[Math.sin(c.az)*ce,Math.sin(c.el),Math.cos(c.az)*ce],x=[Math.cos(c.az),0,-Math.sin(c.az)];return{x,z,y:[z[1]*x[2],z[2]*x[0]-z[0]*x[2],-z[1]*x[0]],p:[c.x+z[0]*c.d,c.y+z[1]*c.d,c.z+z[2]*c.d]}}
function pose(){                                      // where the mug is now: between its place on the desk and the hands of the viewer
  const A=axes(cam),a=vw/vh,far=Math.max(.33,.125/(2*TAN*a*.80)),D=far*mix(1,.60,cup.near),H=mix(-.06,-.44,cup.near)*D*TAN,k=cup.k,rest=[.50,.787,.08];
  const c=rest.map((v,i)=>mix(v,A.p[i]-A.z[i]*D+A.y[i]*H,k)+(i===1?Math.sin(Math.PI*k)*.02:0));
  const T=cup.th,Y=k*.52+cam.az*k,ct=Math.cos(T),st=Math.sin(T),cy=Math.cos(Y),sy=Math.sin(Y),[rx,,rz]=A.x;
  const rot=v=>{const x=v[0]*cy+v[2]*sy,y=v[1],z=-v[0]*sy+v[2]*cy,dt=x*rx+z*rz;return[x*ct+(-rz*y)*st+rx*dt*(1-ct),y*ct+(rz*x-rx*z)*st,z*ct+(rx*y)*st+rz*dt*(1-ct)]};
  const X=rot([1,0,0]),Yv=rot([0,1,0]),Z=rot([0,0,1]),o=c.map((v,i)=>v-Yv[i]*.047);
  return{A,o,X,Y:Yv,Z,w:[...X,0,...Yv,0,...Z,0,...o,1]}}
function stepCup(now,dt){                             // returns true while something is still moving
  const r=cup.run,was=cup.th;
  if(r){let t=now-(r.t0??=now);
    if(r.fill){if(!r.full){cup.L=mix(DRY,FULL,ease(t,500,1500));r.full=t>1500}t-=1000}
    if(!r.end&&t<4750){const m=r.max;cup.k=ease(t,560,1750);cup.near=ease(t,1650,2600)-ease(t,3950,4700);cup.th=.07*cup.k+(m-.07)*(.80*ease(t,1950,2750)+.10*ease(t,2950,3200)+.10*ease(t,3420,3680)-ease(t,3950,4650))}
    else{r.end??={t:now,k:cup.k,th:cup.th,near:cup.near};const e=now-r.end.t;cup.k=r.end.k*(1-ease(e,0,1050));cup.th=r.end.th*(1-ease(e,0,600));cup.near=r.end.near*(1-ease(e,0,500));
      if(e>880&&look==='coffee'&&!moving)leave();if(e>1050){cup.run=null;cup.k=cup.th=cup.near=0;cup.until=now+7000;cupText()}}
    if(cup.k>.5)cup.L=Math.max(DRY,Math.min(cup.L,.0925-.0377*Math.tan(cup.th)));
    if(look==='coffee'&&!moving){const v=view('coffee');want={...v,el:v.el-.10*cup.near,d:v.d*(1-.08*cup.k)}}
    cup.dof=ease(cup.k,.25,.95)}
  const kick=clamp((cup.th-was)/Math.max(dt,.004),-3,3);cup.sv+=(-kick*2.2-150*cup.slosh-5*cup.sv)*dt;cup.slosh=clamp(cup.slosh+cup.sv*dt,-.22,.22);
  const on=!calm&&cup.L>.016&&(r||now<cup.until)?1:0;cup.steam+=(on-cup.steam)*(1-Math.exp(-dt*1.6));if(!on&&cup.steam<.01)cup.steam=0;
  return!!r||on||cup.steam>0||Math.abs(cup.slosh)+Math.abs(cup.sv)*.05>.002}
const cupText=()=>{$('coffee').firstElementChild.textContent=cup.L>FULL-.002?'Drink the coffee':cup.L>.016?'Have another sip':'Pour a fresh cup'};
function drink(){
  if(moving||mode!=='room'||look||cup.run)return;const fill=cup.L<.016,from=fill?FULL:cup.L,to=from>.06?.050:from>.04?.028:DRY;
  if(calm){cup.L=fill?FULL:to;cupText();redraw();return}
  look='coffee';root.dataset.look='coffee';root.classList.add('look');root.classList.remove('small');const v=view('coffee');want={...v};
  cup.run={fill,max:to===DRY?1.16:Math.atan((.0925-to)/.0377)};fly(v,900,null,{roll:-.06,fov:.22,soft:true})}
const setDown=()=>{const r=cup.run;if(r&&!r.end&&!moving){if(cup.k<.02){cup.run=null;leave()}else r.end={t:performance.now(),k:cup.k,th:cup.th,near:cup.near}}};
function drawCup(){
  const q=cup.pose=pose(),{A,o,X,Y,Z}=q,lift=ease(cup.k,.05,.8),lite=mix(mix(...cup.light[0].map((v,i)=>v*(i?1.55:.62)),lift)*(1-evening)+mix(...cup.light[1].map((v,i)=>v*(i?2:1)),lift)*evening,0,0)+mix(...cup.light[2],lift)*glow[1]*mix(.55,1.5,evening),ex=1.38*cam.ex,u=cup.U,I=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],k=mix(.55,1.5,evening);
  gl.useProgram(cup.P);gl.uniformMatrix4fv(u.m,false,mvp);gl.uniform1f(u.mixv,evening);gl.uniform1f(u.ex,ex);gl.uniform3f(u.glow,glow[0]*k,glow[1]*k,glow[2]*k);gl.uniform3fv(u.range,cup.range);gl.uniform3fv(u.eye,A.p);
  [cup.day,cup.eve||cup.day,cup.scr,cup.logo].forEach((t,i)=>{gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,t)});
  cup.paintDesk=fade=>{gl.useProgram(cup.P);gl.uniform1f(u.up,0);gl.uniform1f(u.fade,fade);gl.uniformMatrix4fv(u.w,false,I);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);gl.bindVertexArray(cup.pv);gl.drawElements(gl.TRIANGLES,cup.pn,gl.UNSIGNED_SHORT,0);gl.depthMask(true);gl.disable(gl.BLEND)};
  return{q,lift,lite,ex}}
function mugDraw({q,lift,lite,ex}){
  const{A,o,X,Y,Z,w}=q,u=cup.U;gl.useProgram(cup.P);gl.uniform1f(u.fade,-1);gl.uniform1f(u.up,lift);gl.uniformMatrix4fv(u.w,false,w);gl.bindVertexArray(cup.mv);gl.drawElements(gl.TRIANGLES,cup.mn,gl.UNSIGNED_SHORT,0);
  // coffee: a level sheet through the point on the mug's axis at height L
  const sl=Math.tan(cup.slosh),top=Math.min(cup.L,.0920-.0377*(Math.tan(cup.th)+Math.max(0,-sl))),s=[0,1,2].map(i=>o[i]+Y[i]*top),T=.11,v=[],loc=p=>{const d=p.map((v,i)=>v-o[i]);return[X,Y,Z].map(a=>a[0]*d[0]+a[1]*d[1]+a[2]*d[2])},f=[A.x[2],0,-A.x[0]];
  for(const[a,b]of[[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]){const p=[s[0]+(A.x[0]*a+f[0]*b)*T,s[1]+sl*b*T,s[2]+(A.x[2]*a+f[2]*b)*T];v.push(...p,...loc(p))}
  const now=performance.now()/1000%1000,e=cup.E,g=cup.G;gl.bindVertexArray(cup.lv);gl.bindBuffer(gl.ARRAY_BUFFER,cup.lb);
  if(cup.L>DRY+.0004){gl.useProgram(cup.LP);gl.uniformMatrix4fv(e.m,false,mvp);gl.uniform3fv(e.eye,A.p);gl.uniform1f(e.ex,ex);gl.uniform1f(e.time,now);gl.uniform1f(e.lite,lite);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(v),gl.DYNAMIC_DRAW);gl.drawArrays(gl.TRIANGLES,0,6)}
  if(cup.steam>.01){
    const b=[0,1,2].map(i=>o[i]+Y[i]*Math.max(cup.L,.058)),n=[];cup.lag=cup.lag[1]?cup.lag.map((v,i)=>mix(v,b[i],.10)):b;const d=b.map((v,i)=>clamp((cup.lag[i]-v)*.9,-.06,.06)),hgt=mix(.16,.19,cup.k);
    for(const[z,wd,seed]of[[-.016,.058,3.7],[.002,.070,11.3],[.016,.050,23.9]])for(const[a,c]of[[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]])n.push(b[0]+A.x[0]*(a-.5)*2*wd+f[0]*z+d[0]*c,b[1]+c*hgt,b[2]+A.x[2]*(a-.5)*2*wd+f[2]*z+d[2]*c,a,c,seed);
    gl.useProgram(cup.SP);gl.uniformMatrix4fv(g.m,false,mvp);gl.uniform1f(g.ex,ex);gl.uniform1f(g.time,now);gl.uniform1f(g.lite,mix(.95,.27,evening));gl.uniform1f(g.amt,cup.steam*mix(.92,.70,evening));gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(n),gl.DYNAMIC_DRAW);
    gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);gl.drawArrays(gl.TRIANGLES,0,18);gl.depthMask(true);gl.disable(gl.BLEND)}}

// ---- drawing
let U,P,PU,PP,DU,DP,blurBuf=null;const aniso=gl.getExtension('EXT_texture_filter_anisotropic');
function scene(mug=true){
  gl.useProgram(P);gl.uniformMatrix4fv(U.m,false,mvp);gl.uniform1f(U.mixv,evening);gl.uniform1f(U.ex,1.38*cam.ex);
  const k=mix(.55,1.5,evening);gl.uniform3f(U.glow,glow[0]*k,glow[1]*k,glow[2]*k);
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  for(const o of meshes){gl.uniform3fv(U.lo,o.lo);gl.uniform3fv(U.sz,o.sz);gl.uniform3fv(U.range,o.range);gl.uniform1f(U.own,o.alb?1:0);
    [o.day,o.eve||o.day,o.scr,o.alb||o.scr].forEach((t,i)=>{gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,t)});
    gl.bindVertexArray(o.vao);gl.drawElements(gl.TRIANGLES,o.n,gl.UNSIGNED_INT,0)}
  drawClock();const c=drawCup();if(cup.k>0)cup.paintDesk(ease(cup.k,0,.12));if(mug)mugDraw(c);return c}
function buffer(){                                    // off-screen colour and depth, only used while swooshing
  const w=Math.round(cv.width*(small?.6:.75)),h=Math.round(cv.height*(small?.6:.75));if(blurBuf?.w===w&&blurBuf.h===h)return blurBuf;
  if(blurBuf){gl.deleteTexture(blurBuf.c);gl.deleteTexture(blurBuf.z);gl.deleteFramebuffer(blurBuf.f)}
  const mk=(a,b,c)=>{const t=gl.createTexture();gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,a,w,h,0,b,c,null);for(const[k,v]of[[gl.TEXTURE_MIN_FILTER,a===gl.RGBA8?gl.LINEAR:gl.NEAREST],[gl.TEXTURE_MAG_FILTER,a===gl.RGBA8?gl.LINEAR:gl.NEAREST],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,v);return t};
  const f=gl.createFramebuffer(),c=mk(gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE),z=mk(gl.DEPTH_COMPONENT24,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT);
  gl.bindFramebuffer(gl.FRAMEBUFFER,f);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,c,0);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,z,0);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  return blurBuf={f,c,z,w,h}}
function draw(){
  mvp=matrix(cam);
  if(mode==='room'){
    const s=fitSite();if(!look&&!moving)root.classList.toggle('small',s<minScale);
    if(!moving){for(const b of document.querySelectorAll('.spot')){const q=px(...b.dataset.at.split(',').map(Number));if(b.dataset.look&&q[0]>-70&&q[0]<vw+70)q[0]=clamp(q[0],22,vw-56);pin(b,q)}
      if(look==='tray')TRAY.forEach((id,i)=>pin($('tag-'+id),px(...cell(i))))}
  }
  if(moving?.swoosh&&before&&!calm){
    const b=buffer();gl.bindFramebuffer(gl.FRAMEBUFFER,b.f);gl.viewport(0,0,b.w,b.h);scene();
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,cv.width,cv.height);gl.disable(gl.DEPTH_TEST);gl.useProgram(PP);gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,b.c);gl.uniform1i(PU.pic,5);gl.activeTexture(gl.TEXTURE6);gl.bindTexture(gl.TEXTURE_2D,b.z);gl.uniform1i(PU.deep,6);
    gl.uniformMatrix4fv(PU.back,false,mul(before,inverse(mvp)));gl.uniform1f(PU.amt,clamp(16.7/frameMs,.35,1.2)*1.5);gl.drawArrays(gl.TRIANGLES,0,3);gl.enable(gl.DEPTH_TEST)
  }else if(cup.dof>.01&&mode==='room'){
    const b=buffer(),h=.013*cup.dof;gl.bindFramebuffer(gl.FRAMEBUFFER,b.f);gl.viewport(0,0,b.w,b.h);const c=scene(false);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,cv.width,cv.height);gl.disable(gl.DEPTH_TEST);gl.useProgram(DP);gl.bindVertexArray(null);gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,b.c);gl.uniform1i(DU.pic,5);gl.uniform2f(DU.rad,h*Math.max(1,vh/vw),h*Math.max(1,vw/vh));gl.drawArrays(gl.TRIANGLES,0,3);
    gl.enable(gl.DEPTH_TEST);gl.clear(gl.DEPTH_BUFFER_BIT);for(const[i,t]of[cup.day,cup.eve||cup.day,cup.scr,cup.logo].entries()){gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,t)}mugDraw(c)
  }else scene();
  if(!moving?.swoosh&&(look==='coffee'||cup.run)){if(mouse)site.style.filter=cup.dof>.05?`blur(${(cup.dof*5).toFixed(1)}px)`:'';else site.style.opacity=cup.dof>.01?1-cup.dof:''}
  before=mvp}

let last=0,queued=false;
function tick(now){
  queued=false;frameMs=clamp(now-last,4,60);const dt=clamp((now-last)/1000||.016,.001,.05);last=now;let again=false;
  if(moving){const m=moving,t=clamp((now-(m.t0??=now))/m.ms,0,1),e=(m.swoosh?swish:glide)(t);
    for(const k in m.to)cam[k]=k==='d'?m.from.d*Math.pow(m.to.d/m.from.d,e):mix(m.from[k],m.to[k],e);
    if(m.swoosh){const b=Math.sin(Math.PI*e);kick.roll=m.swoosh.roll*b;kick.fov=1+m.swoosh.fov*b;
      if(mouse&&m.swoosh.soft){const v=t<.5?32*t**3:32*(1-t)**3;site.style.filter=v>.35?`blur(${(v*1.3).toFixed(1)}px)`:''}}
    if(t>=1){moving=null;kick.roll=0;kick.fov=1;site.style.filter='';root.classList.remove('moving');m.done?.()}again=true;dirty=true}
  else if(mode==='room'&&want){let far=0;const r=1-Math.exp(-dt*11);for(const k in want){const q=want[k]-cam[k];far=Math.max(far,Math.abs(q));cam[k]+=q*r}if(far>.0004){again=true;dirty=true}}
  if(cup.P&&mode==='room'&&stepCup(now,dt)&&!document.hidden){again=true;dirty=true}
  if(evening!==eveningTo){const s=calm?1:dt*1.7;evening=Math.abs(eveningTo-evening)<=s?eveningTo:evening+Math.sign(eveningTo-evening)*s;again=true;dirty=true}
  if(dirty){dirty=false;if(mode==='room'||moving)draw()}
  if(again)wake()}
const wake=()=>{if(!queued){queued=true;requestAnimationFrame(tick)}};
const redraw=()=>{dirty=true;wake()};
function fly(to,ms,done,swoosh=null){
  if(calm){Object.assign(cam,to);done?.();redraw();if(mode==='room')cv.animate?.([{opacity:0},{opacity:1}],{duration:200});return}
  root.classList.add('moving');before=null;moving={from:{...cam},to,ms,done,swoosh};wake()}

function size(){
  if(moving&&want)setTimeout(size,1100);                // turned the phone mid-move: frame it again afterwards
  vw=innerWidth;vh=innerHeight;const r=Math.min(devicePixelRatio||1,2);cv.width=vw*r;cv.height=vh*r;gl.viewport(0,0,cv.width,cv.height);
  if(want&&mode==='room'&&!moving){Object.assign(want,look?view(look):bound(seat()));Object.assign(cam,want)}redraw()}

// ---- glow: the monitor lights the desk with the colour of whatever section is on it
const lit=[...sc.querySelectorAll('[data-glow]')].map(el=>({el,c:el.dataset.glow.split(',').map(v=>Math.pow(v/255,2.2))}));
function readGlow(){const a=sc.scrollTop,b=a+sc.clientHeight,s=[0,0,0];let w=0;
  for(const{el,c}of lit){const h=Math.min(b,el.offsetTop+el.offsetHeight)-Math.max(a,el.offsetTop);if(h>0){w+=h;c.forEach((v,i)=>s[i]+=v*h)}}
  if(w)glow=s.map(v=>v/w);if(mode==='room')redraw()}
sc.addEventListener('scroll',readGlow,{passive:true});

// ---- zooming into the samples and the clock
const LIST=window.PRODUCTS;
function card(id){
  const p=LIST.find(p=>p.id===id);root.dataset.look=p?'product':id;
  $('c-m').textContent=p?p.ml:'';$('ask').hidden=$('prev').hidden=$('next').hidden=!p;$('c-back').textContent=p?'All samples':'Back to the desk';
  if(p){$('c-t').textContent=p.en;$('c-p').textContent=p.use}
  else if(id==='tray'){$('c-t').textContent='Our six products';$('c-p').textContent='Choose a sample to look closer. Modelled to show grain size, not photos of stock.'}
  else{$('c-t').textContent='';$('c-p').textContent=indiaTime().toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})+'. Local time at the plant in Kadakkal.'}}
function zoom(id){
  if(moving||mode!=='room'||look===id)return;const first=!look,to=view(id),side=Math.sign(px(to.x,to.y,to.z)[0]-vw/2)||1,near=look&&look!=='clock'&&id!=='clock';
  look=id;root.classList.add('look');root.classList.remove('small');card(id);sharpen();want={...to};
  fly(to,near?620:950,()=>{if(id==='clock'||id==='tray')$('c-back').focus({preventScroll:true});else $('ask').focus({preventScroll:true})},{roll:-side*(near?.035:.085),fov:near?.12:.3,soft:first});
  if(first)location.hash='look'}
function leave(then){
  if(!look||moving)return;look=null;delete root.dataset.look;want=bound(seat());
  fly({...want},900,()=>{root.classList.remove('look');redraw();then?.()},{roll:.07,fov:.26,soft:true});
  if(location.hash==='#look')try{location.replace('#office')}catch{}}
$('c-back').onclick=()=>look==='coffee'?setDown():look==='tray'||look==='clock'?leave():zoom('tray');
$('ask').onclick=()=>{const id=look;window.askFor(id);window.goTo('enquiry',true);const tiny=vw<900;leave(()=>{if(tiny)open('enquiry')})};
const step=n=>{const i=LIST.findIndex(p=>p.id===look);if(i>=0)zoom(LIST[(i+n+LIST.length)%LIST.length].id)};
$('prev').onclick=()=>step(-1);$('next').onclick=()=>step(1);
$('b-tray').onclick=()=>zoom('tray');
for(const id of TRAY){const b=document.createElement('button');b.type='button';b.className='tag';b.id='tag-'+id;b.textContent=LIST.find(p=>p.id===id).en;b.onclick=()=>zoom(id);$('tags').append(b)}

// ---- moving between the monitor and full screen, keeping the reader's place
const place=()=>{let k=lit[0].el;for(const{el}of lit)if(el.offsetTop<=sc.scrollTop+90)k=el;return[k,(sc.scrollTop-k.offsetTop)/k.offsetHeight]};
const restore=([k,f])=>{sc.scrollTop=k===lit[0].el&&f<=0?0:k.offsetTop+f*k.offsetHeight};
function setMode(m){const p=place();mode=m;root.classList.toggle('room',m==='room');root.classList.toggle('full',m==='full');
  site.style.width=m==='room'?W+'px':'';site.style.height=m==='room'?H+'px':'';if(m==='full'){site.style.transform='';site.style.visibility=''}restore(p)}
function open(id){if(mode!=='room'||moving)return;if(id)window.goTo(id,true);look=null;root.classList.remove('look');delete root.dataset.look;
  fly(face(),950,()=>{setMode('full');if(id)window.goTo(id,true);site.animate?.([{opacity:0},{opacity:1}],{duration:calm?0:260});$('back').focus({preventScroll:true});if(location.hash!=='#full')location.hash='full'},{roll:0,fov:.12})}
function back(){if(mode!=='full'||moving)return;setMode('room');Object.assign(cam,face());draw();readGlow();want=bound(seat());fly({...want},950,()=>$('open').focus({preventScroll:true}),{roll:0,fov:.12});if(location.hash==='#full')try{location.replace('#office')}catch{}}
$('open').onclick=()=>open();$('tap').onclick=()=>open();$('back').onclick=back;
addEventListener('hashchange',()=>{const h=location.hash;if(h==='#full')open();else if(mode==='full')back();else if(look&&look!=='coffee'&&h!=='#look')leave()});
addEventListener('keydown',e=>{if(e.target.closest?.('input,select'))return;if(e.key==='Escape')look?$('c-back').click():back();else if(look&&e.key==='ArrowLeft')step(-1);else if(look&&e.key==='ArrowRight')step(1)});

// ---- light switch
const small=Math.min(screen.width,screen.height)*(devicePixelRatio||1)<1000||(navigator.deviceMemory||8)<4||gl.getParameter(gl.MAX_TEXTURE_SIZE)<4096;
const url=(n,m)=>`room/${n}-${m}-${m==='c'?sharp?'l':'s':small?'s':'l'}.webp`;
async function setEvening(on){
  if(on&&!meshes[0].eve){try{const t=await Promise.all([...meshes,cup].map(o=>tex(url('eve',o.id))));[...meshes,cup].forEach((o,i)=>o.eve=t[i])}catch{return}}
  eveningTo=on?1:0;redraw()}
const flip=()=>setEvening(!eveningTo);
for(const b of document.querySelectorAll('button.spot'))b.onclick=()=>b.id==='coffee'?drink():b.dataset.look?zoom(b.dataset.look):b.dataset.to==='lamp'?flip():root.classList.contains('small')?open(b.dataset.to):window.goTo(b.dataset.to);

// ---- drag, pinch, wheel and tap on the room
const pts=new Map();let gap=0,press=null;
$('coffee').onpointerenter=()=>{cup.until=performance.now()+5000;wake()};
cv.addEventListener('pointerdown',e=>{if(moving)return;if(cup.run){setDown();return}cv.setPointerCapture(e.pointerId);pts.set(e.pointerId,[e.clientX,e.clientY]);gap=0;press=pts.size===1?[e.clientX,e.clientY,e.timeStamp]:null});
cv.addEventListener('pointermove',e=>{const p=pts.get(e.pointerId);if(!p||mode!=='room'||moving)return;
  if(pts.size===1){want.az-=(e.clientX-p[0])/Math.max(vw,600)*1.5;want.el+=(e.clientY-p[1])/vh*1.1}
  pts.set(e.pointerId,[e.clientX,e.clientY]);
  if(pts.size===2){const[a,b]=[...pts.values()],g=Math.hypot(a[0]-b[0],a[1]-b[1]);if(gap)want.d*=gap/g;gap=g}
  limit();wake()});
cv.addEventListener('pointerup',e=>{pts.delete(e.pointerId);gap=0;
  if(!press||moving||e.timeStamp-press[2]>400||Math.hypot(e.clientX-press[0],e.clientY-press[1])>7)return;
  const near=(q,r)=>q[2]>0&&Math.hypot(q[0]-e.clientX,q[1]-e.clientY)<r;
  if(look&&look!=='clock'){const s=Math.abs(px(...cell(0))[0]-px(...cell(1))[0]),hit=TRAY.map((id,i)=>[Math.hypot(px(...cell(i))[0]-e.clientX,px(...cell(i))[1]-e.clientY),id]).sort((a,b)=>a[0]-b[0])[0];if(hit[0]<s*.6)zoom(hit[1])}
  else if(!look){if(near(px(-.655,.77,.17),70))zoom('tray');else if(near(px(...dial(0,0,.027)),44))zoom('clock');else if(near(px(.51,.79,.08),52))drink()}});
cv.addEventListener('pointercancel',e=>{pts.delete(e.pointerId);gap=0;press=null});
for(const el of[cv,$('tags')])el.addEventListener('wheel',e=>{e.preventDefault();if(moving||mode!=='room'||cup.run)return;want.d*=Math.exp(clamp(e.deltaY,-90,90)*.0014);limit();wake()},{passive:false});
$('tap').addEventListener('wheel',e=>{e.preventDefault();sc.scrollTop+=e.deltaY*1.6},{passive:false});

// ---- loading
const rest=()=>new Promise(r=>{const t=()=>moving?setTimeout(t,60):r();t()});
async function tex(u,lod=5){
  const r=await fetch(u);if(!r.ok)throw Error(u);const im=await createImageBitmap(await r.blob(),{colorSpaceConversion:'none',premultiplyAlpha:'none'});await rest();
  const t=gl.createTexture();gl.activeTexture(gl.TEXTURE7);gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,im);im.close?.();gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAX_LOD,lod);for(const k of[gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
  if(aniso)gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,8);return t}
async function sharpen(){                             // fetch the close-up detail once: soon after start, or on the first zoom
  if(sharp)return;sharp=true;const o=meshes[2],set=async(k,u)=>{const t=await tex(u),old=o[k];o[k]=t;if(old)gl.deleteTexture(old);redraw()};
  try{await Promise.all([set('alb',`room/alb-c-${small?'m':'l'}.webp`),set('day','room/day-c-l.webp'),o.eve?set('eve','room/eve-c-l.webp'):0])}catch{sharp=false}}
async function load(){
  let done=0;const all=12,step=p=>p.then(v=>{$('load').style.setProperty('--p',++done/all);return v});
  const geo=step(fetch('room/room.json').then(r=>{if(!r.ok)throw Error('room');return r.json()}));
  const sh=(t,s)=>{const q=gl.createShader(t);gl.shaderSource(q,s);gl.compileShader(q);if(!gl.getShaderParameter(q,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(q));return q};
  const prog=(v,f)=>{const q=gl.createProgram();gl.attachShader(q,sh(gl.VERTEX_SHADER,v));gl.attachShader(q,sh(gl.FRAGMENT_SHADER,f));gl.linkProgram(q);return q};
  const at=(p,...n)=>Object.fromEntries(n.map(n=>[n,gl.getUniformLocation(p,n)]));
  clock.p=prog(CVS,CFS);clock.u=at(clock.p,'m','light','pic','dial','ex');PP=prog(PVS,PFS);PU=at(PP,'pic','deep','back','amt');DP=prog(PVS,DFS);DU=at(DP,'pic','rad');
  cup.LP=prog(LVS,LFS);cup.E=at(cup.LP,'m','eye','ex','time','lite');cup.SP=prog(LVS,TFS);cup.G=at(cup.SP,'m','ex','time','lite','amt');const MP=prog(MVS,MFS);gl.useProgram(MP);cup.U=at(MP,'m','w','range','glow','eye','mixv','up','ex','fade');['day','eve','scr','logo'].forEach((n,i)=>gl.uniform1i(gl.getUniformLocation(MP,n),i));
  clock.vao=gl.createVertexArray();gl.bindVertexArray(clock.vao);clock.buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,clock.buf);
  gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,28,0);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,4,gl.FLOAT,false,28,12);
  P=prog(VS,FS);gl.useProgram(P);U=at(P,'m','lo','sz','range','glow','mixv','own','ex','day','eve','scr','alb');['day','eve','scr','alb'].forEach((n,i)=>gl.uniform1i(U[n],i));
  const pics=Promise.all(['a','b','c'].map(m=>Promise.all([step(tex(url('day',m))),step(tex(url('scr',m))),m==='c'?step(tex('room/alb-c-s.webp')):null])));
  cup.id='d';const mugPics=Promise.all([step(tex(url('day','d'),3)),step(tex(url('scr','d'),3))]);meta=await geo;const T=await pics;[cup.day,cup.scr]=await mugPics;await step(document.fonts.ready);await document.fonts.load('600 20px Anek').catch(()=>{});await paintDial();
  const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  meshes=meta.meshes.map((g,i)=>{const vao=gl.createVertexArray();gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,bytes(g.v),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.UNSIGNED_SHORT,true,12,0);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,2,gl.UNSIGNED_SHORT,true,12,8);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());const ix=new Uint32Array(bytes(g.i).buffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,ix,gl.STATIC_DRAW);
    return{id:'abc'[i],vao,n:ix.length,lo:g.lo,sz:g.sz,range:g.range,day:T[i][0],scr:T[i][1],alb:T[i][2]}});
  const g=meta.mug,put=(v,i)=>{const a=gl.createVertexArray();gl.bindVertexArray(a);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,bytes(v),gl.STATIC_DRAW);[[3,0],[3,12],[2,24]].forEach(([n,o],k)=>{gl.enableVertexAttribArray(k);gl.vertexAttribPointer(k,n,gl.FLOAT,false,32,o)});gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());const x=bytes(i);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,x,gl.STATIC_DRAW);return[a,x.length/2]};
  [cup.mv,cup.mn]=put(g.v,g.i);[cup.pv,cup.pn]=put(g.pv,g.pi);cup.range=g.range;cup.light=g.light;
  cup.lv=gl.createVertexArray();gl.bindVertexArray(cup.lv);cup.lb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,cup.lb);for(const k of[0,1]){gl.enableVertexAttribArray(k);gl.vertexAttribPointer(k,3,gl.FLOAT,false,24,k*12)}
  cup.logo=await logoTex();cup.P=MP;
  gl.enable(gl.DEPTH_TEST);gl.clearColor(.8,.79,.76,1);
}
document.addEventListener('dragstart',e=>e.preventDefault());
cv.addEventListener('webglcontextlost',e=>{e.preventDefault();if(mode==='room')setMode('full');onlySite()});
const late=new Promise((_,no)=>setTimeout(()=>no(Error('slow')),25000));
Promise.race([load(),late]).then(()=>{
  want=null;setMode('room');size();want=bound(seat());cam={...want};addEventListener('resize',size);readGlow();
  const dark=root.dataset.theme?root.dataset.theme==='dark':matchMedia('(prefers-color-scheme:dark)').matches;if(dark)setEvening(true);
  const h=location.hash.slice(1);
  if(h&&!['office','look'].includes(h)&&($(h)?.closest('#site')||h==='full')){draw();root.classList.add('ready');Object.assign(cam,face());setMode('full');if(h!=='full')window.goTo(h,true);clockTick();cupText();return}
  if(!calm){Object.assign(cam,bound({...want,d:want.d*1.4,az:want.az+.2,el:want.el+.07}));draw();fly({...want},2300)}else draw();
  root.classList.add('ready');clockTick();cupText();cup.until=performance.now()+11000;setTimeout(sharpen,small?6000:3200);
}).catch(e=>{console.warn('Office not shown:',e.message);onlySite()});
}
}
