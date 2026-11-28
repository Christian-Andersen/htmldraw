type ShapeType = "pen" | "rect" | "ellipse" | "line" | "text";

interface Point {
  x: number;
  y: number;
}

interface Shape {
  id: string;
  type: ShapeType;
  x: number;
  y: number;
  w: number;
  h: number;
  points?: Point[];
  text?: string;
  stroke: string;
  fill: string;
  width: number;
  opacity: number;
}

interface Scene {
  shapes: Shape[];
  vx: number;
  vy: number;
  scale: number;
}

let scene: Scene = { shapes: [], vx: 0, vy: 0, scale: 1 };
const hist: string[] = [];
let hIdx = -1;

const canvas = document.getElementById("c") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;

let tool: ShapeType | "select" = "pen";
let strokeColor = "#e5e5e5";
let fillColor = "transparent";
let strokeWidth = 2;
let drawing: Shape | null = null;
let selected: string | null = null;
let panning = false;
let panStart = { x: 0, y: 0 };
let spaceDown = false;
let isDragging = false;
let dragOffset = { x: 0, y: 0 };

function uid() {
  return Math.random().toString(36).slice(2);
}

function pushHistory() {
  const snap = JSON.stringify(scene);
  hist.splice(hIdx + 1);
  hist.push(snap);
  if (hist.length > 100) hist.shift();
  hIdx = hist.length - 1;
}

function undo() {
  if (hIdx > 0) {
    hIdx--;
    scene = JSON.parse(hist[hIdx]);
  }
}
function redo() {
  if (hIdx < hist.length - 1) {
    hIdx++;
    scene = JSON.parse(hist[hIdx]);
  }
}

function s2w(p: Point) {
  return { x: (p.x - scene.vx) / scene.scale, y: (p.y - scene.vy) / scene.scale };
}

function resizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  canvas.style.width = window.innerWidth + "px";
  canvas.style.height = window.innerHeight + "px";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  render();
}

function render() {
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  ctx.save();
  ctx.translate(scene.vx, scene.vy);
  ctx.scale(scene.scale, scene.scale);
  for (const s of scene.shapes) drawShape(s);
  if (drawing) drawShape(drawing);
  ctx.restore();
  if (selected) {
    const s = scene.shapes.find((sh) => sh.id === selected);
    if (s) drawSelection(s);
  }
}

