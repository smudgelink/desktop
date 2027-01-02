//! The soft style: turns the flat list that `engine/above.js` builds into pixels. It is the same sum as `raster` there, line for line,
//! because a page and the desktop must show the same animal. The test `the_desktop_paints_what_the_page_paints` compares the two with a list from tools/model-sample.mjs.
use tiny_skia::Transform;

const SIZE: usize = 14;
pub const HEAD: usize = 8;
const LIGHT: (f32, f32, f32) = (-0.46, -0.62, 0.635);

#[derive(Clone, Copy, Default)]
struct Cell {
    z: f32,
    n: [f32; 3],
    c: [f32; 3],
    a: f32,
    glow: f32,
    edge: f32,
    group: u32,
}

#[derive(Default)]
pub struct Model {
    cells: Vec<Cell>,
}

/// How many numbers the list takes, or None when it does not add up.
pub fn length(l: &[f64]) -> Option<usize> {
    let n = *l.first()?;
    if !(0.0..=4000.0).contains(&n) {
        return None;
    }
    let len = HEAD + n as usize * SIZE;
    (l.len() >= len && l[..len].iter().all(|v| v.is_finite())).then_some(len)
}

fn rgb(c: f64) -> [f32; 3] {
    let c = c as u32;
    [(c >> 16 & 255) as f32, (c >> 8 & 255) as f32, (c & 255) as f32]
}

impl Model {
    /// px: premultiplied, blue first, `w` by `h` pixels.
    pub fn draw(&mut self, l: &[f64], t: Transform, px: &mut [u8], w: usize, h: usize) {
        let m = [t.sx, t.ky, t.kx, t.sy, t.tx, t.ty];
        let det = m[0] * m[3] - m[1] * m[2];
        if det.abs() < 1e-9 {
            return;
        }
        let (ia, ib, ic, id) = (m[3] / det, -m[1] / det, -m[2] / det, m[0] / det);
        let scale = det.abs().sqrt();
        let bounds = |x0: f32, y0: f32, x1: f32, y1: f32| {
            let c = [(x0, y0), (x1, y0), (x0, y1), (x1, y1)].map(|(x, y)| (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]));
            let f = |v: fn(f32, f32) -> f32, s: f32| c.iter().fold((s, s), |p, q| (v(p.0, q.0), v(p.1, q.1)));
            let (lo, hi) = (f(f32::min, f32::MAX), f(f32::max, f32::MIN));
            let fit = |v: f32, n: usize| v.clamp(0.0, n as f32) as usize;
            [fit((lo.0 - 1.0).floor(), w), fit((lo.1 - 1.0).floor(), h), fit((hi.0 + 1.0).ceil(), w), fit((hi.1 + 1.0).ceil(), h)]
        };
        // Only the part of the picture the animal covers is worked on.
        let f = |i: usize| l[i] as f32;
        let [ox, oy, ex, ey] = bounds(f(1), f(2), f(3), f(4));
        if ex <= ox || ey <= oy {
            return;
        }
        let (cw, ch) = (ex - ox, ey - oy);
        self.cells.clear();
        self.cells.resize(cw * ch, Cell { z: -1e6, ..Cell::default() });
        let edge = f(5);

