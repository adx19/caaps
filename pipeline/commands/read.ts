import path from "node:path";
import {
  ConceptList,
  Taxonomy,
  TagFile,
  TagRow,
  type PaperCode,
  type SectionName,
} from "../../src/lib/schema/index.ts";
import { config, groupOf, paperConfig } from "../config.ts";
import { callJson } from "../gemini.ts";
import { buildBlueprint } from "../lib/blueprint.ts";
import { topicsFromChapters } from "../lib/taxonomy.ts";
import { ConceptOut, TagOut, TaxonomyOut } from "../model-schemas.ts";
import { fill, loadPrompt } from "../prompts.ts";
import { exists, list, readJson, writeJson } from "../store.ts";
import type { Ctx } from "./context.ts";

export async function taxonomy(ctx: Ctx, paper: PaperCode, force: boolean) {
  const out = ctx.paths.taxonomy(paper);
  if (exists(out) && !force) {
    console.log(`${out} exists; pass --force to rebuild it.`);
    printTaxonomy(readJson(out, Taxonomy));
    return;
  }
  const p = paperConfig(paper);
  const dir = path.join(ctx.env.referenceDir, p.dir);
  const files: { section?: SectionName; file: string }[] =
    p.sectionFiles ?? list(dir, /^Initial-Pages.*\.pdf$/i).map((file) => ({ file }));
  if (!files.length) throw new Error(`no Initial-Pages*.pdf in ${dir}`);
  const prompt = loadPrompt("taxonomy");
  const parts: Parameters<typeof topicsFromChapters>[1] = [];
  let edition = "";
  for (const f of files) {
    const part = path.join(ctx.paths.genWork("taxonomy"), `${paper}-${f.file}.json`);
    const reply =
      exists(part) && !force
        ? readJson(part, TaxonomyOut)
        : await callJson(ctx.transport(), TaxonomyOut, {
            model: config.models.taxonomy,
            prompt: fill(prompt.text, {
              paper,
              paper_name: p.name,
              section_note: f.section
                ? `, Section ${f.section === "IT" ? "A: Income-tax" : "B: Goods and Services Tax"}`
                : "",
            }),
            docs: [path.join(dir, f.file)],
          });
    writeJson(part, reply);
    edition ||= reply.edition;
    parts.push({ ...(f.section ? { section: f.section } : {}), chapters: reply.chapters });
  }
  const topics = topicsFromChapters(paper, parts);
  const codes = topics.map((t) => t.code);
  const repeated = codes.filter((c, i) => codes.indexOf(c) !== i);
  if (repeated.length) throw new Error(`repeated topic codes from the PDF: ${repeated.join(", ")}`);
  const tax = Taxonomy.parse({ paper, edition: edition.trim(), topics });
  writeJson(out, tax);
  printTaxonomy(tax);
  if (!tax.edition.includes(p.edition))
    console.log(`\nNote: edition read as "${tax.edition}", expected ${p.edition}.`);
  console.log(`\nWrote ${out}. Review it before running tag.`);
}

function printTaxonomy(t: Taxonomy) {
  console.log(
    `${t.paper} taxonomy, edition ${t.edition}: ${t.topics.filter((x) => x.level === "chapter").length} chapters`,
  );
  for (const x of t.topics)
    console.log(
      `${x.level === "unit" ? "    " : ""}${x.code}  ${x.name}${x.section && x.level === "chapter" ? `  [${x.section}]` : ""}`,
    );
}

const taxonomyLines = (t: Taxonomy) =>
  t.topics.map((x) => `${x.code} ${x.name}${x.section ? ` (${x.section})` : ""}`).join("\n");

/** The attempt a past paper file is for: P1-Jan-2026.pdf, P3-Sep-2025.pdf, P4-Sept-2026.pdf; else null. */
export function pastPaperAttempt(file: string): string | null {
  const m = /^P\d-(Jan|May|Sept?)-(\d{4})\.pdf$/i.exec(file);
  return m ? `${m[1]!.slice(0, 3).toUpperCase()}-${m[2]}` : null;
}

