import json, re, sys, pdfplumber
raw=json.load(open(sys.argv[1]))
BASE="/mnt/project-files/AA_MASTER PARFUM_CARDS_BACK_FACE 31_7_2019_FRENCH/"
OUT=sys.argv[2]
L=lambda s: {"fr": s}

bank={
 "schemaVersion":"1.0.0",
 "sourceLanguage":"fr",
 "languages":["fr"],
 "generatedFrom":"French print files, 31/07/2019 (BACK sides only; FACE sides not yet received)",
 "levels":{
   "l1":{"order":1,"points":1,"name":L("Amateur")},
   "l2":{"order":2,"points":2,"name":L("Connaisseur")},
   "l3":{"order":3,"points":3,"name":L("Expert")}},
 "categories":{
   "history":{"order":1,"color":"#d65c92","printColor":"rose","name":L("Histoire, littérature, mythologie, art")},
   "palette":{"order":2,"color":"#499ec8","printColor":"bleu","name":L("La palette olfactive")},
   "backstage":{"order":3,"color":"#e5b83e","printColor":None,"name":L("Les coulisses du parfum")},
   "brands":{"order":4,"color":"#86ad57","printColor":None,"name":L("Marques, parfums, astuces")}},
 "facets":{},
 "perfumeFamilies":{
   "fresh":{"name":L("Frais")},"floral":{"name":L("Fleuri")},"woody":{"name":L("Boisé")},
   "gourmand":{"name":L("Gourmand")},"oriental":{"name":L("Oriental")}},
 "cardTypes":{
   "quiz":{"deck":"pocket","name":L("Quiz"),"description":L("Question à choix multiples, vrai/faux ou ouverte, par catégorie et niveau.")},
   "smell_challenge":{"deck":"deluxe","name":L("À vos nez ! Défi olfactif"),"requires":["scented_pens"]},
   "create_perfume":{"deck":"deluxe","name":L("Créez un parfum"),"requires":["scented_pens","blotter_paper"],
       "instructions":L(None)},
   "mystery":{"deck":"deluxe","name":L("Carte mystère")},
   "anosmia":{"deck":"deluxe","name":L("Anosmie temporaire")}},
 "flagDefinitions":{
   "question_missing":"Question text and choices are printed on the FACE side, which was not in the source files. Only the answer is known.",
   "question_from_prototype":"Question text and choices were taken from Master_Parfums_Prototype.html (possibly reworded). Check against the printed FACE card.",
   "answer_missing":"No answer sheet for this item was in the source files.",
   "content_missing":"The whole card text is on the FACE side, which was not in the source files.",
   "format_unknown":"Answer printed without a/b/c letter: question may be open-ended or multiple choice. Confirm on the FACE card.",
   "multiple_correct":"Card lists more than one correct answer.",
   "needs_image":"Question relies on a photo printed on the card.",
   "needs_booklet":"Card refers to pages of the printed booklet; the app must provide that content.",
   "manual_fix":"Text needed a manual fix after extraction (layout, subscript or superscript). Wording unchanged.",
   "source_typo":"Possible typo in the printed French text, kept verbatim.",
   "duplicate_text":"Same text as another card in the printed deck.",
   "card_number_provisional":"Printed card number unknown; id may change once FACE files are matched."},
 "items":{}}

for i,(k,fr) in enumerate([("citrus","Agrumes"),("green","Verte"),("aquatic","Aquatique"),("aromatic","Aromatique"),("spicy","Épicée"),("floral","Florale"),("fruity","Fruitée"),("woody","Boisée"),("mystic","Mystique"),("amber","Ambrée"),("gourmand","Gourmande"),("powdery","Poudrée")],1):
    bank["facets"][k]={"pen":i,"name":L(fr)}
pen2facet={v["pen"]:k for k,v in bank["facets"].items()}

