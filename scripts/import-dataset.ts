import fs from "node:fs";
import path from "node:path";
import {z} from "zod";

const Restaurant=z.object({
 id:z.string().regex(/^R\d{3}$/),
 name:z.string().min(1),
 city:z.string().min(1),
 cuisine:z.string().min(1),
 description:z.string(),
 lat:z.number().finite().min(-90).max(90),
 lng:z.number().finite().min(-180).max(180),
 rating:z.number().finite().min(0).max(5),
 open_hours:z.string(),
 is_open:z.boolean(),
 price_band:z.number().int().nonnegative()
}).strict();
const Dish=z.object({
 id:z.string().regex(/^D\d{4}$/),
 restaurant_id:z.string().regex(/^R\d{3}$/),
 name:z.string().min(1),
 veg_type:z.enum(["veg","egg","nonveg"]),
 jain_friendly:z.boolean(),
 spice_level:z.number().int().min(0).max(5),
 allergens:z.array(z.string().min(1)),
 price:z.number().int().nonnegative(),
 prep_minutes:z.number().int().positive(),
 rating:z.number().finite().min(0).max(5)
}).strict();
const Intent=z.object({
 id:z.number().int().positive(),
 profile:z.object({diet:z.enum(["veg","jain","eggetarian","nonveg"]),allergens:z.array(z.string()).default([]),city:z.string().min(1),budget:z.number().nonnegative().optional()}).passthrough(),
 text:z.string().min(1),
 expect:z.record(z.string(),z.unknown())
}).passthrough();
const schemas={restaurants:Restaurant,dishes:Dish,intents:Intent};
const counts={restaurants:120,dishes:3000,intents:40};

function csvRows(text:string){
 const rows:string[][]=[];
 let row:string[]=[],field="",quoted=false;
 for(let i=0;i<text.length;i++){
  const char=text[i];
  if(quoted){
   if(char==='"'&&text[i+1]==='"'){field+='"';i++;}
   else if(char==='"')quoted=false;
   else field+=char;
  }else if(char==='"')quoted=true;
  else if(char===","){row.push(field);field="";}
  else if(char==="\n"||char==="\r"){
   if(char==="\r"&&text[i+1]==="\n")i++;
   row.push(field);field="";
   if(row.some(value=>value.length>0))rows.push(row);
   row=[];
  }else field+=char;
 }
 if(quoted)throw Error("CSV has an unterminated quoted field");
 if(field.length||row.length){row.push(field);rows.push(row);}
 if(!rows.length)throw Error("CSV is empty");
 const [header,...data]=rows;
 return data.map(values=>Object.fromEntries(header.map((key,index)=>[key,values[index]??""])));
}
function number(value:unknown){return typeof value==="number"?value:Number(value);}
function boolean(value:unknown){
 if(typeof value==="boolean")return value;
 if(typeof value==="string"&&/^(true|false)$/i.test(value))return value.toLowerCase()==="true";
 return value;
}
function normalize(name:keyof typeof schemas,row:any){
 if(name==="restaurants")return {...row,lat:number(row.lat),lng:number(row.lng),rating:number(row.rating),is_open:boolean(row.is_open),price_band:number(row.price_band)};
 if(name==="dishes")return {...row,jain_friendly:boolean(row.jain_friendly),spice_level:number(row.spice_level),allergens:Array.isArray(row.allergens)?row.allergens:String(row.allergens??"").split(";").filter(Boolean),price:number(row.price),prep_minutes:number(row.prep_minutes),rating:number(row.rating)};
 return row;
}
function existingRestaurantIds(){
 for(const file of ["data/normalized/restaurants.json","data/source/restaurants.json"]){
  if(fs.existsSync(file))return new Set((JSON.parse(fs.readFileSync(file,"utf8")) as Array<{id:string}>).map(row=>row.id));
 }
 return null;
}

const source=process.argv[2];
if(!source)throw Error("Usage: pnpm data:import -- <restaurants|dishes|intents.json|csv>");
const name=path.basename(source).replace(/\.(json|csv)$/i,"") as keyof typeof schemas;
const schema=schemas[name];
if(!schema)throw Error("Choose a restaurants, dishes, or intents JSON/CSV file");
const contents=fs.readFileSync(source,"utf8");
const rows=source.toLowerCase().endsWith(".csv")?csvRows(contents):(()=>{
 const parsed=JSON.parse(contents);
 if(!Array.isArray(parsed))throw Error("Dataset JSON must contain an array");
 return parsed;
})();
const accepted:any[]=[],quarantined:Array<{row:unknown;error:string}>=[];
const seen=new Set<string>();
for(const row of rows){
 const parsed=schema.safeParse(normalize(name,row));
 if(!parsed.success){quarantined.push({row,error:parsed.error.issues.map(issue=>`${issue.path.join(".")}: ${issue.message}`).join("; ")});continue;}
 const id=(parsed.data as {id:string|number}).id;
 if(seen.has(String(id))){quarantined.push({row,error:`duplicate id: ${id}`});continue;}
 seen.add(String(id));
 accepted.push(parsed.data);
}
if(name==="dishes"){
 const restaurants=existingRestaurantIds();
 if(restaurants){
  for(let i=accepted.length-1;i>=0;i--){
   if(!restaurants.has(accepted[i].restaurant_id))quarantined.push({row:accepted.splice(i,1)[0],error:"restaurant_id does not reference a known restaurant"});
  }
 }
}
fs.mkdirSync("data/normalized",{recursive:true});
fs.mkdirSync("data/quarantine",{recursive:true});
fs.writeFileSync(`data/normalized/${name}.json`,JSON.stringify(accepted,null,2));
fs.writeFileSync(`data/quarantine/${name}-invalid.json`,JSON.stringify(quarantined,null,2));
console.log(`Imported ${accepted.length}/${counts[name]} ${name}; quarantined ${quarantined.length}.`);
if(accepted.length!==counts[name]||quarantined.length>0)throw Error("Dataset integrity check failed; inspect data/quarantine before seeding.");