        for p in l[HEAD..].chunks_exact(SIZE).take(l[0] as usize) {
            let v = |i: usize| p[i] as f32;
            let mark = p[0] != 0.0;
            let (ax, ay, az, ra) = (v(1), v(2), v(3), v(4));
            let (bx, by, bz, rb) = (v(5), v(6), v(7), v(8));
            let col = rgb(p[9]);
            let (k, g, glow) = (v(10).max(0.4), p[11] as u32, v(12));
            let (dx, dy, dz) = (bx - ax, by - ay, bz - az);
            let l2 = dx * dx + dy * dy;
            let l3 = l2 + dz * dz;
            let rm = ra.max(rb) + if mark { 0.0 } else { edge };
            let [x0, y0, x1, y1] = bounds(ax.min(bx) - rm, ay.min(by) - rm, ax.max(bx) + rm, ay.max(by) + rm);
            let most = (az + ra).max(bz + rb) + k;
            // Further than this beside the line, nothing of this part shows.
            let wide = (rm + 0.51 / scale).powi(2) * l2 * 1.0001;
            for yy in y0.max(oy)..y1.min(ey) {
                let row = (yy - oy) * cw;
                let fv = yy as f32 + 0.5 - m[5];
                for xx in x0.max(ox)..x1.min(ex) {
                    let fu = xx as f32 + 0.5 - m[4];
                    let (qx, qy) = (fu * ia + fv * ic - ax, fu * ib + fv * id - ay);
                    let cell = &mut self.cells[row + xx - ox];
                    if mark {
                        if cell.a == 0.0 || cell.group & g == 0 {
                            continue;
                        }
                        let qz = cell.z - az;
                        let t = if l3 > 1e-6 { ((qx * dx + qy * dy + qz * dz) / l3).clamp(0.0, 1.0) } else { 0.0 };
                        let (x, y, z) = (qx - t * dx, qy - t * dy, qz - t * dz);
                        let c = (0.5 + (ra + (rb - ra) * t - (x * x + y * y + z * z).sqrt()) * scale * 0.8).min(1.0);
                        if c > 0.0 {
                            for i in 0..3 {
                                cell.c[i] += (col[i] - cell.c[i]) * c;
                            }
                            cell.glow += (glow - cell.glow) * c;
                        }
                        continue;
                    }
                    if cell.a >= 1.0 && cell.z > most {
                        continue;
                    }
                    let side = qx * dy - qy * dx;
                    if l2 >= 1e-6 && side * side > wide {
                        continue;
                    }
                    let mut t;
                    if l2 < 1e-6 {
                        t = if dz > 0.0 { 1.0 } else { 0.0 };
                    } else {
                        let dot = qx * dx + qy * dy;
                        let e2 = qx * qx + qy * qy - dot * dot / l2;
                        t = (dot / l2).clamp(0.0, 1.0);
                        let rr = ra + (rb - ra) * t;
                        let s = rr * rr - e2;
                        if s > 0.0 {
                            t = ((dot + dz * (s * l2 / (l2 + dz * dz)).sqrt()) / l2).clamp(0.0, 1.0);
                        }
                    }
                    let r = ra + (rb - ra) * t;
                    let (x, y) = (qx - t * dx, qy - t * dy);
                    let d2 = x * x + y * y;
                    let d = d2.sqrt();
                    if edge > 0.0 {
                        cell.edge = cell.edge.max((0.5 + (r + edge - d) * scale).min(1.0));
                    }
                    let c = (0.5 + (r - d) * scale).min(1.0);
                    if c <= 0.0 {
                        continue;
                    }
                    let s = if d < r { (r * r - d2).sqrt() } else { 0.0 };
                    let z = az + t * dz + s;
                    let q = d.max(r);
                    let n = [x / q, y / q, s / q];
                    if cell.a == 0.0 {
                        *cell = Cell { z, n, c: col, a: c, glow, edge: cell.edge, group: g };
                        continue;
                    }
                    let f = (0.5 + 0.5 * (z - cell.z) / k).clamp(0.0, 1.0);
                    if f > 0.0 {
                        let e = f * c;
                        cell.z += (z - cell.z) * e + k * f * (1.0 - f) * c;
                        for i in 0..3 {
                            cell.n[i] += (n[i] - cell.n[i]) * e;
                            cell.c[i] += (col[i] - cell.c[i]) * e;
                        }
                        cell.glow += (glow - cell.glow) * e;
                        if e > 0.5 {
                            cell.group = g;
                        }
                    }
                    cell.a = cell.a.max(c);
                }
            }
        }

