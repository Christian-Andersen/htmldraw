type ShapeType = "pen" | "rect" | "diamond" | "ellipse" | "line" | "arrow" | "text";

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
  fontSize?: number;
  stroke: string;
  fill: string;
  width: number;
  opacity: number;
  angle: number;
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

let tool: ShapeType | "select" | "hand" | "eraser" = "select";
let strokeColor = "#e5e5e5";
let fillColor = "transparent";
let strokeWidth = 2;
let opacity = 1;
let gridSize = 20;
let gridSnap = false;
let drawing: Shape | null = null;
let selected: string[] = [];
let panning = false;
let panStartScreen = { x: 0, y: 0 };
let panStartV = { x: 0, y: 0 };
let spaceDown = false;
let isDragging = false;
let dragLast = { x: 0, y: 0 };
let selecting = false;
let selectStart = { x: 0, y: 0 };
let selectRect = { x: 0, y: 0, w: 0, h: 0 };
let resizing = false;
let resizeHandle = "";
let resizeStart: {
  cx: number;
  cy: number;
  l: number;
  r: number;
  t: number;
  b: number;
  angle: number;
} | null = null;
let resizePointerStart = { x: 0, y: 0 };
let rotating = false;
let rotateStartAngle = 0;
let rotateCenter = { x: 0, y: 0 };
let rotatePointerStart = { x: 0, y: 0 };
let erasing = false;
let editingId: string | null = null;
let editEl: HTMLTextAreaElement | null = null;

const MIN_SIZE = 8;
const HANDLE_WORLD = 6;
const HIT_TOL = 10;

function uid() {
  return Math.random().toString(36).slice(2);
}

function snap(v: number) {
  return gridSnap ? Math.round(v / gridSize) * gridSize : v;
}

function pushHistory() {
  const serialized = JSON.stringify(scene);
  hist.splice(hIdx + 1);
  hist.push(serialized);
  if (hist.length > 100) hist.shift();
  hIdx = hist.length - 1;
}

function undo() {
  if (hIdx > 0) {
    hIdx--;
    scene = JSON.parse(hist[hIdx]);
    selected = [];
    render();
    save();
  }
}
function redo() {
  if (hIdx < hist.length - 1) {
    hIdx++;
    scene = JSON.parse(hist[hIdx]);
    selected = [];
    render();
    save();
  }
}

function s2w(p: Point) {
  return { x: p.x / scene.scale + scene.vx, y: p.y / scene.scale + scene.vy };
}

function resizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  canvas.style.width = window.innerWidth + "px";
  canvas.style.height = window.innerHeight + "px";
  ctx.setTransform(
    scene.scale,
    0,
    0,
    scene.scale,
    -scene.vx * scene.scale,
    -scene.vy * scene.scale,
  );
  render();
  updateZoomLabel();
}

function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  ctx.save();
  ctx.setTransform(
    scene.scale,
    0,
    0,
    scene.scale,
    -scene.vx * scene.scale,
    -scene.vy * scene.scale,
  );
  if (gridSnap) {
    drawGrid();
  }
  for (const s of scene.shapes) drawShape(s);
  if (drawing) drawShape(drawing);
  if (selected.length) {
    for (const id of selected) {
      const s = scene.shapes.find((sh) => sh.id === id);
      if (s) drawSelection(s);
    }
  }
  if (selecting) drawMarquee();
  ctx.restore();
}

function drawGrid() {
  ctx.strokeStyle = "#333";
  ctx.lineWidth = 1 / scene.scale;
  ctx.beginPath();
  const startX = Math.floor(scene.vx / gridSize) * gridSize;
  const endX = startX + window.innerWidth / scene.scale + gridSize;
  const startY = Math.floor(scene.vy / gridSize) * gridSize;
  const endY = startY + window.innerHeight / scene.scale + gridSize;
  for (let x = startX; x <= endX; x += gridSize) {
    ctx.moveTo(x, startY);
    ctx.lineTo(x, endY);
  }
  for (let y = startY; y <= endY; y += gridSize) {
    ctx.moveTo(startX, y);
    ctx.lineTo(endX, y);
  }
  ctx.stroke();
}

