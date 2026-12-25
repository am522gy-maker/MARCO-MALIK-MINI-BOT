"use strict";
// .fullmovie offers three sizes: small (least MB), medium, hd (most MB).
const test = require("node:test");
const assert = require("node:assert");
const { sizeOptions } = require("../extra-commands/movies/movie");

const f = mb => ({ name: mb + ".mp4", size: mb * 1048576 });

test("three or more files give small, medium and hd, smallest to biggest", () => {
    const out = sizeOptions([f(200), f(450), f(700), f(1500)]);
    assert.deepEqual(out.map(o => o.key), ["small", "medium", "hd"]);
    assert.equal(out[0].file.name, "200.mp4");
    assert.equal(out[2].file.name, "1500.mp4");
    assert.ok(out[1].file.size > out[0].file.size && out[1].file.size < out[2].file.size);
});

test("two files give small and hd", () => {
    assert.deepEqual(sizeOptions([f(300), f(900)]).map(o => o.key), ["small", "hd"]);
});

test("one file gives a single choice and no file gives none", () => {
    assert.equal(sizeOptions([f(300)]).length, 1);
    assert.equal(sizeOptions([]).length, 0);
});
