#!/usr/bin/env python3
"""Candidate-only import of OpenTriviaQA, translated in bounded batches.
No application or production writes. Original data and translations CC BY-SA 4.0.
"""
import argparse, hashlib, json, re, time, unicodedata, zipfile
from pathlib import Path
from collections import Counter
ROOT = Path(__file__).resolve().parent
CATS = 'azerbaijan cinema culture geography history literature math music nature science sports turkey'.split()
TARGET = 10000
MAP = {'animals':'nature','general':'culture','geography':'geography','history':'history','humanities':'culture','literature':'literature','movies':'cinema','music':'music','science-technology':'science','sports':'sports','television':'cinema','world':'geography'}
LICENSE = 'CC-BY-SA-4.0'
SOURCE = 'https://github.com/uberspot/OpenTriviaQA'

def norm(s): return ' '.join(unicodedata.normalize('NFKC', s).casefold().split())
def clean(s): return ' '.join(s.split())
def valid(s): return bool(s) and len(s)<=240 and '|' not in s and s.isprintable()
def qid(c,t,a): return 'bulk_'+c+'_'+hashlib.sha256((norm(t)+'\0'+norm(a)).encode()).hexdigest()[:24]
def read_seed():
    with zipfile.ZipFile(ROOT/'seed.zip') as z:
        return {c:z.read('packs/bulk_'+c+'.txt').decode().splitlines() for c in CATS}

def parse_file(path):
    # Source uses single-byte encoding; accept UTF-8 where available.
    raw=path.read_bytes()
    try: data=raw.decode('utf-8-sig')
    except UnicodeDecodeError: data=raw.decode('iso-8859-1')
    for block in re.split(r'(?m)(?=^#Q )',data):
        lines=[clean(x) for x in block.splitlines() if x.strip()]
        if len(lines)!=6 or not lines[0].startswith('#Q ') or not lines[1].startswith('^ '): continue
        q=lines[0][3:]; ans=lines[1][2:]
        if not all(re.match(r'^[A-D][ .):]+',x) for x in lines[2:]): continue
        opts=[re.sub(r'^[A-D][ .):]+','',x,count=1) for x in lines[2:]]
        if len(set(map(norm,opts)))!=4 or sum(norm(x)==norm(ans) for x in opts)!=1: continue
        opts=[next(x for x in opts if norm(x)==norm(ans))]+[x for x in opts if norm(x)!=norm(ans)]
        if not all(valid(x) for x in [q,*opts]): continue
        # Exclude positional answers that would break when shuffled and obvious time-dependent questions.
        if re.search(r'\b(all of the above|none of the above|both [abc] and [abc]|as of today|currently|this year|last year|this week)\b',' '.join([q,*opts]),re.I): continue
        yield q,opts

def category(topic,q):
    if re.search(r'\b(Azerbaijan|Azerbaijani|Baku|Nakhchivan)\b',q,re.I): return 'azerbaijan'
    if re.search(r'\b(Turkey|Turkish|Türkiye|Ankara|Istanbul)\b',q,re.I): return 'turkey'
    return MAP.get(topic)

def collect(source,c):
    seen=set()
    for f in sorted((source/'categories').iterdir()):
        if not f.is_file(): continue
        topic=f.stem
        for q,opts in parse_file(f):
            if category(topic,q)!=c or norm(q) in seen: continue
            seen.add(norm(q)); yield f.name,q,opts

def make_row(c,tr,az):
    tr=list(map(clean,tr)); az=list(map(clean,az))
    if len(tr)!=5 or len(az)!=5 or not all(map(valid,tr+az)): return None
    if len(set(map(norm,tr[1:])))!=4 or len(set(map(norm,az[1:])))!=4: return None
    return '|'.join([qid(c,tr[0],az[0]),c,*tr,*az])

class Translator:
    def __init__(self):
        import torch
        from transformers import M2M100Tokenizer, M2M100ForConditionalGeneration
        self.torch=torch
        torch.set_num_threads(min(4,torch.get_num_threads()))
        self.tok=M2M100Tokenizer.from_pretrained('facebook/m2m100_418M',src_lang='en')
        self.model=M2M100ForConditionalGeneration.from_pretrained('facebook/m2m100_418M').eval()
        self.cache={}
    def translate(self, texts, lang):
        missing=list(dict.fromkeys(s for s in texts if (lang,s) not in self.cache))
        for i in range(0,len(missing),16):
            chunk=missing[i:i+16]
            inputs=self.tok(chunk,return_tensors='pt',padding=True,truncation=False)
            with self.torch.inference_mode():
                out=self.model.generate(**inputs,forced_bos_token_id=self.tok.get_lang_id(lang),max_new_tokens=128,num_beams=1)
            result=self.tok.batch_decode(out,skip_special_tokens=True)
            for s,t in zip(chunk,result,strict=True): self.cache[lang,s]=t
        return [self.cache[lang,s] for s in texts]

