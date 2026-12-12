---
prompt_version: taxonomy-v3
source: new (not in plan/caaps-prompts.md)
---
You are reading the initial pages (contents) of the ICAI CA Intermediate study material for {{paper_name}} ({{paper}}){{section_note}}.

Use the CONTENTS page that lists every module and part. List every chapter it shows, across all modules and parts, in the printed order, with the chapter number as printed and its exact title. Where the pages also show units (Unit 1, Unit 2...) for a chapter, list them with number and exact title; otherwise return an empty list of units. Ignore the foreword, preface, syllabus pages, page numbers and annexures that are not chapters.
Also return the edition from the "Edition :" line on these pages (for example "July, 2025"), not the "Relevant for" examination line.
Return JSON only.
