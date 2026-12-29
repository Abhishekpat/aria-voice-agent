import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanSettings, DEFAULT_SETTINGS } from "../config.ts";
import { detectLanguage } from "../voice/language.ts";
import { heardPart, pronounce, saysGoodbye, SentenceSplitter } from "../voice/text.ts";

test("language is detected per turn", () => {
  const cases: [string, string | null][] = [
    ["Where is my order?", "English"], ["I want to return this", "English"],
    ["मेरा ऑर्डर कहाँ है", "Hindi"], ["मेरा order कहाँ है", "Hinglish"], ["mera order kahan hai", "Hinglish"],
    ["cancel kar do please", "Hinglish"], ["मेरा ऑर्डर ORD-103 है", "Hindi"],
    ["ek ek saat saat", null], ["one zero three", null], ["तैंतालीस इक्कीस", null], ["1177", null], ["okay", null], ["ORD-103", null], ["", null],
  ];
  for (const [text, expected] of cases) assert.equal(detectLanguage(text), expected, text);
});

test("sentences are cut early but never inside a number or code", () => {
  const splitter = new SentenceSplitter();
  const out: string[] = [];
  for (const char of "Your total is ₹1.50 for ORD-103. आपका order आ रहा है। Anything else?") out.push(...splitter.push(char));
  out.push(...splitter.flush());
  assert.deepEqual(out, ["Your total is ₹1.50 for ORD-103.", "आपका order आ रहा है।", "Anything else?"]);
});

test("saying goodbye ends the call, greeting or asking does not", () => {
  for (const said of ["Have a great day, bye!", "Goodbye.", "आपका दिन अच्छा रहे, नमस्ते!", "ठीक है, bye!", "बाय!"]) assert.equal(saysGoodbye(said), true, said);
  for (const said of ["नमस्ते, मैं Aria बोल रही हूँ।", "Shall I say goodbye?", "You can buy it by UPI."]) assert.equal(saysGoodbye(said), false, said);
});

test("codes are spelled out and prices are left alone", () => {
  assert.equal(pronounce("ORD-101, BlueDart BD-982103, ₹699"), "O R D 1 0 1, BlueDart B D 9 8 2 1 0 3, ₹699");
});

test("heard text ends on a whole word", () => {
  assert.equal(heardPart("one two three four", 50, 100), "one two");
  assert.equal(heardPart("one two", 200, 100), "one two");
  assert.equal(heardPart("hello", 1, 100), "");
});

test("settings from the browser are never trusted", () => {
  assert.deepEqual(cleanSettings(null), DEFAULT_SETTINGS);
  const cleaned = cleanSettings({ speed: 99, tone: "Rude", voice: "x", language: "French", customInstructions: "a".repeat(5000) });
  assert.equal(cleaned.speed, 1.3);
  assert.equal(cleaned.tone, "Friendly");
  assert.equal(cleaned.customInstructions.length, 600);
});
