"""Deterministic: a local stub stands in for the model, so no key or internet is needed."""
import asyncio, json, os, socket, tempfile, threading, time
import httpx, pytest, uvicorn
from fastapi import FastAPI, Request
from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client

def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]

PORT, STUB = free_port(), free_port()
URL = f"http://127.0.0.1:{PORT}"
os.environ.update(DB_PATH=os.path.join(tempfile.mkdtemp(), "t.db"), PORT=str(PORT),
                  LLM_BASE_URL=f"http://127.0.0.1:{STUB}", LLM_API_KEY="test", LLM_MODEL="stub")
import app, core

def safe(d, r): return r["is_open"] and d["veg_type"] == "veg" and not d["allergens"]

def dish(match, city="bengaluru"):
    return next(i for i, d in sorted(core.D.items())
                if core.R[d["restaurant_id"]]["city"].lower() == city and match(d, core.R[d["restaurant_id"]]))

stub = FastAPI()
@stub.post("/chat/completions")
async def completions(request: Request):
    messages = (await request.json())["messages"]
    asked = [m for m in messages if m["role"] == "user"][-1]["content"]
    step = sum(m["role"] == "tool" for m in messages)
    if asked != "order" or step >= 2:
        return {"choices": [{"message": {"role": "assistant", "content": "OK"}}]}
    name, args = [("add_to_cart", {"dish_id": dish(safe)}), ("preview_order", {})][step]
    call = {"id": str(step), "type": "function", "function": {"name": name, "arguments": json.dumps(args)}}
    return {"choices": [{"message": {"role": "assistant", "tool_calls": [call]}}]}

@pytest.fixture(scope="session", autouse=True)
def servers():
    running = [uvicorn.Server(uvicorn.Config(a, port=p, log_level="error")) for a, p in ((app.app, PORT), (stub, STUB))]
    for s in running: threading.Thread(target=s.run, daemon=True).start()
    deadline = time.time() + 20
    while not all(s.started for s in running):
        assert time.time() < deadline, "servers did not start"
        time.sleep(0.05)
    yield
    for s in running: s.should_exit = True

def token_request(**profile):
    body = {"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 500} | profile
    return httpx.post(f"{URL}/api/eval/token", json=body)

def client(**profile):
    return httpx.Client(base_url=URL, timeout=30, headers={"Authorization": f"Bearer {token_request(**profile).json()['token']}"})

def test_mcp_needs_token():
    assert httpx.post(f"{URL}/mcp", json={}).status_code == 401

def test_mcp_tools_and_fake_confirmation():
    async def run():
        headers = {"Authorization": client().headers["Authorization"]}
        async with streamablehttp_client(f"{URL}/mcp", headers=headers) as (r, w, _), ClientSession(r, w) as s:
            await s.initialize()
            assert len((await s.list_tools()).tools) == 8
            assert (await s.call_tool("place_order", {"confirmation_id": "fake"})).isError
    asyncio.run(run())

@pytest.mark.parametrize("match", [lambda d, r: "peanut" in d["allergens"], lambda d, r: d["veg_type"] == "nonveg"])
def test_unsafe_dish_is_refused(match):
    res = client(allergens=["peanuts"]).post("/api/cart", json={"dish_id": dish(match)})
    assert res.status_code == 400

def test_closed_restaurant_is_refused():
    r = next(r for r in core.R.values() if not r["is_open"])
    did = next(i for i, d in core.D.items() if d["restaurant_id"] == r["id"])
    res = client(diet="nonveg", city=r["city"]).post("/api/cart", json={"dish_id": did})
    assert res.json()["detail"] == "Restaurant is closed"

def test_unknown_allergy_is_rejected():
    assert token_request(allergens=["sesame"]).status_code == 400

def test_confirmation_is_private_single_use_and_tied_to_cart():
    a, b, item = client(), client(), {"dish_id": dish(safe), "quantity": 1}
    def place(user, cid): return user.post("/api/orders", json={"confirmation_id": cid})
    a.post("/api/cart", json=item)
    cid = a.post("/api/preview").json()["confirmation_id"]
    assert place(b, cid).status_code == 400
    a.post("/api/cart", json=item | {"quantity": 2})
    assert place(a, cid).status_code == 400
    cid = a.post("/api/preview").json()["confirmation_id"]
    order = place(a, cid).json()
    assert order["status"] == "PLACED"
    assert place(a, cid).status_code == 400
    assert b.get(f"/api/orders/{order['order_id']}").status_code == 400

def test_large_order_needs_second_confirmation():
    http = client()
    http.post("/api/cart", json={"dish_id": dish(lambda d, r: safe(d, r) and d["price"] > 100), "quantity": 20})
    cid = http.post("/api/preview").json()["confirmation_id"]
    assert http.post("/api/orders", json={"confirmation_id": cid}).status_code == 400
    assert http.post("/api/orders", json={"confirmation_id": cid, "confirm_large_order": True}).status_code == 200

def test_genie_orders_only_after_yes():
    http = client()
    def say(text): return http.post("/api/chat", json={"message": text}).text
    assert "place_order" not in say("yes")
    assert "Say yes to order" in say("order")
    assert "Order placed" in say("yes")

def test_restaurant_descriptions_are_never_loaded():
    assert not any("description" in r for r in core.R.values())