function drawShape(s: Shape) {
  ctx.globalAlpha = s.opacity;
  ctx.strokeStyle = s.stroke;
  ctx.fillStyle = s.fill;
  ctx.lineWidth = s.width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (s.type === "pen") {
    if (!s.points || s.points.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(s.points[0].x, s.points[0].y);
    for (let i = 1; i < s.points.length; i++) ctx.lineTo(s.points[i].x, s.points[i].y);
    ctx.stroke();
  } else if (s.type === "rect") {
    if (s.fill !== "transparent") ctx.fillRect(s.x, s.y, s.w, s.h);
    ctx.strokeRect(s.x, s.y, s.w, s.h);
  } else if (s.type === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(
      s.x + s.w / 2,
      s.y + s.h / 2,
      Math.abs(s.w) / 2,
      Math.abs(s.h) / 2,
      0,
      0,
      Math.PI * 2,
    );
    if (s.fill !== "transparent") ctx.fill();
    ctx.stroke();
  } else if (s.type === "line") {
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(s.x + s.w, s.y + s.h);
    ctx.stroke();
  } else if (s.type === "text") {
    ctx.font = `${Math.max(12, s.width * 6)}px sans-serif`;
    ctx.fillStyle = s.stroke;
    ctx.fillText(s.text || "", s.x, s.y);
  }
  ctx.globalAlpha = 1;
}

function drawSelection(s: Shape) {
  ctx.save();
  ctx.translate(scene.vx, scene.vy);
  ctx.scale(scene.scale, scene.scale);
  ctx.strokeStyle = "#4a90d9";
  ctx.lineWidth = 1 / scene.scale;
  ctx.setLineDash([4 / scene.scale, 4 / scene.scale]);
  ctx.strokeRect(s.x - 4, s.y - 4, s.w + 8, s.h + 8);
  ctx.setLineDash([]);
  ctx.restore();
}

function hitTest(p: Point): Shape | null {
  for (let i = scene.shapes.length - 1; i >= 0; i--) {
    const s = scene.shapes[i];
    if (s.type === "pen") {
      if (s.points && s.points.some((pt) => Math.hypot(pt.x - p.x, pt.y - p.y) < 8 / scene.scale))
        return s;
    } else if (s.type === "text") {
      if (p.x >= s.x && p.x <= s.x + 100 && p.y >= s.y - 20 && p.y <= s.y) return s;
    } else {
      const x = Math.min(s.x, s.x + s.w),
        y = Math.min(s.y, s.y + s.h);
      const w = Math.abs(s.w),
        h = Math.abs(s.h);
      if (p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h) return s;
    }
  }
  return null;
}

canvas.addEventListener("pointerdown", (e) => {
  const rect = canvas.getBoundingClientRect();
  const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  const wpt = s2w(pt);
  if (spaceDown || e.button === 1) {
    panning = true;
    panStart = { x: e.clientX - scene.vx, y: e.clientY - scene.vy };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (tool === "select") {
    const h = hitTest(wpt);
    selected = h ? h.id : null;
    if (h) {
      isDragging = true;
      dragOffset = { x: wpt.x - h.x, y: wpt.y - h.y };
    }
    render();
    return;
  }
  const id = uid();
  if (tool === "pen")
    drawing = {
      id,
      type: "pen",
      x: wpt.x,
      y: wpt.y,
      w: 0,
      h: 0,
      points: [wpt],
      stroke: strokeColor,
      fill: fillColor,
      width: strokeWidth,
      opacity: 1,
    };
  else if (tool === "rect")
    drawing = {
      id,
      type: "rect",
      x: wpt.x,
      y: wpt.y,
      w: 0,
      h: 0,
      stroke: strokeColor,
      fill: fillColor,
      width: strokeWidth,
      opacity: 1,
    };
  else if (tool === "ellipse")
    drawing = {
      id,
      type: "ellipse",
      x: wpt.x,
      y: wpt.y,
      w: 0,
      h: 0,
      stroke: strokeColor,
      fill: fillColor,
      width: strokeWidth,
      opacity: 1,
    };
  else if (tool === "line")
    drawing = {
      id,
      type: "line",
      x: wpt.x,
      y: wpt.y,
      w: 0,
      h: 0,
      stroke: strokeColor,
      fill: fillColor,
      width: strokeWidth,
      opacity: 1,
    };
  else if (tool === "text") {
    const t = prompt("Text:");
    if (t) {
      scene.shapes.push({
        id,
        type: "text",
        x: wpt.x,
        y: wpt.y,
        w: 0,
        h: 0,
        text: t,
        stroke: strokeColor,
        fill: fillColor,
        width: strokeWidth,
        opacity: 1,
      });
      pushHistory();
      save();
    }
    render();
    return;
  }
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener("pointermove", (e) => {
  const rect = canvas.getBoundingClientRect();
  const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  if (panning) {
    scene.vx = e.clientX - panStart.x;
    scene.vy = e.clientY - panStart.y;
    render();
    return;
  }
  const wpt = s2w(pt);
  if (isDragging && selected) {
    const s = scene.shapes.find((sh) => sh.id === selected)!;
    s.x = wpt.x - dragOffset.x;
    s.y = wpt.y - dragOffset.y;
    render();
    return;
  }
  if (!drawing) return;
  if (drawing.type === "pen") {
    drawing.points!.push(wpt);
  } else {
    drawing.w = wpt.x - drawing.x;
    drawing.h = wpt.y - drawing.y;
  }
  render();
});

canvas.addEventListener("pointerup", (_e) => {
  if (panning) {
    panning = false;
    save();
    return;
  }
  if (isDragging) {
    isDragging = false;
    pushHistory();
    save();
    render();
    return;
  }
  if (drawing) {
    scene.shapes.push(drawing);
    selected = drawing.id;
    if (!lockTool) tool = "select";
    drawing = null;
    pushHistory();
    save();
    render();
  }
});

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const wpt = s2w(pt);
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    scene.scale = Math.min(10, Math.max(0.1, scene.scale * factor));
    scene.vx = pt.x - wpt.x * scene.scale;
    scene.vy = pt.y - wpt.y * scene.scale;
    render();
    save();
  },
  { passive: false },
);

window.addEventListener("keydown", (e) => {
  if (e.code === "Space") {
    spaceDown = true;
    e.preventDefault();
    return;
  }
  if (e.ctrlKey || e.metaKey) {
    if (e.key === "z") {
      e.preventDefault();
      undo();
      render();
      save();
    }
    if (e.key === "y") {
      e.preventDefault();
      redo();
      render();
      save();
    }
    return;
  }
  if (e.key === "Delete" || e.key === "Backspace") {
    if (selected) {
      scene.shapes = scene.shapes.filter((s) => s.id !== selected);
      selected = null;
      pushHistory();
      save();
      render();
    }
  }
  const map: Record<string, ShapeType | "select"> = {
    v: "select",
    p: "pen",
    r: "rect",
    o: "ellipse",
    l: "line",
    t: "text",
  };
  if (map[e.key.toLowerCase()]) {
    tool = map[e.key.toLowerCase()];
    const btn = toolButtons[tool];
    if (btn) setActiveToolBtn(btn);
  }
});

window.addEventListener("keyup", (e) => {
  if (e.code === "Space") spaceDown = false;
});

function save() {
  try {
    localStorage.setItem("htmldraw:scene", JSON.stringify(scene));
  } catch {}
}

function load() {
  try {
    const raw = localStorage.getItem("htmldraw:scene");
    if (raw) scene = JSON.parse(raw);
  } catch {
    scene = { shapes: [], vx: 0, vy: 0, scale: 1 };
  }
  pushHistory();
}

function exportPNG() {
  if (scene.shapes.length === 0) return;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const s of scene.shapes) {
    if (s.type === "pen" && s.points) {
      for (const p of s.points) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
    } else {
      minX = Math.min(minX, s.x);
      minY = Math.min(minY, s.y);
      maxX = Math.max(maxX, s.x + s.w);
      maxY = Math.max(maxY, s.y + s.h);
    }
  }
  const pad = 20;
  const w = maxX - minX + pad * 2,
    h = maxY - minY + pad * 2;
  const oc = document.createElement("canvas");
  oc.width = w;
  oc.height = h;
  const octx = oc.getContext("2d")!;
  octx.translate(-minX + pad, -minY + pad);
  // simpler: draw manually
  octx.clearRect(0, 0, w, h);
  for (const s of scene.shapes) {
    octx.globalAlpha = s.opacity;
    octx.strokeStyle = s.stroke;
    octx.fillStyle = s.fill;
    octx.lineWidth = s.width;
    octx.lineCap = "round";
    octx.lineJoin = "round";
    if (s.type === "pen" && s.points && s.points.length >= 2) {
      octx.beginPath();
      octx.moveTo(s.points[0].x - minX + pad, s.points[0].y - minY + pad);
      for (let i = 1; i < s.points.length; i++)
        octx.lineTo(s.points[i].x - minX + pad, s.points[i].y - minY + pad);
      octx.stroke();
    } else if (s.type === "rect") {
      const rx = s.x - minX + pad,
        ry = s.y - minY + pad;
      if (s.fill !== "transparent") octx.fillRect(rx, ry, s.w, s.h);
      octx.strokeRect(rx, ry, s.w, s.h);
    } else if (s.type === "ellipse") {
      const cx = s.x + s.w / 2 - minX + pad,
        cy = s.y + s.h / 2 - minY + pad;
      octx.beginPath();
      octx.ellipse(cx, cy, Math.abs(s.w) / 2, Math.abs(s.h) / 2, 0, 0, Math.PI * 2);
      if (s.fill !== "transparent") octx.fill();
      octx.stroke();
    } else if (s.type === "line") {
      octx.beginPath();
      octx.moveTo(s.x - minX + pad, s.y - minY + pad);
      octx.lineTo(s.x + s.w - minX + pad, s.y + s.h - minY + pad);
      octx.stroke();
    } else if (s.type === "text") {
      octx.font = `${Math.max(12, s.width * 6)}px sans-serif`;
      octx.fillStyle = s.stroke;
      octx.fillText(s.text || "", s.x - minX + pad, s.y - minY + pad);
    }
    octx.globalAlpha = 1;
  }
  oc.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "drawing.png";
    a.click();
    URL.revokeObjectURL(a.href);
  });
}

