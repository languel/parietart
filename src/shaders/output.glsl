uniform vec2 resolution;
uniform int samples;
uniform int source;
uniform bool staged;
uniform mat3 panBasis;
uniform bool isMovie,flatMedia,roomFit;
uniform float mediaRatio;
uniform float clock;
uniform bool guides,architecture,content,xyz;
uniform sampler2D pano,wallL,wallR,wallF,wallB,ceilingTex;
uniform samplerCube sceneCube;
uniform sampler2D atlasTex,stoneTex,floorTex;
uniform int twinStyle;
uniform bool sendEdges;
uniform int edgeLook;
uniform float glowPower;
uniform float edgeOpacity; // 0 hides the Edges layers, 1 draws them fully
vec2 inkGlow(sampler2D ink,vec2 uv){
 float core=texture(ink,uv).a;
 float nearGlow=textureLod(ink,uv,3.2).a;
 float farGlow=textureLod(ink,uv,5.0).a;
 return vec2(core,.32*nearGlow+.24*farGlow);
}
vec2 architecturalInk(vec3 p){
 float x=.5+.5*p.x/room.x,y=1.-p.y/room.y,z=-p.z/room.z;
 if(abs(p.x+room.x)<.0001)return inkGlow(wallL,vec2(z,y));
 if(abs(p.x-room.x)<.0001)return inkGlow(wallR,vec2(1.-z,y));
 if(p.y>room.y-.0001)return inkGlow(ceilingTex,vec2(z,1.-x));
 if(p.z<.0001-room.z)return inkGlow(wallF,vec2(x,y));
 if(p.z>-.0001)return inkGlow(wallB,vec2(1.-x,y));
 return vec2(0.);
}
// The two smallest distances to room planes describe proximity to a seam.
float seamDistance(vec3 p){
 vec3 d=max(vec3(0.),vec3(room.x-abs(p.x),min(p.y,room.y-p.y),min(-p.z,p.z+room.z)));
 return max(min(d.x,d.y),min(max(d.x,d.y),d.z));
}
vec3 edgeStyle(vec3 color,vec3 p){
 float d=seamDistance(p);
 float aa=clamp(fwidth(d)*.5,.001,.075);
 float width=max(.014,aa*1.4);
 float line=1.-smoothstep(width-aa,width+aa,d);
 if(sendEdges){
  // Plane crossing times vary smoothly even at grazing incidence.
  vec3 ray=p-origin;
  vec3 bound=mix(vec3(-room.x,0.,-room.z),vec3(room.xy,0.),step(vec3(0.),ray));
  vec3 rates=abs(ray)/max(abs(bound-origin),vec3(.00001));
  vec3 diff=rates.xyz-rates.yzx;
  vec3 px=abs(diff)/max(fwidth(diff),vec3(.000001));
  vec3 nearPair=step(vec3(.94),max(rates.xyz,rates.yzx));
  float edgePx=min(min(px.x+100.*(1.-nearPair.x),px.y+100.*(1.-nearPair.y)),px.z+100.*(1.-nearPair.z));
  line=max(line,1.-smoothstep(1.4,2.5,edgePx));
 }
 if(edgeLook==0)return mix(color,vec3(1.,.97,.87),line);
 vec2 ink=architecturalInk(p);
 vec3 hue=edgeLook==2?vec3(.015,.72,1.):edgeLook==3?vec3(1.,.24,.018):vec3(1.,.86,.63);
 vec3 hot=mix(hue,vec3(1.),edgeLook==1?.68:.33);
 float core=max(line,ink.x);
 float halo=ink.y+.48*exp(-d*33.)+.085*exp(-d*8.);
 return mix(color+hue*glowPower*halo,hot,clamp(core*1.12,0.,1.));

}
vec3 highlight(vec3 color,vec3 p){
 if(edgeOpacity<=0.)return color;
 return mix(color,edgeStyle(color,p),edgeOpacity);
}
// Match the six GLB faces and the original unfolded room atlas.
// x, y and z increase to the right, up and forward respectively.
vec3 finishAt(vec3 p,int style){
 vec3 t=clamp(vec3(.5+.5*p.x/room.x,p.y/room.y,-p.z/room.z),0.,1.);
 float x=t.x,y=t.y,z=t.z;
 vec2 sheet;
 if(style==3)return vec3(.8);
 if(abs(abs(p.x)-room.x)<.0001){
  if(style==2)sheet=vec2(.375+.25*y,p.x<0.?.75-.25*z:.25*z);
  else if(p.x<0.)return texture(wallL,vec2(z,1.-y)).rgb;
  else return texture(wallR,vec2(1.-z,1.-y)).rgb;
 }else if(p.y<.0001||p.y>room.y-.0001){
  if(style==2)sheet=vec2(y<.5?.125+.25*z:.875-.25*z,.5-.25*x);
  else if(y>.5)return texture(ceilingTex,vec2(z,1.-x)).rgb;
  else if(style==1)return texture(stoneTex,vec2(z,x)).rgb;
  else return texture(floorTex,vec2(z,x)).rgb;
 }else{
  if(style==2)sheet=vec2(.375+.25*y,z<.5?.75+.25*x:.5-.25*x);
  else if(z<.5)return texture(wallB,vec2(1.-x,1.-y)).rgb;
  else return texture(wallF,vec2(x,1.-y)).rgb;
 }
 return texture(atlasTex,sheet).rgb;
}
vec3 flow(vec3 p){
 vec3 d=normalize(p-vec3(0.,1.25,-room.z*.5));
 float t=clock*.35;
 vec3 q=2.1*d;
 for(int i=1;i<=4;i++){
  float f=float(i);
  q+=.38/f*sin(f*q.yzx*1.9+t+cos(q.zxy*f*.83-t));
 }
 float v=q.y+.35*q.x+.32*sin(q.z*3.+t);
 float u=18.*v;
 float phase=abs(fract(u)-.5);
 float fil=1.-smoothstep(.01,.025+min(.45,fwidth(u)*.52),phase);
 float env=pow(.5+.5*cos(4.*v+t*2.),3.);
 vec3 tone=mix(vec3(.055,.29,1.),vec3(.05,1.,.71),.5+.5*sin(2.8*v-t+q.z));
 tone=mix(tone,vec3(1.,.35,.09),smoothstep(.65,1.,sin(q.x+v*2.+t)));
 return (.03+.97*env)*tone*(.09+.88*fil/(1.+fwidth(u))+.14*pow(.5+.5*sin(u*2.+q.x),4.));
}
// Integral of a repeating stripe, in meters.
uniform vec3 pitchGrid,originGrid;
uniform vec4 pen;
uniform int gridColor;
uniform float gridLevel;
vec2 stripe(vec2 x, vec2 period){
 vec2 n=floor(x/period+.5);
 return n*pen.x+clamp(x-period*n+.5*pen.x,0.,pen.x);
}
vec3 marks(vec3 p){
 vec3 gap=vec3(room.x-abs(p.x),min(p.y,room.y-p.y),min(-p.z,room.z+p.z));
 vec2 xy,period,offset;vec3 ink;float edge;
 if(gap.x<.0001){
  period=pitchGrid.zy;offset=originGrid.zy;xy=vec2(-p.z,p.y);edge=min(gap.z,gap.y);
  ink=p.x<0.?vec3(.08,1.,.55):vec3(.92,.26,1.);

 }else if(gap.y<.0001){
  period=pitchGrid.xz;offset=originGrid.xz;xy=vec2(p.x,-p.z);edge=min(gap.z,gap.x);
  ink=p.y<.1?vec3(.13,.44,1.):vec3(1.,.7,.17);

 }else{
  period=pitchGrid.xy;offset=originGrid.xy;xy=p.xy;edge=min(gap.x,gap.y);ink=vec3(1.,.23,.11);
  if(p.z>-.001)ink=vec3(.22,.86,1.);
 }
 xy-=offset;vec2 dist=abs(xy-period*floor(xy/period+.5));
 vec2 span=max(fwidth(xy),vec2(.0002));
 vec2 lines=clamp((stripe(xy+.5*span,period)-stripe(xy-.5*span,period))/span,0.,1.);
 float width=max(span.x,span.y);
 float aa=max(.0001,.5*width);float dotMask=(1.-smoothstep(pen.y-aa,pen.y+aa,length(dist)))*min(1.,1.3*pen.y/width);
 float trim=1.-smoothstep(.012,.026,edge);

 if(gridColor==1)ink=vec3(1.);
 if(gridColor==2)ink=vec3(.03,.92,1.);
 vec3 grid=ink*gridLevel*(.021*pen.w+.43*max(lines.x,lines.y)+.68*dotMask+trim*pen.z);
 vec3 twin=architecture?finishAt(p,twinStyle-1):vec3(0.);
 return (guides?grid:vec3(0.))+(architecture?twin:vec3(0.));
}
uniform int wallMode;
uniform vec4 boxes[4];
uniform sampler2D film0,film1,film2,film3;
uniform float wrapShift;
vec3 panels(vec3 p){
 int i=0;
 float u=p.x+room.x;
 float start=0.;
 if(abs(p.x-room.x)<.0001){i=1;u=room.z+p.z;start=2.*room.x;}
 else if(abs(p.x+room.x)<.0001){i=3;u=-p.z;start=4.*room.x+room.z;}
 else if(abs(p.z)<.0001){i=2;u=room.x-p.x;start=2.*room.x+room.z;}
 else if(abs(p.z+room.z)>.0001)return vec3(0.);
 if(wallMode==1){
  vec4 a=texture2D(pano,vec2(fract((start+u)/(4.*room.x+2.*room.z)+wrapShift),p.y/room.y));
  return (isMovie?sRGBTransferEOTF(a).rgb:a.rgb)*a.a;
 }
 vec4 b=boxes[i];
 vec2 uv=(vec2(u,p.y)-b.xy)/b.zw;
 if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return vec3(0.);
 vec4 a=i==0?texture2D(film0,uv):i==1?texture2D(film1,uv):i==2?texture2D(film2,uv):texture2D(film3,uv);
 return a.rgb*a.a;
}
uniform int exhibit;
uniform vec3 subject;
vec3 desert(vec3 d){
 float x=fract(.66+atan(d.x,-d.z)/(2.*PI)),y=.84+asin(clamp(d.y,-1.,1.))/1.43;
 vec3 sky=mix(vec3(.65,.39,.19),vec3(.14,.055,.025),smoothstep(.87,1.85,y));
 vec3 photo=texture2D(pano,vec2(x,min(y,.997))).rgb;
 // Use a continuous strip of the terrain below the irregular photo boundary.
 vec3 soil=texture2D(pano,vec2(.37+.51*abs(2.*x-1.),.14+.38*abs(y))).rgb;
 vec3 base=mix(soil*.72,photo,smoothstep(.70,.81,y));
 base=mix(base,sky,smoothstep(.90,.985,y));
 vec3 ground=eye+d*(eye.y-subject.y)/max(-d.y,.001)-subject;
 if(staged)ground.z*=3.5;
 return base*(1.-.89*exp(-2.1*dot(ground.xz,ground.xz)));
}
vec3 river(vec3 d){
 float t=clock*.26;
 vec3 water=vec3(.004,.097,.123)*pow(.8+.55*d.y,3.);
 float u=atan(d.x,-d.z),v=asin(clamp(d.y,-1.,1.));
 float rays=sin(27.*u+3.*sin(6.*u+t)+v*2.)*.5+.5;
 water+=vec3(.025,.18,.16)*pow(rays,4.)*smoothstep(-.5,1.,d.y);
 for(int i=1;i<=3;i++){
  float f=float(i);
  vec2 p=vec2(u,v)*vec2(13.,13.)*f+vec2(.37*sin(t+f),-t*f);
  float r=fract(sin(dot(floor(p),vec2(67.3,91.9)))*4273.);
  vec2 delta=fract(p)-.18-.64*vec2(r,fract(73.*r));
  water+=vec3(.42,.9,.75)*smoothstep(.78,1.,r)*exp(-250.*dot(delta,delta))/f;
 }
 return water;
}

