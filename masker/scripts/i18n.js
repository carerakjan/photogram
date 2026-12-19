#!/usr/bin/env node
// Manage UI translations (src/i18n/translations.json) by key.
//
//   npm run i18n -- list [lang]                 all keys (or only one language)
//   npm run i18n -- get <key>                   the key in every language
//   npm run i18n -- set <key> ua="текст" en="text"
//   npm run i18n -- set <key> ua.one="кадр" ua.few="кадри" ua.many="кадрів" ua.other="кадру"   (plural)
//   npm run i18n -- rm <key>                    delete from every language
//   npm run i18n -- rename <old> <new>          rename in the file and in t("...") calls in src/
//   npm run i18n -- add-lang <lang>             new empty language (check then lists what to translate)
//   npm run i18n -- missing [lang]              keys without a translation
//   npm run i18n -- check                       full check (run before every build), exit 1 on errors
//
// Values: plain text with {param} placeholders, or a plural object keyed by Intl.PluralRules forms
// (ua: one/few/many/other, en: one/other) chosen by the `count` parameter.
// Keys used in code must be string literals: t("prompt.title"), so that check can find them.
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const FILE = path.join(ROOT, "src", "i18n", "translations.json");
const SRC = path.join(ROOT, "src");
const DEFAULT_LANG = "ua";
const LOCALE = { ua: "uk", en: "en" };
// t("key"  or  t('key'  — the translate call in components.
const USE_RE = /\bt\(\s*(["'])([\w.-]+)\1/g;

const load = () => JSON.parse(fs.readFileSync(FILE, "utf8"));

function save(tr) {
  const sorted = {};
  for (const lang of Object.keys(tr)) {
    sorted[lang] = {};
    for (const k of Object.keys(tr[lang]).sort()) {
      const v = tr[lang][k];
      sorted[lang][k] = typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((f) => [f, v[f]])) : v;
    }
  }
  fs.writeFileSync(FILE, JSON.stringify(sorted, null, 2) + "\n");
}

// src/ without the i18n module itself (its comments show t() examples).
function srcFiles(dir = SRC, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (p !== path.dirname(FILE)) srcFiles(p, out); }
    else if (/\.(jsx?|tsx?)$/.test(e.name)) out.push(p);
  }
  return out;
}

function usedKeys() {
  const used = new Map(); // key -> [file:line]
  for (const f of srcFiles()) {
    const lines = fs.readFileSync(f, "utf8").split("\n");
    lines.forEach((line, i) => {
      for (const m of line.matchAll(USE_RE)) {
        if (!used.has(m[2])) used.set(m[2], []);
        used.get(m[2]).push(`${path.relative(ROOT, f)}:${i + 1}`);
      }
    });
  }
  return used;
}

const show = (v) => (typeof v === "object" ? Object.entries(v).map(([f, s]) => `${f}: ${s}`).join(" | ") : v);
const params = (v) => new Set((typeof v === "object" ? Object.values(v).join(" ") : v).match(/\{\w+\}/g) || []);
const allKeys = (tr) => [...new Set(Object.values(tr).flatMap((o) => Object.keys(o)))].sort();
const pluralForms = (lang) => new Intl.PluralRules(LOCALE[lang] || lang).resolvedOptions().pluralCategories;

function die(msg) { console.error(msg); process.exit(1); }

function missing(tr, langs) {
  const keys = allKeys(tr);
  const res = [];
  for (const lang of langs) for (const k of keys) {
    const v = tr[lang][k];
    if (v == null || v === "") res.push([lang, k]);
  }
  return res;
}

function check(tr) {
  const errors = [], warnings = [];
  const langs = Object.keys(tr);
  if (!tr[DEFAULT_LANG]) errors.push(`default language "${DEFAULT_LANG}" is missing`);
  for (const [lang, k] of missing(tr, langs)) errors.push(`[${lang}] no translation: ${k}`);

  for (const k of allKeys(tr)) {
    const ref = tr[DEFAULT_LANG] && tr[DEFAULT_LANG][k];
    for (const lang of langs) {
      const v = tr[lang][k];
      if (v == null || v === "") continue;
      if (typeof v === "object") {
        const need = pluralForms(lang);
        const lack = need.filter((f) => v[f] == null);
        if (lack.length) errors.push(`[${lang}] ${k}: plural forms missing: ${lack.join(", ")}`);
        const extra = Object.keys(v).filter((f) => !need.includes(f));
        if (extra.length) warnings.push(`[${lang}] ${k}: plural forms not used by ${lang}: ${extra.join(", ")}`);
        if (!params(v).has("{count}")) warnings.push(`[${lang}] ${k}: plural text without {count}`);
      }
      if (ref != null && lang !== DEFAULT_LANG) {
        const a = [...params(ref)].sort().join(","), b = [...params(v)].sort().join(",");
        if (a !== b) errors.push(`${k}: placeholders differ: ${DEFAULT_LANG} {${a}} vs ${lang} {${b}}`);
      }
    }
  }

  const used = usedKeys();
  const defined = new Set(allKeys(tr));
  for (const [k, where] of used) if (!defined.has(k)) errors.push(`used but not defined: ${k} (${where.join(", ")})`);
  for (const k of defined) if (!used.has(k)) warnings.push(`defined but not used in src/: ${k}`);
  return { errors, warnings };
}

