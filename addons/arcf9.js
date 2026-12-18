// ARC F9 for threeditor 0.1.0 · built from https://github.com/languel/parietart · do not edit; run npm run build

// src/addon.js
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EXRExporter } from "three/addons/exporters/EXRExporter.js";

// src/shaders/optics.glsl
var optics_default = "uniform vec3 room, origin, eye;\nuniform mat3 basis;\nuniform vec2 center;\nuniform float diameter, halfFov;\nuniform int law;\nuniform vec3 curve;\nuniform int pinCount;\nuniform vec4 pins[32];\nuniform float falloff;\nfloat poly(float r){return r+r*(1.-r)*(curve.x+r*(curve.y+r*curve.z));}\nuniform bool spill;\nconst float PI=3.141592654;\nconst vec2 aspect=vec2(16./9.,1.);\nfloat theta(float r){\n if(law==1)return 2.*asin(min(1.,r*sin(halfFov*.5)));\n if(law==2)return 2.*atan(r*tan(halfFov*.5));\n if(law==3)return asin(min(1.,r*sin(halfFov)));\n if(law==4)return poly(r)*halfFov;\n return r*halfFov;\n}\nfloat radius(float a){\n if(law==1)return sin(a*.5)/sin(halfFov*.5);\n if(law==2)return tan(a*.5)/tan(halfFov*.5);\n if(law==3)return sin(a)/sin(halfFov);\n if(law==4){\n  float lo=0.,hi=1.;\n  for(int j=0;j<19;j++){float m=(lo+hi)*.5;if(poly(m)*halfFov<a)lo=m;else hi=m;}\n  return (lo+hi)*.5;\n }\n return a/halfFov;\n}\n// Raster to nearest boundary of the six planes, optional rear mask.\nvec4 hit(vec2 st){\n vec2 delta=vec2(0.);\n for(int i=0;i<32;i++){\n  if(i>=pinCount)break;\n  vec2 v=st*aspect-pins[i].xy;\n  float r=length(v)*falloff;float w=max(0.,1.-r);delta+=pins[i].zw*w*w*w*w*(1.+4.*r);\n }\n st+=delta/aspect;\n vec2 p=(st-center)*aspect*2./diameter;\n float r=length(p);\n if(r>1.)return vec4(0.);\n float a=theta(r);\n vec3 d=basis*vec3(p*sin(a)/max(r,1e-7),-cos(a));\n vec3 bound=mix(vec3(-room.x,0.,-room.z),vec3(room.xy,0.),step(vec3(0.),d));\n vec3 t=abs(bound-origin)/max(abs(d),vec3(1.e-8));\n if(!spill && d.z>0. && t.z<=min(t.x,t.y))return vec4(0.);\n return vec4(origin+d*min(t.x,min(t.y,t.z)),1.);\n}\n// Independently simulate light falling onto the operator's twin.\nvec2 rawRaster(vec3 pt){\n vec3 d=transpose(basis)*normalize(pt-origin);\n float a=atan(length(d.xy),-d.z);\n\n return center+diameter*.5*radius(a)*d.xy/max(length(d.xy),1e-7)/aspect;\n}\nvec2 raster(vec3 pt){\n vec3 d=transpose(basis)*normalize(pt-origin);\n if(atan(length(d.xy),-d.z)>halfFov)return vec2(-1.);\n return rawRaster(pt);\n}\n";

// src/shaders/output.glsl
var output_default = "uniform vec2 resolution;\nuniform int samples;\nuniform int source;\nuniform bool staged;\nuniform mat3 panBasis;\nuniform bool isMovie,flatMedia,roomFit;\nuniform float mediaRatio;\nuniform float clock;\nuniform bool guides,architecture,content,xyz;\nuniform sampler2D pano,wallL,wallR,wallF,wallB,ceilingTex;\nuniform samplerCube sceneCube;\nuniform sampler2D atlasTex,stoneTex,floorTex;\nuniform int twinStyle;\nuniform bool sendEdges;\nuniform int edgeLook;\nuniform float glowPower;\nuniform float edgeOpacity; // 0 hides the Edges layers, 1 draws them fully\nvec2 inkGlow(sampler2D ink,vec2 uv){\n float core=texture(ink,uv).a;\n float nearGlow=textureLod(ink,uv,3.2).a;\n float farGlow=textureLod(ink,uv,5.0).a;\n return vec2(core,.32*nearGlow+.24*farGlow);\n}\nvec2 architecturalInk(vec3 p){\n float x=.5+.5*p.x/room.x,y=1.-p.y/room.y,z=-p.z/room.z;\n if(abs(p.x+room.x)<.0001)return inkGlow(wallL,vec2(z,y));\n if(abs(p.x-room.x)<.0001)return inkGlow(wallR,vec2(1.-z,y));\n if(p.y>room.y-.0001)return inkGlow(ceilingTex,vec2(z,1.-x));\n if(p.z<.0001-room.z)return inkGlow(wallF,vec2(x,y));\n if(p.z>-.0001)return inkGlow(wallB,vec2(1.-x,y));\n return vec2(0.);\n}\n// The two smallest distances to room planes describe proximity to a seam.\nfloat seamDistance(vec3 p){\n vec3 d=max(vec3(0.),vec3(room.x-abs(p.x),min(p.y,room.y-p.y),min(-p.z,p.z+room.z)));\n return max(min(d.x,d.y),min(max(d.x,d.y),d.z));\n}\nvec3 edgeStyle(vec3 color,vec3 p){\n float d=seamDistance(p);\n float aa=clamp(fwidth(d)*.5,.001,.075);\n float width=max(.014,aa*1.4);\n float line=1.-smoothstep(width-aa,width+aa,d);\n if(sendEdges){\n  // Plane crossing times vary smoothly even at grazing incidence.\n  vec3 ray=p-origin;\n  vec3 bound=mix(vec3(-room.x,0.,-room.z),vec3(room.xy,0.),step(vec3(0.),ray));\n  vec3 rates=abs(ray)/max(abs(bound-origin),vec3(.00001));\n  vec3 diff=rates.xyz-rates.yzx;\n  vec3 px=abs(diff)/max(fwidth(diff),vec3(.000001));\n  vec3 nearPair=step(vec3(.94),max(rates.xyz,rates.yzx));\n  float edgePx=min(min(px.x+100.*(1.-nearPair.x),px.y+100.*(1.-nearPair.y)),px.z+100.*(1.-nearPair.z));\n  line=max(line,1.-smoothstep(1.4,2.5,edgePx));\n }\n if(edgeLook==0)return mix(color,vec3(1.,.97,.87),line);\n vec2 ink=architecturalInk(p);\n vec3 hue=edgeLook==2?vec3(.015,.72,1.):edgeLook==3?vec3(1.,.24,.018):vec3(1.,.86,.63);\n vec3 hot=mix(hue,vec3(1.),edgeLook==1?.68:.33);\n float core=max(line,ink.x);\n float halo=ink.y+.48*exp(-d*33.)+.085*exp(-d*8.);\n return mix(color+hue*glowPower*halo,hot,clamp(core*1.12,0.,1.));\n\n}\nvec3 highlight(vec3 color,vec3 p){\n if(edgeOpacity<=0.)return color;\n return mix(color,edgeStyle(color,p),edgeOpacity);\n}\n// Match the six GLB faces and the original unfolded room atlas.\n// x, y and z increase to the right, up and forward respectively.\nvec3 finishAt(vec3 p,int style){\n vec3 t=clamp(vec3(.5+.5*p.x/room.x,p.y/room.y,-p.z/room.z),0.,1.);\n float x=t.x,y=t.y,z=t.z;\n vec2 sheet;\n if(style==3)return vec3(.8);\n if(abs(abs(p.x)-room.x)<.0001){\n  if(style==2)sheet=vec2(.375+.25*y,p.x<0.?.75-.25*z:.25*z);\n  else if(p.x<0.)return texture(wallL,vec2(z,1.-y)).rgb;\n  else return texture(wallR,vec2(1.-z,1.-y)).rgb;\n }else if(p.y<.0001||p.y>room.y-.0001){\n  if(style==2)sheet=vec2(y<.5?.125+.25*z:.875-.25*z,.5-.25*x);\n  else if(y>.5)return texture(ceilingTex,vec2(z,1.-x)).rgb;\n  else if(style==1)return texture(stoneTex,vec2(z,x)).rgb;\n  else return texture(floorTex,vec2(z,x)).rgb;\n }else{\n  if(style==2)sheet=vec2(.375+.25*y,z<.5?.75+.25*x:.5-.25*x);\n  else if(z<.5)return texture(wallB,vec2(1.-x,1.-y)).rgb;\n  else return texture(wallF,vec2(x,1.-y)).rgb;\n }\n return texture(atlasTex,sheet).rgb;\n}\nvec3 flow(vec3 p){\n vec3 d=normalize(p-vec3(0.,1.25,-room.z*.5));\n float t=clock*.35;\n vec3 q=2.1*d;\n for(int i=1;i<=4;i++){\n  float f=float(i);\n  q+=.38/f*sin(f*q.yzx*1.9+t+cos(q.zxy*f*.83-t));\n }\n float v=q.y+.35*q.x+.32*sin(q.z*3.+t);\n float u=18.*v;\n float phase=abs(fract(u)-.5);\n float fil=1.-smoothstep(.01,.025+min(.45,fwidth(u)*.52),phase);\n float env=pow(.5+.5*cos(4.*v+t*2.),3.);\n vec3 tone=mix(vec3(.055,.29,1.),vec3(.05,1.,.71),.5+.5*sin(2.8*v-t+q.z));\n tone=mix(tone,vec3(1.,.35,.09),smoothstep(.65,1.,sin(q.x+v*2.+t)));\n return (.03+.97*env)*tone*(.09+.88*fil/(1.+fwidth(u))+.14*pow(.5+.5*sin(u*2.+q.x),4.));\n}\n// Integral of a repeating stripe, in meters.\nuniform vec3 pitchGrid,originGrid;\nuniform vec4 pen;\nuniform int gridColor;\nuniform float gridLevel;\nvec2 stripe(vec2 x, vec2 period){\n vec2 n=floor(x/period+.5);\n return n*pen.x+clamp(x-period*n+.5*pen.x,0.,pen.x);\n}\nvec3 marks(vec3 p){\n vec3 gap=vec3(room.x-abs(p.x),min(p.y,room.y-p.y),min(-p.z,room.z+p.z));\n vec2 xy,period,offset;vec3 ink;float edge;\n if(gap.x<.0001){\n  period=pitchGrid.zy;offset=originGrid.zy;xy=vec2(-p.z,p.y);edge=min(gap.z,gap.y);\n  ink=p.x<0.?vec3(.08,1.,.55):vec3(.92,.26,1.);\n\n }else if(gap.y<.0001){\n  period=pitchGrid.xz;offset=originGrid.xz;xy=vec2(p.x,-p.z);edge=min(gap.z,gap.x);\n  ink=p.y<.1?vec3(.13,.44,1.):vec3(1.,.7,.17);\n\n }else{\n  period=pitchGrid.xy;offset=originGrid.xy;xy=p.xy;edge=min(gap.x,gap.y);ink=vec3(1.,.23,.11);\n  if(p.z>-.001)ink=vec3(.22,.86,1.);\n }\n xy-=offset;vec2 dist=abs(xy-period*floor(xy/period+.5));\n vec2 span=max(fwidth(xy),vec2(.0002));\n vec2 lines=clamp((stripe(xy+.5*span,period)-stripe(xy-.5*span,period))/span,0.,1.);\n float width=max(span.x,span.y);\n float aa=max(.0001,.5*width);float dotMask=(1.-smoothstep(pen.y-aa,pen.y+aa,length(dist)))*min(1.,1.3*pen.y/width);\n float trim=1.-smoothstep(.012,.026,edge);\n\n if(gridColor==1)ink=vec3(1.);\n if(gridColor==2)ink=vec3(.03,.92,1.);\n vec3 grid=ink*gridLevel*(.021*pen.w+.43*max(lines.x,lines.y)+.68*dotMask+trim*pen.z);\n vec3 twin=architecture?finishAt(p,twinStyle-1):vec3(0.);\n return (guides?grid:vec3(0.))+(architecture?twin:vec3(0.));\n}\nuniform int wallMode;\nuniform vec4 boxes[4];\nuniform sampler2D film0,film1,film2,film3;\nuniform float wrapShift;\nvec3 panels(vec3 p){\n int i=0;\n float u=p.x+room.x;\n float start=0.;\n if(abs(p.x-room.x)<.0001){i=1;u=room.z+p.z;start=2.*room.x;}\n else if(abs(p.x+room.x)<.0001){i=3;u=-p.z;start=4.*room.x+room.z;}\n else if(abs(p.z)<.0001){i=2;u=room.x-p.x;start=2.*room.x+room.z;}\n else if(abs(p.z+room.z)>.0001)return vec3(0.);\n if(wallMode==1){\n  vec4 a=texture2D(pano,vec2(fract((start+u)/(4.*room.x+2.*room.z)+wrapShift),p.y/room.y));\n  return (isMovie?sRGBTransferEOTF(a).rgb:a.rgb)*a.a;\n }\n vec4 b=boxes[i];\n vec2 uv=(vec2(u,p.y)-b.xy)/b.zw;\n if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return vec3(0.);\n vec4 a=i==0?texture2D(film0,uv):i==1?texture2D(film1,uv):i==2?texture2D(film2,uv):texture2D(film3,uv);\n return a.rgb*a.a;\n}\nuniform int exhibit;\nuniform vec3 subject;\nvec3 desert(vec3 d){\n float x=fract(.66+atan(d.x,-d.z)/(2.*PI)),y=.84+asin(clamp(d.y,-1.,1.))/1.43;\n vec3 sky=mix(vec3(.65,.39,.19),vec3(.14,.055,.025),smoothstep(.87,1.85,y));\n vec3 photo=texture2D(pano,vec2(x,min(y,.997))).rgb;\n // Use a continuous strip of the terrain below the irregular photo boundary.\n vec3 soil=texture2D(pano,vec2(.37+.51*abs(2.*x-1.),.14+.38*abs(y))).rgb;\n vec3 base=mix(soil*.72,photo,smoothstep(.70,.81,y));\n base=mix(base,sky,smoothstep(.90,.985,y));\n vec3 ground=eye+d*(eye.y-subject.y)/max(-d.y,.001)-subject;\n if(staged)ground.z*=3.5;\n return base*(1.-.89*exp(-2.1*dot(ground.xz,ground.xz)));\n}\nvec3 river(vec3 d){\n float t=clock*.26;\n vec3 water=vec3(.004,.097,.123)*pow(.8+.55*d.y,3.);\n float u=atan(d.x,-d.z),v=asin(clamp(d.y,-1.,1.));\n float rays=sin(27.*u+3.*sin(6.*u+t)+v*2.)*.5+.5;\n water+=vec3(.025,.18,.16)*pow(rays,4.)*smoothstep(-.5,1.,d.y);\n for(int i=1;i<=3;i++){\n  float f=float(i);\n  vec2 p=vec2(u,v)*vec2(13.,13.)*f+vec2(.37*sin(t+f),-t*f);\n  float r=fract(sin(dot(floor(p),vec2(67.3,91.9)))*4273.);\n  vec2 delta=fract(p)-.18-.64*vec2(r,fract(73.*r));\n  water+=vec3(.42,.9,.75)*smoothstep(.78,1.,r)*exp(-250.*dot(delta,delta))/f;\n }\n return water;\n}\n\nvec3 shade(vec4 h,bool led){\n if(h.a<.5)return vec3(0.);\n vec3 d=normalize(h.xyz-eye);\n vec3 rgb=vec3(0.);\n if(content&&source==0)rgb=flow(h.xyz);\n if(content&&source==1&&wallMode==0&&h.y>.012&&h.y<room.y-.012){\n  float span=2.*room.x+room.z;\n  vec2 uv=vec2(h.x+room.x,h.y);\n  if(abs(h.x-room.x)<.0001)uv.x=span+h.z;\n  else if(abs(h.x+room.x)<.0001)uv=vec2(2.*room.x-h.z,h.y+room.y);\n  else if(abs(h.z)<.0001)uv=vec2(room.x-h.x,h.y+room.y);\n  rgb=texture2D(film0,uv/vec2(span,2.*room.y)).rgb;\n }\n if(content&&source==3&&wallMode==0){\n  vec4 object=textureCube(sceneCube,d);\n  if(staged){\n   object=vec4(0.);\n   if(abs(h.z+room.z)<.0001&&h.y>.012&&h.y<room.y-.012&&abs(h.x)<room.x-.012)\n    object=texture2D(film0,vec2(.5+.5*h.x/room.x,h.y/room.y));\n  }\n  rgb=object.rgb;\n  if(source==3&&exhibit==1)rgb+=desert(d)*(1.-object.a);\n  if(source==3&&exhibit==3)rgb+=river(d)*(1.-object.a);\n }\n if(content&&source==4){\n  // Frame the horizon from the room, independent of the inspection camera.\n  d=roomFit?normalize(h.xyz-vec3(0.,1.01,3.29-room.z)):panBasis*d;\n  vec2 uv=vec2(.5+atan(d.x,-d.z)/(2.*PI),.5+asin(clamp(d.y,-1.,1.))/PI);\n  bool visible=true;\n  if(flatMedia){\n   float height=min(room.y,room.x*2./mediaRatio);\n   uv=vec2(.5)+vec2(h.x,h.y-room.y*.5)/vec2(height*mediaRatio,height);\n   visible=h.z<-room.z+.0001 && all(greaterThanEqual(uv,vec2(0.)))&&all(lessThanEqual(uv,vec2(1.)));\n  }\n  if(visible){\n   vec4 pix=texture2D(pano,uv);\n   rgb=(isMovie?sRGBTransferEOTF(pix).rgb:pix.rgb)*pix.a;\n\n  }\n }\n if(content&&wallMode>0)rgb=panels(h.xyz);\n if((guides||architecture)&&!led)rgb=rgb*(guides?.32:.75)+marks(h.xyz);\n if(sendEdges&&!led)rgb=highlight(rgb,h.xyz);\n return rgb;\n}\n";

// src/shaders/surface.glsl
var surface_default = "varying vec3 world;\nvarying vec2 tex;\nuniform sampler2D feed, rear;\nuniform int finishMode;\nuniform bool monitorEdges,studioLight;\nfloat lighting(vec3 p){\n vec3 gap=max(vec3(0.),vec3(room.x-abs(p.x),min(p.y,room.y-p.y),min(-p.z,p.z+room.z)));\n float d=seamDistance(p);\n float side=gap.x<.0001?(p.x<0.?.69:.81):gap.y<.0001?(p.y<.1?.53:.63):.93;\n float height=clamp(p.y/room.y,0.,1.);\n float bounce=.86+.14*height;\n if(gap.y<.0001)bounce=.94+.06*cos(3.14*p.x/room.x);\n float contact=1.-.24*exp(-d*14.)-.13*exp(-d*2.3);\n return side*bounce*contact;\n}\nuniform float ambientLevel;\nuniform bool projectedTwin, plain, isRear, showLED,hasPaint;\nuniform int preview;\nvec3 heat(float mm){\n float t=clamp(log2(max(mm,1.)/4.)/2.,0.,4.);\n vec3 a=vec3(.045,.105,.80),b=vec3(.025,.81,.73),c=vec3(.98,.81,.09),d=vec3(1.,.15,.06),e=vec3(.82,.055,.73);\n return t<1.?mix(a,b,t):t<2.?mix(b,c,t-1.):t<3.?mix(c,d,t-2.):mix(d,e,t-3.);\n}\nfloat footprint(vec3 p){\n vec3 n=abs(normalize(cross(dFdx(p),dFdy(p))));\n vec3 u=n.x>.5?vec3(0.,0.,.002):vec3(.002,0.,0.);\n vec3 v=n.y>.5?vec3(0.,0.,.002):vec3(0.,.002,0.);\n vec2 a=(rawRaster(p+u)-rawRaster(p-u))*resolution;\n vec2 b=(rawRaster(p+v)-rawRaster(p-v))*resolution;\n float l=dot(a,a),m=dot(b,b),k=dot(a,b);\n float largest=sqrt(.5*(l+m+length(vec2(l-m,2.*k))));\n return 4.*largest/max(1.e-14,abs(a.x*b.y-a.y*b.x));\n}\nvoid main(){\n vec3 white=finishAt(world,finishMode);\n vec3 c=white*(plain?1.:ambientLevel)*(studioLight?lighting(world):1.);\n if(!plain){\n  if(!projectedTwin){white=vec3(1./1.28);c=vec3(.003);}\n  if(isRear && showLED && preview!=2)c=texture2D(rear,vec2(tex.x,1.-tex.y)).rgb;\n  else {\n   vec2 q=raster(world);\n   if(preview==2)c=vec3(.005);\n   if(all(greaterThanEqual(q,vec2(0.)))&&all(lessThanEqual(q,vec2(1.))))\n   {\n     if(preview==2){if(!isRear||spill)c=heat(footprint(world));}\n     else if(preview==1){if(!isRear||spill)c+=shade(vec4(world,1.),false)*white*1.28;}\n     else c+=texture2D(feed,q).rgb*white*1.28;\n    }\n  }\n }\n if(monitorEdges)c=highlight(c,world);\n gl_FragColor=vec4(c,1.);\n #include <colorspace_fragment>\n}\n";

// src/shaders/raster.glsl
var raster_default = "varying vec2 st; uniform vec2 targetPin;\nuniform bool led;\nvoid main(){\n if(xyz){gl_FragColor=hit(st);return;}\n if(led){gl_FragColor=vec4(shade(vec4((1.-2.*st.x)*room.x,st.y*room.y,0.,1.),true),1.);return;}\n vec3 total=vec3(0.);\n for(int i=0;i<4;i++){\n  if(i>=samples)break;\n  vec2 offset=samples==1?vec2(0.):vec2(i==0?-.375:i==1?.125:i==2?-.125:.375,i==0?-.125:i==1?-.375:i==2?.375:.125);\n  total+=shade(hit(st+offset/resolution),false);\n }\n vec2 delta=abs(st*aspect-targetPin)*1080.;\n float edge=max(delta.x,delta.y);\n if(edge<16. && (edge>12. || min(delta.x,delta.y)<1.5))total=float(samples)*vec3(1.,.32,.02);\n gl_FragColor=vec4(total/float(samples),1.);\n}\n";

