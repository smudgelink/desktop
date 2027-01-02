//! Draws what the engine asks for. The engine speaks in canvas calls; `web/native.js` writes them into one list of numbers
//! and this file turns the list into filled shapes. The brushed tubes every animal is made of are worked out here too,
//! with the same formulas as `engine/ink.js`, because that is where most of the time goes.
use super::model::{self, Model};
use tiny_skia::{
    BlendMode, Color, FillRule, LineJoin, Paint, PathBuilder, PixmapMut, Point, Stroke, Transform,
};

const TAU: f64 = std::f64::consts::TAU;

/// `#rgb`, `#rrggbb`, `rgb()` and `rgba()`, packed as 0xRRGGBBAA.
pub fn colour(s: &str) -> u32 {
    let s = s.trim();
    if let Some(h) = s.strip_prefix('#') {
        let long: String = if h.len() < 6 { h.chars().flat_map(|c| [c, c]).collect() } else { h.to_string() };
        let v = u32::from_str_radix(&long, 16).unwrap_or(0);
        return if long.len() == 6 { (v << 8) | 255 } else { v };
    }
    let n: Vec<f64> = s
        .split(|c: char| !(c.is_ascii_digit() || c == '.'))
        .filter_map(|x| x.parse().ok())
        .collect();
    if s.starts_with("rgb") && n.len() > 2 {
        let a = (n.get(3).copied().unwrap_or(1.0).clamp(0.0, 1.0) * 255.0).round() as u32;
        return ((n[0].round() as u32) << 24) | ((n[1].round() as u32) << 16) | ((n[2].round() as u32) << 8) | a;
    }
    255
}

#[derive(Default)]
pub struct Painter {
    t: Transform,
    stack: Vec<Transform>,
    path: Option<PathBuilder>,
    open: bool,
    spare: Vec<[f64; 3]>,
    model: Model,
}

fn paint(c: f64, alpha: f64) -> Paint<'static> {
    let c = c as u32;
    let mut p = Paint::default();
    // Screens want blue first, so red and blue change places here and nothing has to be swapped afterwards.
    let a = ((c & 255) as f64 * alpha.clamp(0.0, 1.0)).round() as u8;
    p.set_color(Color::from_rgba8((c >> 8) as u8, (c >> 16) as u8, (c >> 24) as u8, a));
    p.anti_alias = true;
    p
}

/// Catmull-Rom through points, five steps each, like `Ink.spline`.
fn spline(p: &[f64], dims: usize, out: &mut Vec<[f64; 3]>) {
    out.clear();
    let n = p.len() / dims;
    let at = |i: usize| -> [f64; 3] {
        let q = &p[i * dims..];
        [q[0], q[1], if dims > 2 { q[2] } else { 0.0 }]
    };
    if n < 2 {
        out.extend((0..n).map(at));
        return;
    }
    for i in 0..n - 1 {
        let (a, b, c, d) = (at(i.saturating_sub(1)), at(i), at(i + 1), at((i + 2).min(n - 1)));
        for k in 0..5 {
            let t = k as f64 / 5.0;
            let (t2, t3) = (t * t, t * t * t);
            let mut v = [0.0; 3];
            for j in 0..3 {
                v[j] = 0.5
                    * (2.0 * b[j]
                        + (c[j] - a[j]) * t
                        + (2.0 * a[j] - 5.0 * b[j] + 4.0 * c[j] - d[j]) * t2
                        + (3.0 * b[j] - a[j] - 3.0 * c[j] + d[j]) * t3);
            }
            out.push(v);
        }
    }
    out.push(at(n - 1));
}

impl Painter {
    pub fn reset(&mut self) {
        self.t = Transform::identity();
        self.stack.clear();
    }

    fn p(&self, x: f64, y: f64) -> (f32, f32) {
        let mut p = Point::from_xy(x as f32, y as f32);
        self.t.map_point(&mut p);
        (p.x, p.y)
    }

    fn ellipse(&self, pb: &mut PathBuilder, open: bool, e: [f64; 7]) {
        let [cx, cy, rx, ry, rot, a0, a1] = e;
        let n = (((a1 - a0).abs() / std::f64::consts::FRAC_PI_2) - 1e-6).ceil().max(1.0) as i32;
        let d = (a1 - a0) / n as f64;
        let k = 4.0 / 3.0 * (d / 4.0).tan();
        let (sr, cr) = rot.sin_cos();
        let q = |u: f64, v: f64| self.p(cx + u * rx * cr - v * ry * sr, cy + u * rx * sr + v * ry * cr);
        let s = q(a0.cos(), a0.sin());
        if open { pb.line_to(s.0, s.1) } else { pb.move_to(s.0, s.1) }
        for j in 0..n {
            let u = a0 + d * j as f64;
            let v = u + d;
            let c1 = q(u.cos() - k * u.sin(), u.sin() + k * u.cos());
            let c2 = q(v.cos() + k * v.sin(), v.sin() - k * v.cos());
            let e = q(v.cos(), v.sin());
            pb.cubic_to(c1.0, c1.1, c2.0, c2.1, e.0, e.1);
        }
    }

