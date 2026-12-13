---
prompt_version: explain-fix-v1
source: new (rewrites an explanation V2 flagged; question, options and key stay as they are)
---
Rewrite the explanation of each practice MCQ below for ICAI CA Intermediate students. Keep the question, options and key exactly as they are. A reviewer found a wrong statement in the current explanation; the reviewer note says which.
Applicable law and editions for {{attempt}} (authoritative): {{applicability_block}}
 
{{items}}
 
Each explanation: 2-6 sentences: why the key is right (cite section/standard), then one short clause per wrong option saying which mistake it reflects. Plain words, no "obviously".
Return JSON only, one result per item:
{ results: [ { item: <item number>, explanation: "..." } ] }
