"""Conservative grouping for candidate review, never an editorial duplicate verdict."""
import re
from difflib import SequenceMatcher

def related(a, b):
    if a.get('section') != b.get('section'):
        return False
    def tokens(item):
        return re.findall(r'\w+', item.get('title','').lower())
    left, right = tokens(a), tokens(b)
    if len(left) < 5 or len(right) < 5:
        return False
    # Numbers often distinguish sequels, dates and versions.
    if {w for w in left if any(c.isdigit() for c in w)} != {w for w in right if any(c.isdigit() for c in w)}:
        return False
    return SequenceMatcher(None,left,right,autojunk=False).ratio() >= .85

def group(items, config):
    roles={s['name']: s.get('role') for s in config.get('sources',[])}
    ranked=sorted(items,key=lambda x: (roles.get(x.get('source')) not in ('primary','announcements'),
                                      -config.get('source_quality',{}).get(x.get('source'),0.5),
                                      -__import__('datetime').datetime.fromisoformat(x['published_at']).timestamp()))
    groups=[]
    buckets={}
    for item in ranked:
        bucket=(item.get('section'), tuple(re.findall(r'\w+', item.get('title','').lower())[:2]))
        match=next((g for g in buckets.get(bucket,[]) if related(g,item)),None)
        if match:
            match.setdefault('related_candidates',[]).append(dict(item))
        else:
            groups.append(dict(item))
            buckets.setdefault(bucket,[]).append(groups[-1])
    return groups