// ------------------------------------------------------------------ commands
const [cmd, ...args] = process.argv.slice(2);
const tr = load();

switch (cmd) {
  case "list": {
    const langs = args[0] ? [args[0]] : Object.keys(tr);
    for (const k of allKeys(tr)) {
      console.log(k);
      for (const l of langs) console.log(`  ${l}: ${tr[l] && tr[l][k] != null ? show(tr[l][k]) : "(missing)"}`);
    }
    break;
  }
  case "get": {
    const k = args[0] || die("usage: get <key>");
    if (!allKeys(tr).includes(k)) die(`no such key: ${k}`);
    for (const l of Object.keys(tr)) console.log(`${l}: ${tr[l][k] != null ? show(tr[l][k]) : "(missing)"}`);
    const where = usedKeys().get(k);
    console.log(`used: ${where ? where.join(", ") : "nowhere"}`);
    break;
  }
  case "set": {
    const [k, ...pairs] = args;
    if (!k || !pairs.length) die('usage: set <key> ua="текст" en="text"   (plural: ua.one="..." ua.few="...")');
    for (const p of pairs) {
      const i = p.indexOf("=");
      if (i < 1) die(`bad value: ${p} (expected lang=text or lang.form=text)`);
      const [lang, form] = p.slice(0, i).split(".");
      const text = p.slice(i + 1);
      if (!tr[lang]) die(`unknown language: ${lang} (add-lang first)`);
      if (form) {
        if (!pluralForms(lang).includes(form)) die(`${lang} has no plural form "${form}" (forms: ${pluralForms(lang).join(", ")})`);
        const cur = tr[lang][k];
        tr[lang][k] = { ...(typeof cur === "object" ? cur : {}), [form]: text };
      } else tr[lang][k] = text;
    }
    save(tr);
    for (const l of Object.keys(tr)) console.log(`${l}: ${tr[l][k] != null ? show(tr[l][k]) : "(missing)"}`);
    break;
  }
  case "rm": {
    const k = args[0] || die("usage: rm <key>");
    let n = 0;
    for (const l of Object.keys(tr)) if (k in tr[l]) { delete tr[l][k]; n++; }
    if (!n) die(`no such key: ${k}`);
    save(tr);
    const where = usedKeys().get(k);
    console.log(`removed ${k}` + (where ? `; still used at ${where.join(", ")}` : ""));
    break;
  }
  case "rename": {
    const [from, to] = args;
    if (!from || !to) die("usage: rename <old> <new>");
    if (!allKeys(tr).includes(from)) die(`no such key: ${from}`);
    if (allKeys(tr).includes(to)) die(`key already exists: ${to}`);
    for (const l of Object.keys(tr)) if (from in tr[l]) { tr[l][to] = tr[l][from]; delete tr[l][from]; }
    save(tr);
    const esc = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`\\bt\\(\\s*(["'])${esc}\\1`, "g");
    let files = 0;
    for (const f of srcFiles()) {
      const s = fs.readFileSync(f, "utf8");
      const r = s.replace(re, (m, q) => m.replace(`${q}${from}${q}`, `${q}${to}${q}`));
      if (r !== s) { fs.writeFileSync(f, r); files++; }
    }
    console.log(`renamed ${from} -> ${to} (${files} source file(s) updated)`);
    break;
  }
  case "add-lang": {
    const l = args[0] || die("usage: add-lang <lang>");
    if (tr[l]) die(`language exists: ${l}`);
    tr[l] = {};
    save(tr);
    console.log(`added ${l}: ${allKeys(tr).length} keys to translate (npm run i18n -- missing ${l}).` +
      (LOCALE[l] ? "" : ` Add "${l}" to LOCALE in src/i18n/index.jsx and scripts/i18n.js if it is not a BCP 47 code.`));
    break;
  }
  case "missing": {
    const res = missing(tr, args[0] ? [args[0]] : Object.keys(tr));
    for (const [l, k] of res) console.log(`[${l}] ${k}`);
    console.log(res.length ? `${res.length} missing` : "nothing missing");
    break;
  }
  case "check": {
    const { errors, warnings } = check(tr);
    for (const w of warnings) console.warn(`warning: ${w}`);
    for (const e of errors) console.error(`error: ${e}`);
    const langs = Object.keys(tr).map((l) => `${l} ${Object.keys(tr[l]).length}`).join(", ");
    console.log(`i18n: ${allKeys(tr).length} keys (${langs}); ${errors.length} error(s), ${warnings.length} warning(s)`);
    if (errors.length) process.exit(1);
    break;
  }
  default:
    console.log(fs.readFileSync(__filename, "utf8").split("\n").slice(1, 18).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
    if (cmd) process.exit(1);
}
