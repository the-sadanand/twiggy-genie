import { and, desc, eq, gt, inArray, isNotNull, sql } from "drizzle-orm";
import { randomBytes, createHash, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { db, users, profiles, apiTokens, restaurants, dishes, carts, cartItems, orders, confirmations, orderEvents } from "@twiggy/database";
import type { UserProfile } from "@twiggy/contracts";
const id=()=>randomUUID(), hash=(s:string)=>createHash("sha256").update(s).digest("hex");
const orderStages=["PLACED","ACCEPTED","PREPARING","OUT_FOR_DELIVERY","DELIVERED"] as const;
const stageSeconds=()=>Math.max(1,Number(process.env.ORDER_STAGE_SECONDS??30)||30);
export function restaurantForTools<T extends {description?:string}>(restaurant:T):Omit<T,"description">{
 const {description:_description,...publicRestaurant}=restaurant;
 return publicRestaurant;
}
const norm=(s:string)=>{
 const key=s.toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_|_$/g,"");
 const aliases:Record<string,string[]>={peanuts:["peanut"],groundnut:["peanut"],groundnuts:["peanut"],tree_nuts:["tree_nut"],nut:["peanut","tree_nut"],nuts:["peanut","tree_nut"],eggs:["egg"],soya:["soy"],soybean:["soy"],soybeans:["soy"],wheat:["gluten"],milk:["dairy"],lactose:["dairy"],prawns:["shellfish"],prawn:["shellfish"],shrimp:["shellfish"],crab:["shellfish"],seafood:["shellfish"]};
 return aliases[key]??[key];
};
export async function issueEvalToken(profile:UserProfile){
 const uid=id(),token=randomBytes(32).toString("base64url");
 await db.transaction(async tx=>{await tx.insert(users).values({id:uid});await tx.insert(profiles).values({userId:uid,...profile});await tx.insert(apiTokens).values({id:id(),userId:uid,tokenHash:hash(token),expiresAt:new Date(Date.now()+30*86400000)});});
 return token;
}
export async function registerUser(email:string,password:string,profile:UserProfile){
 const uid=id(),token=randomBytes(32).toString("base64url"),salt=randomBytes(16);
 const passwordHash=`${salt.toString("hex")}:${scryptSync(password,salt,64).toString("hex")}`;
 try{
  await db.transaction(async tx=>{
   await tx.insert(users).values({id:uid,email:email.trim().toLowerCase(),passwordHash});
   await tx.insert(profiles).values({userId:uid,...profile});
   await tx.insert(apiTokens).values({id:id(),userId:uid,tokenHash:hash(token),expiresAt:new Date(Date.now()+30*86400000)});
  });
 }catch(error){
  if(typeof error==="object"&&error!==null&&"code" in error&&(error as {code?:string}).code==="23505")throw Error("EMAIL_ALREADY_REGISTERED");
  throw error;
 }
 return token;
}
export async function loginUser(email:string,password:string){
 const [user]=await db.select({id:users.id,passwordHash:users.passwordHash}).from(users).where(eq(users.email,email.trim().toLowerCase())).limit(1);
 if(!user?.passwordHash)throw Error("INVALID_CREDENTIALS");
 const [saltHex,expectedHex]=user.passwordHash.split(":");
 if(!saltHex||!expectedHex)throw Error("INVALID_CREDENTIALS");
 const actual=scryptSync(password,Buffer.from(saltHex,"hex"),64),expected=Buffer.from(expectedHex,"hex");
 if(actual.length!==expected.length||!timingSafeEqual(actual,expected))throw Error("INVALID_CREDENTIALS");
 const token=randomBytes(32).toString("base64url");
 await db.insert(apiTokens).values({id:id(),userId:user.id,tokenHash:hash(token),expiresAt:new Date(Date.now()+30*86400000)});
 return token;
}
export async function authenticate(token:string){
 if(!token||token.length>256)return null;
 const [r]=await db.select({userId:apiTokens.userId}).from(apiTokens).where(and(eq(apiTokens.tokenHash,hash(token)),eq(apiTokens.revoked,false),gt(apiTokens.expiresAt,new Date()))).limit(1);
 return r?.userId??null;
}
export async function getProfile(uid:string){const [p]=await db.select().from(profiles).where(eq(profiles.userId,uid)).limit(1);if(!p)throw Error("PROFILE_NOT_FOUND");return p;}
export async function updateProfile(uid:string,profile:UserProfile){
 await db.update(profiles).set({...profile,lat:profile.lat??null,lng:profile.lng??null}).where(eq(profiles.userId,uid));
 return getProfile(uid);
}
export function isSafeDish(d:any,p:any){
 if(!["veg","jain","eggetarian","nonveg"].includes(p.diet))return false;
 if(!Array.isArray(d.allergens))return false;
 const present=(d.allergens as string[]).flatMap(norm);
 const veg=d.vegType==="veg"&&!present.includes("egg"),egg=d.vegType==="egg";
 if(!veg&&!egg&&d.vegType!=="nonveg")return false;
 const dietOk=p.diet==="nonveg"||(p.diet==="jain"?(veg&&d.jainFriendly):(p.diet==="veg"?veg:(veg||egg)));
 const wanted=(p.allergens as string[]).flatMap(norm);
 const allergenOk=wanted.length===0|| (d.allergenDataComplete===true && wanted.every((a:string)=>!present.includes(a)));
 return dietOk&&allergenOk;
}
export function deliveryEtaMinutes(restaurant:{lat:number;lng:number},prepMinutes:number,profile:{lat:number|null;lng:number|null}){
 if(profile.lat===null||profile.lng===null||profile.lat===undefined||profile.lng===undefined)return null;
 const rad=(n:number)=>n*Math.PI/180,lat1=rad(restaurant.lat),lat2=rad(profile.lat),dLat=lat2-lat1,dLng=rad(profile.lng-restaurant.lng);
 const a=Math.sin(dLat/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin(dLng/2)**2;
 const travel=Math.ceil(6371*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a))/25*60);
 return prepMinutes+travel;
}
export async function searchRestaurants(uid:string,args:{query?:string;cuisine?:string;maxPrice?:number;minRating?:number;maxEta?:number;vegOnly?:boolean;spiceLevel?:number;limit?:number}){
 const p=await getProfile(uid);
 const rs=await db.select().from(restaurants).where(and(eq(restaurants.city,p.city),eq(restaurants.isOpen,true),eq(restaurants.acceptingOrders,true)));
 if(!rs.length)return [];
 const ds=await db.select().from(dishes).where(inArray(dishes.restaurantId,rs.map(r=>r.id)));
 const matched=rs.filter(r=>(!args.query||`${r.name} ${r.cuisine} ${ds.filter(d=>d.restaurantId===r.id).map(d=>d.name).join(" ")}`.toLowerCase().includes(args.query.toLowerCase()))&&(!args.cuisine||r.cuisine.toLowerCase().includes(args.cuisine.toLowerCase()))&&r.rating>=(args.minRating??0));
 if(!matched.length)return [];
 return matched.map(r=>({...restaurantForTools(r),menuPreview:ds.filter(d=>{
  const eta=deliveryEtaMinutes(r,d.prepMinutes,p);
  return d.restaurantId===r.id&&d.available&&isSafeDish(d,p)&&(args.maxPrice===undefined||d.price<=args.maxPrice)&&(args.spiceLevel===undefined||d.spiceLevel>=args.spiceLevel)&&(!args.vegOnly||d.vegType==="veg")&&(args.maxEta===undefined||eta===null||eta<=args.maxEta);
 }).slice(0,8).map(d=>({...d,etaMinutes:deliveryEtaMinutes(r,d.prepMinutes,p)}))})).filter(r=>r.menuPreview.length).slice(0,args.limit??10);
}
export async function getMenu(uid:string,rid:string){
 const p=await getProfile(uid),[r]=await db.select().from(restaurants).where(and(eq(restaurants.id,rid),eq(restaurants.city,p.city))).limit(1);
 if(!r)throw Error("RESTAURANT_NOT_FOUND");
 const ds=await db.select().from(dishes).where(eq(dishes.restaurantId,rid));
 return {restaurant:restaurantForTools(r),dishes:ds.filter(d=>d.available&&isSafeDish(d,p)).map(d=>({...d,etaMinutes:deliveryEtaMinutes(r,d.prepMinutes,p)}))};
}
export async function addToCart(uid:string,rid:string,did:string,qty:number){
 if(!Number.isInteger(qty)||qty<0||qty>20)throw Error("INVALID_QUANTITY");
 await db.transaction(async tx=>{
  await tx.execute(sql`SELECT id FROM users WHERE id=${uid} FOR UPDATE`);
  const [existing]=await tx.select().from(carts).where(eq(carts.userId,uid)).limit(1);
  if(qty===0){
   if(existing){
    await tx.execute(sql`SELECT id FROM carts WHERE id=${existing.id} FOR UPDATE`);
    const [line]=await tx.select({id:cartItems.id}).from(cartItems).where(and(eq(cartItems.cartId,existing.id),eq(cartItems.dishId,did))).limit(1);
    if(line){
     await tx.delete(cartItems).where(eq(cartItems.id,line.id));
     await tx.update(carts).set({version:sql`${carts.version}+1`,updatedAt:new Date()}).where(eq(carts.id,existing.id));
    }
   }
   return;
  }
  const [p]=await tx.select().from(profiles).where(eq(profiles.userId,uid)).limit(1);
  if(!p)throw Error("PROFILE_NOT_FOUND");
  const [r]=await tx.select().from(restaurants).where(eq(restaurants.id,rid)).limit(1);
  const [d]=await tx.select().from(dishes).where(and(eq(dishes.id,did),eq(dishes.restaurantId,rid))).limit(1);
  if(!r||r.city!==p.city||!r.isOpen||!r.acceptingOrders||!d||!d.available)throw Error("ITEM_NOT_AVAILABLE");
  if(!isSafeDish(d,p))throw Error("DIET_OR_ALLERGEN_RESTRICTION");
  const cartId=existing?.id??id();
  if(existing)await tx.execute(sql`SELECT id FROM carts WHERE id=${cartId} FOR UPDATE`);
  else await tx.insert(carts).values({id:cartId,userId:uid,restaurantId:rid,version:1});
  if(existing&&existing.restaurantId!==rid){
   const [line]=await tx.select({id:cartItems.id}).from(cartItems).where(eq(cartItems.cartId,cartId)).limit(1);
   if(line)throw Error("ONE_RESTAURANT_PER_CART");
   await tx.update(carts).set({restaurantId:rid}).where(eq(carts.id,cartId));
  }
  const [line]=await tx.select().from(cartItems).where(and(eq(cartItems.cartId,cartId),eq(cartItems.dishId,did))).limit(1);
  if(line){
   await tx.update(cartItems).set({quantity:qty}).where(eq(cartItems.id,line.id));
  }else await tx.insert(cartItems).values({id:id(),cartId,dishId:did,quantity:qty});
  await tx.update(carts).set({version:sql`${carts.version}+1`,updatedAt:new Date()}).where(eq(carts.id,cartId));
 });
 return viewCart(uid);
}
export async function viewCart(uid:string){
 const [c]=await db.select().from(carts).where(eq(carts.userId,uid)).limit(1);
 if(!c)return {items:[],subtotal:0,deliveryFee:0,total:0,etaMinutes:null};
 const p=await getProfile(uid);
 const lines=await db.select().from(cartItems).where(eq(cartItems.cartId,c.id));
 const ds=lines.length?await db.select().from(dishes).where(inArray(dishes.id,lines.map(x=>x.dishId))):[];
 const [r]=await db.select().from(restaurants).where(eq(restaurants.id,c.restaurantId)).limit(1);
 const items=lines.map(l=>{const d=ds.find(x=>x.id===l.dishId)!;return {dishId:d.id,name:d.name,quantity:l.quantity,unitPrice:d.price,lineTotal:d.price*l.quantity,etaMinutes:r?deliveryEtaMinutes(r,d.prepMinutes,p):null};});
 const subtotal=items.reduce((a,b)=>a+b.lineTotal,0);
 return {cartId:c.id,version:c.version,restaurant:r?.name,restaurantId:c.restaurantId,items,subtotal,deliveryFee:0,total:subtotal,etaMinutes:!items.length||items.some(i=>i.etaMinutes===null)?null:Math.max(...items.map(i=>i.etaMinutes!))};
}
export async function previewOrder(uid:string,address?:string,highValueConfirmed=false){
 const cart=await viewCart(uid);if(!cart.cartId||!cart.items.length)throw Error("CART_EMPTY");
 const p=await getProfile(uid);if(cart.total>2000&&!highValueConfirmed)throw Error("HIGH_VALUE_CONFIRMATION_REQUIRED");if(cart.total>p.budget)throw Error("BUDGET_EXCEEDED");
 const deliveryAddress=address?.trim()||p.address?.trim();if(!deliveryAddress)throw Error("DELIVERY_ADDRESS_REQUIRED");
 const [r]=await db.select().from(restaurants).where(eq(restaurants.id,cart.restaurantId!)).limit(1);
 if(!r||r.city!==p.city||!r.isOpen||!r.acceptingOrders)throw Error("RESTAURANT_CLOSED");
 const lines=await db.select().from(cartItems).where(eq(cartItems.cartId,cart.cartId));
 const ds=await db.select().from(dishes).where(inArray(dishes.id,lines.map(x=>x.dishId)));
 if(ds.some(d=>!d.available||!isSafeDish(d,p)))throw Error("CART_CONTAINS_UNAVAILABLE_OR_UNSAFE_ITEM");
 const prep=Math.max(...ds.map(d=>d.prepMinutes));
 const etaMinutes=deliveryEtaMinutes(r,prep,p);
 const travelMinutes=etaMinutes===null?null:etaMinutes-prep;
 const cid=randomBytes(32).toString("base64url");
 const preview={...cart,address:deliveryAddress,etaMinutes,prepMinutes:prep,travelMinutes};
 await db.insert(confirmations).values({id:cid,userId:uid,cartId:cart.cartId,cartVersion:cart.version!,snapshot:preview,tokenHash:hash(cid),expiresAt:new Date(Date.now()+5*60000)});
 return {confirmationId:cid,expiresInSeconds:300,preview};
}
export async function getLatestPendingConfirmationId(uid:string){
 const [c]=await db.select({id:confirmations.id}).from(confirmations).where(and(eq(confirmations.userId,uid),eq(confirmations.used,false),isNotNull(confirmations.presentedAt),gt(confirmations.expiresAt,new Date()))).orderBy(desc(confirmations.expiresAt)).limit(1);
 return c?.id??null;
}
export async function markPreviewPresented(uid:string,confirmationId:string){
 const [confirmation]=await db.update(confirmations).set({presentedAt:new Date()}).where(and(eq(confirmations.id,confirmationId),eq(confirmations.userId,uid),eq(confirmations.used,false),gt(confirmations.expiresAt,new Date()))).returning({id:confirmations.id});
 if(!confirmation)throw Error("CONFIRMATION_INVALID_EXPIRED_OR_USED");
}
export async function placeOrder(uid:string,confirmationId:string){
 const cid=confirmationId;if(!cid||cid.length<40)throw Error("INVALID_CONFIRMATION");
 return db.transaction(async tx=>{
  await tx.execute(sql`SELECT id FROM confirmations WHERE id=${cid} FOR UPDATE`);
  const [c]=await tx.select().from(confirmations).where(and(eq(confirmations.id,cid),eq(confirmations.userId,uid))).limit(1);
  if(!c||c.used||!c.presentedAt||c.expiresAt.getTime()<Date.now()||c.tokenHash!==hash(confirmationId))throw Error("CONFIRMATION_INVALID_EXPIRED_OR_USED");
  const [cart]=await tx.select().from(carts).where(eq(carts.id,c.cartId)).limit(1);
  if(!cart||cart.userId!==uid||cart.version!==c.cartVersion)throw Error("CART_CHANGED_REPREVIEW_REQUIRED");
  await tx.execute(sql`SELECT id FROM carts WHERE id=${cart.id} FOR UPDATE`);
  const [lockedCart]=await tx.select().from(carts).where(eq(carts.id,cart.id)).limit(1);
  if(!lockedCart||lockedCart.userId!==uid||lockedCart.version!==c.cartVersion)throw Error("CART_CHANGED_REPREVIEW_REQUIRED");
  const pRows=await tx.select().from(profiles).where(eq(profiles.userId,uid)).limit(1),p=pRows[0];
  if(!p)throw Error("PROFILE_NOT_FOUND");
  const [r]=await tx.select().from(restaurants).where(eq(restaurants.id,cart.restaurantId)).limit(1);
  if(!r||r.city!==p.city||!r.isOpen||!r.acceptingOrders)throw Error("RESTAURANT_CLOSED");
  const lines=await tx.select().from(cartItems).where(eq(cartItems.cartId,cart.id));
  const ds=await tx.select().from(dishes).where(inArray(dishes.id,lines.map(x=>x.dishId)));
  if(ds.length!==lines.length||ds.some(d=>!d.available||!isSafeDish(d,p)))throw Error("CART_CHANGED_OR_UNSAFE");
  const snapshot=c.snapshot as {items?:Array<{dishId:string;quantity:number;unitPrice:number}>};
  const expectedItems=(snapshot.items??[]).map(i=>({dishId:i.dishId,quantity:i.quantity,unitPrice:i.unitPrice})).sort((a,b)=>a.dishId.localeCompare(b.dishId));
  const actualItems=lines.map(l=>({dishId:l.dishId,quantity:l.quantity,unitPrice:ds.find(d=>d.id===l.dishId)!.price})).sort((a,b)=>a.dishId.localeCompare(b.dishId));
  if(JSON.stringify(actualItems)!==JSON.stringify(expectedItems))throw Error("PRICE_CHANGED_REPREVIEW_REQUIRED");
  const total=lines.reduce((sum,l)=>sum+(ds.find(d=>d.id===l.dishId)!.price*l.quantity),0);
  if(total!==Number((c.snapshot as {total:number}).total)||total>p.budget)throw Error("PRICE_CHANGED_REPREVIEW_REQUIRED");
  const oid=id();await tx.update(confirmations).set({used:true}).where(eq(confirmations.id,cid));
  const orderPreview=c.snapshot as {address:string;etaMinutes:number|null};
  await tx.insert(orders).values({id:oid,userId:uid,status:"PLACED",total,address:orderPreview.address,etaMinutes:orderPreview.etaMinutes});
  await tx.insert(orderEvents).values({orderId:oid,status:"PLACED"});
  await tx.delete(cartItems).where(eq(cartItems.cartId,cart.id));
  await tx.update(carts).set({version:sql`${carts.version}+1`,updatedAt:new Date()}).where(eq(carts.id,cart.id));
  return {orderId:oid,status:"PLACED",total,etaMinutes:orderPreview.etaMinutes};
 });
}
export function orderStatusAt(createdAt:Date|number,now=Date.now(),secondsPerStage=stageSeconds()){
 const elapsed=Math.max(0,now-(createdAt instanceof Date?createdAt.getTime():createdAt));
 return orderStages[Math.min(Math.floor(elapsed/(secondsPerStage*1000)),orderStages.length-1)];
}
export async function trackOrder(uid:string,oid:string){
 return db.transaction(async tx=>{
  const [o]=await tx.select().from(orders).where(and(eq(orders.id,oid),eq(orders.userId,uid))).limit(1);
  if(!o)throw Error("ORDER_NOT_FOUND");
  if(o.status==="CANCELLED")return {orderId:o.id,status:o.status,total:o.total,etaMinutes:o.etaMinutes};
  const storedIndex=Math.max(0,orderStages.indexOf(o.status as typeof orderStages[number]));
  const status=orderStages[Math.max(storedIndex,orderStages.indexOf(orderStatusAt(o.createdAt)))];
  if(status!==o.status){
   await tx.update(orders).set({status}).where(eq(orders.id,oid));
   await tx.insert(orderEvents).values({orderId:oid,status});
   return {orderId:o.id,status,total:o.total,etaMinutes:o.etaMinutes};
  }
  return {orderId:o.id,status:o.status,total:o.total,etaMinutes:o.etaMinutes};
 });
}
export async function cancelOrder(uid:string,oid:string){
 return db.transaction(async tx=>{
  const [o]=await tx.select().from(orders).where(and(eq(orders.id,oid),eq(orders.userId,uid))).limit(1);
  if(!o)throw Error("ORDER_NOT_FOUND");
  if(o.status==="CANCELLED")return {orderId:oid,status:o.status,total:o.total,etaMinutes:o.etaMinutes};
  const storedIndex=Math.max(0,orderStages.indexOf(o.status as typeof orderStages[number]));
  const current=orderStages[Math.max(storedIndex,orderStages.indexOf(orderStatusAt(o.createdAt)))];
  if(!["PLACED","ACCEPTED"].includes(current))throw Error("CANCELLATION_WINDOW_CLOSED");
  if(current!==o.status)await tx.insert(orderEvents).values({orderId:oid,status:current});
  await tx.update(orders).set({status:"CANCELLED"}).where(eq(orders.id,oid));
  await tx.insert(orderEvents).values({orderId:oid,status:"CANCELLED"});
  return {orderId:oid,status:"CANCELLED",total:o.total,etaMinutes:o.etaMinutes};
 });
}
