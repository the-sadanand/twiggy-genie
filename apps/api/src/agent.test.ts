import {beforeEach,afterEach,describe,expect,it,vi} from "vitest";

const state=vi.hoisted(()=>({
 confirmationId:"c".repeat(48),
 presented:false,
 previewOrder:vi.fn(),
 placeOrder:vi.fn()
}));

vi.mock("@twiggy/commerce",()=>({
 searchRestaurants:vi.fn(),
 getMenu:vi.fn(),
 addToCart:vi.fn(),
 viewCart:vi.fn(),
 previewOrder:(...args:unknown[])=>state.previewOrder(...args),
 markPreviewPresented:vi.fn(async()=>{state.presented=true;}),
 getLatestPendingConfirmationId:vi.fn(async()=>state.presented?state.confirmationId:null),
 placeOrder:(...args:unknown[])=>state.placeOrder(...args),
 trackOrder:vi.fn(),
 cancelOrder:vi.fn()
}));

import {runAgent} from "./agent.js";

const tool=(name:string,args:Record<string,unknown>)=>({
 id:`call-${name}`,
 type:"function",
 function:{name,arguments:JSON.stringify(args)}
});

describe("order confirmation gate",()=>{
 beforeEach(()=>{
  state.presented=false;
  state.previewOrder.mockReset().mockResolvedValue({
   confirmationId:state.confirmationId,
   expiresInSeconds:300,
   preview:{items:[{name:"Dosa",quantity:1,lineTotal:250}],address:"Test address",total:250,etaMinutes:null}
  });
  state.placeOrder.mockReset().mockResolvedValue({orderId:"order-1",status:"PLACED",total:250,etaMinutes:null});
  vi.stubEnv("LLM_API_KEY","test-key");
  vi.stubEnv("LLM_BASE_URL","https://llm.example/v1");
 });
 afterEach(()=>{
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
 });

 it("does not place an order in the same turn that creates its preview",async()=>{
  const answers=[
   {role:"assistant",tool_calls:[tool("preview_order",{address:"Test address"}),tool("place_order",{confirmationId:state.confirmationId})]},
   {role:"assistant",content:"I can help with that."}
  ];
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({choices:[{message:answers.shift()}],usage:{prompt_tokens:10,completion_tokens:5}}),{status:200})));

  const first=await runAgent("user-1",[{role:"user",content:"yes"}]);

  expect(state.placeOrder).not.toHaveBeenCalled();
  expect(first.message).toContain("This is only a preview; no order has been placed.");
  expect(first.message).toContain("Deliver to: Test address");
  expect(state.presented).toBe(true);
 });

 it("places the previously presented preview only on a later affirmative turn",async()=>{
  state.presented=true;
  const answers=[
   {role:"assistant",tool_calls:[tool("place_order",{confirmationId:state.confirmationId})]},
   {role:"assistant",content:"Order placed."}
  ];
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({choices:[{message:answers.shift()}],usage:{prompt_tokens:10,completion_tokens:5}}),{status:200})));

  const result=await runAgent("user-1",[
   {role:"assistant",content:"Order preview. Reply yes to place this exact order."},
   {role:"user",content:"yes"}
  ]);

  expect(state.placeOrder).toHaveBeenCalledWith("user-1",state.confirmationId);
  expect(result.message).toBe("Order placed.");
 });

 it("does not treat a bare yes as approval for a high-value preview",async()=>{
  const answers=[
   {role:"assistant",tool_calls:[tool("preview_order",{address:"Test address",highValueConfirmed:true})]},
   {role:"assistant",content:"Please confirm the preview."}
  ];
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({choices:[{message:answers.shift()}],usage:{prompt_tokens:10,completion_tokens:5}}),{status:200})));

  await runAgent("user-1",[{role:"user",content:"yes"}]);

  expect(state.previewOrder).not.toHaveBeenCalled();
 });

 it("allows a high-value preview after a separate affirmative response to the threshold prompt",async()=>{
  const answers=[
   {role:"assistant",tool_calls:[tool("preview_order",{address:"Test address",highValueConfirmed:true})]},
   {role:"assistant",content:"I prepared the preview."}
  ];
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({choices:[{message:answers.shift()}],usage:{prompt_tokens:10,completion_tokens:5}}),{status:200})));

  const result=await runAgent("user-1",[
   {role:"assistant",content:"The cart is above ₹2,000. Do you approve before I prepare a preview?"},
   {role:"user",content:"yes"}
  ]);

  expect(state.previewOrder).toHaveBeenCalled();
  expect(result.message).toContain("This is only a preview; no order has been placed.");
 });
});
