/**
 * The pieces of the studio's small drawings of a post (the "+" menu's blocks, the templates'
 * cards): lines of text and photos, in the current colour. No hooks: server pages draw them too.
 */

/** A line of text in a drawing. */
export const line = (x: number, y: number, width: number, height = 3) => (
  <rect x={x} y={y} width={width} height={height} rx={height / 2} fill="currentColor" />
);

/** A photo in a drawing: a frame with a hill and a sun. */
export const picture = (x: number, y: number, width: number, height: number) => (
  <g>
    <rect
      x={x}
      y={y}
      width={width}
      height={height}
      rx={3}
      fill="currentColor"
      fillOpacity={0.12}
      stroke="currentColor"
      strokeOpacity={0.45}
    />
    <path
      d={`M${x + 2} ${y + height - 3} l${width * 0.3} -${height * 0.4} l${width * 0.2} ${height * 0.22} l${width * 0.15} -${height * 0.14} L${x + width - 2} ${y + height - 3} Z`}
      fill="currentColor"
      fillOpacity={0.45}
    />
    <circle
      cx={x + width * 0.72}
      cy={y + height * 0.3}
      r={Math.min(width, height) * 0.09}
      fill="currentColor"
      fillOpacity={0.45}
    />
  </g>
);
