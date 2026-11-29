"""One-off: add spoken follow-up answers (Q&A), hospital names in Marathi, Hindi
and Kannada, and new screen strings. Kept in the repo so the change is reviewable.
Run once: python scripts/add_faq.py"""

import csv
import io
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"

# Words that point to each question topic. Checked in this order.
TOPICS = {
    "healer": ["मांत्रिक", "बाबा", "भगत", "देवऋषी", "झाड़", "झाड", "फूंक", "ओझा", "ಮಂತ್ರವಾದಿ", "ಪೂಜಾರಿ", "mantrik", "baba", "bhagat", "ojha", "jhaad"],
    "remedy": ["हळद", "हल्दी", "चुना", "चूना", "माती", "मिट्टी", "तेल", "देशी", "देसी", "घरगुती", "जडीबूटी", "टूथपेस्ट", "ಅರಿಶಿನ", "ಸುಣ್ಣ", "ಮನೆಮದ್ದು", "ಎಣ್ಣೆ", "haldi", "halad", "chuna", "mati", "mitti", "tel", "desi", "gharguti", "toothpaste"],
    "ice": ["बर्फ", "बर्फ़", "ಐಸ್", "barf", "ice"],
    "tablet": ["गोळी", "गोळ्या", "गोली", "गोलियां", "टैबलेट", "टॅबलेट", "पेनकिलर", "क्रोसिन", "पॅरासिटामॉल", "पैरासिटामोल", "ಮಾತ್ರೆ", "goli", "tablet", "painkiller", "crocin", "paracetamol"],
    "cost": ["पैसे", "पैसा", "खर्च", "फी", "फीस", "मोफत", "मुफ़्त", "मुफ्त", "ಹಣ", "ಖರ್ಚು", "ದುಡ್ಡು", "ಉಚಿತ", "paise", "paisa", "kharcha", "fees", "cost", "free", "mofat", "muft"],
    "time": ["किती वेळ", "कितनी देर", "कब तक", "कितना समय", "किती वेळा", "ಎಷ್ಟು ಹೊತ್ತು", "ಎಷ್ಟು ಸಮಯ", "kiti vel", "kitni der", "kab tak", "how long", "वेळ", "देर", "ಹೊತ್ತು"],
    "water": ["पाणी", "पानी", "ನೀರು", "pani", "paani", "water", "पिऊ", "पाजू", "पिला", "पिलाएं", "पिलाऊं", "ಕುಡಿಸ", "piu", "pilau"],
    "move": ["चालू", "चालवू", "चालायला", "चलना", "चलने", "चला", "उठा", "उचल", "हलव", "हिला", "ನಡೆ", "ಎತ್ತ", "chalu", "chalna", "utha", "hila", "uthakar", "uthake", "utha kar", "उठाकर", "उचलून", "walk"],
}

NO_MOUTH = ["pesticide", "stroke", "seizure", "breathing", "drowning", "shock"]
LIGHT_MOVE = ["burn", "dog", "general"]

