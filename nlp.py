"""Small, dependency-free NLP for StudentMind.

Reads a short note the student writes in their own words (English, Hinglish, Hindi or Marathi) and returns:
  - sentiment  : lexicon based score from -1 (very negative) to +1 (very positive) with negation / intensifier handling
  - themes     : what the note is about (exam stress, sleep, phone use, loneliness, ...)
  - risk       : True when the text contains words about self-harm (the site then shows the helpline first)
The text itself is never stored - only these derived results.
"""
import re

TOKEN = re.compile(r"[\wऀ-ॿ']+", re.UNICODE)

NEG_WORDS = {  # English + Hinglish + Hindi + Marathi
    "sad", "tired", "exhausted", "stressed", "stress", "anxious", "anxiety", "worried", "worry", "scared", "afraid", "fear",
    "angry", "anger", "irritated", "frustrated", "lonely", "alone", "empty", "hopeless", "worthless", "useless", "depressed",
    "depression", "low", "bad", "worse", "worst", "awful", "terrible", "cry", "crying", "hate", "bored", "burnout", "burnt",
    "overwhelmed", "pressure", "panic", "nervous", "restless", "insomnia", "unable", "failed", "fail", "failure", "guilty",
    "ashamed", "lost", "stuck", "numb", "pain", "hurt", "upset", "tension", "headache", "distracted", "addicted", "addiction",
    "udaas", "pareshan", "pareshaan", "thak", "thaka", "thaki", "dar", "ghabrahat", "akela", "akeli", "bura", "buri", "gussa",
    "tanav", "chinta", "rona", "ro", "bekar", "nirash", "bechain", "dukhi", "dukh", "thakaan",
    "उदास", "परेशान", "थका", "थकी", "थकान", "डर", "घबराहट", "अकेला", "अकेली", "बुरा", "बुरी", "गुस्सा", "तनाव", "चिंता",
    "रोना", "बेकार", "निराश", "बेचैन", "दुखी", "दुख", "दबाव",
    "उदास", "त्रास", "थकलो", "थकले", "भीती", "एकटा", "एकटी", "वाईट", "राग", "ताण", "काळजी", "रडू", "निराश", "बेचैन", "दुःखी",
}
POS_WORDS = {
    "happy", "good", "great", "better", "best", "fine", "calm", "relaxed", "peaceful", "excited", "motivated", "confident",
    "proud", "grateful", "thankful", "hopeful", "energetic", "fresh", "enjoy", "enjoyed", "enjoying", "love", "loved", "fun",
    "positive", "productive", "focused", "improving", "improved", "balanced", "healthy", "strong", "joy", "smile", "relief",
    "khush", "khushi", "accha", "acha", "achha", "badhiya", "mast", "shant", "sukoon", "umeed", "himmat", "maza", "behtar",
    "खुश", "खुशी", "अच्छा", "अच्छी", "बढ़िया", "शांत", "सुकून", "उम्मीद", "हिम्मत", "मज़ा", "बेहतर",
    "आनंद", "छान", "चांगले", "चांगला", "शांत", "समाधान", "आशा", "मजा", "सुंदर",
}
NEGATORS = {"not", "no", "never", "cannot", "cant", "can't", "dont", "don't", "didnt", "didn't", "isnt", "isn't", "wasnt",
            "wasn't", "without", "nahi", "nahin", "nhi", "na", "mat", "नहीं", "न", "मत", "नाही", "नको"}
BOOSTERS = {"very", "so", "really", "extremely", "too", "totally", "bahut", "bohot", "bohat", "kaafi", "ekdum", "बहुत", "काफ़ी",
            "बहोत", "खूप", "फार", "अत्यंत"}