        let (sx, sy) = ((-3.2 * scale).round() as i32, (-4.4 * scale).round() as i32);
        let ring = rgb(l[6]);
        let (tip_s, tip_c) = 0.72f32.sin_cos();
        // The pen inside the shape, see `raster` in above.js.
        let pen = if ring[0] + ring[1] + ring[2] > 380.0 { 0.42 } else { 0.8 };
        let far = (edge * scale * 0.62).max(1.0);
        let round = [(1.0f32, 0.0f32), (0.70710677, 0.70710677), (0.0, 1.0), (-0.70710677, 0.70710677), (-1.0, 0.0), (-0.70710677, -0.70710677), (0.0, -1.0), (0.70710677, -0.70710677)].map(|(x, y)| ((x * far).round() as i32, (y * far).round() as i32));
        for yy in 0..ch {
            for xx in 0..cw {
                let cell = self.cells[yy * cw + xx];
                if cell.a == 0.0 {
                    if cell.edge > 0.0 {
                        over(px, w, xx + ox, yy + oy, ring, cell.edge);
                    }
                    continue;
                }
                let len = (cell.n[0] * cell.n[0] + cell.n[1] * cell.n[1] + cell.n[2] * cell.n[2]).sqrt().max(1e-6);
                let [nx, ny, nz] = cell.n.map(|v| v / len);
                let mut t = 0.5 + 0.5 * (nx * LIGHT.0 + ny * LIGHT.1 + nz * LIGHT.2);
                t = t * t * (3.0 - 2.0 * t);
                let (x2, y2) = (xx as i32 + sx, yy as i32 + sy);
                if x2 >= 0 && y2 >= 0 && (x2 as usize) < cw && (y2 as usize) < ch {
                    let k = &self.cells[y2 as usize * cw + x2 as usize];
                    if k.a > 0.0 {
                        let o = (k.z - cell.z - 5.0) / 9.0;
                        if o > 0.0 {
                            t *= 1.0 - 0.38 * o.min(1.0);
                        }
                    }
                }
                let (fx, fy) = ((xx + ox) as f32 + 0.5 - m[4], (yy + oy) as f32 + 0.5 - m[5]);
                let up = -(fx * ib + fy * id) * tip_c + cell.z * tip_s;
                if up < 12.0 {
                    t *= 0.8 + 0.2 * (up.max(0.0) / 12.0);
                }
                let lum = (cell.c[0] * 0.3 + cell.c[1] * 0.59 + cell.c[2] * 0.11) / 255.0;
                let g = cell.glow;
                let lit = (0.58 + 0.4 * t) * (1.0 - g) + g;
                let rim = (1.0 - nz) * (1.0 - nz) * (0.1 + 0.9 * t) * if lum < 0.35 { 62.0 } else { 8.0 } * (1.0 - g);
                let sp = (nx * LIGHT.0 * 0.62 + ny * LIGHT.1 * 0.62 + nz * 0.86).max(0.0).powi(16);
                let shine = sp * if lum < 0.35 { 34.0 } else { 10.0 } * (1.0 - g);
                let cool = (1.0 - t) * 7.0 * (1.0 - g);
                let mut c = [cell.c[0] * lit + rim + shine, cell.c[1] * lit + rim + shine, cell.c[2] * lit + rim + shine + cool];
                if edge > 0.0 {
                    let mut k = 0.0f32;
                    for (rx, ry) in round {
                        let (x3, y3) = (xx as i32 + rx, yy as i32 + ry);
                        if x3 < 0 || y3 < 0 || x3 as usize >= cw || y3 as usize >= ch {
                            continue;
                        }
                        let u = &self.cells[y3 as usize * cw + x3 as usize];
                        if u.a >= 0.5 {
                            k += ((u.z - cell.z + (nx * rx as f32 + ny * ry as f32) / (nz.max(0.02) * scale) - 5.0) / 4.0).clamp(0.0, 1.0);
                        }
                    }
                    if k > 0.0 {
                        let k = (k / 3.0).min(1.0) * pen;
                        for i in 0..3 {
                            c[i] += (ring[i] - c[i]) * k;
                        }
                    }
                }
                let mut a = cell.a;
                if a < 1.0 && cell.edge > a {
                    let f = a / cell.edge;
                    for i in 0..3 {
                        c[i] = ring[i] + (c[i] - ring[i]) * f;
                    }
                    a = cell.edge;
                }
                over(px, w, xx + ox, yy + oy, c, a);
            }
        }
    }
}

