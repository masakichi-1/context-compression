import type { PhotoFrame } from '../../racing/PhotoFinish';

export const W = 640;
export const H = 260;
const SCALE = 36; // px per metre: 6 m behind the winner fill the picture

/** The 判定写真: the horses at the moment the winner's nose reaches the line, seen from the stands, in black and white. */
export function drawPhoto(g: CanvasRenderingContext2D, f: PhotoFrame): void {
  const line = W - 120;
  g.fillStyle = '#1b1b1b';
  g.fillRect(0, 0, W, H);
  // the track and the rails
  g.fillStyle = '#3a3a3a';
  g.fillRect(0, 70, W, H - 70);
  g.fillStyle = '#d8d8d8';
  g.fillRect(0, 66, W, 4);
  // the finish post and the line across the track
  g.fillStyle = '#f2f2f2';
  g.fillRect(line - 2, 20, 4, H - 20);
  g.fillRect(line - 10, 14, 20, 8);
  // horses: the outer lanes far from the camera (higher in the picture), the inner ones close (lower)
  const rows = [...f.entries].sort((a, b) => b.lane - a.lane);
  const rowH = (H - 90) / Math.max(rows.length, 1);
  rows.forEach((e, i) => {
    const y = 82 + i * rowH + rowH * 0.5;
    const nose = line - e.behind * SCALE;
    const body = 78;
    const shade = e.place === 1 ? 255 : 215 - e.place * 12;
    g.fillStyle = `rgb(${shade},${shade},${shade})`;
    g.beginPath();
    g.ellipse(nose - 70, y, body / 2, 13, 0, 0, Math.PI * 2); // body
    g.fill();
    g.beginPath();
    g.moveTo(nose - 38, y - 8); // neck and head, reaching to the nose
    g.lineTo(nose - 2, y - 2);
    g.lineTo(nose, y + 6);
    g.lineTo(nose - 30, y + 8);
    g.closePath();
    g.fill();
    g.fillStyle = '#111';
    g.font = 'bold 13px sans-serif';
    g.textAlign = 'center';
    g.fillText(String(e.gate), nose - 70, y + 4);
    g.fillStyle = e.external ? '#ffd24d' : '#bbb';
    g.textAlign = 'left';
    g.font = '11px sans-serif';
    g.fillText(`${e.place}着`, Math.max(4, nose - 118), y - 15);
  });
}
