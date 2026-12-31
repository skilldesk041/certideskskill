"""Deterministic multilingual intent recognition (English, Hindi, Hinglish)."""

from __future__ import annotations

import re

from app.models.conversation import (
    ConversationLanguage,
    DetectedIntent,
    IntentClassificationResult,
    IntentType,
)

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")

_HINGLISH_MARKERS: frozenset[str] = frozenset(
    {
        "aap",
        "aapka",
        "mera",
        "meri",
        "mere",
        "hai",
        "hain",
        "hoon",
        "hu",
        "nahi",
        "nhi",
        "mat",
        "kro",
        "karo",
        "karni",
        "karunga",
        "karungi",
        "kitna",
        "kitni",
        "kab",
        "kal",
        "aaj",
        "parso",
        "paisa",
        "paise",
        "rupaye",
        "baki",
        "baaki",
        "de",
        "dunga",
        "dungi",
        "bhej",
        "bhejo",
        "baat",
        "band",
        "dhanyawad",
        "shukriya",
        "namaste",
        "namaskar",
        "theek",
        "thik",
        "ji",
        "bhai",
        "sir",
        "madam",
        "abhi",
        "baad",
        "mein",
        "ke",
        "ki",
        "ka",
        "kist",
        "problem",
        "dikkat",
        "pareshani",
        "galat",
        "dobara",
    }
)

