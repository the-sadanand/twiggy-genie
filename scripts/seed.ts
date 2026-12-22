import "dotenv/config";
import fs from "node:fs";
import { db, restaurants, dishes, client } from "../packages/database/src/index.js";
const rs=JSON.parse(fs.readFileSync(new URL("../data/normalized/restaurants.json",import.meta.url),"utf8"));
const ds=JSON.parse(fs.readFileSync(new URL("../data/normalized/dishes.json",import.meta.url),"utf8"));
await db.insert(restaurants).values(rs.map((r:any)=>({id:r.id,name:r.name,city:r.city,cuisine:r.cuisine,description:r.description,lat:r.lat,lng:r.lng,rating:r.rating,openHours:r.open_hours,isOpen:r.is_open,priceBand:r.price_band,acceptingOrders:r.is_open}))).onConflictDoUpdate({target:restaurants.id,set:{name:restaurants.name}});
for(let i=0;i<ds.length;i+=500){const batch=ds.slice(i,i+500);await db.insert(dishes).values(batch.map((d:any)=>({id:d.id,restaurantId:d.restaurant_id,name:d.name,vegType:d.veg_type,jainFriendly:d.jain_friendly,spiceLevel:d.spice_level,allergens:d.allergens,allergenDataComplete:true,price:d.price,prepMinutes:d.prep_minutes,rating:d.rating,available:true}))).onConflictDoNothing();}
console.log(`Seeded ${rs.length} restaurants and ${ds.length} dishes.`);
await client.end();
