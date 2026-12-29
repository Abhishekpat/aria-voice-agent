import assert from "node:assert/strict";
import { test } from "node:test";
import { isClearYes, normalizeLast4, normalizeOrderId } from "../domain/spoken.ts";

test("order IDs are understood however they are said", () => {
  const same = [
    "ORD-103", "ord 103", "ORD103", "103", 103, "O R D 1 0 3", "o.r.d. 103", "order one zero three",
    "one oh three", "one hundred three", "one hundred and three", "ek sau teen", "order ek zero teen",
    "एक सौ तीन", "१०३", "एक ज़ीरो तीन", "वन ज़ीरो थ्री",
  ];
  for (const said of same) assert.equal(normalizeOrderId(said), "ORD-103", String(said));
});

test("three-digit IDs outside the sample set still parse, so the lookup can say no match", () => {
  assert.equal(normalizeOrderId("ek sau das"), "ORD-110");
  assert.equal(normalizeOrderId("one hundred twelve"), "ORD-112");
});

test("anything else is null, never a guess", () => {
  for (const said of ["", "ORD", "ORD-1", "ORD-1034", "one zero", "my face wash", null, undefined, {}, Number.NaN]) {
    assert.equal(normalizeOrderId(said), null, String(said));
  }
});

test("phone digits", () => {
  const same = ["1177", 1177, "1 1 7 7", "one one seven seven", "double one double seven", "eleven seventy seven",
    "ek ek saat saat", "डबल वन डबल सेवन", "११७७"];
  for (const said of same) assert.equal(normalizeLast4(said), "1177", String(said));
  assert.equal(normalizeLast4("eighty eight ninety"), "8890");
  assert.equal(normalizeLast4("forty three twenty one"), "4321");
  const hindiPairs = { "तैंतालीस इक्कीस": "4321", "अट्ठासी नब्बे": "8890", "ग्यारह सतहत्तर": "1177", "छप्पन शून्य दो": "5602",
    "तिहत्तर पैंतालीस": "7345", "tihattar paintaalis": "7345", "चौबीस अड़सठ": "2468" };
  for (const [said, digits] of Object.entries(hindiPairs)) assert.equal(normalizeLast4(said), digits, said);
  assert.equal(normalizeLast4("ek saath ek saat saat"), null, "one unclear digit voids the number");
  assert.equal(normalizeOrderId("ek saath zero teen"), null, "one unclear digit voids the number");
  for (const said of ["117", "11777", "", "don't know", null]) assert.equal(normalizeLast4(said), null, String(said));
});

test("clear yes in three languages", () => {
  const yes = ["Yes.", "yeah, go ahead", "Yes please cancel it", "haan", "Haan ji, cancel kar do", "haan abhi kar do",
    "haan kar do na", "theek hai", "ji bilkul", "हाँ", "हां जी, कर दो", "जी बिल्कुल", "यस", "cancel karo"];
  for (const said of yes) assert.equal(isClearYes(said), true, said);
});

test("doubt counts as no", () => {
  const no = ["", "no", "No, go ahead and keep it", "yes but wait", "yes, how long is the refund?", "hmm", "maybe",
    "please tell me the courier", "don't cancel it", "nahi", "haan nahi", "mat karo", "ruko", "नहीं", "मत करो", "na",
    "Haan haan, bolo, sun raha hoon", "हाँ बोलिए", "yes, I'm listening", "haan hello?", "हाँ... नहीं नहीं, रुको, रहने दो",
    "हाँ लेकिन रुको", "haan par refund kab aayega", "I think so"];
  for (const said of no) assert.equal(isClearYes(said), false, said);
});