export async function tag(ctx: Ctx, paper: PaperCode, force: boolean) {
  const tax = readJson(ctx.paths.taxonomy(paper), Taxonomy);
  const codes = new Set(tax.topics.map((t) => t.code));
  const p = paperConfig(paper);
  const dir = path.join(ctx.env.referenceDir, p.dir);
  const sources = [
    ...list(dir, /\.pdf$/i).flatMap((f) => {
      const attempt = pastPaperAttempt(f);
      if (!attempt) return [];
      return {
        file: path.join(dir, f),
        name: path.basename(f, ".pdf"),
        attempt,
        is_mtp: false,
        attemptText: attempt,
      };
    }),
    // One call per model test paper: an MTP file holds every paper of its group.
    ...config.mtps
      .filter((m) => m.group === groupOf(paper))
      .flatMap((m) =>
        Array.from({ length: m.papers }, (_, i) => ({
          file: path.join(ctx.env.referenceDir, "MTP", m.file),
          name: m.papers > 1 ? `${m.source}-${i + 1}` : m.source,
          source: m.source,
          attempt: m.attempt,
          is_mtp: true,
          attemptText: `${m.attempt} Model Test Paper${m.papers > 1 ? ` ${i + 1}` : ""} (this file holds the model test papers of all Group ${m.group === 1 ? "I" : "II"} papers; tag only ${m.papers > 1 ? `Model Test Paper ${i + 1} of ` : ""}${paper} ${p.name}${p.sectionFiles ? ", both sections" : ""})`,
        })),
      ),
  ];
  const prompt = loadPrompt("tag");
  for (const s of sources) {
    const out = path.join(ctx.paths.tagsDir(paper), `${s.name}.json`);
    /** Some saved papers hold only Part II (descriptive); this note stops them being asked again. */
    const noMcqs = path.join(ctx.paths.genWork("tag"), `${paper}-${s.name}.none.json`);
    if ((exists(out) || exists(noMcqs)) && !force) {
      console.log(`skip ${s.name} (done${exists(noMcqs) ? ", no MCQs" : ""})`);
      continue;
    }
    if (!exists(s.file)) {
      console.log(`skip ${s.name}: ${s.file} not added yet`);
      continue;
    }
    console.log(`tagging ${s.name}`);
    const attemptText = s.attemptText;
    const reply = await callJson(ctx.transport(), TagOut, {
      model: config.models.tag,
      prompt: fill(prompt.text, {
        paper: `${paper} ${p.name}`,
        taxonomy: taxonomyLines(tax),
        attempt: attemptText,
      }),
      docs: [s.file],
    });
    if (!reply.rows.length) {
      writeJson(noMcqs, { source: path.basename(s.file), model: config.models.tag });
      console.log(`  no MCQs found (Part II only?); left out of the tags`);
      continue;
    }
    const rows: TagRow[] = [];
    let bad = 0;
    for (const r of reply.rows) {
      const known = r.topic_code === "UNMAPPED" || codes.has(r.topic_code);
      const row = TagRow.safeParse(
        known
          ? r
          : {
              ...r,
              topic_code: "UNMAPPED",
              unmapped_note: `model gave unknown code ${r.topic_code}`,
            },
      );
      if (row.success) rows.push(row.data);
      else bad++;
    }
    if (bad) console.log(`  ${bad} rows failed validation and were left out`);
    const file = TagFile.parse({
      paper,
      attempt: s.attempt,
      source: "source" in s ? s.source : path.basename(s.file),
      is_mtp: s.is_mtp,
      prompt_version: prompt.version,
      model: config.models.tag,
      rows,
    });
    writeJson(out, file);
    const unmapped = rows.filter((r) => r.topic_code === "UNMAPPED").length;
    console.log(`  ${rows.length} MCQs tagged${unmapped ? `, ${unmapped} UNMAPPED` : ""}`);
  }
}

export function readTags(ctx: Ctx, paper: PaperCode) {
  const dir = ctx.paths.tagsDir(paper);
  return list(dir, /\.json$/).map((f) => readJson(path.join(dir, f), TagFile));
}

