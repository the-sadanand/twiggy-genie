import fs from "node:fs";
const path=process.argv[2];if(!path){console.error("Usage: pnpm data:inspect -- <file>");process.exit(1)}
const raw=fs.readFileSync(path,"utf8");let rows:any[]=[];
if(path.endsWith(".json")){const x=JSON.parse(raw);rows=Array.isArray(x)?x:[x];}
else if(path.endsWith(".jsonl"))rows=raw.split(/\r?\n/).filter(Boolean).map(x=>JSON.parse(x));
else if(path.endsWith(".csv")){const [head,...lines]=raw.trim().split(/\r?\n/);const keys=head.split(",");rows=lines.map(l=>Object.fromEntries(l.split(",").map((v,i)=>[keys[i],v])));}
else throw Error("Supported formats: JSON, JSONL, CSV");
console.log(JSON.stringify({file:path,records:rows.length,keys:[...new Set(rows.flatMap(x=>Object.keys(x??{})))],sample:rows.slice(0,3)},null,2));