THEMES = {
    "exam": ["exam", "exams", "test", "marks", "result", "results", "study", "studies", "assignment", "deadline", "syllabus",
             "backlog", "grades", "placement", "pareeksha", "padhai", "परीक्षा", "पढ़ाई", "अभ्यास", "परीक्षेचा", "अभ्यासाचा"],
    "sleep": ["sleep", "sleepless", "insomnia", "awake", "nightmare", "late night", "neend", "so nahi", "नींद", "झोप", "झोपे"],
    "phone": ["phone", "mobile", "instagram", "reels", "reel", "youtube", "scrolling", "scroll", "social media", "screen",
              "whatsapp", "snapchat", "tiktok", "gaming", "game", "फोन", "मोबाइल", "रील", "मोबाईल", "स्क्रीन"],
    "lonely": ["lonely", "alone", "no friends", "left out", "ignored", "isolated", "akela", "akeli", "अकेला", "अकेली", "एकटा", "एकटी"],
    "anxiety": ["anxious", "anxiety", "worried", "worry", "panic", "nervous", "overthinking", "overthink", "scared", "afraid",
                "ghabrahat", "chinta", "डर", "घबराहट", "चिंता", "भीती", "काळजी"],
    "mood": ["sad", "depressed", "empty", "hopeless", "crying", "cry", "numb", "udaas", "dukhi", "उदास", "दुखी", "निराश", "रडू"],
    "anger": ["angry", "anger", "irritated", "irritable", "frustrated", "gussa", "गुस्सा", "राग"],
    "family": ["family", "parents", "mother", "father", "mom", "dad", "brother", "sister", "home", "ghar", "mummy", "papa",
               "परिवार", "माँ", "पापा", "घर", "आई", "बाबा"],
    "focus": ["focus", "concentrate", "concentration", "distracted", "procrastinate", "procrastination", "motivation", "lazy",
              "dhyan", "ध्यान", "लक्ष"],
    "health": ["headache", "tired", "fatigue", "exhausted", "weak", "eyes", "back pain", "sick", "thakan", "थकान", "थका", "थकलो"],
    "positive": ["happy", "grateful", "proud", "enjoy", "excited", "improving", "better", "khush", "खुश", "छान"],
}

RISK_PHRASES = [  # self-harm / suicide. Kept broad on purpose: a false alarm only shows a helpline, never a diagnosis.
    "kill myself", "end my life", "end it all", "suicide", "suicidal", "want to die", "wanna die", "better off dead",
    "hurt myself", "harm myself", "self harm", "self-harm", "cut myself", "no reason to live", "don't want to live",
    "dont want to live", "marna chahta", "marna chahti", "mar jana", "jaan de", "khud ko khatam", "khatam kar", "jeene ka mann nahi",
    "jeena nahi", "सुसाइड", "आत्महत्या", "मर जाना", "मरना चाहत", "जान दे", "खुद को खत्म", "जीने का मन नहीं", "जीना नहीं",
    "जीवन संपव", "स्वतःला संपव", "मरावेसे", "जगावेसे वाटत नाही", "जगायचे नाही",
]


def _tokens(text):
    return [w.lower() for w in TOKEN.findall(text)]


CLAUSE = re.compile(r"[,.;:!?\n]+|\b(?:but|and then|lekin|par|magar|पर|लेकिन|परंतु|पण)\b", re.IGNORECASE)


def analyse(text):
    """Return {"sentiment": float, "label": str, "themes": [str], "risk": bool, "words": int}."""
    text = (text or "").strip()[:600]
    low = text.lower()
    risk = any(p in low for p in RISK_PHRASES)
    score, hits, words = 0.0, 0, 0
    for clause in CLAUSE.split(low):  # negation never leaks across a comma / "but"
        toks = _tokens(clause or "")
        words += len(toks)
        for i, w in enumerate(toks):
            val = 1.0 if w in POS_WORDS else -1.0 if w in NEG_WORDS else 0.0
            if not val:
                continue
            window = toks[max(0, i - 2):i]
            if any(x in NEGATORS for x in window) or (i + 1 < len(toks) and toks[i + 1] in ("nahi", "nahin", "nhi", "नहीं", "नाही")):
                val = -val * 0.8  # "not happy" is negative, "not sad" is mildly positive
            if any(x in BOOSTERS for x in window):
                val *= 1.4
            score += val
            hits += 1
    # squash to -1..1; short notes with one strong word still move the needle
    norm = score / ((score * score + 4) ** 0.5) if hits else 0.0
    if risk:
        norm = min(norm, -0.8)
    label = "negative" if norm <= -0.2 else "positive" if norm >= 0.2 else "neutral"
    themes = []
    for name, ws in THEMES.items():
        if any((re.search(r"\b" + re.escape(k) + r"\b", low) if k.isascii() else k in low) for k in ws):
            themes.append(name)
    if "positive" in themes and label != "positive":
        themes.remove("positive")
    return {"sentiment": round(norm, 2), "label": label, "themes": themes[:5], "risk": bool(risk), "words": words}
