"use strict";

const digits = value => String(value || "").replace(/\D/g, "");

const CORE_DEVS = [
    { number: digits("923377857866"), name: "MARCO MALIK" },
    { number: digits("923136302967"), name: "MALIK ZIA" },
    { number: digits("923497083071"), name: "WAQAR WRITES" },
    { number: digits("923236374620"), name: "MASTER YOUSIF" }
].filter(dev => dev.number);

module.exports = { CORE_DEVS };
