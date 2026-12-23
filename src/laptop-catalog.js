import { readCsvRows } from "./csv.js";

const sources = [
  {
    id: "cleaned",
    label: "Detailed specifications",
    filename: new URL("../data/laptops_cleaned.csv", import.meta.url),
    nameColumn: "model",
  },
  {
    id: "models",
    label: "Laptop catalog",
    filename: new URL("../data/laptops.csv", import.meta.url),
    nameColumn: "laptop",
  },
];

const removeFormattingCharacters = (value) =>
  String(value ?? "").replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();

const normalizeSearch = (value) =>
  removeFormattingCharacters(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const headerKey = (value) => normalizeSearch(value).replace(/\s+/g, "_");

function headerLabel(value) {
  const acronyms = new Set(["cpu", "gpu", "ram", "os", "vram"]);
  return value.split(/[_\s]+/).map((word) => {
    const lower = word.toLowerCase();
    return acronyms.has(lower) ? lower.toUpperCase() : `${word[0]?.toUpperCase() || ""}${word.slice(1)}`;
  }).join(" ");
}

async function loadSource(source) {
  const rows = readCsvRows(source.filename);
  const first = await rows.next();
  if (first.done) throw new Error(`Laptop catalog file is empty: ${source.filename.pathname}`);

  const headers = first.value.map(headerKey);
  const nameIndex = headers.indexOf(source.nameColumn);
  const brandIndex = headers.indexOf("brand");
  if (nameIndex < 0 || brandIndex < 0 || headers.length !== first.value.length) {
    throw new Error(`Laptop catalog has an invalid header: ${source.filename.pathname}`);
  }

  const models = [];
  let rowNumber = 1;
  for await (const row of rows) {
    rowNumber += 1;
    if (row.length !== headers.length) {
      throw new Error(`Malformed laptop catalog row ${rowNumber} in ${source.filename.pathname}.`);
    }

    const name = removeFormattingCharacters(row[nameIndex]);
    if (!name) continue;

    const specifications = headers
      .map((header, index) => ({ header, value: removeFormattingCharacters(row[index]) }))
      .filter(({ header }) => header !== "price" && header !== "final_price")
      .map(({ header, value }) => ({
        label: headerLabel(header),
        value: value || "Not listed",
      }));
    const brand = removeFormattingCharacters(row[brandIndex]);
    const model = {
      id: `${source.id}-${rowNumber}`,
      name,
      brand,
      sourceLabel: source.label,
      specifications,
      searchText: normalizeSearch(`${name} ${brand} ${specifications
        .filter(({ label }) => label === "Model")
        .map(({ value }) => value)
        .join(" ")}`),
    };
    models.push(model);
  }

  if (!models.length) throw new Error(`Laptop catalog has no usable models: ${source.filename.pathname}`);
  return models;
}

async function loadCatalog() {
  const models = [];
  for (const source of sources) models.push(...await loadSource(source));

  const names = new Map();
  for (const model of models) {
    const key = normalizeSearch(model.name);
    names.set(key, (names.get(key) || 0) + 1);
  }
  for (const model of models) {
    if (names.get(normalizeSearch(model.name)) > 1) {
      model.suggestion = `${model.name} — ${model.sourceLabel}`;
    } else {
      model.suggestion = model.name;
    }
  }

  console.info(`Loaded ${models.length} laptop suggestions from ${sources.length} CSV files.`);
  return models;
}

const models = await loadCatalog();
const modelsById = new Map(models.map((model) => [model.id, model]));

export function searchLaptopModels(query, limit = 10) {
  const normalizedQuery = normalizeSearch(query);
  if (normalizedQuery.length < 2) return [];
  const terms = normalizedQuery.split(/\s+/);

  return models
    .filter((model) => terms.every((term) => model.searchText.includes(term)))
    .sort((a, b) => {
      const aStarts = normalizeSearch(a.name).startsWith(normalizedQuery) ? 0 : 1;
      const bStarts = normalizeSearch(b.name).startsWith(normalizedQuery) ? 0 : 1;
      return aStarts - bStarts || a.name.localeCompare(b.name);
    })
    .slice(0, Math.max(1, Math.min(Number(limit) || 10, 20)))
    .map(({ id, name, suggestion, brand, sourceLabel }) => ({
      id,
      name,
      suggestion,
      brand,
      sourceLabel,
    }));
}

export function findLaptopModelById(id) {
  return modelsById.get(String(id || "")) || null;
}

export function formatLaptopSpecifications(model) {
  const lines = model.specifications.map(({ label, value }) => `${label}: ${value}`);
  return [`Selected laptop: ${model.name}`, ...lines].join("\n");
}