    /// `trace` in ink.js: a round dot at every point and a straight piece between neighbours.
    fn tube(&self, pb: &mut PathBuilder, s: &[[f64; 3]], grow: impl Fn(usize) -> f64) {
        for i in 0..s.len() {
            let b = s[i];
            let r = (b[2] + grow(i)).max(0.1);
            self.ellipse(pb, false, [b[0], b[1], r, r, 0.0, 0.0, TAU]);
            pb.close();
            if i == 0 {
                continue;
            }
            let a = s[i - 1];
            let ra = (a[2] + grow(i - 1)).max(0.1);
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let l = dx.hypot(dy);
            if l < 0.01 {
                continue;
            }
            let (nx, ny) = (-dy / l, dx / l);
            for (k, (x, y)) in [
                (a[0] - nx * ra, a[1] - ny * ra),
                (b[0] - nx * r, b[1] - ny * r),
                (b[0] + nx * r, b[1] + ny * r),
                (a[0] + nx * ra, a[1] + ny * ra),
            ]
            .into_iter()
            .enumerate()
            {
                let q = self.p(x, y);
                if k == 0 { pb.move_to(q.0, q.1) } else { pb.line_to(q.0, q.1) }
            }
            pb.close();
        }
    }

    fn fill(&self, pm: &mut PixmapMut, pb: PathBuilder, c: f64, alpha: f64) {
        if let Some(path) = pb.finish() {
            pm.fill_path(&path, &paint(c, alpha), FillRule::Winding, Transform::identity(), None);
        }
    }

    pub fn run(&mut self, pm: &mut PixmapMut, b: &[f64]) {
        let mut i = 0;
        while i < b.len() {
            let op = b[i] as u8;
            let a = &b[i + 1..];
            let f = |k: usize| a[k] as f32;
            i += 1;
            match op {
                0 => self.stack.push(self.t),
                1 => {
                    if let Some(t) = self.stack.pop() {
                        self.t = t;
                    }
                }
                2 => { self.t = self.t.pre_translate(f(0), f(1)); i += 2; }
                3 => { self.t = self.t.pre_scale(f(0), f(1)); i += 2; }
                4 => {
                    let (s, c) = f(0).sin_cos();
                    self.t = self.t.pre_concat(Transform::from_row(c, s, -s, c, 0.0, 0.0));
                    i += 1;
                }
                5 => { self.t = self.t.pre_concat(Transform::from_row(f(0), f(1), f(2), f(3), f(4), f(5))); i += 6; }
                6 => { self.t = Transform::from_row(f(0), f(1), f(2), f(3), f(4), f(5)); i += 6; }
                7 => { self.path = Some(PathBuilder::new()); self.open = false; }
                8 | 9 => {
                    let q = self.p(a[0], a[1]);
                    let pb = self.path.get_or_insert_with(PathBuilder::new);
                    if op == 9 && self.open { pb.line_to(q.0, q.1) } else { pb.move_to(q.0, q.1) }
                    self.open = true;
                    i += 2;
                }
                10 => if let Some(pb) = &mut self.path { pb.close() },
                11 => {
                    let mut pb = self.path.take().unwrap_or_default();
                    self.ellipse(&mut pb, self.open, [a[0], a[1], a[2], a[3], a[4], a[5], a[6]]);
                    self.path = Some(pb);
                    self.open = true;
                    i += 7;
                }
                12 => {
                    if let Some(pb) = self.path.clone() { self.fill(pm, pb, a[0], a[1]); }
                    i += 2;
                }
                13 => {
                    let k = (self.t.sx * self.t.sy - self.t.kx * self.t.ky).abs().sqrt();
                    if let Some(path) = self.path.clone().and_then(|p| p.finish()) {
                        let s = Stroke { width: f(2) * k, line_join: if a[3] == 1.0 { LineJoin::Round } else { LineJoin::Miter }, ..Default::default() };
                        pm.stroke_path(&path, &paint(a[0], a[1]), &s, Transform::identity(), None);
                    }
                    i += 4;
                }
                14 => {
                    // Clearing a rectangle. The page only ever clears without turning or tilting.
                    let (x0, y0) = self.p(a[0], a[1]);
                    let (x1, y1) = self.p(a[0] + a[2], a[1] + a[3]);
                    if let Some(r) = tiny_skia::Rect::from_ltrb(x0.min(x1), y0.min(y1), x0.max(x1), y0.max(y1)) {
                        let p = Paint { blend_mode: BlendMode::Clear, ..Default::default() };
                        pm.fill_rect(r, &p, Transform::identity(), None);
                    }
                    i += 4;
                }
                15 => i += self.shape(pm, a),
                16 => i += self.line(pm, a),
                17 => {
                    let Some(n) = model::length(a) else { return };
                    let (w, h) = (pm.width() as usize, pm.height() as usize);
                    self.model.draw(&a[..n], self.t, pm.data_mut(), w, h);
                    i += n;
                }
                _ => return, // a damaged list draws nothing more rather than something wrong
            }
        }
    }