# Priority order matters when picking primary_intent for multi-intent utterances.
_INTENT_RULES: list[tuple[IntentType, str, tuple[str, ...]]] = [
    (
        IntentType.OPT_OUT_REQUEST,
        "opt_out_phrases",
        (
            r"\b(do not call|don't call|dont call|stop calling|unsubscribe|opt out|opt-out|"
            r"remove my number|never call again|call mat karo|call mat kro|dobara call mat|"
            r"band karo call|mujhe call mat|block kar dunga)\b",
            r"(कॉल मत|फ़ोन मत|फोन मत|दोबारा कॉल|बंद करो|हटा दो|नंबर हटा)",
        ),
    ),
    (
        IntentType.WRONG_NUMBER,
        "wrong_number_phrases",
        (
            r"\b(wrong number|wrong person|not that person|no such person|galat number|"
            r"galat aadmi|yahan koi nahi|ye mera number nahi|i am not)\b",
            r"(गलत नंबर|गलत व्यक्ति|यहाँ कोई नहीं|मेरा नाम नहीं)",
        ),
    ),
    (
        IntentType.FEE_DISPUTE,
        "dispute_phrases",
        (
            r"\b(dispute|wrong amount|incorrect fee|overcharged|already paid less|"
            r"galat fee|galat amount|zyada laga|jyada laga|bill galat|fee galat|"
            r"discount nahi diya|scholarship)\b",
            r"(गलत फीस|ज्यादा फीस|विवाद|गलत राशि|स्कॉलरशिप)",
        ),
    ),
    (
        IntentType.HUMAN_ASSISTANCE_REQUEST,
        "human_escalation_phrases",
        (
            r"\b(talk to (?:a )?(?:human|person|agent|staff|admin|manager|counselor)|"
            r"real person|human support|customer care|connect me|transfer|"
            r"insaan se baat|kisi se baat|staff se baat|admin se baat|sir se baat)\b",
            r"(इंसान से बात|किसी से बात|स्टाफ से बात|मैनेजर से बात|अधिकारी से)",
        ),
    ),
    (
        IntentType.FINANCIAL_DIFFICULTY,
        "difficulty_phrases",
        (
            r"\b(financial difficulty|financial problem|hardship|no money|short of money|"
            r"lost job|job loss|salary late|cannot afford|can't pay|cant pay|"
            r"paise nahi|paisa nahi|dikkat hai|pareshani|tang|mushkil|"
            r"salary nahi aayi|naukri chali)\b",
            r"(पैसे नहीं|आर्थिक दिक्कत|आर्थिक परेशानी|नौकरी|सैलरी नहीं|मुश्किल)",
        ),
    ),
    (
        IntentType.PAYMENT_ALREADY_COMPLETED,
        "already_paid_phrases",
        (
            r"\b(already paid|paid yesterday|paid today|paid last|payment done|"
            r"payment complete|receipt|transaction id|utr|kar diya hai|"
            r"bhar diya|jama kar diya|pay kar diya|de diya hai|bhej diya)\b",
            r"(पेमेंट कर दिया|फीस भर दी|जमा कर दिया|दे दिया है|रसीद|भुगतान हो गया)",
        ),
    ),
    (
        IntentType.INSTALLMENT_REQUEST,
        "installment_phrases",
        (
            r"\b(installment|instalment|emi|split payment|part payment|partial payment|"
            r"kist|kisto|kiston|tukde|aadh[ae]|half now)\b",
            r"(किस्त|किश्त|ईएमआई|पार्ट पेमेंट|थोड़ा अभी|आधा अभी)",
        ),
    ),
    (
        IntentType.PAYMENT_LINK_REQUEST,
        "payment_link_phrases",
        (
            r"\b(payment link|pay link|upi link|send link|whatsapp link|qr code|"
            r"link bhej|link bhejo|link send|online pay link|link dedo|link de do)\b",
            r"(पेमेंट लिंक|लिंक भेज|लिंक दे दो|यूपीआई लिंक|क्यूआर कोड)",
        ),
    ),
    (
        IntentType.PAYMENT_PROMISE,
        "promise_phrases",
        (
            r"\b(i will pay|i'll pay|will pay|pay tomorrow|pay on|pay next|promise to pay|"
            r"pay by|transfer tomorrow|kar dunga|kar dungi|bhar dunga|bhar dungi|"
            r"de dunga|de dungi|jama kar dunga|pay kar dunga|pay karunga)\b",
            r"(पेमेंट कर दूंगा|पेमेंट कर दूंगी|भर दूंगा|दे दूंगा|जमा कर दूंगा|कल भर|परसों भर)",
        ),
    ),
    (
        IntentType.CALLBACK_REQUEST,
        "callback_phrases",
        (
            r"\b(call back|callback|call me later|call tomorrow|call in evening|"
            r"call at|baad mein call|baad me call|kal call|shaam ko call|subah call)\b",
            r"(बाद में कॉल|कल कॉल|शाम को कॉल|सुबह कॉल|वापस कॉल)",
        ),
    ),
    (
        IntentType.NOT_AVAILABLE,
        "not_available_phrases",
        (
            r"\b(not available|busy right now|in a meeting|driving|can't talk|cant talk|"
            r"abhi busy|meeting mein|baad mein baat|baad me baat|abhi nahi)\b",
            r"(अभी व्यस्त|मीटिंग में|बात नहीं कर|गाड़ी चला)",
        ),
    ),
    (
        IntentType.FEE_AMOUNT_ENQUIRY,
        "fee_amount_phrases",
        (
            r"\b(how much|what is the fee|fee amount|pending fee|balance|dues|"
            r"total fee|amount due|kitni fee|kitna fee|kitna paisa|kitne paise|"
            r"kitna baki|kitna baaki|fee kitni|baki kitna)\b",
            r"(कितनी फीस|फीस कितनी|कितना बाकी|बकाया कितना|कितने पैसे|कुल फीस)",
        ),
    ),
    (
        IntentType.DUE_DATE_ENQUIRY,
        "due_date_phrases",
        (
            r"\b(due date|last date|deadline|when is it due|when to pay|kab tak|"
            r"last tarikh|aakhri tarikh|kab bharna|kab dena)\b",
            r"(अंतिम तिथि|आखिरी तारीख|कब तक|ड्यू डेट|कब भरना)",
        ),
    ),
    (
        IntentType.RECIPIENT_VERIFICATION,
        "verification_phrases",
        (
            r"\b(yes speaking|yes this is|i am speaking|speaking|confirmed|"
            r"that's me|thats me|correct person|yes it's me|haan main|han main|"
            r"haan ji|ji haan|ji bol raha|bol rahi|main hi hoon|my name is|mera naam)\b",
            r"(हाँ मैं|जी हाँ|बोल रहा|बोल रही|मेरा नाम|सही है|मैं ही)",
        ),
    ),
    (
        IntentType.CONVERSATION_ENDING,
        "ending_phrases",
        (
            r"\b(bye|goodbye|thank you|thanks|that's all|nothing else|have a nice day|"
            r"dhanyawad|shukriya|alvida|bas itna hi|ok bye)\b",
            r"(धन्यवाद|शुक्रिया|अलविदा|बाय|बस इतना ही)",
        ),
    ),
    (
        IntentType.GREETING,
        "greeting_phrases",
        (
            r"\b(hello|hi|hey|good morning|good afternoon|good evening|"
            r"namaste|namaskar|hlo|helo|ram ram|salam)\b",
            r"(नमस्ते|नमस्कार|हैलो|हेलो|सुप्रभात)",
        ),
    ),
]