// src/lens.js
var ASPECT = 16 / 9;
var LAWS = ["Equidistant", "Equisolid", "Stereographic", "Orthographic \u2264180\xB0", "Polynomial \xB7 4th"];
var LAW_IDS = ["equidistant", "equisolid", "stereographic", "orthographic", "normalized quartic"];
var PRESETS = [
  { name: "Wide \xB7 212\xB0", fov: 212, diameter: 110, pitch: 13 },
  { name: "Half \xB7 180\xB0", fov: 180, diameter: 110, pitch: 13 },
  { name: "Legacy", fov: 180, diameter: 145, pitch: 15 },
  { name: "Test \xB7 191.9\xB0", fov: 191.9, diameter: 104.2, pitch: 13 }
];
var TWIN = {
  width: 8.129464626312256,
  height: 2.6297844648361206,
  depth: 6.713135004043579,
  lensTip: [-0.0021215919405226935, 2.4449999928474426, -1.1646815538406372],
  body: { bx: -21e-4, bh: 2.445, bd: 0.6827 }
};
var RANGES = {
  pitch: [-90, 90, 0.1],
  yaw: [-180, 180, 0.1],
  roll: [-180, 180, 0.1],
  b1: [-0.3, 0.3, 1e-3],
  b2: [-0.3, 0.3, 1e-3],
  b3: [-0.3, 0.3, 1e-3],
  fov: [120, 250, 0.1],
  diameter: [65, 230, 0.1],
  bx: [-4.06, 4.06, 1e-4],
  bh: [1e-3, 2.629, 1e-4],
  bd: [1e-3, 6.712, 1e-4],
  x: [-4.06, 4.06, 1e-4],
  height: [1e-3, 2.629, 1e-4],
  depth: [1e-3, 6.712, 1e-4],
  cx: [-48, 48, 0.1],
  cy: [-48, 48, 0.1]
};
var AUDIENCE_RANGES = { lateral: [-3.8, 3.8, 0.01], level: [0.1, 2.55, 0.01], forward: [0.1, 6.6, 0.01] };
var CARRY = { bx: "x", bh: "height", bd: "depth" };
var LENS_KEYS = ["law", "fov", "diameter", "cx", "cy", "b1", "b2", "b3"];
var opticsOnly = (s) => Object.fromEntries(LENS_KEYS.map((k2) => [k2, s[k2]]));
var round4 = (v) => +v.toFixed(4);
var clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function defaultLens(geom = TWIN) {
  const [x, height, z] = geom.lensTip;
  return {
    ...geom.body ?? TWIN.body,
    fov: PRESETS[0].fov,
    diameter: PRESETS[0].diameter,
    pitch: PRESETS[0].pitch,
    yaw: 0,
    roll: 0,
    x: round4(x),
    height: round4(height),
    depth: round4(-z),
    cx: 0,
    cy: 0,
    law: 0,
    b1: 0,
    b2: 0,
    b3: 0
  };
}
function presetIndex(s) {
  return PRESETS.findIndex((p) => ["fov", "diameter", "pitch"].every((k2) => s[k2] === p[k2]) && s.law === 0);
}
function setLensValue(s, key, value) {
  const next = { ...s };
  const [min, max, step] = RANGES[key];
  if (!Number.isFinite(value)) return next;
  value = clamp(step === 1 ? Math.round(value) : value, min, max);
  const link = CARRY[key];
  if (link) {
    const [lo, hi] = RANGES[link];
    const delta = clamp(value - s[key], lo - s[link], hi - s[link]);
    next[link] = round4(s[link] + delta);
    value = s[key] + delta;
  }
  next[key] = round4(value);
  if (next.law === 3) next.fov = Math.min(180, next.fov);
  return next;
}
function basis(s) {
  const rad = Math.PI / 180;
  const x = -s.pitch * rad, y = -s.yaw * rad, z = -s.roll * rad;
  const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z);
  const ce = c * e, cf = c * f, de = d * e, df = d * f;
  return [
    [ce + df * b, de * b - cf, a * d],
    [a * f, a * e, -b],
    [cf * b - de, df + ce * b, a * c]
  ];
}
function basisElements(s) {
  const m = basis(s);
  return [m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]];
}
function rigValues(s) {
  return {
    curve: [s.b1, s.b2, s.b3],
    origin: [s.x, s.height, -s.depth],
    center: [0.5 + s.cx / 100, 0.5 + s.cy / 100],
    halfFov: s.fov * Math.PI / 360,
    diameter: s.diameter / 100,
    law: s.law,
    basis: basisElements(s)
  };
}
function radial(a, f, s) {
  if (s.law === 1) return Math.sin(a / 2) / Math.sin(f / 2);
  if (s.law === 2) return Math.tan(a / 2) / Math.tan(f / 2);
  if (s.law === 3) return Math.sin(a) / Math.sin(f);
  if (s.law === 4) {
    let l = 0, h2 = 1;
    for (let i = 0; i < 25; i++) {
      const r = (l + h2) / 2;
      if (r + r * (1 - r) * (s.b1 + r * (s.b2 + r * s.b3)) < a / f) l = r;
      else h2 = r;
    }
    return a > f ? 1 + (a / f - 1) / (1 - s.b1 - s.b2 - s.b3) : (l + h2) / 2;
  }
  return a / f;
}
function projector(s) {
  const m = basis(s), f = s.fov * Math.PI / 360;
  const ox = s.x, oy = s.height, oz = -s.depth;
  const cx = 0.5 + s.cx / 100, cy = 0.5 + s.cy / 100;
  return (p) => {
    let dx = p[0] - ox, dy = p[1] - oy, dz = p[2] - oz;
    const n = Math.hypot(dx, dy, dz) || 1;
    dx /= n;
    dy /= n;
    dz /= n;
    const lx = m[0][0] * dx + m[1][0] * dy + m[2][0] * dz;
    const ly = m[0][1] * dx + m[1][1] * dy + m[2][1] * dz;
    const lz = m[0][2] * dx + m[1][2] * dy + m[2][2] * dz;
    const len = Math.hypot(lx, ly), angle = Math.atan2(len, -lz);
    const scale = radial(angle, f, s) * s.diameter / 200 / Math.max(len, 1e-10);
    const q = [ASPECT * cx + lx * scale, cy + ly * scale];
    q.visible = angle <= f && q[0] >= 0 && q[0] <= ASPECT && q[1] >= 0 && q[1] <= 1;
    return q;
  };
}
var dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
var same = (a, b) => !!a && !!b && a.every((x, i) => Math.abs(x - b[i]) < 1e-5);
function kernel(a, b, falloff) {
  const r = dist(a, b) * falloff;
  return Math.max(0, 1 - r) ** 4 * (1 + 4 * r);
}
function linear(rows) {
  const n = rows.length;
  for (let i = 0; i < n; i++) {
    let m = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(rows[j][i]) > Math.abs(rows[m][i])) m = j;
    [rows[i], rows[m]] = [rows[m], rows[i]];
    const div = rows[i][i];
    for (let k2 = i; k2 < rows[i].length; k2++) rows[i][k2] /= div;
    for (let j = 0; j < n; j++) if (j !== i) {
      const t = rows[j][i];
      for (let k2 = i; k2 < rows[i].length; k2++) rows[j][k2] -= t * rows[i][k2];
    }
  }
  return rows.map((r) => r.slice(n));
}
var falloffFor = (reach) => 100 / reach;
function solveWarp(anchors, projectPoint, falloff) {
  if (!anchors.length) return [];
  const bases = anchors.map((a) => projectPoint(a.p));
  return linear(anchors.map(({ q }, i) => [
    ...anchors.map((a, j) => kernel(q, a.q, falloff) + (i === j ? 1e-5 : 0)),
    bases[i][0] - q[0],
    bases[i][1] - q[1]
  ]));
}
function mapped(base, anchors, weights, falloff) {
  let q = base;
  for (let j = 0; j < 12 && weights.length; j++) {
    let x = base[0], y = base[1];
    weights.forEach(([dx, dy], i) => {
      const w = kernel(anchors[i].q, q, falloff);
      x -= dx * w;
      y -= dy * w;
    });
    if (dist(q, [x, y]) < 1e-6) break;
    q = [x, y];
  }
  return q;
}
function foldRisk(anchors, weights, falloff) {
  for (const a of anchors) {
    for (const [dx, dy] of [[0, 0], [0.02, 0], [-0.02, 0], [0, 0.02], [0, -0.02]]) {
      let xx = 1, xy = 0, yx = 0, yy = 1;
      weights.forEach(([wx, wy], i) => {
        const x = a.q[0] + dx - anchors[i].q[0], y = a.q[1] + dy - anchors[i].q[1], k2 = falloff;
        const m = -20 * k2 * k2 * Math.max(0, 1 - k2 * Math.hypot(x, y)) ** 3;
        xx += wx * m * x;
        xy += wx * m * y;
        yx += wy * m * x;
        yy += wy * m * y;
      });
      if (xx * yy - xy * yx <= 0) return true;
    }
  }
  return false;
}
function lensRMS(anchors, projectPoint, rasterHeight) {
  const bases = anchors.map((a) => projectPoint(a.p));
  const rms = Math.sqrt(bases.reduce((v, b, i) => v + dist(b, anchors[i].q) ** 2, 0) / Math.max(1, bases.length)) * rasterHeight;
  return { rms, outside: bases.some((b) => !b.visible) };
}
function fitLens(seed, training, rasterHeight) {
  const keys = ["pitch", "yaw", "roll", "diameter", ...seed.law === 4 ? ["b1", "b2", "b3"] : []];
  const residual = (s2) => {
    const fn = projector(s2);
    return training.flatMap((a) => fn(a.p).map((x, i) => (x - a.q[i]) * rasterHeight));
  };
  const sum = (v2) => v2.reduce((a, x) => a + x * x, 0);
  const dot = (a, b) => a.reduce((t, x, i) => t + x * b[i], 0);
  let s = { ...seed }, v = residual(s), lambda = 0.01;
  for (let iter = 0; iter < 40; iter++) {
    const cols = keys.map((k2) => residual({ ...s, [k2]: s[k2] + 1e-4 }).map((x, i) => (x - v[i]) * 1e4));
    const delta = linear(cols.map((a, i) => [...cols.map((b, j) => dot(a, b) + (i === j ? lambda * (1 + dot(a, a)) : 0)), -dot(a, v)]));
    const trial = { ...s };
    keys.forEach((k2, i) => {
      trial[k2] = clamp(s[k2] + delta[i][0], RANGES[k2][0], RANGES[k2][1]);
    });
    const w = residual(trial);
    if (sum(w) < sum(v)) {
      v = w;
      s = trial;
      lambda *= 0.5;
    } else lambda *= 4;
  }
  return { s, error: Math.sqrt(sum(v) / training.length) };
}
function checkFit(settings, anchors) {
  const poly = settings.law === 4;
  if (anchors.length < (poly ? 8 : 4)) throw new Error(poly ? "Pin at least 8 points at varied radii" : "Pin at least 4 distributed points");
}
function compareLenses(settings, anchors, rasterHeight) {
  if (anchors.length < 9) throw new Error("Pin 9 or more landmarks across the image, including the rim and center");
  const span = (k2) => Math.max(...anchors.map((a) => a.q[k2])) - Math.min(...anchors.map((a) => a.q[k2]));
  if (span(0) < 0.3 || span(1) < 0.15) throw new Error("Distribute pins across both sides and at different heights");
  const results = [];
  for (let law = 0; law <= 4; law++) {
    if (law === 3 && settings.fov > 180) continue;
    const seed = { ...settings, law, b1: 0, b2: 0, b3: 0 };
    let total = 0;
    for (let i = 0; i < anchors.length; i++) {
      const fit = fitLens(seed, anchors.filter((_, j) => i !== j), rasterHeight);
      const q = projector(fit.s)(anchors[i].p);
      if (!q.visible) {
        total = Infinity;
        break;
      }
      total += dist(q, anchors[i].q) ** 2;
    }
    results.push({ law, name: LAWS[law], score: Math.sqrt(total / anchors.length) * rasterHeight, fit: fitLens(seed, anchors, rasterHeight) });
  }
  return results.sort((a, b) => a.score - b.score);
}
function fitKeepsPins(s, anchors) {
  const predict = projector(s);
  return anchors.every((a) => predict(a.p).visible);
}

// src/grid.js
var GRID_DEFAULTS = {
  mode: 0,
  ink: 0,
  spacing: 50,
  nx: 16,
  ny: 5,
  nz: 13,
  weight: 15,
  dotSize: 60,
  ox: 0,
  oy: 0,
  oz: 0,
  levelGrid: 100,
  lines: true,
  dots: true,
  edges: true,
  tint: true
};
var GRID_RANGES = {
  spacing: [10, 200, 0.5],
  nx: [1, 32, 1],
  ny: [1, 32, 1],
  nz: [1, 32, 1],
  weight: [1, 50, 1],
  dotSize: [2, 80, 1],
  ox: [-200, 200, 0.5],
  oy: [-200, 200, 0.5],
  oz: [-200, 200, 0.5],
  levelGrid: [1, 150, 1]
};
var GRID_PARTS = ["lines", "dots", "edges", "tint"];
function gridValues(grid, room) {
  const { W, H, D } = room;
  return {
    pitch: grid.mode ? [2 * W / grid.nx, H / grid.ny, D / grid.nz] : [grid.spacing / 100, grid.spacing / 100, grid.spacing / 100],
    origin: [grid.ox / 100 - (grid.mode ? W : 0), grid.oy / 100, grid.oz / 100],
    pen: [grid.lines ? grid.weight / 1e3 : 0, grid.dots ? grid.dotSize / 2e3 : 0, +grid.edges, +grid.tint],
    color: grid.ink,
    level: grid.levelGrid / 100
  };
}
function gridLabel(grid) {
  return grid.mode ? [grid.nx, grid.ny, grid.nz].join(" \xD7 ") + " cells" : grid.spacing + " cm";
}
function validGrid(g) {
  return !!g && [0, 1].includes(g.mode) && [0, 1, 2].includes(g.ink) && GRID_PARTS.every((k2) => typeof g[k2] === "boolean") && Object.entries(GRID_RANGES).every(([k2, [lo, hi]]) => Number.isFinite(g[k2]) && g[k2] >= lo && g[k2] <= hi);
}

// src/pins.js
var DENSITY = ["Corners", "Seams", "All grid points"];
var MAX_PINS = 32;
function calibrate(state, room, grid, rasterHeight) {
  const { anchors, reach, warp, density } = state.calibration;
  const projectPoint = projector(state.correction);
  const falloff = falloffFor(reach);
  const weights = warp ? solveWarp(anchors, projectPoint, falloff) : [];
  const lookup = (p) => anchors.find((a) => same(a.p, p));
  const points = [];
  const axis = (lo, hi, step, org) => {
    const arr = [lo, hi];
    if (density) {
      for (let v = org + Math.ceil((lo - org) / step) * step; v < hi - 1e-4; v += step) if (v > lo + 1e-4) arr.push(v);
    }
    return arr;
  };
  const xs = axis(-room.W, room.W, grid.pitch[0], grid.origin[0]);
  const ys = axis(0, room.H, grid.pitch[1], grid.origin[1]);
  const zs = axis(0, room.D, grid.pitch[2], grid.origin[2]);
  const add = (p, n) => {
    const b = projectPoint(p), a = lookup(p);
    if ((!b.visible || !state.rearSpill && p[2] === 0 && n === 1) && !a) return;
    const q = a && weights.length ? a.q : mapped(b, anchors, weights, falloff);
    points.push({ p, q, n, a });
  };
  for (let i = 0; i < xs.length; i++) for (let j = 0; j < ys.length; j++) for (let k2 = 0; k2 < zs.length; k2++) {
    const n = +(i < 2) + (j < 2) + (k2 < 2);
    if (n >= 3 - density) add([xs[i], ys[j], -zs[k2]], n);
  }
  for (const a of anchors) if (!points.some((r) => same(r.p, a.p))) add(a.p, 0);
  const { rms, outside } = lensRMS(anchors, projectPoint, rasterHeight);
  return { points, weights, falloff, fold: foldRisk(anchors, weights, falloff), rms, outside };
}
function nearest(points, q, h2) {
  let best = null;
  for (const r of points) if (!best || Math.hypot(q[0] - r.q[0], q[1] - r.q[1]) < Math.hypot(q[0] - best.q[0], q[1] - best.q[1])) best = r;
  if (!best || Math.hypot(q[0] - best.q[0], q[1] - best.q[1]) * h2 > 14) return null;
  return best;
}

// src/profile.js
var STATE_FORMAT = "parietart-arcf9-1";
var SOURCES = ["flow", "unstill", "black", "scene", "media"];
var SOURCE_LABELS = { flow: "Flow field", unstill: "Unstill \xB7 Collage", black: "Black", scene: "Threeditor scene", media: "Image or movie" };
var FINISHES = ["Clean \xB7 white", "Clean \xB7 stone", "Original \xB7 baked", "Matte white"];
var EDGE_LOOKS = ["Seams only", "Glow \xB7 warm white", "Glow \xB7 cyan", "Glow \xB7 amber"];
var PREVIEWS = ["Sampled", "Ideal", "Pixel density"];
var MEDIA_LAYOUTS = ["360\xB0 panorama", "Front wall \xB7 fit", "360\xB0 \xB7 Room fit"];
var WALL_MODES = ["Original scene", "Wrap media around walls", "Separate wall screens"];
var WALLS = ["Front", "Right", "Rear", "Left"];
var LAYERS = ["twin", "edges", "grid", "content"];
var roomOf = (geom) => ({ W: geom.width / 2, H: geom.height, D: geom.depth });
var wallWidth = (i, geom) => i % 2 ? geom.depth : geom.width;
var fullBox = (i, geom) => [0, 0, wallWidth(i, geom), geom.height];
function defaultState(geom = TWIN) {
  const lens = defaultLens(geom);
  return {
    format: STATE_FORMAT,
    correction: { ...lens },
    mount: { ...lens },
    linked: true,
    rearSpill: true,
    audience: { lateral: 0, level: 1.55, forward: 3.15 },
    grid: { ...GRID_DEFAULTS },
    calibration: { anchors: [], reach: 16, warp: true, density: 0, selected: null },
    layers: {
      projector: { twin: false, edges: false, grid: false, content: true },
      monitor: { twin: false, edges: false, grid: true, content: true }
    },
    display: { finish: 0, send: 0, look: 1, edges: 100, bloom: 85, studioLight: true, ambient: 20, hardware: true, plain: false, led: false },
    monitor: { preview: 1, samples: 1 },
    raster: 1920,
    source: "flow",
    media: { url: "", name: "", layout: 0, azimuth: 0, elevation: 0 },
    scene: { wallStage: false },
    unstill: { cast: 3, tempo: 1, trail: 5, seed: 1 },
    walls: { mode: 0, shift: 0, face: 0, boxes: [0, 1, 2, 3].map((i) => fullBox(i, geom)), urls: ["", "", "", ""], names: ["", "", "", ""] },
    play: { output: "projector", view: "orbit", drift: false }
  };
}
function normalizeState(saved, geom = TWIN) {
  const base = defaultState(geom);
  if (!saved || typeof saved !== "object") return base;
  const merge = (a, b) => {
    if (!b || typeof b !== "object" || Array.isArray(b)) return b === void 0 ? a : b;
    const out = { ...a };
    for (const [k2, v] of Object.entries(b)) out[k2] = a && typeof a[k2] === "object" && !Array.isArray(a[k2]) && a[k2] !== null ? merge(a[k2], v) : v;
    return out;
  };
  const state = merge(base, saved);
  state.format = STATE_FORMAT;
  if (!SOURCES.includes(state.source)) state.source = "flow";
  if (![1920, 3840].includes(state.raster)) state.raster = 1920;
  if (!Array.isArray(state.calibration.anchors)) state.calibration.anchors = [];
  return state;
}
var rasterSize = (state) => [state.raster, state.raster * 9 / 16];
function makeProfile(state, geom = TWIN) {
  const { display: d, layers, calibration: c } = state;
  return {
    format: "arc-f9-2",
    display: {
      finish: d.finish,
      send: 1 + d.send,
      monitorEdges: layers.monitor.edges,
      sendEdges: layers.projector.edges,
      look: d.look,
      edges: d.edges,
      bloom: d.bloom,
      studioLight: d.studioLight,
      ambient: d.ambient,
      hardware: d.hardware,
      mt: layers.monitor.twin,
      mc: layers.monitor.content,
      mg: layers.monitor.grid,
      plain: d.plain
    },
    calibration: {
      anchors: structuredClone(c.anchors),
      selectedIndex: c.anchors.findIndex((a) => same(a.p, c.selected)),
      density: c.density,
      reach: c.reach,
      warp: c.warp
    },
    walls: { boxes: structuredClone(state.walls.boxes), mode: state.walls.mode, shift: state.walls.shift, names: [...state.walls.names] },
    grid: { ...state.grid },
    linked: state.linked,
    rearSpill: state.rearSpill,
    status: "Twin estimate, unmeasured",
    units: "meters",
    axes: "rear floor midpoint, X right, Y up, -Z toward front",
    room: { width: geom.width, height: geom.height, depth: geom.depth, lensTip: [...geom.lensTip] },
    raster: rasterSize(state),
    correction: { ...state.correction },
    virtualMount: { ...state.mount },
    audience: { ...state.audience },
    lensLaws: LAW_IDS,
    conventions: "Degrees, positive pitch down, yaw right, roll clockwise. Diameter in percent of height. Shift in percent of respective dimension, positive right and up. UV bottom left. EXR RGB = XYZ, A = valid. Rear hits follow rearSpill. LED preview is separate. Housing uses bx, bh, bd. Lens uses x, height, depth. Both use right, height, positive forward."
  };
}
function makeCalibration(state, geom = TWIN) {
  const j = makeProfile(state, geom);
  delete j.walls;
  delete j.audience;
  delete j.display;
  j.format = "arc-f9-calibration-1";
  return j;
}
var inRange = (v, [lo, hi]) => Number.isFinite(v) && v >= lo && v <= hi;
var near = (a, b) => Math.abs(a - b) < 1e-6;
var fail = (message) => {
  throw new Error(message);
};
function checkLens(p) {
  if (!p || typeof p !== "object") fail("Missing lens settings");
  for (const k2 of ["b1", "b2", "b3"]) p[k2] ??= 0;
  for (const [k2, range] of Object.entries(RANGES)) if (!inRange(p[k2], range)) fail(`Lens value ${k2} is out of range`);
  if (![0, 1, 2, 3, 4].includes(p.law) || p.law === 3 && p.fov > 180) fail("Unknown lens law");
}
function checkCalibration(c, room) {
  const valid = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
  if (!Array.isArray(c.anchors) || c.anchors.length > MAX_PINS || typeof c.warp !== "boolean" || !inRange(c.reach, [3, 45])) fail("Invalid calibration");
  for (const { p, q } of c.anchors) {
    if (!valid(p, 3) || !valid(q, 2) || Math.abs(p[0]) > room.W + 1e-3 || p[1] < 0 || p[1] > room.H + 1e-3 || p[2] > 0 || p[2] < -room.D - 1e-3 || q[0] < 0 || q[0] > 16 / 9 || q[1] < 0 || q[1] > 1) fail("A pin lies outside the room or raster");
  }
}
function applyProfile(state, input, geom = TWIN, { only = false, keepLens = false } = {}) {
  const j = structuredClone(input);
  const room = roomOf(geom);
  if (only) {
    if (!j?.calibration || !["arc-f9-calibration-1", "arc-f9-2"].includes(j.format)) fail("Not a calibration file");
    j.format = "arc-f9-2";
    j.audience = { ...state.audience };
    if (![0, 1, 2].includes(j.calibration.density ?? 0)) fail("Invalid handle density");
  }
  if (!["arc-f9-1", "arc-f9-2"].includes(j?.format)) fail("Not an ARC F9 profile");
  if (!Array.isArray(j.raster) || ![1920, 3840].includes(j.raster[0]) || j.raster[1] !== j.raster[0] * 9 / 16) fail("Unsupported raster");
  if (!j.room || ["width", "height", "depth"].some((k2) => !near(j.room[k2], geom[k2]))) fail("This profile was made for a different room");
  if (j.format === "arc-f9-1") {
    Object.assign(j.correction, geom.body ?? TWIN.body);
    Object.assign(j.virtualMount, geom.body ?? TWIN.body);
    j.linked = false;
    j.rearSpill = false;
  }
  if (typeof j.linked !== "boolean" || typeof j.rearSpill !== "boolean") fail("Invalid link settings");
  if (keepLens) {
    Object.assign(j.correction, opticsOnly(state.correction));
    Object.assign(j.virtualMount, opticsOnly(state.mount));
  }
  checkLens(j.correction);
  checkLens(j.virtualMount);
  const grid = j.grid === void 0 ? { ...GRID_DEFAULTS } : j.grid;
  if (!validGrid(grid)) fail("Invalid grid");
  if (!j.audience || Object.entries(AUDIENCE_RANGES).some(([k2, r]) => !inRange(j.audience[k2], r))) fail("Invalid audience position");
  const c = j.calibration ?? { anchors: [], reach: 16, warp: true };
  checkCalibration(c, room);
  const display = only ? null : j.display;
  if (display && (![0, 1, 2, 3].includes(display.finish) || ![0, 1, 2, 3, 4].includes(display.send) || !inRange(display.ambient, [0, 100]) || ["hardware", "mt", "mc", "mg", "plain"].some((k2) => typeof display[k2] !== "boolean"))) fail("Invalid display settings");
  const w = only ? null : j.walls;
  if (w && (![0, 1, 2].includes(w.mode) || !Number.isFinite(w.shift) || !Array.isArray(w.boxes) || w.boxes.length !== 4 || w.boxes.some((b, i) => !Array.isArray(b) || b.length !== 4 || !b.every(Number.isFinite) || b[0] < 0 || b[1] < 0 || b[2] <= 0 || b[3] <= 0 || b[0] + b[2] > wallWidth(i, geom) + 1e-3 || b[1] + b[3] > geom.height + 1e-3) || !Array.isArray(w.names) || w.names.length !== 4 || w.names.some((n) => typeof n !== "string"))) fail("Invalid wall layout");
  const next = structuredClone(state);
  next.correction = { ...next.correction, ...j.correction };
  next.mount = { ...next.mount, ...j.virtualMount };
  next.audience = { ...j.audience };
  next.grid = { ...grid };
  next.linked = j.linked;
  next.rearSpill = j.rearSpill;
  next.raster = j.raster[0];
  next.calibration = {
    anchors: structuredClone(c.anchors),
    reach: c.reach,
    warp: c.warp,
    density: c.density ?? 0,
    selected: Number.isInteger(c.selectedIndex) ? c.anchors[c.selectedIndex]?.p ?? null : null
  };
  if (display) {
    Object.assign(next.display, {
      finish: display.finish,
      send: Math.max(0, display.send - 1),
      look: [0, 1, 2, 3].includes(display.look) ? display.look : 0,
      bloom: Number.isFinite(display.bloom) ? display.bloom : 85,
      edges: inRange(display.edges, [0, 100]) ? display.edges : 100,
      studioLight: display.studioLight !== false,
      ambient: display.ambient,
      hardware: display.hardware,
      plain: display.plain
    });
    Object.assign(next.layers.monitor, { twin: display.mt, content: display.mc, grid: display.mg, edges: display.monitorEdges === true });
    next.layers.projector.edges = display.sendEdges === true;
  }
  if (w) {
    next.walls = {
      ...next.walls,
      mode: w.mode,
      shift: w.shift,
      boxes: structuredClone(w.boxes),
      names: [...w.names],
      urls: next.walls.urls.map((u, i) => next.walls.names[i] === w.names[i] ? u : "")
    };
  }
  return next;
}
var lensFile = (state) => ({ format: "arc-f9-lens-1", correction: opticsOnly(state.correction) });
function readLens(data) {
  if (!["arc-f9-lens-1", "arc-f9-calibration-1", "arc-f9-2", "arc-f9-1"].includes(data?.format) || !data.correction) fail("Not a lens file");
  const next = opticsOnly(data.correction);
  if (data.format !== "arc-f9-lens-1" && next.law !== 4) for (const k2 of ["b1", "b2", "b3"]) next[k2] ??= 0;
  if (![0, 1, 2, 3, 4].includes(next.law) || next.law === 3 && next.fov > 180) fail("Unknown lens law");
  for (const k2 of LENS_KEYS.slice(1)) if (!inRange(next[k2], RANGES[k2])) fail(`Lens value ${k2} is out of range`);
  return next;
}
function applyLens(state, optics) {
  const next = structuredClone(state);
  Object.assign(next.correction, optics);
  if (next.linked) Object.assign(next.mount, next.correction);
  return next;
}

