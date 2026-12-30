import { createWorld, serializeWorld, deserializeWorld, dayNumber, seasonIndex, temperatureC, isRaining, isWalkable, type World, type SaveBlob } from "./world.ts";
import { nextRng } from "./rng.ts";
import { STEPS_PER_DAY, DAYS_PER_SEASON, type Agent } from "./types.ts";

export const ACTIONS = ["north","east","south","west","eat","drink","rest","gather food","gather wood","gather stone","gather seed","plant","harvest","place wood","place stone","roof","remove","signal","share food","trade","reproduce","fire","craft","wait","seek water","seek food"] as const;
export const INPUTS = 24, HIDDEN = 16, OUTPUTS = ACTIONS.length;
export const WEIGHTS = (INPUTS+1)*HIDDEN+(HIDDEN+1)*OUTPUTS;
const DIR = [[0,-1],[1,0],[0,1],[-1,0]];
const YEAR = DAYS_PER_SEASON*4;
export type Brain = number[];
export type Person = { brain:Brain; parents:number[]; generation:number; wood:number; stone:number; food:number; seeds:number; tool:boolean; warmth:number; reward:number; actions:number[]; memory:Record<string,number>; bonds:Record<string,number>; traits:number[]; signal:number; lastReward:number; born:number; lastBirth:number; moves:number };
export type Event = {step:number; kind:string; text:string; ids:number[]};
export type Metric = {step:number; population:number; births:number; deaths:number; blocks:number; crops:number; food:number; meanReward:number};
export type Civ = {world:World; people:Record<string,Person>; walls:Record<string,"wood"|"stone">; roofs:Record<string,1>; fires:Record<string,number>; crops:Record<string,number>; events:Event[]; metrics:Metric[]; births:number; nextId:number; model:string; learning:boolean};
export type CivSave = Omit<Civ,"world"> & {format:2; world:SaveBlob};
export type BrainFile = {format:"aiciv-brains-v1"; input:number; hidden:number; output:number; brains:Brain[]; label:string; report?:unknown};
const clamp=(n:number,lo=0,hi=100)=>Math.min(hi,Math.max(lo,n));
const ix=(w:World,x:number,y:number)=>y*w.size+x;
const inside=(w:World,x:number,y:number)=>x>=0&&y>=0&&x<w.size&&y<w.size;
function random(w:World){const r=nextRng(w.rng);w.rng=r.state;return r.value}
function range(w:World,n:number){return Math.floor(random(w)*n)}
function event(c:Civ,kind:string,text:string,ids:number[]=[]){c.events.push({step:c.world.step,kind,text,ids}); if(c.events.length>1500)c.events.shift()}
export function validBrain(b:unknown):b is Brain{return Array.isArray(b)&&b.length===WEIGHTS&&b.every(n=>typeof n==="number"&&Number.isFinite(n)&&Math.abs(n)<=8)}
export function validateBrainFile(v:unknown):BrainFile {
 const f=v as BrainFile;
 if(!f||f.format!=="aiciv-brains-v1"||f.input!==INPUTS||f.hidden!==HIDDEN||f.output!==OUTPUTS||!Array.isArray(f.brains)||f.brains.length<1||f.brains.length>128||!f.brains.every(validBrain)||typeof f.label!=="string"||f.label.length>120)throw Error("Invalid brain file or incompatible architecture");
 return {format:f.format,input:INPUTS,hidden:HIDDEN,output:OUTPUTS,brains:f.brains,label:f.label,report:f.report};
}
export function makeBrain(w:World):Brain {
 const b=Array.from({length:WEIGHTS},()=> (random(w)-.5)*.28);
 // Initial instincts are weak preferences; all decisions go through the network.
 for(let h=0;h<8;h++)b[h*(INPUTS+1)+h]=2;
 const off=(INPUTS+1)*HIDDEN;
 for(const [a,h,k] of [[4,0,4],[5,1,4],[6,2,-3],[7,0,.65],[24,1,3],[25,0,3],[8,3,1],[9,4,1],[11,5,1],[20,6,1],[0,7,1]]){
  b[off+a*(HIDDEN+1)+h]=k;
 }
 b[off+6*(HIDDEN+1)+HIDDEN]=1.3;
 return b;
}
function person(w:World,brain?:Brain,parents:number[]=[],generation=0):Person {
 return {brain:brain?brain.slice():makeBrain(w),parents,generation,wood:0,stone:0,food:0,seeds:0,tool:false,warmth:0,reward:0,actions:Array(OUTPUTS).fill(0),memory:{},bonds:{},traits:[.8+random(w)*.4,.8+random(w)*.4,.8+random(w)*.4],signal:0,lastReward:0,born:w.step,lastBirth:w.step,moves:0};
}
export function newCiv(seed=18421,brains:Brain[]=[]):Civ {
 const world=createWorld(seed);const people:Record<string,Person>={};
 for(const a of world.agents){a.ageDays*=YEAR;people[a.id]=person(world,brains[(a.id-1)%brains.length]);}
 return {world,people,walls:{},roofs:{},fires:{},crops:{},events:[{step:0,kind:"founding",text:"Twelve founders enter the valley.",ids:[]}],metrics:[],births:0,nextId:13,model:"founder instincts",learning:true};
}
export function pack(c:Civ):CivSave {return {...c,format:2,world:serializeWorld(c.world)}}
export function unpack(s:CivSave):Civ {if(s.format!==2)throw Error("Unsupported civilization save");return {...s,world:deserializeWorld(s.world)}}
export function installBrains(c:Civ,file:BrainFile,reseed=false){
 if(!c.world.agents.some(a=>a.alive)){
  if(!reseed)throw Error("Civilization extinct. Select introduce new founders to start again.");
  if(c.world.agents.length>988)throw Error("World historical population limit reached.");
  const fresh=createWorld(c.world.seed);
  for(const old of fresh.agents){const id=c.nextId++,a={...old,id,name:"Citizen "+id,ageDays:old.ageDays*YEAR};const spots=c.world.shores.filter(i=>!c.walls[i]);if(spots.length){const i=spots[range(c.world,spots.length)];a.x=i%c.world.size;a.y=Math.floor(i/c.world.size)}c.world.agents.push(a);c.people[id]=person(c.world,file.brains[(id-1)%file.brains.length]);}
  event(c,"founding","Twelve new founders introduced by the observer.");
 }
 let i=0;for(const a of c.world.agents){if(a.alive){c.people[a.id].brain=file.brains[i++%file.brains.length].slice();}}c.model=file.label;event(c,"model","New training model: "+file.label);}
