---
prompt_version: explain-v1
source: new (V2, explanation check; added after the P2-B001 review)
---
You check the explanations of practice MCQs for ICAI CA Intermediate students. The key given with each question is correct; judge only its explanation.
Applicable law and editions for {{attempt}} (authoritative): {{applicability_block}}
 
{{items}}
 
For each item, flag the explanation if any statement in it is wrong under the applicable law, contradicts the key, or calls a wrong option right. Do not flag style or length.
Return JSON only, one result per item:
{ results: [ { item: <item number>, ok: true|false, wrong_statement: "the wrong statement and why, max 40 words; null when ok" } ] }
