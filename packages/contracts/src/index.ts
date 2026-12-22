import { z } from "zod";
const CITIES=["Bengaluru","Mumbai","Delhi","Hyderabad","Chennai","Pune"] as const;
const CitySchema=z.string().trim().transform(value=>CITIES.find(city=>city.toLowerCase()===value.toLowerCase())??value).pipe(z.enum(CITIES));
export const ProfileSchema=z.object({
 diet:z.enum(["veg","jain","eggetarian","nonveg"]),
 allergens:z.array(z.string().trim().min(1)).max(20).default([]),
 city:CitySchema,
 budget:z.number().int().nonnegative().max(1_000_000).default(1000),
 address:z.string().trim().max(300).default(""),
 lat:z.number().min(-90).max(90).optional(),
 lng:z.number().min(-180).max(180).optional()
}).strict().refine(p=>(p.lat===undefined)===(p.lng===undefined),{message:"lat and lng must be provided together"});
export type UserProfile=z.infer<typeof ProfileSchema>;
const NestedEvalTokenRequest=z.object({profile:ProfileSchema}).strict();
export const EvalTokenRequest=z.union([ProfileSchema,NestedEvalTokenRequest]).transform(input=>"profile" in input?input.profile:input);
export const SignupRequest=z.object({email:z.string().trim().email().max(254),password:z.string().min(8).max(128),profile:ProfileSchema}).strict();
export const LoginRequest=z.object({email:z.string().trim().email().max(254),password:z.string().min(8).max(128)}).strict();
export const SearchRestaurantsInput=z.object({query:z.string().trim().max(160).optional(),cuisine:z.string().trim().max(80).optional(),maxPrice:z.number().int().positive().optional(),minRating:z.number().min(0).max(5).optional(),maxEta:z.number().int().positive().optional(),vegOnly:z.boolean().optional(),spiceLevel:z.number().int().min(0).max(5).optional(),limit:z.number().int().min(1).max(20).default(10)}).strict();
export const GetMenuInput=z.object({restaurantId:z.string().regex(/^R\\d{3}$/)}).strict();
export const AddToCartInput=z.object({restaurantId:z.string().regex(/^R\\d{3}$/),dishId:z.string().regex(/^D\\d{4}$/),quantity:z.number().int().min(0).max(20)}).strict();
export const PreviewOrderInput=z.object({address:z.string().trim().min(5).max(300).optional(),highValueConfirmed:z.boolean().optional()}).strict();
export const PlaceOrderInput=z.object({confirmationId:z.string().min(40).max(200)}).strict();
export const OrderIdInput=z.object({orderId:z.string().min(1)}).strict();
export type ToolName="search_restaurants"|"get_menu"|"add_to_cart"|"view_cart"|"preview_order"|"place_order"|"track_order"|"cancel_order";
