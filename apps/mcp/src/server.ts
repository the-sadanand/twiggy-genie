import dotenv from "dotenv";
dotenv.config({path:"../../.env"});
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
 AddToCartInput,
 GetMenuInput,
 OrderIdInput,
 PlaceOrderInput,
 PreviewOrderInput,
 SearchRestaurantsInput
} from "@twiggy/contracts";
import * as commerce from "@twiggy/commerce";

type Session={uid:string;transport:StreamableHTTPServerTransport};
const sessions=new Map<string,Session>();

const DishOutput=z.object({
 id:z.string(),
 name:z.string(),
 vegType:z.enum(["veg","egg","nonveg"]),
 jainFriendly:z.boolean(),
 spiceLevel:z.number(),
 allergens:z.array(z.string()),
 price:z.number(),
 prepMinutes:z.number(),
 rating:z.number(),
 etaMinutes:z.number().nullable()
}).passthrough();
const RestaurantOutput=z.object({
 id:z.string(),
 name:z.string(),
 city:z.string(),
 cuisine:z.string(),
 rating:z.number(),
 menuPreview:z.array(DishOutput)
}).passthrough();
const CartOutput=z.object({
 cartId:z.string().optional(),
 version:z.number().optional(),
 restaurant:z.string().optional(),
 restaurantId:z.string().optional(),
 items:z.array(z.object({
  dishId:z.string(),
  name:z.string(),
  quantity:z.number(),
  unitPrice:z.number(),
  lineTotal:z.number(),
  etaMinutes:z.number().nullable().optional()
 }).passthrough()),
 subtotal:z.number(),
 deliveryFee:z.number(),
 total:z.number(),
 etaMinutes:z.number().nullable()
}).passthrough();
const SearchOutput=z.object({restaurants:z.array(RestaurantOutput)});
const MenuOutput=z.object({restaurant:z.object({id:z.string(),name:z.string(),city:z.string(),cuisine:z.string()}).passthrough(),dishes:z.array(DishOutput)});
const PreviewOutput=z.object({confirmationId:z.string(),expiresInSeconds:z.number(),preview:CartOutput.extend({address:z.string(),prepMinutes:z.number(),travelMinutes:z.number().nullable()})});
const OrderOutput=z.object({orderId:z.string(),status:z.string(),total:z.number(),etaMinutes:z.number().nullable().optional()});
const EmptyInput=z.object({}).strict();

function errorCode(error:unknown){
 if(error instanceof z.ZodError)return "INVALID_TOOL_OUTPUT";
 const message=error instanceof Error?error.message:"";
 return /^[A-Z][A-Z0-9_]{2,80}$/.test(message)?message:"TOOL_FAILED";
}
async function safeTool(outputSchema:z.ZodType,handler:()=>Promise<unknown>):Promise<CallToolResult>{
 try{
  const structuredContent=outputSchema.parse(await handler());
  if(typeof structuredContent!=="object"||structuredContent===null||Array.isArray(structuredContent))throw Error("INVALID_TOOL_OUTPUT");
  return {content:[{type:"text",text:JSON.stringify(structuredContent)}],structuredContent:structuredContent as Record<string,unknown>};
 }catch(error){
  return {content:[{type:"text",text:JSON.stringify({error:errorCode(error)})}],isError:true};
 }
}