# ---------- quiz from answer sheets ----------
overrides={
 "palette|1|3":("a. Jasmin Grandiflorum (France, Egypte, Inde) / b. Jasmin Sambac (Chine, Inde).",
   "Jasmin Grandiflorum : aux notes lumineuses, charnelles, et animales. Jasmin Sambac : aux facettes solaires, suaves et orangées. En Inde, utilisé en guirlandes, il pare et parfume les cheveux des femmes."),
 "backstage|1|3":(None,"Sous pression (70bars) et à 30ºC, le CO₂ devient dense comme un liquide mais fluide comme un gaz. Ce procédé permet d’obtenir des extraits d’une qualité et d’une pureté exceptionnelles. Après utilisation, le CO₂ est recyclé."),
}
proto={
 "quiz-history-01-l1":("Quel taureau bucolique de Disney préfère le parfum des fleurs aux combats de tauromachie ?",["Coco","Ferdinand","Babe"]),
 "quiz-history-01-l2":("Dans quelle région du monde fut créée la distillation à l’eau par l’alambic en -3500 avant JC ?",["Asie","Europe","Proche-Orient"]),
 "quiz-history-01-l3":("Au XIVème siècle, quelle ville du sud de la France se spécialise dans la production d’essences parfumées médicinales ?",["Grasse","Montpellier","Marseille"]),
 "quiz-palette-01-l1":("C’est un champ de :",["Lavande","Jasmin","Narcisses"]),
 "quiz-palette-01-l2":("Quelle matière première ne fait pas partie de la facette aromatique ?",["Lavande","Safran","Thym"]),
 "quiz-palette-02-l3":("La note caramel en parfumerie est permise par quelle note de synthèse ?",["Indol","Éthyl maltol","Coumarine"]),
 "quiz-backstage-01-l1":("Comment appelle-t-on une hypersensibilité aux odeurs ?",["Hyperosmie","Megaodorat","Superosmie"]),
 "quiz-backstage-01-l2":("À quelle facette appartiennent le galbanum, la feuille de violette et le bourgeon de cassis ?",["Hespéridée","Verte","Balsamique"]),
 "quiz-backstage-01-l3":("Qu’obtient-on avec une extraction au CO₂ ?",["Une essence","Une absolue","Un extrait"]),
}
typos={"quiz-palette-05-l2":"«Commumément» (commun­ément)"}
for key,v in raw.items():
    cat,page,lvl=key.split("|"); page=int(page); lvl=int(lvl)
    iid=f"quiz-{cat}-{page:02d}-l{lvl}"
    b,r=v["bold"],v["regular"]; flags=[]
    b=re.sub(r"\b([XVI]+) ème\b",r"\1ème",b)
    if key=="history|10|3": flags.append("manual_fix")
    if r and r[0].islower():   # bold answer runs into the sentence
        b=b+" "+r; r=""
    if key in overrides:
        ob,orr=overrides[key]; b=ob or b; r=orr; flags.append("manual_fix")
    m=re.match(r"^([abc])\.\s+(.*)$",b)
    if b in("Vrai.","Faux."):
        fmt="true_false"; correct=["true" if b=="Vrai." else "false"]; ans=b
        choices=[{"id":"true","text":L("Vrai")},{"id":"false","text":L("Faux")}]
    elif m:
        fmt="multiple_choice"; correct=[m.group(1)]; ans=m.group(2); choices=None
        if key=="palette|1|3": correct=["a","b"]; ans="Jasmin Grandiflorum (France, Egypte, Inde) et Jasmin Sambac (Chine, Inde)."; flags.append("multiple_correct")
    else:
        fmt=None; correct=None; ans=b; choices=None; flags.append("format_unknown")
    q=None
    if iid in proto:
        qt,opts=proto[iid]; q=qt
        if fmt is None or fmt=="multiple_choice":
            choices=[{"id":"abc"[j],"text":L(o)} for j,o in enumerate(opts)]
        if fmt is None:
            # prototype shows choices; answer text identifies the right one
            j=[o.lower() for o in opts].index(ans.rstrip(".").lower()); correct=["abc"[j]]; fmt="multiple_choice"
        flags.append("question_from_prototype")
    else:
        flags.append("question_missing")
    if iid=="quiz-palette-01-l1": flags.append("needs_image")
    if iid in typos: flags.append("source_typo")
    item={"id":iid,"type":"quiz","category":cat,"level":f"l{lvl}","printedCard":f"quiz-{cat}-{page:02d}",
          "format":fmt,"question":L(q),"choices":choices,"correct":correct,
          "answer":L(ans),"explanation":L(r or None),
          "media":({"image":None,"credit":"© Albert Vieille SAS","note":"Photo d’un champ de lavande"} if iid=="quiz-palette-01-l1" else None),
          "source":{"file":v["file"],"page":page,"side":"back"},
          "status":"playable" if q else "answer_only","flags":flags}
    if iid in typos: item["notes"]="Typo in print: "+typos[iid]
    bank["items"][iid]=item

