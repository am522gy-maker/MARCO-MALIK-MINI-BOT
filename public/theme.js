// Theme changer (v3.2): one small 🎨 button at the top-right corner.
// Tap it -> a small list of themes opens. Tap a theme -> it is applied,
// the list closes by itself, and the choice is remembered on this device.
(function () {
    var THEMES = [
        ["Legend Red", 0], ["Sunset", 30], ["Royal Gold", 55], ["Emerald", 120],
        ["Ocean Cyan", 175], ["Sapphire", 215], ["Purple Night", 265], ["Rose Pink", 310]
    ];
    var KEY = "x3theme";

    function apply(deg) {
        var root = document.documentElement;
        root.style.filter = deg ? "hue-rotate(" + deg + "deg)" : "";
        // Keep photos, the QR code and the theme button itself in their real colours.
        var undo = deg ? "hue-rotate(" + (360 - deg) + "deg)" : "";
        var style = document.getElementById("x3theme-style") || document.head.appendChild(Object.assign(document.createElement("style"), { id: "x3theme-style" }));
        style.textContent = deg ? "img,video,audio,#qr,#qr *,.noshift,#x3theme{filter:" + undo + "}" : "";
    }

    var saved = Number(localStorage.getItem(KEY) || 0);
    apply(saved);

    function build() {
        var css = document.createElement("style");
        css.textContent =
            "#x3theme{position:fixed;top:10px;right:10px;z-index:60;font-family:inherit}" +
            "#x3theme .x3t-btn{display:flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:999px;border:1px solid rgba(255,255,255,.3);background:rgba(0,0,0,.65);color:#fff;font-size:13px;font-weight:700;cursor:pointer;backdrop-filter:blur(6px)}" +
            "#x3theme .x3t-btn:focus-visible,#x3theme .x3t-item:focus-visible{outline:2px solid #fff;outline-offset:2px}" +
            "#x3theme .x3t-menu{position:absolute;top:40px;right:0;min-width:190px;padding:6px;border-radius:14px;background:rgba(10,10,14,.96);border:1px solid rgba(255,255,255,.18);box-shadow:0 12px 30px rgba(0,0,0,.6);transform-origin:top right;animation:x3tin .14s ease-out}" +
            "#x3theme .x3t-menu[hidden]{display:none}" +
            "#x3theme .x3t-item{display:flex;align-items:center;gap:10px;width:100%;padding:9px 10px;border:0;border-radius:10px;background:transparent;color:#eee;font-size:14px;text-align:left;cursor:pointer}" +
            "#x3theme .x3t-item:hover{background:rgba(255,255,255,.08)}" +
            "#x3theme .x3t-item.on{background:rgba(255,255,255,.14);color:#fff;font-weight:700}" +
            "#x3theme .x3t-dot{width:18px;height:18px;border-radius:50%;border:2px solid #fff;flex:none}" +
            "#x3theme .x3t-tick{margin-left:auto}" +
            "@keyframes x3tin{from{opacity:0;transform:scale(.92)}to{opacity:1;transform:none}}";
        document.head.appendChild(css);

        var box = document.createElement("div");
        box.id = "x3theme";

        var toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "x3t-btn";
        toggle.setAttribute("aria-haspopup", "true");
        toggle.setAttribute("aria-expanded", "false");
        toggle.setAttribute("aria-label", "Change theme");
        toggle.innerHTML = "<span aria-hidden='true'>🎨</span><span>Theme</span>";

        var menu = document.createElement("div");
        menu.className = "x3t-menu";
        menu.setAttribute("role", "menu");
        menu.hidden = true;

        function close() {
            menu.hidden = true;
            toggle.setAttribute("aria-expanded", "false");
        }
        function open() {
            menu.hidden = false;
            toggle.setAttribute("aria-expanded", "true");
            var on = menu.querySelector(".on") || menu.firstChild;
            if (on) on.focus();
        }

        THEMES.forEach(function (t) {
            var item = document.createElement("button");
            item.type = "button";
            item.className = "x3t-item";
            item.setAttribute("role", "menuitemradio");
            item.dataset.deg = t[1];
            item.innerHTML = "<span class='x3t-dot' style='background:hsl(" + ((354 + t[1]) % 360) + ",100%,55%)'></span><span>" + t[0] + "</span><span class='x3t-tick' aria-hidden='true'></span>";
            item.onclick = function () {
                localStorage.setItem(KEY, String(t[1]));
                saved = t[1];
                apply(t[1]);
                mark();
                close(); // theme applied -> list goes back
                toggle.focus();
            };
            menu.appendChild(item);
        });

        function mark() {
            Array.prototype.forEach.call(menu.children, function (b) {
                var on = Number(b.dataset.deg) === saved;
                b.classList.toggle("on", on);
                b.setAttribute("aria-checked", on ? "true" : "false");
                b.querySelector(".x3t-tick").textContent = on ? "✓" : "";
            });
        }

        toggle.onclick = function (e) {
            e.stopPropagation();
            if (menu.hidden) open(); else close();
        };
        document.addEventListener("click", function (e) { if (!box.contains(e.target)) close(); });
        document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !menu.hidden) { close(); toggle.focus(); } });

        box.appendChild(toggle);
        box.appendChild(menu);
        document.body.appendChild(box);
        mark();
    }

    if (document.body) build();
    else document.addEventListener("DOMContentLoaded", build);
})();