A = {
    "mr": {
        "water": {"default": "पूर्ण शुद्धीवर असेल तरच थोडं थोडं पाणी द्या. झोपाळू किंवा बेशुद्ध असेल तर तोंडात काहीही नको.",
                  "nomouth": "नाही. आत्ता तोंडाने काहीही देऊ नका.",
                  "heat": "हो. शुद्धीवर असेल तर थोडं थोडं पाणी किंवा ORS द्या.",
                  "general": "हो. भरपूर पाणी किंवा ORS द्या."},
        "remedy": {"default": "नाही. हळद, चुना, माती, तेल किंवा कोणतंही देशी औषध लावू नका. फक्त स्वच्छ पाणी आणि स्वच्छ कपडा.",
                   "burn": "नाही. टूथपेस्ट, तेल, तूप किंवा बर्फ नको. फक्त थंड वाहतं पाणी."},
        "healer": {"default": "नाही. मांत्रिकाकडे वेळ जातो. आत्ताच सरकारी दवाखान्यात न्या."},
        "move": {"default": "रुग्णाला चालू देऊ नका. उचलून किंवा गाडीत न्या.",
                 "fracture": "मान किंवा पाठीला लागलं असेल तर अजिबात हलवू नका. 108 ची वाट पहा.",
                 "light": "चालू शकत असेल तर चालेल, पण लगेच दवाखान्यात जा."},
        "time": {"default": "उशीर करू नका. जितकं लवकर दवाखान्यात, तितकं चांगलं.",
                 "bleeding": "कमीत कमी दहा मिनिटं न सोडता दाबून ठेवा.",
                 "burn": "वीस मिनिटं थंड वाहत्या पाण्याखाली धरा.",
                 "dog": "पंधरा मिनिटं साबण आणि पाण्याने धुवा. लस आजच घ्या.",
                 "snake": "विषावरचं इंजेक्शन लवकर दिलं तर जास्त काम करतं. आत्ताच निघा.",
                 "general": "एका दिवसात बरं वाटलं नाही किंवा धोक्याचं लक्षण दिसलं तर PHC मध्ये जा."},
        "cost": {"default": "सरकारी दवाखान्यात उपचार आणि 108 ॲम्ब्युलन्स मोफत आहेत."},
        "tablet": {"default": "डॉक्टरांनी सांगितल्याशिवाय कोणतीही गोळी देऊ नका. सल्ल्यासाठी 104 ला फोन करा."},
        "ice": {"default": "बर्फ थेट लावू नका. थंड ओला कपडा चालेल.",
                "snake": "सापाच्या चाव्यावर बर्फ लावू नका."},
    },
    "hi": {
        "water": {"default": "पूरी तरह होश में हो तभी थोड़ा थोड़ा पानी दीजिए. सुस्त या बेहोश हो तो मुंह में कुछ मत डालिए.",
                  "nomouth": "नहीं. अभी मुंह से कुछ भी मत दीजिए.",
                  "heat": "हां. होश में हो तो थोड़ा थोड़ा पानी या ORS दीजिए.",
                  "general": "हां. खूब पानी या ORS दीजिए."},
        "remedy": {"default": "नहीं. हल्दी, चूना, मिट्टी, तेल या कोई देसी दवा मत लगाइए. सिर्फ़ साफ़ पानी और साफ़ कपड़ा.",
                   "burn": "नहीं. टूथपेस्ट, तेल, घी या बर्फ़ नहीं. सिर्फ़ ठंडा बहता पानी."},
        "healer": {"default": "नहीं. झाड़-फूंक में समय जाता है. अभी सरकारी अस्पताल ले जाइए."},
        "move": {"default": "मरीज़ को चलने मत दीजिए. उठाकर या गाड़ी में ले जाइए.",
                 "fracture": "गर्दन या पीठ में चोट हो तो बिल्कुल मत हिलाइए. 108 का इंतज़ार कीजिए.",
                 "light": "चल सकते हैं तो ठीक है, पर तुरंत अस्पताल जाइए."},
        "time": {"default": "देर मत कीजिए. जितनी जल्दी अस्पताल, उतना अच्छा.",
                 "bleeding": "कम से कम दस मिनट बिना छोड़े दबाए रखिए.",
                 "burn": "बीस मिनट ठंडे बहते पानी के नीचे रखिए.",
                 "dog": "पंद्रह मिनट साबुन और पानी से धोइए. टीका आज ही लगवाइए.",
                 "snake": "ज़हर का इंजेक्शन जल्दी लगे तो ज़्यादा असर करता है. अभी निकलिए.",
                 "general": "एक दिन में ठीक न हो या खतरे का लक्षण दिखे तो PHC जाइए."},
        "cost": {"default": "सरकारी अस्पताल में इलाज और 108 एंबुलेंस मुफ़्त हैं."},
        "tablet": {"default": "डॉक्टर के कहे बिना कोई गोली मत दीजिए. सलाह के लिए 104 पर फ़ोन कीजिए."},
        "ice": {"default": "बर्फ़ सीधे मत लगाइए. ठंडा गीला कपड़ा ठीक है.",
                "snake": "सांप के काटे पर बर्फ़ मत लगाइए."},
    },
    "kn": {
        "water": {"default": "ಪೂರ್ಣ ಪ್ರಜ್ಞೆ ಇದ್ದರೆ ಮಾತ್ರ ಸ್ವಲ್ಪ ಸ್ವಲ್ಪ ನೀರು ಕೊಡಿ. ಮಂಪರು ಅಥವಾ ಪ್ರಜ್ಞೆ ಇಲ್ಲದಿದ್ದರೆ ಬಾಯಿಗೆ ಏನೂ ಹಾಕಬೇಡಿ.",
                  "nomouth": "ಇಲ್ಲ. ಈಗ ಬಾಯಿಗೆ ಏನೂ ಕೊಡಬೇಡಿ.",
                  "heat": "ಹೌದು. ಪ್ರಜ್ಞೆ ಇದ್ದರೆ ಸ್ವಲ್ಪ ಸ್ವಲ್ಪ ನೀರು ಅಥವಾ ORS ಕೊಡಿ.",
                  "general": "ಹೌದು. ಸಾಕಷ್ಟು ನೀರು ಅಥವಾ ORS ಕೊಡಿ."},
        "remedy": {"default": "ಇಲ್ಲ. ಅರಿಶಿನ, ಸುಣ್ಣ, ಮಣ್ಣು, ಎಣ್ಣೆ ಅಥವಾ ಯಾವುದೇ ಮನೆಮದ್ದು ಹಚ್ಚಬೇಡಿ. ಶುಭ್ರ ನೀರು ಮತ್ತು ಶುಭ್ರ ಬಟ್ಟೆ ಮಾತ್ರ.",
                   "burn": "ಇಲ್ಲ. ಟೂತ್‌ಪೇಸ್ಟ್, ಎಣ್ಣೆ, ತುಪ್ಪ ಅಥವಾ ಐಸ್ ಬೇಡ. ತಣ್ಣನೆಯ ಹರಿಯುವ ನೀರು ಮಾತ್ರ."},
        "healer": {"default": "ಇಲ್ಲ. ಮಂತ್ರವಾದಿಯ ಬಳಿ ಸಮಯ ಹೋಗುತ್ತದೆ. ಈಗಲೇ ಸರ್ಕಾರಿ ಆಸ್ಪತ್ರೆಗೆ ಕರೆದೊಯ್ಯಿರಿ."},
        "move": {"default": "ರೋಗಿಯನ್ನು ನಡೆಯಲು ಬಿಡಬೇಡಿ. ಎತ್ತಿಕೊಂಡು ಅಥವಾ ವಾಹನದಲ್ಲಿ ಕರೆದೊಯ್ಯಿರಿ.",
                 "fracture": "ಕುತ್ತಿಗೆ ಅಥವಾ ಬೆನ್ನಿಗೆ ಪೆಟ್ಟಾದರೆ ಅಲುಗಾಡಿಸಲೇಬೇಡಿ. 108 ಗೆ ಕಾಯಿರಿ.",
                 "light": "ನಡೆಯಲು ಸಾಧ್ಯವಾದರೆ ಪರವಾಗಿಲ್ಲ, ಆದರೆ ತಕ್ಷಣ ಆಸ್ಪತ್ರೆಗೆ ಹೋಗಿ."},
        "time": {"default": "ತಡ ಮಾಡಬೇಡಿ. ಎಷ್ಟು ಬೇಗ ಆಸ್ಪತ್ರೆ, ಅಷ್ಟು ಒಳ್ಳೆಯದು.",
                 "bleeding": "ಕನಿಷ್ಠ ಹತ್ತು ನಿಮಿಷ ಬಿಡದೆ ಒತ್ತಿ ಹಿಡಿಯಿರಿ.",
                 "burn": "ಇಪ್ಪತ್ತು ನಿಮಿಷ ತಣ್ಣನೆಯ ಹರಿಯುವ ನೀರಿನಡಿ ಹಿಡಿಯಿರಿ.",
                 "dog": "ಹದಿನೈದು ನಿಮಿಷ ಸೋಪು ಮತ್ತು ನೀರಿನಿಂದ ತೊಳೆಯಿರಿ. ಲಸಿಕೆ ಇಂದೇ ಹಾಕಿಸಿ.",
                 "snake": "ವಿಷದ ಚುಚ್ಚುಮದ್ದು ಬೇಗ ಸಿಕ್ಕರೆ ಹೆಚ್ಚು ಪರಿಣಾಮ. ಈಗಲೇ ಹೊರಡಿ.",
                 "general": "ಒಂದು ದಿನದಲ್ಲಿ ಸರಿಯಾಗದಿದ್ದರೆ ಅಥವಾ ಅಪಾಯದ ಲಕ್ಷಣ ಕಂಡರೆ PHC ಗೆ ಹೋಗಿ."},
        "cost": {"default": "ಸರ್ಕಾರಿ ಆಸ್ಪತ್ರೆಯಲ್ಲಿ ಚಿಕಿತ್ಸೆ ಮತ್ತು 108 ಆಂಬ್ಯುಲೆನ್ಸ್ ಉಚಿತ."},
        "tablet": {"default": "ವೈದ್ಯರು ಹೇಳದೆ ಯಾವುದೇ ಮಾತ್ರೆ ಕೊಡಬೇಡಿ. ಸಲಹೆಗೆ 104 ಗೆ ಕರೆ ಮಾಡಿ."},
        "ice": {"default": "ಐಸ್ ನೇರವಾಗಿ ಇಡಬೇಡಿ. ತಣ್ಣನೆಯ ಒದ್ದೆ ಬಟ್ಟೆ ಪರವಾಗಿಲ್ಲ.",
                "snake": "ಹಾವು ಕಚ್ಚಿದ ಕಡೆ ಐಸ್ ಇಡಬೇಡಿ."},
    },
}

