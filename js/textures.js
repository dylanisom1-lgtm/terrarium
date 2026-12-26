// Every surface is painted on the graphics card: wood, cork, soil, rock and each leaf.
// Each recipe writes colour in rgb and height in a; a second pass turns height into a normal map.
import * as THREE from 'three';

const LIB = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform vec4 uP; uniform vec3 uA, uB, uC;
float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 h2(vec2 p){ float n=h1(p); return vec2(n,h1(p+n*17.3+3.1)); }
float vn(vec2 p, vec2 per){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  vec2 a=mod(i,per), b=mod(i+1.,per);
  return mix(mix(h1(a),h1(vec2(b.x,a.y)),f.x),mix(h1(vec2(a.x,b.y)),h1(b),f.x),f.y); }
float fb(vec2 p, vec2 per){ float a=.5,r=0.; for(int i=0;i<6;i++){ r+=a*vn(p,per); p=p*2.+per*3.; per*=2.; a*=.5; } return r; }
// distance to nearest and second nearest cell point, plus that cell's id
vec4 cell(vec2 p, vec2 per){ vec2 i=floor(p),f=fract(p); float d1=9.,d2=9.; vec2 id=vec2(0.);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 c=mod(i+g,per); vec2 o=h2(c+7.); vec2 r=g+o-f; float d=dot(r,r);
    if(d<d1){d2=d1;d1=d;id=c;} else if(d<d2)d2=d; }
  return vec4(sqrt(d1),sqrt(d2),id); }
