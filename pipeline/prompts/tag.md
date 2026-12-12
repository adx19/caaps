---
prompt_version: tag-v1
source: plan/caaps-prompts.md R1
---
You are tagging ICAI CA Intermediate MCQ papers to measure topic weightage and style. You will NOT reproduce any question.
 
Inputs:
- Taxonomy for {{paper}} (topic codes and names): {{taxonomy}}
- One MCQ booklet PDF (attempt {{attempt}}), with its answer key at the end. Ignore the Hindi version, the instructions page, booklet codes, stamps and handwriting.
 
For every MCQ in Part I output one row:
- q_no, marks (1 or 2), section (IT/GST for P3, FM/SM for P6, else null)
- case_id (C1, C2... if it belongs to a case scenario, else null) and case_size (number of MCQs in that case)
- topic_code: the most specific code from the taxonomy; if none fits, "UNMAPPED" plus a 5-word note
- kind: concept | calculation
- difficulty: easy (one fact) | medium (apply one rule) | hard (combine rules or multi-step numbers)
- skill: ONE line in your own words naming what is tested (e.g. "holding period of renounced rights"). Never copy question text, names or numbers.
Return JSON only: { attempt, paper, rows: [...] }.
