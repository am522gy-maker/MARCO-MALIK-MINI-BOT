"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

delete process.env.OPENWEATHER_API_KEY;
delete process.env.GROQ_API_KEY;

const weather = require("../extra-commands/utility/weather");
const transcribe = require("../extra-commands/general/transcribe");

test("weather explains its missing provider key without calling the weather service", async () => {
    const replies = [];
    await weather.execute({}, { key: {} }, ["Nairobi"], { from: "chat", reply: async text => replies.push(text) });
    assert.match(replies[0], /OPENWEATHER_API_KEY/);
});

test("transcribe explains its missing provider key and exits before uploading audio", async () => {
    const sent = [];
    await transcribe.execute({ sendMessage: async (...args) => sent.push(args) }, { key: {} }, [], { from: "chat" });
    assert.match(sent[0][1].text, /GROQ_API_KEY/);
});
