use crate::config::canonical_json;
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};

// Layout 2 is layout 1 plus colours for single parts and an expression for the eyes. A file says 2 only when it has them (same rule as engine/petfile.js).
pub const PET_FILE_V: i64 = 2;
pub const PET_ENGINE_V: i64 = 1;
pub const PET_FILE_MAX_BYTES: usize = 256 * 1024;

const ANIMALS: &[&str] = &[
    "cat", "dog", "mouse", "rabbit", "duck", "frog", "capybara", "spider",
];
const MOVES: &[&str] = &["walk", "hop", "slither", "float"];
const COLORS: &[&str] = &[
    "black", "charcoal", "grey", "silver", "white", "cream", "beige", "tan",
    "brown", "chocolate", "ginger", "orange", "peach", "gold", "yellow", "lime",
    "green", "mint", "olive", "teal", "turquoise", "sky", "blue", "navy",
    "lavender", "purple", "pink", "rose", "red", "maroon",
];
const BUILDS: &[&str] = &[
    "flutter", "bug", "bird", "beast", "fish", "long", "jelly", "snail", "crab",
];
const PART_MOVES: &[&str] = &["walk", "hop", "fly", "swim", "slither"];
const EARS: &[&str] = &["none", "round", "big", "pointy", "long", "side", "floppy", "tuft"];
const NOSES: &[&str] = &["button", "pig", "trunk", "beak", "hook", "bill", "long", "none"];
const TOPS: &[&str] = &[
    "none", "horns", "antlers", "unicorn", "nubs", "antennae", "crest", "comb",
    "mane", "hair", "frills", "fin",
];
const TAILS: &[&str] = &[
    "none", "short", "long", "bushy", "tuft", "fan", "fluke", "fin", "thick",
];
const WINGS: &[&str] = &["none", "butterfly", "clear", "bird", "bat", "shell"];
const SKINS: &[&str] = &[
    "plain", "stripes", "spots", "patches", "mask", "belly", "rings", "shell",
    "wool", "spines",
];
const NECKS: &[&str] = &["short", "long"];
const LEGS: &[&str] = &["short", "normal", "long"];
const SHAPES: &[&str] = &["round", "slim", "chubby"];
const B64_CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

fn is_word(v: Option<&Value>) -> Option<String> {
    let s = v?.as_str()?;
    if s.is_empty() || s.len() > 24 {
        return None;
    }
    if s.bytes().all(|b| b.is_ascii_lowercase() || b == b'_') {
        Some(s.to_string())
    } else {
        None
    }
}

fn is_hex(v: Option<&Value>, hex_len: usize) -> Option<String> {
    let s = v?.as_str()?;
    if s.len() == hex_len + 2
        && s.starts_with("0x")
        && s[2..].bytes().all(|b| b.is_ascii_hexdigit())
    {
        Some(s.to_ascii_lowercase())
    } else {
        None
    }
}

fn is_valid_id(s: &str) -> bool {
    s.len() == 22
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub fn generate_id() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut hasher = Sha256::new();
    hasher.update(nanos.to_le_bytes());
    hasher.update(std::process::id().to_le_bytes());
    let stack_addr = &nanos as *const u128 as usize;
    hasher.update(stack_addr.to_le_bytes());
    static COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let c = COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    hasher.update(c.to_le_bytes());
    let digest = hasher.finalize();
    let mut out = String::with_capacity(22);
    for b in digest.iter().take(22) {
        out.push(B64_CHARS[(b & 63) as usize] as char);
    }
    out
}

pub fn clean_name(v: Option<&Value>) -> String {
    let raw = match v.and_then(|x| x.as_str()) {
        Some(s) => s,
        None => return String::new(),
    };
    let mut filtered = String::with_capacity(raw.len());
    let mut prev_space = true;
    for ch in raw.chars() {
        if ch.is_control() || ch == '\u{2028}' || ch == '\u{2029}' || ch == '<' || ch == '>' {
            continue;
        }
        if ch.is_whitespace() {
            if !prev_space {
                filtered.push(' ');
                prev_space = true;
            }
        } else {
            filtered.push(ch);
            prev_space = false;
        }
    }
    filtered
        .trim()
        .chars()
        .take(24)
        .collect::<String>()
}