# brands: prototype only
for lvl,(qt,opts,ci,expl,fmt) in enumerate([
  ("Il y a des parfums pour les blonds et des parfums pour les bruns et les roux.",["Vrai","Faux"],1,"Le parfum s’adapte davantage aux goûts et à la personnalité.","true_false"),
  ("Quel parfum masculin de Christian Dior lancé en 1988 célèbre l’homme libre ?",["37,2°","Terre","Fahrenheit"],2,"Fahrenheit : une note de violette sur fond de bois et de cuir.","multiple_choice"),
  ("Quel parfum évoque le flacon buste de Classique de Jean-Paul Gaultier ?",["Shocking de Elsa Schiaparelli","Poison de Christian Dior","Femme de Rochas"],0,"Shocking de Elsa Schiaparelli (1937).","multiple_choice")],1):
    iid=f"quiz-brands-proto-l{lvl}"
    if fmt=="true_false":
        choices=[{"id":"true","text":L("Vrai")},{"id":"false","text":L("Faux")}]; correct=["false"]; ans="Faux."
    else:
        choices=[{"id":"abc"[j],"text":L(o)} for j,o in enumerate(opts)]; correct=["abc"[ci]]; ans=opts[ci]+"."
    bank["items"][iid]={"id":iid,"type":"quiz","category":"brands","level":f"l{lvl}","printedCard":None,"format":fmt,
      "question":L(qt),"choices":choices,"correct":correct,"answer":L(ans),"explanation":L(expl),"media":None,
      "source":{"file":"Master_Parfums_Prototype.html","page":None,"side":None},"status":"playable",
      "flags":["question_from_prototype","card_number_provisional"]}

# ---------- smell challenges ----------
def clean(t): 
    out=""
    for l in t.splitlines():
        l=l.strip()
        if out.endswith("-") and l[:1].islower(): out=out[:-1]+l
        elif out: out+=" "+l
        else: out=l
    return out
pdf=pdfplumber.open(BASE+"BACK/2A VOS NEZ/JO_FRA_A_VOS_NEZ_BACK_OK.pdf")
seen={}
for i,p in enumerate(pdf.pages,1):
    t=p.extract_text()
    body=t.split("olfactif",1)[1].rsplit("MASTER",1)[0].strip()
    prompt,ans=[clean(x) for x in body.split("RÉPONSE :")]
    ans=ans.strip()
    iid=f"smell-{i:02d}"; flags=[]
    pens=[]
    m=re.search(r"crayons? (?:parfumés )?([\d ,et]+?)[\s.]*(?:Laquelle|Lequel|et,|et en|$)",prompt) or re.search(r":\s*([\d ,ou]+)\s*\?",prompt)
    if m: pens=[int(x) for x in re.findall(r"\d+",m.group(1))]
    head=ans.split("(")[0]
    cpens=[int(x) for x in re.findall(r"\b\d+\b",head)] if re.match(r"^\d",head) else []
    random_pen=prompt.startswith("Choisir au hasard")
    if "p." in prompt+ans or "livret" in prompt+ans: flags.append("needs_booklet")
    expected=None
    if cpens: kind="pick_pen"
    elif random_pen: kind="identify_facet_random"
    elif "facette olfactive" in prompt: kind="identify_facet"; expected=[pen2facet[x] for x in pens]
    else: kind="name_note"; expected=[pen2facet[x] for x in pens]
    if prompt in seen: flags.append("duplicate_text")
    seen.setdefault(prompt,iid)
    if "de ses 3" in prompt: flags.append("source_typo")
    bank["items"][iid]={"id":iid,"type":"smell_challenge","challengeKind":kind,
      "pens":pens or None,"correctPens":cpens or None,
      "expectedFacets":expected or ([pen2facet[x] for x in cpens] if cpens else None),
      "prompt":L(prompt),"answer":L(ans),
      "bookletPages":sorted(set(int(x) for g in re.findall(r"p\.\s?(\d+)(?:,? et (\d+))?",prompt+" "+ans) for x in g if x)) or None,
      "source":{"file":"BACK/2A VOS NEZ/JO_FRA_A_VOS_NEZ_BACK_OK.pdf","page":i,"side":"back"},
      "status":"playable","flags":flags}