function drawPen(s: Shape) {
  if (!s.points || s.points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(s.points[0].x, s.points[0].y);
  for (let i = 1; i < s.points.length; i++) ctx.lineTo(s.points[i].x, s.points[i].y);
  ctx.stroke();
}

function wrapText(
  c: CanvasRenderingContext2D,
  text: string,
  fontSize: number,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  c.font = `${fontSize}px sans-serif`;
  for (const word of words) {
    if (!word) continue;
    const test = current ? current + " " + word : word;
    if (c.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function fitTextSize(
  c: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  maxH: number,
  minSize = 8,
  maxSize = 96,
): number {
  let lo = minSize,
    hi = maxSize,
    best = minSize;
  while (lo <= hi) {
    const mid = ((lo + hi) / 2) | 0;
    const lines = wrapText(c, text, mid, maxW);
    const totalH = lines.length * mid * 1.25;
    if (totalH <= maxH) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

function drawText(c: CanvasRenderingContext2D, s: Shape) {
  const text = s.text || "";
  if (!text) return;
  c.fillStyle = s.stroke;
  c.textAlign = "center";
  c.textBaseline = "middle";
  const maxW = Math.max(20, Math.abs(s.w) - 10);
  const maxH = Math.max(20, Math.abs(s.h) - 10);
  if (maxW <= 0 || maxH <= 0) return;

  let fs = s.fontSize;
  let lines: string[];
  if (fs) {
    lines = wrapText(c, text, fs, maxW);
  } else {
    fs = fitTextSize(c, text, maxW, maxH, 8, Math.max(12, s.width * 6));
    lines = wrapText(c, text, fs, maxW);
  }

  const lineH = fs * 1.25;
  const totalH = lines.length * lineH;
  const startY = -totalH / 2 + lineH / 2;

  for (let i = 0; i < lines.length; i++) {
    c.fillText(lines[i], 0, startY + i * lineH);
  }
}

function drawArrowHead(x: number, y: number, a: number, width: number) {
  const len = Math.max(6, width * 3 + 4);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - len * Math.cos(a - 0.35), y - len * Math.sin(a - 0.35));
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - len * Math.cos(a + 0.35), y - len * Math.sin(a + 0.35));
  ctx.stroke();
}

function drawShape(s: Shape) {
  ctx.globalAlpha = s.opacity;
  ctx.strokeStyle = s.stroke;
  ctx.fillStyle = s.fill;
  ctx.lineWidth = s.width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (s.type === "pen") {
    drawPen(s);
  } else {
    const cx = s.x + s.w / 2;
    const cy = s.y + s.h / 2;
    ctx.save();
    ctx.translate(cx, cy);
    if (s.angle) ctx.rotate(s.angle);
    const hw = Math.abs(s.w) / 2;
    const hh = Math.abs(s.h) / 2;
    if (s.type === "rect") {
      if (s.fill !== "transparent") ctx.fillRect(-hw, -hh, Math.abs(s.w), Math.abs(s.h));
      ctx.strokeRect(-hw, -hh, Math.abs(s.w), Math.abs(s.h));
    } else if (s.type === "diamond") {
      ctx.beginPath();
      ctx.moveTo(0, -hh);
      ctx.lineTo(hw, 0);
      ctx.lineTo(0, hh);
      ctx.lineTo(-hw, 0);
      ctx.closePath();
      if (s.fill !== "transparent") ctx.fill();
      ctx.stroke();
    } else if (s.type === "ellipse") {
      ctx.beginPath();
      ctx.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
      if (s.fill !== "transparent") ctx.fill();
      ctx.stroke();
    } else if (s.type === "line" || s.type === "arrow") {
      ctx.beginPath();
      ctx.moveTo(-hw, -hh);
      ctx.lineTo(hw, hh);
      ctx.stroke();
      if (s.type === "arrow") {
        const a = Math.atan2(s.h, s.w);
        drawArrowHead(hw, hh, a, s.width);
      }
    } else if (s.type === "text") {
      // text shape: no outline, text drawn below
    }
    if (s.text) {
      drawText(ctx, s);
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function drawSelection(s: Shape) {
  const cx = s.x + s.w / 2;
  const cy = s.y + s.h / 2;
  const hw = Math.abs(s.w) / 2;
  const hh = Math.abs(s.h) / 2;
  const scale = scene.scale;
  const handle = HANDLE_WORLD / scale;
  const rotDist = hh + 12;

  ctx.save();
  ctx.translate(cx, cy);
  if (s.angle) ctx.rotate(s.angle);

  ctx.strokeStyle = "#4a90d9";
  ctx.lineWidth = 1 / scale;
  ctx.setLineDash([4 / scale, 4 / scale]);
  ctx.strokeRect(-hw, -hh, Math.abs(s.w), Math.abs(s.h));
  ctx.setLineDash([]);

  ctx.fillStyle = "#4a90d9";
  const handles: { id: string; x: number; y: number }[] = [
    { id: "nw", x: -hw, y: -hh },
    { id: "n", x: 0, y: -hh },
    { id: "ne", x: hw, y: -hh },
    { id: "e", x: hw, y: 0 },
    { id: "se", x: hw, y: hh },
    { id: "s", x: 0, y: hh },
    { id: "sw", x: -hw, y: hh },
    { id: "w", x: -hw, y: 0 },
  ];
  for (const h of handles) {
    ctx.fillRect(h.x - handle / 2, h.y - handle / 2, handle, handle);
  }

  ctx.beginPath();
  ctx.arc(0, -rotDist, 5 / scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, -hh);
  ctx.lineTo(0, -rotDist);
  ctx.stroke();

  ctx.restore();
}

function localDelta(dx: number, dy: number, angle: number) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: dx * c + dy * s, y: -dx * s + dy * c };
}

function hitTest(p: Point): Shape | null {
  const tol = HIT_TOL;
  for (let i = scene.shapes.length - 1; i >= 0; i--) {
    const s = scene.shapes[i];
    if (s.type === "pen") {
      if (!s.points) continue;
      let prev = s.points[0];
      for (let i2 = 1; i2 < s.points.length; i2++) {
        const cur = s.points[i2];
        if (ptSegDist(p, prev, cur) < tol) return s;
        prev = cur;
      }
    } else if (s.type === "text") {
      const w = Math.max(100, (s.text?.length || 0) * s.width * 3.5 + 20);
      if (p.x >= s.x - 4 && p.x <= s.x + w && p.y >= s.y - 24 && p.y <= s.y + 4) return s;
    } else {
      const cx = s.x + s.w / 2;
      const cy = s.y + s.h / 2;
      const dx = p.x - cx;
      const dy = p.y - cy;
      const a = s.angle;
      const lx = dx * Math.cos(a) + dy * Math.sin(a);
      const ly = -dx * Math.sin(a) + dy * Math.cos(a);
      if (Math.abs(lx) <= Math.abs(s.w) / 2 + tol && Math.abs(ly) <= Math.abs(s.h) / 2 + tol)
        return s;
    }
  }
  return null;
}

function ptSegDist(p: Point, a: Point, b: Point) {
  const l2 = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  if (l2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)));
}

function shapeBounds(s: Shape): { x: number; y: number; w: number; h: number } {
  if (s.type === "pen" && s.points) {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const p of s.points) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
  const x = Math.min(s.x, s.x + s.w);
  const y = Math.min(s.y, s.y + s.h);
  return { x, y, w: Math.abs(s.w), h: Math.abs(s.h) };
}

function rectsIntersect(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
) {
  return !(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y);
}

function shapesInRect(rect: { x: number; y: number; w: number; h: number }) {
  return scene.shapes.filter((s) => rectsIntersect(shapeBounds(s), rect));
}

function drawMarquee() {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = "#4a90d9";
  ctx.lineWidth = 1 / scene.scale;
  ctx.setLineDash([4 / scene.scale, 4 / scene.scale]);
  ctx.fillStyle = "rgba(74, 144, 213, 0.15)";
  const x1 = (selectRect.x - scene.vx) * scene.scale;
  const y1 = (selectRect.y - scene.vy) * scene.scale;
  const x2 = (selectRect.x + selectRect.w - scene.vx) * scene.scale;
  const y2 = (selectRect.y + selectRect.h - scene.vy) * scene.scale;
  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);
  ctx.fillRect(left, top, w, h);
  ctx.strokeRect(left, top, w, h);
  ctx.setLineDash([]);
  ctx.restore();
}

function getSelectionHandles(s: Shape): { id: string; x: number; y: number }[] {
  const cx = s.x + s.w / 2;
  const cy = s.y + s.h / 2;
  const a = s.angle;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const hw = Math.abs(s.w) / 2;
  const hh = Math.abs(s.h) / 2;
  const local: { id: string; x: number; y: number }[] = [
    { id: "nw", x: -hw, y: -hh },
    { id: "n", x: 0, y: -hh },
    { id: "ne", x: hw, y: -hh },
    { id: "e", x: hw, y: 0 },
    { id: "se", x: hw, y: hh },
    { id: "s", x: 0, y: hh },
    { id: "sw", x: -hw, y: hh },
    { id: "w", x: -hw, y: 0 },
  ];
  return local.map((h) => ({
    id: h.id,
    x: cx + h.x * c - h.y * sn,
    y: cy + h.x * sn + h.y * c,
  }));
}

function getRotationHandle(s: Shape): Point {
  const cx = s.x + s.w / 2;
  const cy = s.y + s.h / 2;
  const a = s.angle;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const hh = Math.abs(s.h) / 2;
  return { x: cx - hh * sn, y: cy + hh * c };
}

canvas.addEventListener("pointerdown", (e) => {
  const rect = canvas.getBoundingClientRect();
  const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  const wpt = s2w(pt);
  if (spaceDown || e.button === 1 || tool === "hand") {
    panning = true;
    panStartScreen = { x: e.clientX, y: e.clientY };
    panStartV = { x: scene.vx, y: scene.vy };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (tool === "eraser") {
    erasing = true;
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (tool === "select" && selected.length > 0) {
    const s = scene.shapes.find((sh) => sh.id === selected[0])!;
    const rot = getRotationHandle(s);
    if (Math.hypot(wpt.x - rot.x, wpt.y - rot.y) < HIT_TOL + 4 / scene.scale) {
      rotating = true;
      rotateCenter = { x: s.x + s.w / 2, y: s.y + s.h / 2 };
      rotateStartAngle = s.angle;
      rotatePointerStart = wpt;
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    const handles = getSelectionHandles(s);
    for (const handle of handles) {
      if (Math.hypot(wpt.x - handle.x, wpt.y - handle.y) < HIT_TOL + 4 / scene.scale) {
        resizing = true;
        resizeHandle = handle.id;
        const cx = s.x + s.w / 2;
        const cy = s.y + s.h / 2;
        const a = s.angle;
        const hw = Math.abs(s.w) / 2;
        const hh = Math.abs(s.h) / 2;
        const localLeft = -hw;
        const localRight = hw;
        const localTop = -hh;
        const localBottom = hh;
        const centerLocal = { x: (localRight + localLeft) / 2, y: (localBottom + localTop) / 2 };
        const centerWorld = {
          x: cx + centerLocal.x * Math.cos(a) - centerLocal.y * Math.sin(a),
          y: cy + centerLocal.x * Math.sin(a) + centerLocal.y * Math.cos(a),
        };
        resizeStart = {
          cx: centerWorld.x,
          cy: centerWorld.y,
          l: localLeft,
          r: localRight,
          t: localTop,
          b: localBottom,
          angle: a,
        };
        resizePointerStart = wpt;
        canvas.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (selected.length === 1) {
      isDragging = true;
      dragLast = { x: wpt.x, y: wpt.y };
      render();
      return;
    }
  }
  if (tool === "select") {
    const h = hitTest(wpt);
    if (h && selected.length === 1 && selected[0] === h.id) {
      const s = scene.shapes.find((sh) => sh.id === h.id)!;
      const rot = getRotationHandle(s);
      if (Math.hypot(wpt.x - rot.x, wpt.y - rot.y) < HIT_TOL + 4 / scene.scale) {
        rotating = true;
        rotateCenter = { x: s.x + s.w / 2, y: s.y + s.h / 2 };
        rotateStartAngle = s.angle;
        rotatePointerStart = wpt;
        canvas.setPointerCapture(e.pointerId);
        return;
      }
      const handles = getSelectionHandles(s);
      for (const handle of handles) {
        if (Math.hypot(wpt.x - handle.x, wpt.y - handle.y) < HIT_TOL + 4 / scene.scale) {
          resizing = true;
          resizeHandle = handle.id;
          const cx = s.x + s.w / 2;
          const cy = s.y + s.h / 2;
          const a = s.angle;
          const hw = Math.abs(s.w) / 2;
          const hh = Math.abs(s.h) / 2;
          const localLeft = -hw;
          const localRight = hw;
          const localTop = -hh;
          const localBottom = hh;
          const centerLocal = { x: (localRight + localLeft) / 2, y: (localBottom + localTop) / 2 };
          const centerWorld = {
            x: cx + centerLocal.x * Math.cos(a) - centerLocal.y * Math.sin(a),
            y: cy + centerLocal.x * Math.sin(a) + centerLocal.y * Math.cos(a),
          };
          resizeStart = {
            cx: centerWorld.x,
            cy: centerWorld.y,
            l: localLeft,
            r: localRight,
            t: localTop,
            b: localBottom,
            angle: a,
          };
          resizePointerStart = wpt;
          canvas.setPointerCapture(e.pointerId);
          return;
        }
      }
      isDragging = true;
      dragLast = { x: wpt.x, y: wpt.y };
      render();
      return;
    }
    if (h) {
      selected = [h.id];
      isDragging = true;
      dragLast = { x: wpt.x, y: wpt.y };
      render();
      return;
    }
    selecting = true;
    selectStart = wpt;
    selectRect = { x: wpt.x, y: wpt.y, w: 0, h: 0 };
    selected = [];
    render();
    return;
  }
  const id = uid();
  const base = { id, stroke: strokeColor, fill: fillColor, width: strokeWidth, opacity, angle: 0 };
  if (tool === "pen") {
    drawing = { ...base, type: "pen", x: wpt.x, y: wpt.y, w: 0, h: 0, points: [wpt] };
  } else if (tool === "rect") {
    drawing = { ...base, type: "rect", x: wpt.x, y: wpt.y, w: 0, h: 0 };
  } else if (tool === "diamond") {
    drawing = { ...base, type: "diamond", x: wpt.x, y: wpt.y, w: 0, h: 0 };
  } else if (tool === "ellipse") {
    drawing = { ...base, type: "ellipse", x: wpt.x, y: wpt.y, w: 0, h: 0 };
  } else if (tool === "line") {
    drawing = { ...base, type: "line", x: wpt.x, y: wpt.y, w: 0, h: 0 };
  } else if (tool === "arrow") {
    drawing = { ...base, type: "arrow", x: wpt.x, y: wpt.y, w: 0, h: 0 };
  } else if (tool === "text") {
    const t = prompt("Text:");
    if (t) {
      scene.shapes.push({
        ...base,
        type: "text",
        x: wpt.x - 80,
        y: wpt.y - 30,
        w: 160,
        h: 60,
        text: t,
      });
      selected = [id];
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
    const dX = e.clientX - panStartScreen.x;
    const dY = e.clientY - panStartScreen.y;
    scene.vx = panStartV.x - dX / scene.scale;
    scene.vy = panStartV.y - dY / scene.scale;
    render();
    return;
  }
  const wpt = s2w(pt);
  if (tool === "eraser" && erasing) {
    const h = hitTest(wpt);
    if (h) {
      scene.shapes = scene.shapes.filter((s) => s.id !== h.id);
      selected = selected.filter((id) => id !== h.id);
      pushHistory();
      save();
      render();
    }
    return;
  }
  if (rotating) {
    const a0 = Math.atan2(
      rotatePointerStart.y - rotateCenter.y,
      rotatePointerStart.x - rotateCenter.x,
    );
    const a1 = Math.atan2(wpt.y - rotateCenter.y, wpt.x - rotateCenter.x);
    const s = scene.shapes.find((sh) => sh.id === selected[0])!;
    s.angle = rotateStartAngle + (a1 - a0);
    render();
    return;
  }
  if (resizing && resizeStart && selected.length > 0) {
    const s = scene.shapes.find((sh) => sh.id === selected[0])!;
    const d = { x: wpt.x - resizePointerStart.x, y: wpt.y - resizePointerStart.y };
    const ld = localDelta(d.x, d.y, resizeStart.angle);
    let { l, r, t, b } = resizeStart;
    const snX = s.w < 0 ? -1 : 1;
    const snY = s.h < 0 ? -1 : 1;
    switch (resizeHandle) {
      case "nw":
        l += ld.x;
        t += ld.y;
        break;
      case "n":
        t += ld.y;
        break;
      case "ne":
        r += ld.x;
        t += ld.y;
        break;
      case "e":
        r += ld.x;
        break;
      case "se":
        r += ld.x;
        b += ld.y;
        break;
      case "s":
        b += ld.y;
        break;
      case "sw":
        l += ld.x;
        b += ld.y;
        break;
      case "w":
        l += ld.x;
        break;
    }
    let dw = r - l;
    let dh = b - t;
    if (snX * dw < MIN_SIZE) r = l + snX * MIN_SIZE;
    if (snY * dh < MIN_SIZE) b = t + snY * MIN_SIZE;
    dw = r - l;
    dh = b - t;
    const c = Math.cos(resizeStart.angle);
    const sn = Math.sin(resizeStart.angle);
    const cl = (r + l) / 2;
    const ct = (b + t) / 2;
    s.x = resizeStart.cx + cl * c - ct * sn - (snX * dw) / 2;
    s.y = resizeStart.cy + cl * sn + ct * c - (snY * dh) / 2;
    s.w = snX * dw;
    s.h = snY * dh;
    if (gridSnap) {
      s.x = snap(s.x);
      s.y = snap(s.y);
    }
    render();
    return;
  }
  if (selecting) {
    selectRect = {
      x: selectStart.x,
      y: selectStart.y,
      w: wpt.x - selectStart.x,
      h: wpt.y - selectStart.y,
    };
    render();
    return;
  }
  if (isDragging && selected.length > 0) {
    const deltaX = wpt.x - dragLast.x;
    const deltaY = wpt.y - dragLast.y;
    for (const id of selected) {
      const s = scene.shapes.find((sh) => sh.id === id);
      if (s) {
        s.x += deltaX;
        s.y += deltaY;
        if (gridSnap) {
          s.x = snap(s.x);
          s.y = snap(s.y);
        }
      }
    }
    dragLast = { x: wpt.x, y: wpt.y };
    render();
    return;
  }
  if (!drawing) return;
  if (drawing.type === "pen") {
    drawing.points!.push(wpt);
  } else {
    drawing.w = wpt.x - drawing.x;
    drawing.h = wpt.y - drawing.y;
    if (gridSnap) {
      drawing.w = snap(drawing.w);
      drawing.h = snap(drawing.h);
    }
  }
  render();
});

canvas.addEventListener("pointerup", (_e) => {
  if (panning) {
    panning = false;
    save();
    return;
  }
  if (tool === "eraser") {
    erasing = false;
    return;
  }
  if (rotating) {
    rotating = false;
    pushHistory();
    save();
    render();
    return;
  }
  if (resizing) {
    resizing = false;
    resizeStart = null;
    pushHistory();
    save();
    render();
    return;
  }
  if (isDragging) {
    isDragging = false;
    dragLast = { x: 0, y: 0 };
    pushHistory();
    save();
    render();
    return;
  }
  if (selecting) {
    selecting = false;
    selected = shapesInRect(selectRect).map((s) => s.id);
    render();
    return;
  }
  if (drawing) {
    scene.shapes.push(drawing);
    selected = [drawing.id];
    if (!lockTool) {
      tool = "select";
      const btn = toolButtons["select"];
      if (btn) setActiveToolBtn(btn);
    }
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
    const next = Math.min(10, Math.max(0.1, scene.scale * factor));
    scene.vx = wpt.x - pt.x / next;
    scene.vy = wpt.y - pt.y / next;
    scene.scale = next;
    render();
    save();
    updateZoomLabel();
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
      return;
    }
    if (e.key === "y") {
      e.preventDefault();
      redo();
      return;
    }
    if (e.key === "c") {
      e.preventDefault();
      const s = selected.length ? scene.shapes.find((sh) => sh.id === selected[0]) : null;
      if (s) navigator.clipboard.writeText(JSON.stringify(s));
      return;
    }
    if (e.key === "v") {
      e.preventDefault();
      navigator.clipboard.readText().then((txt) => {
        try {
          const s = JSON.parse(txt) as Shape;
          const copy = { ...s, id: uid(), x: s.x + 15, y: s.y + 15 };
          scene.shapes.push(copy);
          selected = [copy.id];
          pushHistory();
          save();
          render();
        } catch {}
      });
      return;
    }
    if (e.key === "d") {
      e.preventDefault();
      duplicate();
      return;
    }
    if (e.key === "=" || e.key === "+") {
      e.preventDefault();
      zoomAt(1.1);
      return;
    }
    if (e.key === "-") {
      e.preventDefault();
      zoomAt(0.9);
      return;
    }
    return;
  }
  if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (editingId) {
      stopTextEdit(true);
      e.preventDefault();
      return;
    }
    if (selected.length === 1) {
      const s = scene.shapes.find((sh) => sh.id === selected[0]);
      if (s) {
        if (s.type === "text") {
          startTextEdit(selected[0]);
        } else if (!s.text) {
          s.text = "";
          startTextEdit(selected[0]);
        } else {
          startTextEdit(selected[0]);
        }
        e.preventDefault();
        return;
      }
    }
  }
  if (e.key === "Escape") {
    if (editingId) {
      stopTextEdit(false);
      e.preventDefault();
      return;
    }
  }
  if (e.key === "Delete" || e.key === "Backspace") {
    if (selected.length) {
      scene.shapes = scene.shapes.filter((s) => !selected.includes(s.id));
      selected = [];
      pushHistory();
      save();
      render();
    }
    return;
  }
  const map: Record<string, ShapeType | "select" | "hand"> = {
    v: "select",
    p: "pen",
    r: "rect",
    q: "diamond",
    o: "ellipse",
    a: "arrow",
    l: "line",
    t: "text",
    h: "hand",
  };
  const m = map[e.key.toLowerCase()];
  if (m) {
    tool = m;
    const btn = toolButtons[tool as string];
    if (btn) setActiveToolBtn(btn);
  }
});

window.addEventListener("keyup", (e) => {
  if (e.code === "Space") spaceDown = false;
});

window.addEventListener("pointerdown", (e) => {
  if (editingId && editEl && !editEl.contains(e.target as Node)) {
    stopTextEdit(true);
  }
});

function duplicate() {
  if (!selected.length) return;
  const s = scene.shapes.find((sh) => sh.id === selected[0]);
  if (!s) return;
  const copy = { ...s, id: uid(), x: s.x + 15, y: s.y + 15 };
  scene.shapes.push(copy);
  selected = [copy.id];
  pushHistory();
  save();
  render();
}

function zoomAt(factor: number) {
  const cx = window.innerWidth / 2;
  const cy = window.innerHeight / 2;
  const wpt = s2w({ x: cx, y: cy });
  const next = Math.min(10, Math.max(0.1, scene.scale * factor));
  scene.vx = wpt.x - cx / next;
  scene.vy = wpt.y - cy / next;
  scene.scale = next;
  render();
  save();
  updateZoomLabel();
}

function zoomFit() {
  if (scene.shapes.length === 0) {
    scene.scale = 1;
    scene.vx = 0;
    scene.vy = 0;
    render();
    save();
    updateZoomLabel();
    return;
  }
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
      minX = Math.min(minX, s.x, s.x + s.w);
      minY = Math.min(minY, s.y, s.y + s.h);
      maxX = Math.max(maxX, s.x, s.x + s.w);
      maxY = Math.max(maxY, s.y, s.y + s.h);
    }
  }
  const pad = 60;
  const w = maxX - minX + pad * 2;
  const h = maxY - minY + pad * 2;
  const scale = Math.min(
    2,
    Math.max(0.1, Math.min(window.innerWidth / w, window.innerHeight / h) * 0.85),
  );
  scene.scale = Math.min(10, Math.max(0.1, scale));
  scene.vx = (minX + maxX) / 2 - window.innerWidth / (2 * scene.scale);
  scene.vy = (minY + maxY) / 2 - window.innerHeight / (2 * scene.scale);
  render();
  save();
  updateZoomLabel();
}

function updateZoomLabel() {
  const el = document.getElementById("zoomlbl");
  if (el) el.textContent = `${Math.round(scene.scale * 100)}%`;
}

function startTextEdit(id: string) {
  const s = scene.shapes.find((sh) => sh.id === id);
  if (!s) return;
  editingId = id;
  const el = document.createElement("textarea");
  editEl = el;
  el.value = s.text || "";
  const left = Math.min(s.x, s.x + s.w);
  const top = Math.min(s.y, s.y + s.h);
  const width = Math.abs(s.w);
  const height = Math.abs(s.h);
  el.style.position = "fixed";
  el.style.left = (left - scene.vx) * scene.scale + "px";
  el.style.top = (top - scene.vy) * scene.scale + "px";
  el.style.width = Math.max(60, width * scene.scale) + "px";
  el.style.height = Math.max(40, height * scene.scale) + "px";
  el.style.transform = "none";
  el.style.fontSize = Math.max(10, (s.fontSize || Math.max(12, s.width * 6)) * scene.scale) + "px";
  el.style.fontFamily = "system-ui, sans-serif";
  el.style.color = s.stroke;
  el.style.background = "rgba(18, 18, 18, 0.85)";
  el.style.border = "1px solid #4a90d9";
  el.style.outline = "none";
  el.style.resize = "none";
  el.style.overflow = "auto";
  el.style.zIndex = "50";
  el.style.padding = "4px";
  el.style.boxSizing = "border-box";
  el.style.lineHeight = "1.25";
  document.body.appendChild(el);
  el.focus();
  el.setSelectionRange(el.value.length, el.value.length);
  render();
}

function stopTextEdit(confirm: boolean) {
  if (!editingId) return;
  const s = scene.shapes.find((sh) => sh.id === editingId);
  if (s && confirm && editEl) {
    s.text = editEl.value;
    const maxW = Math.max(20, Math.abs(s.w) - 10);
    const maxH = Math.max(20, Math.abs(s.h) - 10);
    if (maxW > 0 && maxH > 0 && s.text) {
      s.fontSize = fitTextSize(ctx, s.text, maxW, maxH, 8, Math.max(12, s.width * 6));
    }
  }
  editingId = null;
  if (editEl) {
    editEl.remove();
    editEl = null;
  }
  pushHistory();
  save();
  render();
}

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
  exportToCanvas("image/png", "drawing.png");
}

function exportSVG() {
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
      minX = Math.min(minX, s.x, s.x + s.w);
      minY = Math.min(minY, s.y, s.y + s.h);
      maxX = Math.max(maxX, s.x, s.x + s.w);
      maxY = Math.max(maxY, s.y, s.y + s.h);
    }
  }
  const pad = 20;
  const w = maxX - minX + pad * 2;
  const h = maxY - minY + pad * 2;
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${minX - pad} ${minY - pad} ${w} ${h}">`,
  );
  for (const s of scene.shapes) {
    const op = s.opacity;
    const stroke = s.stroke;
    const fill = s.fill === "transparent" ? "none" : s.fill;
    const wd = s.width;
    const cx = s.x + s.w / 2;
    const cy = s.y + s.h / 2;
    if (s.type === "pen" && s.points && s.points.length >= 2) {
      const pts = s.points.map((p) => `${p.x},${p.y}`).join(" ");
      parts.push(
        `<polyline points="${pts}" fill="none" stroke="${stroke}" stroke-width="${wd}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>`,
      );
    } else if (s.type === "rect") {
      parts.push(
        `<rect x="${s.x}" y="${s.y}" width="${Math.abs(s.w)}" height="${Math.abs(s.h)}" fill="${fill}" stroke="${stroke}" stroke-width="${wd}" opacity="${op}"/>`,
      );
    } else if (s.type === "diamond") {
      parts.push(
        `<polygon points="${cx},${s.y - Math.abs(s.h) / 2} ${s.x + Math.abs(s.w) / 2},${cy} ${cx},${s.y + Math.abs(s.h) / 2} ${s.x - Math.abs(s.w) / 2},${cy}" fill="${fill}" stroke="${stroke}" stroke-width="${wd}" opacity="${op}"/>`,
      );
    } else if (s.type === "ellipse") {
      parts.push(
        `<ellipse cx="${cx}" cy="${cy}" rx="${Math.abs(s.w) / 2}" ry="${Math.abs(s.h) / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${wd}" opacity="${op}"/>`,
      );
    } else if (s.type === "line" || s.type === "arrow") {
      parts.push(
        `<line x1="${s.x}" y1="${s.y}" x2="${s.x + s.w}" y2="${s.y + s.h}" fill="none" stroke="${stroke}" stroke-width="${wd}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>`,
      );
    } else if (s.type === "text" || s.text) {
      const text = s.text || "";
      if (!text) continue;
      const maxW = Math.max(20, Math.abs(s.w) - 10);
      const maxH = Math.max(20, Math.abs(s.h) - 10);
      if (maxW <= 0 || maxH <= 0) continue;
      const fs = s.fontSize || fitTextSize(ctx, text, maxW, maxH, 8, Math.max(12, s.width * 6));
      const lines = wrapText(ctx, text, fs, maxW);
      const lineH = fs * 1.25;
      const totalH = lines.length * lineH;
      const tcx = s.x + s.w / 2;
      const tcy = s.y + s.h / 2;
      const startY = -totalH / 2 + lineH / 2;
      const rot = s.angle ? ` rotate(${(s.angle * 180) / Math.PI} ${tcx} ${tcy})` : "";
      parts.push(
        `<text transform="translate(${tcx},${tcy})${rot}" font-size="${fs}" fill="${stroke}" opacity="${op}" text-anchor="middle" dominant-baseline="middle">`,
      );
      for (let i = 0; i < lines.length; i++) {
        parts.push(`<tspan x="0" y="${startY + i * lineH}">${escapeXml(lines[i])}</tspan>`);
      }
      parts.push("</text>");
    }
  }
  parts.push("</svg>");
  const svg = parts.join("\n");
  const blob = new Blob([svg], { type: "image/svg+xml" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "drawing.svg";
  a.click();
  URL.revokeObjectURL(a.href);
}

function exportToCanvas(type: string, name: string) {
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
      minX = Math.min(minX, s.x, s.x + s.w);
      minY = Math.min(minY, s.y, s.y + s.h);
      maxX = Math.max(maxX, s.x, s.x + s.w);
      maxY = Math.max(maxY, s.y, s.y + s.h);
    }
  }
  const pad = 20;
  const w = Math.max(1, maxX - minX + pad * 2);
  const h = Math.max(1, maxY - minY + pad * 2);
  const oc = document.createElement("canvas");
  oc.width = w;
  oc.height = h;
  const octx = oc.getContext("2d")!;
  octx.translate(-minX + pad, -minY + pad);
  octx.clearRect(0, 0, w, h);
  for (const s of scene.shapes) drawShapeTo(octx, s);
  oc.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  });
}

