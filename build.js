const fs = require("fs");
const js = fs.readFileSync("dist/main.js", "utf8");
const tpl = fs.readFileSync("template.html", "utf8");
const out = tpl.replace("<!--SCRIPT-->", `<script>\n${js}\n</script>`);
fs.writeFileSync("index.html", out);
console.log("wrote index.html");
