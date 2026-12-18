import * as T from 'three'
import {improvise,ease} from './score.js'
const V=T.Vector3, up=new V(0,1,0)
export const maxTrail=10
const hz=20
// Base animations from steps.json, supplied by the host with setClips().
let clips=[]
export function setClips(stock){clips=Object.values(stock)}
export const hasClips=()=>clips.length>0
const colors=[0x65ffdf,0xff895c,0xa99aff,0xf8d575,0x49caff]
const mod=(a,n)=>((a%n)+n)%n
function frame(index,time){
 const clip=clips[index],f=mod(time*30,clip.length),i=Math.floor(f)
 return clip[i].map((v,k)=>T.MathUtils.lerp(v,clip[(i+1)%clip.length][k],f-i))
}
// Stationary slots, one set of independent phrases per performer.
export function cast(width,depth,height,count,seed){
 const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 const dancers=[],palette=Math.floor(random()*colors.length)
 for(let wall=0;wall<4;wall++){
  const length=wall%2?depth:width,n=wall%2?Math.max(1,count-1):count
  for(let i=0;i<n;i++){
   const beats=improvise(Math.floor(random()*4294967296),14)
   let duration=0
   for(const b of beats){
    b.start=duration;duration+=b.duration
    b.clip=Math.floor(random()*clips.length)
   }
   const slot=length/n
   dancers.push({beats,duration,slot,x:(wall%2?width:0)+(i+.5)*slot,y:wall>=2?height:0,
    height,offset:random()*duration,speed:.87+.28*random(),size:Math.min(slot/2.16,1.04+random()*.19),
    side:random()>.5?1:-1,color:colors[(i+wall+palette)%colors.length],shape:.86+.29*random()})
  }
 }
 return dancers
}
export function pose(actor,t){
 const time=mod(actor.offset+t*actor.speed,actor.duration)
 const beats=actor.beats,i=beats.findLastIndex(b=>time>=b.start),b=beats[i],dt=time-b.start
 const prev=beats[mod(i-1,beats.length)],w=ease(dt/.72)
 const cycle=t*actor.speed*.53+actor.offset,from=frame(prev.clip,cycle),to=frame(b.clip,cycle)
 const p=Array.from({length:18},(_,j)=>new V().fromArray(from,j*3).lerp(new V().fromArray(to,j*3),w))
 // Keep the recorded arms and torso intact. Turn in profile for forward reaches.
 const a=actor.side*(.78+.41*Math.sin(cycle*.83+actor.offset))
 for(const v of p)v.applyAxisAngle(up,a)
 // Measure the entire pose before placing it. Keep all echo instances inside the same slot.
 const low=Math.min(...p.map(v=>v.y))
 const top=Math.max(...p.map(v=>v.y))+.21
 const radius=Math.max(...p.map(v=>Math.abs(v.x)))+.16
 const s=Math.min(actor.size,(actor.slot/2-.08)/radius,(actor.height-.10)/(top-low))
 const dx=(actor.slot/2-radius*s-.06)*.81*Math.sin(cycle*.95+actor.offset)
 for(const v of p)v.set(actor.x+dx+v.x*s,actor.y+.06+(v.y-low)*s,v.z*s)
 return {p,s}
}