function drawShapeTo(octx: CanvasRenderingContext2D, s: Shape) {
  octx.globalAlpha = s.opacity;
  octx.strokeStyle = s.stroke;
  octx.fillStyle = s.fill;
  octx.lineWidth = s.width;
  octx.lineCap = "round";
  octx.lineJoin = "round";
  if (s.type === "pen") {
    if (!s.points || s.points.length < 2) return;
    octx.beginPath();
    octx.moveTo(s.points[0].x, s.points[0].y);
    for (let i = 1; i < s.points.length; i++) octx.lineTo(s.points[i].x, s.points[i].y);
    octx.stroke();
  } else {
    const cx = s.x + s.w / 2;
    const cy = s.y + s.h / 2;
    octx.save();
    octx.translate(cx, cy);
    if (s.angle) octx.rotate(s.angle);
    const hw = Math.abs(s.w) / 2;
    const hh = Math.abs(s.h) / 2;
    if (s.type === "rect") {
      if (s.fill !== "transparent") octx.fillRect(-hw, -hh, Math.abs(s.w), Math.abs(s.h));
      octx.strokeRect(-hw, -hh, Math.abs(s.w), Math.abs(s.h));
    } else if (s.type === "diamond") {
      octx.beginPath();
      octx.moveTo(0, -hh);
      octx.lineTo(hw, 0);
      octx.lineTo(0, hh);
      octx.lineTo(-hw, 0);
      octx.closePath();
      if (s.fill !== "transparent") octx.fill();
      octx.stroke();
    } else if (s.type === "ellipse") {
      octx.beginPath();
      octx.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
      if (s.fill !== "transparent") octx.fill();
      octx.stroke();
    } else if (s.type === "line" || s.type === "arrow") {
      octx.beginPath();
      octx.moveTo(-hw, -hh);
      octx.lineTo(hw, hh);
      octx.stroke();
      if (s.type === "arrow") {
        const a = Math.atan2(s.h, s.w);
        const len = Math.max(6, s.width * 3 + 4);
        octx.beginPath();
        octx.moveTo(hw, hh);
        octx.lineTo(hw - len * Math.cos(a - 0.35), hh - len * Math.sin(a - 0.35));
        octx.stroke();
        octx.beginPath();
        octx.moveTo(hw, hh);
        octx.lineTo(hw - len * Math.cos(a + 0.35), hh - len * Math.sin(a + 0.35));
        octx.stroke();
      }
    } else if (s.type === "text") {
      // text shape: no outline, text drawn below
    }
    if (s.text) {
      drawText(octx, s);
    }
    octx.restore();
  }
  octx.globalAlpha = 1;
}