fn clamp_int(v: Option<&Value>, min: i64, max: i64, default: i64) -> i64 {
    let f = match v.and_then(|x| x.as_f64()) {
        Some(n) if n.is_finite() => n,
        _ => return default,
    };
    let r = f.round() as i64;
    r.clamp(min, max)
}

fn slug(s: &str) -> String {
    s.trim()
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_whitespace() || c == '-' { '_' } else { c })
        .collect()
}

fn pick_str<'a>(list: &'a [&'a str], val: Option<&Value>, fallback: &'a str) -> &'a str {
    if let Some(s) = val.and_then(|x| x.as_str()) {
        if let Some(&matched) = list.iter().find(|&&item| item == s) {
            return matched;
        }
    }
    fallback
}

fn clean_made(v: Option<&Value>) -> Option<Value> {
    let obj = v?.as_object()?;
    let build = obj.get("build").and_then(|x| x.as_str())?;
    if !BUILDS.contains(&build) {
        return None;
    }
    let kind_raw = obj
        .get("kind")
        .and_then(|x| x.as_str())
        .map(slug)
        .unwrap_or_default();
    let kind_ok = kind_raw.len() >= 2
        && kind_raw.len() <= 24
        && kind_raw.bytes().next().map(|b| b.is_ascii_lowercase()).unwrap_or(false)
        && kind_raw.bytes().all(|b| b.is_ascii_lowercase() || b == b'_');
    let kind = if kind_ok { kind_raw } else { "animal".to_string() };

    let coat = pick_str(COLORS, obj.get("coat"), "tan");
    let marks = pick_str(COLORS, obj.get("marks"), "cream");
    let default_move = match build {
        "flutter" => "fly",
        "fish" | "jelly" => "swim",
        "long" => "slither",
        _ => "walk",
    };
    let mv = pick_str(PART_MOVES, obj.get("move"), default_move);
    let mut wings = pick_str(WINGS, obj.get("wings"), "none");
    if build == "flutter" && !matches!(wings, "butterfly" | "bat" | "clear") {
        wings = "butterfly";
    }

    Some(json!({
        "kind": kind,
        "coat": coat,
        "marks": marks,
        "build": build,
        "move": mv,
        "ears": pick_str(EARS, obj.get("ears"), "none"),
        "nose": pick_str(NOSES, obj.get("nose"), "button"),
        "top": pick_str(TOPS, obj.get("top"), "none"),
        "tail": pick_str(TAILS, obj.get("tail"), "none"),
        "wings": wings,
        "skin": pick_str(SKINS, obj.get("skin"), "plain"),
        "neck": pick_str(NECKS, obj.get("neck"), "short"),
        "legs": pick_str(LEGS, obj.get("legs"), "normal"),
        "shape": pick_str(SHAPES, obj.get("shape"), "round"),
    }))
}

fn read_strokes(v: Option<&Value>) -> Option<Vec<Value>> {
    let arr = v?.as_array()?;
    if arr.is_empty() || arr.len() > 200 {
        return None;
    }
    let mut total_pts = 0usize;
    let mut out = Vec::with_capacity(arr.len());
    for stroke in arr {
        let f = stroke.as_array()?;
        if f.len() < 3 || f.len() % 3 != 0 {
            return None;
        }
        total_pts += f.len() / 3;
        if total_pts > 20_000 {
            return None;
        }
        let mut acc = [0i64; 3];
        let mut copy = Vec::with_capacity(f.len());
        for (i, num) in f.iter().enumerate() {
            let n = if let Some(iv) = num.as_i64() {
                iv
            } else if let Some(uv) = num.as_u64() {
                i64::try_from(uv).ok()?
            } else {
                return None;
            };
            let idx = i % 3;
            acc[idx] = acc[idx].checked_add(n)?;
            if idx == 2 {
                if acc[2] < 1 || acc[2] > 400 {
                    return None;
                }
            } else if acc[idx] < -4000 || acc[idx] > 12000 {
                return None;
            }
            copy.push(Value::from(n));
        }
        out.push(Value::Array(copy));
    }
    Some(out)
}

