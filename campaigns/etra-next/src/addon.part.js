
/* icons (lucide paths, drawn as inline SVG) */
const ICONS = {
  link: '<path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><path d="M8 12h8"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  chart: '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
}
function icon(name, size, color = '#fff', sw = 2) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`
}
function sparkle(ctx, x, y, R, a, rot = 0) {
  if (a <= 0 || R <= 0) return
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = Math.min(1, a)
  const g = ctx.createLinearGradient(0, -R, 0, R); g.addColorStop(0, '#fff'); g.addColorStop(1, '#D9C4F5')
  ctx.fillStyle = g; ctx.beginPath()
  for (let i = 0; i < 4; i++) { const an = i * Math.PI / 2; ctx.lineTo(Math.cos(an) * R, Math.sin(an) * R); ctx.lineTo(Math.cos(an + Math.PI / 4) * R * .28, Math.sin(an + Math.PI / 4) * R * .28) }
  ctx.closePath(); ctx.fill(); ctx.restore()
}

