#!/usr/bin/env node
// Import one judgment PDF as a Case Portal case.
//
//   npm --prefix backend run db:import-case -- ./judgment.pdf \
//     --name "NBCI v Integrated Gas Nigeria Ltd & Anor" \
//     --citation "[2005] 14 NWLR (Pt 945) 484" \
//     --court "Supreme Court of Nigeria" \
//     --year 2005 --subject Contract --keywords "waiver, pleadings" \
//     --publish
//
// The PDF is read with pdf.js for its text layer, the bytes are stored the same
// way Admin Studio stores them, and the extracted judgment joins the case so
// Google and the AI can read it. Defaults to a draft: add --publish (or --update)
// when the details are right.
import { readFileSync } from "node:fs";
import path from "node:path";
import { closePool, getPool } from "../src/config/database.js";
import { importCasePdf } from "../src/services/cases/importPdf.js";

const USAGE = `Usage: node scripts/import-case.js <judgment.pdf> [options]

  --name "Case v Case"        case name (required)
  --citation "[2005] 14 NWLR (Pt 945) 484"
  --court "Supreme Court of Nigeria"
  --jurisdiction Nigeria
  --year 2005
  --subject Contract          Tort | Contract | Criminal | Constitutional | Land Law | Other
  --topics "waiver, pleadings"
  --keywords "waiver, breach"
  --summary "One-line headnote"
  --slug custom-address       default: derived from the name and citation year
  --publish                   publish now (default: import as a draft)
  --update                    replace the judgment/details of a case already in the database
  --file-name judgment.pdf    name to keep for the stored file`;

function parseArgs(argv) {
  const options = { status: "draft", update: false };
  const value = (index) => {
    const next = argv[index];
    if (next === undefined || next.startsWith("--")) throw new Error(`${argv[index - 1]} needs a value`);
    return next;
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--name") options.name = value(++index);
    else if (arg === "--citation") options.citation = value(++index);
    else if (arg === "--court") options.court = value(++index);
    else if (arg === "--jurisdiction") options.jurisdiction = value(++index);
    else if (arg === "--year") options.year = value(++index);
    else if (arg === "--subject") options.subject = value(++index);
    else if (arg === "--topics") options.topics = value(++index);
    else if (arg === "--keywords") options.keywords = value(++index);
    else if (arg === "--summary") options.summary = value(++index);
    else if (arg === "--slug") options.slug = value(++index);
    else if (arg === "--file-name") options.fileName = value(++index);
    else if (arg === "--publish") options.status = "published";
    else if (arg === "--update") options.update = true;
    else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else if (!options.file) options.file = arg;
    else throw new Error(`Unexpected argument: ${arg}`);
  }
  return options;
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${error.message}\n\n${USAGE}`);
    process.exitCode = 1;
    return;
  }
  if (options.help || !options.file) {
    console.log(USAGE);
    if (!options.help) process.exitCode = 1;
    return;
  }
  if (!options.name) {
    console.error(`--name is required: the case name is what the public address is built from.\n\n${USAGE}`);
    process.exitCode = 1;
    return;
  }

  const filePath = path.resolve(options.file);
  let buffer;
  try {
    buffer = readFileSync(filePath);
  } catch {
    console.error(`Cannot read ${filePath}.`);
    process.exitCode = 1;
    return;
  }

  let pool;
  try {
    pool = getPool();
  } catch (error) {
    console.error(`\n${error.message}\nSet DATABASE_URL to the Neon connection string the API uses, then run this again.`);
    process.exitCode = 1;
    return;
  }

  try {
    const result = await importCasePdf({
      pool,
      buffer,
      fileName: options.fileName || path.basename(filePath),
      status: options.status,
      update: options.update,
      input: {
        case_name: options.name,
        citation: options.citation || "",
        court: options.court || "",
        jurisdiction: options.jurisdiction || "Nigeria",
        year: options.year || "",
        subject_area: options.subject || "",
        topics: options.topics || "",
        keywords: options.keywords || "",
        summary: options.summary || "",
        slug: options.slug || ""
      }
    });

    console.log(`\n${result.created ? "Created" : "Updated"} ${result.slug}`);
    console.log(`  status      ${result.status}`);
    console.log(`  pages       ${result.pages}`);
    console.log(`  text        ${result.characters.toLocaleString("en-GB")} characters of judgment text`);
    console.log(`  file        ${result.storage}${result.scanned ? " (scanned pages: paste the text in Admin Studio)" : ""}`);
    console.log(`  address     /cases/${result.slug}`);
    if (result.status === "draft") console.log("\nDraft: run again with --publish, or publish it in Admin Studio → Database cases.");
  } finally {
    await closePool();
  }
}

main().catch((error) => {
  console.error(`Import failed: ${error.message}`);
  process.exitCode = 1;
});