fn read_spots(v: Option<&Value>, max: usize) -> Option<Vec<Value>> {
    let arr = v?.as_array()?;
    let mut out = Vec::new();
    for item in arr.iter().take(max) {
        let pair = match item.as_array() {
            Some(p) if p.len() == 2 => p,
            _ => continue,
        };
        let x = match pair[0].as_f64() {
            Some(n) if n.is_finite() => n.round().clamp(-4000.0, 12000.0) as i64,
            _ => continue,
        };
        let y = match pair[1].as_f64() {
            Some(n) if n.is_finite() => n.round().clamp(-4000.0, 12000.0) as i64,
            _ => continue,
        };
        out.push(json!([x, y]));
    }
    Some(out)
}

fn pack_v0_strokes(v: Option<&Value>) -> Value {
    let arr = match v.and_then(|x| x.as_array()) {
        Some(a) => a,
        None => return Value::Null,
    };
    let mut out = Vec::with_capacity(arr.len());
    for stroke in arr {
        let pts = match stroke
            .as_object()
            .and_then(|o| o.get("pts"))
            .and_then(|x| x.as_array())
        {
            Some(p) => p,
            None => return Value::Null,
        };
        let mut prev = [0i64; 3];
        let mut flat = Vec::with_capacity(pts.len() * 3);
        for p in pts {
            let pa = match p.as_array() {
                Some(a) if a.len() >= 3 => a,
                _ => return Value::Null,
            };
            let mut cur = [0i64; 3];
            for k in 0..3 {
                let f = match pa[k].as_f64() {
                    Some(n) if n.is_finite() => n,
                    _ => return Value::Null,
                };
                cur[k] = (f * 10.0).round() as i64;
                flat.push(Value::from(cur[k] - prev[k]));
                prev[k] = cur[k];
            }
        }
        out.push(Value::Array(flat));
    }
    Value::Array(out)
}

fn convert_v0_to_v1(o: &Map<String, Value>) -> Value {
    let l = o.get("look").and_then(|x| x.as_object()).cloned().unwrap_or_default();
    let d = o.get("drawing").and_then(|x| x.as_object()).cloned().unwrap_or_default();
    let pick = o.get("pick").and_then(|x| x.as_str()).unwrap_or("");
    let own = pick == "yours";

    let mut look = l.clone();
    look.remove("animal");
    let wear_color = look.remove("wear_color");
    if let Some(w) = look.get("wear").and_then(|x| x.as_str()).map(|s| s.to_string()) {
        let mut item = Map::new();
        item.insert("item".to_string(), Value::String(w));
        if let Some(wc) = wear_color {
            item.insert("color".to_string(), wc);
        }
        look.insert("wear".to_string(), Value::Array(vec![Value::Object(item)]));
    }

    let animal = if own {
        Value::String("yours".to_string())
    } else if !pick.is_empty() {
        Value::String(pick.to_string())
    } else {
        l.get("animal").cloned().unwrap_or(Value::Null)
    };

    let mut body = Map::new();
    body.insert("name".to_string(), Value::String(String::new()));
    body.insert("animal".to_string(), animal);
    body.insert("look".to_string(), Value::Object(look));
    body.insert("tune".to_string(), json!({}));
    if own {
        body.insert("gait".to_string(), d.get("gait").cloned().unwrap_or(Value::Null));
        body.insert("strokes".to_string(), pack_v0_strokes(d.get("strokes")));
    }

    json!({
        "kind": "pet",
        "v": 1,
        "engine": 1,
        "id": o.get("id").cloned().unwrap_or(Value::Null),
        "body": Value::Object(body),
    })
}