fn over(px: &mut [u8], w: usize, x: usize, y: usize, c: [f32; 3], a: f32) {
    let o = (y * w + x) * 4;
    let Some(d) = px.get_mut(o..o + 4) else { return };
    let put = |d: u8, s: f32| (s.clamp(0.0, 255.0) * a + d as f32 * (1.0 - a) + 0.5) as u8;
    d[0] = put(d[0], c[2]);
    d[1] = put(d[1], c[1]);
    d[2] = put(d[2], c[0]);
    d[3] = put(d[3], 255.0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_ball_is_round_lit_from_above_and_blue_first() {
        let l = [1.0, -10.0, -10.0, 10.0, 10.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 20.0, 10.0, 0.0, 0.0, 20.0, 10.0, 0xff8000 as f64, 0.0, 1.0, 0.0, 0.0];
        assert_eq!(length(&l), Some(l.len()));
        let mut px = vec![0u8; 40 * 40 * 4];
        Model::default().draw(&l, Transform::from_translate(20.0, 20.0), &mut px, 40, 40);
        let at = |x: usize, y: usize| px[(y * 40 + x) * 4..][..4].to_vec();
        assert!(at(20, 20)[2] > at(20, 20)[0], "orange, blue first");
        assert!(at(17, 15)[2] > at(24, 26)[2], "lighter on top");
        assert_eq!(at(1, 1), vec![0, 0, 0, 0]);
    }

    #[test]
    fn the_desktop_paints_what_the_page_paints() {
        let all: serde_json::Value = serde_json::from_str(include_str!("../../../accept/model.json")).unwrap();
        for one in all.as_array().unwrap() {
            let size = one["size"].as_u64().unwrap() as usize;
            let nums = |k: &str| one[k].as_array().unwrap().iter().map(|v| v.as_f64().unwrap()).collect::<Vec<_>>();
            let (m, list, hex) = (nums("m"), nums("list"), one["px"].as_str().unwrap());
            let want: Vec<u8> = (0..hex.len() / 2).map(|i| u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).unwrap()).collect();
            let mut px = vec![0u8; size * size * 4];
            let m = m.iter().map(|v| *v as f32).collect::<Vec<_>>();
            Model::default().draw(&list, Transform::from_row(m[0], m[1], m[2], m[3], m[4], m[5]), &mut px, size, size);
            let (mut off, mut inked) = (0, 0);
            for (a, b) in px.chunks_exact(4).zip(want.chunks_exact(4)) {
                let f = b[3] as i32;
                inked += (f > 0) as usize;
                let same = [(a[2], b[0]), (a[1], b[1]), (a[0], b[2])].iter().all(|(x, y)| (*x as i32 - *y as i32 * f / 255).abs() <= 6);
                off += (!same || (a[3] as i32 - f).abs() > 4) as usize;
            }
            assert!(inked > 300, "{}", one["name"]);
            assert!(off * 100 <= inked, "{}: {off} of {inked} dots differ", one["name"]);
        }
    }

    #[test]
    fn a_damaged_list_is_refused() {
        assert_eq!(length(&[5.0, 1.0]), None);
        assert_eq!(length(&[f64::NAN; 8]), None);
        assert_eq!(length(&[]), None);
    }
}