// src/dance/ensemble.js
import * as T from "three";

// src/dance/catalog.js
var restL = [0.28, 0.92, 0.12];
var restR = [-0.28, 0.92, 0.12];
var k = (at, left, right, body = [0, 0, 0]) => ({ at, left, right, body });
var catalog = [
  {
    id: "line",
    name: "Hold a line",
    family: "Lines",
    source: 111,
    uri: "/lectures/lines/point-point-line/#imagining-lines",
    at: 6,
    time: 5.2,
    lead: "l",
    travel: [0, 0],
    energy: 0.23,
    note: "Establish a line between the hands. Carry it without changing its length.",
    keys: [
      k(0, [0.36, 1.39, 0.39], [-0.3, 1.39, 0.39]),
      k(0.3, [0.36, 1.56, 0.38], [-0.3, 1.56, 0.38], [0.04, 0, -0.04]),
      k(0.63, [0.49, 1.45, 0.25], [-0.17, 1.45, 0.25], [0.08, 0.22, -0.1]),
      k(1, [0.56, 1.28, 0.3], [-0.1, 1.28, 0.3], [0.1, 0.28, -0.12])
    ]
  },
  {
    id: "fold",
    name: "Fold the line",
    family: "Lines",
    source: 114,
    uri: "/lectures/lines/point-point-line/#folding",
    at: 7,
    time: 4.1,
    lead: "l",
    travel: [0, 0],
    energy: 0.36,
    note: "Fold one end through the elbow, then extend the new edge.",
    keys: [
      k(0, [0.57, 1.37, 0.2], [-0.22, 1.18, 0.33]),
      k(0.31, [0.14, 1.41, 0.43], [-0.23, 1.18, 0.33], [0.12, 0.25, 0]),
      k(0.53, [-0.08, 1.26, 0.36], [-0.28, 1.16, 0.35], [0.18, 0.18, 0.06]),
      k(1, [0.45, 1.53, 0.4], [-0.38, 1.05, 0.24], [-0.05, -0.18, -0.1])
    ]
  },
  {
    id: "shear",
    name: "Parallel shear",
    family: "Lines",
    source: 124,
    uri: "/lectures/lines/complex-operations/#parallel-shear",
    at: 9,
    time: 5.4,
    lead: "l",
    travel: [0.42, 0.06],
    energy: 0.58,
    note: "Keep two forearm lines parallel as the body shifts diagonally.",
    keys: [
      k(0, [0.34, 1.6, 0.3], [-0.34, 1.6, 0.3]),
      k(0.35, [0.51, 1.46, 0.32], [-0.17, 1.46, 0.32], [0.02, 0.22, -0.22]),
      k(0.7, [0.28, 1.23, 0.45], [-0.4, 1.23, 0.45], [0.28, -0.12, 0.1]),
      k(1, [0.28, 1.42, 0.37], [-0.4, 1.42, 0.37], [0.1, -0.18, 0.07])
    ]
  },
  {
    id: "drop",
    name: "Drop a point",
    family: "Lines",
    source: 117,
    uri: "/lectures/lines/point-point-line/#dropping-points",
    at: 47,
    time: 5.8,
    lead: "l",
    travel: [0.25, 0.22],
    energy: 0.62,
    note: "Let the hand initiate a descent. Let the pelvis and gaze follow.",
    keys: [
      k(0, [0.49, 1.55, 0.36], restR),
      k(0.27, [0.53, 1.12, 0.43], [-0.26, 1.13, 0.25], [0.24, 0.2, -0.11]),
      k(0.63, [0.25, 0.36, 0.56], [-0.27, 0.65, 0.37], [0.7, 0.22, -0.14]),
      k(1, [0.19, 0.58, 0.43], [-0.29, 0.93, 0.36], [0.49, 0.08, -0.1])
    ]
  },
  {
    id: "avoid",
    name: "Avoid the line",
    family: "Lines",
    source: 141,
    uri: "/lectures/lines/avoidance/#lines",
    at: 24,
    time: 5.6,
    lead: "l",
    travel: [0.62, 0.12],
    energy: 0.66,
    note: "Describe an arc around an imagined line, then pass it with a sidestep.",
    keys: [
      k(0, [0.34, 1.51, 0.36], [-0.27, 1.05, 0.31]),
      k(0.3, [0.55, 1.6, 0.21], [-0.1, 1.4, 0.49], [0.16, 0.36, -0.17]),
      k(0.62, [0.48, 1.12, 0.47], [-0.19, 0.9, 0.43], [0.43, 0.38, -0.19]),
      k(1, [0.1, 1.4, 0.5], [-0.55, 1.34, 0.14], [0.11, -0.25, 0.1])
    ]
  },
  {
    id: "arc",
    name: "Arc and axis",
    family: "Writing",
    source: 216,
    uri: "/lectures/writing/rotating-inscription/#arc-and-axis",
    at: 23,
    time: 5.3,
    lead: "l",
    travel: [0.25, -0.25],
    energy: 0.59,
    note: "Trace an upward arc with the wrist while the opposite knee changes the axis.",
    keys: [
      k(0, [0.14, 1.01, 0.33], [-0.36, 1.24, 0.26]),
      k(0.26, [0.6, 1.22, 0.3], [-0.22, 1.02, 0.35], [0.08, 0.27, -0.23]),
      k(0.56, [0.42, 1.72, 0.35], [-0.16, 1.23, 0.45], [-0.05, 0.36, -0.13]),
      k(1, [0.1, 1.63, 0.43], [-0.43, 1.34, 0.26], [0.04, -0.32, 0.12])
    ]
  },
  {
    id: "circle",
    name: "Write an O",
    family: "Writing",
    source: 226,
    uri: "/lectures/writing/u-ing-and-o-ing/#o-ing",
    at: 18,
    time: 4.7,
    lead: "l",
    travel: [0, 0],
    energy: 0.49,
    note: "Use the shoulder as an axis. Let the torso carry the hand around it.",
    keys: [
      k(0, [0.22, 1.29, 0.47], [-0.38, 1.05, 0.23]),
      k(0.24, [0.35, 1.67, 0.32], [-0.36, 1.09, 0.24], [-0.12, 0.1, -0.06]),
      k(0.49, [0.6, 1.45, 0.19], [-0.22, 1.2, 0.38], [0.06, 0.34, -0.12]),
      k(0.75, [0.43, 1.01, 0.34], [-0.22, 1.3, 0.4], [0.24, 0.16, -0.1]),
      k(1, [0.12, 1.25, 0.49], [-0.38, 1.05, 0.23], [0.08, -0.16, 0.04])
    ]
  },
  {
    id: "inscribe",
    name: "Shift the inscription",
    family: "Writing",
    source: 211,
    uri: "/lectures/writing/rotating-inscription/#rotating-inscription",
    at: 31,
    time: 5.7,
    lead: "l",
    travel: [0.42, 0.12],
    energy: 0.6,
    note: "Begin writing with the hand. Transfer the curve to the elbow and chest.",
    keys: [
      k(0, [0.38, 1.6, 0.29], [-0.21, 1.1, 0.4]),
      k(0.23, [0.54, 1.37, 0.37], [-0.19, 1.25, 0.45], [0.06, 0.32, -0.1]),
      k(0.52, [0.22, 1.29, 0.42], [-0.44, 1.5, 0.3], [0.19, -0.36, 0.13]),
      k(0.76, [0.33, 1.17, 0.37], [-0.49, 1.34, 0.37], [0.27, -0.45, 0.16]),
      k(1, [0.14, 1.37, 0.33], [-0.3, 1.22, 0.43], [0.06, -0.13, 0.02])
    ]
  },
  {
    id: "reorient",
    name: "Turn the surface",
    family: "Reorganizing",
    source: 313,
    uri: "/lectures/reorganizing/spatial-reorientation/#floor-reorientation",
    at: 19,
    time: 6.4,
    lead: "l",
    travel: [0.6, 0.24],
    turn: 0.87,
    energy: 0.71,
    note: "Carry the hand-to-knee relationship through a turn and a change of level.",
    keys: [
      k(0, [0.21, 1.2, 0.42], [-0.25, 1.2, 0.42]),
      k(0.32, [0.25, 1.05, 0.45], [-0.24, 1.04, 0.45], [0.3, 0.35, 0]),
      k(0.64, [0.26, 0.82, 0.45], [-0.18, 0.83, 0.45], [0.45, 0.48, -0.12]),
      k(1, [0.34, 1.26, 0.35], [-0.33, 1.25, 0.35], [0.04, 0.15, -0.05])
    ]
  },
  {
    id: "compress",
    name: "Compress the phrase",
    family: "Reorganizing",
    source: 331,
    uri: "/lectures/reorganizing/compression/#spatial-compression",
    at: 18,
    time: 4.2,
    lead: "l",
    travel: [0, 0],
    energy: 0.24,
    note: "Reduce the previous reach to a small vector close to the sternum.",
    keys: [
      k(0, [0.38, 1.33, 0.37], [-0.4, 1.13, 0.22]),
      k(0.29, [0.2, 1.38, 0.4], [-0.22, 1.15, 0.3], [0.12, -0.16, 0]),
      k(0.65, [0.05, 1.29, 0.38], [-0.17, 1.15, 0.32], [0.2, 0.22, -0.05]),
      k(1, [0.14, 1.26, 0.42], [-0.15, 1.19, 0.37], [0.17, 0.14, -0.06])
    ]
  },
  {
    id: "amplify",
    name: "Amplify an edge",
    family: "Reorganizing",
    source: 334,
    uri: "/lectures/reorganizing/compression/#amplification",
    at: 17,
    time: 5.9,
    lead: "l",
    travel: [0.5, -0.16],
    turn: 0.45,
    energy: 0.8,
    note: "Repeat a small fold on a greater scale. Carry the second extension above the head.",
    keys: [
      k(0, [0.13, 1.36, 0.35], [-0.18, 1.17, 0.34]),
      k(0.21, [0.29, 1.48, 0.38], [-0.24, 1.2, 0.34], [0.08, 0.09, -0.05]),
      k(0.43, [0.12, 1.32, 0.36], [-0.13, 1.2, 0.4], [0.19, -0.19, 0.04]),
      k(0.77, [0.36, 1.84, 0.21], [-0.47, 1.28, 0.22], [-0.16, 0.35, -0.15]),
      k(1, [0.35, 1.65, 0.34], [-0.38, 1.15, 0.45], [-0.08, 0.21, -0.1])
    ]
  },
  {
    id: "surface",
    name: "Follow the surface",
    family: "Additions",
    source: 422,
    uri: "/lectures/additions/cz/#with-trajectory",
    at: 19,
    time: 5.6,
    lead: "l",
    travel: [0.24, 0.12],
    energy: 0.41,
    note: "Draw a path along the surface of the torso and let the rib cage yield to it.",
    keys: [
      k(0, [0.42, 1.45, 0.3], restR),
      k(0.28, [0.15, 1.53, 0.31], [-0.34, 1.08, 0.3], [0.04, 0.3, -0.1]),
      k(0.65, [-0.14, 1.22, 0.37], [-0.38, 1.22, 0.38], [0.34, -0.25, 0.16]),
      k(1, [0.27, 0.99, 0.38], [-0.31, 1.1, 0.39], [0.2, 0.13, -0.03])
    ]
  }
];
var resting = { left: restL, right: restR, body: [0, 0, 0] };

// src/dance/score.js
var mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
var ease = (t) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};
var mirrorPoint = (p) => [-p[0], p[1], p[2]];
var distance = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
var horizontal = (x, z, yaw) => [x * Math.cos(yaw) + z * Math.sin(yaw), z * Math.cos(yaw) - x * Math.sin(yaw)];
var families = ["Lines", "Writing", "Reorganizing", "Additions"];
var descent = { drop: 0.26, avoid: 0.17, reorient: 0.29 };
function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = Math.imul(state, 1664525) + 1013904223 >>> 0;
    return state / 2 ** 32;
  };
}
function variation(phrase, mirror, scale, reverse) {
  const keys = reverse ? [...phrase.keys].reverse().map((key) => ({ ...key, at: 1 - key.at })) : phrase.keys;
  return keys.map((key) => {
    const left = mirror ? mirrorPoint(key.right) : key.left;
    const right = mirror ? mirrorPoint(key.left) : key.right;
    return {
      ...key,
      left: mix(resting.left, left, scale),
      right: mix(resting.right, right, scale),
      body: mix(resting.body, mirror ? [key.body[0], -key.body[1], -key.body[2]] : key.body, scale)
    };
  });
}
function createBeat(phrase, previous, random, mirror, scale, reverse, reason, index) {
  const from = previous?.end ?? [0, 0], yaw = previous?.endYaw ?? -0.32;
  const travel = horizontal((mirror ? -1 : 1) * phrase.travel[0] * scale, phrase.travel[1] * scale, yaw);
  const end = from.map((value, i) => Math.max(-1.65, Math.min(1.65, value + travel[i])));
  const endYaw = yaw + (phrase.turn ?? 0) * (mirror ? -1 : 1);
  const previousKeys = previous?.keys.at(-1) ?? resting;
  return {
    phrase,
    mirror,
    scale,
    reverse,
    reason,
    index,
    from,
    end,
    yaw,
    endYaw,
    keys: variation(phrase, mirror, scale, reverse),
    duration: phrase.time * (0.88 + random() * 0.26),
    previousKeys,
    previousLevel: (descent[previous?.phrase.id] ?? 0) * Math.max(0, previousKeys.body[0])
  };
}
var close = {
  id: "close",
  name: "Leave the line",
  family: "Coda",
  time: 5.1,
  travel: [0, 0],
  energy: 0,
  lead: "l",
  note: "Let the geometry disappear into the standing body.",
  keys: [{ at: 0, ...resting }, { at: 1, ...resting }]
};
function improvise(seed, count = 17, pool = catalog) {
  const random = randomFrom(seed), beats = [];
  for (let i = 0; i < count; i++) {
    const last = beats.at(-1), history = beats.slice(-4), novelFamily = families[Math.floor(random() * families.length)];
    const wanted = i < 3 ? 0.3 : i < count - 4 ? 0.67 : 0.32;
    const fresh = pool.filter((p) => !history.slice(-2).some((beat) => beat.phrase === p));
    const candidates = (fresh.length ? fresh : pool).flatMap((phrase) => [false, true].map((mirror) => {
      const reverse = i > 2 && phrase.family === "Writing" && random() < 0.18;
      const scale = (i >= count - 4 ? 0.79 : 1) * (0.87 + random() * 0.19);
      const start = variation(phrase, mirror, scale, reverse)[0], prior = last?.keys.at(-1) ?? resting;
      const continuity = distance(prior.left, start.left) + distance(prior.right, start.right);
      const centre = last?.end ?? [0, 0];
      const travel = horizontal((mirror ? -1 : 1) * phrase.travel[0], phrase.travel[1], last?.endYaw ?? -0.32);
      const territory = Math.hypot(centre[0] + travel[0], centre[1] + travel[1]);
      const repeat = history.filter((beat) => beat.phrase.family === phrase.family).length;
      const reason = reverse ? "Reverse the inscription" : territory < Math.hypot(...centre) - 0.2 ? "Recover the centre" : phrase.family === last?.phrase.family ? "Develop the geometry" : "Change the operation";
      const cost = continuity * 0.56 + Math.abs(wanted - phrase.energy) * 0.95 + repeat * 0.17 + Math.max(0, territory - 1.12) * 0.8 - (phrase.family === novelFamily ? 0.15 : 0) + random() * 0.47;
      return { phrase, mirror, scale, reverse, reason, cost };
    }));
    const chosen = candidates.reduce((a, b) => a.cost < b.cost ? a : b);
    beats.push(createBeat(chosen.phrase, last, random, chosen.mirror, chosen.scale, chosen.reverse, chosen.reason, i));
  }
  beats.push(createBeat(close, beats.at(-1), random, false, 1, false, "Release", beats.length));
  return beats;
}

// src/dance/ensemble.js
var V = T.Vector3;
var up = new V(0, 1, 0);
var maxTrail = 10;
var hz = 20;
var clips = [];
function setClips(stock) {
  clips = Object.values(stock);
}
var hasClips = () => clips.length > 0;
var colors = [6684639, 16746844, 11115263, 16307573, 4836095];
var mod = (a, n) => (a % n + n) % n;
function frame(index, time) {
  const clip = clips[index], f = mod(time * 30, clip.length), i = Math.floor(f);
  return clip[i].map((v, k2) => T.MathUtils.lerp(v, clip[(i + 1) % clip.length][k2], f - i));
}
function cast(width, depth, height, count, seed) {
  const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  const dancers = [], palette = Math.floor(random() * colors.length);
  for (let wall = 0; wall < 4; wall++) {
    const length = wall % 2 ? depth : width, n = wall % 2 ? Math.max(1, count - 1) : count;
    for (let i = 0; i < n; i++) {
      const beats = improvise(Math.floor(random() * 4294967296), 14);
      let duration = 0;
      for (const b of beats) {
        b.start = duration;
        duration += b.duration;
        b.clip = Math.floor(random() * clips.length);
      }
      const slot = length / n;
      dancers.push({
        beats,
        duration,
        slot,
        x: (wall % 2 ? width : 0) + (i + 0.5) * slot,
        y: wall >= 2 ? height : 0,
        height,
        offset: random() * duration,
        speed: 0.87 + 0.28 * random(),
        size: Math.min(slot / 2.16, 1.04 + random() * 0.19),
        side: random() > 0.5 ? 1 : -1,
        color: colors[(i + wall + palette) % colors.length],
        shape: 0.86 + 0.29 * random()
      });
    }
  }
  return dancers;
}
function pose(actor, t) {
  const time = mod(actor.offset + t * actor.speed, actor.duration);
  const beats = actor.beats, i = beats.findLastIndex((b2) => time >= b2.start), b = beats[i], dt = time - b.start;
  const prev = beats[mod(i - 1, beats.length)], w = ease(dt / 0.72);
  const cycle = t * actor.speed * 0.53 + actor.offset, from = frame(prev.clip, cycle), to = frame(b.clip, cycle);
  const p = Array.from({ length: 18 }, (_, j) => new V().fromArray(from, j * 3).lerp(new V().fromArray(to, j * 3), w));
  const a = actor.side * (0.78 + 0.41 * Math.sin(cycle * 0.83 + actor.offset));
  for (const v of p) v.applyAxisAngle(up, a);
  const low = Math.min(...p.map((v) => v.y));
  const top = Math.max(...p.map((v) => v.y)) + 0.21;
  const radius = Math.max(...p.map((v) => Math.abs(v.x))) + 0.16;
  const s = Math.min(actor.size, (actor.slot / 2 - 0.08) / radius, (actor.height - 0.1) / (top - low));
  const dx = (actor.slot / 2 - radius * s - 0.06) * 0.81 * Math.sin(cycle * 0.95 + actor.offset);
  for (const v of p) v.set(actor.x + dx + v.x * s, actor.y + 0.06 + (v.y - low) * s, v.z * s);
  return { p, s };
}
function ensemble(width, depth, height) {
  const scene = new T.Scene(), camera = new T.OrthographicCamera(0, width + depth, 2 * height, 0, 0.1, 40);
  camera.position.z = 10;
  const geometry = new T.BufferGeometry();
  const capacity = 14 * 6 * (146 + maxTrail * hz * 4 + Math.ceil(maxTrail * hz / 8) * 32);
  const histories = /* @__PURE__ */ new WeakMap();
  function sample(actor, tick) {
    let history = histories.get(actor);
    if (!history) {
      history = [];
      histories.set(actor, history);
    }
    const slot = mod(tick, maxTrail * hz + 1);
    if (history[slot]?.tick !== tick) history[slot] = { tick, ...pose(actor, tick / hz) };
    return history[slot];
  }
  const positions = new T.BufferAttribute(new Float32Array(3 * capacity), 3).setUsage(T.DynamicDrawUsage);
  const tones = new T.BufferAttribute(new Float32Array(3 * positions.count), 3).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute("position", positions);
  geometry.setAttribute("color", tones);
  const material = new T.MeshBasicMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const ink = new T.Color();
  let index;
  function vertex(x, y) {
    positions.setXYZ(index, x, y, 0);
    tones.setXYZ(index++, ink.r, ink.g, ink.b);
  }
  function stroke(a, b, r, bow = 0, n = 1) {
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    if (len < 1e-4) return;
    const nx = -dy / len, ny = dx / len;
    let l, u, h2, v;
    for (let i = 0; i <= n; i++) {
      const t = i / n, arc = 4 * t * (1 - t), w = r * (n === 1 ? 1 : 0.22 + 0.78 * arc);
      const x = a.x + t * dx + nx * bow * arc, y = a.y + t * dy + ny * bow * arc;
      const X = nx * w, Y = ny * w;
      if (i) {
        vertex(l, u);
        vertex(h2, v);
        vertex(x + X, y + Y);
        vertex(h2, v);
        vertex(x - X, y - Y);
        vertex(x + X, y + Y);
      }
      l = x + X;
      u = y + Y;
      h2 = x - X;
      v = y - Y;
    }
  }
  const bones = [[0, 1], [1, 3], [4, 7], [10, 14], [4, 5], [5, 6], [7, 8], [8, 9], [10, 11], [11, 12], [12, 13], [14, 15], [15, 16], [16, 17]];
  function render(actors, time, seconds) {
    index = 0;
    const steps = Math.round(Math.min(seconds, maxTrail) * hz);
    for (const actor of actors) {
      let prior;
      for (let e = 0; e <= steps; e++) {
        const { p, s } = e ? sample(actor, Math.ceil(time * hz) - e) : pose(actor, time);
        const age = e / (steps + 1), fade = (1 - age) ** 1.4;
        if (prior) {
          ink.set(actor.color).offsetHSL(age * 0.2, 0, 0.06).multiplyScalar(0.65 * fade);
          for (const j of [6, 9, 12, 16]) stroke(prior[j], p[j], s * (j < 10 ? 9e-3 : 5e-3));
        }
        prior = p;
        if (e % 8) continue;
        ink.set(actor.color).offsetHSL(0.2 * age, 0, e ? 0 : 0.16).multiplyScalar(e ? 0.14 * fade : 1);
        for (const [i, j] of bones) {
          const r = s * (e ? 55e-4 : i === 0 ? 0.017 : 0.01);
          stroke(p[i], p[j], r, (i % 2 ? 1 : -1) * 0.012 * s, e ? 1 : 4);
        }
        const tilt = Math.atan2(p[3].x - p[2].x, p[3].y - p[2].y) * 0.55;
        let last;
        for (let k2 = 0; k2 <= 18; k2++) {
          const t = k2 * 0.375 - 0.9, x = 0.081 * actor.shape * Math.cos(t), y = 0.06 + 0.111 * Math.sin(t);
          const q = { x: p[3].x + s * (x * Math.cos(tilt) + y * Math.sin(tilt)), y: p[3].y + s * (y * Math.cos(tilt) - x * Math.sin(tilt)) };
          if (last) stroke(last, q, s * (e ? 4e-3 : 8e-3 + 3e-3 * Math.cos(t)));
          last = q;
        }
        if (!e) {
          ink.set(actor.color).multiplyScalar(0.58);
          for (const [i, j] of [[10, 4], [14, 7], ...bones.slice(4)]) {
            stroke(p[i], p[j], s * 6e-3, (i === 10 ? 1 : i === 14 ? -1 : i % 2 ? 1 : -1) * s * (j === 4 || j === 7 ? 0.067 : j === 13 || j === 17 ? 9e-3 : 0.031), 6);
          }
        }
      }
    }
    geometry.setDrawRange(0, index);
    for (const attr of [positions, tones]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, index * 3);
      attr.needsUpdate = true;
    }
  }
  return { scene, camera, render };
}

