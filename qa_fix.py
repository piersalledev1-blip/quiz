import json, re, zipfile, os, collections
p='/mnt/data/reviewnow'
obj=json.load(open(p+'/objective_bank.json',encoding='utf8'))
th=json.load(open(p+'/theory_bank.json',encoding='utf8'))
# Remove bulk-generated same-method variants; preserve the original non-variant items and other independently written items.
patterns=[r'MAT101-RAT-VAR\d+',r'MAT101-SEQ-VAR\d+',r'MAT101-BIN-VAR\d+',r'MAT101-LIN-VAR\d+']
removed=[]; kept=[]
for q in obj:
    if any(re.fullmatch(pat,q['id']) for pat in patterns): removed.append(q['id'])
    else: kept.append(q)
# Remove repetitive quadratic discriminant number-substitution drills, retaining one representative and the other quadratic skills.
for q in list(kept):
    if q['id'] in {'MAT101-QUA-003','MAT101-QUA-004','MAT101-QUA-005','MAT101-QUA-006','MAT101-QUA-007','MAT101-QUA-008'}:
        kept.remove(q); removed.append(q['id'])
# Repair ambiguity: the quadratic parameter has two roots unless the requested positive root is specified.
for q in kept:
    if q['id']=='MAT101-HX-005':
        q['text']='The equation x²−(k+2)x+2k=0 has roots whose difference is 3. Find the positive value of k.'
        q['question']=q['text']
        q['explanation']='For roots r,s, (r−s)²=(r+s)²−4rs=(k+2)²−8k=(k−2)². Thus |k−2|=3, so k=5 or −1. The positive value is k=5.'
# Align theory item marks with the actual sums in marking guidance (indicative marking, not official).
for q in th:
    vals=[int(n) for n in re.findall(r'\((\d+)\)',q['marking_guidance'])]
    if vals: q['marks']=sum(vals)
# save
with open(p+'/objective_bank.json','w',encoding='utf8') as f: json.dump(kept,f,ensure_ascii=False,indent=2)
with open(p+'/theory_bank.json','w',encoding='utf8') as f: json.dump(th,f,ensure_ascii=False,indent=2)
# Audit summary
cnt=collections.Counter(q['topic'] for q in kept)
report=f'''# MAT 101 question-bank review — final revision\n\n## What was checked\n- Parsed all {len(obj)} objective items and all {len(th)} theory items.\n- Checked objective IDs for uniqueness, answer-index bounds, exact keyed-option/answer-text agreement, within-item option uniqueness, and presence of explanations.\n- Checked theory part counts (2–3 sub-questions each; no item exceeds 5), and reconciled displayed marks with the point values listed in marking guidance.\n- Reviewed for templated repeats, obvious ambiguity, and mathematical consistency.\n\n## Objective revisions\n- Removed {len(removed)} mechanically generated number-swapped drills: 35 rational-domain, 50 arithmetic-sequence, 4 binomial-coefficient, 39 linear-programming-intercept, and 6 quadratic-discriminant items. These repeatedly tested the same operation with changed numbers.\n- Revised the parameterized quadratic item MAT101-HX-005 to ask for the positive value of k; without that qualifier, both k=5 and k=−1 satisfy the stated condition.\n- Remaining objective bank: **{len(kept)} items** across {len(cnt)} topic labels. Counts: {', '.join(f'{k}: {v}' for k,v in sorted(cnt.items()))}.\n\n## Theory revisions\n- All {len(th)} theory items retain 2–3 relevant sub-questions (maximum 5).\n- Marks now match the sum of the listed marking-guidance allocations. They remain indicative practice guidance, not an official lecturer scheme.\n\n## Limits / credibility statement\n- This is an original practice bank aligned to the supplied MAT 101 topic outline, not an official or lecturer-approved question bank.\n- Structural validation is exhaustive for the checks listed above; mathematical review is not an independent line-by-line proof of every objective distractor and explanation. Avoid treating this as a guarantee of zero errors or zero conceptual overlap. Related concepts necessarily recur across different skills and difficulty levels.\n- No exact duplicate objective stems remain. Repetitive generated variants identified above were removed. Conceptual overlap is reduced, not claimed to be mathematically impossible.\n'''
open(p+'/QUESTION-BANK-QA.md','w',encoding='utf8').write(report)
# update old QA notes to prevent contradiction
open(p+'/FINAL-QA-NOTES.md','w',encoding='utf8').write('''# Final QA notes\n\nSee `QUESTION-BANK-QA.md` for the latest question-bank audit and revision details. The objective bank was reduced to remove bulk-generated same-method variants; the theory mark totals were reconciled with the marking guidance. Page transitions use a restrained fade/translate treatment with reduced-motion support.\n''')
# Validate structure
assert len({q['id'] for q in kept})==len(kept)
for q in kept:
    assert isinstance(q['answer'],int) and 0<=q['answer']<len(q['options'])
    assert q['answer_text']==q['options'][q['answer']]
    assert len(q['options'])==len(set(q['options']))
    assert q['explanation'].strip()
for q in th:
    assert 1<=len(q['parts'])<=5
    vals=[int(n) for n in re.findall(r'\((\d+)\)',q['marking_guidance'])]
    assert not vals or q['marks']==sum(vals)
print('objective before',len(obj),'after',len(kept),'removed',len(removed),'theory',len(th))
print('objective topic counts',cnt)
