"use strict";

// A tapped button arrives as JSON text like {"id":".ttvideo_123"}.
// Commands need just the id itself, so it is taken out here.
function idOf(paramsJson) {
    if (!paramsJson) return null;
    try {
        const parsed = JSON.parse(paramsJson);
        if (parsed && typeof parsed.id === "string") return parsed.id;
    } catch { /* not JSON: use as it is */ }
    return String(paramsJson);
}

module.exports = { idOf };