def build(args):
    seed=read_seed(); c=args.category; out=args.out; out.mkdir(parents=True,exist_ok=True)
    used_tr={norm(r.split('|')[2]) for rs in seed.values() for r in rs}; used_az={norm(r.split('|')[7]) for rs in seed.values() for r in rs}
    dest=out/'candidates.jsonl'; stat=out/'status.json'; rows=[]; attempted=set()
    if dest.exists():
        for line in dest.read_text().splitlines():
            record=json.loads(line); r=record['row'].split('|'); rows.append(record); attempted.add(norm(record['original_question'])); used_tr.add(norm(r[2])); used_az.add(norm(r[7]))
    available=list(collect(args.source,c))
    start=time.monotonic(); translator=None; rejected=0; status='source_exhausted'
    def report(status):
        stat.write_text(json.dumps({'category':c,'source_candidates':len(available),'seed_pairs':len(seed[c]),'new_candidates':len(rows),'rejected_this_run':rejected,'status':status,'editorial_review_required':True},indent=2))
    report('started')
    if len(seed[c])+len(rows)>=TARGET: report('target_reached'); return
    try:
        candidates=[x for x in available if norm(x[1]) not in attempted]
        for offset in range(0,len(candidates),8):
            if time.monotonic()-start>=args.minutes*60: status='time_budget'; break
            if len(seed[c])+len(rows)>=TARGET: status='target_reached'; break
            if translator is None: translator=Translator()
            batch=candidates[offset:offset+8]; texts=[s for _,q,opts in batch for s in [q,*opts]]
            tr=translator.translate(texts,'tr'); az=translator.translate(texts,'az')
            for i,(topic,q,opts) in enumerate(batch):
                if len(seed[c])+len(rows)>=TARGET: break
                row=make_row(c,tr[i*5:i*5+5],az[i*5:i*5+5])
                if row is None: rejected+=1; continue
                parts=row.split('|'); t,a=norm(parts[2]),norm(parts[7])
                if t in used_tr or a in used_az: rejected+=1; continue
                used_tr.add(t); used_az.add(a)
                rec={'row':row,'source':SOURCE,'source_revision':args.revision,'topic':topic,'original_question':q,'original_options_correct_first':opts,'license':LICENSE,'translation_model':'facebook/m2m100_418M','review':'unreviewed_machine_translation'}
                with dest.open('a',encoding='utf-8') as f: f.write(json.dumps(rec,ensure_ascii=False)+'\n')
                rows.append(rec)
            report('running')
        if len(seed[c])+len(rows)>=TARGET: status='target_reached'
        report(status)
    except BaseException:
        report('error_partial_saved'); raise
    print(c,'new candidates',len(rows),'status',status,flush=True)

def merge(args):
    seed=read_seed(); seen_tr=set();seen_az=set();ids=set(); out={c:[] for c in CATS}; new=[]; stats={}
    for c in CATS:
        for row in seed[c]:
            p=row.split('|'); assert len(p)==12 and p[1]==c and p[0] not in ids
            ids.add(p[0]);seen_tr.add(norm(p[2]));seen_az.add(norm(p[7]));out[c].append(row)
    for file in sorted(args.input.rglob('status.json')):
        s=json.loads(file.read_text());stats[s['category']]=s
    for file in sorted(args.input.rglob('candidates.jsonl')):
        for line in file.read_text().splitlines():
            r=json.loads(line);p=r['row'].split('|');c=p[1]
            if c not in CATS or make_row(c,p[2:7],p[7:12])!=r['row']: raise ValueError('invalid candidate')
            if p[0] in ids or norm(p[2]) in seen_tr or norm(p[7]) in seen_az or len(out[c])>=TARGET: continue
            ids.add(p[0]);seen_tr.add(norm(p[2]));seen_az.add(norm(p[7]));out[c].append(r['row']);new.append(r)
    report={'pairs':len(ids),'localized_texts':2*len(ids),'new_candidate_pairs':len(new),'missing_pairs':120000-len(ids),'complete':all(len(out[c])==TARGET for c in CATS),'editorial_review_required':True,'categories':{c:{'pairs':len(out[c]),'missing':TARGET-len(out[c])} for c in CATS},'job_status':stats,'unreported_categories':[c for c in CATS if c!='math' and c not in stats]}
    args.output.parent.mkdir(parents=True,exist_ok=True)
    with zipfile.ZipFile(args.output,'w',zipfile.ZIP_DEFLATED) as z:
        for c in CATS: z.writestr('packs/bulk_'+c+'.txt','\n'.join(out[c])+'\n')
        z.writestr('report.json',json.dumps(report,ensure_ascii=False,indent=2))
        z.writestr('open_trivia_candidates.jsonl',''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in new))
        z.writestr('ATTRIBUTION.txt','OpenTriviaQA contributors: '+SOURCE+'\nOriginal questions and adapted machine translations: CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/\nChanges: translation, category mapping, filtering and answer reordering. New records and provenance in open_trivia_candidates.jsonl. Existing seed metadata retained in seed.zip. Review required; do not import automatically.\n')
        z.write(ROOT/'seed.zip','seed.zip')
    print(json.dumps(report,ensure_ascii=False,indent=2))

def main():
    p=argparse.ArgumentParser(); sub=p.add_subparsers(dest='cmd',required=True)
    b=sub.add_parser('build'); b.add_argument('--category',choices=CATS,required=True);b.add_argument('--source',type=Path,required=True);b.add_argument('--revision',required=True);b.add_argument('--out',type=Path,required=True);b.add_argument('--minutes',type=int,choices=range(1,121),default=30)
    m=sub.add_parser('merge');m.add_argument('--input',type=Path,required=True);m.add_argument('--output',type=Path,required=True)
    a=p.parse_args(); (build if a.cmd=='build' else merge)(a)
if __name__=='__main__': main()