// src/studio.js
var TWIN_VERTEX = "varying vec3 world;varying vec2 tex;void main(){tex=uv;world=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);}";
var QUAD_VERTEX = "varying vec2 st; void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}";
var COPY_FRAGMENT = "varying vec2 st; uniform sampler2D img;void main(){gl_FragColor=texture2D(img,st);\n#include <colorspace_fragment>\n}";
var gamma = new Uint8ClampedArray(256);
for (let i = 0; i < 256; i++) gamma[i] = 255 * (i / 255 <= 31308e-7 ? 12.92 * i / 255 : 1.055 * (i / 255) ** (1 / 2.4) - 0.055);
var Studio = class {
  // THREE and the loaders come from the host so the add-on shares its
  // three.js. assets: base URL of twin.glb, atlas.png, stone.jpg, steps.json.
  constructor({ THREE, GLTFLoader: GLTFLoader2, OrbitControls: OrbitControls2, EXRExporter: EXRExporter2, assets, notify = () => {
  } }) {
    Object.assign(this, { THREE, GLTFLoader: GLTFLoader2, OrbitControls: OrbitControls2, EXRExporter: EXRExporter2, assets, notify });
    this.geom = { ...TWIN };
    this.state = null;
    this.paused = false;
    this.elapsed = 0;
    this.scoreTime = 0;
    this.content = null;
    this.excluded = /* @__PURE__ */ new Set();
    this.media = null;
    this.films = [null, null, null, null];
    this.calibration = { points: [], weights: [], fold: false, rms: 0, outside: false };
    this.editing = false;
    this.ready = this.init();
  }
  asset(name) {
    return new URL(name, this.assets).href;
  }
  async init() {
    const { THREE: T2 } = this;
    const V2 = T2.Vector3, val = (value) => ({ value });
    const canvas = this.canvas = document.createElement("canvas");
    const renderer = this.renderer = new T2.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    if (!renderer.capabilities.isWebGL2) throw new Error("ARC F9 needs WebGL 2");
    const twinBytes = await fetch(this.asset("twin.glb")).then((r) => {
      if (!r.ok) throw new Error(`Twin download failed (${r.status})`);
      return r.arrayBuffer();
    });
    const root = (await new this.GLTFLoader().parseAsync(twinBytes, "")).scene;
    const meshes = root.children.filter((o) => o.isMesh && !o.name.startsWith("Skirting"));
    const part = (n) => meshes.find((o) => o.name.startsWith(n)), bounds = (o) => new T2.Box3().setFromObject(o, true);
    if (meshes.length !== 6) throw new Error("Unexpected twin surface layout");
    const floor = bounds(part("Floor")), H = bounds(part("Ceiling")).max.y - floor.min.y;
    const D = floor.max.x - floor.min.x, W = (floor.max.z - floor.min.z) / 2;
    root.rotation.y = Math.PI / 2;
    root.position.set(-(floor.min.z + W), -floor.min.y, floor.min.x);
    root.updateMatrixWorld(true);
    const lens = root.children.flatMap((x) => x.children).find((o) => o.name.includes("convex"));
    const glass = bounds(lens), tip = glass.getCenter(new V2());
    tip.z = glass.min.z;
    const assembly = lens.parent, body = assembly.getWorldPosition(new V2());
    const body0 = { bx: +body.x.toFixed(4), bh: +body.y.toFixed(4), bd: +(-body.z).toFixed(4) };
    this.geom = { width: 2 * W, height: H, depth: D, lensTip: tip.toArray(), body: body0 };
    const opticsParts = assembly.children.filter((o) => o.name.startsWith("Lens")).map((o) => [o, o.position.clone()]);
    this.positionRig = (p) => {
      assembly.position.copy(root.worldToLocal(new V2(p.bx, p.bh, -p.bd)));
      assembly.updateMatrixWorld(true);
      const delta = new V2(p.x - tip.x - (p.bx - body.x), p.height - tip.y - (p.bh - body.y), -p.depth - tip.z - (-p.bd - body.z)).applyQuaternion(root.quaternion.clone().invert());
      for (const [o, start] of opticsParts) o.position.copy(start).add(delta);
    };
    Object.assign(this, { root, meshes, assembly, W, H, D });
    const scene = this.scene = new T2.Scene();
    scene.add(root, new T2.HemisphereLight(16777215, 11253977, 2.2));
    const key = new T2.DirectionalLight(16777215, 2);
    key.position.set(3, 6, -4);
    scene.add(key);
    const cubeTarget = new T2.WebGLCubeRenderTarget(1024, { minFilter: T2.LinearFilter });
    this.cube = new T2.CubeCamera(0.02, 100, cubeTarget);
    for (const name of ["Door", "Side", "Front", "Rear", "Ceiling"]) {
      const mat = part(name).material, src = mat.map, im = src.image;
      const c = document.createElement("canvas");
      c.width = im.width;
      c.height = im.height;
      const g = c.getContext("2d");
      g.drawImage(im, 0, 0);
      const bytes = g.getImageData(0, 0, c.width, c.height).data;
      const threshold = name === "Ceiling" ? 214 : 224;
      for (let i = 0; i < bytes.length; i += 4) bytes[i + 3] = Math.max(0, threshold - bytes[i]) * (name === "Ceiling" ? 6 : 11);
      const t = new T2.DataTexture(new Uint8Array(bytes.buffer), c.width, c.height);
      t.colorSpace = src.colorSpace;
      t.flipY = false;
      t.generateMipmaps = true;
      t.minFilter = T2.LinearMipmapLinearFilter;
      t.magFilter = T2.LinearFilter;
      t.needsUpdate = true;
      mat.map = t;
      src.dispose();
    }
    const tex = (n) => val(part(n).material.map);
    const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const finish = async (name) => {
      const t = await new T2.TextureLoader().loadAsync(this.asset(name));
      t.flipY = false;
      t.colorSpace = T2.SRGBColorSpace;
      t.anisotropy = anisotropy;
      return t;
    };
    const [atlas, stone] = await Promise.all([finish("atlas.png"), finish("stone.jpg")]);
    const room = val(new V2(W, H, D)), viewer = this.viewer = val(new V2());
    const rig = () => ({ room, curve: val(new V2()), spill: val(true), origin: val(new V2()), basis: val(new T2.Matrix3()), center: val(new T2.Vector2()), diameter: val(0), halfFov: val(0), law: val(0) });
    const U = this.U = {
      roomFit: val(false),
      staged: val(false),
      exhibit: val(0),
      subject: val(new V2()),
      ...rig(),
      edgeLook: val(1),
      glowPower: val(0.85),
      edgeOpacity: val(1),
      sendEdges: val(false),
      twinStyle: val(0),
      atlasTex: val(atlas),
      stoneTex: val(stone),
      floorTex: tex("Floor"),
      pinCount: val(0),
      pins: val(Array.from({ length: 32 }, () => new T2.Vector4())),
      falloff: val(1),
      targetPin: val(new T2.Vector2(-1, -1)),
      wallMode: val(0),
      wrapShift: val(0),
      boxes: val(Array.from({ length: 4 }, () => new T2.Vector4())),
      film0: val(null),
      film1: val(null),
      film2: val(null),
      film3: val(null),
      pitchGrid: val(new V2()),
      originGrid: val(new V2()),
      pen: val(new T2.Vector4()),
      gridColor: val(0),
      gridLevel: val(1),
      resolution: val(new T2.Vector2(1920, 1080)),
      samples: val(1),
      eye: viewer,
      wallL: tex("Door"),
      wallR: tex("Side"),
      wallF: tex("Front"),
      wallB: tex("Rear"),
      ceilingTex: tex("Ceiling"),
      architecture: val(false),
      content: val(true),
      sceneCube: val(cubeTarget.texture),
      xyz: val(false),
      led: val(false),
      guides: val(true),
      clock: val(0),
      panBasis: val(new T2.Matrix3()),
      isMovie: val(false),
      flatMedia: val(false),
      mediaRatio: val(2),
      pano: val(null),
      source: val(0)
    };
    const rt = this.rt = new T2.WebGLRenderTarget(1920, 1080);
    this.rear = new T2.WebGLRenderTarget(1536, Math.round(1536 * H / (2 * W)));
    this.setupRT = new T2.WebGLRenderTarget(1920, 1080);
    const M = this.M = {
      ...U,
      sendEdges: val(false),
      monitorEdges: val(false),
      studioLight: val(true),
      finishMode: val(0),
      ambientLevel: val(0.2),
      ...rig(),
      preview: val(1),
      architecture: val(false),
      guides: val(true),
      content: val(true),
      eye: viewer,
      feed: val(rt.texture),
      rear: val(this.rear.texture),
      projectedTwin: val(false),
      plain: val(false),
      showLED: val(false)
    };
    for (const o of meshes) {
      const paint = o.material.map;
      if (paint) paint.anisotropy = anisotropy;
      o.material = new T2.ShaderMaterial({
        uniforms: { ...M, paint: val(paint), hasPaint: val(!!paint), isRear: val(o.name.startsWith("Rear")) },
        vertexShader: TWIN_VERTEX,
        fragmentShader: optics_default + output_default + surface_default
      });
    }
    for (const o of root.children) if (o.name.startsWith("Skirting")) o.visible = false;
    this.quadScene = new T2.Scene();
    this.quadCam = new T2.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.project = new T2.ShaderMaterial({ vertexShader: QUAD_VERTEX, fragmentShader: optics_default + output_default + raster_default, uniforms: U });
    this.copy = new T2.ShaderMaterial({ vertexShader: QUAD_VERTEX, fragmentShader: COPY_FRAGMENT, uniforms: { img: val(rt.texture) } });
    this.quad = new T2.Mesh(new T2.PlaneGeometry(2, 2), this.project);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    this.stageTarget = new T2.WebGLRenderTarget(3072, Math.round(3072 * 2 * H / (2 * W + D)));
    this.objectTarget = new T2.WebGLRenderTarget(2048, Math.round(2048 * H / (2 * W)));
    this.front = new T2.OrthographicCamera(-W, W, H, 0, 0.01, 100);
    this.front.position.z = 20;
    this.dance = ensemble(2 * W, D, H);
    this.camera = new T2.PerspectiveCamera(42, 1, 0.025, 150);
    this.probeRay = new T2.Raycaster();
    return this;
  }
  get room() {
    return { W: this.W, H: this.H, D: this.D };
  }
  // --- State → uniforms (the Studio's update()) ------------------------------
  apply(state) {
    const { THREE: T2, U, M } = this;
    const previous = this.state;
    this.state = state;
    const mount = state.linked ? state.correction : state.mount;
    const { display: d, layers: { projector: P, monitor: Mon } } = state;
    const grid = gridValues(state.grid, roomOf(this.geom));
    U.pitchGrid.value.fromArray(grid.pitch);
    U.originGrid.value.fromArray(grid.origin);
    U.pen.value.fromArray(grid.pen);
    U.gridColor.value = grid.color;
    U.gridLevel.value = grid.level;
    M.finishMode.value = d.finish;
    M.ambientLevel.value = d.ambient / 100;
    M.monitorEdges.value = Mon.edges;
    M.studioLight.value = d.studioLight;
    U.sendEdges.value = P.edges;
    U.edgeLook.value = d.look;
    U.glowPower.value = d.bloom / 100;
    U.edgeOpacity.value = (d.edges ?? 100) / 100;
    U.twinStyle.value = 1 + d.send;
    this.assembly.visible = d.hardware;
    U.roomFit.value = state.media.layout === 2;
    U.flatMedia.value = state.media.layout === 1;
    U.panBasis.value.setFromMatrix4(new T2.Matrix4().makeRotationFromEuler(new T2.Euler(-state.media.elevation * Math.PI / 180, state.media.azimuth * Math.PI / 180, 0, "XYZ")));
    this.positionRig(mount);
    U.spill.value = M.spill.value = state.rearSpill;
    this.sync(U, state.correction);
    this.sync(M, mount);
    this.viewer.value.set(state.audience.lateral, state.audience.level, -state.audience.forward);
    this.cube.position.copy(this.viewer.value);
    const source = SOURCES.indexOf(state.source);
    U.source.value = source;
    U.staged.value = state.source === "scene" && state.scene.wallStage;
    U.architecture.value = P.twin;
    U.content.value = P.content;
    U.guides.value = P.grid;
    M.architecture.value = false;
    M.guides.value = Mon.grid;
    M.content.value = Mon.content;
    M.projectedTwin.value = Mon.twin;
    M.plain.value = d.plain;
    M.showLED.value = d.led;
    M.preview.value = state.monitor.preview;
    U.samples.value = state.monitor.samples === 4 ? 4 : 1;
    const [w, h2] = rasterSize(state);
    if (this.rt.width !== w) {
      U.resolution.value.set(w, h2);
      this.rt.setSize(w, h2);
      this.setupRT.setSize(w, h2);
    }
    U.wallMode.value = state.walls.mode;
    U.wrapShift.value = state.walls.shift / 360;
    state.walls.boxes.forEach((b, j) => U.boxes.value[j].set(...b));
    this.refreshPins();
    if (state.source === "unstill" && (!this.actors || previous?.unstill.seed !== state.unstill.seed || previous?.unstill.cast !== state.unstill.cast)) this.remix();
    return this;
  }
  sync(u, s) {
    const v = rigValues(s);
    u.curve.value.fromArray(v.curve);
    u.origin.value.fromArray(v.origin);
    u.center.value.fromArray(v.center);
    u.halfFov.value = v.halfFov;
    u.diameter.value = v.diameter;
    u.law.value = v.law;
    u.basis.value.fromArray(v.basis);
  }
  refreshPins() {
    const { U, state } = this;
    const result = this.calibration = calibrate(state, this.room, gridValues(state.grid, this.room), this.rt.height);
    U.falloff.value = falloffFor(state.calibration.reach);
    U.pinCount.value = result.weights.length;
    result.weights.forEach((v, i) => U.pins.value[i].set(...state.calibration.anchors[i].q, ...v));
    U.targetPin.value.set(-1, -1);
    if (this.editing) {
      const selected = result.points.find((r) => r.p.every((x, i) => Math.abs(x - (state.calibration.selected?.[i] ?? NaN)) < 1e-5)) || result.points[0];
      result.selected = selected?.p ?? null;
      if (selected) U.targetPin.value.set(...selected.q);
    }
    return result;
  }
  // --- Content ---------------------------------------------------------------
  async remix() {
    const { unstill } = this.state;
    if (!hasClips()) {
      this.loadingClips ??= fetch(this.asset("steps.json")).then((r) => r.json()).then(setClips);
      await this.loadingClips;
    }
    this.actors = cast(2 * this.W, this.D, this.H, unstill.cast, unstill.seed);
    this.scoreTime = 0;
  }
  // Open an image or movie for the media source. source is a URL or File.
  async loadMedia(source) {
    const { THREE: T2, U } = this;
    const url = typeof source === "string" ? source : URL.createObjectURL(source);
    const name = typeof source === "string" ? decodeURIComponent(source.split(/[?#]/)[0].split("/").pop()) : source.name;
    const isMovie = typeof source === "string" ? /\.(mp4|m4v|mov|webm)$/i.test(name) : source.type.startsWith("video") || /\.(mp4|m4v|mov|webm)$/i.test(name);
    let texture, video = null;
    if (isMovie) {
      video = document.createElement("video");
      video.loop = true;
      video.muted = true;
      video.playsInline = true;
      video.crossOrigin = "anonymous";
      await new Promise((res, rej) => {
        video.onloadeddata = res;
        video.onerror = () => rej(new Error("Unsupported movie"));
        video.src = url;
      });
      texture = new T2.VideoTexture(video);
    } else texture = await new T2.TextureLoader().loadAsync(url);
    texture.colorSpace = T2.SRGBColorSpace;
    texture.wrapS = T2.RepeatWrapping;
    this.releaseMedia();
    const ratio = video ? video.videoWidth / video.videoHeight : texture.image.width / texture.image.height;
    this.media = { texture, video, ratio, url, name, blob: url.startsWith("blob:") };
    U.pano.value = texture;
    U.isMovie.value = !!video;
    U.mediaRatio.value = ratio;
    this.playMedia();
    return this.media;
  }
  releaseMedia() {
    const m = this.media;
    if (!m) return;
    m.video?.pause();
    m.texture.dispose();
    if (m.blob) URL.revokeObjectURL(m.url);
    this.media = null;
    this.U.pano.value = null;
    this.U.isMovie.value = false;
  }
  playMedia() {
    const video = this.media?.video;
    if (!video) return;
    if (this.paused || this.state?.source !== "media" && this.state?.walls.mode !== 1) video.pause();
    else video.play().catch(() => this.notify("Press Play to start the movie"));
  }
  async loadWall(i, source) {
    const { THREE: T2, U } = this;
    const url = typeof source === "string" ? source : URL.createObjectURL(source);
    const name = typeof source === "string" ? decodeURIComponent(source.split(/[?#]/)[0].split("/").pop()) : source.name;
    const isMovie = typeof source === "string" ? /\.(mp4|m4v|mov|webm)$/i.test(name) : source.type.startsWith("video");
    let tex, video, ratio;
    if (isMovie) {
      video = document.createElement("video");
      video.muted = video.loop = video.playsInline = true;
      video.crossOrigin = "anonymous";
      await new Promise((ok, bad) => {
        video.onloadeddata = ok;
        video.onerror = bad;
        video.src = url;
      });
      tex = new T2.VideoTexture(video);
      ratio = video.videoWidth / video.videoHeight;
    } else {
      tex = await new T2.TextureLoader().loadAsync(url);
      ratio = tex.image.width / tex.image.height;
    }
    tex.colorSpace = T2.SRGBColorSpace;
    this.releaseWall(i);
    this.films[i] = { url, tex, video, ratio, name, blob: url.startsWith("blob:") };
    U["film" + i].value = tex;
    if (video && !this.paused) video.play().catch(() => {
    });
    return this.films[i];
  }
  releaseWall(i) {
    const f = this.films[i];
    if (f) {
      f.video?.pause();
      f.tex.dispose();
      if (f.blob) URL.revokeObjectURL(f.url);
    }
    this.films[i] = null;
    this.U["film" + i].value = null;
  }
  setPaused(paused) {
    this.paused = paused;
    this.playMedia();
    for (const f of this.films) if (f?.video) paused || this.state?.walls.mode !== 2 ? f.video.pause() : f.video.play().catch(() => {
    });
  }
  // Advance content time. dt in seconds.
  advance(dt) {
    if (this.paused) return;
    this.elapsed += dt;
    if (this.state?.source === "unstill") this.scoreTime += dt * this.state.unstill.tempo;
  }
  // Does the feed change over time?
  get animating() {
    const s = this.state;
    if (!s || this.paused) return false;
    return s.source === "flow" || s.source === "unstill" || s.source === "scene" || s.source === "media" && !!this.media?.video || s.walls.mode === 2 && this.films.some((f) => f?.video);
  }
  // Hide these objects (helpers the add-on put in the scene) from the content.
  renderContent(draw) {
    const hidden = [];
    for (const o of [...this.excluded, ...this.bodies()]) if (o.visible) {
      o.visible = false;
      hidden.push(o);
    }
    try {
      draw();
    } finally {
      for (const o of hidden) o.visible = true;
    }
  }
  // Objects marked userData.physical stand in the room, like visitors: the
  // twin draws them as solid things and the projector never sees them.
  bodies() {
    const list = [];
    this.content?.traverse((o) => {
      if (o.userData?.physical) list.push(o);
    });
    return list;
  }
  renderBodies(camera) {
    const content = this.content, bodies = this.bodies();
    if (!bodies.length) return;
    const keep = /* @__PURE__ */ new Set();
    for (const b of bodies) {
      b.traverse((o) => keep.add(o));
      b.traverseAncestors((o) => keep.add(o));
    }
    const hidden = [];
    content.traverse((o) => {
      if (!keep.has(o) && o.visible && (o.isMesh || o.isLine || o.isPoints || o.isSprite)) {
        o.visible = false;
        hidden.push(o);
      }
    });
    const { background } = content, autoClear = this.renderer.autoClear;
    content.background = null;
    this.renderer.autoClear = false;
    try {
      this.renderer.render(content, camera);
    } finally {
      content.background = background;
      this.renderer.autoClear = autoClear;
      for (const o of hidden) o.visible = true;
    }
  }
  // --- Rendering (the Studio's makeFeed and draw) ---------------------------
  makeFeed({ monitor = true } = {}) {
    const { renderer, U, M, state } = this;
    const { projector: P, monitor: Mon } = state.layers;
    U.film0.value = this.films[0]?.tex ?? null;
    if (state.source === "unstill" && U.wallMode.value === 0 && this.actors) {
      this.dance.render(this.actors, this.scoreTime, state.unstill.trail);
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(this.stageTarget);
      renderer.render(this.dance.scene, this.dance.camera);
      U.film0.value = this.stageTarget.texture;
    }
    if (state.source === "scene" && U.wallMode.value === 0 && this.content) {
      renderer.setClearColor(0, 0);
      const content = this.content;
      this.renderContent(() => {
        if (U.staged.value) {
          renderer.setRenderTarget(this.objectTarget);
          renderer.clear();
          renderer.render(content, this.front);
          U.film0.value = this.objectTarget.texture;
        } else this.cube.update(renderer, content);
      });
    }
    if (this.media?.video && !this.paused && this.media.video.readyState >= 2) U.pano.value.needsUpdate = true;
    if (U.wallMode.value === 2 && !this.paused) {
      for (const f of this.films) if (f?.video) f.tex.needsUpdate = true;
    }
    this.quad.material = this.project;
    U.clock.value = this.elapsed;
    renderer.setRenderTarget(this.rt);
    renderer.render(this.quadScene, this.quadCam);
    if (monitor) {
      const differs = P.edges || P.twin || P.content !== Mon.content || P.grid !== Mon.grid;
      M.feed.value = differs ? this.setupRT.texture : this.rt.texture;
      U.sendEdges.value = false;
      U.architecture.value = false;
      U.content.value = Mon.content;
      U.guides.value = Mon.grid;
      if (differs && !state.display.plain && M.preview.value === 0) {
        renderer.setRenderTarget(this.setupRT);
        renderer.render(this.quadScene, this.quadCam);
      }
      if (state.display.led) {
        U.led.value = true;
        renderer.setRenderTarget(this.rear);
        renderer.render(this.quadScene, this.quadCam);
        U.led.value = false;
      }
      U.sendEdges.value = P.edges;
      U.architecture.value = P.twin;
      U.content.value = P.content;
      U.guides.value = P.grid;
    }
    renderer.setRenderTarget(null);
  }
  // Size the drawing buffer in device pixels.
  ensureSize(width, height) {
    const size = this.renderer.getSize(new this.THREE.Vector2());
    if (size.x !== width || size.y !== height) this.renderer.setSize(width, height, false);
  }
  // Draw the finished feed into the bottom-left w × h of the canvas and
  // return the canvas rectangle in drawImage coordinates.
  drawFeed(w = this.rt.width, h2 = this.rt.height) {
    const { renderer } = this;
    this.quad.material = this.copy;
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h2);
    renderer.render(this.quadScene, this.quadCam);
    return [0, this.canvas.height - h2, w, h2];
  }
  // One editor frame: the feed, copies into each sink (2D canvases), then
  // the monitor view in the bottom-left view.w × view.h pixels.
  frame({ view = null, sinks = [], monitor = true } = {}) {
    const { renderer, rt } = this;
    const full = sinks.some((s) => s.full !== false);
    const fw = full ? rt.width : 640, fh = full ? rt.height : 360;
    this.ensureSize(Math.max(fw, view?.width ?? 0), Math.max(fh, view?.height ?? 0));
    renderer.setScissorTest(false);
    this.makeFeed({ monitor });
    renderer.setClearColor(0);
    renderer.clear();
    if (sinks.length) {
      const rect = this.drawFeed(fw, fh);
      for (const sink of sinks) sink.draw(this.canvas, ...rect);
    }
    if (view) {
      const cam = this.camera;
      if (cam.aspect !== view.width / view.height) {
        cam.aspect = view.width / view.height;
        cam.updateProjectionMatrix();
      }
      renderer.setViewport(0, 0, view.width, view.height);
      renderer.setClearColor(1053205);
      renderer.clear();
      renderer.render(this.scene, cam);
      if (this.state?.source === "scene") this.renderBodies(cam);
    }
  }
  // The feed alone, letterboxed into a width × height canvas: runtime output.
  present(width, height) {
    const { renderer } = this;
    this.ensureSize(width, height);
    this.makeFeed({ monitor: false });
    renderer.setClearColor(0);
    renderer.clear();
    const w = Math.min(width, height * 16 / 9), h2 = w * 9 / 16;
    this.quad.material = this.copy;
    renderer.setViewport((width - w) / 2, (height - h2) / 2, w, h2);
    renderer.render(this.quadScene, this.quadCam);
  }
  // --- Views -----------------------------------------------------------------
  // The Studio's camera presets: orbit, inside (audience), under (ceiling), back (rear).
  setView(id, controls) {
    const { camera: cam, THREE: T2 } = this;
    const { H, D } = this;
    controls.enabled = true;
    controls.reset();
    controls.enablePan = id !== "inside";
    controls.enableZoom = id !== "inside";
    cam.fov = id === "inside" ? 77 : 24;
    if (id === "inside") {
      const v = this.viewer.value;
      controls.target.copy(v).add(new T2.Vector3(0, 0, -1e-3));
      cam.position.copy(v);
      controls.rotateSpeed = -0.45;
    } else {
      controls.rotateSpeed = 0.64;
      controls.target.set(0, H / 2, -D / 2);
      cam.position.copy(controls.target).add(new T2.Vector3(id === "back" ? -0.53 : 0.61, id === "under" ? -0.75 : 0.52, id === "back" ? -0.85 : 0.85).normalize().multiplyScalar(18.5 / Math.min(1, cam.aspect / 1.57)));
    }
    controls.update();
    cam.updateProjectionMatrix();
  }
  // --- Exports ---------------------------------------------------------------
  toBlob(canvas, type = "image/png") {
    return new Promise((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error("Could not encode PNG")), type));
  }
  // The warped projector layers at the selected raster.
  async projectorPNG() {
    const { renderer, rt } = this;
    this.makeFeed({ monitor: false });
    const w = rt.width, h2 = rt.height, bytes = new Uint8Array(w * h2 * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, w, h2, bytes);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h2;
    const ctx = canvas.getContext("2d"), img = ctx.createImageData(w, h2);
    for (let y = 0; y < h2; y++) for (let x = 0; x < w * 4; x++) img.data[(h2 - 1 - y) * w * 4 + x] = gamma[bytes[y * w * 4 + x]];
    ctx.putImageData(img, 0, 0);
    return this.toBlob(canvas);
  }
  // The monitor view without the interface, width 1920 or 3840.
  async scenePNG(width) {
    const { renderer, THREE: T2, camera: cam } = this;
    const w = width, h2 = Math.round(w / cam.aspect);
    if (h2 > renderer.capabilities.maxTextureSize || w * h2 > 33554432) throw new Error("Choose a smaller width or widen the view");
    const target = new T2.WebGLRenderTarget(w, h2, { samples: Math.min(4, renderer.capabilities.maxSamples), colorSpace: T2.SRGBColorSpace });
    try {
      renderer.setScissorTest(false);
      this.makeFeed();
      renderer.setRenderTarget(target);
      renderer.setClearColor(1053205);
      renderer.render(this.scene, cam);
      const bytes = new Uint8Array(w * h2 * 4);
      renderer.readRenderTargetPixels(target, 0, 0, w, h2, bytes);
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h2;
      const g = c.getContext("2d"), frame2 = g.createImageData(w, h2);
      for (let y = 0; y < h2; y++) frame2.data.set(bytes.subarray(y * w * 4, (y + 1) * w * 4), (h2 - 1 - y) * w * 4);
      g.putImageData(frame2, 0, 0);
      return await this.toBlob(c);
    } finally {
      renderer.setRenderTarget(null);
      target.dispose();
    }
  }
  // A float EXR: RGB = room XYZ in metres, A = validity, row zero at the top.
  async xyzEXR() {
    const { renderer, THREE: T2, rt, U } = this;
    if (!renderer.extensions.has("EXT_color_buffer_float")) throw new Error("Float render targets unavailable on this device");
    const target = new T2.WebGLRenderTarget(rt.width, rt.height, { type: T2.FloatType, depthBuffer: false });
    try {
      U.xyz.value = true;
      this.quad.material = this.project;
      renderer.setRenderTarget(target);
      renderer.render(this.quadScene, this.quadCam);
      U.xyz.value = false;
      renderer.setRenderTarget(null);
      const bytes = await new this.EXRExporter().parse(renderer, target, { type: T2.FloatType, compression: 3 });
      return new Blob([bytes]);
    } finally {
      U.xyz.value = false;
      renderer.setRenderTarget(null);
      target.dispose();
    }
  }
  // --- Pixel density probe (the Studio's measure()) --------------------------
  // ndc: pointer in normalised device coordinates of the monitor view, or a
  // pinned intersection. Returns { text, hit }.
  measure(ndc, pinned = null) {
    const { THREE: T2, M, U, rt, camera: cam } = this;
    const V2 = T2.Vector3;
    cam.updateMatrixWorld();
    let h2 = pinned;
    if (!h2) {
      this.probeRay.setFromCamera(new T2.Vector2(...ndc), cam);
      h2 = this.probeRay.intersectObjects(this.meshes, false)[0];
    }
    if (!h2) return { text: "Hover over a surface", hit: null };
    const inv = M.basis.value.clone().transpose(), f = M.halfFov.value;
    const mount = this.state.linked ? this.state.correction : this.state.mount;
    const uv = (p2) => {
      const d = p2.clone().sub(M.origin.value).normalize().applyMatrix3(inv);
      const l = Math.hypot(d.x, d.y), a2 = Math.atan2(l, -d.z);
      return new T2.Vector2(d.x, d.y).multiplyScalar(radial(a2, f, mount) * rt.height * M.diameter.value * 0.5 / Math.max(l, 1e-9)).add(M.center.value.clone().multiply(U.resolution.value));
    };
    const p = h2.point, q = uv(p), name = h2.object.name.split(/[_ |]/)[0];
    const n = h2.face.normal.clone().transformDirection(h2.object.matrixWorld);
    const slope = (axis) => uv(p.clone().addScaledVector(axis, 2e-3)).sub(uv(p.clone().addScaledVector(axis, -2e-3)));
    const a = slope(Math.abs(n.x) > 0.5 ? new V2(0, 0, 1) : new V2(1, 0, 0)), b = slope(Math.abs(n.y) > 0.5 ? new V2(0, 0, 1) : new V2(0, 1, 0));
    const mx = Math.sqrt((a.lengthSq() + b.lengthSq() + Math.hypot(a.lengthSq() - b.lengthSq(), 2 * a.dot(b))) / 2);
    const mm = 4 * mx / Math.max(1e-14, Math.abs(a.cross(b)));
    const covered = q.x >= 0 && q.y >= 0 && q.x < rt.width && q.y < rt.height && q.distanceTo(M.center.value.clone().multiply(U.resolution.value)) <= rt.height * M.diameter.value / 2 && (!name.startsWith("Rear") || M.spill.value);
    return { text: name + " \xB7 " + (covered ? (4 / mx).toFixed(1) + " \xD7 " + mm.toFixed(1) + " mm" : "outside footprint"), hit: h2 };
  }
  dispose() {
    this.releaseMedia();
    for (let i = 0; i < 4; i++) this.releaseWall(i);
    for (const t of [this.rt, this.setupRT, this.rear, this.stageTarget, this.objectTarget, this.cube?.renderTarget]) t?.dispose();
    this.scene?.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [o.material].flat()) if (m) {
        for (const v of Object.values(m.uniforms ?? {})) if (v.value?.isTexture && v.value !== this.rt.texture) v.value.dispose();
        m.dispose();
      }
    });
    this.project?.dispose();
    this.copy?.dispose();
    this.quad?.geometry.dispose();
    this.renderer?.dispose();
    this.renderer?.forceContextLoss?.();
  }
};

// src/dom.js
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === void 0) continue;
    if (key === "ariaLabel") el.setAttribute("aria-label", value);
    else if (key === "role") el.setAttribute("role", value);
    else el[key] = value;
  }
  el.append(...children.filter((c) => c !== null && c !== void 0 && c !== false));
  return el;
}
function segmented(items, { toggles = false } = {}) {
  const row = h("div", { className: "addon-segmented", role: "group" });
  const byId = {};
  for (const item of items) {
    const button = h("button", { type: "button", className: "Button", textContent: item.label, title: item.title ?? "", onclick: () => item.run() });
    if (toggles) button.setAttribute("aria-pressed", "false");
    byId[item.id] = button;
    row.append(button);
  }
  row.press = (map) => {
    for (const [id, on] of Object.entries(map)) byId[id]?.setAttribute("aria-pressed", String(!!on));
  };
  row.select = (id) => row.press(Object.fromEntries(Object.keys(byId).map((k2) => [k2, k2 === id])));
  row.label = (id, text) => {
    if (byId[id]) byId[id].textContent = text;
  };
  row.disable = (map) => {
    for (const [id, off] of Object.entries(map)) if (byId[id]) byId[id].disabled = !!off;
  };
  row.buttons = byId;
  return row;
}
function download(name, blob) {
  const link = document.createElement("a");
  link.download = "ARC-F9-" + name;
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 15e3);
}
async function readJSONFile(input) {
  const file = input.files[0];
  input.value = "";
  if (!file) throw new Error("No file");
  return JSON.parse(await file.text());
}
var CSS = `
.arcf9-layer { position: absolute; inset: 0; z-index: 3; background: #101215; color: #e6eaee; overflow: hidden; outline: none; font: 12px system-ui, sans-serif; }
.arcf9-view { position: absolute; inset: 0; overflow: hidden; touch-action: none; }
.arcf9-canvas { position: absolute; left: 0; bottom: 0; }
.arcf9-bar { position: absolute; top: 52px; left: 56px; right: 8px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; pointer-events: none; }
.arcf9-bar > * { pointer-events: auto; }
.arcf9-bar .addon-segmented { margin: 0; }
.arcf9-bar .Button { background: #1c2026d9; }
.arcf9-layers { display: flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 6px; background: #0d0f12cc; }
.arcf9-layers small { font: 10px ui-monospace, monospace; letter-spacing: .06em; text-transform: uppercase; opacity: .75; }
.arcf9-layers .addon-segmented { margin: 0; }
.arcf9-layer .arcf9-bar .arcf9-present { margin-left: auto; }
.arcf9-layer .arcf9-bar .arcf9-present, .arcf9-layer .arcf9-bar .arcf9-present:hover { background: #9fe5c9 !important; color: #111 !important; font-weight: 600; }
.arcf9-close { font-size: 16px; line-height: 1; }
.arcf9-foot { position: absolute; left: 56px; bottom: 10px; pointer-events: none; max-width: 60%; }
.arcf9-note { margin: 0; font: 11px ui-monospace, monospace; letter-spacing: .04em; color: #a6b0b9; }
.arcf9-hint { margin: 4px 0 0; color: #8d959c; }
.arcf9-thumb { position: absolute; left: 56px; top: 92px; width: 256px; height: 144px; background: #000; border-radius: 4px; box-shadow: 0 0 0 1px #2a2f36; cursor: zoom-in; }
.arcf9-board { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 1; touch-action: none; cursor: crosshair; background: #000; }
.arcf9-legend { position: absolute; left: 56px; bottom: 56px; width: 230px; padding: 8px; border-radius: 6px; background: #0d0f12e0; }
.arcf9-ramp { height: 8px; border-radius: 2px; background: linear-gradient(90deg, #0b1bcc, #06cfba, #facf17, #ff260f, #d10eba); }
.arcf9-ticks { display: flex; justify-content: space-between; font-size: 10px; margin: 3px 0; opacity: .75; }
.arcf9-pin { position: absolute; transform: translate(-50%, -50%); width: 13px; height: 13px; pointer-events: none; border-radius: 50%; border: 2px solid white; box-shadow: 0 0 0 1px black, inset 0 0 0 1px black; }
.arcf9-warn { color: #efc98a; opacity: 1; }
.arcf9-scores { display: grid; gap: 2px; margin-bottom: 6px; }
.arcf9-scores .Button { justify-content: space-between; text-align: left; }
.arcf9-fullscreen { position: fixed; inset: 0; z-index: 1000; background: black; display: grid; place-items: center; outline: none; cursor: none; }
.arcf9-fullscreen > canvas { width: min(100vw, 177.7777778vh); height: auto; }
.viewport-item-panel .addon-segmented .Button { padding: 4px 4px; font-size: 11px; }
/* Buttons size to their labels in the Studio bar, and wrap whole in the narrow sidebar. */
.arcf9-bar div.addon-segmented > button.Button { flex: 0 0 auto; min-width: auto; white-space: nowrap; padding: 4px 10px; }
.arcf9-panel div.addon-segmented { flex-wrap: wrap; gap: 3px; }
.arcf9-panel div.addon-segmented > button.Button { flex: 1 1 auto; min-width: max-content; white-space: nowrap; margin: 0; border-radius: 4px; }
.arcf9-panel .arcf9-layers div.addon-segmented { flex-wrap: nowrap; gap: 0; }
.arcf9-panel .arcf9-layers div.addon-segmented > button.Button { flex: 1 1 0; min-width: 0; border-radius: 0; }
.arcf9-panel .arcf9-layers div.addon-segmented > button.Button + button.Button { margin-left: -1px; }
.arcf9-panel .arcf9-layers div.addon-segmented > button.Button:first-child { border-radius: 4px 0 0 4px; }
.arcf9-panel .arcf9-layers div.addon-segmented > button.Button:last-child { border-radius: 0 4px 4px 0; }
/* A quieter pressed state than the theme accent: ARC F9 mint, tinted. */
.arcf9-layer div.addon-segmented > button.Button[aria-pressed="true"],
.arcf9-panel div.addon-segmented > button.Button[aria-pressed="true"] { color: #9fe5c9; background: rgba(159, 229, 201, .16); border-color: rgba(159, 229, 201, .5); z-index: 1; }
.arcf9-layer div.addon-segmented > button.Button[aria-pressed="true"]:hover,
.arcf9-panel div.addon-segmented > button.Button[aria-pressed="true"]:hover { background: rgba(159, 229, 201, .26); }
.viewport-item-panel .arcf9-layers { display: grid; gap: 0; padding: 0; background: none; }
.viewport-item-panel .arcf9-layers .addon-segmented { margin: 2px 0 6px; }
.viewport-item-panel input.Input, .viewport-item-panel select.Select { width: 100%; box-sizing: border-box; margin: 0 0 4px; }
`;