fn read_body(v: Option<&Value>) -> Result<Value, &'static str> {
    let b = match v.and_then(|x| x.as_object()) {
        Some(m) => m,
        None => return Err("animal"),
    };
    let animal = b.get("animal").and_then(|x| x.as_str()).unwrap_or("");
    let yours = animal == "yours";
    let made = if animal == "made" {
        clean_made(b.get("made"))
    } else {
        None
    };
    if !yours && made.is_none() && !ANIMALS.contains(&animal) {
        return Err("animal");
    }

    let mut look = Map::new();
    if let Some(l) = b.get("look").and_then(|x| x.as_object()) {
        for k in ["coat", "marks", "page", "size", "line", "line_color", "mood", "eyes", "marks2", "pattern", "cheeks", "eye_color", "view"] {
            if let Some(w) = is_word(l.get(k)) {
                look.insert(k.to_string(), Value::String(w));
            }
        }
        if let Some(ps) = l.get("parts").and_then(|x| x.as_object()) {
            let mut keys: Vec<&String> = ps.keys().collect();
            keys.sort();
            let mut own = Map::new();
            for k in keys.into_iter().take(16) {
                if is_word(Some(&Value::String(k.clone()))).is_none() {
                    continue;
                }
                if let Some(c) = is_word(ps.get(k)) {
                    own.insert(k.clone(), Value::String(c));
                }
            }
            if !own.is_empty() {
                look.insert("parts".to_string(), Value::Object(own));
            }
        }
        if let Some(wear_arr) = l.get("wear").and_then(|x| x.as_array()) {
            let mut clean_wear = Vec::new();
            for item in wear_arr.iter().take(4) {
                if let Some(wo) = item.as_object() {
                    if let Some(it) = is_word(wo.get("item")) {
                        let mut m = Map::new();
                        m.insert("item".to_string(), Value::String(it));
                        if let Some(c) = is_word(wo.get("color")) {
                            m.insert("color".to_string(), Value::String(c));
                        }
                        clean_wear.push(Value::Object(m));
                    }
                }
            }
            if !clean_wear.is_empty() {
                look.insert("wear".to_string(), Value::Array(clean_wear));
            }
        }
    }

    let t = b.get("tune").and_then(|x| x.as_object());
    let tune = json!({
        "size": clamp_int(t.and_then(|m| m.get("size")), 50, 200, 100),
        "outline": clamp_int(t.and_then(|m| m.get("outline")), 0, 100, 50),
        "follow": clamp_int(t.and_then(|m| m.get("follow")), 0, 100, 35),
        "nerve": clamp_int(t.and_then(|m| m.get("nerve")), 0, 100, 60),
        "sound": t.and_then(|m| m.get("sound")).and_then(|x| x.as_bool()) == Some(true),
    });

    let mut body = Map::new();
    body.insert("name".to_string(), Value::String(clean_name(b.get("name"))));
    body.insert("animal".to_string(), Value::String(animal.to_string()));
    if let Some(m) = made {
        body.insert("made".to_string(), m);
    }
    body.insert("look".to_string(), Value::Object(look));
    body.insert("tune".to_string(), tune);

    if yours {
        let strokes = read_strokes(b.get("strokes")).ok_or("strokes")?;
        let gait = b
            .get("gait")
            .and_then(|x| x.as_str())
            .filter(|g| MOVES.contains(g))
            .unwrap_or("hop");
        body.insert("gait".to_string(), Value::String(gait.to_string()));
        body.insert("strokes".to_string(), Value::Array(strokes));

        if let Some(f) = b.get("fixes").and_then(|x| x.as_object()) {
            let mut fixes = Map::new();
            if let Some(legs) = read_spots(f.get("legs"), 9) {
                fixes.insert("legs".to_string(), Value::Array(legs));
            }
            if let Some(eyes) = read_spots(f.get("eyes"), 2) {
                fixes.insert("eyes".to_string(), Value::Array(eyes));
            }
            if let Some(tail_val) = f.get("tail") {
                let single = Value::Array(vec![tail_val.clone()]);
                if let Some(mut tails) = read_spots(Some(&single), 1) {
                    if let Some(t0) = tails.pop() {
                        fixes.insert("tail".to_string(), t0);
                    }
                }
            }
            if !fixes.is_empty() {
                body.insert("fixes".to_string(), Value::Object(fixes));
            }
        }
    }

    Ok(Value::Object(body))
}

