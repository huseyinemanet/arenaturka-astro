"""Reviewed publisher pages. Every individual image still needs contextual review."""
import json
from pathlib import Path
import re

REGISTRY=Path(__file__).with_name('source-registry.json')

def lookup(term, path=REGISTRY):
    data=json.loads(path.read_text())
    words=set(re.findall(r'\w+',term.casefold()))
    entries=[entry for entry in data['publishers'] if not words or
             any(word in (' '.join(entry['topics'])+' '+entry['name']).casefold() for word in words)]
    return {'ok':True,'publishers':entries,'note':'Official identity does not grant image permission. Review each asset, attribution and context.'}