// src/pinsurface.js
var BUTTON = "font:13px system-ui;padding:5px;border:1px solid #50555c;border-radius:4px;box-sizing:border-box;height:30px;background:#24292f;color:white";
var PinSurface = class {
  // host: the editor's pins API. container: element the overlay covers.
  // ownCanvas: draw into this canvas instead of adding one (the board).
  // withFeed: paint the projector image under the handles.
  constructor({ host, container, ownCanvas = null, withFeed = false, doc = document }) {
    this.host = host;
    this.doc = doc;
    this.withFeed = withFeed;
    this.canvas = ownCanvas ?? doc.createElement("canvas");
    if (!ownCanvas) {
      this.canvas.style.cssText = "position:fixed;inset:0;z-index:20;width:100vw;height:100vh;touch-action:none;cursor:crosshair;display:none";
      container.append(this.canvas);
      this.bar = this.toolbar(container);
    }
    this.feed = withFeed ? doc.createElement("canvas") : null;
    this.sink = {
      draw: (src, x, y, w, h2) => {
        if (!this.feed) return;
        if (this.feed.width !== w || this.feed.height !== h2) {
          this.feed.width = w;
          this.feed.height = h2;
        }
        this.feed.getContext("2d").drawImage(src, x, y, w, h2, 0, 0, w, h2);
      }
    };
    this.bind();
  }
  // The image rectangle in CSS pixels: { x, y, h } with width h * 16/9.
  frame() {
    const r = this.canvas.getBoundingClientRect();
    const h2 = Math.min(r.width / ASPECT, r.height);
    return { x: (r.width - h2 * ASPECT) / 2, y: (r.height - h2) / 2, h: h2, left: r.left, top: r.top, width: r.width, height: r.height };
  }
  toRaster(e) {
    const f = this.frame();
    return { q: [(e.clientX - f.left - f.x) / f.h, 1 - (e.clientY - f.top - f.y) / f.h], h: f.h };
  }
  hitTest(e) {
    const { q, h: h2 } = this.toRaster(e);
    return !!nearest(this.host.points(), q, h2);
  }
  bind() {
    const c = this.canvas;
    c.addEventListener("pointerdown", (e) => {
      if (!this.host.editing || e.button !== 0) return;
      const { q, h: h2 } = this.toRaster(e);
      const r = nearest(this.host.points(), q, h2);
      if (!r) return;
      this.host.select(r.p);
      this.drag = { x: e.clientX, y: e.clientY, q: r.q, h: h2 };
      c.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    c.addEventListener("pointermove", (e) => {
      const d = this.drag;
      if (!d || !this.host.editing) return;
      this.host.move([d.q[0] + (e.clientX - d.x) / d.h, d.q[1] - (e.clientY - d.y) / d.h], true);
    });
    const end = () => {
      if (this.drag) {
        this.drag = null;
        this.host.pins.end();
      }
    };
    c.addEventListener("pointerup", end);
    c.addEventListener("lostpointercapture", end);
  }
  // The output toolbar: handles, next, pin, unpin, undo, warp, save, restore, hide, done.
  toolbar(container) {
    const doc = this.doc;
    const bar = doc.createElement("div");
    bar.style.cssText = "position:fixed;top:8px;left:8px;z-index:21;max-width:calc(100vw - 16px);color:white;font:13px system-ui;cursor:auto;display:none";
    const row = doc.createElement("div");
    row.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;padding:6px;background:#12171fee;border-radius:7px;align-items:center";
    const el = (tag, text, style = "") => {
      const e = doc.createElement(tag);
      if (text) e.textContent = text;
      e.style.cssText = BUTTON + ";" + style;
      return e;
    };
    const density = el("select");
    for (const d of ["Corners", "Seams", "Grid"]) density.append(new Option(d));
    density.onchange = () => {
      this.host.pins.setDensity(density.selectedIndex);
      density.blur();
    };
    const pins = this.host.pins;
    const action = (text, run, style) => {
      const b = el("button", text, style);
      b.onclick = () => {
        b.blur();
        run();
      };
      return b;
    };
    this.warpButton = action("Warp", () => pins.toggleWarp());
    const name = el("input", "", "width:90px");
    name.placeholder = "Name";
    name.maxLength = 48;
    this.menu = el("select", "", "max-width:146px");
    row.append(
      density,
      action("Next", () => pins.next()),
      action("Pin", () => pins.keep()),
      action("Unpin", () => pins.unpin()),
      action("Undo", () => pins.undo()),
      this.warpButton,
      name,
      action("Save", () => {
        this.host.save(name.value);
        name.value = "";
        this.update();
      }),
      this.menu,
      action("Restore", () => this.host.restore(this.menu.value)),
      action("Hide \xB7 H", () => this.host.hide()),
      action("Done \xB7 K", () => pins.toggle(), "background:#adedd8;color:black")
    );
    this.noteEl = doc.createElement("span");
    this.noteEl.style.cssText = "background:#151a1f";
    bar.append(row, this.noteEl);
    bar.ondblclick = (e) => e.stopPropagation();
    this.densitySelect = density;
    container.append(bar);
    return bar;
  }
  note(text) {
    if (!this.noteEl) return;
    this.noteEl.textContent = text;
    clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => {
      this.noteEl.textContent = "";
    }, 3500);
  }
  // Show or hide the overlay and refresh its toolbar.
  update() {
    const show = this.host.editing;
    if (!this.bar) return show;
    this.canvas.style.display = show ? "block" : "none";
    this.bar.style.display = show && !this.host.hideBar ? "block" : "none";
    if (show) {
      const warp = this.host.warp;
      this.warpButton.textContent = warp ? "Warp on" : "Warp off";
      this.warpButton.style.color = warp ? "#adedd8" : "#ffa975";
      this.densitySelect.selectedIndex = this.host.density;
      const list = this.host.calibrations();
      const value = this.menu.value;
      this.menu.replaceChildren(...list.length ? list.map((x) => new Option(x.name, x.id)) : [new Option("No saved calibrations", "")]);
      this.menu.disabled = !list.length;
      if (list.some((x) => x.id === value)) this.menu.value = value;
    }
    return show;
  }
  draw() {
    if (!this.update()) return;
    const c = this.canvas, ratio = Math.min(this.doc.defaultView?.devicePixelRatio || 1, 2);
    const f = this.frame();
    const w = Math.round(f.width * ratio), hgt = Math.round(f.height * ratio);
    if (c.width !== w || c.height !== hgt) {
      c.width = w;
      c.height = hgt;
    }
    const ctx = c.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, hgt);
    ctx.setTransform(ratio, 0, 0, ratio, f.x * ratio, f.y * ratio);
    if (this.feed?.width) ctx.drawImage(this.feed, 0, 0, ASPECT * f.h, f.h);
    const selected = this.host.selected();
    for (const { p, q, n, a } of this.host.points()) {
      const x = q[0] * f.h, y = (1 - q[1]) * f.h;
      const sel = !!selected && p.every((v, i) => Math.abs(v - selected[i]) < 1e-5);
      const r = sel ? 8 : n === 3 ? 6 : a ? 5 : n === 2 ? 3.5 : 2;
      ctx.beginPath();
      if (n === 3) ctx.rect(x - r, y - r, r * 2, r * 2);
      else ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = sel ? "#ff9144" : a ? "#48ffca" : "#f2f6fa";
      ctx.fill();
      ctx.strokeStyle = "#13191d";
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }
  dispose() {
    clearTimeout(this.noteTimer);
    if (this.bar) {
      this.canvas.remove();
      this.bar.remove();
    }
  }
};

// src/fly.js
function installFly({ THREE, camera, controls, viewport, owns, status, canStart, onChange, accept }) {
  const angles = new THREE.Euler(0, 0, 0, "YXZ"), axis = new THREE.Vector3(), held = /* @__PURE__ */ new Set();
  let start = null, speed = 4, locked = false;
  const listeners = [];
  const listen = (target, type, fn, options) => {
    target.addEventListener(type, fn, options);
    listeners.push(() => target.removeEventListener(type, fn, options));
  };
  function notice() {
    status.textContent = "Fly \xB7 " + Number(speed.toFixed(2)) + " m/s" + (locked ? "" : " \xB7 pointer unlocked") + "  \xB7  WASD move, Q down, E up, Shift faster, wheel speed. Enter or click to keep, Esc to cancel.";
  }
  function enter() {
    if (start || !canStart()) return;
    start = { position: camera.position.clone(), rotation: camera.quaternion.clone(), target: controls.target.clone() };
    angles.setFromQuaternion(camera.quaternion, "YXZ");
    controls.enabled = false;
    status.hidden = false;
    notice();
    onChange(true);
    try {
      viewport.requestPointerLock?.()?.catch?.(() => {
        if (start) notice();
      });
    } catch {
      notice();
    }
  }
  function finish(keep) {
    if (!start) return;
    if (keep) {
      controls.target.copy(camera.position).addScaledVector(camera.getWorldDirection(axis), 4);
      accept();
    } else {
      camera.position.copy(start.position);
      camera.quaternion.copy(start.rotation);
      controls.target.copy(start.target);
    }
    start = null;
    locked = false;
    held.clear();
    status.hidden = true;
    if (document.pointerLockElement === viewport) document.exitPointerLock();
    controls.enabled = true;
    camera.updateMatrixWorld();
    onChange(false);
  }
  listen(window, "keydown", (e) => {
    if (!start) {
      if (e.code !== "Backquote" || e.ctrlKey || e.altKey || e.metaKey || e.repeat || e.isComposing || e.target.closest?.("input,select,textarea,[contenteditable]") || !owns(e) || !canStart()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      enter();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code === "Escape") finish(false);
    else if (e.code === "Enter" || e.code === "NumpadEnter") finish(true);
    else held.add(e.code);
  }, true);
  listen(window, "keyup", (e) => {
    held.delete(e.code);
    if (start) e.stopImmediatePropagation();
  }, true);
  listen(window, "blur", () => finish(false));
  listen(document, "pointerlockchange", () => {
    if (document.pointerLockElement === viewport) {
      if (!start) {
        document.exitPointerLock();
        return;
      }
      locked = true;
      notice();
    } else if (locked) finish(false);
  });
  listen(document, "mousemove", (e) => {
    if (!start) return;
    if (Math.abs(e.movementX) > 200 || Math.abs(e.movementY) > 200) return;
    angles.y -= e.movementX * 2e-3;
    angles.x = THREE.MathUtils.clamp(angles.x - e.movementY * 2e-3, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
    camera.quaternion.setFromEuler(angles);
    onChange(true);
  });
  listen(document, "wheel", (e) => {
    if (!start) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    speed = THREE.MathUtils.clamp(speed * Math.exp(-e.deltaY * 1e-3), 0.05, 100);
    notice();
  }, { capture: true, passive: false });
  listen(document, "pointerdown", (e) => {
    if (!start || e.button !== 0) return;
    if (!locked && !viewport.contains(e.target)) {
      finish(true);
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    finish(true);
  }, true);
  return {
    get active() {
      return !!start;
    },
    enter,
    cancel: () => finish(false),
    // Advance by dt seconds; true when the camera moved.
    step(dt) {
      if (!start) return false;
      const forward = held.has("KeyW") - held.has("KeyS"), side = held.has("KeyD") - held.has("KeyA"), up2 = held.has("KeyE") - held.has("KeyQ");
      if (!forward && !side && !up2) return false;
      const distance2 = Math.min(dt, 0.05) * speed * (held.has("ShiftLeft") || held.has("ShiftRight") ? 3 : 1);
      camera.translateZ(-distance2 * forward);
      camera.translateX(distance2 * side);
      camera.position.y += distance2 * up2;
      return true;
    },
    dispose() {
      finish(false);
      for (const off of listeners.splice(0)) off();
    }
  };
}

// src/editor.js
var CAL_STORE = "arc-f9.calibrations.v1";
var LENS_STORE = "arc-f9.lenses.v1";
var LAYER_KEYS = { t: "twin", e: "edges", g: "grid", c: "content" };
var LAYER_LABELS = { twin: "Twin", edges: "Edges", grid: "Grid", content: "Content" };
var VIEWS = [["orbit", "Orbit"], ["inside", "Audience"], ["back", "Rear"], ["under", "Ceiling"]];
var loadList = (key) => {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
var saveList = (key, list) => {
  localStorage.setItem(key, JSON.stringify(list));
};
var uniqueName = (base, list) => {
  let name = base, n = 2;
  while (list.some((x) => x.name === name)) name = base + " (" + n++ + ")";
  return name;
};
function editorHalf(ctx, { GLTFLoader: GLTFLoader2, OrbitControls: OrbitControls2, EXRExporter: EXRExporter2, assets }) {
  const { editor, THREE, commands, execute, notify, addPanel, addCommand, addTool, addToolbarButton, on, onCleanup, refresh } = ctx;
  const scene = () => editor.scene;
  let geom = { ...TWIN };
  let studio = null, studioError = null;
  const style = h("style", { textContent: CSS });
  document.head.append(style);
  onCleanup(() => style.remove());
  const read = () => normalizeState(scene().userData.arcf9, geom);
  const write = (next, label = "ARC F9", updatable = false) => {
    const command = new commands.SetValueCommand(editor, scene(), "userData", { ...scene().userData, arcf9: next });
    command.updatable = updatable;
    execute(command, label);
    return command;
  };
  const change = (fn, label, updatable = false) => {
    const next = structuredClone(read());
    fn(next);
    return write(next, label, updatable);
  };
  const session = {
    layer: null,
    // the Studio view
    outputs: /* @__PURE__ */ new Set(),
    // { kind, sink, surface, close() }
    editing: false,
    selected: null,
    drag: null,
    hideBar: false,
    keepLens: false,
    view: "orbit",
    pinnedProbe: null,
    pointer: null,
    probe: "Hover over a surface",
    last: "",
    time: performance.now(),
    frame: 0,
    dirty: true,
    mediaKey: "",
    wallKeys: ["", "", "", ""]
  };
  async function ensureStudio() {
    if (studio) return studio.ready;
    studio = new Studio({ THREE, GLTFLoader: GLTFLoader2, OrbitControls: OrbitControls2, EXRExporter: EXRExporter2, assets, notify });
    try {
      await studio.ready;
      geom = studio.geom;
      studioError = null;
    } catch (error) {
      studioError = error;
      notify("ARC F9 \xB7 " + error.message);
      studio.dispose();
      studio = null;
      throw error;
    }
    session.last = "";
    refresh();
    return studio;
  }
  onCleanup(() => {
    closeAll();
    studio?.dispose();
    studio = null;
  });
  const effective = (state) => session.editing ? { ...state, layers: { ...state.layers, projector: { twin: false, edges: false, grid: true, content: false } } } : state;
  function syncStudio() {
    if (!studio) return;
    const state = read();
    const key = JSON.stringify(state) + session.editing + session.selected;
    if (key !== session.last) {
      session.last = key;
      studio.editing = session.editing;
      studio.apply({ ...effective(state), calibration: { ...state.calibration, selected: session.selected } });
      session.selected = studio.calibration.selected ?? session.selected;
      syncMedia(state);
      session.dirty = true;
      updateGuide(state);
    }
  }
  function syncMedia(state) {
    const url = state.media.url;
    if (url && url !== session.mediaKey && !url.startsWith("blob:")) {
      session.mediaKey = url;
      studio.loadMedia(url).then(() => {
        session.dirty = true;
      }).catch((error) => notify("Media \xB7 " + error.message));
    }
    state.walls.urls.forEach((u, i) => {
      if (u && u !== session.wallKeys[i] && !u.startsWith("blob:")) {
        session.wallKeys[i] = u;
        studio.loadWall(i, u).then(() => {
          session.dirty = true;
        }).catch(() => notify("Unable to open wall media"));
      }
    });
    studio.playMedia();
  }
  function running() {
    return !!session.layer || session.outputs.size > 0;
  }
  function tick() {
    session.frame = 0;
    if (!studio || !running()) return;
    const now = performance.now(), dt = Math.min((now - session.time) / 1e3, 0.08);
    session.time = now;
    if (document.body.classList.contains("presenting") && !session.outputs.size) {
      session.dirty = true;
      session.frame = requestAnimationFrame(tick);
      return;
    }
    syncStudio();
    studio.content = scene();
    studio.advance(dt);
    if (session.layer?.fly?.step(dt)) session.dirty = true;
    if (session.dirty || studio.animating || session.layer?.controlsMoving) draw();
    session.frame = requestAnimationFrame(tick);
  }
  function start() {
    if (session.frame || !studio) return;
    session.time = performance.now();
    session.frame = requestAnimationFrame(tick);
  }
  function draw() {
    const layer = session.layer;
    const sinks = [];
    if (layer) sinks.push(layer.thumb);
    if (layer && session.editing) sinks.push(layer.board.sink);
    for (const output of session.outputs) sinks.push(output.sink);
    const view = layer ? layer.viewSize() : null;
    studio.frame({ view, sinks });
    if (layer) layer.present();
    for (const output of session.outputs) output.surface?.draw();
    session.dirty = false;
  }
  const pins = {
    points: () => studio?.calibration.points ?? [],
    selected: () => pins.points().find((r) => same(r.p, session.selected)),
    select(p) {
      session.selected = p;
      session.last = "";
      session.dirty = true;
    },
    next() {
      const list = pins.points();
      if (!list.length) return;
      const i = list.findIndex((r) => same(r.p, session.selected));
      pins.select(list[(i + 1) % list.length].p);
    },
    // Place the selected handle at q (raster units). gesture merges a drag into one undo step.
    move(q, gesture = false) {
      const p = session.selected;
      if (!p) return;
      const state = read();
      if (!state.calibration.warp) return say("Enable Warp to edit points");
      const anchors = state.calibration.anchors;
      const a = anchors.find((x) => same(x.p, p));
      if (!a && anchors.length >= MAX_PINS) return say(MAX_PINS + " pins reached");
      q = [clamp(q[0], 0, ASPECT), clamp(q[1], 0, 1)];
      if (anchors.some((b) => b !== a && dist(q, b.q) < 0.012)) return say("Too close to another pin");
      const command = change((s) => {
        const list = s.calibration.anchors, found = list.find((x) => same(x.p, p));
        if (found) found.q = q;
        else list.push({ p, q });
      }, "Move pin", gesture);
      if (gesture) session.gesture = command;
    },
    // Seal a drag so the next edit starts a new undo step.
    end() {
      if (session.gesture) session.gesture.updatable = false;
      session.gesture = null;
    },
    keep() {
      const r = pins.selected();
      if (r) pins.move(r.q);
    },
    unpin() {
      change((s) => {
        s.calibration.anchors = s.calibration.anchors.filter((a) => !same(a.p, session.selected));
      }, "Unpin");
    },
    clear() {
      change((s) => {
        s.calibration.anchors = [];
      }, "Clear pins");
    },
    undo() {
      editor.undo();
    },
    nudge(dx, dy, big) {
      const r = pins.selected();
      if (!r || !studio) return;
      const step = (big ? 10 : 1) / studio.rt.height;
      pins.move([r.q[0] + dx * step, r.q[1] + dy * step]);
    },
    toggle() {
      session.editing = !session.editing;
      session.drag = null;
      if (session.editing && document.hasFocus() && !document.activeElement?.closest(".arcf9-fullscreen")) openStudio().root.focus({ preventScroll: true });
      else if (session.editing) openStudio();
      session.last = "";
      session.dirty = true;
      refresh();
      refreshPanels();
    },
    setDensity(i) {
      change((s) => {
        s.calibration.density = i;
      }, "Handle density");
    },
    toggleWarp() {
      change((s) => {
        s.calibration.warp = !s.calibration.warp;
      }, "Warp");
    }
  };
  function pinKey(event) {
    if (event.target.closest?.("input,select,textarea") || event.metaKey || event.altKey || event.ctrlKey) return false;
    if (event.code === "KeyK" && !event.repeat) {
      pins.toggle();
      return true;
    }
    if (!session.editing) return false;
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1] }[event.key];
    if (arrows) {
      pins.nudge(...arrows, event.shiftKey);
      return true;
    }
    if (event.repeat) return false;
    const act = { KeyN: pins.next, KeyP: pins.keep, KeyZ: pins.undo, Delete: pins.unpin, Backspace: pins.unpin, KeyS: () => saveCalibration("") }[event.code];
    if (act) {
      act();
      return true;
    }
    if (event.code === "KeyH") {
      session.hideBar = !session.hideBar;
      session.dirty = true;
      for (const o of session.outputs) o.surface?.update();
      return true;
    }
    if (["Digit1", "Digit2", "Digit3"].includes(event.code)) {
      pins.setDensity(Number(event.key) - 1);
      return true;
    }
    return false;
  }
  function layerKey(event) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.repeat || event.target.closest?.("input,select,textarea")) return false;
    const layer = LAYER_KEYS[event.key.toLowerCase()];
    if (layer) {
      toggleLayer(event.shiftKey ? "monitor" : "projector", layer);
      return true;
    }
    if (event.code === "Space") {
      togglePause();
      return true;
    }
    return false;
  }
  function toggleLayer(feed, layer) {
    change((s) => {
      s.layers[feed][layer] = !s.layers[feed][layer];
      if (feed === "monitor") s.display.plain = false;
    }, `${feed === "monitor" ? "Monitor" : "Projector"} ${LAYER_LABELS[layer]}`);
  }
  function togglePause() {
    if (!studio) return;
    studio.setPaused(!studio.paused);
    session.dirty = true;
    refresh();
    refreshPanels();
  }
  function say(text) {
    notify(text);
    for (const o of session.outputs) o.surface?.note(text);
  }
  function saveCalibration(name) {
    const list = loadList(CAL_STORE);
    const label = uniqueName(name.trim() || (/* @__PURE__ */ new Date()).toLocaleString(), list);
    try {
      saveList(CAL_STORE, [{ id: Date.now().toString(), name: label, data: makeCalibration(read(), geom) }, ...list]);
    } catch {
      return say("Storage unavailable. Use Export JSON.");
    }
    say("Saved \xB7 " + label);
    refreshPanels();
  }
  function recall(data) {
    try {
      const next = applyProfile(read(), data, geom, { only: true, keepLens: session.keepLens });
      write(next, "Restore calibration");
      say("Calibration restored \xB7 " + next.calibration.anchors.length + (next.calibration.anchors.length === 1 ? " pin" : " pins") + (session.keepLens ? " \xB7 Lens retained" : ""));
    } catch (error) {
      say("Invalid calibration file \xB7 " + error.message);
    }
  }
  function loadProfile(data) {
    if (data?.format === "arc-f9-calibration-1") return recall(data);
    write(applyProfile(read(), data, geom), "Load ARC F9 profile");
    notify("Loaded room profile");
  }
  function restoreLens(data) {
    const optics = readLens(data);
    write(applyLens(read(), optics), "Apply lens");
    say("Lens applied \xB7 " + LAWS[optics.law] + (read().calibration.anchors.length ? " \xB7 Check pin alignment" : ""));
  }
  function openStudio() {
    if (session.layer) return session.layer;
    const viewport = document.getElementById("viewport") ?? document.body;
    const layer = new StudioLayer(viewport);
    session.layer = layer;
    ensureStudio().then(() => {
      layer.attach();
      start();
    }).catch((error) => layer.fail(error));
    refresh();
    refreshPanels();
    return layer;
  }
  function present() {
    if (editor.player?.present) editor.player.present();
    else notify("Use Play to present");
  }
  function closeStudio() {
    session.layer?.dispose();
    session.layer = null;
    if (session.editing) {
      session.editing = false;
      session.last = "";
    }
    refresh();
    refreshPanels();
  }
  class StudioLayer {
    constructor(parent) {
      this.root = h("div", { className: "arcf9-layer", tabIndex: -1, role: "region", ariaLabel: "ARC F9 Studio view" });
      this.view = h("div", { className: "arcf9-view" });
      this.status = h("p", { className: "arcf9-note", textContent: "Loading the white twin\u2026" });
      this.hint = h("p", { className: "arcf9-hint" });
      this.views = segmented([
        ...VIEWS.map(([id, label]) => ({ id, label, title: VIEW_TIPS[id], run: () => this.setView(id) })),
        { id: "fly", label: "Fly", title: VIEW_TIPS.fly, run: () => this.fly?.active ? this.fly.cancel() : this.fly?.enter() }
      ]);
      this.flyStatus = h("p", { className: "arcf9-note arcf9-fly", hidden: true, role: "status" });
      this.projector = layerBar("Projector", "projector");
      this.monitor = layerBar("Monitor", "monitor");
      this.pause = h("button", { className: "Button", textContent: "Pause", title: "Pause or resume the content. Space.", onclick: togglePause });
      this.presentButton = h("button", { className: "Button arcf9-present", textContent: "Present", title: "Play the project as visitors see it. Escape, or the corner button, comes back here.", onclick: present });
      const close2 = h("button", { className: "Button arcf9-close", textContent: "\xD7", title: "Close the Studio view", ariaLabel: "Close the Studio view", onclick: closeStudio });
      this.thumbCanvas = h("canvas", { className: "arcf9-thumb", width: 640, height: 360, title: "Projector feed \xB7 click for fullscreen output", onclick: () => openFullscreen() });
      this.boardCanvas = h("canvas", { className: "arcf9-board", hidden: true });
      this.legend = h(
        "div",
        { className: "arcf9-legend", hidden: true },
        h("div", { className: "arcf9-ramp" }),
        h("div", { className: "arcf9-ticks" }, ...["4", "16", "64", "256", "1024+"].map((t) => h("span", { textContent: t }))),
        h("small", { textContent: "mm / pixel \xB7 longest axis" }),
        this.probe = h("div", { textContent: "Hover over a surface" })
      );
      this.pinMark = h("div", { className: "arcf9-pin", hidden: true });
      this.root.append(
        this.view,
        this.boardCanvas,
        this.pinMark,
        h("div", { className: "arcf9-bar" }, this.views, this.projector.dom, this.monitor.dom, this.pause, this.presentButton, close2),
        h("div", { className: "arcf9-foot" }, this.flyStatus, this.status, this.hint),
        this.thumbCanvas,
        this.legend
      );
      parent.append(this.root);
      this.thumb = {
        full: false,
        draw: (src, x, y, w, hgt) => {
          const g = this.thumbCanvas.getContext("2d");
          g.imageSmoothingQuality = "high";
          g.drawImage(src, x, y, w, hgt, 0, 0, 640, 360);
        }
      };
      this.board = new PinSurface({ host: pinsHost, container: this.boardCanvas, ownCanvas: this.boardCanvas, withFeed: true });
      this.root.addEventListener("keydown", (e) => {
        if (pinKey(e) || layerKey(e)) {
          e.preventDefault();
          e.stopPropagation();
        } else if (e.key === "Escape") {
          e.stopPropagation();
          closeStudio();
        }
      });
      this.root.addEventListener("pointerdown", () => this.root.focus({ preventScroll: true }));
      this.resizer = new ResizeObserver(() => {
        session.dirty = true;
      });
      this.resizer.observe(this.root);
      this.update();
    }
    attach() {
      const canvas = studio.canvas;
      canvas.className = "arcf9-canvas";
      this.view.append(canvas);
      const controls = this.controls = new OrbitControls2(studio.camera, this.view);
      controls.addEventListener("start", () => {
        this.controlsMoving = true;
      });
      controls.addEventListener("end", () => {
        this.controlsMoving = false;
        session.dirty = true;
      });
      controls.addEventListener("change", () => {
        session.dirty = true;
        if (session.pinnedProbe) this.measure();
      });
      this.setView(session.view);
      this.view.addEventListener("pointerenter", () => {
        this.hover = true;
      });
      this.view.addEventListener("pointerleave", () => {
        this.hover = false;
      });
      this.fly = installFly({
        THREE,
        camera: studio.camera,
        controls,
        viewport: this.view,
        status: this.flyStatus,
        // Backtick flies the Studio camera when the pointer or the keyboard is in the Studio view.
        owns: (e) => this.hover || this.root.contains(e.target),
        canStart: () => !session.editing && !this.controlsMoving && !document.body.classList.contains("presenting"),
        onChange: (flying) => {
          session.dirty = true;
          this.views.press({ fly: flying });
        },
        accept: () => {
          session.view = "custom";
          controls.enablePan = controls.enableZoom = true;
          controls.rotateSpeed = 0.64;
          this.update();
          this.hint.textContent = "Custom view \xB7 Drag to orbit \xB7 ` to fly \xB7 T / E / G / C projector \xB7 Shift for monitor";
        }
      });
      let down = null;
      this.view.addEventListener("pointerdown", (e) => {
        down = [e.x, e.y];
      });
      this.view.addEventListener("pointerup", (e) => {
        if (!down || Math.hypot(e.x - down[0], e.y - down[1]) > 4 || this.legend.hidden) return;
        session.pointer = e;
        if (session.pinnedProbe) {
          session.pinnedProbe = null;
          this.pinMark.hidden = true;
        } else session.pinnedProbe = this.measure()?.hit ?? null;
        this.measure();
      });
      this.view.addEventListener("pointermove", (e) => {
        session.pointer = e;
        this.measure();
      });
      this.view.addEventListener("pointerleave", () => {
        if (!session.pinnedProbe) {
          session.pointer = null;
          this.probe.textContent = "Hover over a surface";
        }
      });
      this.update();
      session.dirty = true;
    }
    fail(error) {
      this.status.textContent = "Unable to start \xB7 " + error.message;
    }
    viewSize() {
      const dpr = Math.min(1.7, devicePixelRatio);
      const r = this.view.getBoundingClientRect();
      this.dpr = dpr;
      return { width: Math.max(1, Math.round(r.width * dpr)), height: Math.max(1, Math.round(r.height * dpr)) };
    }
    // Show the bottom-left of the drawing buffer, which holds the monitor.
    present() {
      const c = studio.canvas;
      c.style.width = c.width / this.dpr + "px";
      c.style.height = c.height / this.dpr + "px";
      if (session.editing) this.board.draw();
    }
    setView(id) {
      this.fly?.cancel();
      session.view = id;
      if (this.controls) studio.setView(id, this.controls);
      this.hint.textContent = (id === "inside" ? "Drag to look around" : "Drag to orbit \xB7 Scroll to zoom") + " \xB7 ` to fly \xB7 T / E / G / C projector \xB7 Shift for monitor";
      this.update();
      session.dirty = true;
    }
    measure() {
      if (!studio || this.legend.hidden) return null;
      const e = session.pointer, r = this.view.getBoundingClientRect();
      if (!e && !session.pinnedProbe) return null;
      const ndc = e ? [(e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2] : [0, 0];
      const result = studio.measure(ndc, session.pinnedProbe);
      this.probe.textContent = result.text;
      if (session.pinnedProbe) {
        const loc = session.pinnedProbe.point.clone().project(studio.camera);
        this.pinMark.hidden = loc.z > 1 || loc.z < -1 || Math.abs(loc.x) > 1 || Math.abs(loc.y) > 1;
        this.pinMark.style.left = (loc.x + 1) * 50 + "%";
        this.pinMark.style.top = (1 - loc.y) * 50 + "%";
      }
      return result;
    }
    update() {
      const state = read();
      this.projector.update(state.layers.projector);
      this.monitor.update(state.display.plain ? { twin: true } : state.layers.monitor);
      this.views.select(session.view);
      this.views.press({ fly: !!this.fly?.active });
      this.pause.textContent = studio?.paused ? "Play" : "Pause";
      this.boardCanvas.hidden = !session.editing;
      this.legend.hidden = state.display.plain || state.monitor.preview !== 2;
      if (this.legend.hidden) this.pinMark.hidden = true;
      const g = studio?.geom ?? geom;
      if (studio) {
        const active = LAYERS.filter((k2) => state.layers.projector[k2]).map((k2) => LAYER_LABELS[k2]).join(" + ") || "Black";
        this.status.textContent = [g.width, g.depth, g.height].map((v) => v.toFixed(3)).join(" \xD7 ") + " m \xB7 " + FINISHES[state.display.finish] + " \xB7 Projector " + active + " \xB7 " + (state.linked ? "SETUP" : "FIXED MOUNT") + (session.editing ? " \xB7 Calibrating" : "");
      }
    }
    dispose() {
      this.resizer.disconnect();
      this.fly?.dispose();
      this.controls?.dispose();
      studio?.canvas.remove();
      this.root.remove();
    }
  }
  const VIEW_TIPS = {
    orbit: "Orbit the twin without moving the audience or projector.",
    inside: "Look around from the configured audience eye.",
    back: "Inspect coverage toward the rear corners from outside the front wall.",
    under: "Inspect the ceiling from below.",
    fly: "Fly through the twin (`). Mouse look, WASD move, Q down, E up, Shift faster, wheel speed. Enter or click keeps the view, Escape restores it."
  };
  function layerBar(title, feed) {
    const bar = segmented(LAYERS.map((k2) => ({
      id: k2,
      label: LAYER_LABELS[k2],
      title: `${LAYER_LABELS[k2]} on the ${feed}. ${feed === "monitor" ? "Shift + " : ""}${k2[0].toUpperCase()}.`,
      run: () => toggleLayer(feed, k2)
    })), { toggles: true });
    const dom = h("div", { className: "arcf9-layers" }, h("small", { textContent: title }), bar);
    return { dom, update: (layers) => bar.press(Object.fromEntries(LAYERS.map((k2) => [k2, !!layers[k2]]))) };
  }
  const pinsHost = {
    get editing() {
      return session.editing;
    },
    get hideBar() {
      return session.hideBar;
    },
    get warp() {
      return read().calibration.warp;
    },
    get density() {
      return read().calibration.density;
    },
    get feed() {
      return studio;
    },
    points: () => pins.points(),
    selected: () => session.selected,
    select: (p) => pins.select(p),
    move: (q, gesture) => pins.move(q, gesture),
    key: (e) => pinKey(e) || layerKey(e),
    pins,
    calibrations: () => loadList(CAL_STORE),
    save: (name) => saveCalibration(name),
    restore: (id) => {
      const entry = loadList(CAL_STORE).find((x) => x.id === id);
      if (entry) recall(entry.data);
    },
    hide: () => {
      session.hideBar = true;
      for (const o of session.outputs) o.surface?.update();
    }
  };
  async function openWindow() {
    const existing = [...session.outputs].find((o) => o.kind === "window");
    if (existing) {
      existing.win.focus();
      return;
    }
    const win = window.open("", "_blank", "popup,width=960,height=540");
    if (!win) return notify("Allow pop-ups to open the projector output");
    try {
      await ensureStudio();
    } catch {
      win.close();
      return;
    }
    win.document.title = "ARC F9 \xB7 Output";
    win.document.body.style.cssText = "background:black;margin:0;display:grid;place-items:center;height:100vh;overflow:hidden;cursor:none";
    const canvas = win.document.createElement("canvas");
    canvas.style.cssText = "width:min(100vw,177.7777778vh);height:auto";
    win.document.body.append(canvas);
    const output = makeOutput("window", win, win.document.body, canvas);
    output.win = win;
    win.addEventListener("pagehide", () => output.close());
    win.ondblclick = (e) => {
      if (session.editing && output.surface.hitTest(e)) return;
      win.document.fullscreenElement ? win.document.exitFullscreen() : win.document.documentElement.requestFullscreen();
    };
    win.addEventListener("keydown", (e) => {
      if (pinKey(e) || layerKey(e)) e.preventDefault();
    });
    addEventListener("pagehide", () => win.close(), { once: true });
  }
  async function openFullscreen() {
    const existing = [...session.outputs].find((o) => o.kind === "fullscreen");
    if (existing) return existing.close();
    try {
      await ensureStudio();
    } catch {
      return;
    }
    const layer = h("div", { className: "arcf9-fullscreen", tabIndex: -1, title: "Double-click for fullscreen \xB7 Escape to close" });
    const canvas = h("canvas");
    layer.append(canvas);
    document.body.append(layer);
    const output = makeOutput("fullscreen", window, layer, canvas);
    layer.addEventListener("dblclick", (e) => {
      if (session.editing && output.surface.hitTest(e)) return;
      document.fullscreenElement ? document.exitFullscreen() : layer.requestFullscreen?.().catch(() => {
      });
    });
    layer.addEventListener("keydown", (e) => {
      if (pinKey(e) || layerKey(e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        document.fullscreenElement === layer ? document.exitFullscreen() : output.close();
      }
    });
    layer.focus();
    layer.requestFullscreen?.().catch(() => {
    });
  }
  function makeOutput(kind, win, container, canvas) {
    const surface = new PinSurface({ host: pinsHost, container, doc: win.document });
    const output = {
      kind,
      surface,
      sink: {
        draw: (src, x, y, w, hgt) => {
          if (canvas.width !== w || canvas.height !== hgt) {
            canvas.width = w;
            canvas.height = hgt;
          }
          canvas.getContext("2d").drawImage(src, x, y, w, hgt, 0, 0, w, hgt);
        }
      },
      close() {
        if (!session.outputs.delete(output)) return;
        surface.dispose();
        if (kind === "window") {
          if (!win.closed) win.close();
        } else container.remove();
        refreshPanels();
      }
    };
    session.outputs.add(output);
    session.dirty = true;
    start();
    refreshPanels();
    return output;
  }
  function closeAll() {
    for (const output of [...session.outputs]) output.close();
    closeStudio();
  }
  const guide = new THREE.Group();
  guide.name = "ARC F9 room guide";
  const guideMaterial = new THREE.LineBasicMaterial({ color: 7332801, transparent: true, opacity: 0.8 });
  const roomLines = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), guideMaterial);
  const lensMark = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.2, 16), new THREE.MeshBasicMaterial({ color: 16748868 }));
  const eyeMark = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 8), new THREE.MeshBasicMaterial({ color: 4784074 }));
  guide.add(roomLines, lensMark, eyeMark);
  let guideOn = true;
  const showGuide = () => {
    const want = guideOn && !!scene().userData.arcf9;
    if (want && !guide.parent) editor.sceneHelpers.add(guide);
    if (!want && guide.parent) guide.parent.remove(guide);
    updateGuide(read());
    editor.signals.sceneGraphChanged.dispatch();
  };
  function updateGuide(state) {
    const g = studio?.geom ?? geom;
    roomLines.scale.set(g.width, g.height, g.depth);
    roomLines.position.set(0, g.height / 2, -g.depth / 2);
    const lens = state.linked ? state.correction : state.mount;
    lensMark.position.set(lens.x, lens.height, -lens.depth);
    const axis = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(-lens.pitch * Math.PI / 180, -lens.yaw * Math.PI / 180, -lens.roll * Math.PI / 180, "YXZ"));
    lensMark.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), axis);
    eyeMark.position.set(state.audience.lateral, state.audience.level, -state.audience.forward);
  }
  on("objectChanged", (object, attribute) => {
    if (object !== scene() || attribute !== "userData") return;
    if (!guide.parent && guideOn && scene().userData.arcf9) showGuide();
    else if (guide.parent) updateGuide(read());
    session.layer?.update();
    session.dirty = true;
  });
  on("sceneGraphChanged", () => {
    session.dirty = true;
  });
  on("editorCleared", () => {
    closeAll();
    showGuide();
  });
  on("projectLoaded", () => showGuide());
  onCleanup(() => {
    guide.parent?.remove(guide);
    guide.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
  });
  showGuide();
  const panelRefreshers = /* @__PURE__ */ new Set();
  function refreshPanels() {
    for (const fn of panelRefreshers) fn();
    session.layer?.update();
  }
  on("objectChanged", (object) => {
    if (object === scene()) refreshPanels();
  });
  on("historyChanged", () => refreshPanels());
  const P = "arcf9.";
  const D = () => defaultState(geom);
  const numberField = (path, label, [min, max, step], extra = {}) => {
    const parts = path.split(".");
    return {
      path: P + path,
      label,
      min,
      max,
      step,
      slider: true,
      precision: step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : step >= 1e-3 ? 3 : 4,
      default: parts.reduce((o, k2) => o?.[k2], D()),
      ...extra
    };
  };
  const choiceField = (path, label, list, extra = {}) => ({
    path: P + path,
    label,
    options: Object.fromEntries(list.map((v, i) => [i, v])),
    default: path.split(".").reduce((o, k2) => o?.[k2], D()),
    keyable: false,
    ...extra
  });
  const switchField = (path, label, extra = {}) => ({ path: P + path, label, default: path.split(".").reduce((o, k2) => o?.[k2], D()), keyable: false, ...extra });
  const lensField = (key, label, extra = {}) => {
    const range = RANGES[key];
    const unit = { pitch: "\xB0", yaw: "\xB0", roll: "\xB0", fov: "\xB0", diameter: "%", cx: "%", cy: "%", b1: "", b2: "", b3: "" }[key] ?? "m";
    const field = numberField("correction." + key, label, range, { unit, ...extra });
    if (CARRY[key] || key === "fov") {
      field.get = () => read().correction[key];
      field.set = (_, value) => change((s) => {
        s.correction = setLensValue(s.correction, key, value);
      }, "Set " + label, true);
    }
    return field;
  };
  const fill = (element, ...children) => {
    element.append(...children.filter(Boolean));
    return element;
  };
  const status = () => h("p", { className: "addon-status" });
  const buttons = (list) => segmented(list);
  const fields = () => h("div", { className: "addon-fields" });
  const panel = (id, title, render, open = true) => addPanel({
    id,
    title,
    tab: "ARC F9",
    open,
    render(element, ui) {
      element.classList.add("arcf9-panel");
      const updates = [];
      const field = (spec, parent = element) => ui.field(spec, () => scene(), parent);
      const result = render(element, field, (fn) => updates.push(fn));
      const update = () => updates.forEach((fn) => fn(read()));
      panelRefreshers.add(update);
      update();
      return () => {
        panelRefreshers.delete(update);
        typeof result === "function" && result();
      };
    }
  });
  panel("studio", "Studio", (element, field, onUpdate) => {
    const info = status();
    const open = buttons([
      { id: "view", label: "Studio view", title: "Show the twin over the viewport with the monitor layers, views and pixel density probe.", run: () => session.layer ? closeStudio() : openStudio() },
      { id: "window", label: "Output window \u2197", title: "Open a separate feed for the projector. Double-click that window to fill its screen.", run: openWindow },
      { id: "full", label: "Fullscreen", title: "Show the warped feed over the editor. Escape returns.", run: openFullscreen }
    ], { toggles: true });
    const play = buttons([
      { id: "pause", label: "Pause", title: "Pause or resume the content. Space in the Studio view.", run: togglePause },
      { id: "guide", label: "Room guide", title: "Show the room outline, lens and audience eye in the viewport.", run: () => {
        guideOn = !guideOn;
        showGuide();
        refreshPanels();
      } },
      { id: "begin", label: "Use ARC F9 here", title: "Store ARC F9 settings in this scene with the defaults.", run: () => write(read(), "Use ARC F9") }
    ], { toggles: true });
    const layers = h("div", {});
    const pBar = layerBar("Projector", "projector"), mBar = layerBar("Monitor", "monitor");
    layers.append(pBar.dom, mBar.dom);
    const flags = buttons([
      { id: "led", label: "LED preview", title: "Preview a separate rear LED wall. This overrides spill in the preview only.", run: () => change((s) => {
        s.display.led = !s.display.led;
      }, "LED preview") },
      { id: "plain", label: "Inspect", title: "Hide projected light in the operator view only.", run: () => change((s) => {
        s.display.plain = !s.display.plain;
      }, "Inspect twin") }
    ], { toggles: true });
    fill(element, info, open, play, layers, flags);
    field({
      path: P + "play.output",
      label: "Play output",
      options: { projector: "Projector feed", twin: "Twin room", scene: "Scene camera" },
      default: "projector",
      keyable: false,
      title: "What Play mode and published pages show. Projector feed sends the warped frame, as an installation needs. Twin room shows the projection in the digital twin, for viewers without a projector."
    });
    field({
      path: P + "play.view",
      label: "Twin view",
      options: Object.fromEntries(VIEWS),
      default: "orbit",
      keyable: false,
      visible: () => read().play.output === "twin",
      title: "The first view of the twin in Play mode. Viewers can drag to look around."
    });
    field(switchField("play.drift", "Drift", { keyable: false, visible: () => read().play.output === "twin", title: "Turn the twin view slowly until a viewer drags, and again after 12 s." }));
    onUpdate((state) => {
      const g = studio?.geom ?? geom;
      info.textContent = studioError ? "Unable to load the twin \xB7 " + studioError.message : [g.width, g.depth, g.height].map((v) => v.toFixed(3)).join(" \xD7 ") + " m \xB7 " + (state.linked ? "SETUP" : "FIXED MOUNT") + " \xB7 " + (JSON.stringify(state.correction) === JSON.stringify(state.mount) || state.linked ? "Matched" : "Offset");
      open.press({ view: !!session.layer, window: [...session.outputs].some((o) => o.kind === "window"), full: [...session.outputs].some((o) => o.kind === "fullscreen") });
      play.press({ pause: !!studio?.paused, guide: guideOn, begin: !!scene().userData.arcf9 });
      play.label("pause", studio?.paused ? "Play" : "Pause");
      pBar.update(state.layers.projector);
      mBar.update(state.layers.monitor);
      flags.press({ led: state.display.led, plain: state.display.plain });
    });
  });
  panel("scene", "Scene & audience", (element, field, onUpdate) => {
    field({
      path: P + "source",
      label: "Content",
      options: Object.fromEntries(SOURCES.map((s) => [s, SOURCE_LABELS[s]])),
      default: "flow",
      keyable: false,
      title: "Flow field and Unstill are generated. Threeditor scene renders this scene from the audience eye. Image or movie maps a still or film."
    });
    const sceneBox = fields();
    field(switchField("scene.wallStage", "Wall stage", { title: "Render the scene orthographically onto the front wall instead of from the audience eye." }), sceneBox);
    const unstill = fields();
    const improvise2 = buttons([{ id: "go", label: "Improvise", title: "Generate another combination of performers, scores and colors.", run: () => change((s) => {
      s.unstill.seed = Math.floor(Math.random() * 1e4);
    }, "Improvise") }]);
    const take = status();
    unstill.append(improvise2, take);
    field({ path: P + "unstill.cast", label: "Performers", options: { 2: "Duet", 3: "Trio", 4: "Quartet" }, default: 3, keyable: false, title: "Performers on the front wall. Side walls use one fewer." }, unstill);
    field(numberField("unstill.tempo", "Tempo", [0.3, 2, 0.05], { unit: "\xD7" }), unstill);
    field(numberField("unstill.trail", "Trails", [0, 10, 0.5], { unit: "s" }), unstill);
    const media = fields();
    const mediaName = status();
    const fileInput = h("input", { type: "file", accept: "image/*,video/*", hidden: true });
    const mediaButtons = buttons([
      { id: "open", label: "Open file\u2026", title: "Open a local panoramic image or 360\xB0 movie for this session.", run: () => fileInput.click() },
      { id: "mute", label: "Muted", title: "Movies start muted. Click to hear the soundtrack if present.", run: () => {
        const v = studio?.media?.video;
        if (v) v.muted = !v.muted;
        refreshPanels();
      } }
    ]);
    fileInput.onchange = async () => {
      const file = fileInput.files[0];
      fileInput.value = "";
      if (!file) return;
      try {
        await ensureStudio();
        const m = await studio.loadMedia(file);
        session.mediaKey = m.url;
        change((s) => {
          s.source = "media";
          s.media.name = file.name;
          s.media.url = "";
          s.media.layout = Math.abs(m.ratio - 2) < 0.08 ? 0 : 1;
        }, "Open media");
      } catch (error) {
        notify("Media error \xB7 " + error.message);
      }
    };
    media.append(fileInput, mediaButtons, mediaName);
    field({ path: P + "media.url", label: "Media URL", default: "", title: "Address of an image or movie. It saves with the project; local files do not." }, media);
    field(choiceField("media.layout", "Mapping", MEDIA_LAYOUTS, { title: "Room fit keeps the horizon below the ceiling. Choose 360\xB0 panorama for free pan and tilt." }), media);
    field(numberField("media.azimuth", "Pan", [-180, 180, 0.1], { unit: "\xB0", visible: () => read().media.layout === 0 }), media);
    field(numberField("media.elevation", "Tilt", [-90, 90, 0.1], { unit: "\xB0", visible: () => read().media.layout === 0 }), media);
    const eye = fields();
    const eyeTitle = h("p", { className: "addon-status", textContent: "Audience eye \xB7 metres from the rear floor midpoint" });
    field(numberField("audience.lateral", "Right", AUDIENCE_RANGES.lateral, { unit: "m" }), eye);
    field(numberField("audience.level", "Height", AUDIENCE_RANGES.level, { unit: "m" }), eye);
    field(numberField("audience.forward", "Forward", AUDIENCE_RANGES.forward, { unit: "m" }), eye);
    fill(element, sceneBox, unstill, media, eyeTitle, eye);
    onUpdate((state) => {
      sceneBox.hidden = state.source !== "scene";
      unstill.hidden = state.source !== "unstill";
      media.hidden = state.source !== "media" && state.walls.mode !== 1;
      take.textContent = "Take #" + String(state.unstill.seed).padStart(4, "0");
      mediaName.textContent = studio?.media ? studio.media.name : state.media.name ? "Reopen " + state.media.name : "No media loaded";
      mediaButtons.label("mute", studio?.media?.video?.muted === false ? "Sound on" : "Muted");
    });
  });
  panel("walls", "Wall placement", (element, field, onUpdate) => {
    field(choiceField("walls.mode", "Placement", WALL_MODES, { title: "Wrap the main still or movie, or give each wall a separate file and rectangle." }));
    const wrap = fields();
    field(numberField("walls.shift", "Start", [0, 360, 1], { unit: "\xB0" }), wrap);
    const screens = fields();
    field(choiceField("walls.face", "Wall", WALLS, { title: "Coordinates start at the lower left as you face this wall from inside the room." }), screens);
    const wallName = status();
    const wallInput = h("input", { type: "file", accept: "image/*,video/*", hidden: true });
    const face = () => read().walls.face;
    const wallButtons = buttons([
      { id: "open", label: "Open\u2026", title: "Load a local still or muted looping video on the selected wall.", run: () => wallInput.click() },
      { id: "remove", label: "Remove", run: () => {
        studio?.releaseWall(face());
        change((s) => {
          s.walls.urls[face()] = "";
          s.walls.names[face()] = "";
        }, "Remove wall media");
      } },
      { id: "fit", label: "Fit aspect", run: () => change((s) => {
        const i = s.walls.face, r = studio?.films[i]?.ratio || 16 / 9, hh = Math.min(geom.height, wallWidth(i, geom) / r);
        s.walls.boxes[i] = [(wallWidth(i, geom) - hh * r) / 2, (geom.height - hh) / 2, hh * r, hh];
      }, "Fit wall") },
      { id: "fill", label: "Fill wall", run: () => change((s) => {
        s.walls.boxes[s.walls.face] = fullBox(s.walls.face, geom);
      }, "Fill wall") }
    ]);
    wallInput.onchange = async () => {
      const file = wallInput.files[0];
      wallInput.value = "";
      if (!file) return;
      try {
        await ensureStudio();
        const i = face();
        await studio.loadWall(i, file);
        session.wallKeys[i] = "";
        change((s) => {
          s.walls.names[i] = file.name;
          s.walls.urls[i] = "";
        }, "Open wall media");
      } catch {
        notify("Unable to open wall media");
      }
    };
    screens.append(wallInput, wallButtons, wallName);
    const urlRow = fields();
    screens.append(urlRow);
    field({ label: "URL", default: "", get: () => read().walls.urls[face()], set: (_, v) => change((s) => {
      s.walls.urls[s.walls.face] = v;
      s.walls.names[s.walls.face] = v.split("/").pop();
    }, "Wall media URL") }, urlRow);
    ["Left", "Base", "Width", "Height"].forEach((label, j) => field({
      label: label + " m",
      default: 0,
      type: "number",
      min: 0,
      max: 10,
      step: 0.01,
      precision: 2,
      get: () => read().walls.boxes[face()][j],
      set: (_, v) => change((s) => {
        const b = s.walls.boxes[s.walls.face];
        if (Number.isFinite(v)) b[j] = v;
        for (let i = 0; i < 2; i++) {
          const max = i ? geom.height : wallWidth(s.walls.face, geom);
          b[i + 2] = clamp(b[i + 2], 0.01, max);
          b[i] = clamp(b[i], 0, max - b[i + 2]);
        }
      }, "Wall rectangle", true)
    }, screens));
    fill(element, wrap, screens);
    onUpdate((state) => {
      wrap.hidden = state.walls.mode !== 1;
      screens.hidden = state.walls.mode !== 2;
      const i = state.walls.face, f = studio?.films[i];
      wallName.textContent = f?.name || (state.walls.names[i] ? "Relink \xB7 " + state.walls.names[i] : "Empty");
    });
  }, false);
  panel("twin", "Twin display", (element, field, onUpdate) => {
    field(choiceField("monitor.preview", "Monitor", PREVIEWS, { title: "Sampled reconstructs the projector raster. Ideal draws directly on the covered surfaces. Pixel density measures the virtual mount with the current raster." }));
    field(choiceField("display.finish", "Finish", FINISHES, { title: "The monitor surface finish. Original uses the room atlas baked in the Blender project." }));
    field({
      path: P + "display.studioLight",
      label: "Lighting",
      options: { true: "Studio", false: "Unlit" },
      default: true,
      keyable: false,
      type: "choice",
      get: () => String(read().display.studioLight),
      set: (_, v) => change((s) => {
        s.display.studioLight = v === "true" || v === true;
        s.layers.monitor.twin = true;
      }, "Twin lighting")
    });
    field(numberField("display.ambient", "Ambient", [0, 100, 1], { unit: "%", title: "Room illumination independent of projected content." }));
    field(choiceField("display.look", "Edges", EDGE_LOOKS, { title: "Clean room seams or illuminated architectural outlines. Shared by both Edges layers." }));
    field(numberField("display.edges", "Edge opacity", [0, 100, 1], { unit: "%", title: "How strongly the Edges layers draw. 0% turns them off." }));
    field(numberField("display.bloom", "Glow", [0, 150, 1], { unit: "%", visible: () => read().display.look > 0 && read().display.edges > 0 }));
    field(choiceField("display.send", "Projector", FINISHES, { title: "What the projector Twin layer sends. Turn on Twin in the projector layers to project it." }));
    field(switchField("display.hardware", "Projector model", { title: "Include the physical projector model in the view and still render." }));
    const still = buttons([1920, 3840].map((w) => ({
      id: "w" + w,
      label: "Scene PNG \xB7 " + w,
      title: "Save the Studio view and layers without interface elements.",
      run: async () => {
        if (!studio || !session.layer) return notify("Open the Studio view first");
        if (session.editing) return notify("Finish calibration to render the room view");
        try {
          download("scene-" + session.view + "-" + w + ".png", await studio.scenePNG(w));
        } catch (error) {
          notify(error.message);
        }
        session.dirty = true;
      }
    })));
    const full = buttons([{
      id: "inspect",
      label: "Inspect full texture",
      title: "Inspect the full-color texture without projection or coverage masking.",
      run: () => change((s) => {
        s.display.plain = false;
        s.layers.monitor = { twin: true, edges: s.layers.monitor.edges, grid: false, content: false };
        s.display.ambient = 100;
        s.monitor.preview = 1;
      }, "Inspect full texture")
    }]);
    fill(element, full, still);
    onUpdate(() => {
    });
  }, false);
  panel("grid", "Grid", (element, field, onUpdate) => {
    const label = status();
    element.append(label);
    field(choiceField("grid.mode", "Spacing", ["Square cells", "Fit room"], { title: "Use equal physical spacing or fit a chosen number of cells between opposite room boundaries." }));
    field(choiceField("grid.ink", "Palette", ["By surface", "White", "Cyan"]));
    field(numberField("grid.spacing", "Spacing", GRID_RANGES.spacing, { unit: "cm", visible: () => !read().grid.mode }));
    for (const [key, l] of [["nx", "Width"], ["ny", "Height"], ["nz", "Depth"]]) field(numberField("grid." + key, l, GRID_RANGES[key], { visible: () => !!read().grid.mode }));
    field(numberField("grid.weight", "Line width", GRID_RANGES.weight, { unit: "mm" }));
    field(numberField("grid.dotSize", "Dot size", GRID_RANGES.dotSize, { unit: "mm" }));
    for (const [key, l] of [["ox", "Right"], ["oy", "Up"], ["oz", "Forward"]]) field(numberField("grid." + key, l, GRID_RANGES[key], { unit: "cm" }));
    field(numberField("grid.levelGrid", "Intensity", GRID_RANGES.levelGrid, { unit: "%" }));
    for (const [key, l] of [["lines", "Lines"], ["dots", "Dots"], ["edges", "Seam highlights"], ["tint", "Background tint"]]) field(switchField("grid." + key, l));
    element.append(buttons([{ id: "reset", label: "Reset grid", title: "Reset only the grid to its original half-meter setting.", run: () => change((s) => {
      s.grid = { ...GRID_DEFAULTS };
    }, "Reset grid") }]));
    onUpdate((state) => {
      label.textContent = gridLabel(state.grid);
    });
  }, false);
  panel("lens", "Lens", (element, field, onUpdate) => {
    field({
      path: P + "correction.law",
      label: "Law",
      options: Object.fromEntries(LAWS.map((l, i) => [i, l])),
      default: 0,
      keyable: false,
      title: "How angle maps to distance from the image center. Use the same law as the physical projector when known.",
      get: () => read().correction.law,
      set: (_, v) => change((s) => {
        s.correction.law = Number(v);
        if (s.correction.law === 3) s.correction.fov = Math.min(180, s.correction.fov);
      }, "Lens law")
    });
    field({
      label: "Preset",
      options: { ...Object.fromEntries(PRESETS.map((p, i) => [i, p.name])), 4: "Custom" },
      default: 0,
      type: "choice",
      keyable: false,
      title: "Compare 212\xB0 and 180\xB0 at the same circle size. Legacy recalls the earlier cropped 180\xB0 approximation. These are estimates.",
      get: () => {
        const i = presetIndex(read().correction);
        return i < 0 ? 4 : i;
      },
      set: (_, v) => {
        const p = PRESETS[Number(v)];
        if (p) change((s) => {
          Object.assign(s.correction, { fov: p.fov, diameter: p.diameter, pitch: p.pitch, law: 0 });
        }, "Lens preset");
      }
    });
    for (const [k2, l] of [["pitch", "Pitch"], ["yaw", "Yaw"], ["roll", "Roll"], ["fov", "Field"], ["diameter", "\xD8 / height"], ["cx", "Shift X"], ["cy", "Shift Y"]]) field(lensField(k2, l));
    const poly = fields();
    for (const k2 of ["b1", "b2", "b3"]) field(lensField(k2, "Curve " + k2, { visible: () => read().correction.law === 4 }), poly);
    const place = h("p", { className: "addon-status", textContent: "Projector and lens \xB7 metres, right / height / forward" });
    const pos = fields();
    for (const [k2, l] of [["bx", "Housing R"], ["bh", "Housing H"], ["bd", "Housing F"], ["x", "Lens R"], ["height", "Lens H"], ["depth", "Lens F"]]) field(lensField(k2, l), pos);
    const mount = fields();
    field(switchField("linked", "Link to mount", { title: "Link the correction and virtual optics to explore coverage. Unlink to simulate a fixed installation." }), mount);
    field(switchField("rearSpill", "Rear spill", { title: "Let rays land on the rear wall. Turn off to mask that wall when using a separate LED." }), mount);
    const actions = buttons([
      { id: "mount", label: "Use current pose", title: "Copy all current lens and housing settings to the virtual projector once.", run: () => change((s) => {
        s.mount = { ...s.correction };
      }, "Use current pose") },
      { id: "restore", label: "Restore wide mount", title: "Return the simulated installation to the wide preset and keep the correction separate.", run: () => change((s) => {
        s.linked = false;
        s.mount = defaultLens(geom);
      }, "Restore wide mount") },
      { id: "reset", label: "Reset", title: "Restore wide-angle estimates and the original twin coordinates for the correction.", run: () => change((s) => {
        s.correction = defaultLens(geom);
      }, "Reset lens") }
    ]);
    const lensName = h("input", { className: "Input", placeholder: "Lens name", maxLength: 48 });
    const lensMenu = h("select", { className: "Select", ariaLabel: "Saved lenses" });
    const lensFileInput = h("input", { type: "file", accept: ".json,application/json", hidden: true });
    const lensButtons = buttons([
      { id: "save", label: "Save lens", run: () => {
        const s = read(), list = loadList(LENS_STORE);
        const name = uniqueName(lensName.value.trim() || LAWS[s.correction.law] + " \xB7 " + s.correction.fov + "\xB0", list);
        try {
          saveList(LENS_STORE, [{ name, data: lensFile(s) }, ...list]);
        } catch {
          return say("Storage unavailable. Use Export lens JSON.");
        }
        lensName.value = "";
        say("Saved lens \xB7 " + name);
        refreshPanels();
      } },
      { id: "apply", label: "Apply", run: () => {
        const r = loadList(LENS_STORE)[lensMenu.selectedIndex];
        try {
          restoreLens(r?.data);
        } catch {
          say("Invalid lens preset");
        }
      } },
      { id: "export", label: "Export", run: () => download("lens.json", new Blob([JSON.stringify(lensFile(read()), null, 2)], { type: "application/json" })) },
      { id: "import", label: "Import", run: () => lensFileInput.click() }
    ]);
    lensFileInput.onchange = async () => {
      try {
        restoreLens(await readJSONFile(lensFileInput));
      } catch {
        say("Invalid lens file \xB7 settings unchanged");
      }
    };
    fill(element, poly, place, pos, mount, actions, h("p", { className: "addon-status", textContent: "Saved lenses" }), lensName, lensMenu, lensButtons, lensFileInput);
    onUpdate((state) => {
      const list = loadList(LENS_STORE);
      lensMenu.replaceChildren(...list.length ? list.map((r, i) => h("option", { value: i, textContent: r.name })) : [h("option", { value: "", textContent: "No saved lenses" })]);
      lensMenu.disabled = !list.length;
      lensButtons.disable({ apply: !list.length });
      poly.hidden = state.correction.law !== 4;
    });
  }, false);
  panel("pins", "Pins", (element, field, onUpdate) => {
    const calibrate2 = buttons([{ id: "edit", label: "Calibrate", title: "Edit pins in the Studio view, or press K in an output. Done restores your projector layers.", run: pins.toggle }], { toggles: true });
    const editRow = buttons([
      { id: "next", label: "Next \u2192", title: "Select the next landmark and highlight it on the projector. N.", run: pins.next },
      { id: "keep", label: "Pin", title: "Record a point that already lands correctly. P.", run: pins.keep },
      { id: "unpin", label: "Unpin", title: "Remove the selected pin. Delete.", run: pins.unpin },
      { id: "clear", label: "Clear", run: pins.clear }
    ]);
    const readout = status(), fold = h("p", { className: "addon-status arcf9-warn", textContent: "Fold risk near a pin \xB7 broaden influence or remove a bad observation", hidden: true });
    field(choiceField("calibration.density", "Handles", DENSITY, { title: "Reveal seam points and grid intersections inside the estimated footprint. 1, 2, 3." }));
    field(switchField("calibration.warp", "Warp", { title: "Toggle the local warp. Leave it off to inspect the lens fit alone." }));
    field(numberField("calibration.reach", "Influence", [3, 45, 1], { unit: "%", keyable: false, title: "Radius of the local correction as a percentage of the image height." }));
    const fit = buttons([
      { id: "fit", label: "Fit lens", title: "Fit orientation and image diameter at the current position and field. Polynomial also fits three curve controls.", run: () => {
        const s = read();
        try {
          checkFit(s.correction, s.calibration.anchors);
        } catch (error) {
          return say(error.message);
        }
        applyFit(fitLens(s.correction, s.calibration.anchors, studio?.rt.height ?? 1080));
      } },
      { id: "compare", label: "Compare lenses", title: "Use at least nine measured points. Each point is predicted from the others. Click a result to apply it.", run: () => {
        const s = read();
        try {
          const results = compareLenses(s.correction, s.calibration.anchors, studio?.rt.height ?? 1080);
          scores.replaceChildren(...results.map((r) => h("button", {
            className: "Button",
            disabled: !isFinite(r.score),
            onclick: () => applyFit(r.fit),
            textContent: r.name + " \xB7 " + (isFinite(r.score) ? r.score.toFixed(2) + " px" : "Clipped")
          })));
        } catch (error) {
          say(error.message);
        }
      } }
    ]);
    const scores = h("div", { className: "arcf9-scores" });
    function applyFit({ s, error }) {
      if (!fitKeepsPins(s, read().calibration.anchors)) return say("Fit loses a target. Check the field or lens center.");
      change((next) => {
        next.correction = s;
      }, "Fit lens");
      say("Lens fit \xB7 " + error.toFixed(2) + " px RMS before local warp");
    }
    const calName = h("input", { className: "Input", placeholder: "Calibration name", maxLength: 48 });
    const calMenu = h("select", { className: "Select", ariaLabel: "Saved calibrations" });
    const calFile = h("input", { type: "file", accept: ".json,application/json", hidden: true });
    const keep = buttons([{ id: "keep", label: "Keep current lens on restore", run: () => {
      session.keepLens = !session.keepLens;
      refreshPanels();
    } }], { toggles: true });
    const library = buttons([
      { id: "save", label: "Save", title: "Save a new snapshot in this browser. S while calibrating.", run: () => {
        saveCalibration(calName.value);
        calName.value = "";
      } },
      { id: "restore", label: "Restore", title: "Restore calibration, grid and raster while keeping the current scene and wall media.", run: () => pinsHost.restore(calMenu.value) },
      { id: "export", label: "Export", run: () => download("calibration.json", new Blob([JSON.stringify(makeCalibration(read(), geom), null, 2)], { type: "application/json" })) },
      { id: "import", label: "Import", run: () => calFile.click() }
    ]);
    calFile.onchange = async () => {
      try {
        recall(await readJSONFile(calFile));
      } catch {
        say("Invalid calibration file");
      }
    };
    fill(element, calibrate2, editRow, readout, fold, fit, scores, h("p", { className: "addon-status", textContent: "Saved calibrations" }), calName, calMenu, library, keep, calFile);
    onUpdate((state) => {
      calibrate2.press({ edit: session.editing });
      calibrate2.label("edit", session.editing ? "Done" : "Calibrate");
      editRow.disable({ next: !session.editing, keep: !session.editing, unpin: !session.editing });
      const c = studio?.calibration;
      const sel = session.selected;
      readout.textContent = state.calibration.anchors.length + " / " + MAX_PINS + " pins" + (c ? " \xB7 Lens RMS " + c.rms.toFixed(1) + " px" + (c.outside ? " \xB7 Outside lens" : "") : "") + (session.editing && sel ? " \xB7 XYZ m " + [sel[0], sel[1], -sel[2]].map((x) => x.toFixed(2)).join(" \xB7 ") : "");
      fold.hidden = !c?.fold;
      const list = loadList(CAL_STORE);
      calMenu.replaceChildren(...list.length ? list.map((r) => h("option", { value: r.id, textContent: r.name })) : [h("option", { value: "", textContent: "No saved calibrations" })]);
      calMenu.disabled = !list.length;
      library.disable({ restore: !list.length });
      keep.press({ keep: session.keepLens });
    });
  }, false);
  panel("output", "Output", (element, field, onUpdate) => {
    field({ path: P + "raster", label: "Raster", options: { 1920: "1920 \xD7 1080", 3840: "3840 \xD7 2160" }, default: 1920, keyable: false, title: "Raster size for projector output, EXR and PNG." });
    field({ path: P + "monitor.samples", label: "Sampling", options: { 1: "1\xD7 filtered", 4: "4\xD7 supersample" }, default: 1, keyable: false, title: "Four subpixel evaluations per projector pixel reduce aliasing at extra GPU cost." });
    const profileFile = h("input", { type: "file", accept: ".json,application/json", hidden: true });
    profileFile.onchange = async () => {
      try {
        loadProfile(await readJSONFile(profileFile));
      } catch (error) {
        notify("Invalid ARC F9 profile \xB7 keeping current settings" + (error?.message ? " \xB7 " + error.message : ""));
      }
    };
    const files = buttons([
      { id: "save", label: "Save JSON", title: "Download the correction, mount, audience, grid, pins and display as an ARC F9 Studio profile.", run: () => download("profile.json", new Blob([JSON.stringify(makeProfile(read(), geom), null, 2)], { type: "application/json" })) },
      { id: "load", label: "Load JSON", title: "Load an ARC F9 Studio profile or calibration.", run: () => profileFile.click() }
    ]);
    const exports = buttons([
      { id: "exr", label: "XYZ map \xB7 EXR", title: "Download a float EXR containing room XYZ in metres and a coverage mask.", run: async () => {
        try {
          await ensureStudio();
          syncStudio();
          download("XYZ-" + studio.rt.width + ".exr", await studio.xyzEXR());
        } catch (error) {
          notify("Export failed \xB7 " + error.message);
        }
        session.dirty = true;
      } },
      { id: "png", label: "Projector PNG", title: "Save the projector layers as a warped PNG. Monitor layers are excluded.", run: async () => {
        try {
          await ensureStudio();
          syncStudio();
          studio.content = scene();
          const s = read();
          const active = LAYERS.filter((k2) => s.layers.projector[k2]).map((k2) => LAYER_LABELS[k2]).join("-") || "Black";
          download("projector-" + active + "-" + studio.rt.width + ".png", await studio.projectorPNG());
        } catch (error) {
          notify(error.message);
        }
        session.dirty = true;
      } }
    ]);
    const note = h("p", { className: "addon-status arcf9-warn", textContent: "Model estimate \xB7 No physical calibration" });
    fill(element, files, exports, note, profileFile);
    onUpdate((state) => {
      note.hidden = state.calibration.anchors.length > 0;
    });
  }, false);
  const openForProject = () => {
    if (scene().userData.arcf9 && !session.layer) openStudio();
  };
  openForProject();
  on("projectLoaded", () => setTimeout(openForProject));
  addCommand({ id: "studio", label: "ARC F9: Studio View", run: () => session.layer ? closeStudio() : openStudio() });
  addCommand({ id: "present", label: "ARC F9: Present", run: present });
  addCommand({ id: "output", label: "ARC F9: Output Window", run: openWindow });
  addCommand({ id: "fullscreen", label: "ARC F9: Fullscreen Output", run: openFullscreen });
  addCommand({ id: "calibrate", label: "ARC F9: Calibrate", run: pins.toggle });
  addToolbarButton({
    id: "studio",
    title: "ARC F9 Studio view",
    glyph: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>',
    run: () => session.layer ? closeStudio() : openStudio(),
    pressed: () => !!session.layer
  });
  addTool({
    name: "state",
    readOnly: true,
    description: "Read the ARC F9 settings stored in the scene: lens correction, mount, audience, grid, pins, layers and content source.",
    run: () => read()
  });
  addTool({
    name: "set",
    description: 'Change ARC F9 settings (undoable). values is a partial state merged into scene.userData.arcf9, for example { source: "scene", correction: { pitch: 10 } }.',
    inputSchema: { type: "object", properties: { values: { type: "object" } }, required: ["values"] },
    run: ({ values }) => {
      write(normalizeState({ ...read(), ...values, correction: { ...read().correction, ...values.correction } }, geom), "ARC F9 via agent");
      return read();
    }
  });
  addTool({
    name: "profile",
    readOnly: true,
    description: "The current settings as an ARC F9 Studio profile (arc-f9-2 JSON).",
    run: () => makeProfile(read(), geom)
  });
}

