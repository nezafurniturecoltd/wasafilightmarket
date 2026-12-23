import test from "node:test";
import assert from "node:assert/strict";
import {
  findLaptopModelById,
  formatLaptopSpecifications,
  searchLaptopModels,
} from "../src/laptop-catalog.js";

test("laptop catalog searches both supplied files and keeps prices out of saved specs", () => {
  const detailedSuggestion = searchLaptopModels("Lenovo Legion Pro 5").find((item) =>
    item.name.includes("Lenovo Legion Pro 5"));
  assert.ok(detailedSuggestion);
  assert.ok(detailedSuggestion.brand);
  assert.equal(detailedSuggestion.sourceLabel, "Detailed specifications");
  const detailedLaptop = findLaptopModelById(detailedSuggestion.id);
  const detailedSpecs = formatLaptopSpecifications(detailedLaptop);
  assert.match(detailedSpecs, /CPU Model: 255HX/);
  assert.match(detailedSpecs, /RAM Gb: 32/);
  assert.doesNotMatch(detailedSpecs, /Price|189990/i);

  const modelSuggestion = searchLaptopModels("ASUS ExpertBook B1 B1502CBA-EJ0436X").find((item) =>
    item.name.includes("ASUS ExpertBook B1 B1502CBA-EJ0436X"));
  assert.ok(modelSuggestion);
  const laptopSpecs = formatLaptopSpecifications(findLaptopModelById(modelSuggestion.id));
  assert.match(laptopSpecs, /Status: New/);
  assert.match(laptopSpecs, /CPU: Intel Core i5/);
  assert.doesNotMatch(laptopSpecs, /Final Price|1008\.999/i);
});

test("laptop suggestions require a useful query and are capped", () => {
  assert.deepEqual(searchLaptopModels("x"), []);
  assert.equal(searchLaptopModels("asus", 3).length, 3);
  assert.deepEqual(searchLaptopModels("no-such-laptop-model"), []);
});