    /// `Ink.shape`: alpha, lw, seed, boil, rest, one colour per tube?, tubes, then fill, line, points for each tube.
    fn shape(&mut self, pm: &mut PixmapMut, a: &[f64]) -> usize {
        let (alpha, lw, seed, boil, rest, each, n) = (a[0], a[1], a[2], a[3], a[4], a[5] == 1.0, a[6] as usize);
        let mut i = 7;
        let mut tubes: Vec<(f64, f64, Vec<[f64; 3]>)> = Vec::with_capacity(n);
        for _ in 0..n {
            let len = a[i + 2] as usize * 3;
            spline(&a[i + 3..i + 3 + len], 3, &mut self.spare);
            tubes.push((a[i], a[i + 1], self.spare.clone()));
            i += 3 + len;
        }
        let edge = 0.42 * (1.0 - 0.7 * rest);
        let wob = |k: usize| {
            move |i: usize| lw * (0.82 + edge * (i as f64 * 0.62 + seed * 3.1 + k as f64 * 1.9 + boil * 2.3).sin())
        };
        if each {
            if lw != 0.0 {
                for (k, t) in tubes.iter().enumerate() {
                    let mut pb = PathBuilder::new();
                    self.tube(&mut pb, &t.2, wob(k));
                    self.fill(pm, pb, t.1, alpha);
                }
            }
            for t in &tubes {
                let mut pb = PathBuilder::new();
                self.tube(&mut pb, &t.2, |_| 0.0);
                self.fill(pm, pb, t.0, alpha);
            }
        } else if n > 0 {
            if lw != 0.0 {
                let mut pb = PathBuilder::new();
                for (k, t) in tubes.iter().enumerate() {
                    self.tube(&mut pb, &t.2, wob(k));
                }
                self.fill(pm, pb, tubes[0].1, alpha);
            }
            let mut pb = PathBuilder::new();
            for t in &tubes {
                self.tube(&mut pb, &t.2, |_| 0.0);
            }
            self.fill(pm, pb, tubes[0].0, alpha);
        }
        i
    }

    /// `Ink.line`: alpha, colour, width, taper, points.
    fn line(&mut self, pm: &mut PixmapMut, a: &[f64]) -> usize {
        let (alpha, c, w, taper, n) = (a[0], a[1], a[2], a[3], a[4] as usize);
        let mut s = std::mem::take(&mut self.spare);
        spline(&a[5..5 + n * 2], 2, &mut s);
        let last = (s.len().max(2) - 1) as f64;
        for (i, p) in s.iter_mut().enumerate() {
            p[2] = w / 2.0 * (taper + (1.0 - taper) * (std::f64::consts::PI * (i as f64 / last).clamp(0.04, 0.96)).sin());
        }
        let mut pb = PathBuilder::new();
        self.tube(&mut pb, &s, |_| 0.0);
        self.fill(pm, pb, c, alpha);
        self.spare = s;
        5 + n * 2
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn colours() {
        assert_eq!(colour("#17130f"), 0x17130fff);
        assert_eq!(colour("#fff"), 0xffffffff);
        assert_eq!(colour("rgba(23,19,15,0.420)"), 0x17130f6b);
    }

    #[test]
    fn a_dot_lands_where_it_was_asked_and_is_blue_first() {
        let mut buf = vec![0u8; 40 * 40 * 4];
        let mut pm = PixmapMut::from_bytes(&mut buf, 40, 40).unwrap();
        // translate(20, 20), one ellipse, fill orange
        Painter::default().run(&mut pm, &[2.0, 20.0, 20.0, 7.0, 11.0, 0.0, 0.0, 6.0, 6.0, 0.0, 0.0, TAU, 12.0, 0xff8000ffu32 as f64, 1.0]);
        let at = |x: usize, y: usize| buf[(y * 40 + x) * 4..][..4].to_vec();
        assert_eq!(at(20, 20), vec![0, 0x80, 0xff, 0xff]);
        assert_eq!(at(30, 20), vec![0, 0, 0, 0]);
    }

    #[test]
    fn a_damaged_list_stops() {
        let mut buf = vec![0u8; 16];
        let mut pm = PixmapMut::from_bytes(&mut buf, 2, 2).unwrap();
        Painter::default().run(&mut pm, &[99.0, 1.0]);
    }
}
