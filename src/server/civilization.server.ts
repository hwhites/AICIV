import pg from "pg";
import { newCiv, pack, unpack, advance, validateBrainFile, installBrains, metrics, type CivSave } from "../sim/civ.ts";
import { timingSafeEqual } from "node:crypto";

const STEP_MS=30000, MAX_BATCH=2880;
let pool: pg.Pool | undefined;
function db(){
 if(process.env.VERCEL_ENV==="preview")throw Error("Preview is isolated from production");
 const url=process.env.DATABASE_URL||process.env.POSTGRES_URL;
 if(!url)throw Error("No database configured");
 return pool??=new pg.Pool({connectionString:url,max:2,connectionTimeoutMillis:7000,idleTimeoutMillis:10000});
}
let ready:Promise<void>|undefined;
async function schema(){
 if(!ready)ready=(async()=>{
 const p=db();
 await p.query(`CREATE TABLE IF NOT EXISTS aiciv_world (id text PRIMARY KEY, state jsonb NOT NULL, clock_ms bigint NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS aiciv_checkpoints (id bigserial PRIMARY KEY, step bigint NOT NULL, reason text NOT NULL, state jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS aiciv_events (world_id text NOT NULL, event_id text NOT NULL, step bigint NOT NULL, kind text NOT NULL, text text NOT NULL, ids jsonb NOT NULL, PRIMARY KEY(world_id,event_id));
 CREATE TABLE IF NOT EXISTS aiciv_metrics (world_id text NOT NULL, step bigint NOT NULL, data jsonb NOT NULL, PRIMARY KEY(world_id,step));
 CREATE TABLE IF NOT EXISTS aiciv_models (id bigserial PRIMARY KEY, label text NOT NULL, file jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS aiciv_runs (id bigserial PRIMARY KEY, step bigint NOT NULL, ticks int NOT NULL, created_at timestamptz NOT NULL DEFAULT now());`);
 })().catch(e=>{ready=undefined;throw e});
 await ready;
}
export function authorized(req:Request){
 const key=process.env.AICIV_ADMIN_TOKEN;
 if(!key||key.length<24)return false;
 const a=Buffer.from(req.headers.get("authorization")||""),b=Buffer.from("Bearer "+key);
 return a.length===b.length&&timingSafeEqual(a,b);
}
export async function live(file?:unknown,reseed=false){
 const model=file===undefined?undefined:validateBrainFile(file);
 await schema();const p=db(),cl=await p.connect();
 try{
 await cl.query("BEGIN");
 await cl.query("SET LOCAL lock_timeout = '8s'");
 await cl.query("SELECT pg_advisory_xact_lock(18421)");
 const now=Date.now();
 const q=await cl.query("SELECT state,clock_ms FROM aiciv_world WHERE id=$1 FOR UPDATE",["main"]);
 const existing=q.rows[0];
 const c=existing?unpack(existing.state as CivSave):newCiv();
 const previous=c.world.step;
 let clock=existing?Number(existing.clock_ms):now;
 const ticks=Math.max(0,Math.min(MAX_BATCH,Math.floor((now-clock)/STEP_MS)));
 if(ticks){advance(c,ticks);clock+=ticks*STEP_MS}
 if(model){
 await cl.query("INSERT INTO aiciv_checkpoints(step,reason,state) VALUES($1,$2,$3)",[c.world.step,"before model import",JSON.stringify(pack(c))]);
 installBrains(c,model,reseed);
 await cl.query("INSERT INTO aiciv_models(label,file) VALUES($1,$2)",[model.label,JSON.stringify(model)]);
 }
 const state=pack(c);
 if(!existing||ticks||model){
 await cl.query("INSERT INTO aiciv_world(id,state,clock_ms) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET state=excluded.state,clock_ms=excluded.clock_ms,updated_at=now()",["main",JSON.stringify(state),clock]);
 if(!existing||Math.floor(previous/2880)<Math.floor(c.world.step/2880)){
 await cl.query("INSERT INTO aiciv_checkpoints(step,reason,state) VALUES($1,$2,$3)",[c.world.step,existing?"daily":"founding",JSON.stringify(state)]);
 await cl.query("DELETE FROM aiciv_checkpoints WHERE reason='daily' AND id NOT IN (SELECT id FROM aiciv_checkpoints WHERE reason='daily' ORDER BY id DESC LIMIT 30)");
 }
 if(ticks)await cl.query("INSERT INTO aiciv_runs(step,ticks) VALUES($1,$2)",[c.world.step,ticks]);
 const events=c.events.filter(e=>e.step>=previous);
 if(events.length)await cl.query(`INSERT INTO aiciv_events(world_id,event_id,step,kind,text,ids) SELECT 'main',e->>'event_id',(e->>'step')::bigint,e->>'kind',e->>'text',e->'ids' FROM jsonb_array_elements($1::jsonb) e ON CONFLICT DO NOTHING`,[JSON.stringify(events.map(e=>({...e,event_id:[e.step,e.kind,e.text,e.ids.join(",")].join(":")})))]);
 const samples=c.metrics.filter(m=>m.step>previous);
 if(samples.length)await cl.query(`INSERT INTO aiciv_metrics(world_id,step,data) SELECT 'main',(m->>'step')::bigint,m FROM jsonb_array_elements($1::jsonb) m ON CONFLICT DO NOTHING`,[JSON.stringify(samples)]);
 }
 await cl.query("COMMIT");
 return {state,summary:metrics(c),clock,stepMs:STEP_MS,serverTime:now,backlog:Math.max(0,Math.floor((now-clock)/STEP_MS)),adminEnabled:!!process.env.AICIV_ADMIN_TOKEN};
 }catch(e){await cl.query("ROLLBACK").catch(()=>{});throw e}finally{cl.release()}
}