SAY = {
    "mr": {"askQuestion": "काही प्रश्न असेल तर विचारा, जसं 'पाणी देऊ का?'. पुन्हा ऐकायचं असेल तर 'परत' म्हणा.",
           "faqUnknown": "याचं उत्तर माझ्याकडे नाही. डॉक्टरांच्या सल्ल्यासाठी 104 ला फोन करा.",
           "anotherQuestion": "आणखी काही?"},
    "hi": {"askQuestion": "कोई सवाल हो तो पूछिए, जैसे 'पानी दे सकते हैं?'. दोबारा सुनना हो तो 'फिर से' कहिए.",
           "faqUnknown": "इसका जवाब मेरे पास नहीं है. डॉक्टर की सलाह के लिए 104 पर फ़ोन कीजिए.",
           "anotherQuestion": "और कुछ?"},
    "kn": {"askQuestion": "ಏನಾದರೂ ಪ್ರಶ್ನೆ ಇದ್ದರೆ ಕೇಳಿ, ಉದಾಹರಣೆಗೆ 'ನೀರು ಕೊಡಬಹುದಾ?'. ಮತ್ತೆ ಕೇಳಲು 'ಮತ್ತೆ' ಎನ್ನಿ.",
           "faqUnknown": "ಇದಕ್ಕೆ ನನ್ನ ಬಳಿ ಉತ್ತರ ಇಲ್ಲ. ವೈದ್ಯರ ಸಲಹೆಗೆ 104 ಗೆ ಕರೆ ಮಾಡಿ.",
           "anotherQuestion": "ಇನ್ನೇನಾದರೂ?"},
}

