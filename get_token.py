"""Usage: python get_token.py <diet> <city> [allergens...]"""
import json, sys, urllib.request

diet, city, *allergens = sys.argv[1:]
body = json.dumps({"diet": diet, "city": city, "allergens": allergens, "budget": 500}).encode()
request = urllib.request.Request("http://127.0.0.1:8000/api/eval/token", body, {"Content-Type": "application/json"})
print(json.load(urllib.request.urlopen(request))["token"])