vec3 shade(vec4 h,bool led){
 if(h.a<.5)return vec3(0.);
 vec3 d=normalize(h.xyz-eye);
 vec3 rgb=vec3(0.);
 if(content&&source==0)rgb=flow(h.xyz);
 if(content&&source==1&&wallMode==0&&h.y>.012&&h.y<room.y-.012){
  float span=2.*room.x+room.z;
  vec2 uv=vec2(h.x+room.x,h.y);
  if(abs(h.x-room.x)<.0001)uv.x=span+h.z;
  else if(abs(h.x+room.x)<.0001)uv=vec2(2.*room.x-h.z,h.y+room.y);
  else if(abs(h.z)<.0001)uv=vec2(room.x-h.x,h.y+room.y);
  rgb=texture2D(film0,uv/vec2(span,2.*room.y)).rgb;
 }
 if(content&&source==3&&wallMode==0){
  vec4 object=textureCube(sceneCube,d);
  if(staged){
   object=vec4(0.);
   if(abs(h.z+room.z)<.0001&&h.y>.012&&h.y<room.y-.012&&abs(h.x)<room.x-.012)
    object=texture2D(film0,vec2(.5+.5*h.x/room.x,h.y/room.y));
  }
  rgb=object.rgb;
  if(source==3&&exhibit==1)rgb+=desert(d)*(1.-object.a);
  if(source==3&&exhibit==3)rgb+=river(d)*(1.-object.a);
 }
 if(content&&source==4){
  // Frame the horizon from the room, independent of the inspection camera.
  d=roomFit?normalize(h.xyz-vec3(0.,1.01,3.29-room.z)):panBasis*d;
  vec2 uv=vec2(.5+atan(d.x,-d.z)/(2.*PI),.5+asin(clamp(d.y,-1.,1.))/PI);
  bool visible=true;
  if(flatMedia){
   float height=min(room.y,room.x*2./mediaRatio);
   uv=vec2(.5)+vec2(h.x,h.y-room.y*.5)/vec2(height*mediaRatio,height);
   visible=h.z<-room.z+.0001 && all(greaterThanEqual(uv,vec2(0.)))&&all(lessThanEqual(uv,vec2(1.)));
  }
  if(visible){
   vec4 pix=texture2D(pano,uv);
   rgb=(isMovie?sRGBTransferEOTF(pix).rgb:pix.rgb)*pix.a;

  }
 }
 if(content&&wallMode>0)rgb=panels(h.xyz);
 if((guides||architecture)&&!led)rgb=rgb*(guides?.32:.75)+marks(h.xyz);
 if(sendEdges&&!led)rgb=highlight(rgb,h.xyz);
 return rgb;
}