UI = {
    "mr": {"shareFamily": "कुटुंबाला WhatsApp वर पाठवा", "askTitle": "प्रश्न विचारा",
           "sampleQs": ["पाणी देऊ का?", "हळद लावू का?", "किती वेळ?", "पैसे लागतील का?"], "callHospital": "दवाखान्याला फोन"},
    "hi": {"shareFamily": "परिवार को WhatsApp पर भेजें", "askTitle": "सवाल पूछिए",
           "sampleQs": ["पानी दे सकते हैं?", "हल्दी लगाएं?", "कितनी देर?", "पैसे लगेंगे?"], "callHospital": "अस्पताल को फ़ोन"},
    "kn": {"shareFamily": "ಕುಟುಂಬಕ್ಕೆ WhatsApp ನಲ್ಲಿ ಕಳುಹಿಸಿ", "askTitle": "ಪ್ರಶ್ನೆ ಕೇಳಿ",
           "sampleQs": ["ನೀರು ಕೊಡಬಹುದಾ?", "ಅರಿಶಿನ ಹಚ್ಚಬಹುದಾ?", "ಎಷ್ಟು ಹೊತ್ತು?", "ಹಣ ಬೇಕಾ?"], "callHospital": "ಆಸ್ಪತ್ರೆಗೆ ಕರೆ"},
}