export function blueprint(ctx: Ctx, paper: PaperCode) {
  const tags = readTags(ctx, paper);
  if (!tags.length) throw new Error(`no tags for ${paper}; run tag first`);
  const b = buildBlueprint({
    paper,
    attempt: config.attempt,
    version: config.blueprintVersion,
    tags,
    pattern: { ...config.pattern, sections: config.pattern.sections[paper] },
  });
  writeJson(ctx.paths.blueprint(paper), b);
  const rows = tags.flatMap((t) => t.rows);
  console.log(
    `${paper} blueprint v${b.version} for ${b.attempt}: 23 Qs (16 x 1 + 7 x 2), 30 marks, 54 min`,
  );
  console.log(
    `from ${tags.length} files, ${rows.length} tagged MCQs (${tags.filter((t) => t.is_mtp).length} MTP)`,
  );
  console.log(
    `cases per mock ${b.cases.min}-${b.cases.max}, case size ${b.case_size.min}-${b.case_size.max}`,
  );
  if (b.sections)
    console.log(
      `sections: ${b.sections.map((s) => `${s.name} ${s.questions} Qs / ${s.marks} marks`).join(", ")}`,
    );
  const d = b.difficulty_mix;
  console.log(
    `difficulty easy ${d.easy} / medium ${d.medium} / hard ${d.hard}; calc share ${b.calc_share}`,
  );
  console.log("topic weights (expected Qs per mock):");
  for (const t of b.topic_weights)
    console.log(`  ${t.topic_code}  ${t.weight.toFixed(4)}  (${(t.weight * 23).toFixed(1)})`);
  console.log(`Wrote ${ctx.paths.blueprint(paper)}`);
}

export async function concepts(ctx: Ctx, paper: PaperCode, force: boolean) {
  const tax = readJson(ctx.paths.taxonomy(paper), Taxonomy);
  const p = paperConfig(paper);
  const dir = path.join(ctx.env.referenceDir, p.dir);
  const docs = [path.join(dir, "RTP-Jan-2027.pdf")];
  if (p.rtpCorrigendum) docs.push(path.join(dir, p.rtpCorrigendum));
  for (const f of p.statutoryUpdates ?? []) docs.push(path.join(dir, f));
  for (const d of docs)
    if (!exists(d)) throw new Error(`missing ${d}; add it to the reference folder first`);
  const prompt = loadPrompt("concepts");
  for (const ch of tax.topics.filter((t) => t.level === "chapter")) {
    const out = path.join(ctx.paths.conceptsDir(paper), `${ch.code}.json`);
    if (exists(out) && !force) {
      console.log(`skip ${ch.code} (done)`);
      continue;
    }
    const units = tax.topics.filter((t) => t.level === "unit" && t.code.startsWith(`${ch.code}.`));
    const targets = units.length ? units : [ch];
    console.log(`concepts ${ch.code} ${ch.name}`);
    const reply = await callJson(ctx.transport(), ConceptOut, {
      model: config.models.concepts,
      prompt: fill(prompt.text, {
        paper: `${paper} ${p.name}`,
        section: ch.section ? `section ${ch.section}` : "no section",
        attempt: config.attempt,
        applicability_block: p.applicability,
        statutory_update: p.statutoryUpdates
          ? `(attached PDFs ${p.statutoryUpdates.map((f) => `"${f}"`).join(" and ")})`
          : "(none for this paper)",
        rtp: p.rtpCorrigendum
          ? `(attached PDF "RTP-Jan-2027.pdf", with its corrigendum "${p.rtpCorrigendum}", which overrides it where they differ)`
          : `(attached PDF "RTP-Jan-2027.pdf")`,
        outline: [`${ch.code} ${ch.name}`, ...units.map((u) => `  ${u.code} ${u.name}`)].join("\n"),
        topic_codes: JSON.stringify(targets.map((t) => t.code)),
      }),
      docs,
    });
    const wanted = new Set(targets.map((t) => t.code));
    const list = ConceptList.parse({
      paper,
      chapter: ch.code,
      attempt: config.attempt,
      prompt_version: prompt.version,
      model: config.models.concepts,
      topics: reply.topics
        .filter((t) => wanted.has(t.topic_code))
        .map((t) => ({
          topic_code: t.topic_code,
          // Ids are assigned here so they are unique across the paper.
          concepts: t.concepts
            .slice(0, 25)
            .map((c, i) => ({ ...c, id: `${t.topic_code}#${i + 1}` })),
          common_mistakes: t.common_mistakes.slice(0, 8),
        })),
    });
    writeJson(out, list);
    const all = list.topics.flatMap((t) => t.concepts);
    console.log(
      `  ${list.topics.length} topics, ${all.length} concepts, ${all.filter((c) => c.certainty === "uncertain").length} uncertain`,
    );
  }
}