function exportScene() {
  const data = JSON.stringify(scene, null, 2);
  const blob = new Blob([data], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "htmldraw-scene.json";
  a.click();
  URL.revokeObjectURL(a.href);
}

function importScene(file: File) {
  const reader = new FileReader();
  reader.addEventListener("load", () => {
    try {
      const raw = reader.result as string;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.shapes)) throw new Error("bad scene");
      scene = parsed as Scene;
      hist.length = 0;
      hIdx = -1;
      pushHistory();
      selected = [];
      save();
      render();
      resizeCanvas();
    } catch {
      alert("Failed to import scene");
    }
  });
  reader.readAsText(file);
}

function escapeXml(str: string) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// UI wiring
const tbLeft = document.getElementById("tb-left")!;
const tbCenter = document.getElementById("tb-center")!;
const tbRight = document.getElementById("tb-right")!;
const bottomLeftBar = document.getElementById("bottomleft")!;
const ICONS: Record<string, string> = {
  lock: `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="#E5E7EB" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10V6a3 3 0 0 1 3-3h2a3 3 0 0 1 3 3v4"/><rect x="5" y="10" width="10" height="7" rx="2"/><path d="M10 14V16"/></svg>`,
  hand: `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="#E5E7EB" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 16V10M10 16V9M12 16V11"/><path d="M8 10S10 6 12 6C14 6 16 8 16 10V16H8Z"/></svg>`,
  select: `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="#E5E7EB" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 14V6H8"/><path d="M8 6L4 10M8 6L12 10"/></svg>`,
  rect: `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="#E5E7EB" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="12" height="12" rx="2"/></svg>`,
  diamond: `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="#E5E7EB" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2L18 10L10 18L2 10Z"/></svg>`,
  ellipse: `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="#E5E7EB" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="8"/></svg>`,
  arrow: `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="#E5E7EB" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16L14 8"/><path d="M14 8L12 12M14 8L10 10"/></svg>`,
  line: `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="#E5E7EB" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16L14 4"/></svg>`,
  pen: `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="#E5E7EB" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16L14 8L17 5M14 8L16 10M6 16L4 18"/></svg>`,
  text: `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="#E5E7EB" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><text x="10" y="14" text-anchor="middle" font-size="16" font-weight="600" font-family="system-ui, sans-serif">T</text></svg>`,
  eraser: `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="#E5E7EB" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16L12 8L14 6L6 14Z"/><path d="M5 15L11 9"/></svg>`,
};

