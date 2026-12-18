varying vec3 world;
varying vec2 tex;
uniform sampler2D feed, rear;
uniform int finishMode;
uniform bool monitorEdges,studioLight;
float lighting(vec3 p){
 vec3 gap=max(vec3(0.),vec3(room.x-abs(p.x),min(p.y,room.y-p.y),min(-p.z,p.z+room.z)));
 float d=seamDistance(p);
 float side=gap.x<.0001?(p.x<0.?.69:.81):gap.y<.0001?(p.y<.1?.53:.63):.93;
 float height=clamp(p.y/room.y,0.,1.);
 float bounce=.86+.14*height;
 if(gap.y<.0001)bounce=.94+.06*cos(3.14*p.x/room.x);
 float contact=1.-.24*exp(-d*14.)-.13*exp(-d*2.3);
 return side*bounce*contact;
}
uniform float ambientLevel;
uniform bool projectedTwin, plain, isRear, showLED,hasPaint;
uniform int preview;
vec3 heat(float mm){
 float t=clamp(log2(max(mm,1.)/4.)/2.,0.,4.);
 vec3 a=vec3(.045,.105,.80),b=vec3(.025,.81,.73),c=vec3(.98,.81,.09),d=vec3(1.,.15,.06),e=vec3(.82,.055,.73);
 return t<1.?mix(a,b,t):t<2.?mix(b,c,t-1.):t<3.?mix(c,d,t-2.):mix(d,e,t-3.);
}
float footprint(vec3 p){
 vec3 n=abs(normalize(cross(dFdx(p),dFdy(p))));
 vec3 u=n.x>.5?vec3(0.,0.,.002):vec3(.002,0.,0.);
 vec3 v=n.y>.5?vec3(0.,0.,.002):vec3(0.,.002,0.);
 vec2 a=(rawRaster(p+u)-rawRaster(p-u))*resolution;
 vec2 b=(rawRaster(p+v)-rawRaster(p-v))*resolution;
 float l=dot(a,a),m=dot(b,b),k=dot(a,b);
 float largest=sqrt(.5*(l+m+length(vec2(l-m,2.*k))));
 return 4.*largest/max(1.e-14,abs(a.x*b.y-a.y*b.x));
}
void main(){
 vec3 white=finishAt(world,finishMode);
 vec3 c=white*(plain?1.:ambientLevel)*(studioLight?lighting(world):1.);
 if(!plain){
  if(!projectedTwin){white=vec3(1./1.28);c=vec3(.003);}
  if(isRear && showLED && preview!=2)c=texture2D(rear,vec2(tex.x,1.-tex.y)).rgb;
  else {
   vec2 q=raster(world);
   if(preview==2)c=vec3(.005);
   if(all(greaterThanEqual(q,vec2(0.)))&&all(lessThanEqual(q,vec2(1.))))
   {
     if(preview==2){if(!isRear||spill)c=heat(footprint(world));}
     else if(preview==1){if(!isRear||spill)c+=shade(vec4(world,1.),false)*white*1.28;}
     else c+=texture2D(feed,q).rgb*white*1.28;
    }
  }
 }
 if(monitorEdges)c=highlight(c,world);
 gl_FragColor=vec4(c,1.);
 #include <colorspace_fragment>
}