function nearWater(w:World,x:number,y:number){return DIR.some(([dx,dy])=>inside(w,x+dx,y+dy)&&w.biome[ix(w,x+dx,y+dy)]<2)}
function local(c:Civ,a:Agent){
 const w=c.world,p=c.people[a.id],i=ix(w,a.x,a.y),d=DIR[a.facing]||DIR[0],x=a.x+d[0],y=a.y+d[1],j=inside(w,x,y)?ix(w,x,y):-1;
 const neighbors=w.agents.filter(b=>b.alive&&b.id!==a.id&&Math.abs(a.x-b.x)+Math.abs(a.y-b.y)<=1);
 const adult=neighbors.find(b=>b.ageDays>=18*YEAR&&a.ageDays>=18*YEAR&&b.health>75&&b.hunger<55&&b.thirst<55&&c.people[b.id].parents.indexOf(a.id)<0&&p.parents.indexOf(b.id)<0&&!p.parents.some(id=>c.people[b.id].parents.includes(id))&&w.step-(c.people[b.id].lastBirth??c.people[b.id].born)>STEPS_PER_DAY*2);
 const pass=DIR.map(([dx,dy])=>inside(w,a.x+dx,a.y+dy)&&isWalkable(w.biome[ix(w,a.x+dx,a.y+dy)])&&!c.walls[ix(w,a.x+dx,a.y+dy)]);
 const shore=nearWater(w,a.x,a.y);
 const walk=j>=0&&isWalkable(w.biome[j]), empty=walk&&!c.walls[j]&&!w.agents.some(b=>b.alive&&ix(w,b.x,b.y)===j);
 const support=DIR.filter(([dx,dy])=>inside(w,a.x+dx,a.y+dy)&&c.walls[ix(w,a.x+dx,a.y+dy)]).length;
 const heat=Object.keys(c.fires).some(k=>{const n=Number(k);return Math.abs(n%w.size-a.x)+Math.abs(Math.floor(n/w.size)-a.y)<=2&&c.fires[k]>w.step});
 const cold=temperatureC(w,a.x,a.y), crop=c.crops[i]||0;
 const inputs=[a.hunger/100,a.thirst/100,a.energy/100,w.wood[i]/255,w.biome[i]===5?1:0,p.seeds/10,neighbors.length?1:0,1-p.signal/4,w.food[i]/150,shore?1:0,clamp((18-cold)/25,0,1),p.food/30,p.wood/20,p.stone/20,c.roofs[i]?1:0,heat?1:0,crop/100,...pass.map(Number),p.traits[0]-1,p.traits[1]-1,(p.memory[i]||0)>w.step-40?1:0];
 const mask=[...pass,(w.food[i]>0||p.food>0)&&a.hunger>8,shore&&a.thirst>8,a.energy<98,w.food[i]>8&&p.food<40,w.wood[i]>0&&p.wood<40,w.biome[i]===5&&p.stone<40,w.food[i]>16&&p.seeds<10,p.seeds>0&&!crop&&[3,4].includes(w.biome[i]),crop>=100,empty&&p.wood>=2,empty&&p.stone>=2,!c.roofs[i]&&p.wood>=2&&support>=2,j>=0&&!!c.walls[j],neighbors.length>0,neighbors.length>0&&p.food>=4&&neighbors[0]&&c.people[neighbors[0].id].food<=36,neighbors.some(b=>c.people[b.id].stone>0&&c.people[b.id].wood<40)&&p.wood>0&&p.stone<40,!!adult&&a.health>75&&a.hunger<45&&a.thirst<45&&a.energy>55&&p.food>=10&&w.step-(p.lastBirth??p.born)>STEPS_PER_DAY*2&&w.agents.filter(b=>b.alive).length<80&&w.agents.length<1000,p.wood>=2&&!heat,p.wood>=2&&p.stone>=2&&!p.tool,true,a.thirst>20&&!shore,a.hunger>20&&w.food[i]<8&&p.food===0];
 return {p,i,j,neighbors,adult,shore,heat,cold,support,inputs,mask};
}
function infer(b:Brain,inputs:number[],mask:boolean[],w:World){
 const h=Array(HIDDEN).fill(0),scores=Array(OUTPUTS).fill(-Infinity);
 for(let i=0;i<HIDDEN;i++){const k=i*(INPUTS+1);let v=b[k+INPUTS];for(let j=0;j<INPUTS;j++)v+=b[k+j]*inputs[j];h[i]=Math.tanh(v)}
 const off=(INPUTS+1)*HIDDEN;
 for(let i=0;i<OUTPUTS;i++){if(!mask[i])continue;const k=off+i*(HIDDEN+1);let v=b[k+HIDDEN];for(let j=0;j<HIDDEN;j++)v+=b[k+j]*h[j];scores[i]=v+(random(w)-.5)*.55}
 let a=23;for(let i=0;i<OUTPUTS;i++)if(scores[i]>scores[a])a=i;
 return {a,h};
}
function seek(c:Civ,a:Agent,water:boolean){
 const w=c.world,start=ix(w,a.x,a.y),seen=new Set<number>([start]),queue:[number,number][]=[[start,-1]];
 for(let k=0;k<queue.length&&k<1200;k++){const [cell,first]=queue[k],x=cell%w.size,y=Math.floor(cell/w.size);
 if(first>=0&&(water?nearWater(w,x,y):w.food[cell]>=14))return first;
 if(Math.abs(x-a.x)+Math.abs(y-a.y)>=18)continue;
 for(let d=0;d<4;d++){const [dx,dy]=DIR[d],nx=x+dx,ny=y+dy,j=ix(w,nx,ny);if(!inside(w,nx,ny)||seen.has(j)||!isWalkable(w.biome[j])||c.walls[j])continue;seen.add(j);queue.push([j,first<0?d:first])}}
 return -1
}
function act(c:Civ,a:Agent,l:ReturnType<typeof local>,n:number){
 const w=c.world,{p,i,j,neighbors,adult}=l;let reward=0,moved=false;
 a.action=ACTIONS[n];p.actions[n]++;
 if(n<4){const [dx,dy]=DIR[n];a.x+=dx;a.y+=dy;a.facing=n;moved=true;p.moves++;const k=ix(w,a.x,a.y);if(p.memory[k]===undefined)reward+=.035;p.memory[k]=w.step;}
 if(n===24||n===25){const d=seek(c,a,n===24);if(d>=0){const [dx,dy]=DIR[d];a.x+=dx;a.y+=dy;a.facing=d;moved=true;p.moves++;p.memory[ix(w,a.x,a.y)]=w.step}else{const choices=l.mask.slice(0,4).map((v,i)=>v?i:-1).filter(i=>i>=0);if(choices.length){const d=choices[range(w,choices.length)],[dx,dy]=DIR[d];a.x+=dx;a.y+=dy;a.facing=d;moved=true;p.moves++}}}
 if(n===4){const fromBag=Math.min(p.food,16);const bite=fromBag||Math.min(w.food[i],16);if(fromBag)p.food-=bite;else w.food[i]-=bite;const old=a.hunger;a.hunger=clamp(a.hunger-bite*1.2);reward+=(old-a.hunger)*.055}
 if(n===5){const old=a.thirst;a.thirst=clamp(a.thirst-30);reward+=(old-a.thirst)*.055}
 if(n===6){reward+=a.energy<40?.3:-.05}
 if(n===7){const v=Math.min(w.food[i],6,40-p.food);w.food[i]-=v;p.food+=v;reward+=v*.025}
 if(n===8){const v=Math.min(w.wood[i],p.tool?4:2,40-p.wood);w.wood[i]-=v;p.wood+=v}
 if(n===9)p.stone=Math.min(40,p.stone+1);
 if(n===10){w.food[i]-=4;p.seeds++}
 if(n===11){p.seeds--;c.crops[i]=1;event(c,"plant",a.name+" planted a seed.",[a.id])}
 if(n===12){p.food=Math.min(40,p.food+15);c.crops[i]=1;reward+=.5;event(c,"harvest",a.name+" harvested a crop.",[a.id])}
 if(n===13||n===14){if(n===13)p.wood-=2;else p.stone-=2;c.walls[j]=n===13?"wood":"stone";event(c,"build",a.name+" placed "+c.walls[j]+".",[a.id])}
 if(n===15){p.wood-=2;c.roofs[i]=1;event(c,"build",a.name+" built a roof.",[a.id])}
 if(n===16){delete c.walls[j];for(const k of Object.keys(c.roofs)){const q=Number(k),xx=q%w.size,yy=Math.floor(q/w.size);if(DIR.filter(([dx,dy])=>inside(w,xx+dx,yy+dy)&&c.walls[ix(w,xx+dx,yy+dy)]).length<2)delete c.roofs[k]}}
 if(n===17){p.signal=range(w,4)+1;for(const b of neighbors){const q=c.people[b.id];q.bonds[a.id]=Math.min(100,(q.bonds[a.id]||0)+1);for(const k of Object.keys(p.memory).slice(-3))q.memory[k]=w.step}}
 if(n===18){const b=neighbors[0],q=c.people[b.id];p.food-=4;q.food=Math.min(40,q.food+4);p.bonds[b.id]=(p.bonds[b.id]||0)+1;q.bonds[a.id]=(q.bonds[a.id]||0)+2;event(c,"share",a.name+" shared food with "+b.name,[a.id,b.id])}
 if(n===19){const b=neighbors.find(b=>c.people[b.id].stone>0&&c.people[b.id].wood<40)!;const q=c.people[b.id];p.wood--;p.stone++;q.wood++;q.stone--;event(c,"trade",a.name+" traded wood for stone with "+b.name,[a.id,b.id])}
 if(n===20&&adult){const q=c.people[adult.id],id=c.nextId++;p.food-=10;p.lastBirth=w.step;q.lastBirth=w.step;a.energy-=20;adult.energy-=15;
  const brain=p.brain.map((v,k)=>clamp((random(w)<.5?v:q.brain[k])+(random(w)<.08?(random(w)-.5)*.4:0),-8,8));
  const baby:Agent={id,name:"Citizen "+id,x:a.x,y:a.y,hunger:25,thirst:25,energy:90,health:90,ageDays:0,alive:true,facing:0,action:"born"};
  const child=person(w,brain,[a.id,adult.id],1+Math.max(p.generation,q.generation));child.traits=p.traits.map((v,k)=>clamp((v+q.traits[k])/2+(random(w)-.5)*.15,.6,1.5));c.people[id]=child;w.agents.push(baby);c.births++;reward+=1;event(c,"birth",baby.name+" was born to "+a.name+" and "+adult.name,[id,a.id,adult.id]);}
 if(n===21){p.wood-=2;c.fires[i]=w.step+STEPS_PER_DAY;event(c,"fire",a.name+" made a fire.",[a.id])}
 if(n===22){p.wood-=2;p.stone-=2;p.tool=true;event(c,"craft",a.name+" made a tool.",[a.id])}
 return {reward,moved};
}
export function metrics(c:Civ):Metric{
 const live=c.world.agents.filter(a=>a.alive);return {step:c.world.step,population:live.length,births:c.births,deaths:c.world.deaths,blocks:Object.keys(c.walls).length+Object.keys(c.roofs).length,crops:Object.keys(c.crops).length,food:live.reduce((n,a)=>n+c.people[a.id].food,0),meanReward:live.reduce((n,a)=>n+c.people[a.id].reward,0)/Math.max(1,live.length)};
}
export function tick(c:Civ){
 const w=c.world;w.step++;
 const winter=seasonIndex(w.step)===3;
 const day=Math.floor(w.step/STEPS_PER_DAY);
 const drought=seasonIndex(w.step)===1&&day%17>=13;
 if(w.step%STEPS_PER_DAY===0&&drought&&day%17===13)event(c,"climate","A summer drought began.");
 for(let i=w.step%19;i<w.food.length;i+=19){const b=w.biome[i];if(b===3||b===4){if(!drought&&(!winter||w.step%2===0))w.food[i]=Math.min(b===4?150:72,w.food[i]+1);if(b===4&&w.step%11===0)w.wood[i]=Math.min(180,w.wood[i]+1)}}
 for(const k of Object.keys(c.crops))if(!winter&&!drought&&w.step%6===0)c.crops[k]=Math.min(100,c.crops[k]+(isRaining(w)?2:1));
 for(const k of Object.keys(c.fires))if(c.fires[k]<=w.step)delete c.fires[k];
 for(const a of w.agents.slice()){if(!a.alive)continue;const l=local(c,a),p=l.p,old=a.health,{a:n,h}=infer(p.brain,l.inputs,l.mask,w),r=act(c,a,l,n);
  a.hunger=clamp(a.hunger+(winter?.28:.2)*p.traits[0]);a.thirst=clamp(a.thirst+(drought?.48:.34)*p.traits[1]);a.energy=clamp(a.energy+(r.moved?-.55:n===6?1.5:.28));
  const cell=ix(w,a.x,a.y);p.warmth=temperatureC(w,a.x,a.y)+(c.roofs[cell]?12:0)+(l.heat?12:0);let cause="";
  if(a.hunger>90||a.thirst>90){a.health-=.8;cause=a.thirst>=a.hunger?"thirst":"hunger"}
  if(p.warmth< -3){a.health-=.25;cause=cause||"cold"}
  if(a.energy===0){a.health-=.12;cause=cause||"exhaustion"}
  if(a.hunger<65&&a.thirst<65&&p.warmth>0)a.health+=.12;
  if(w.step%STEPS_PER_DAY===0)a.ageDays++;
  if(a.ageDays>75*YEAR*p.traits[2]){a.health-=1.5;cause=cause||"old age"}
  a.health=clamp(a.health);const reward=r.reward+(a.health-old)*.5+.015-(a.hunger+a.thirst)/1000;
  p.reward+=reward;p.lastReward=reward;
  if(c.learning){const k=(INPUTS+1)*HIDDEN+n*(HIDDEN+1);for(let j=0;j<HIDDEN;j++)p.brain[k+j]=clamp(p.brain[k+j]+.001*reward*h[j],-8,8);p.brain[k+HIDDEN]=clamp(p.brain[k+HIDDEN]+.001*reward,-8,8)}
  if(a.health<=0){a.alive=false;a.action="died";w.deaths++;p.brain=[];p.memory={};event(c,"death",a.name+" died of "+(cause||"illness")+".",[a.id])}
  if(w.step%120===0){const keys=Object.keys(p.memory);if(keys.length>128){keys.sort((a,b)=>p.memory[b]-p.memory[a]);for(const k of keys.slice(128))delete p.memory[k]}}
 }
 if(w.step%STEPS_PER_DAY===0){c.metrics.push(metrics(c));if(c.metrics.length>1000)c.metrics.shift()}
}
export function advance(c:Civ,steps:number){for(let i=0;i<steps;i++)tick(c);return c}
