uniform vec3 room, origin, eye;
uniform mat3 basis;
uniform vec2 center;
uniform float diameter, halfFov;
uniform int law;
uniform vec3 curve;
uniform int pinCount;
uniform vec4 pins[32];
uniform float falloff;
float poly(float r){return r+r*(1.-r)*(curve.x+r*(curve.y+r*curve.z));}
uniform bool spill;
const float PI=3.141592654;
const vec2 aspect=vec2(16./9.,1.);
float theta(float r){
 if(law==1)return 2.*asin(min(1.,r*sin(halfFov*.5)));
 if(law==2)return 2.*atan(r*tan(halfFov*.5));
 if(law==3)return asin(min(1.,r*sin(halfFov)));
 if(law==4)return poly(r)*halfFov;
 return r*halfFov;
}
float radius(float a){
 if(law==1)return sin(a*.5)/sin(halfFov*.5);
 if(law==2)return tan(a*.5)/tan(halfFov*.5);
 if(law==3)return sin(a)/sin(halfFov);
 if(law==4){
  float lo=0.,hi=1.;
  for(int j=0;j<19;j++){float m=(lo+hi)*.5;if(poly(m)*halfFov<a)lo=m;else hi=m;}
  return (lo+hi)*.5;
 }
 return a/halfFov;
}
// Raster to nearest boundary of the six planes, optional rear mask.
vec4 hit(vec2 st){
 vec2 delta=vec2(0.);
 for(int i=0;i<32;i++){
  if(i>=pinCount)break;
  vec2 v=st*aspect-pins[i].xy;
  float r=length(v)*falloff;float w=max(0.,1.-r);delta+=pins[i].zw*w*w*w*w*(1.+4.*r);
 }
 st+=delta/aspect;
 vec2 p=(st-center)*aspect*2./diameter;
 float r=length(p);
 if(r>1.)return vec4(0.);
 float a=theta(r);
 vec3 d=basis*vec3(p*sin(a)/max(r,1e-7),-cos(a));
 vec3 bound=mix(vec3(-room.x,0.,-room.z),vec3(room.xy,0.),step(vec3(0.),d));
 vec3 t=abs(bound-origin)/max(abs(d),vec3(1.e-8));
 if(!spill && d.z>0. && t.z<=min(t.x,t.y))return vec4(0.);
 return vec4(origin+d*min(t.x,min(t.y,t.z)),1.);
}
// Independently simulate light falling onto the operator's twin.
vec2 rawRaster(vec3 pt){
 vec3 d=transpose(basis)*normalize(pt-origin);
 float a=atan(length(d.xy),-d.z);

 return center+diameter*.5*radius(a)*d.xy/max(length(d.xy),1e-7)/aspect;
}
vec2 raster(vec3 pt){
 vec3 d=transpose(basis)*normalize(pt-origin);
 if(atan(length(d.xy),-d.z)>halfFov)return vec2(-1.);
 return rawRaster(pt);
}