const toolsDef = [
  { key: "lock", icon: "lock", shortcut: "", tool: null },
  { key: "hand", icon: "hand", shortcut: "H", tool: "hand" },
  { key: "select", icon: "select", shortcut: "V", tool: "select" },
  { key: "rect", icon: "rect", shortcut: "R", tool: "rect" },
  { key: "diamond", icon: "diamond", shortcut: "Q", tool: "diamond" },
  { key: "ellipse", icon: "ellipse", shortcut: "O", tool: "ellipse" },
  { key: "arrow", icon: "arrow", shortcut: "A", tool: "arrow" },
  { key: "line", icon: "line", shortcut: "L", tool: "line" },
  { key: "pen", icon: "pen", shortcut: "P", tool: "pen" },
  { key: "text", icon: "text", shortcut: "T", tool: "text" },
  { key: "eraser", icon: "eraser", shortcut: "E", tool: "eraser" },
];
let lockTool = false;
let activeToolBtn: HTMLButtonElement | null = null;
const toolButtons: Record<string, HTMLButtonElement> = {};

function setActiveToolBtn(b: HTMLButtonElement | null) {
  if (activeToolBtn) {
    activeToolBtn.style.background = "";
    activeToolBtn.style.borderColor = "";
    const svg = activeToolBtn.querySelector("svg");
    if (svg) svg.setAttribute("stroke", "#E5E7EB");
  }
  activeToolBtn = b;
  if (b) {
    b.style.background = "#4a5568";
    b.style.borderColor = "#4a5568";
    const svg = b.querySelector("svg");
    if (svg) svg.setAttribute("stroke", "#ffffff");
  }
}