KIND = {  # facility type -> (mr, hi, kn)
    "Government Medical College Hospital": ("शासकीय वैद्यकीय महाविद्यालय रुग्णालय", "सरकारी मेडिकल कॉलेज अस्पताल", "ಸರ್ಕಾರಿ ವೈದ್ಯಕೀಯ ಕಾಲೇಜು ಆಸ್ಪತ್ರೆ"),
    "District Civil Hospital": ("जिल्हा सामान्य रुग्णालय", "जिला सिविल अस्पताल", "ಜಿಲ್ಲಾ ಸಿವಿಲ್ ಆಸ್ಪತ್ರೆ"),
    "Sub-District Hospital": ("उपजिल्हा रुग्णालय", "उप-जिला अस्पताल", "ಉಪ ಜಿಲ್ಲಾ ಆಸ್ಪತ್ರೆ"),
    "District Hospital": ("जिल्हा रुग्णालय", "जिला अस्पताल", "ಜಿಲ್ಲಾ ಆಸ್ಪತ್ರೆ"),
    "General Hospital": ("सामान्य रुग्णालय", "सामान्य अस्पताल", "ಸಾಮಾನ್ಯ ಆಸ್ಪತ್ರೆ"),
    "Rural Hospital": ("ग्रामीण रुग्णालय", "ग्रामीण अस्पताल", "ಗ್ರಾಮೀಣ ಆಸ್ಪತ್ರೆ"),
    "Government Hospital": ("शासकीय रुग्णालय", "सरकारी अस्पताल", "ಸರ್ಕಾರಿ ಆಸ್ಪತ್ರೆ"),
    "CPR Hospital": ("सीपीआर रुग्णालय", "सीपीआर अस्पताल", "ಸಿಪಿಆರ್ ಆಸ್ಪತ್ರೆ"),
}
TOWN_KN = {"Ratnagiri": "ರತ್ನಾಗಿರಿ", "Chiplun": "ಚಿಪ್ಳೂಣ್", "Dapoli": "ದಾಪೋಲಿ", "Rajapur": "ರಾಜಾಪುರ", "Sangameshwar": "ಸಂಗಮೇಶ್ವರ",
           "Nashik": "ನಾಸಿಕ್", "Malegaon": "ಮಾಲೆಗಾಂವ್", "Igatpuri": "ಇಗತ್‌ಪುರಿ", "Kalwan": "ಕಳವಣ", "Peth": "ಪೇಠ್",
           "Baramati": "ಬಾರಾಮತಿ", "Junnar": "ಜುನ್ನರ್", "Indapur": "ಇಂದಾಪುರ", "Manchar": "ಮಂಚರ್", "Bhor": "ಭೋರ್",
           "Kolhapur": "ಕೊಲ್ಹಾಪುರ", "Gadhinglaj": "ಗಡಹಿಂಗ್ಲಜ್", "Miraj": "ಮಿರಜ್", "Solapur": "ಸೊಲ್ಲಾಪುರ"}


def answers_for(lang: str, emergencies: list[str]) -> dict:
    """faq[topic][emergency] = answer, plus faq[topic]['default']."""
    out = {}
    for topic, table in A[lang].items():
        entry = {"default": table["default"]}
        for eid in emergencies:
            if topic == "water" and eid in NO_MOUTH:
                entry[eid] = table["nomouth"]
            elif topic == "move" and eid in LIGHT_MOVE:
                entry[eid] = table["light"]
            elif eid in table:
                entry[eid] = table[eid]
        out[topic] = entry
    return out


def hospitals() -> None:
    path = DATA / "hospitals.csv"
    rows = list(csv.DictReader(io.StringIO(path.read_text(encoding="utf-8"))))
    for r in rows:
        kind = next(k for k in KIND if r["name"].startswith(k))
        mr, hi, kn = KIND[kind]
        town_hi = r["town_local"].replace("ळ", "ल").replace("पूर", "पुर")
        r["name_mr"] = f"{mr} {r['town_local']}"
        r["name_hi"] = f"{hi} {town_hi}"
        r["name_kn"] = f"{kn} {TOWN_KN[r['town']]}"
    fields = list(rows[0].keys())
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=fields, lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    path.write_text(buf.getvalue(), encoding="utf-8")


def main() -> None:
    kw = json.loads((DATA / "keywords.json").read_text(encoding="utf-8"))
    kw["faq"] = TOPICS
    (DATA / "keywords.json").write_text(json.dumps(kw, ensure_ascii=False, indent=2), encoding="utf-8")
    for lang in ("mr", "hi", "kn"):
        path = DATA / "packs" / f"{lang}.json"
        pack = json.loads(path.read_text(encoding="utf-8"))
        pack["faq"] = answers_for(lang, list(pack["emergencies"]))
        pack["say"].update(SAY[lang])
        pack["ui"].update(UI[lang])
        path.write_text(json.dumps(pack, ensure_ascii=False, indent=2), encoding="utf-8")
    hospitals()
    print("faq, strings and hospital names added")


if __name__ == "__main__":
    main()