// src/runtime.js
function runtimeHalf(ctx, { GLTFLoader: GLTFLoader2, OrbitControls: OrbitControls2, EXRExporter: EXRExporter2, assets }) {
  const { engine, THREE, scene, renderer } = ctx;
  const initial = normalizeState(scene?.userData?.arcf9);
  if (!scene?.userData?.arcf9 || !["projector", "twin"].includes(initial.play.output)) return;
  const twin = initial.play.output === "twin";
  const host = renderer?.domElement?.parentElement;
  if (!host || typeof document === "undefined") return;
  const studio = new Studio({ THREE, GLTFLoader: GLTFLoader2, OrbitControls: OrbitControls2, EXRExporter: EXRExporter2, assets, notify: (message) => console.warn("ARC F9:", message) });
  const canvas = studio.canvas;
  canvas.className = "arcf9-output";
  canvas.style.cssText = `position:absolute;inset:0;width:100%;height:100%;background:#000;z-index:1;pointer-events:${twin ? "auto" : "none"};touch-action:none`;
  if (getComputedStyle(host).position === "static") host.style.position = "relative";
  host.append(canvas);
  let ready = false, last = "", mediaKey = "";
  const wallKeys = ["", "", "", ""];
  let controls = null, view = null, idleSince = 0, toggle = null;
  const VIEW_IDS = ["orbit", "inside", "back", "under"];
  const showView = (id) => {
    view = id;
    studio.setView(id, controls);
    controls.autoRotate = !!initial.play.drift;
    controls.autoRotateSpeed = id === "inside" ? 0.35 : 0.5;
    toggle?.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === id)));
  };
  studio.ready.then(() => {
    if (twin) {
      controls = new OrbitControls2(studio.camera, canvas);
      controls.addEventListener("start", () => {
        controls.autoRotate = false;
        idleSince = Infinity;
      });
      controls.addEventListener("end", () => {
        idleSince = performance.now();
      });
      toggle = viewToggle(host, (id) => showView(id));
    }
    ready = true;
  }).catch((error) => {
    console.error("ARC F9:", error);
    canvas.remove();
  });
  const sync = () => {
    const state = normalizeState(scene.userData.arcf9, studio.geom);
    const key = JSON.stringify(state);
    if (key === last) return;
    last = key;
    studio.apply(state);
    if (state.media.url && state.media.url !== mediaKey && !state.media.url.startsWith("blob:")) {
      mediaKey = state.media.url;
      studio.loadMedia(state.media.url).catch((error) => console.warn("ARC F9 media:", error.message));
    }
    state.walls.urls.forEach((u, i) => {
      if (u && u !== wallKeys[i] && !u.startsWith("blob:")) {
        wallKeys[i] = u;
        studio.loadWall(i, u).catch(() => {
        });
      }
    });
    studio.playMedia();
  };
  const draw = () => {
    if (!ready) return;
    sync();
    studio.content = scene;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h2 = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (twin) {
      if (!view) showView(VIEW_IDS.includes(initial.play.view) ? initial.play.view : "orbit");
      if (initial.play.drift && !controls.autoRotate && performance.now() - idleSince > 12e3) controls.autoRotate = true;
      const cam = studio.camera;
      const fov = view === "inside" ? w < h2 ? Math.min(115, 2 * Math.atan(Math.tan(Math.PI * 50 / 180) * h2 / w) * 180 / Math.PI) : 77 : cam.fov;
      if (cam.fov !== fov) {
        cam.fov = fov;
        cam.updateProjectionMatrix();
      }
      controls.update();
      studio.frame({ view: { width: w, height: h2 } });
    } else studio.present(w, h2);
  };
  const original = engine.render;
  engine.render = function(drawScene) {
    if (!ready) return original.call(this, drawScene);
    return original.call(this, draw);
  };
  return {
    start() {
      studio.setPaused(false);
    },
    update(_engine, _time, delta) {
      studio.advance(Math.min(delta, 0.08));
    },
    stop() {
      studio.setPaused(true);
    },
    dispose() {
      engine.render = original;
      controls?.dispose();
      toggle?.remove();
      canvas.remove();
      studio.dispose();
    }
  };
}
function viewToggle(host, choose) {
  const bar = document.createElement("div");
  bar.className = "arcf9-viewtoggle";
  bar.style.cssText = "position:absolute;top:max(12px,env(safe-area-inset-top));left:max(12px,env(safe-area-inset-left));z-index:3;display:flex;border:1px solid rgba(255,255,255,.35);border-radius:999px;overflow:hidden;font:600 13px system-ui,sans-serif;backdrop-filter:blur(6px)";
  for (const [id, label] of [["inside", "Inside"], ["orbit", "Room"]]) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.dataset.view = id;
    b.style.cssText = "appearance:none;border:0;padding:8px 14px;color:#eee;background:rgba(0,0,0,.45);cursor:pointer";
    b.addEventListener("click", () => choose(id));
    bar.append(b);
  }
  const style = document.createElement("style");
  style.textContent = '.arcf9-viewtoggle button[aria-pressed="true"]{background:rgba(255,255,255,.88)!important;color:#111!important}';
  bar.append(style);
  host.append(bar);
  return bar;
}

