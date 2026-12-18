import {catalog,resting} from './catalog.js';

export const mix=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t);
export const ease=t=>{const x=Math.max(0,Math.min(1,t));return x*x*(3-2*x);};
const mirrorPoint=p=>[-p[0],p[1],p[2]];
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const horizontal=(x,z,yaw)=>[x*Math.cos(yaw)+z*Math.sin(yaw),z*Math.cos(yaw)-x*Math.sin(yaw)];
const fields=['left','right','body'];
const families=['Lines','Writing','Reorganizing','Additions'];
const descent={drop:.26,avoid:.17,reorient:.29};

function randomFrom(seed){
  let state=seed>>>0;
  return ()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/2**32;};
}

const relaxedHand={thumb:.08,index:.07,middle:.11,ring:.15,pinky:.19};
const handShapes=[
  relaxedHand,
  {thumb:.02,index:.01,middle:.025,ring:.05,pinky:.08}, // Soft open
  {thumb:.16,index:.14,middle:.19,ring:.25,pinky:.31}, // Loose curl
  {thumb:.3,index:.3,middle:.37,ring:.42,pinky:.46} // Light grasp
];

export function createHandMotion(seed,duration){
  // Give each hand its own timing without advancing the choreography's random stream.
  const random=randomFrom(seed^0x9e3779b9);
  const tracks=[0,1].map(()=>{
    const keys=[{time:0,shape:relaxedHand}];
    for(let time=1.5+random()*1.5;time<duration-1.4;time+=1.55+random()*2.05){
      const previous=keys.at(-1).shape;
      const choices=handShapes.filter(shape=>shape!==previous);
      keys.push({time,shape:choices[Math.floor(random()*choices.length)]});
    }
    keys.push({time:duration,shape:relaxedHand});
    return keys;
  });
  return time=>tracks.map(keys=>{
    const next=keys.findIndex(key=>key.time>time);
    if(next<0)return {from:relaxedHand,to:relaxedHand,blend:0};
    const from=keys[next-1],to=keys[next];
    return {from:from.shape,to:to.shape,blend:ease((time-from.time)/(to.time-from.time))};
  });
}

function landmarks(keys,at,curved){
  const i=keys.findIndex(key=>key.at>=at);
  if(i<=0)return keys[i<0?keys.length-1:0];
  const a=keys[i-1],b=keys[i],blend=ease((at-a.at)/(b.at-a.at));
  return Object.fromEntries(fields.map(field=>{
    if(!curved||field==='body')return [field,mix(a[field],b[field],blend)];
    const before=keys[i-2],after=keys[i+1],span=b.at-a.at,t=(at-a.at)/span;
    const t2=t*t,t3=t2*t;
    const values=a[field].map((value,j)=>{
      const start=before?(b[field][j]-before[field][j])*span/(b.at-before.at):0;
      const end=after?(after[field][j]-value)*span/(after.at-a.at):0;
      return (2*t3-3*t2+1)*value+(t3-2*t2+t)*start+(-2*t3+3*t2)*b[field][j]+(t3-t2)*end;
    });
    return [field,values];
  }));
}

function variation(phrase,mirror,scale,reverse){
  const keys=reverse?[...phrase.keys].reverse().map(key=>({...key,at:1-key.at})):phrase.keys;
  return keys.map(key=>{
    const left=mirror?mirrorPoint(key.right):key.left;
    const right=mirror?mirrorPoint(key.left):key.right;
    return {...key,left:mix(resting.left,left,scale),right:mix(resting.right,right,scale),
      body:mix(resting.body,mirror?[key.body[0],-key.body[1],-key.body[2]]:key.body,scale)};
  });
}

function createBeat(phrase,previous,random,mirror,scale,reverse,reason,index){
  const from=previous?.end??[0,0],yaw=previous?.endYaw??-.32;
  const travel=horizontal((mirror?-1:1)*phrase.travel[0]*scale,phrase.travel[1]*scale,yaw);
  const end=from.map((value,i)=>Math.max(-1.65,Math.min(1.65,value+travel[i])));
  const endYaw=yaw+(phrase.turn??0)*(mirror?-1:1);
  const previousKeys=previous?.keys.at(-1)??resting;
  return {phrase,mirror,scale,reverse,reason,index,from,end,yaw,endYaw,keys:variation(phrase,mirror,scale,reverse),
    duration:phrase.time*(.88+random()*.26),previousKeys,
    previousLevel:(descent[previous?.phrase.id]??0)*Math.max(0,previousKeys.body[0])};
}

