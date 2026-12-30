import { writeFileSync, readFileSync } from "node:fs";
import { newCiv, advance, metrics, INPUTS, HIDDEN, OUTPUTS, validateBrainFile, type Brain, type BrainFile } from "../src/sim/civ.ts";
import { createWorld, stepWorld, livingCount } from "../src/sim/world.ts";
const args=process.argv.slice(2);
const opt=(n:string,d:string)=>{const i=args.indexOf("--"+n);return i<0?d:args[i+1]};
const count=Math.max(2,Number(opt("generations","30"))),population=Math.max(4,Number(opt("population","12"))),steps=Math.max(120,Number(opt("steps","1440")));
if(![count,population,steps].every(Number.isSafeInteger))throw Error("Invalid numeric options");
const out=opt("out","aiciv-brains.json"),resume=opt("resume","");
let seed=Number(opt("seed","991"));
if(!Number.isSafeInteger(seed))throw Error("Invalid seed");
const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
const mutate=(b:Brain)=>b.map(v=>Math.min(8,Math.max(-8,v+(rand()<.12?(rand()-.5)*.9:0))));
function evaluate(b:Brain,s:number){
 const c=newCiv(s,[b]);advance(c,steps);const m=metrics(c);
 const agents=c.world.agents;const healthy=agents.filter(a=>a.alive).reduce((n,a)=>n+a.health/100,0);
 const moves=agents.reduce((n,a)=>n+c.people[a.id].moves,0);
 const score=m.population*100+healthy*12+m.births*15-m.deaths*30+Math.min(100,m.blocks)*.4+Math.min(100,m.crops)*.6+Math.min(100,moves/steps)*.2;
 const learned=agents.filter(a=>a.alive).sort((a,b)=>c.people[b.id].reward-c.people[a.id].reward)[0];
 return {score,m,brain:learned?c.people[learned.id].brain.slice():b};
}
const initial=newCiv(123);
let champion=resume?validateBrainFile(JSON.parse(readFileSync(resume,"utf8"))).brains[0]:initial.people[1].brain;
const history=[];
for(let gen=0;gen<count;gen++){
 const seeds=[10000+gen%7,20000+gen%5];
 const candidates=[champion,...Array.from({length:population-1},()=>mutate(champion))];
 const results=candidates.map(b=>{const a=evaluate(b,seeds[0]),z=evaluate(b,seeds[1]);return {brain:b,score:(a.score+z.score)/2,survival:(a.m.population+z.m.population)/2,learned:a.brain}});
 results.sort((a,b)=>b.score-a.score);champion=results[0].brain;
 // Retain learning only when it improves both training maps on average.
 const learned=results[0].learned,learnedScore=seeds.reduce((n,s)=>n+evaluate(learned,s).score,0)/seeds.length;
 if(learnedScore>results[0].score)champion=learned;
 const record={generation:gen+1,score:Math.max(results[0].score,learnedScore),survival:results[0].survival};history.push(record);
 console.log(JSON.stringify(record));
 const checkpoint:BrainFile={format:"aiciv-brains-v1",input:INPUTS,hidden:HIDDEN,output:OUTPUTS,label:"training checkpoint "+(gen+1),brains:[champion],report:{steps,history}};
 writeFileSync(out+".checkpoint.json",JSON.stringify(checkpoint));
}
const validation=[31001,31002,31003,31004,31005].map(s=>{const trained=evaluate(champion,s);const base=createWorld(s);for(let i=0;i<steps;i++)stepWorld(base);return {seed:s,trained:trained.m,baselinePopulation:livingCount(base)}});
const file:BrainFile={format:"aiciv-brains-v1",input:INPUTS,hidden:HIDDEN,output:OUTPUTS,label:"Mac training "+new Date().toISOString(),brains:[champion],report:{steps,generations:count,population,history,validation}};
writeFileSync(out,JSON.stringify(file,null,2));
console.log(JSON.stringify({output:out,validation},null,2));