// Each stroke is a tapered strip. Adjacent poses share the same wall coordinates,
// so the wrist paths stay attached even as a performer turns or changes scale.
export function ensemble(width,depth,height){
 const scene=new T.Scene(),camera=new T.OrthographicCamera(0,width+depth,2*height,0,.1,40)
 camera.position.z=10
 const geometry=new T.BufferGeometry()
 // 14 performers, 146 live segments, four joint paths and a silhouette every 8 ticks.
 const capacity=14*6*(146+maxTrail*hz*4+Math.ceil(maxTrail*hz/8)*32)
 const histories=new WeakMap()
 function sample(actor,tick){
  let history=histories.get(actor)
  if(!history){history=[];histories.set(actor,history)}
  const slot=mod(tick,maxTrail*hz+1)
  if(history[slot]?.tick!==tick)history[slot]={tick,...pose(actor,tick/hz)}
  return history[slot]
 }
 const positions=new T.BufferAttribute(new Float32Array(3*capacity),3).setUsage(T.DynamicDrawUsage)
 const tones=new T.BufferAttribute(new Float32Array(3*positions.count),3).setUsage(T.DynamicDrawUsage)
 geometry.setAttribute('position',positions)
 geometry.setAttribute('color',tones)
 const material=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,
  blending:T.AdditiveBlending,transparent:true,depthWrite:false,forceSinglePass:true})
 const mesh=new T.Mesh(geometry,material)
 mesh.frustumCulled=false;scene.add(mesh)
 const ink=new T.Color()
 let index
 function vertex(x,y){
  positions.setXYZ(index,x,y,0)
  tones.setXYZ(index++,ink.r,ink.g,ink.b)
 }
 function stroke(a,b,r,bow=0,n=1){
  const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)
  if(len<.0001)return
  const nx=-dy/len,ny=dx/len
  let l,u,h,v
  for(let i=0;i<=n;i++){
   const t=i/n,arc=4*t*(1-t),w=r*(n===1?1:.22+.78*arc)
   const x=a.x+t*dx+nx*bow*arc,y=a.y+t*dy+ny*bow*arc
   const X=nx*w,Y=ny*w
   if(i){
    vertex(l,u);vertex(h,v);vertex(x+X,y+Y)
    vertex(h,v);vertex(x-X,y-Y);vertex(x+X,y+Y)
   }
   l=x+X;u=y+Y;h=x-X;v=y-Y
  }
 }
 const bones=[[0,1],[1,3],[4,7],[10,14],[4,5],[5,6],[7,8],[8,9],[10,11],[11,12],[12,13],[14,15],[15,16],[16,17]]
 function render(actors,time,seconds){
  index=0
  const steps=Math.round(Math.min(seconds,maxTrail)*hz)
  for(const actor of actors){
   let prior
   for(let e=0;e<=steps;e++){
    const {p,s}=e ? sample(actor,Math.ceil(time*hz)-e) : pose(actor,time)
    const age=e/(steps+1),fade=(1-age)**1.4
    if(prior){
     ink.set(actor.color).offsetHSL(age*.20,0,.06).multiplyScalar(.65*fade)
     for(const j of [6,9,12,16])stroke(prior[j],p[j],s*(j<10 ? .009 : .005))
    }
    prior=p
    if(e%8)continue
    ink.set(actor.color).offsetHSL(.20*age,0,e?0:.16).multiplyScalar(e ? .14*fade:1)
    for(const [i,j] of bones){
     const r=s*(e ? .0055:i===0 ? .017:.010)
     stroke(p[i],p[j],r,(i%2?1:-1)*.012*s,e?1:4)
    }
    // An open pen loop for the head, tilted along the neck.
    const tilt=Math.atan2(p[3].x-p[2].x,p[3].y-p[2].y)*.55
    let last
    for(let k=0;k<=18;k++){
     const t=k*.375-.9,x=.081*actor.shape*Math.cos(t),y=.06+.111*Math.sin(t)
     const q={x:p[3].x+s*(x*Math.cos(tilt)+y*Math.sin(tilt)),y:p[3].y+s*(y*Math.cos(tilt)-x*Math.sin(tilt))}
     if(last)stroke(last,q,s*(e ? .004:.008+.003*Math.cos(t)))
     last=q
    }
    if(!e){
     // A second, broken contour around the ribcage and moving limbs.
     ink.set(actor.color).multiplyScalar(.58)
     for(const [i,j] of [[10,4],[14,7],...bones.slice(4)]){
      stroke(p[i],p[j],s*.006,(i===10?1:i===14?-1:i%2?1:-1)*s*(j===4||j===7 ? .067 : j===13||j===17 ? .009 : .031),6)
     }
    }
   }
  }
  geometry.setDrawRange(0,index)
  for(const attr of [positions,tones]){
   attr.clearUpdateRanges();attr.addUpdateRange(0,index*3);attr.needsUpdate=true
  }
 }
 return {scene,camera,render}
}
