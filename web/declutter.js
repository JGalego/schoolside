// Pins that would hide one another are nudged apart on the screen; each then keeps a stem back
// to where it really is. Plain arithmetic on screen positions, so the tests can run it under Node.

const GOLDEN = 2.399963; // radians: spreads pins that sit on exactly the same spot

/**
 * How far to move each pin, `{ dx, dy }` in pixels, so that none covers another's number.
 *
 *   points  [{ x, y, r, weight }]  where each pin is on screen and its radius; `weight` is how
 *                                  readily it gives way, and a pin of weight 0 stays put
 *   gap     pixels to leave between two pins
 *   reach   the furthest a pin may be moved from where it belongs
 */
export function spread(points, { gap = 1, reach = 44, rounds = 60 } = {}) {
  const at = points.map((p) => ({ x: p.x, y: p.y }));
  for (let round = 0; round < rounds; round += 1) {
    let moved = false;
    for (let i = 0; i < points.length; i += 1) {
      for (let j = i + 1; j < points.length; j += 1) {
        const give = points[i].weight + points[j].weight;
        const need = points[i].r + points[j].r + gap;
        const dx = at[j].x - at[i].x;
        const dy = at[j].y - at[i].y;
        const apart = Math.hypot(dx, dy);
        if (!give || apart >= need - 0.5) continue;
        const [ux, uy] = apart > 0.01 ? [dx / apart, dy / apart] : [Math.cos(j * GOLDEN), Math.sin(j * GOLDEN)];
        const push = need - apart;
        at[i].x -= (ux * push * points[i].weight) / give;
        at[i].y -= (uy * push * points[i].weight) / give;
        at[j].x += (ux * push * points[j].weight) / give;
        at[j].y += (uy * push * points[j].weight) / give;
        moved = true;
      }
    }
    // However crowded it is, no pin strays further than `reach` from its place.
    points.forEach((p, i) => {
      const far = Math.hypot(at[i].x - p.x, at[i].y - p.y);
      if (far <= reach) return;
      at[i].x = p.x + ((at[i].x - p.x) * reach) / far;
      at[i].y = p.y + ((at[i].y - p.y) * reach) / far;
    });
    if (!moved) break;
  }
  return points.map((p, i) => ({ dx: Math.round(at[i].x - p.x) || 0, dy: Math.round(at[i].y - p.y) || 0 }));
}
