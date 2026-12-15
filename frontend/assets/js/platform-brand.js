/* Platform colours, marks and monograms for result cards.
 *
 * The colours are the Android app's own (PlatformBrand.kt, and the category
 * hues in PlatformTile.kt), so a card reads the same on the phone and on the
 * web. A platform name only ever selects a row from these constants: nothing
 * from a scan response can reach a style attribute. */
(function (scope) {
  "use strict";

  const COLORS = new Map(Object.entries({
    instagram: ["#F58529", "#DD2A7B", "#8134AF"], x: ["#14171A", "#3A3F45"], pinterest: ["#E60023", "#B8001C"],
    facebook: ["#1877F2", "#0D5BC6"], youtube: ["#FF0000", "#C40000"], tiktok: ["#25F4EE", "#000000", "#FE2C55"],
    reddit: ["#FF4500", "#D93A00"], github: ["#24292F", "#57606A"], linkedin: ["#0A66C2", "#084E96"],
    snapchat: ["#FFFC00", "#F5D800"], twitch: ["#9146FF", "#6A2FD1"], spotify: ["#1DB954", "#168D40"],
    soundcloud: ["#FF7700", "#FF3300"], discord: ["#5865F2", "#3F4BD1"], telegram: ["#2AABEE", "#1E8BC3"],
    threads: ["#101010", "#404040"], tumblr: ["#36465D", "#243142"], medium: ["#121212", "#3D3D3D"],
    vimeo: ["#1AB7EA", "#138FB8"], steam: ["#1B2838", "#2A475E"], behance: ["#1769FF", "#0050D8"],
    dribbble: ["#EA4C89", "#C32361"], flickr: ["#0063DC", "#FF0084"], patreon: ["#FF424D", "#D9333D"],
    quora: ["#B92B27", "#8F1F1C"], mastodon: ["#6364FF", "#563ACC"], bluesky: ["#0085FF", "#0060D0"],
    adobe: ["#FA0F00", "#C40C00"], canva: ["#00C4CC", "#7D2AE8"], dropbox: ["#0061FF", "#004BC4"],
    microsoft: ["#00A4EF", "#7FBA00"], amazon: ["#FF9900", "#232F3E"], netflix: ["#E50914", "#8C0610"],
    zoom: ["#2D8CFF", "#0B5CFF"], wordpress: ["#21759B", "#135A7A"], gravatar: ["#1E8CBE", "#0F6A94"],
    quizlet: ["#4255FF", "#2E3DD6"], flipkart: ["#2874F0", "#FFE11B"], myntra: ["#FF3F6C", "#F13AB1"],
    swiggy: ["#FC8019", "#E06A0A"], zomato: ["#E23744", "#B71C2B"], figma: ["#F24E1E", "#A259FF"],
    notion: ["#191919", "#4A4A4A"], trello: ["#0079BF", "#005A8F"], slack: ["#4A154B", "#E01E5A"],
    airbnb: ["#FF5A5F", "#E0484D"], ebay: ["#E53238", "#0064D2"], etsy: ["#F1641E", "#D14F0E"],
    aliexpress: ["#E62E04", "#FF6A00"], bandlab: ["#F12C18", "#C21E0E"], edx: ["#02262B", "#D23228"],
    imdb: ["#F5C518", "#DBA506"], google: ["#4285F4", "#34A853"], wix: ["#0C6EFC", "#0A55C4"],
    lastpass: ["#D32D27", "#A8201B"], chess: ["#81B64C", "#5D8A33"], duolingo: ["#58CC02", "#3E9A00"],
    roblox: ["#393B3D", "#1F2021"], kick: ["#53FC18", "#2FBF00"], imgur: ["#1BB76E", "#128F55"],
    gitlab: ["#FC6D26", "#E24329"], stackoverflow: ["#F48024", "#D0661B"], wattpad: ["#FF500A", "#D84000"],
    letterboxd: ["#00E054", "#40BCF4"],
    // Sources that only the web's Deep Search returns.
    hackernews: ["#FF6600", "#E05A00"], dev: ["#0A0A0A", "#3D3D3D"], keybase: ["#FF6F21", "#33A0FF"],
    wikidata: ["#990000", "#339966"], orcid: ["#A6CE39", "#7FA12A"],
  }));
  const ALIASES = new Map(Object.entries({
    twitter: "x", gist: "github", "hacker news": "hackernews", ycombinator: "hackernews",
    "news.ycombinator.com": "hackernews", "dev.to": "dev", bsky: "bluesky", youtu: "youtube",
    "stack overflow": "stackoverflow",
  }));
  // A platform without its own colours takes its category's, as in the app.
  const CATEGORIES = new Map(Object.entries({
    Social: "#EC4899", Professional: "#0EA5E9", Developer: "#8B5CF6", Forums: "#F97316", Video: "#EF4444",
    Audio: "#14B8A6", Music: "#14B8A6", Gaming: "#22C55E", "Photo & Art": "#A855F7", Creative: "#A855F7",
    Blogging: "#6366F1", Finance: "#10B981", Messaging: "#3B82F6", Academic: "#64748B",
    Marketplace: "#F59E0B", Paste: "#78716C",
  }));
  const OTHER = "#6B7280";
  // Symbols that exist in /assets/img/platforms.svg (Simple Icons, CC0).
  const MARKS = new Set(("discord facebook github instagram medium pinterest reddit snapchat spotify steam " +
    "telegram threads tiktok twitch x youtube").split(" "));

  function hostname(url) {
    try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
  }
  const known = (name) => COLORS.has(name) ? name : ALIASES.get(name) || "";
  /** "Twitter / X", "Chess.com" and "https://gist.github.com/…" all find their row; "" when there is none. */
  function key(platform, url) {
    const name = String(platform || "").toLowerCase().trim();
    const host = hostname(url);
    return known(name) || known(name.replace(/\.(?:com|in|org|net|io|tv)$/, "")) || known(name.split(/[\s·(]/)[0]) ||
      known(host) || known(host.split(".").slice(-2, -1)[0] || "");
  }

  const channels = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const toHex = (color) => "#" + color.map((part) => Math.round(part).toString(16).padStart(2, "0")).join("");
  const darker = (color, black) => color.map((part) => part * (1 - black));
  function luminance(color) {
    const [r, g, b] = color.map((part) => {
      const c = part / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const x = luminance(a), y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  const LIGHT_TEXT = [255, 255, 255], DARK_TEXT = channels("#111214");
  // White is what most of these brands use, so it stays until the palest stop
  // makes it hard to read and the dark text is clearly better.
  function textOn(colors) {
    const worst = (text) => Math.min(...colors.map((color) => contrast(color, text)));
    return worst(LIGHT_TEXT) >= 3 || worst(DARK_TEXT) < 4 ? LIGHT_TEXT : DARK_TEXT;
  }
  /** The gradient's colour at `at`, from 0 (left) to 1 (right). */
  function colorAt(stops, at) {
    const spans = stops.length - 1, left = Math.min(spans - 1, Math.floor(at * spans)), share = at * spans - left;
    return stops[left].map((part, i) => part + (stops[left + 1][i] - part) * share);
  }
  // The button's words sit in its middle. Deepen the same colours until they
  // reach 4.5:1 there; the band and the ring keep the exact brand colours.
  function buttonStops(stops, text) {
    const middle = [0.2, 0.35, 0.5, 0.65, 0.8].map((at) => colorAt(stops, at));
    let black = 0;
    while (text === LIGHT_TEXT && black < 0.4 && middle.some((color) => contrast(darker(color, black), text) < 4.5)) black += 0.02;
    return stops.map((color) => darker(color, black));
  }

  const gradient = (stops) => `linear-gradient(90deg,${stops.map(toHex).join(",")})`;
  function paint(stops, text = textOn(stops)) {
    // Near-black brands (X, GitHub, Threads) would vanish on a dark card, so
    // their small accents follow the text colour, as in the app.
    const accent = luminance(stops[0]) < 0.07 ? "var(--text)" : toHex(stops[0]);
    return ` style="--brand-grad:${gradient(stops)};--brand-button:${gradient(buttonStops(stops, text))};` +
      `--brand-accent:${accent};--brand-on:${toHex(text)}"`;
  }
  /** A style attribute for a platform with its own colours, otherwise "". */
  function style(brand) {
    const colors = COLORS.get(brand);
    return colors ? paint(colors.map(channels)) : "";
  }
  /** The same, but every card gets a colour: its brand's, else its category's. */
  function cardStyle(platform, url, category) {
    const own = style(key(platform, url));
    if (own) return own;
    const hue = channels(CATEGORIES.get(String(category || "")) || OTHER);
    return paint([hue, darker(hue, 0.24)], textOn([hue]));
  }

  /** Two letters, because one collides constantly ("Kick" and "Kaggle"). */
  function initials(platform) {
    const words = String(platform || "").replace(/[^\p{L}\p{N} ]/gu, "").split(" ").filter(Boolean);
    const letters = words.length > 1 ? [...words[0]][0] + [...words[1]][0] : [...(words[0] || "?")].slice(0, 2).join("");
    return letters.toUpperCase();
  }
  /** What fills the ring until a profile picture loads, or when there is none. */
  function face(platform, url) {
    const brand = key(platform, url);
    return MARKS.has(brand)
      ? `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="/assets/img/platforms.svg#${brand}"/></svg>`
      : initials(platform);
  }

  scope.MyReconBrand = Object.freeze({ key, style, cardStyle, face, initials });
})(window);
