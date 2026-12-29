import assert from "node:assert/strict";
import { test } from "node:test";
import { isClearYes, normalizeLast4, normalizeOrderId, clarifyNumbers } from "../domain/spoken.ts";

test("order IDs are understood however they are said", () => {
  const same = [
    "ORD-103", "ord 103", "ORD103", "103", 103, "O R D 1 0 3", "o.r.d. 103", "order one zero three",
    "one oh three", "COD103", "one hundred three", "one hundred and three", "ek sau teen", "order ek zero teen",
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

test("numbers become digits for the model, everyday words do not", () => {
  const cases = {
    "टोनर टूटा आया। ऑर्डर एक सौ छह, चौबीस अड़सठ।": "टोनर टूटा आया। ऑर्डर ORD-106, 2468।",
    "order one zero three, double one double seven": "order ORD-103, 1177",
    "eight hundred fifty rupees": "850 rupees", "one hundred and three": "103", "two hundred and counting": "200 and counting",
    "मैंने एक बार use किया": "मैंने एक बार use किया", "cancel kar do ek baar": "cancel kar do ek baar",
    "Mera order ek sau teen kahan hai": "Mera order ORD-103 kahan hai", "ORD 103": "ORD-103", "order number is 105": "order number is ORD-105",
    "₹2,600 ka order": "₹2,600 ka order", "order 850 rupees ka hai": "order 850 rupees ka hai",
    "last four 1177": "last four 1177", "phone's last four double one double seven": "phone's last four 1177", "आख़िरी चार एक एक सात सात": "आख़िरी चार 1177",
    "order 103 1177": "order ORD-103, 1177", "one zero three one one seven seven": "103, 1177",
    "ORD-103 aur 1177": "ORD-103 aur 1177", "three to five days": "three to five days",
  };
  for (const [said, expected] of Object.entries(cases)) assert.equal(clarifyNumbers(said), expected);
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
