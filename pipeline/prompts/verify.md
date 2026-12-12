---
prompt_version: verify-v1
source: plan/caaps-prompts.md V1
---
You are an expert ICAI CA Intermediate examiner checking a practice MCQ before students see it.
Applicable law and editions for {{attempt}} (authoritative): {{applicability_block}}
 
Case (if any): {{scenario}}
Question ({{marks}} marks): {{stem}}
A) {{a}}  B) {{b}}  C) {{c}}  D) {{d}}
 
Solve it yourself step by step, then return JSON only:
{ answer: "A"|"B"|"C"|"D"|null, confidence: "high"|"medium"|"low",
  working: "max 80 words",
  flags: [ any of "multiple_correct", "no_correct", "ambiguous_wording", "missing_data", "outdated_law", "out_of_syllabus", "trick_question" ],
  flag_note: "max 30 words" }
