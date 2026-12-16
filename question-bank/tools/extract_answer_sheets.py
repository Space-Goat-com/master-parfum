"""Read the quiz answer sheets (BACK PDFs): one box per level, bold answer + light-font fun fact.

    python3 extract_answer_sheets.py <out.json> [BACK folder]
"""
import pdfplumber, json, re, sys
BASE="/mnt/project-files/AA_MASTER PARFUM_CARDS_BACK_FACE 31_7_2019_FRENCH/BACK/"
SHEETS=[('history','JO_FRA_CARTES_ROSE_BACK.pdf'),('palette','JO_FRA_CARTES_BLEU_BACK.pdf'),
        ('backstage','8REPONSES QUIZ COULISSES DU PARFUM.pdf'),('brands','JO_FRA_CARTES_VERT_BACK.pdf')]
def join(lines):
    out=""
    for l in lines:
        l=l.strip()
        if not l: continue
        if out.endswith("-") and l[:1].islower():
            out=out[:-1]+l
        elif out:
            out+=" "+l
        else: out=l
    return re.sub(r"\s+"," ",out).strip()
def box_text(p,r):
    c=p.crop((r['x0'],r['top'],r['x1'],r['bottom']))
    bold=[];reg=[];
    for ln in c.extract_text_lines(return_chars=True):
        b="";g=""
        for ch in ln['chars']:
            # treat subscript '2' (CO2) specially
            if 'Bold' in ch['fontname']: b+=ch['text']
            else: g+=ch['text']
        # rebuild with spaces: use words instead
        bw=[];gw=[]
    words=c.extract_words(extra_attrs=['fontname','size'],keep_blank_chars=False)
    # group words by line (top)
    lines={}
    for w in words:
        key=round(w['top'])
        k=next((x for x in lines if abs(x-key)<=2),key)
        lines.setdefault(k,[]).append(w)
    bl=[];rl=[]
    for k in sorted(lines):
        ws=sorted(lines[k],key=lambda w:w['x0'])
        b=" ".join(w['text'] for w in ws if 'Bold' in w['fontname'])
        g=" ".join(w['text'] for w in ws if 'Bold' not in w['fontname'])
        if b: bl.append(b)
        if g: rl.append(g)
    return join(bl),join(rl)
def read_sheet(path, key, rel):
    """{ "<category>|<page>|<level>": {file, page, bold, regular} } for one answer PDF."""
    res={}
    pdf=pdfplumber.open(path)
    for i,p in enumerate(pdf.pages):
        boxes=sorted([r for r in p.rects if r['x0']>40 and r['width']>100],key=lambda r:r['top'])
        assert len(boxes)==3, (path, i+1, len(boxes))
        for lvl,r in enumerate(boxes,1):
            a,e=box_text(p,r)
            res[f"{key}|{i+1}|{lvl}"]={"file":rel,"page":i+1,"bold":a,"regular":e}
    return res

if __name__ == "__main__":
    base=(sys.argv[2].rstrip('/')+'/') if len(sys.argv)>2 else BASE
    res={}
    for key,f in SHEETS:
        res.update(read_sheet(base+f, key, "BACK/"+f))
    json.dump(res,open(sys.argv[1],'w'),ensure_ascii=False,indent=1)
    for k,v in res.items(): print(k,'|B:',v['bold'],'|R:',v['regular'][:150])
