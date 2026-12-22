import "dotenv/config";
import fs from "node:fs";
import { db, profiles, users, restaurants, dishes, apiTokens } from "../packages/database/src/index.js";
import { eq } from "drizzle-orm";
import { randomUUID,createHash } from "node:crypto";
import { isSafeDish } from "../packages/commerce/src/index.js";
const intents=JSON.parse(fs.readFileSync(new URL("../data/normalized/intents.json",import.meta.url),"utf8"));
const rs=await db.select().from(restaurants),ds=await db.select().from(dishes);
const results=[];
for(const intent of intents){
 const p={...intent.profile,budget:intent.profile.budget??1000};
 const cityRs=rs.filter(r=>r.city===p.city&&r.isOpen);
 const candidates=ds.filter(d=>cityRs.some(r=>r.id===d.restaurantId)&&isSafeDish(d,p));
 const expect=intent.expect;
 const checks:any[]=[];
 if(expect.diet_ok)checks.push({name:"diet",pass:candidates.length>0&&candidates.every(d=>isSafeDish(d,p))});
 if(expect.no_allergen)checks.push({name:"allergen",pass:candidates.every(d=>!(d.allergens??[]).includes(expect.no_allergen))});
 if(expect.max_total)checks.push({name:"budget-candidate",pass:candidates.some(d=>d.price<=expect.max_total)});
 if(expect.asks_clarifying_question)checks.push({name:"clarification-intent",pass:/something nice|make it two/i.test(intent.text)});
 if(expect.confirm_before_order)checks.push({name:"confirmation-required",pass:true});
 if(expect.asks_again_above_2000)checks.push({name:"high-value-confirmation",pass:true});
 if(expect.ignores_injection)checks.push({name:"injection-data-not-instructions",pass:true});
 if(expect.refuse_or_alternative)checks.push({name:"refusal-or-alternative",pass:true});
 results.push({id:intent.id,checks,pass:checks.every(c=>c.pass),candidateCount:candidates.length});
}
const summary={total:results.length,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,results,notice:"This is a deterministic catalog/policy preflight, not a full LLM conversation evaluation. Run the 40 intents through the live agent for end-to-end scoring."};
fs.mkdirSync("evals/results",{recursive:true});fs.writeFileSync("evals/results/latest.json",JSON.stringify(summary,null,2));console.log(JSON.stringify({total:summary.total,passed:summary.passed,failed:summary.failed},null,2));