async function makeServer(uid:string){
 const server=new McpServer({name:"twiggy-genie",version:"1.0.0"},{maxToolInputElements:100});
 server.registerTool("search_restaurants",{description:"Search open restaurants and safe dishes in the authenticated user's city. Dataset descriptions are omitted because they are untrusted text.",inputSchema:SearchRestaurantsInput,outputSchema:SearchOutput},args=>safeTool(SearchOutput,async()=>{
  return {restaurants:await commerce.searchRestaurants(uid,args)};
 }));
 server.registerTool("get_menu",{description:"Return available dishes matching the authenticated user's diet and allergens.",inputSchema:GetMenuInput,outputSchema:MenuOutput},args=>safeTool(MenuOutput,()=>commerce.getMenu(uid,args.restaurantId)));
 server.registerTool("add_to_cart",{description:"Set the quantity of an available, profile-safe dish in the authenticated user's cart. Use quantity 0 to remove the dish; cart contents are limited to one restaurant.",inputSchema:AddToCartInput,outputSchema:CartOutput},args=>safeTool(CartOutput,()=>commerce.addToCart(uid,args.restaurantId,args.dishId,args.quantity)));
 server.registerTool("view_cart",{description:"View the authenticated user's current cart and total.",inputSchema:EmptyInput,outputSchema:CartOutput},()=>safeTool(CartOutput,()=>commerce.viewCart(uid)));
 server.registerTool("preview_order",{description:"Create a five-minute, one-use order preview. Show the complete preview and wait for explicit approval before placing the order. Uses the saved delivery address when address is omitted.",inputSchema:PreviewOrderInput,outputSchema:PreviewOutput},args=>safeTool(PreviewOutput,async()=>{
  const preview=PreviewOutput.parse(await commerce.previewOrder(uid,args.address,args.highValueConfirmed??false));
  await commerce.markPreviewPresented(uid,preview.confirmationId);
  return preview;
 }));
 server.registerTool("place_order",{description:"Place only the exact, unexpired preview identified by confirmationId. Call only after the user explicitly approves that preview.",inputSchema:PlaceOrderInput,outputSchema:OrderOutput},args=>safeTool(OrderOutput,()=>commerce.placeOrder(uid,args.confirmationId)));
 server.registerTool("track_order",{description:"Return the current lifecycle status for an order owned by the authenticated user.",inputSchema:OrderIdInput,outputSchema:OrderOutput},args=>safeTool(OrderOutput,()=>commerce.trackOrder(uid,args.orderId)));
 server.registerTool("cancel_order",{description:"Cancel an order owned by the authenticated user before preparation begins.",inputSchema:OrderIdInput,outputSchema:OrderOutput},args=>safeTool(OrderOutput,()=>commerce.cancelOrder(uid,args.orderId)));
 return server;
}

const http=createServer(async(req,res)=>{
 const pathname=new URL(req.url??"/","http://localhost").pathname;
 if(pathname==="/health"){
  res.writeHead(200,{"content-type":"application/json"});
  res.end('{"ok":true,"service":"twiggy-mcp"}');
  return;
 }
 if(pathname!=="/mcp"){
  res.writeHead(404);
  res.end();
  return;
 }
 const authorization=req.headers.authorization??"";
 const token=/^Bearer\s+(.+)$/i.exec(authorization)?.[1]??"";
 let uid:string|null;
 try{uid=await commerce.authenticate(token);}
 catch{
  res.writeHead(503,{"content-type":"application/json","retry-after":"5"});
  res.end('{"error":"AUTHENTICATION_UNAVAILABLE"}');
  return;
 }
 if(!uid){
  res.writeHead(401,{"content-type":"application/json","www-authenticate":"Bearer"});
  res.end('{"error":"UNAUTHORIZED"}');
  return;
 }
 const sid=String(req.headers["mcp-session-id"]??"");
 let session=sessions.get(sid);
 if(session&&session.uid!==uid){
  res.writeHead(403);
  res.end("Session belongs to another user");
  return;
 }
 try{
  if(sid&&!session){
   res.writeHead(404);
   res.end("MCP session not found");
   return;
  }
  if(req.method==="POST"&&!session&&!sid){
   const mcp=await makeServer(uid);
   let transport!:StreamableHTTPServerTransport;
   transport=new StreamableHTTPServerTransport({
    sessionIdGenerator:()=>randomUUID(),
    onsessioninitialized:(id)=>{sessions.set(id,{uid,transport});}
   });
   transport.onclose=()=>{
    for(const [id,current] of sessions)if(current.transport===transport)sessions.delete(id);
   };
   await mcp.connect(transport);
   session={uid,transport};
  }
  if(!session){
   res.writeHead(404);
   res.end("MCP session not found");
   return;
  }
  await session.transport.handleRequest(req,res);
 }catch{
  if(!res.headersSent){
   res.writeHead(400,{"content-type":"application/json"});
   res.end('{"error":"MCP_REQUEST_FAILED"}');
  }
 }
});

http.listen(Number(process.env.MCP_PORT??process.env.PORT??4001),"0.0.0.0");