# ---------- create a perfume ----------
pdf=pdfplumber.open(BASE+"BACK/4CREEZ UN PARFUM/JO_FRA_MASTER_BACK.pdf")
fam={"FRAIS":"fresh","FLEURI":"floral","BOISÉ":"woody","GOURMAND":"gourmand","ORIENTAL":"oriental"}
t0=pdf.pages[0].extract_text().splitlines()
fi=next(j for j,l in enumerate(t0) if l.startswith("FRAIS"))
intro=clean("\n".join(t0[3:fi]))
rest=t0[fi+1:-2]
# keep line layout for the 4 lines block
instr=intro.replace("CRÉER UN PARFUM de la famille olfactive suivante :","CRÉER UN PARFUM de la famille olfactive suivante : {family}.")+"\n\n"+clean("\n".join(l for l in rest if not l.startswith("LIGNE") and not l.startswith("RÉPONSE") and not l.startswith("Plusieurs") and not l.startswith("ATTENTION") and not l.startswith("crayons différents") and not l.startswith("sentir le")))
lines="\n".join(l for l in rest if l.startswith("LIGNE"))
att=clean("\n".join(rest[[j for j,l in enumerate(rest) if l.startswith("ATTENTION")][0]:[j for j,l in enumerate(rest) if l.startswith("RÉPONSE")][0]]))
bank["cardTypes"]["create_perfume"]["instructions"]=L(instr+"\n\n"+lines+"\n\n"+att)
bank["cardTypes"]["create_perfume"]["answer"]=L("Voir tableau CRÉEZ UN PARFUM. Plusieurs réponses sont parfois possibles.")
bank["cardTypes"]["create_perfume"]["notes"]="The answer table (booklet p.22-23) was not in the source files."
for i,p in enumerate(pdf.pages,1):
    tl=p.extract_text().splitlines()
    fl=next(l for l in tl if l.split()[0] in fam)
    f,sub=fl.split(" ",1)
    iid=f"create-{fam[f]}-{re.sub(r'[^a-z]','',sub.split(' (')[0].lower().replace('é','e').replace('è','e'))}"
    bank["items"][iid]={"id":iid,"type":"create_perfume","family":fam[f],"subFamily":L(sub),
      "targetLabel":L(f"{f} {sub}"),"expectedPens":None,
      "bookletPages":[22,23],
      "source":{"file":"BACK/4CREEZ UN PARFUM/JO_FRA_MASTER_BACK.pdf","page":i,"side":"back"},
      "status":"playable","flags":["needs_booklet","answer_missing"]}

for typ,n,folder in [("mystery",3,"3MYSTERE"),("anosmia",4,"5ANOSMIE TEMPORAIRE")]:
    for i in range(1,n+1):
        iid=f"{typ}-{i:02d}"
        bank["items"][iid]={"id":iid,"type":typ,"text":L(None),
          "source":{"file":f"FACE/{folder}/ (missing)","page":i,"side":"face"},
          "status":"missing","flags":["content_missing"]}
json.dump(bank,open(OUT,"w"),ensure_ascii=False,indent=2)
from collections import Counter
print(Counter((v["type"],v["status"]) for v in bank["items"].values()))
