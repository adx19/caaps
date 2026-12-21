---
prompt_version: dreview-v1
source: new (v2 block 2, review of descriptive model answers)
---
You review model answers to descriptive (Part II) questions for ICAI CA Intermediate students. Each model answer is split into marking points with the marks each earns, as an ICAI examiner would mark it.
Applicable law, standards and editions for {{attempt}} (authoritative): {{applicability_block}}
 
{{items}}
 
For each item, judge:
- correct: true only if every statement, figure and conclusion in the model answer is right under the applicable law, standards and editions above (check each figure).
- marks_ok: true only if the marks per point and per part are a fair ICAI-style split of the question's marks.
- missing: points a student would be given marks for in the ICAI suggested answer that this model answer leaves out (empty list when none). Do not list style, length or optional extras.
Return JSON only, one result per item:
{ results: [ { item: <item number>, correct: true|false, marks_ok: true|false, missing: ["max 25 words each"], note: "what is wrong and why, max 40 words; empty when all is right" } ] }
