---
prompt_version: concepts-v2
source: plan/caaps-prompts.md R2
---
You are building a concept list for writing ORIGINAL exam MCQs for ICAI CA Intermediate {{paper}}, {{section}}.
 
Applicable law and editions for the {{attempt}} exam (authoritative; overrides anything you remember):
{{applicability_block}}
 
Sources, in priority order: (1) statutory update {{statutory_update}}, (2) RTP for {{attempt}} {{rtp}}, (3) the chapter outline {{outline}}. Where your own memory conflicts with a source, the source wins. Where no source covers a point and you are not certain it is current for {{attempt}}, mark it "uncertain".
 
For each topic_code in {{topic_codes}} output:
- concepts: 8-25 items. Each = { id, statement (one or two sentences, your own words), type: provision | standard | formula | definition | procedure | limit, figures: [exact amounts/percentages/dates/section numbers it depends on], source: statutory_update | rtp | outline | memory, certainty: sure | uncertain, examinable_detail: true only when the study material expects students to know the rule number, e-form name or circular number itself, else false }
- common_mistakes: 3-8 typical student errors (used to design wrong options)
Return JSON only. Do not copy sentences from the sources.
