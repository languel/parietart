varying vec2 st; uniform vec2 targetPin;
uniform bool led;
void main(){
 if(xyz){gl_FragColor=hit(st);return;}
 if(led){gl_FragColor=vec4(shade(vec4((1.-2.*st.x)*room.x,st.y*room.y,0.,1.),true),1.);return;}
 vec3 total=vec3(0.);
 for(int i=0;i<4;i++){
  if(i>=samples)break;
  vec2 offset=samples==1?vec2(0.):vec2(i==0?-.375:i==1?.125:i==2?-.125:.375,i==0?-.125:i==1?-.375:i==2?.375:.125);
  total+=shade(hit(st+offset/resolution),false);
 }
 vec2 delta=abs(st*aspect-targetPin)*1080.;
 float edge=max(delta.x,delta.y);
 if(edge<16. && (edge>12. || min(delta.x,delta.y)<1.5))total=float(samples)*vec3(1.,.32,.02);
 gl_FragColor=vec4(total/float(samples),1.);
}
