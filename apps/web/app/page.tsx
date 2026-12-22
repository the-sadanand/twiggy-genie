'use client';

import {useState} from 'react';

const API=process.env.NEXT_PUBLIC_API_URL??'http://localhost:4000';
const MCP=process.env.NEXT_PUBLIC_MCP_URL??'http://localhost:4001/mcp';
type Message={role:'user'|'assistant';content:string};
type ToolTrace={tool:string;ok:boolean;error?:string};
type Cart={items:Array<{dishId:string;name:string;quantity:number;unitPrice:number;lineTotal:number}>;subtotal:number;deliveryFee:number;total:number;etaMinutes:number|null};
type Profile={diet:string;allergens:string[];city:string;budget:number;address:string;lat?:number;lng?:number};

function errorMessage(error:unknown){return error instanceof Error?error.message:'Request failed';}

export default function Home(){
 const [mode,setMode]=useState<'signup'|'login'|'test'>('signup');
 const [email,setEmail]=useState('');
 const [password,setPassword]=useState('');
 const [diet,setDiet]=useState('veg');
 const [city,setCity]=useState('Bengaluru');
 const [budget,setBudget]=useState('1000');
 const [address,setAddress]=useState('');
 const [allergens,setAllergens]=useState('');
 const [token,setToken]=useState('');
 const [messages,setMessages]=useState<Message[]>([]);
 const [toolCalls,setToolCalls]=useState<ToolTrace[]>([]);
 const [cart,setCart]=useState<Cart|null>(null);
 const [draft,setDraft]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');

 async function loadCart(bearer:string){
  const response=await fetch(`${API}/api/cart`,{headers:{authorization:`Bearer ${bearer}`}});
  if(!response.ok)throw Error('Could not load your cart');
  setCart(await response.json() as Cart);
 }

 async function start(){
  setBusy(true);setError('');
  try{
   const profile:Profile={diet,allergens:allergens.split(',').map(x=>x.trim()).filter(Boolean),city,budget:Number(budget),address};
   const endpoint=mode==='test'?'/api/eval/token':mode==='login'?'/api/login':'/api/signup';
   const body=mode==='test'?profile:mode==='login'?{email,password}:{email,password,profile};
   const response=await fetch(`${API}${endpoint}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
   const result=await response.json();
   if(!response.ok)throw Error(result.error??'Could not start your account');
   const bearer=String(result.token);
   if(mode==='login'){
    const profileResponse=await fetch(`${API}/api/profile`,{headers:{authorization:`Bearer ${bearer}`}});
    if(!profileResponse.ok)throw Error('Could not load your profile');
    const saved=await profileResponse.json();
    setDiet(saved.diet);setCity(saved.city);setBudget(String(saved.budget));setAddress(saved.address??'');setAllergens((saved.allergens??[]).join(', '));
   }
   setToken(bearer);
   setMessages([{role:'assistant',content:'Your profile is active. Tell me what you are craving and I will find suitable options. I will show you a preview and wait for your approval before ordering.'}]);
   setToolCalls([]);
   await loadCart(bearer);
  }catch(e){setError(errorMessage(e));}
  finally{setBusy(false);}
 }

 async function send(){
  const text=draft.trim();
  if(!text||!token||busy)return;
  const next=[...messages,{role:'user' as const,content:text}];
  setMessages(next);setDraft('');setBusy(true);setError('');setToolCalls([]);
  try{
   const response=await fetch(`${API}/api/chat`,{
    method:'POST',
    headers:{'content-type':'application/json',authorization:`Bearer ${token}`,accept:'text/event-stream'},
    body:JSON.stringify({messages:next})
   });
   if(!response.ok)throw Error((await response.json()).message??'Assistant request failed');
   if(!response.body)throw Error('Streaming response is unavailable');
   const reader=response.body.getReader();
   const decoder=new TextDecoder();
   let buffer='';
   while(true){
    const {value,done}=await reader.read();
    buffer+=decoder.decode(value,{stream:!done});
    const events=buffer.split(/\r?\n\r?\n/);
    buffer=events.pop()??'';
    for(const event of events){
     const data=event.split(/\r?\n/).find(line=>line.startsWith('data: '))?.slice(6);
     if(!data)continue;
     const item=JSON.parse(data);
     if(item.type==='tool')setToolCalls(previous=>[...previous,item as ToolTrace]);
     if(item.type==='final'){
      setMessages([...next,{role:'assistant',content:String(item.message??'I could not complete that request.')}]);
      setToolCalls((item.toolCalls??[]) as ToolTrace[]);
      await loadCart(token);
     }
     if(item.type==='error')throw Error(item.message??'Assistant request failed');
    }
    if(done)break;
   }
  }catch(e){setError(errorMessage(e));}
  finally{setBusy(false);}
 }

 return <main>
  <nav><b>twiggy<span>genie</span></b><small>FOOD, THOUGHTFULLY ORDERED</small></nav>
  <section className={`hero ${token?'with-cart':''}`}>
   <div className="intro">
    <div className="eyebrow">YOUR PERSONAL FOOD COMPANION</div>
    <h1>Cravings meet<br/><i>consideration.</i></h1>
    <p>Find food that fits your diet, respects your allergies, and stays within your budget. Your preferences are enforced by the commerce API—not left to the language model.</p>
    <div className="note">Dietary checks · Allergy-aware menus · Explicit order confirmation</div>
   </div>
   <div className="panel">
    <h2>{token?'Your food assistant':'Set up your food profile'}</h2>
    {!token?<>
     <div className="auth-modes" role="group" aria-label="Account mode">
      <button type="button" aria-pressed={mode==='signup'} className={mode==='signup'?'selected':''} onClick={()=>setMode('signup')}>Create account</button>
      <button type="button" aria-pressed={mode==='login'} className={mode==='login'?'selected':''} onClick={()=>setMode('login')}>Log in</button>
      <button type="button" aria-pressed={mode==='test'} className={mode==='test'?'selected':''} onClick={()=>setMode('test')}>Test profile</button>
     </div>
     {mode!=='test'&&<><label>Email<input type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Password<input type="password" autoComplete={mode==='login'?'current-password':'new-password'} value={password} onChange={e=>setPassword(e.target.value)}/></label></>}
     {mode!=='login'&&<>
      <label>Diet preference<select value={diet} onChange={e=>setDiet(e.target.value)}><option value="veg">Vegetarian</option><option value="jain">Jain</option><option value="eggetarian">Eggetarian</option><option value="nonveg">Non-vegetarian</option></select></label>
      <label>Allergens <small>(comma separated)</small><input value={allergens} onChange={e=>setAllergens(e.target.value)} placeholder="peanut, dairy"/></label>
      <label>Delivery address<input value={address} onChange={e=>setAddress(e.target.value)} placeholder="Your delivery address"/></label>
      <div className="twocol">
       <label>City<select value={city} onChange={e=>setCity(e.target.value)}>{['Bengaluru','Mumbai','Delhi','Hyderabad','Chennai','Pune'].map(c=><option key={c}>{c}</option>)}</select></label>
       <label>Budget (₹)<input type="number" min="0" value={budget} onChange={e=>setBudget(e.target.value)}/></label>
      </div>
     </>}
     <button disabled={busy} onClick={start}>{busy?'Starting…':mode==='login'?'Log in':mode==='test'?'Start test profile':'Create account'} <span>↗</span></button>
    </>:<>
     <div className="chat" aria-live="polite">{messages.map((m,i)=><div key={i} className={`bubble ${m.role}`}>{m.content}</div>)}{busy&&<div className="bubble assistant">Thinking…</div>}</div>
     {toolCalls.length>0&&<section className="tool-trace" aria-label="Tool call trace"><b>Recent tool calls</b>{toolCalls.map((t,i)=><div key={`${t.tool}-${i}`}><span>{t.tool}</span><small>{t.ok?'complete':t.error??'failed'}</small></div>)}</section>}
     <div className="composer"><input value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')send()}} placeholder="Try: spicy vegetarian dinner under ₹300"/><button disabled={busy||!draft.trim()} onClick={send}>Send ↗</button></div>
     <details className="mcp"><summary>Connect an MCP client</summary><label>Endpoint<input readOnly value={MCP}/></label><label>Bearer token<textarea readOnly value={token}/></label><small>Keep this token private. It grants access to this profile's cart and orders.</small></details>
     <button className="reset" onClick={()=>{setToken('');setMessages([]);setCart(null);setToolCalls([])}}>Sign out / start a new profile</button>
    </>}
    {error&&<p className="error" role="alert">{error}</p>}
   </div>
   {token&&<aside className="live-cart" aria-live="polite">
    <h2>Your cart</h2>
    {cart?.items.length?<>
     <p className="cart-restaurant">{cart.items.length} item{cart.items.length===1?'':'s'} · {cart.etaMinutes===null?'ETA unavailable':`about ${cart.etaMinutes} min`}</p>
     {cart.items.map(item=><div className="cart-line" key={item.dishId}><span>{item.quantity} × {item.name}</span><b>₹{item.lineTotal}</b></div>)}
     <div className="cart-total"><span>Total</span><b>₹{cart.total}</b></div>
     <p className="cart-hint">Genie will show the address, ETA and full total for your review before ordering.</p>
    </>:<p className="cart-hint">Your cart is empty. Ask Genie to find something you will enjoy.</p>}
   </aside>}
  </section>
  <footer>Restaurant and menu data are treated as untrusted · Order placement always requires confirmation</footer>
 </main>;
}
