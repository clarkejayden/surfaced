"""Print Gemini models this key can call with generateContent."""
from google import genai

client = genai.Client()  # reads GEMINI_API_KEY; keep a reference so it stays open
for m in client.models.list():
    actions = getattr(m, "supported_actions", None) or []
    if "generateContent" in actions or not actions:
        print(m.name)