_ESCALATION_INTENTS: frozenset[IntentType] = frozenset(
    {
        IntentType.FEE_DISPUTE,
        IntentType.FINANCIAL_DIFFICULTY,
        IntentType.HUMAN_ASSISTANCE_REQUEST,
    }
)


def detect_language(text: str, hint: ConversationLanguage | None = None) -> ConversationLanguage:
    if _DEVANAGARI_RE.search(text):
        return "hi"
    tokens = re.findall(r"[a-zA-Z]+", text.lower())
    if not tokens:
        return hint or "en"
    hinglish_hits = sum(1 for tok in tokens if tok in _HINGLISH_MARKERS)
    if hinglish_hits >= 1:
        return "hinglish"
    if hint in ("en", "hi", "hinglish") and len(tokens) <= 2:
        return hint
    return "en"


def classify_intents(
    text: str,
    *,
    language_hint: ConversationLanguage | None = None,
) -> IntentClassificationResult:
    """Classify one or more intents deterministically without fabricating confidence scores."""
    cleaned = text.strip()
    language = detect_language(cleaned, hint=language_hint)
    if not cleaned:
        return IntentClassificationResult(
            primary_intent=IntentType.UNKNOWN_INTENT,
            intents=[
                DetectedIntent(
                    intent=IntentType.UNKNOWN_INTENT,
                    matched_rule="empty_input",
                    confidence=None,
                    score_source="none",
                )
            ],
            detected_language=language,
            is_ambiguous=True,
            requires_clarification=True,
            requires_escalation=False,
            method="deterministic",
        )

    lowered = cleaned.lower()
    matched: list[DetectedIntent] = []
    for intent_type, rule_name, patterns in _INTENT_RULES:
        for pat in patterns:
            if re.search(pat, lowered):
                matched.append(
                    DetectedIntent(
                        intent=intent_type,
                        matched_rule=rule_name,
                        # Do not fabricate probabilistic confidence scores for rule hits.
                        confidence=None,
                        score_source="deterministic_rule",
                    )
                )
                break

    if not matched:
        return IntentClassificationResult(
            primary_intent=IntentType.UNKNOWN_INTENT,
            intents=[
                DetectedIntent(
                    intent=IntentType.UNKNOWN_INTENT,
                    matched_rule=None,
                    confidence=None,
                    score_source="none",
                )
            ],
            detected_language=language,
            is_ambiguous=True,
            requires_clarification=True,
            requires_escalation=False,
            method="deterministic",
        )

    primary = matched[0].intent
    requires_escalation = any(item.intent in _ESCALATION_INTENTS for item in matched)
    # If only vague greeting/verification mixed with unknown phrasing isn't ambiguous;
    # multiple conflicting operational requests flag clarification where appropriate.
    op_intents = {
        m.intent
        for m in matched
        if m.intent
        not in {
            IntentType.GREETING,
            IntentType.RECIPIENT_VERIFICATION,
            IntentType.CONVERSATION_ENDING,
        }
    }
    is_ambiguous = len(op_intents) > 2

    return IntentClassificationResult(
        primary_intent=primary,
        intents=matched,
        detected_language=language,
        is_ambiguous=is_ambiguous,
        requires_clarification=is_ambiguous,
        requires_escalation=requires_escalation,
        method="deterministic",
    )