const close={id:'close',name:'Leave the line',family:'Coda',time:5.1,travel:[0,0],energy:0,lead:'l',
  note:'Let the geometry disappear into the standing body.',keys:[{at:0,...resting},{at:1,...resting}]};

export function improvise(seed,count=17,pool=catalog){
  const random=randomFrom(seed),beats=[];
  for(let i=0;i<count;i++){
    const last=beats.at(-1),history=beats.slice(-4),novelFamily=families[Math.floor(random()*families.length)];
    const wanted=i<3?.30:i<count-4?.67:.32;
    const fresh=pool.filter(p=>!history.slice(-2).some(beat=>beat.phrase===p));
    const candidates=(fresh.length?fresh:pool).flatMap(phrase=>[false,true].map(mirror=>{
      const reverse=i>2&&phrase.family==='Writing'&&random()<.18;
      const scale=(i>=count-4?.79:1)*(.87+random()*.19);
      const start=variation(phrase,mirror,scale,reverse)[0],prior=last?.keys.at(-1)??resting;
      const continuity=distance(prior.left,start.left)+distance(prior.right,start.right);
      const centre=last?.end??[0,0];
      const travel=horizontal((mirror?-1:1)*phrase.travel[0],phrase.travel[1],last?.endYaw??-.32);
      const territory=Math.hypot(centre[0]+travel[0],centre[1]+travel[1]);
      const repeat=history.filter(beat=>beat.phrase.family===phrase.family).length;
      const reason=reverse?'Reverse the inscription':territory<Math.hypot(...centre)-.2?'Recover the centre':
        phrase.family===last?.phrase.family?'Develop the geometry':'Change the operation';
      const cost=continuity*.56+Math.abs(wanted-phrase.energy)*.95+repeat*.17+
        Math.max(0,territory-1.12)*.8-(phrase.family===novelFamily?.15:0)+random()*.47;
      return {phrase,mirror,scale,reverse,reason,cost};
    }));
    const chosen=candidates.reduce((a,b)=>a.cost<b.cost?a:b);
    beats.push(createBeat(chosen.phrase,last,random,chosen.mirror,chosen.scale,chosen.reverse,chosen.reason,i));
  }
  beats.push(createBeat(close,beats.at(-1),random,false,1,false,'Release',beats.length));
  return beats;
}

export function audition(phrase){
  const random=randomFrom(14);
  const beat=createBeat(phrase,null,random,false,1,false,'Phrase study',0);
  return [beat,createBeat(close,beat,random,false,1,false,'Release',1)];
}

export function sampleBeat(beat,time){
  const at=Math.min(1,time/beat.duration);
  const entry=ease(time/(beat.phrase===close?1.55:.87));
  const pose=landmarks(beat.keys,at,beat.phrase.family==='Writing'||beat.phrase.id==='avoid');
  const yaw=beat.yaw+(beat.endYaw-beat.yaw)*ease(at);
  const midYaw=(beat.yaw+beat.endYaw)/2;
  const sideTravel=(beat.end[0]-beat.from[0])*Math.cos(midYaw)-(beat.end[1]-beat.from[1])*Math.sin(midYaw);
  // The foot on the travel side opens the stance before the other foot follows.
  const leftLeads=Math.abs(sideTravel)>.015?sideTravel>0:beat.mirror!==Boolean(beat.index%2);
  const swingL=ease((at-(leftLeads?.14:.49))/.30),swingR=ease((at-(leftLeads?.49:.14))/.30);
  const travel=distance(beat.from,beat.end)+Math.abs(beat.endYaw-beat.yaw);
  const stance=(side,progress)=>{
    const x=side*.153,offset0=horizontal(x,0,beat.yaw),offset1=horizontal(x,0,beat.endYaw);
    const start=beat.from.map((value,i)=>value+offset0[i]),end=beat.end.map((value,i)=>value+offset1[i]);
    const point=mix(start,end,progress);
    return [point[0],Math.min(.082,travel*.20)*Math.sin(Math.PI*progress),point[1]];
  };
  const feet=[stance(1,swingL),stance(-1,swingR)];
  const support=mix(beat.from,beat.end,ease(at));
  const body=mix(beat.previousKeys.body,pose.body,entry);
  const level=(descent[beat.phrase.id]??0)*Math.max(0,pose.body[0]);
  const dip=beat.previousLevel+(level-beat.previousLevel)*entry;
  function hand(side){
    const value=mix(beat.previousKeys[side],pose[side],entry);
    const [x,z]=horizontal(value[0],value[2],yaw);
    return [support[0]+x,value[1],support[1]+z];
  }
  return {left:hand('left'),right:hand('right'),body,yaw,feet,
    root:[support[0],-dip,support[1]]};
}