function makeBtn(def: { key: string; icon: string; shortcut: string; tool: string | null }) {
  const b = document.createElement("button");
  b.innerHTML =
    ICONS[def.key] +
    `<span style="position:absolute;bottom:2px;right:4px;font-size:9px;opacity:.6">${def.shortcut}</span>`;
  b.style.position = "relative";
  b.style.width = "36px";
  b.style.height = "36px";
  b.style.display = "flex";
  b.style.alignItems = "center";
  b.style.justifyContent = "center";
  b.style.padding = "0";
  b.addEventListener("click", () => {
    if (def.key === "lock") {
      lockTool = !lockTool;
      const svg = b.querySelector("svg")!;
      svg.setAttribute("stroke", lockTool ? "#ffffff" : "#E5E7EB");
      return;
    }
    tool = def.tool as ShapeType | "select" | "hand" | "eraser";
    selected = [];
    if (activeToolBtn) activeToolBtn.style.background = "";
    activeToolBtn = b;
    b.style.background = "#4a5568";
    render();
  });
  if (def.tool) toolButtons[def.key] = b;
  return b;
}

const lockBtn = makeBtn(toolsDef[0]);
tbCenter.appendChild(lockBtn);
const div1 = document.createElement("div");
div1.style.cssText = "width:1px;height:24px;background:#444;margin:0 4px;";
tbCenter.appendChild(div1);
for (let i = 1; i < 3; i++) tbCenter.appendChild(makeBtn(toolsDef[i]));
for (let i = 3; i < toolsDef.length - 1; i++) tbCenter.appendChild(makeBtn(toolsDef[i]));
const div2 = document.createElement("div");
div2.style.cssText = "width:1px;height:24px;background:#444;margin:0 4px;";
tbCenter.appendChild(div2);
tbCenter.appendChild(makeBtn(toolsDef[toolsDef.length - 1]));
setActiveToolBtn(toolButtons["select"]);