// src/addon.js
var HOSTED = "https://languel.github.io/parietart/addons/";
var VERSION = "0.1.0";
function assetsBase(addon, options = {}) {
  if (options.assets) return new URL(options.assets.replace(/\/?$/, "/"), typeof document !== "undefined" ? document.baseURI : HOSTED).href;
  const fetched = (url) => typeof url === "string" && /^https?:/.test(url);
  const from = fetched(import.meta.url) ? import.meta.url : fetched(addon?.url) ? addon.url : HOSTED + "arcf9.js";
  return new URL("arcf9/assets/", from).href;
}
var libs = { GLTFLoader, OrbitControls, EXRExporter };
var addon_default = {
  id: "parietart.arcf9",
  name: "ARC F9",
  version: VERSION,
  description: "ARC F9 Studio in threeditor: the white twin of the ARC F9 room, a fisheye projector with lens fitting and pin calibration, and the warped projector output, with the scene as content.",
  options: {
    assets: { type: "string", default: "", label: "Twin assets URL", preference: true }
  },
  editor(ctx) {
    return editorHalf(ctx, { ...libs, assets: assetsBase(ctx.addon, ctx.options) });
  },
  runtime(ctx) {
    return runtimeHalf(ctx, { ...libs, assets: assetsBase(ctx.addon, ctx.options) });
  }
};
export {
  HOSTED,
  VERSION,
  assetsBase,
  addon_default as default
};