fn is_valid_mark(m: &Map<String, Value>) -> bool {
    let pet_ok = m.get("pet").and_then(|v| v.as_str()).map(is_valid_id).unwrap_or(false);
    let day_ok = m
        .get("day")
        .and_then(|v| v.as_str())
        .map(|s| {
            let b = s.as_bytes();
            b.len() == 10
                && b[4] == b'-'
                && b[7] == b'-'
                && [0, 1, 2, 3, 5, 6, 8, 9].iter().all(|&i| b[i].is_ascii_digit())
        })
        .unwrap_or(false);
    let sig_ok = m
        .get("sig")
        .and_then(|v| v.as_str())
        .map(|s| {
            s.len() >= 20
                && s.len() <= 120
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        })
        .unwrap_or(false);
    pet_ok && day_ok && sig_ok
}

pub fn fingerprint(body: &Value) -> String {
    let canon = canonical_json(body);
    let mut hasher = Sha256::new();
    hasher.update(canon.as_bytes());
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn validate_pet_text(text: &str) -> Result<Value, &'static str> {
    if text.len() > PET_FILE_MAX_BYTES {
        return Err("size");
    }
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("broken");
    }
    let parsed: Value = serde_json::from_str(trimmed).map_err(|_| "broken")?;
    validate_pet_value(parsed)
}

pub fn validate_pet_value(mut val: Value) -> Result<Value, &'static str> {
    let obj = val.as_object().ok_or("broken")?;
    if obj.get("kind").and_then(|x| x.as_str()) != Some("pet") {
        return Err("broken");
    }
    let v_num = obj
        .get("v")
        .and_then(|x| x.as_i64())
        .filter(|&v| v >= 0)
        .ok_or("broken")?;
    if v_num > PET_FILE_V {
        return Err("newer");
    }
    if v_num == 0 {
        val = convert_v0_to_v1(obj);
    }

    let obj = val.as_object().ok_or("broken")?;
    let body = read_body(obj.get("body"))?;

    let id = obj
        .get("id")
        .and_then(|x| x.as_str())
        .filter(|s| is_valid_id(s))
        .map(|s| s.to_string())
        .unwrap_or_else(generate_id);

    let parent = obj
        .get("parent")
        .and_then(|x| x.as_str())
        .filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()))
        .map(|s| Value::String(s.to_string()))
        .unwrap_or(Value::Null);

    let mut marks = Vec::new();
    if let Some(arr) = obj.get("marks").and_then(|x| x.as_array()) {
        let start = arr.len().saturating_sub(200);
        for item in &arr[start..] {
            if let Some(mo) = item.as_object() {
                if is_valid_mark(mo) {
                    marks.push(json!({
                        "from": clean_name(mo.get("from")),
                        "pet": mo.get("pet").unwrap().as_str().unwrap(),
                        "day": mo.get("day").unwrap().as_str().unwrap(),
                        "sig": mo.get("sig").unwrap().as_str().unwrap(),
                    }));
                }
            }
        }
    }

    let mut file = Map::new();
    file.insert("kind".to_string(), Value::String("pet".to_string()));
    let layout = if ["parts", "eyes", "marks2", "pattern", "cheeks", "eye_color", "view"].iter().any(|k| body["look"].get(*k).is_some()) { 2 } else { 1 };
    file.insert("v".to_string(), Value::from(layout));
    file.insert("engine".to_string(), Value::from(PET_ENGINE_V));
    file.insert("id".to_string(), Value::String(id));
    file.insert("body".to_string(), body);
    file.insert("parent".to_string(), parent);
    file.insert("marks".to_string(), Value::Array(marks));

    if let Some(po) = obj.get("proof").and_then(|x| x.as_object()) {
        if let (Some(wallet), Some(salt), Some(tx)) = (
            is_hex(po.get("wallet"), 40),
            is_hex(po.get("salt"), 64),
            is_hex(po.get("tx"), 64),
        ) {
            file.insert(
                "proof".to_string(),
                json!({ "wallet": wallet, "salt": salt, "tx": tx }),
            );
        }
    }

    Ok(Value::Object(file))
}