const addSwatchRow = (
  label: string,
  swatches: string[],
  handler: (c: string) => void,
  active: string,
) => {
  const box = document.createElement("div");
  box.style.cssText = "display:flex;gap:2px;align-items:center;";
  const lb = document.createElement("span");
  lb.textContent = label;
  lb.style.cssText = "font-size:11px;color:#888;margin-right:6px;white-space:nowrap;";
  box.appendChild(lb);
  for (const c of swatches) {
    const b = document.createElement("button");
    b.className = "colorbtn";
    b.style.background = c;
    if (c === active) b.style.boxShadow = "inset 0 0 0 2px #fff";
    b.title = c;
    b.addEventListener("click", () => handler(c));
    box.appendChild(b);
  }
  return box;
};

tbLeft.appendChild(
  addSwatchRow(
    "Stroke:",
    ["#e5e5e5", "#e03131", "#2f9e44", "#1971c2", "#f08c00", "#9c36b5"],
    (c) => {
      strokeColor = c;
    },
    strokeColor,
  ),
);
tbLeft.appendChild(
  addSwatchRow(
    "Fill:",
    ["transparent", "#e5e5e5", "#e03131", "#2f9e44", "#1971c2", "#f08c00", "#9c36b5"],
    (c) => {
      fillColor = c;
    },
    fillColor,
  ),
);