vec3 S(float r,float g,float b){ return pow(vec3(r,g,b)/255.,vec3(2.2)); }
`;

const LEAF = /* glsl */`
// leaf space: x -1..1 across the blade, y 0..1 from stalk to tip
float rib(vec2 l,float w){ return smoothstep(w*(1.2-l.y),0.,abs(l.x)); }
float laterals(vec2 l,float n,float slant,float w){ float s=(l.y-pow(abs(l.x),1.25)*slant)*n; s+=step(0.,l.x)*.35; float d=abs(fract(s)-.5); return smoothstep(.5-w*(1.15-abs(l.x)*.6),.5,d); }
float net(vec2 p,float w){ vec4 c=cell(p,vec2(512.)); return smoothstep(w,0.,c.y-c.x); }
`;

const R = {
  wood: `vec2 p=vUv; float n=6.; float pl=floor(p.y*n); float r=h1(vec2(pl,3.)); float yy=fract(p.y*n); float x=p.x*6.7+r*19.;
    float bend=(fb(vec2(x*.5,p.y*3.+r*9.),vec2(512.))-.5)*1.5+(vn(vec2(x*1.3,pl*7.),vec2(512.))-.5)*.25; float q=(yy-.5+(r-.5)*.8)*1.35+bend; float cath=q*q*5.+x*.12;
    float ring=fract(cath*4.); ring=pow(ring,2.2)*smoothstep(1.,.9,ring); float str=vn(vec2(x*1.2,p.y*150.+bend*40.),vec2(4096.));
    float fib=vn(vec2(x*8.,p.y*820.),vec2(8192.)), fib2=vn(vec2(x*3.,p.y*330.+bend*30.),vec2(4096.)); float pore=smoothstep(.70,.95,vn(vec2(x*10.,p.y*560.),vec2(8192.)))*(.35+.65*ring);
    float tone=fb(vec2(x*.7,p.y*4.+r*5.),vec2(512.)); vec3 a=S(176.,150.,122.), b=S(140.,112.,86.), c=S(82.,62.,46.);
    vec3 col=mix(a,b,clamp(ring*.6+str*.35+tone*.35-.15,0.,1.)); col=mix(col,c,pore*.55); col*=.84+.18*fib+.16*fib2; col*=.84+.30*r;
    float gap=smoothstep(.0,.010,yy)*smoothstep(1.,.990,yy); col*=mix(.25,1.,gap); float h=.5+.10*fib+.08*fib2-.30*pore-ring*.05; h*=mix(.3,1.,gap); gl_FragColor=vec4(col,h);`,
  cork: `vec2 per=vec2(44.); vec2 p=vUv*per; p+=1.1*vec2(fb(vUv*vec2(40.),vec2(40.)),fb(vUv*vec2(40.)+9.,vec2(40.)));
    vec4 c=cell(p,per+0.); vec4 d=cell(vUv*97.,vec2(97.)); float id=h1(c.zw+1.); float id2=h1(d.zw+5.);
    vec3 col=mix(S(202.,152.,104.),S(158.,104.,62.),id*id); col=mix(col,S(222.,178.,130.),step(.82,id2)*.6); col=mix(col,S(82.,48.,28.),step(.94,id)*.7);
    float e=smoothstep(.0,.34,c.y-c.x); col*=mix(.82,1.,e); col*=.86+.28*fb(vUv*90.,vec2(90.));
    float pit=smoothstep(.1,.02,d.x)*step(.72,id2); col*=1.-.7*pit;
    gl_FragColor=vec4(col, .35+.22*e*(.5+.5*id)-.5*pit+.12*fb(vUv*120.,vec2(120.)));`,
  // uP: x perlite, y bark, z fineness, w wet
  soil: `vec2 p=vUv; float k=uP.z; vec2 wb=vec2(fb(vUv*30.,vec2(30.)),fb(vUv*30.+11.,vec2(30.)))-.5; vec4 c=cell(p*26.*k+wb*1.5,vec2(26.*k)); vec4 d=cell(p*64.*k+wb*2.,vec2(64.*k)); vec4 g=cell(p*11.,vec2(11.));
    float n=fb(p*32.*k,vec2(32.*k)); float id=h1(c.zw+2.), id2=h1(d.zw+4.), id3=h1(g.zw+8.);
    vec3 col=mix(uA,uB,n*.75+id*.35); col*=.55+.75*id2;
    float cr=smoothstep(.0,.35,c.y-c.x); float cr2=smoothstep(0.,.3,d.y-d.x); col*=mix(.45,1.,cr*.45+cr2*.55);
    float hh=.2+.22*cr*(.3+.7*id)+.26*cr2*(.3+.7*id2)+.3*n;
    float bk=step(1.-uP.y,id)*smoothstep(.05,.2,c.y-c.x); vec3 bark=mix(S(112.,68.,38.),S(62.,36.,22.),id2)*(.7+.6*vn(p*vec2(400.,60.),vec2(400.,60.))); col=mix(col,bark,bk*.85);
    float pe=step(1.-uP.x,id2)*smoothstep(.04,.16,d.y-d.x); col=mix(col,S(226.,222.,210.)*(.75+.35*n),pe); hh+=pe*.15;
    gl_FragColor=vec4(col*(1.-.45*uP.w),hh);`,
  sand: `vec2 p=vUv; vec4 c=cell(p*150.,vec2(150.)); float id=h1(c.zw+2.); float n=fb(p*7.,vec2(7.));
    vec3 col=mix(uA,uB,id); col=mix(col,uB*.45,step(.94,id)); col*=.85+.3*n; float e=smoothstep(.55,.0,c.x); gl_FragColor=vec4(col*(.7+.35*e),.3+.4*e*id+.3*n);`,
  rock: `vec2 p=vUv; float n=fb(p*7.,vec2(7.)); float m=fb(p*vec2(5.,26.)+n*2.,vec2(5.,26.)); float g=vn(p*340.,vec2(340.));
    vec3 col=mix(uA,uB,smoothstep(.25,.7,m)); col=mix(col,uC,smoothstep(.55,.75,n)*.6); col*=.78+.4*g;
    float cr=1.-abs(fb(p*11.+3.,vec2(11.))*2.-1.); cr=smoothstep(.93,1.,cr); col*=1.-.55*cr; gl_FragColor=vec4(col,.35+.35*n+.18*m+.1*g-.3*cr);`,
  bark: `vec2 p=vUv; float n=fb(p*vec2(5.,14.),vec2(5.,14.)); float f=fb(vec2(p.x*46.+n*5.,p.y*7.),vec2(46.,7.)); float g=vn(p*vec2(300.,40.),vec2(300.,40.));
    float cr=smoothstep(.42,.60,f); vec3 col=mix(uA,uB,cr*.8+n*.25); col=mix(col,uC,smoothstep(.55,.8,n)*.45); col*=.75+.4*g; gl_FragColor=vec4(col,.2+.6*cr+.15*g);`,

  // leaves -----------------------------------------------------------------
  // veined: uA blade, uB blade edge, uC vein colour; uP: x vein width, y laterals, z net strength, w spread of vein colour
  veined: `${''}vec2 l=vec2(vUv.x*2.-1.,vUv.y); vec2 q=l*vec2(1.,1.35); float wob=fb(l*5.+uP.y,vec2(512.))-.5; vec2 w=l+vec2(wob*.05,wob*.05);
    float r=rib(w,.075*uP.x+.01), a=laterals(w,uP.y,.34,.13*uP.x+.02), nn=net(vec2(abs(q.x)*6.+step(0.,q.x)*40.,q.y*8.-abs(q.x)*2.),.09*uP.x+.02)*uP.z;
    float nn2=net(q*15.+3.,.10)*uP.z*.45; float v=max(max(r,a),max(nn,nn2));
    vec3 col=mix(uA,uB,smoothstep(.35,1.,abs(l.x))*.6+fb(l*9.,vec2(512.))*.35); col=mix(col,uC,clamp(v*1.05+uP.w*smoothstep(.55,0.,abs(l.x))*.35,0.,1.));
    float quilt=1.-max(max(r,a)*.9,nn*.7); gl_FragColor=vec4(col,.2+.55*sqrt(clamp(quilt,0.,1.))+.05*fb(q*30.,vec2(512.)));`,
  splash: `vec2 l=vec2(vUv.x*2.-1.,vUv.y); float r=rib(l,.05),a=laterals(l,7.,.4,.05); vec3 col=mix(uA,uB,fb(l*6.,vec2(512.)));
    float sp=0.; for(int i=0;i<3;i++){ float k=5.+float(i)*6.; vec4 c=cell(l*vec2(1.,1.4)*k+float(i)*7.,vec2(512.)); sp=max(sp,step(.42,h1(c.zw+float(i)))*smoothstep(.42,.30,c.x+.12*vn(l*40.,vec2(512.)))); }
    col=mix(col,uC*(.85+.2*h1(floor(l*20.))),sp*.92); col*=1.-.25*max(r,a); gl_FragColor=vec4(col,.6-.4*max(r,a));`,
  ripple: `vec2 l=vec2(vUv.x*2.-1.,vUv.y); float s=abs(l.x); float k=l.y*7.-s*2.2; float w=.5+.5*cos(6.283*k); float m=smoothstep(.0,.8,s);
    float r=rib(l,.09); float cross=.5+.5*cos(s*26.); float hh=mix(w,w*.75+.25*cross,.5); vec3 col=mix(uA*.55,uB,hh); col=mix(col,uC,r*.55); gl_FragColor=vec4(col,hh*.8);`,
  plain: `vec2 l=vec2(vUv.x*2.-1.,vUv.y); float r=rib(l,.09),a=laterals(l,8.,.35,.06); vec3 col=mix(uA,uB,fb(l*5.,vec2(512.))*.7+.3*l.y); col=mix(col,uC,r*.5+a*.18); gl_FragColor=vec4(col,.6-.35*r-.22*a);`,
  star: `vec2 l=vec2(vUv.x*2.-1.,vUv.y); float s=abs(l.x+.04*sin(l.y*30.)); vec3 col=mix(uA,uB,smoothstep(.28,.46,s)-smoothstep(.74,.86,s)); float st=vn(vec2(l.x*46.,l.y*3.),vec2(512.)); col*=.8+.35*st; col=mix(col,uC,smoothstep(.75,1.,l.y)*.35); gl_FragColor=vec4(col,.5+.25*st);`,
  zebra: `vec2 l=vec2(vUv.x*2.-1.,vUv.y); float b=l.y*15.+.25*sin(l.x*9.); vec4 c=cell(vec2(l.x*7.+floor(b)*3.3,b),vec2(512.)); float bumps=smoothstep(.36,.2,c.x)*step(.12,l.y); vec3 col=mix(uA,uB,l.y*.8+fb(l*6.,vec2(512.))*.3); col=mix(col,uC,bumps*.9); gl_FragColor=vec4(col,.3+.6*bumps);`,
  bloom: `vec2 l=vec2(vUv.x*2.-1.,vUv.y); float e=smoothstep(.72,1.,abs(l.x))+smoothstep(.82,1.,l.y); float n=fb(l*vec2(6.,9.),vec2(512.)); vec3 col=mix(uA,uB,n*.8); col=mix(col,uC,clamp(e,0.,1.)*.75); gl_FragColor=vec4(col,.5+.1*n);`,
  frond: `vec2 l=vec2(vUv.x*2.-1.,vUv.y); float st=vn(vec2(l.x*30.,l.y*4.),vec2(512.)); vec3 col=mix(uA,uB,st*.7+l.y*.3); col=mix(col,uC,smoothstep(.6,1.,l.y)*.8); gl_FragColor=vec4(col,.5+.3*st);`,
};

const NORMAL = `precision highp float; varying vec2 vUv; uniform sampler2D t; uniform float px, k;
 void main(){ float l=texture2D(t,vUv-vec2(px,0.)).a,r=texture2D(t,vUv+vec2(px,0.)).a,d=texture2D(t,vUv-vec2(0.,px)).a,u=texture2D(t,vUv+vec2(0.,px)).a;
 vec3 n=normalize(vec3((l-r)*k,(d-u)*k,1.)); gl_FragColor=vec4(n*.5+.5,1.); }`;

let quad, cam, scn;
function pass(renderer, mat, size, linear) {
  if (!quad) { scn = new THREE.Scene(); cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); scn.add(quad); }
  const rt = new THREE.WebGLRenderTarget(size, size, {
    type: linear ? THREE.UnsignedByteType : THREE.HalfFloatType, generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8,
  });
  quad.material = mat; const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt); renderer.render(scn, cam); renderer.setRenderTarget(prev);
  return rt.texture;
}
const lin = (c) => { const k = new THREE.Color(c); return new THREE.Vector3(k.r, k.g, k.b); };
const cache = new Map();
/** surface('wood', {size, a, b, c, p:[x,y,z,w], bump}) -> {map, normalMap} */
export function surface(renderer, name, o = {}) {
  const key = name + JSON.stringify(o);
  if (cache.has(key)) return cache.get(key);
  const size = o.size || 512, vs = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
  const m = new THREE.ShaderMaterial({
    vertexShader: vs, fragmentShader: LIB + LEAF + 'void main(){' + R[name] + '}', depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    uniforms: { uP: { value: new THREE.Vector4(...(o.p || [0, 0, 1, 0])) }, uA: { value: lin(o.a || '#888') }, uB: { value: lin(o.b || '#888') }, uC: { value: lin(o.c || '#888') } },
  });
  const map = pass(renderer, m, size, false);
  const n = new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: NORMAL, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    uniforms: { t: { value: map }, px: { value: 1 / size }, k: { value: (o.bump ?? 1) * size / 256 * 2.2 } } });
  const normalMap = pass(renderer, n, size, true);
  m.dispose(); n.dispose();
  const out = { map, normalMap }; cache.set(key, out); return out;
}
