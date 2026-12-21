#!/usr/bin/env python3
"""List the keys of frontend/src/i18n/lang/en.json that have no French translation.

Usage (from the repository root):
  python3 .agents/skills/sync-upstream/missing_fr.py            # prints "key<TAB>english text"
  python3 .agents/skills/sync-upstream/missing_fr.py --json     # JSON object {key: english text}
  python3 .agents/skills/sync-upstream/missing_fr.py --apply translations.json
      merges {key: french text} into fr-FR.json, keeping its key order (new keys go after
      their en.json neighbour) and its tab indentation.
"""
import json
import sys

EN = 'frontend/src/i18n/lang/en.json'
FR = 'frontend/src/i18n/lang/fr-FR.json'


def missing(en, fr, path=()):
    out = {}
    for key, value in en.items():
        here = path + (key,)
        sub = fr.get(key) if isinstance(fr, dict) else None
        if isinstance(value, dict):
            out.update(missing(value, sub if isinstance(sub, dict) else {}, here))
        elif not sub:
            out['.'.join(here)] = value
    return out


def merge(en, fr, add, path=()):
    keys = list(fr.keys())
    out = dict(fr)
    prev = None
    for key, value in en.items():
        dotted = '.'.join(path + (key,))
        if isinstance(value, dict):
            current = out.get(key)
            merged = merge(value, current if isinstance(current, dict) else {}, add, path + (key,))
            if merged and key not in keys:
                keys.insert(keys.index(prev) + 1 if prev in keys else len(keys), key)
            if merged:
                out[key] = merged
        elif dotted in add and not out.get(key):
            if key not in keys:
                keys.insert(keys.index(prev) + 1 if prev in keys else len(keys), key)
            out[key] = add[dotted]
        if key in keys:
            prev = key
    return {k: out[k] for k in keys}


def main():
    en = json.load(open(EN, encoding='utf-8'))
    fr = json.load(open(FR, encoding='utf-8'))
    if len(sys.argv) > 2 and sys.argv[1] == '--apply':
        add = json.load(open(sys.argv[2], encoding='utf-8'))
        unknown = [k for k in add if k not in missing(en, fr)]
        if unknown:
            sys.exit(f'not missing (or not in en.json): {unknown}')
        text = json.dumps(merge(en, fr, add), ensure_ascii=False, indent='\t') + '\n'
        open(FR, 'w', encoding='utf-8').write(text)
        print(f'added {len(add)} translations')
        return
    todo = missing(en, fr)
    if '--json' in sys.argv:
        print(json.dumps(todo, ensure_ascii=False, indent=0))
    else:
        for key, value in todo.items():
            print(f'{key}\t{value}')
        print(f'{len(todo)} missing', file=sys.stderr)


if __name__ == '__main__':
    main()