// Stroke width slider on the left bar
const widthRow = document.createElement("div");
widthRow.style.cssText = "display:flex;flex-direction:column;gap:4px;";
const widthLab = document.createElement("div");
widthLab.textContent = `Stroke width: ${strokeWidth}`;
widthLab.style.cssText = "font-size:11px;color:#aaa;";
const widthIn = document.createElement("input");
widthIn.type = "range";
widthIn.min = "1";
widthIn.max = "40";
widthIn.value = String(strokeWidth);
widthIn.style.width = "120px";
widthIn.addEventListener("input", () => {
  strokeWidth = parseInt(widthIn.value, 10);
  widthLab.textContent = `Stroke width: ${strokeWidth}`;
});
widthRow.appendChild(widthLab);
widthRow.appendChild(widthIn);
tbLeft.appendChild(widthRow);

const gridBtn = document.createElement("button");
gridBtn.textContent = "Toggle Grid";
gridBtn.addEventListener("click", () => {
  gridSnap = !gridSnap;
  gridBtn.style.background = gridSnap ? "#4a5568" : "";
  render();
});
tbRight.appendChild(gridBtn);

const zoomIn = document.createElement("button");
zoomIn.textContent = "Zoom +";
zoomIn.addEventListener("click", () => zoomAt(1.25));
bottomLeftBar.appendChild(zoomIn);
const zoomOut = document.createElement("button");
zoomOut.textContent = "Zoom −";
zoomOut.addEventListener("click", () => zoomAt(0.8));
bottomLeftBar.appendChild(zoomOut);
const zoomFitBtn = document.createElement("button");
zoomFitBtn.textContent = "Fit";
zoomFitBtn.addEventListener("click", zoomFit);
bottomLeftBar.appendChild(zoomFitBtn);

const exportPngBtn = document.createElement("button");
exportPngBtn.textContent = "Save PNG";
exportPngBtn.addEventListener("click", exportPNG);
tbRight.appendChild(exportPngBtn);

const exportSvgBtn = document.createElement("button");
exportSvgBtn.textContent = "Save SVG";
exportSvgBtn.addEventListener("click", exportSVG);
tbRight.appendChild(exportSvgBtn);

const exportJsonBtn = document.createElement("button");
exportJsonBtn.textContent = "Save JSON";
exportJsonBtn.addEventListener("click", exportScene);
tbRight.appendChild(exportJsonBtn);

const importInput = document.createElement("input");
importInput.type = "file";
importInput.accept = ".json";
importInput.style.display = "none";
importInput.addEventListener("change", (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) importScene(f);
});
const importJsonBtn = document.createElement("button");
importJsonBtn.textContent = "Load JSON";
importJsonBtn.addEventListener("click", () => importInput.click());
tbRight.appendChild(importJsonBtn);
tbRight.appendChild(importInput);

const clearBtn = document.createElement("button");
clearBtn.textContent = "Clear";
clearBtn.addEventListener("click", () => {
  if (!confirm("Clear canvas?")) return;
  scene.shapes = [];
  scene.scale = 1;
  scene.vx = 0;
  scene.vy = 0;
  selected = [];
  pushHistory();
  save();
  render();
  updateZoomLabel();
});
tbRight.appendChild(clearBtn);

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