// UI wiring
const tb = document.getElementById("toolbar")!;
const toolsDef = [
  { key: "lock", icon: "🔓", shortcut: "", tool: null },
  { key: "hand", icon: "✋", shortcut: "H", tool: "hand" },
  { key: "select", icon: "↖", shortcut: "V", tool: "select" },
  { key: "rect", icon: "▭", shortcut: "R", tool: "rect" },
  { key: "diamond", icon: "◊", shortcut: "D", tool: "rect" },
  { key: "ellipse", icon: "○", shortcut: "O", tool: "ellipse" },
  { key: "arrow", icon: "↗", shortcut: "A", tool: "line" },
  { key: "line", icon: "/", shortcut: "L", tool: "line" },
  { key: "pen", icon: "✎", shortcut: "P", tool: "pen" },
  { key: "text", icon: "T", shortcut: "T", tool: "text" },
  { key: "note", icon: "📝", shortcut: "N", tool: "text" },
  { key: "eraser", icon: "⌫", shortcut: "E", tool: "select" },
];
let lockTool = false;
let activeToolBtn: HTMLButtonElement | null = null;
const toolButtons: Record<string, HTMLButtonElement> = {};
function setActiveToolBtn(b: HTMLButtonElement | null) {
  if (activeToolBtn) activeToolBtn.style.background = "";
  activeToolBtn = b;
  if (b) b.style.background = "#4a5568";
}
function makeBtn(def: any) {
  const b = document.createElement("button");
  b.innerHTML = `<span style="font-size:16px">${def.icon}</span><span style="position:absolute;bottom:2px;right:4px;font-size:9px;opacity:.7">${def.shortcut}</span>`;
  b.style.position = "relative";
  b.style.width = "36px";
  b.style.height = "36px";
  b.addEventListener("click", () => {
    if (def.key === "lock") {
      lockTool = !lockTool;
      b.textContent = lockTool ? "🔒" : "🔓";
      return;
    }
    tool = def.tool;
    if (activeToolBtn) activeToolBtn.style.background = "";
    activeToolBtn = b;
    b.style.background = "#4a5568";
  });
  return b;
}
// lock
const lockBtn = makeBtn(toolsDef[0]);
tb.appendChild(lockBtn);
// divider
const div1 = document.createElement("div");
div1.style.cssText = "width:1px;height:24px;background:#444;margin:0 4px;";
tb.appendChild(div1);
// hand/select...
for (let i = 1; i < 3; i++) tb.appendChild(makeBtn(toolsDef[i]));
// divider? no
for (let i = 3; i < toolsDef.length - 1; i++) tb.appendChild(makeBtn(toolsDef[i]));
const div2 = document.createElement("div");
div2.style.cssText = "width:1px;height:24px;background:#444;margin:0 4px;";
tb.appendChild(div2);
tb.appendChild(makeBtn(toolsDef[toolsDef.length - 1]));
// more
const moreBtn = document.createElement("button");
moreBtn.textContent = "⋮";
moreBtn.style.width = "36px";
moreBtn.style.height = "36px";
tb.appendChild(moreBtn);

// color swatches
const colors = ["#e5e5e5", "#e03131", "#2f9e44", "#1971c2", "#f08c00", "#9c36b5"];
for (const c of colors) {
  const b = document.createElement("button");
  b.className = "colorbtn";
  b.style.background = c;
  b.addEventListener("click", () => {
    strokeColor = c;
  });
  tb.appendChild(b);
}
const exportBtn = document.createElement("button");
exportBtn.textContent = "PNG";
exportBtn.addEventListener("click", exportPNG);
tb.appendChild(exportBtn);
const clearBtn = document.createElement("button");
clearBtn.textContent = "Clear";
clearBtn.addEventListener("click", () => {
  if (!confirm("Clear canvas?")) return;
  scene.shapes = [];
  selected = null;
  pushHistory();
  save();
  render();
});
tb.appendChild(clearBtn);

const undob = document.getElementById("undobtn");
const redob = document.getElementById("redobtn");
if (undob)
  undob.addEventListener("click", () => {
    undo();
    render();
    save();
  });
if (redob)
  redob.addEventListener("click", () => {
    redo();
    render();
    save();
  });
window.addEventListener("resize", resizeCanvas);
load();
resizeCanvas();
