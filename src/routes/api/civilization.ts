import { createFileRoute } from "@tanstack/react-router";
const headers={"Cache-Control":"no-store"};
export const Route=createFileRoute("/api/civilization")({
 server:{handlers:{
 GET:async()=>{try{const {live}=await import("../../server/civilization.server");return Response.json(await live(),{headers})}catch(e){console.error("civilization read failed",e instanceof Error?e.message:"error");return Response.json({error:"Shared world unavailable"},{status:503,headers})}},
 POST:async({request})=>{try{
 const {authorized,live}=await import("../../server/civilization.server");
 if(!authorized(request))return Response.json({error:"Admin token required or not configured"},{status:401,headers});
 const body=await request.text();if(body.length>1000000)return Response.json({error:"File too large"},{status:413,headers});
 const payload=JSON.parse(body);const data=payload.file??payload;const reseed=payload.reseed===true;
 const {validateBrainFile}=await import("../../sim/civ");
 try{validateBrainFile(data)}catch(e){return Response.json({error:e instanceof Error?e.message:"Invalid file"},{status:400,headers})}
 return Response.json(await live(data,reseed),{headers});
 }catch(e){console.error("civilization import failed",e instanceof Error?e.message:"error");return Response.json({error:"Import failed; existing world unchanged"},{status:400,headers})}}
 }}
});
