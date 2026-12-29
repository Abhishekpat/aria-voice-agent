import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanSettings, DEFAULT_SETTINGS } from "../config.ts";
import { detectLanguage } from "../voice/language.ts";
import { patienceMs, phoneDigitsMayFollow } from "../voice/turn.ts";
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

test("finished sentences are answered at once, unfinished ones get time", () => {
  const finished = ["Where is my order?", "मेरा order कहाँ है?", "It's ORD-103, last four digits 1177.", "Yes.", "हाँ, cancel कर दो।", "1177",
    "I don't remember my order number, sorry.", "मुझे order number याद नहीं है।", "My cart is ₹499.", "What is your return policy?", "नमस्ते",
    "I don't have my order number", "What is my order number?", "मेरे पास order ID नहीं है", "Where is it?", "I want to cancel it.", "order cancel kar do",
    "I want this one", "my last four is 1177", "the last four 1177", "103 1177", "one zero three, one one seven seven"];
  for (const text of finished) assert.equal(patienceMs(text), 0, text);
  const unfinished = ["My order number is", "Where is my order number?", "मेरा order number है।", "Last four digits are 11.", "और last four digits हैं", "ORD",
    "I want to cancel my order and", "11", "last four 117", "my phone number ends in 4", "last four digits are double one", "one one", "phone के आख़िरी चार अंक एक एक सात", "103 one one", "it's the last four"];
  for (const text of unfinished) assert.ok(patienceMs(text) >= 1000, text);
  for (const text of ["Where is ORD-103?", "मेरा order number है एक सौ तीन।", "one zero three"]) assert.ok(phoneDigitsMayFollow(text), text);
  for (const text of ["It's ORD-103, 1177.", "Where is my order?", "last four 117"]) assert.ok(!phoneDigitsMayFollow(text), text);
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
