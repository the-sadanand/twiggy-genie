import {describe,it,expect} from "vitest";
import {AddToCartInput,EvalTokenRequest,PlaceOrderInput} from "./index.js";
describe("evaluation token request contract",()=>{
 it("accepts the flat profile contract and applies defaults",()=>{
  const parsed=EvalTokenRequest.parse({diet:"veg",allergens:["peanut"],city:"Bengaluru"});
  expect(parsed).toMatchObject({diet:"veg",budget:1000,address:""});
 });
 it("continues to accept the legacy nested profile contract",()=>{
  expect(EvalTokenRequest.parse({profile:{diet:"veg",allergens:[],city:"Delhi"}}).city).toBe("Delhi");
 });
 it("rejects unsupported diet values",()=>{
  expect(EvalTokenRequest.safeParse({diet:"vegan",allergens:[],city:"Delhi",budget:500}).success).toBe(false);
 });
 it("rejects negative budgets",()=>{
  expect(EvalTokenRequest.safeParse({diet:"veg",allergens:[],city:"Delhi",budget:-1}).success).toBe(false);
 });
 it("requires location coordinates as a pair",()=>{
  expect(EvalTokenRequest.safeParse({diet:"veg",city:"Delhi",lat:28.6}).success).toBe(false);
 });
 it("canonicalizes supported cities and rejects unsupported locations",()=>{
  expect(EvalTokenRequest.parse({diet:"veg",city:"bengaluru"}).city).toBe("Bengaluru");
  expect(EvalTokenRequest.safeParse({diet:"veg",city:"Kolkata"}).success).toBe(false);
 });
 it("rejects identity and unexpected fields in commerce tool inputs",()=>{
  expect(AddToCartInput.safeParse({restaurantId:"R001",dishId:"D0001",quantity:1,userId:"other-user"}).success).toBe(false);
  expect(PlaceOrderInput.safeParse({confirmationId:"a".repeat(48),userId:"other-user"}).success).toBe(false);
  expect(AddToCartInput.safeParse({restaurantId:"R001",dishId:"D0001",quantity:0}).success).toBe(true);
 });
});
