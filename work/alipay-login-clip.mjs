// 从页面元素候选里挑出最可能是支付宝登录二维码的那一块，供 page.screenshot({ clip }) 裁剪。
// 纯函数，无浏览器依赖，便于单元测试。
const MIN_CANDIDATE_SIDE = 60;
const HINT_PATTERN = /qr|qrcode|qr-code|qrcodeimg|扫码|二维码|login-qr|loginqr/i;

export function isQrHint(text) {
  if (typeof text !== "string" || !text) return false;
  return HINT_PATTERN.test(text);
}

function toFiniteNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function normalizeClipRect(rect, viewport = {}) {
  const vw = Math.max(1, toFiniteNumber(viewport.width, 0) || 1);
  const vh = Math.max(1, toFiniteNumber(viewport.height, 0) || 1);
  const x = Math.max(0, Math.round(toFiniteNumber(rect.x, 0)));
  const y = Math.max(0, Math.round(toFiniteNumber(rect.y, 0)));
  const right = Math.min(vw, Math.round(toFiniteNumber(rect.x, 0) + toFiniteNumber(rect.width, 0)));
  const bottom = Math.min(vh, Math.round(toFiniteNumber(rect.y, 0) + toFiniteNumber(rect.height, 0)));
  const width = Math.max(1, right - x);
  const height = Math.max(1, bottom - y);
  return { x, y, width, height };
}

function expandClip(rect, padding, viewport) {
  return normalizeClipRect({
    x: rect.x - padding,
    y: rect.y - padding,
    width: rect.width + padding * 2,
    height: rect.height + padding * 2,
  }, viewport);
}

function scoreCandidate(candidate, viewport) {
  const vw = Math.max(1, toFiniteNumber(viewport.width, 1));
  const vh = Math.max(1, toFiniteNumber(viewport.height, 1));
  const w = toFiniteNumber(candidate.width, 0);
  const h = toFiniteNumber(candidate.height, 0);
  const side = Math.max(w, h);
  const shortSide = Math.min(w, h);
  const squareness = side > 0 ? shortSide / side : 0;
  const centerX = toFiniteNumber(candidate.x, 0) + w / 2;
  const centerY = toFiniteNumber(candidate.y, 0) + h / 2;

  let score = 0;
  if (candidate.hint === true) score += 100;
  if (squareness >= 0.92) score += 45;
  else if (squareness >= 0.8) score += 20;
  else if (squareness >= 0.6) score += 6;
  if (side >= 140 && side <= 620) score += 30;
  else if (side >= 100) score += 12;
  else if (side > 620) score -= 8;
  if (Math.abs(centerX - vw / 2) <= vw * 0.22) score += 18;
  if (Math.abs(centerY - vh / 2) <= vh * 0.3) score += 12;
  if (String(candidate.tag || "").toLowerCase() === "iframe") {
    score += w * h >= vw * vh * 0.08 ? 26 : 8;
  }
  return score;
}

function candidateArea(candidate) {
  return toFiniteNumber(candidate.width, 0) * toFiniteNumber(candidate.height, 0);
}

// 提示命中时优先选更小的那个（外层容器通常比二维码本身大很多）。
function preferTighterHint(scored) {
  const hinted = scored.filter((item) => item.candidate.hint === true && item.score >= 100);
  if (hinted.length < 2) return null;
  const tight = hinted
    .filter((item) => {
      const side = Math.max(item.candidate.width, item.candidate.height);
      return side >= 120 && side <= 640;
    })
    .sort((a, b) => candidateArea(a.candidate) - candidateArea(b.candidate));
  return tight.length ? tight[0] : null;
}

export function pickAlipayQrClip(candidates = [], viewport = {}) {
  const vw = Math.max(1, toFiniteNumber(viewport.width, 1));
  const vh = Math.max(1, toFiniteNumber(viewport.height, 1));
  const scored = [];
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    if (!candidate || typeof candidate !== "object") continue;
    const w = toFiniteNumber(candidate.width, 0);
    const h = toFiniteNumber(candidate.height, 0);
    if (w < MIN_CANDIDATE_SIDE || h < MIN_CANDIDATE_SIDE) continue;
    const x = toFiniteNumber(candidate.x, 0);
    const y = toFiniteNumber(candidate.y, 0);
    if (x + w <= 0 || y + h <= 0 || x >= vw || y >= vh) continue;
    scored.push({ candidate, score: scoreCandidate(candidate, viewport) });
  }

  scored.sort((a, b) => b.score - a.score);
  const best = preferTighterHint(scored) || scored[0] || null;

  if (best && best.score >= 40) {
    return {
      ...expandClip({
        x: toFiniteNumber(best.candidate.x, 0),
        y: toFiniteNumber(best.candidate.y, 0),
        width: toFiniteNumber(best.candidate.width, 0),
        height: toFiniteNumber(best.candidate.height, 0),
      }, 20, viewport),
      reason: best.candidate.hint === true ? "hinted-element" : "square-element",
      score: best.score,
    };
  }

  // 兜底：取视口中间的正方形区域，登录卡片一般都在中间。
  const side = Math.round(Math.min(vw, vh) * 0.62);
  return {
    ...normalizeClipRect({
      x: Math.round(vw / 2 - side / 2),
      y: Math.round(vh / 2 - side / 2),
      width: side,
      height: side,
    }, viewport),
    reason: "viewport-center",
    score: best ? best.score : 0,
  };
}
