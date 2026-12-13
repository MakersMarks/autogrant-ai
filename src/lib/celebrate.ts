/**
 * A short confetti burst for a real finish, such as a founder marking an
 * application submitted. The page owns the moment; this only draws it. Nothing
 * is stored, and a visitor who asks for less motion sees none.
 */
export function burstConfetti(): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  const lessMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (lessMotion) return;

  const colors = ["#fcd34d", "#2dd4bf", "#0f766e", "#f59e0b", "#ffffff"];
  const layer = document.createElement("div");
  layer.className = "ag-confetti-layer";
  layer.setAttribute("aria-hidden", "true");

  for (let index = 0; index < 64; index += 1) {
    const piece = document.createElement("span");
    piece.className = "ag-confetti-piece";
    piece.style.setProperty("--ag-x", `${((Math.random() - 0.5) * 88).toFixed(1)}vw`);
    piece.style.setProperty("--ag-lift", `${-Math.round(90 + Math.random() * 180)}px`);
    piece.style.setProperty("--ag-fall", `${Math.round(200 + Math.random() * 320)}px`);
    piece.style.setProperty("--ag-spin", `${Math.round((Math.random() - 0.5) * 900)}deg`);
    piece.style.setProperty("--ag-delay", `${Math.round(Math.random() * 180)}ms`);
    piece.style.setProperty("--ag-color", colors[index % colors.length] ?? "#fcd34d");
    layer.appendChild(piece);
  }

  document.body.appendChild(layer);
  window.setTimeout(() => layer.remove(), 2600);
}
